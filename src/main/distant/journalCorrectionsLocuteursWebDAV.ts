import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { synchroniserDossier } from '../synchronisationDossier'
import { construirePlanLocuteurs, progressionLocuteurs, referencesLocuteurs, restaurerPlanLocuteurs,
  type PlanLocuteurs, type ProgressionLocuteurs, type TemoinLocuteurs } from './planCorrectionsLocuteursWebDAV'
import { validerCorpusNatif, validerEntretienNatif } from '../../shared/natif/validation'
import { planRetraitAliasDistant, type CommandeRetraitAliasDistant } from '../retraitAliasDistant'
import { membresLocuteursRegle } from '../../shared/natif/lectureCas'
import type { IdentiteCorrectionSession } from './sessionCorrectionLocuteurs'
import { validerOperationNommageLocuteurs, type OperationNommageLocuteurs, validerCommandeCorrectionLocuteurs, type CommandeCorrectionLocuteurs } from '../../shared/corpus/contratsLocuteurs'

const MAX_OCTETS_JOURNAL = 128 * 1024 * 1024

interface EtatCorrection extends ProgressionLocuteurs {
  version: 2
  destination: string
  operationId: string
  plan?: string
}

function empreinte(contenu: string): string {
  return createHash('sha256').update(contenu).digest('hex')
}

function lirePrive(fichier: string): string {
  if (statSync(fichier).size > MAX_OCTETS_JOURNAL) throw new Error('Suivi trop volumineux')
  return readFileSync(fichier, 'utf8')
}

