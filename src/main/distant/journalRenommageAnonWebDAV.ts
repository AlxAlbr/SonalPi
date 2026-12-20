import { existsSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ecrirePrive, empreinte, lirePrive, MAX_OCTETS_JOURNAL, versionFichier } from './fichiersSuiviWebDAV'
import { planRenommage, progressionRenommage, restaurerRenommage, verifierChoixRenommage,
  type PlanRenommage, type ProgressionRenommage } from './planRenommageAnonWebDAV'
import type { CorpusFichier, RegleAnon } from '../../shared/format'
import { FORMAT_VERSION } from '../../shared/format'
import { preparerRenommageAnon, type DemandeRenommageAnon } from '../../shared/corpus/renommageAnon'
import { empreinteCorrespondance } from '../tablesCorrespondance'
import { idImportWebDAVSain, etagImportWebDAVFort } from './journalCorrespondancesWebDAV'

export interface CibleRenommageWebDAV {
  id: string; avant: string; apres: string; annotations: number; incluses: number
  etat: 'a-faire' | 'confirme'; motif?: string
}
export interface EnvoiRenommageWebDAV {
  chemin: string; avant: string; apres: string; etagAvant: string
}
export interface LotRenommageWebDAV {
  version: 1; destination: string; operationId: string; demande: DemandeRenommageAnon
  corpusAvant: CorpusFichier; regleApres: RegleAnon; definitionConfirmee: boolean
  cibles: CibleRenommageWebDAV[]; nouvellesCibles: string[]; retirees: string[]
  acquis: Array<{ id: string; annotations: number; incluses: number }>
  termine: boolean; motif?: string; envoi?: EnvoiRenommageWebDAV
}
type ReferencePlan = { id: string; version: string; octets: number }
type Suivi = { version: string; plan?: ReferencePlan; envoi: boolean }
const compte = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0
const idSain = (v: unknown): v is string => typeof v === 'string' && idImportWebDAVSain(v)