function ecrirePrive(fichier: string, contenu: string): void {
  if (Buffer.byteLength(contenu) > MAX_OCTETS_JOURNAL) throw new Error('Cette correction est trop volumineuse pour être conservée et reprise en sécurité.')
  const temporaire = `${fichier}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporaire, contenu, { encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true })
    renameSync(temporaire, fichier)
    synchroniserDossier(dirname(fichier))
  } catch (e) {
    rmSync(temporaire, { force: true })
    throw e
  }
}

function versionFichier(fichier: string): string {
  const s = statSync(fichier, { bigint: true })
  return `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`
}

export interface FichierCorrectionLocuteurs {
  chemin: string
  avant: string
  apres: string
  /** Retours à la ligne ajoutés pour neutraliser un ancien envoi, sans changer les données. */
  retoursReprise?: number
}

/** Le service manipule les mêmes étapes que dans l’ancien suivi monofichier. */
export interface JournalCorrectionLocuteursWebDAV {
  version: 1
  destination: string
  operationId: string
  commande: CommandeCorrectionLocuteurs | OperationNommageLocuteurs | CommandeRetraitAliasDistant
  sessionLocale?: IdentiteCorrectionSession
  locuteurId: string
  corpusAvant: string
  corpusApres: string
  sources: { id: string; avant: string; apres: string }[]
  etapes: FichierCorrectionLocuteurs[]
  position: number
  envoi?: number
  neutralisation?: number
  termine: boolean
  abandonne?: boolean
  verrouCorpus?: { contenu: string; etag: string }
}

export function idSourceLocuteursValide(id: unknown): id is string {
  return typeof id === 'string' && !!id && id !== '.' && id !== '..' && !/[/\\\0]/.test(id)
}

/** Le plan est durable avant le premier envoi. Seule la progression change ensuite. */
export class JournalCorrectionsLocuteursWebDAV {
  private readonly fichier: string
  private readonly plans = new WeakMap<JournalCorrectionLocuteursWebDAV, { id: string; version: string; controle: string }>()
  constructor(private readonly dir: string, private readonly destination: string) {
    this.fichier = join(dir, '.corrections-locuteurs-webdav.json')
  }

  private cheminPlan(id: string): string {
    if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Référence de plan invalide.')
    return join(this.dir, `.corrections-locuteurs-webdav.plan-${id}.json`)
  }

  private lireEtat(): (EtatCorrection & { controle: string }) | JournalCorrectionLocuteursWebDAV | null {
    if (!existsSync(this.fichier)) return null
    const valeur = JSON.parse(lirePrive(this.fichier))
    if (valeur?.version === 1) return this.valider(valeur)
    const { controle, ...etat } = valeur
    if (etat.version !== 2 || etat.destination !== this.destination || !idSourceLocuteursValide(etat.operationId)
      || empreinte(JSON.stringify(etat)) !== controle) throw new Error('Progression invalide.')
    return valeur
  }

  lire(): JournalCorrectionLocuteursWebDAV | null {
    try {
      const etat = this.lireEtat()
      if (!etat || etat.version === 1) return etat
      if (etat.plan === undefined) {
        if ((etat.termine === true || etat.abandonne === true) && etat.envoi === undefined && !etat.verrouCorpus) return null
        throw new Error('Plan de correction absent.')
      }
      const fichier = this.cheminPlan(etat.plan)
      const version = versionFichier(fichier), contenu = lirePrive(fichier)
      if (empreinte(contenu) !== etat.plan || versionFichier(fichier) !== version) throw new Error('Plan de correction altéré.')
      const plan: PlanLocuteurs = JSON.parse(contenu)
      if (plan.operationId !== etat.operationId || plan.destination !== etat.destination) throw new Error('Plan étranger.')
      const j = this.valider(restaurerPlanLocuteurs(plan, etat), plan.temoins)
      this.plans.set(j, { id: etat.plan, version, controle: etat.controle })
      return j
    } catch { throw new Error('Le suivi des corrections des locuteurs est illisible ou incompatible. Aucune publication n’est autorisée ; conservez ce dossier pour l’assistance.') }
  }

  ecrire(j: JournalCorrectionLocuteursWebDAV): void {
    const precedent = this.lireEtat()
    const ancienPlan = precedent?.version === 2 ? precedent.plan : undefined
    const actif = this.plans.get(j)
    if (actif) {
      if (precedent?.version !== 2 || precedent.controle !== actif.controle || ancienPlan !== actif.id
        || versionFichier(this.cheminPlan(actif.id)) !== actif.version) {
        throw new Error('Le suivi de la correction a changé. Aucun nouvel envoi autorisé.')
      }
      this.validerProgression(j)
    } else {
      this.valider(j)
      if (precedent && !precedent.termine && !precedent.abandonne
        && (precedent.version !== 1 || precedent.operationId !== j.operationId)) throw new Error('Une autre correction reste à terminer.')
    }
    // Une session peut encore avoir besoin des deux versions après redémarrage.
    const conserver = !j.abandonne && (!j.termine || !!j.sessionLocale)
    let plan: { id: string; version: string } | undefined = conserver ? actif : undefined
    if (!plan && conserver) {
      const contenu = JSON.stringify(construirePlanLocuteurs(j)), id = empreinte(contenu)
      const fichier = this.cheminPlan(id)
      ecrirePrive(fichier, contenu)
      plan = { id, version: versionFichier(fichier) }
    }
    const etat: EtatCorrection = { version: 2, destination: j.destination, operationId: j.operationId,
      plan: plan?.id, ...progressionLocuteurs(j) }
    const controle = empreinte(JSON.stringify(etat))
    try {
      ecrirePrive(this.fichier, JSON.stringify({ ...etat, controle }))
    } catch (e) {
      // Après un remplacement incertain, ne retirer que les plans assurément sans référence.
      if (plan && plan.id !== ancienPlan) {
        try {
          const relu = this.lireEtat()
          if (relu?.version !== 2 || relu.plan !== plan.id) this.supprimerPlan(plan.id)
        } catch { /* Conserver le plan si la progression ne peut plus être lue. */ }
      }
      throw e
    }
    if (plan) this.plans.set(j, { ...plan, controle })
    if (ancienPlan && ancienPlan !== etat.plan) this.supprimerPlan(ancienPlan)
  }

  private supprimerPlan(id: string): void {
    try { rmSync(this.cheminPlan(id), { force: true }) }
    catch { /* La progression durable ne référence plus ce fichier. */ }
  }

  private validerProgression(j: JournalCorrectionLocuteursWebDAV): void {
    if (j.version !== 1 || j.destination !== this.destination || !idSourceLocuteursValide(j.operationId)
      || typeof j.locuteurId !== 'string' || typeof j.termine !== 'boolean'
      || (j.abandonne !== undefined && typeof j.abandonne !== 'boolean') || (j.abandonne && j.envoi !== undefined)
      || !Number.isSafeInteger(j.position) || !Array.isArray(j.etapes) || j.position < 0 || j.position > j.etapes.length
      || (j.envoi !== undefined && (j.envoi !== j.position || j.envoi >= j.etapes.length))
      || (j.termine && (j.envoi !== undefined || j.position !== j.etapes.length))
      || typeof j.corpusAvant !== 'string' || typeof j.corpusApres !== 'string' || !Array.isArray(j.sources)
      || j.etapes.length > j.sources.length + 2) throw new Error('Suivi invalide')
    if (j.neutralisation !== undefined) {
      const etape = j.etapes[j.envoi ?? -1]
      if (!etape || !Number.isSafeInteger(j.neutralisation) || j.neutralisation <= (etape.retoursReprise ?? 0)
        || j.neutralisation > MAX_OCTETS_JOURNAL - Buffer.byteLength(etape.avant)) throw new Error('Neutralisation invalide')
    }
    if (j.verrouCorpus !== undefined) {
      const p = j.verrouCorpus
      if (!p || typeof p !== 'object' || typeof p.contenu !== 'string' || Buffer.byteLength(p.contenu) > 16 * 1024
        || typeof p.etag !== 'string' || !p.etag || /^W\//i.test(p.etag) || /["\s*]/.test(p.etag) || j.termine || j.abandonne) throw new Error('Protection invalide')
      const identite: unknown = JSON.parse(p.contenu)
      if (!identite || typeof identite !== 'object' || !('sessionId' in identite) || typeof identite.sessionId !== 'string' || !identite.sessionId
        || !('userId' in identite) || typeof identite.userId !== 'string' || !identite.userId) throw new Error('Protection invalide')
    }
    for (const e of j.etapes) {
      if (e.retoursReprise !== undefined && (!Number.isSafeInteger(e.retoursReprise) || e.retoursReprise <= 0
        || e.retoursReprise > MAX_OCTETS_JOURNAL - Buffer.byteLength(e.avant))) throw new Error('Base de reprise invalide')
    }
  }

  private valider(j: JournalCorrectionLocuteursWebDAV, temoins: TemoinLocuteurs[] = []): JournalCorrectionLocuteursWebDAV {
    this.validerProgression(j)
    if (j.commande?.type === 'identifierAuNommage' || j.commande?.type === 'rapprocherAuNommage' || j.commande?.type === 'renommerParticipation') {
      validerOperationNommageLocuteurs(j.commande)
      if (!j.sessionLocale || j.sessionLocale.entretienId !== j.commande.demande.entretienId) throw new Error('Session absente')
    } else if (j.commande?.type === 'retirerAlias') {
      if (temoins.length || j.sessionLocale || !Number.isFinite(Date.parse(j.commande.date))) throw new Error('Retrait d’alias invalide')
      const plan = planRetraitAliasDistant(j.corpusAvant, j.sources.map((s) => ({ id: s.id, contenu: s.avant })), j.commande)
      const attendus = new Map(plan.entretiens.map((e) => [e.id, e.apres]))
      if (JSON.stringify(JSON.parse(j.corpusApres)) !== JSON.stringify(plan.corpusApres)
        || j.sources.some((s) => JSON.stringify(JSON.parse(s.apres)) !== JSON.stringify(attendus.get(s.id) ?? JSON.parse(s.avant)))
        || j.etapes.length !== attendus.size + 1 || j.etapes.at(-1)?.chemin !== 'corpus.crp'
        || new Set(j.etapes.map((e) => e.chemin)).size !== j.etapes.length) throw new Error('Plan de retrait d’alias invalide')
    } else validerCommandeCorrectionLocuteurs(j.commande)
    const avant: unknown = JSON.parse(j.corpusAvant), apres: unknown = JSON.parse(j.corpusApres)
    validerCorpusNatif(avant); validerCorpusNatif(apres)
    const membres = Object.keys(avant.membership).sort(), recus = [...j.sources, ...temoins].map(s => s.id).sort()
    const ids = j.commande.type === 'identifierAuNommage' || j.commande.type === 'renommerParticipation' ? [j.commande.demande.entretienId] : membres
    if (JSON.stringify(membres) !== JSON.stringify(Object.keys(apres.membership).sort()) || JSON.stringify(ids) !== JSON.stringify(recus) || ids.some(id => !Object.hasOwn(avant.membership, id))
      || new Set(recus).size !== recus.length || !recus.every(idSourceLocuteursValide)) throw new Error('Sources invalides')
    const session = j.sessionLocale
    if (session && (!idSourceLocuteursValide(session.entretienId) || !j.sources.some(s => s.id === session.entretienId)
      || ![session.userId, session.machineId, session.sessionId, session.traceLocale].every((v) => typeof v === 'string' && !!v.trim()))) throw new Error('Session invalide')
    const retires = new Set(Object.keys(avant.locuteurs).filter((id) => !Object.hasOwn(apres.locuteurs, id)))
    if (Object.values(apres.cas ?? {}).some((cas) => cas.regles.flatMap(membresLocuteursRegle).some((m) => retires.has(m.locuteurId)))) throw new Error('Un cas référence une identité retirée')
    for (const temoin of temoins) {
      if (!Array.isArray(temoin.references) || temoin.references.some(id => typeof id !== 'string' || !id.trim() || retires.has(id))) {
        throw new Error('Références invalides dans un entretien inchangé.')
      }
    }
    const chemins = new Set(['corpus.crp', ...j.sources.map(s => `entretiens/${s.id}.json`)])
    const courants = new Map<string, string>([['corpus.crp', j.corpusAvant]])
    for (const source of j.sources) {
      if (typeof source.avant !== 'string' || typeof source.apres !== 'string') throw new Error('Source invalide')
      validerEntretienNatif(JSON.parse(source.avant))
      const final: unknown = JSON.parse(source.apres); validerEntretienNatif(final)
      if (referencesLocuteurs(final).some(id => retires.has(id))) throw new Error('Une voix référence une identité retirée')
      courants.set(`entretiens/${source.id}.json`, source.avant)
    }
    let corpusCourant = avant
    for (const [index, etape] of j.etapes.entries()) {
      if (!etape || !chemins.has(etape.chemin) || typeof etape.avant !== 'string' || typeof etape.apres !== 'string'
        || courants.get(etape.chemin) !== etape.avant) throw new Error('Étape invalide')
      if (etape.chemin === 'corpus.crp') {
        const corpus: unknown = JSON.parse(etape.apres); validerCorpusNatif(corpus)
        if (JSON.stringify(Object.keys(corpus.membership).sort()) !== JSON.stringify(membres)) throw new Error('Membership invalide')
        if (j.etapes.slice(index + 1).some((e) => e.chemin !== 'corpus.crp')
          && Object.keys(avant.locuteurs).some((id) => !Object.hasOwn(corpus.locuteurs, id))) throw new Error('Retrait prématuré d’une identité')
        corpusCourant = corpus
      } else {
        const document: unknown = JSON.parse(etape.apres), precedent: unknown = JSON.parse(etape.avant)
        validerEntretienNatif(document); validerEntretienNatif(precedent)
        const references = new Map(precedent.participations.map((p) => [p.id, p.locuteurRef]))
        if (document.participations.some((p) => p.locuteurRef && p.locuteurRef !== references.get(p.id)
          && !Object.hasOwn(corpusCourant.locuteurs, p.locuteurRef))) throw new Error('Définition absente avant son association')
      }
      courants.set(etape.chemin, etape.apres)
    }
    if (courants.get('corpus.crp') !== j.corpusApres || j.sources.some((s) => courants.get(`entretiens/${s.id}.json`) !== s.apres)) throw new Error('Résultat incohérent')
    return j
  }
}