/** Conserve les copies consenties et l’intention avant chaque PUT, hors du renderer. */
export class JournalRenommageAnonWebDAV {
  readonly chemin: string
  private readonly suivis = new WeakMap<LotRenommageWebDAV, { suivi: Suivi; choix?: PlanRenommage }>()
  private dernier?: Suivi
  constructor(private readonly dir: string, private readonly destination: string) {
    this.chemin = join(dir, '.renommage-anon-webdav.json')
  }
  private cheminPlan(id: string) {
    if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Référence de renommage invalide.')
    return join(this.dir, `.renommage-anon-webdav.plan-${id}.json`)
  }
  private verifierVersion(s: Suivi) {
    if (versionFichier(this.chemin) !== s.version || (s.plan && versionFichier(this.cheminPlan(s.plan.id)) !== s.plan.version)) {
      throw new Error('Le suivi du renommage a changé. Aucun nouvel envoi autorisé.')
    }
  }
  /** Avant de rendre les droits, vérifier que les fichiers du dernier état durable sont toujours les mêmes. */
  envoiEnCours(): boolean {
    if (!this.dernier) return !!this.lire()?.envoi
    this.verifierVersion(this.dernier)
    return this.dernier.envoi
  }
  lire(): LotRenommageWebDAV | null {
    try {
      if (!existsSync(this.chemin) && !this.dernier) return null
      const version = versionFichier(this.chemin)
      const valeur = JSON.parse(lirePrive(this.chemin))
      let j: LotRenommageWebDAV, choix: PlanRenommage | undefined, plan: ReferencePlan | undefined
      if (valeur?.version === 1) {
        j = valeur
        // L’ancien suivi rangeait les octets exacts de l’envoi aussi dans la cible.
        if (j.envoi && j.envoi.chemin !== 'corpus.crp') {
          const c = j.cibles.find(c => `entretiens/${c.id}.json` === j.envoi!.chemin)
          if (!c || c.avant !== j.envoi.avant || c.apres !== j.envoi.apres) throw new Error()
        }
      } else {
        const { controle, ...etat } = valeur
        if (etat.version !== 2 || etat.destination !== this.destination || empreinte(JSON.stringify(etat)) !== controle) throw new Error()
        if (etat.termine === true && !etat.envoi && etat.plan === '') {
          this.dernier = { version, envoi: false }
          this.verifierVersion(this.dernier)
          return null
        }
        const fichier = this.cheminPlan(etat.plan)
        plan = { id: etat.plan, version: versionFichier(fichier), octets: statSync(fichier).size }
        if (plan.octets + statSync(this.chemin).size > MAX_OCTETS_JOURNAL) throw new Error()
        const contenu = lirePrive(fichier)
        if (empreinte(contenu) !== plan.id) throw new Error()
        choix = JSON.parse(contenu) as PlanRenommage
        j = restaurerRenommage(choix, etat as ProgressionRenommage)
      }
      this.valider(j, true)
      const suivi = { version, plan, envoi: !!j.envoi }
      this.verifierVersion(suivi)
      this.suivis.set(j, { suivi, choix })
      this.dernier = suivi
      return j
    } catch { throw new Error('Le journal du renommage WebDAV est invalide ou illisible. Aucun écrasement autorisé.') }
  }
  private serialiser(objet: unknown, octetsPlan = 0): string {
    const contenu = JSON.stringify(objet)
    if (octetsPlan + Buffer.byteLength(contenu) > MAX_OCTETS_JOURNAL) throw new Error('Le journal du renommage dépasse 128 Mio.')
    return contenu
  }
  /** Un nouvel accord peut ajouter des cibles ou en retirer. L’ancien plan reste utilisable jusqu’au remplacement du suivi. */
  ecrire(j: LotRenommageWebDAV, nouvelAccord = false): void {
    const actif = this.suivis.get(j)
    if (actif) this.verifierVersion(actif.suivi)
    else if (this.lire()?.termine === false) throw new Error('Un autre renommage reste à terminer.')
    if (nouvelAccord && (actif?.suivi.envoi || j.envoi)) throw new Error('Un envoi du renommage reste à vérifier.')
    const ancien = actif?.suivi.plan
    let plan = ancien, choix = actif?.choix
    this.valider(j, nouvelAccord || !choix)
    if (choix && !nouvelAccord) verifierChoixRenommage(j, choix)
    if (j.termine) { plan = undefined; choix = undefined }
    else if (nouvelAccord || !choix) {
      choix = planRenommage(j)
      const contenu = this.serialiser(choix), id = empreinte(contenu)
      if (id !== ancien?.id) {
        const fichier = this.cheminPlan(id)
        ecrirePrive(fichier, contenu)
        plan = { id, version: versionFichier(fichier), octets: Buffer.byteLength(contenu) }
      }
    }
    const etat = progressionRenommage(j, plan?.id ?? '')
    try {
      const controle = empreinte(this.serialiser(etat))
      const contenu = this.serialiser({ ...etat, controle }, plan?.octets)
      if (actif) this.verifierVersion(actif.suivi)
      else if (this.dernier) this.verifierVersion(this.dernier)
      else if (existsSync(this.chemin)) throw new Error('Un autre renommage vient de commencer.')
      ecrirePrive(this.chemin, contenu)
    } catch (e) {
      if (plan && plan.id !== ancien?.id) {
        // Une erreur de synchronisation peut survenir après le remplacement du fichier.
        try {
          if (!existsSync(this.chemin) || JSON.parse(lirePrive(this.chemin)).plan !== plan.id) this.supprimerPlan(plan.id)
        } catch { /* En cas de doute, garder les deux plans. */ }
      }
      throw e
    }
    const suivi = { version: versionFichier(this.chemin), plan, envoi: !!j.envoi }
    this.suivis.set(j, { suivi, choix })
    this.dernier = suivi
    if (ancien && ancien.id !== plan?.id) this.supprimerPlan(ancien.id)
  }
  private supprimerPlan(id: string) {
    try { rmSync(this.cheminPlan(id), { force: true }) }
    catch { /* Aucun suivi actif ne référence plus ce fichier. */ }
  }
  private valider(j: LotRenommageWebDAV, verifierCopies: boolean): void {
    if (!j || j.version !== 1 || j.destination !== this.destination
      || typeof j.operationId !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(j.operationId)
      || j.corpusAvant?.formatVersion !== FORMAT_VERSION || !j.corpusAvant.membership
      || typeof j.definitionConfirmee !== 'boolean' || typeof j.termine !== 'boolean'
      || !Array.isArray(j.cibles) || new Set(j.cibles.map((c) => c?.id)).size !== j.cibles.length
      || !Array.isArray(j.nouvellesCibles) || !j.nouvellesCibles.every(idSain)
      || new Set(j.nouvellesCibles).size !== j.nouvellesCibles.length
      || !Array.isArray(j.retirees) || !j.retirees.every(idSain)
      || !Array.isArray(j.acquis) || (j.acquis.length > 0 && !j.definitionConfirmee)
      || j.acquis.some((a) => !idSain(a?.id) || !compte(a.annotations) || !a.annotations
        || !compte(a.incluses) || a.incluses > a.annotations)
      || (j.motif !== undefined && typeof j.motif !== 'string')) throw new Error('Progression du renommage invalide.')
    for (const c of j.cibles) {
      if (!idSain(c.id) || !Object.hasOwn(j.corpusAvant.membership, c.id) || !['a-faire', 'confirme'].includes(c.etat)
        || (c.etat === 'confirme' && !j.definitionConfirmee) || (c.motif !== undefined && typeof c.motif !== 'string')) throw new Error('Cible du renommage invalide.')
    }
    if (verifierCopies) this.validerCopies(j)
    if (j.termine && (!j.definitionConfirmee || j.envoi || j.nouvellesCibles.length || j.cibles.some((c) => c.etat !== 'confirme'))) throw new Error('Clôture du renommage invalide.')
    const e = j.envoi
    if (!e) return
    if (j.termine || !etagImportWebDAVFort(e.etagAvant) || typeof e.avant !== 'string' || typeof e.apres !== 'string' || e.avant === e.apres) throw new Error('Envoi du renommage invalide.')
    if (e.chemin === 'corpus.crp') {
      if (j.definitionConfirmee) throw new Error('Définition déjà confirmée.')
      const avant = JSON.parse(e.avant) as CorpusFichier
      const apres = JSON.parse(e.apres)
      if (empreinteCorrespondance(avant) !== empreinteCorrespondance(j.corpusAvant)) throw new Error('Source du renommage invalide.')
      avant.reglesAnon[j.demande.regleId] = structuredClone(j.regleApres)
      if (empreinteCorrespondance(avant) !== empreinteCorrespondance(apres)) throw new Error('Publication du renommage invalide.')
    } else {
      const id = /^entretiens\/([^/]+)\.json$/.exec(e.chemin)?.[1]
      const c = j.cibles.find((c) => c.id === id)
      if (!j.definitionConfirmee || !c || c.etat !== 'a-faire') throw new Error('Publication de cible invalide.')
      const attendu = JSON.parse(c.apres), apres = JSON.parse(e.apres)
      attendu.lastModified = apres.lastModified
      if (empreinteCorrespondance(JSON.parse(c.avant)) !== empreinteCorrespondance(JSON.parse(e.avant))
        || empreinteCorrespondance(attendu) !== empreinteCorrespondance(apres)) throw new Error('Publication de cible invalide.')
    }
  }
  private validerCopies(j: LotRenommageWebDAV) {
    const corpus = structuredClone(j.corpusAvant)
    corpus.membership = Object.fromEntries(j.cibles.map((c) => [c.id, j.corpusAvant.membership[c.id]]))
    const plan = preparerRenommageAnon(corpus, j.cibles.map((c) => ({ id: c.id, titre: c.id, data: JSON.parse(c.avant) })), j.demande, [j.demande.nouveauPseudo])
    if (empreinteCorrespondance(plan.inventaire.apres) !== empreinteCorrespondance(j.regleApres)) throw new Error('Définition du renommage invalide.')
    for (const c of j.cibles) {
      const attendu = plan.entretiens.find((e) => e.id === c.id)?.apres
      const ligne = plan.inventaire.entretiens.find((e) => e.id === c.id)!
      if (!attendu || c.annotations !== ligne.renommages || c.incluses !== ligne.inclusesRenommees) throw new Error('Bilan du renommage invalide.')
      const apres = JSON.parse(c.apres)
      attendu.lastModified = apres.lastModified
      if (empreinteCorrespondance(attendu) !== empreinteCorrespondance(apres)) throw new Error('Copie du renommage invalide.')
    }
  }
}
