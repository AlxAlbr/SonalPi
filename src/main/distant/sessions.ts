/**
 *  La SESSION D'ÉCRITURE d'un entretien distant —
 *  le cycle complet :
 *
 *  ouvrir  : acquerir le verrou → GET du fichier SERVEUR (la version
 *  d'après-verrou fait foi) → mémoriser son ETag (garde de publication)
 *  écrire  : autosave local (miroir) uniquement — session marquée « sale »
 *  battre  : toutes les 60 s, preuve de vie ; échec → RÉTROGRADATION
 *  publier : toutes les 5 min si sale + « Publier maintenant » — PUT If-Match
 *  <etag serveur> sous verrou TOUJOURS tenu
 *  fermer  : publication finale PUIS déverrouillage — l'ordre est l'invariant
 *  central (un verrou ne se libère jamais sur un contenu non publié)
 *
 *  La rétrogradation et les publications sont signalées par callback (l'UI
 *  s'abonne) ; le renderer reste par ailleurs libre de consulter `etat()`.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join, dirname } from 'node:path'
import { MiroirWebDAV } from './miroirWebDAV'
import { ClientWebDAV, ErreurHttp, retirerGuillemets } from '../webdav/client'
import {
  PERIODE_BATTEMENT_MS,
  PERIODE_PUBLICATION_MS,
  estVerrouLibre,
  type ContenuVerrou,
} from '../verrous/types'
import { ProviderPutConditionnel, abandonneParCePoste, analyserContenu, rendreVerrouLibre } from '../verrous/providerPutConditionnel'
import { ecrireFichierDurable } from '../synchronisationDossier'
import { ProviderFilesLock } from '../verrous/providerFilesLock'
import type { GardePseudosWebDAV } from './gardePseudosWebDAV'
import type { VerrouProvider } from '../verrous/types'
import type { SessionCorrectionLocuteursWebDAV, IdentiteCorrectionSession } from './sessionCorrectionLocuteurs'
import { signaturePayloadEntretien } from '../../shared/entretien/renommageGlobal'
import { verifierPayloadRelecture } from '../../shared/entretien/identificationLocuteurs'
import type { ResultatObservationVerrous } from './coordination'
import type {
  EntreeVerrouPublic,
  EtatSessionPublic,
  RaisonDegradationSession,
  ResultatFermetureSession,
  ResultatFermetureToutes,
} from '../../shared/distant'
import {
  FORMAT_VERSION,
  referenceMediaDistant,
  type EntretienFichier,
  type PayloadEntretien,
} from '../../shared/format'

export interface IdentiteSession {
  userId: string
  machineId: string
  sessionId: string
}

export type EtatSession =
  | EtatSessionPublic
  /** Refus d'acquisition : lecture seule avec détenteur affichable. */
  | { etat: 'tenu-par-autrui'; tenuPar: ContenuVerrou | null }

interface SessionInterne {
  /** Le provider DE CETTE session : le protocole ne connaît que le contrat
   *  `VerrouProvider`, jamais la variante concrète. */
  provider: VerrouProvider
  cheminVerrou: string
  etagServeur: string | null // ETag du FICHIER entretien côté serveur (garde de publication)
  contenuPublie: string | null
  envoiIncertain?: { contenu: string; revision: number }
  /** Révisions monotones : une écriture arrivée pendant un PUT reste sale. */
  revision: number
  revisionPubliee: number
  /** Vrai si la copie locale ne diffère du contenu publié que par sa date d'enregistrement. */
  copieIdentique?: boolean
  /** Version du serveur modifiée ailleurs pendant l'ouverture : rien n'est envoyé avant le choix de l'utilisateur. */
  conflitDistant?: { etag: string; contenu: string; depuis: string }
  dernierPubli: string | null
  /** Limite locale au-delà de laquelle une panne de renouvellement suspend l'édition. */
  droitValideJusqua: number
  degrade: boolean
  correctionLocuteurs?: { avant: string }
}

const CHEMIN_ENTRETIEN = (id: string) => `entretiens/${id}.json`

/** Âge au-delà duquel un verrou illisible est jugé abandonné.
 *  Large devant le rafraîchissement d'un détenteur vivant et l'écart d'horloge avec le serveur. */
const DELAI_VERROU_ILLISIBLE_MS = 30 * 60_000
const dossierDe = (chemin: string) => chemin.slice(0, chemin.lastIndexOf('/'))
const nomDe = (chemin: string) => chemin.slice(chemin.lastIndexOf('/') + 1)

/** Retire les champs vides (null, chaîne vide, liste ou objet vide) des objets ;
 *  les éléments des listes sont conservés. */
function sansChampsVides(valeur: unknown): unknown {
  if (Array.isArray(valeur)) return valeur.map(sansChampsVides)
  if (!valeur || typeof valeur !== 'object') return valeur
  const resultat: Record<string, unknown> = {}
  for (const [cle, v] of Object.entries(valeur)) {
    const nettoye = sansChampsVides(v)
    const vide = nettoye === null || nettoye === undefined || nettoye === ''
      || (Array.isArray(nettoye) && nettoye.length === 0)
      || (typeof nettoye === 'object' && !Array.isArray(nettoye) && Object.keys(nettoye as object).length === 0)
    if (!vide) resultat[cle] = nettoye
  }
  return resultat
}

/** Id d'entretien porté par un chemin VERROUILLÉ — les deux conventions de
 *  variante (`entretiens/<id>.json` en A, `verrous/<id>.lock.json` en B). */
function idDe(cheminVerrou: string): string | null {
  const m = /^verrous\/(.+)\.lock\.json$/.exec(cheminVerrou)
  if (m) return m[1]
  const n = /^entretiens\/(.+)\.json$/.exec(cheminVerrou)
  return n ? n[1] : null
}

/** Options de construction : quelle VARIANTE de verrou. La variante
 *  est choisie par le main d'après la sonde capabilities — jamais demandée à
 *  l'utilisateur. Le protocole est identique ; seuls le provider et le
 *  chemin verrouillé diffèrent (fichier annexe ou fichier de données).
 */
export interface OptionsSessions {
  /** true = variante A (files_lock sur `entretiens/<id>.json`) ; false/absent
   *  = variante B (PUT conditionnel sur `verrous/<id>.lock.json`). */
  verrouNatif?: boolean
  /** Horloge injectable pour vérifier les échéances sans attendre en test. */
  maintenant?: () => number
  /** Validation des nouveaux choix liés contre la base publiée, sous verrou corpus. */
  gardePseudos?: GardePseudosWebDAV
}

export class SessionsDEntretien {
  private readonly sessions = new Map<string, SessionInterne>()
  /** Une rétrogradation reste visible jusqu'à la fermeture de l'entretien. */
  private readonly sessionsDegradees = new Set<string>()
  /** Pourquoi une session a été suspendue, pour l'expliquer à l'utilisateur. */
  private readonly raisonsDegradation = new Map<string, RaisonDegradationSession>()
  /** Contenu publié au moment de la suspension : une copie identique n'a rien à garder. */
  private readonly publiesALaSuspension = new Map<string, string>()
  /** File par entretien : acquisition, battement, publication et fermeture ne
   *  se chevauchent jamais. */
  private readonly operations = new Map<string, Promise<void>>()
  /** Dernier contenu lu de chaque fichier de réservation, par version, pour les badges. */
  private readonly verrousPublicsLus = new Map<string, { etag: string; texte: string }>()
  private minuteur: ReturnType<typeof setInterval> | null = null
  private fermetureGlobale = false
  private termine = false

  constructor(
    private readonly client: ClientWebDAV,
    private readonly miroir: MiroirWebDAV,
    private readonly identite: () => IdentiteSession,
    /** Notifications vers le renderer. */
    private readonly onRetrogradation?: (id: string) => void,
    private readonly onPublication?: (id: string, date: string) => void,
    private readonly options: OptionsSessions = {},
  ) {}

  /** Chemin VERROUILLÉ pour un entretien — le seul point où les variantes
   *  diffèrent physiquement : fichier annexe ou fichier de données. */
  private cheminVerrouDe(id: string): string {
    return this.options.verrouNatif ? CHEMIN_ENTRETIEN(id) : `verrous/${id}.lock.json`
  }

  private fabriquerProvider(): VerrouProvider {
    return this.options.verrouNatif
      ? new ProviderFilesLock(this.client, this.identite)
      : new ProviderPutConditionnel(this.client, this.identite)
  }

  /** Exécute une opération après les précédentes du même entretien. */
  private async serialiser<T>(id: string, operation: () => Promise<T>): Promise<T> {
    const precedente = this.operations.get(id) ?? Promise.resolve()
    let liberer!: () => void
    const verrou = new Promise<void>((resolve) => {
      liberer = resolve
    })
    const file = precedente.catch(() => {}).then(() => verrou)
    this.operations.set(id, file)
    await precedente.catch(() => {})
    try {
      return await operation()
    } finally {
      liberer()
      if (this.operations.get(id) === file) this.operations.delete(id)
    }
  }

  /** Ouvre une session d'écriture : verrou + GET serveur + garde. Idempotent
   *  pour un id déjà tenu par nous. */
  async ouvrir(id: string): Promise<EtatSession> {
    return this.serialiser(id, () => this.ouvrirInterne(id))
  }

  private async ouvrirInterne(id: string): Promise<EtatSession> {
    if (this.termine || this.fermetureGlobale) {
      throw new Error('Le gestionnaire de sessions est en cours de fermeture.')
    }
    if (this.sessionsDegradees.has(id)) return this.etatDegrade(id)
    const existante = this.sessions.get(id)
    if (existante) {
      if (existante.degrade) return { etat: 'degrade' }
      return {
        etat: 'a-nous',
        dernierPubli: existante.dernierPubli,
        sale: existante.revision > existante.revisionPubliee && !existante.copieIdentique,
        ...(existante.conflitDistant ? { conflitDistant: existante.conflitDistant.depuis } : {}),
      }
    }

    const provider = this.fabriquerProvider()
    const chemin = this.cheminVerrouDe(id)
    const acquisition = await provider.acquerir(chemin)
    if (!acquisition.ok) {
      return { etat: 'tenu-par-autrui', tenuPar: acquisition.tenuPar }
    }
    this.journalAjouter(id)

    // Enregistrer immédiatement le verrou acquis. Si le GET échoue et que la
    // libération compensatoire échoue aussi, fermerToutes pourra le reprendre.
    const session: SessionInterne = {
      provider,
      cheminVerrou: chemin,
      etagServeur: null,
      contenuPublie: null,
      revision: 0,
      revisionPubliee: 0,
      dernierPubli: null,
      droitValideJusqua: this.maintenant() + acquisition.dureeGarantieMs,
      degrade: false,
    }
    this.sessions.set(id, session)
    this.demarrerMinuteur()

    try {
      const cheminFichier = CHEMIN_ENTRETIEN(id)
      const etagServeur = await this.etagServeurDe(cheminFichier)
      if (etagServeur) {
        const contenu = await this.client.getTexte(cheminFichier)
        session.contenuPublie = contenu
        this.ecrireLocalFichier(join(this.miroir.dirLocal, cheminFichier), contenu)
        this.miroir.noterEtagPublie(cheminFichier, etagServeur)
      }
      session.etagServeur = etagServeur
      return { etat: 'a-nous', dernierPubli: null, sale: false }
    } catch (erreur) {
      try {
        await provider.liberer(chemin)
        this.retirerSession(id)
      } catch {
        // La session reste suivie afin que la fermeture globale puisse retenter.
      }
      throw erreur
    }
  }

  /** Confirme une image relue sans écraser une autosave plus récente. */
  confirmerSource(chemin: string, contenu: string, etag: string): void {
    const id = /^entretiens\/([^/]+)\.json$/.exec(chemin)?.[1]
    if (!id) throw new Error('Chemin de publication invalide.')
    const s = this.sessions.get(id)
    if (!s && !this.idsRecuperablesLocalement().includes(id)) {
      this.ecrireLocalFichier(join(this.miroir.dirLocal, chemin), contenu)
    }
    this.miroir.noterEtagPublie(chemin, etag)
    if (s?.envoiIncertain?.contenu === contenu) {
      s.etagServeur = etag; s.contenuPublie = contenu
      s.revisionPubliee = Math.max(s.revisionPubliee, s.envoiIncertain.revision)
      delete s.envoiIncertain
    }
  }

  /** Marque le contenu local comme non publié (appelé après chaque autosave). */
  noterSale(id: string): void {
    const s = this.sessions.get(id)
    if (!s || s.degrade) return
    // Un enregistrement qui ne change rien au contenu publié, comme celui qui suit l'ouverture,
    // garde sa vérification à la publication suivante, mais n'est pas présenté comme une modification.
    const etaitAJour = s.revision <= s.revisionPubliee || s.copieIdentique === true
    s.revision += 1
    s.copieIdentique = etaitAJour && !s.envoiIncertain && s.contenuPublie !== null && this.identiqueAuPublie(id, s.contenuPublie)
    if (!s.dernierPubli) s.dernierPubli = new Date().toISOString()
  }

  /** Vrai si la copie locale ne diffère du contenu publié que par sa date d'enregistrement. */
  private identiqueAuPublie(id: string, publie: string): boolean {
    try {
      return this.identiqueA(readFileSync(join(this.miroir.dirLocal, CHEMIN_ENTRETIEN(id)), 'utf8'), publie)
    } catch {
      return false
    }
  }

  /** Vrai si deux versions d'un entretien ne diffèrent que par leur date d'enregistrement.
   *  Un champ absent et le même champ vide, que l'éditeur ajoute à l'enregistrement, sont équivalents. */
  private identiqueA(texte: string, reference: string | null): boolean {
    if (reference === null) return false
    try {
      const contenu = (t: string) => {
        const { lastModified: _date, ...reste } = JSON.parse(t) as Record<string, unknown>
        return signaturePayloadEntretien(sansChampsVides(reste))
      }
      return contenu(texte) === contenu(reference)
    } catch {
      return false
    }
  }

  /** État public d'une session suspendue, avec sa raison quand elle est connue. */
  private etatDegrade(id: string): EtatSessionPublic {
    const raison = this.raisonsDegradation.get(id)
    return raison ? { etat: 'degrade', raison } : { etat: 'degrade' }
  }

  private oublierDegradation(id: string): void {
    this.sessionsDegradees.delete(id)
    this.raisonsDegradation.delete(id)
    this.publiesALaSuspension.delete(id)
  }

  /** Regarde si l'entretien ouvert a été modifié ailleurs, par exemple sur le site Nextcloud.
   *  Une simple requête sur la version suffit d'ordinaire ; le contenu n'est relu que si elle a changé.
   *  Une modification réelle est seulement notée : l'entretien ouvert n'est jamais remplacé sans choix de l'utilisateur. */
  private async verifierVersionDistante(id: string, s: SessionInterne): Promise<void> {
    if (s.conflitDistant || !s.etagServeur || s.contenuPublie === null || s.envoiIncertain) return
    let etag: string | null
    try {
      etag = (await this.client.informationFichier(CHEMIN_ENTRETIEN(id))).etag
    } catch {
      return // serveur muet : la vérification reprendra au tic suivant
    }
    if (!etag || retirerGuillemets(etag) === retirerGuillemets(s.etagServeur)) return
    try {
      await this.comparerVersionServeur(id, s)
    } catch {
      /* serveur muet : la vérification reprendra au tic suivant */
    }
  }

  /** Relit l'entretien sur le serveur. S'il porte toujours notre dernière publication, seule sa version a changé :
   *  on la retient et on renvoie vrai. Sinon il a été modifié ailleurs : on note le conflit et on renvoie faux. */
  private async comparerVersionServeur(id: string, s: SessionInterne): Promise<boolean> {
    const source = await this.client.getTexteAvecEtag(CHEMIN_ENTRETIEN(id))
    if (source.etag && source.contenu === s.contenuPublie) {
      s.etagServeur = source.etag
      return true
    }
    if (source.etag && !s.conflitDistant) {
      console.warn('[session] entretien modifié ailleurs pendant son ouverture :', id)
      s.conflitDistant = { etag: source.etag, contenu: source.contenu, depuis: new Date(this.maintenant()).toISOString() }
    }
    return false
  }

  /** Version du serveur d'un entretien modifié ailleurs pendant son ouverture, pour la montrer à l'utilisateur. */
  versionServeurEnConflit(id: string): EntretienFichier | null {
    const conflit = this.sessions.get(id)?.conflitDistant
    if (!conflit) return null
    try { return JSON.parse(conflit.contenu) as EntretienFichier } catch { return null }
  }

  /** Choix de l'utilisateur : sa version remplace celle modifiée ailleurs, puis est envoyée aussitôt. */
  async garderMaVersion(id: string): Promise<{ ok: boolean; raison?: string }> {
    return this.serialiser(id, async () => {
      const s = this.sessions.get(id)
      const conflit = s?.conflitDistant
      if (!s || !conflit || s.degrade) return { ok: false, raison: 'aucun conflit' }
      s.etagServeur = conflit.etag
      s.contenuPublie = conflit.contenu
      delete s.conflitDistant
      s.copieIdentique = false
      if (s.revision <= s.revisionPubliee) s.revision = s.revisionPubliee + 1
      return this.publierInterne(id)
    })
  }

  /** Choix de l'utilisateur : la version du serveur remplace la sienne sur ce poste.
   *  Renvoie cette version pour que l'écran l'affiche. */
  async prendreVersionServeur(id: string): Promise<EntretienFichier> {
    return this.serialiser(id, async () => {
      const s = this.sessions.get(id)
      const conflit = s?.conflitDistant
      if (!s || !conflit || s.degrade) throw new Error('Cet entretien n’attend plus de choix de version.')
      const version = JSON.parse(conflit.contenu) as EntretienFichier
      const chemin = CHEMIN_ENTRETIEN(id)
      this.ecrireLocalFichier(join(this.miroir.dirLocal, chemin), conflit.contenu)
      this.miroir.noterEtagPublie(chemin, conflit.etag)
      s.etagServeur = conflit.etag
      s.contenuPublie = conflit.contenu
      s.revisionPubliee = s.revision
      s.copieIdentique = false
      delete s.conflitDistant
      return version
    })
  }

  async lireCandidatLocuteurs(id: string) {
    return this.serialiser(id, async () => {
      const s = this.sessions.get(id)
      if (!s || s.degrade || s.envoiIncertain || !s.contenuPublie || !s.etagServeur) throw new Error('Rouvrez cet entretien avant de modifier ses locuteurs.')
      return { entretienId: id, avant: s.contenuPublie, etag: s.etagServeur, candidat: readFileSync(join(this.miroir.dirLocal, CHEMIN_ENTRETIEN(id)), 'utf8') }
    })
  }

  /** Prête le droit courant après publication des saisies, sans fermer ni rouvrir l’entretien. */
  async corrigerLocuteurs(id: string, verifier: (avant: PayloadEntretien, apres: EntretienFichier) => void,
    executer: (session: SessionCorrectionLocuteursWebDAV) => Promise<{ contenu: string; etag: string }>): Promise<EntretienFichier> {
    return this.serialiser(id, async () => {
      const s = this.sessions.get(id)
      if (!s || s.degrade || s.correctionLocuteurs) throw new Error('Rouvrez cet entretien avant de modifier ses locuteurs.')
      const traceLocale = this.lireJournal()[id]
      if (!traceLocale) throw new Error('Le suivi de cet entretien est indisponible. Aucun locuteur modifié.')
      const publication = await this.publierInterne(id)
      if (!publication.ok || !s.contenuPublie || !s.etagServeur) throw new Error('Les dernières saisies ne peuvent pas être publiées. Aucun locuteur modifié.')
      const fichier = join(this.miroir.dirLocal, CHEMIN_ENTRETIEN(id)), avant = s.contenuPublie, revision = s.revision
      if (signaturePayloadEntretien(JSON.parse(readFileSync(fichier, 'utf8'))) !== signaturePayloadEntretien(JSON.parse(avant))) throw new Error('Les dernières saisies ont changé. Attendez leur enregistrement avant de poursuivre.')
      const { formatVersion: _v, lastModified: _d, ...payload } = JSON.parse(avant) as EntretienFichier
      s.correctionLocuteurs = { avant }
      let engagee = false
      try {
        const resultat = await executer({ identite: { entretienId: id, ...this.identite(), traceLocale }, avant, etag: s.etagServeur,
          engager: () => { engagee = true },
          verifier: () => {
            if (this.sessions.get(id) !== s || s.degrade || s.revision !== revision || this.maintenant() >= s.droitValideJusqua) throw new Error('Le droit de modifier cet entretien a changé. Rouvrez le corpus avant de poursuivre.')
          },
          verifierResultat: (apres) => verifier(payload, apres),
          reservation: { provider: s.provider, chemin: s.cheminVerrou, empruntee: true,
            battre: async () => {
              const debut = this.maintenant(), preuve = await s.provider.battre(s.cheminVerrou)
              if (preuve.ok) s.droitValideJusqua = debut + preuve.dureeGarantieMs
              return preuve
            },
          },
        })
        const apres = JSON.parse(resultat.contenu) as EntretienFichier
        verifier(payload, apres)
        const actuel = signaturePayloadEntretien(JSON.parse(readFileSync(fichier, 'utf8')))
        if (s.revision !== revision || (actuel !== signaturePayloadEntretien(JSON.parse(avant)) && actuel !== signaturePayloadEntretien(apres))) throw new Error('La copie locale a changé. Elle est conservée avant toute reprise.')
        this.ecrireLocalFichier(fichier, resultat.contenu); this.miroir.noterEtagPublie(CHEMIN_ENTRETIEN(id), resultat.etag)
        s.contenuPublie = resultat.contenu; s.etagServeur = resultat.etag; s.revisionPubliee = revision
        s.dernierPubli = new Date(this.maintenant()).toISOString(); delete s.correctionLocuteurs
        return apres
      } catch (e) {
        if (engagee) { s.degrade = true; this.revoquerEcriture?.(id); this.onRetrogradation?.(id) }
        else delete s.correctionLocuteurs
        throw e
      }
    })
  }

  correctionLocuteursEnAttente(id: string): boolean { return !!this.sessions.get(id)?.correctionLocuteurs }

  /** Écarte seulement une ancienne session dont toutes les saisies étaient déjà publiées. */
  async isolerCorrectionInterrompue(trace: { session: IdentiteCorrectionSession; avant: string; apres: string; terminee: boolean }): Promise<void> {
    const { session, avant, apres } = trace, id = session.entretienId
    if (this.sessions.has(id) || this.lireJournal()[id] !== session.traceLocale) return
    if (session.userId !== this.identite().userId || session.machineId !== this.identite().machineId) throw new Error('La session conservée appartient à un autre poste. Conservez sa copie pour l’assistance.')
    const fichier = join(this.miroir.dirLocal, CHEMIN_ENTRETIEN(id)), contenu = signaturePayloadEntretien(JSON.parse(readFileSync(fichier, 'utf8')))
    if (contenu !== signaturePayloadEntretien(JSON.parse(avant)) && contenu !== signaturePayloadEntretien(JSON.parse(apres))) {
      if (trace.terminee) return
      throw new Error('Des saisies locales restent à préserver. La correction ne peut pas reprendre automatiquement.')
    }
    if (!this.options.verrouNatif) {
      const chemin = this.cheminVerrouDe(id)
      try {
        const source = await this.client.getTexteAvecEtag(chemin), verrou = JSON.parse(source.contenu) as IdentiteSession
        if (source.etag && verrou.userId === session.userId && verrou.machineId === session.machineId && verrou.sessionId === session.sessionId) await rendreVerrouLibre(this.client, chemin, source.etag)
      } catch (e) { if (!(e instanceof ErreurHttp && [404, 412].includes(e.statut))) throw e }
    }
    // Un verrou natif ne permet pas de distinguer deux postes du même compte.
    this.journalRetirer(id)
  }

  /** Publication : PUT If-Match sous verrou toujours tenu. */
  async publier(id: string): Promise<{ ok: boolean; raison?: string }> {
    return this.serialiser(id, () => this.publierInterne(id))
  }

  /** Publication interne d’une transaction qui détient déjà le verrou corpus. */
  async publierSousVerrouCorpus(id: string, provider: ProviderPutConditionnel): Promise<{ ok: boolean; raison?: string }> {
    return this.serialiser(id, () => this.publierInterne(id, provider))
  }

  private async publierInterne(id: string, providerCorpus?: ProviderPutConditionnel): Promise<{ ok: boolean; raison?: string }> {
    const s = this.sessions.get(id)
    if (!s) return { ok: false, raison: 'aucune session' }
    await this.options.gardePseudos?.reconcilier()
    if (s.degrade) return { ok: false, raison: 'divergence' }
    // Entretien modifié ailleurs : rien n'est envoyé avant le choix de l'utilisateur.
    if (s.conflitDistant) return { ok: false, raison: 'conflit-distant' }
    if (this.maintenant() > s.droitValideJusqua) {
      await this.degraderInterne(id)
      return { ok: false, raison: 'droit-expire' }
    }
    if (s.revision <= s.revisionPubliee) return { ok: true }
    const revisionPubliee = s.revision
    const cheminFichier = CHEMIN_ENTRETIEN(id)
    let contenu = readFileSync(join(this.miroir.dirLocal, cheminFichier), 'utf8')
    // Revenir exactement à la base publiée ne remet aucun ancien lien sur le serveur.
    if (contenu === s.contenuPublie) {
      if (!(await this.comparerVersionServeur(id, s))) {
        if (s.conflitDistant) return { ok: false, raison: 'conflit-distant' }
        await this.degraderInterne(id, false, 'conflit')
        return { ok: false, raison: 'divergence' }
      }
      if (s.degrade || this.maintenant() > s.droitValideJusqua) return { ok: false, raison: 'droit-expire' }
      s.revisionPubliee = Math.max(s.revisionPubliee, revisionPubliee)
      return { ok: true }
    }
    if (s.contenuPublie !== null && contenu !== s.contenuPublie && Buffer.byteLength(contenu) === Buffer.byteLength(s.contenuPublie)) contenu += '\n'
    const envoi = (garantir: () => void) => this.publierContenu(id, s, contenu, revisionPubliee, garantir)
    if (this.options.gardePseudos) {
      if (s.contenuPublie === null) throw new Error('La base publiée de l’entretien est indisponible. Aucun PUT envoyé.')
      return providerCorpus
        ? this.options.gardePseudos.publierSousVerrou(contenu, s.contenuPublie, envoi, providerCorpus, cheminFichier)
        : this.options.gardePseudos.publier(contenu, s.contenuPublie, envoi, cheminFichier)
    }
    return envoi(() => {})
  }

  private async publierContenu(id: string, s: SessionInterne, contenu: string, revisionPubliee: number, garantir: () => void,
    nouvelleVersion = false): Promise<{ ok: boolean; raison?: string }> {
    const cheminFichier = CHEMIN_ENTRETIEN(id)
    if (this.maintenant() > s.droitValideJusqua) {
      await this.degraderInterne(id)
      return { ok: false, raison: 'droit-expire' }
    }
    if (this.options.gardePseudos && this.maintenant() + 60_000 >= s.droitValideJusqua) return { ok: false, raison: 'Le verrou entretien va expirer. Attendez son prochain battement.' }
    garantir()
    try {
      s.envoiIncertain = { contenu, revision: revisionPubliee }
      const nouveauEtag = await this.client.putTexte(
        cheminFichier,
        contenu,
        s.etagServeur ? { ifMatch: s.etagServeur } : {},
      )
      const etagFinal = nouveauEtag ?? (await this.etagServeurDe(cheminFichier)) ?? ''
      this.miroir.noterEtagPublie(cheminFichier, etagFinal)
      s.etagServeur = etagFinal || null
      s.contenuPublie = contenu
      delete s.envoiIncertain
      // Une écriture arrivée pendant le PUT porte une révision supérieure et
      // reste donc sale pour la publication suivante.
      s.revisionPubliee = Math.max(s.revisionPubliee, revisionPubliee)
      s.dernierPubli = new Date().toISOString()
      this.onPublication?.(id, s.dernierPubli)
      return { ok: true }
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 412) {
        delete s.envoiIncertain
        // Certains serveurs changent la version annoncée sans que le contenu change :
        // si le serveur porte toujours notre dernière publication, on renvoie sur sa version actuelle.
        const memeContenu = await this.comparerVersionServeur(id, s).catch(() => false)
        if (memeContenu && !nouvelleVersion) return this.publierContenu(id, s, contenu, revisionPubliee, garantir, true)
        // Modifié ailleurs : la version locale est gardée et l'utilisateur choisira.
        if (s.conflitDistant) return { ok: false, raison: 'conflit-distant' }
        await this.degraderInterne(id, false, 'conflit')
        return { ok: false, raison: 'divergence' }
      }
      if (e instanceof ErreurHttp) throw e
      const etagConfirme = await this.confirmerPublicationIncertaine(
        cheminFichier,
        contenu,
        s.etagServeur,
      )
      if (!etagConfirme) throw e
      this.miroir.noterEtagPublie(cheminFichier, etagConfirme)
      s.etagServeur = etagConfirme
      s.contenuPublie = contenu
      delete s.envoiIncertain
      s.revisionPubliee = Math.max(s.revisionPubliee, revisionPubliee)
      s.dernierPubli = new Date().toISOString()
      this.onPublication?.(id, s.dernierPubli)
      return { ok: true }
    }
  }

  private async confirmerPublicationIncertaine(
    chemin: string,
    contenuTente: string,
    etagAvant: string | null,
  ): Promise<string | null> {
    try {
      const etag = await this.etagServeurDe(chemin)
      if (!etag || etag === etagAvant) return null
      return await this.client.getTexte(chemin) === contenuTente ? etag : null
    } catch {
      return null
    }
  }

  /** Ferme après publication finale, puis libère le verrou. Une erreur garde
   *  la session suivie et n'est jamais présentée comme une réussite. */
  async fermer(id: string): Promise<ResultatFermetureSession> {
    return this.serialiser(id, () => this.fermerInterne(id))
  }

  private async fermerInterne(id: string): Promise<ResultatFermetureSession> {
    const s = this.sessions.get(id)
    if (!s) {
      this.oublierDegradation(id)
      return { fermee: true }
    }
    while (!s.correctionLocuteurs && !s.degrade && s.revision > s.revisionPubliee) {
      try {
        const publication = await this.publierInterne(id)
        if (!publication.ok && publication.raison !== 'divergence') {
          return { fermee: false, raison: 'publication', message: publication.raison }
        }
      } catch (e) {
        return {
          fermee: false,
          raison: 'publication',
          message: e instanceof Error ? e.message : String(e),
        }
      }
    }
    try {
      await s.provider.liberer(s.cheminVerrou)
    } catch (e) {
      return {
        fermee: false,
        raison: 'liberation',
        message: e instanceof Error ? e.message : String(e),
      }
    }
    this.retirerSession(id)
    this.oublierDegradation(id)
    return { fermee: true }
  }

  /** Ferme toutes les sessions et acquitte aussi les états dégradés. */
  async fermerToutes(): Promise<ResultatFermetureToutes> {
    this.fermetureGlobale = true
    const fermees: string[] = []
    const bloquees: ResultatFermetureToutes['bloquees'] = []
    const ids = new Set([...this.sessions.keys(), ...this.sessionsDegradees])
    for (const id of ids) {
      const resultat = await this.fermer(id)
      if (resultat.fermee) fermees.push(id)
      else bloquees.push({ id, raison: resultat.raison, message: resultat.message })
    }
    if (bloquees.length > 0) this.fermetureGlobale = false
    return { fermees, bloquees }
  }

  /** Arrêt terminal : aucune session ni opération ne peut être oubliée. */
  dispose(): void {
    if (this.sessions.size > 0 || this.sessionsDegradees.size > 0 || this.operations.size > 0) {
      throw new Error('Des sessions ou opérations sont encore actives.')
    }
    this.termine = true
    this.arreterMinuteur()
  }

  private retirerSession(id: string): void {
    this.journalRetirer(id)
    this.sessions.delete(id)
    if (this.sessions.size === 0) this.arreterMinuteur()
  }

  /** État consultable par l'UI. */
  etat(id: string): EtatSessionPublic {
    if (this.sessionsDegradees.has(id)) return this.etatDegrade(id)
    const s = this.sessions.get(id)
    if (!s) return { etat: 'aucune' }
    if (s.degrade) return { etat: 'degrade' }
    return {
      etat: 'a-nous',
      dernierPubli: s.dernierPubli,
      sale: s.revision > s.revisionPubliee && !s.copieIdentique,
      ...(s.conflitDistant ? { conflitDistant: s.conflitDistant.depuis } : {}),
    }
  }

  /** Transaction courte sur un entretien fermé : verrou, GET frais, mutation,
   *  PUT conditionnel, puis libération. */
  async modifierEntretienFerme<T>(
    id: string,
    mutation: (data: EntretienFichier) => T,
  ): Promise<{ ok: true; resultat: T } | { ok: false; raison: string }> {
    return this.serialiser(id, async () => {
      if (this.sessions.has(id)) return { ok: false, raison: 'session-active' }
      const ouverture = await this.ouvrirInterne(id)
      if (ouverture.etat !== 'a-nous') {
        return { ok: false, raison: ouverture.etat === 'tenu-par-autrui' ? 'tenu-par-autrui' : 'session-degradee' }
      }
      let resultat!: T
      const abs = join(this.miroir.dirLocal, CHEMIN_ENTRETIEN(id))
      const contenuAvant = readFileSync(abs, 'utf8')
      let contenuTente: string | null = null
      try {
        const data = JSON.parse(contenuAvant) as EntretienFichier
        resultat = mutation(data)
        data.lastModified = new Date().toISOString()
        contenuTente = JSON.stringify(data, null, 2)
        this.ecrireLocalFichier(abs, contenuTente)
        this.noterSale(id)
        const publication = await this.publierInterne(id)
        if (!publication.ok) {
          await this.restaurerEntretienCourt(id, contenuAvant)
          const fermeture = await this.fermerInterne(id)
          if (!fermeture.fermee) return { ok: false, raison: fermeture.raison }
          return { ok: false, raison: publication.raison ?? 'publication' }
        }
      } catch (e) {
        const reconciliation = contenuTente
          ? await this.reconcilierEntretienCourt(id, contenuTente, contenuAvant)
          : false
        const session = this.sessions.get(id)
        if (session) session.revisionPubliee = session.revision
        const fermeture = await this.fermerInterne(id)
        if (!fermeture.fermee) {
          throw new Error(
            `${e instanceof Error ? e.message : String(e)}; verrou non libéré (${fermeture.raison}).`,
          )
        }
        if (reconciliation) return { ok: true, resultat }
        throw e
      }
      const fermeture = await this.fermerInterne(id)
      if (!fermeture.fermee) return { ok: false, raison: fermeture.raison }
      return { ok: true, resultat }
    })
  }

  /** Relit un PUT court incertain. Un contenu identique confirme le commit. */
  private async reconcilierEntretienCourt(
    id: string,
    contenuTente: string,
    contenuAvant: string,
  ): Promise<boolean> {
    const chemin = CHEMIN_ENTRETIEN(id)
    try {
      const etag = await this.etagServeurDe(chemin)
      if (!etag) {
        this.ecrireLocalFichier(join(this.miroir.dirLocal, chemin), contenuAvant)
        return false
      }
      const contenuServeur = await this.client.getTexte(chemin)
      this.ecrireLocalFichier(join(this.miroir.dirLocal, chemin), contenuServeur)
      this.miroir.noterEtagPublie(chemin, etag)
      const session = this.sessions.get(id)
      if (session) {
        session.etagServeur = etag
        session.contenuPublie = contenuServeur
      }
      return contenuServeur === contenuTente
    } catch {
      this.ecrireLocalFichier(join(this.miroir.dirLocal, chemin), contenuAvant)
      return false
    }
  }

  /** Restaure la version serveur après le refus certain d'une transaction courte. */
  private async restaurerEntretienCourt(id: string, contenuAvant: string): Promise<void> {
    const chemin = CHEMIN_ENTRETIEN(id)
    try {
      const etag = await this.etagServeurDe(chemin)
      if (!etag) throw new Error('Entretien distant absent.')
      const contenuServeur = await this.client.getTexte(chemin)
      this.ecrireLocalFichier(join(this.miroir.dirLocal, chemin), contenuServeur)
      this.miroir.noterEtagPublie(chemin, etag)
    } catch {
      this.ecrireLocalFichier(join(this.miroir.dirLocal, chemin), contenuAvant)
    }
  }

  /** Désignation audio distante sur un entretien fermé. */
  async designerAudio(
    id: string,
    cheminAudio: string,
  ): Promise<{ ok: boolean; raison?: string }> {
    const resultat = await this.modifierEntretienFerme(id, (data) => {
      data.meta ??= { valeursGen: {}, audioRef: null }
      data.meta.audioDistant = referenceMediaDistant(cheminAudio)
    })
    return resultat.ok ? { ok: true } : resultat
  }

  /* ── Minuterie unique : battements + publications périodiques ────────────*/

  private demarrerMinuteur(): void {
    if (this.minuteur) return
    this.minuteur = setInterval(() => {
      void this.tic()
    }, PERIODE_BATTEMENT_MS)
    ;(this.minuteur as unknown as { unref?: () => void }).unref?.()
  }

  private arreterMinuteur(): void {
    if (this.minuteur) {
      clearInterval(this.minuteur)
      this.minuteur = null
    }
  }

  private maintenant(): number {
    return this.options.maintenant?.() ?? Date.now()
  }

  /** Un tick du minuteur — public pour les tests. */
  async tic(): Promise<void> {
    const maintenant = this.maintenant()
    for (const id of [...this.sessions.keys()]) {
      await this.serialiser(id, async () => {
        const s = this.sessions.get(id)
        if (!s || s.degrade) return
        try {
          const b = await s.provider.battre(s.cheminVerrou)
          if (!b.ok) {
            await this.degraderInterne(id, true)
            return
          }
          s.droitValideJusqua = this.maintenant() + b.dureeGarantieMs
        } catch {
          if (this.maintenant() > s.droitValideJusqua) {
            await this.degraderInterne(id)
          }
          return
        }
        await this.verifierVersionDistante(id, s)
        if (
          s.revision > s.revisionPubliee &&
          s.dernierPubli !== null &&
          maintenant - Date.parse(s.dernierPubli) >= PERIODE_PUBLICATION_MS - 1000
        ) {
          await this.publierInterne(id).catch(() => {})
        }
      })
    }
  }

  /** Rétrogradation : retire le droit d'écrire, conserve une copie locale,
   *  puis tente de libérer. L'état reste visible jusqu'à sa fermeture. */
  private async degraderInterne(id: string, verrouPerdu = false, raison?: RaisonDegradationSession): Promise<void> {
    const s = this.sessions.get(id)
    if (!s || s.degrade) return
    s.degrade = true
    this.sessionsDegradees.add(id)
    if (raison) this.raisonsDegradation.set(id, raison)
    if (s.contenuPublie !== null) this.publiesALaSuspension.set(id, s.contenuPublie)
    this.revoquerEcriture?.(id)
    this.onRetrogradation?.(id)
    try {
      const brut = readFileSync(join(this.miroir.dirLocal, CHEMIN_ENTRETIEN(id)), 'utf8')
      // Une copie identique à la dernière publication ne contient aucun travail à garder.
      if (!this.identiqueA(brut, s.contenuPublie)) this.ecrireCopieRecuperation(id, brut)
    } catch {
      /* Rien à mettre de côté. */
    }
    if (verrouPerdu) {
      this.retirerSession(id)
      return
    }
    try {
      await s.provider.liberer(s.cheminVerrou)
      this.retirerSession(id)
    } catch {
      // La session active reste suivie afin que la fermeture retente la libération.
    }
  }
  revoquerEcriture?: (id: string) => void

  /** Préserve le dernier état du renderer sans le remettre dans le miroir publiable. */
  preserverRecuperation(id: string, payload: PayloadEntretien): boolean {
    const correction = this.sessions.get(id)?.correctionLocuteurs
    if (correction) {
      try { verifierPayloadRelecture(payload, JSON.parse(correction.avant) as EntretienFichier); return true } catch { return false }
    }
    if (!this.sessionsDegradees.has(id)) return false
    const fichier: EntretienFichier = {
      ...payload,
      formatVersion: FORMAT_VERSION,
      lastModified: new Date(this.maintenant()).toISOString(),
    }
    const brut = JSON.stringify(fichier, null, 2)
    if (this.identiqueA(brut, this.publiesALaSuspension.get(id) ?? null)) return true
    return this.ecrireCopieRecuperation(id, brut)
  }

  private ecrireCopieRecuperation(id: string, brut: string): boolean {
    try {
      const dossierSessions = join(this.miroir.dirLocal, 'sessions')
      mkdirSync(dossierSessions, { recursive: true })
      while (true) {
        try {
          writeFileSync(
            join(
              dossierSessions,
              `${id}.divergence-${this.identite().sessionId}.copie-${randomUUID()}.json`,
            ),
            brut,
            { encoding: 'utf8', flag: 'wx' },
          )
          return true
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
        }
      }
    } catch {
      return false
    }
  }

  /** Ids retrouvés dans le journal local avant toute lecture distante. */
  idsRecuperablesLocalement(): string[] {
    return Object.keys(this.lireJournal())
  }

  /** Ids des entretiens DONT NOUS tenons le verrou — passés au pull comme
   *  exclusions (le miroir n'écrase jamais une copie de travail sous verrou). */
  idsTenus(): string[] {
    return [...this.sessions.keys()]
  }

  /* ── Copies de DIVERGENCE (fusion assistée) ─────────────────────────────
   *  Une rétrogradation (publication 412) met la copie locale de côté hors
   *  serveur. Un id propre préserve les divergences successives d'une session.
   *  Les anciens noms restent acceptés.
   *  ───────────────────────────────────────────────────────────────────────*/

  private readonly REGEX_DIVERGENCE =
    /^sessions\/([^/]+)\.divergence-([^/]+?)(?:\.copie-([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}))?\.json$/i

  /** Les copies de divergence de CE POSTE (toutes sessions confondues). */
  listerDivergences(): { chemin: string; id: string; sessionId: string; date: string }[] {
    const dossier = join(this.miroir.dirLocal, 'sessions')
    try {
      return readdirSync(dossier)
        .map((nom) => this.REGEX_DIVERGENCE.exec(`sessions/${nom}`))
        .filter((m): m is RegExpExecArray => !!m)
        .map((m) => ({
          chemin: m[0],
          id: m[1],
          sessionId: m[2],
          date: statSync(join(this.miroir.dirLocal, m[0])).mtime.toISOString(),
        }))
        .sort((a, b) => (a.date < b.date ? -1 : 1))
    } catch {
      return [] // pas encore de dossier sessions : aucune divergence
    }
  }

  /** Contenu d'une copie de divergence (null = absente/corrompue). Le chemin
   *  est validé contre la convention ci-dessus — jamais de traversal. */
  lireDivergence(chemin: string): EntretienFichier | null {
    if (!this.REGEX_DIVERGENCE.test(chemin)) return null
    try {
      return JSON.parse(readFileSync(join(this.miroir.dirLocal, chemin), 'utf8')) as EntretienFichier
    } catch {
      return null
    }
  }

  /** Jette une copie (choix explicite du dialogue — jamais automatique). */
  supprimerDivergence(chemin: string): void {
    if (!this.REGEX_DIVERGENCE.test(chemin)) return
    try {
      unlinkSync(join(this.miroir.dirLocal, chemin))
    } catch (e) {
      // Déjà partie : idempotent. Tout autre échec est signalé, pour que la copie ne revienne pas sans explication.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }

  /** Liste des verrous orphelins (crash sans libération) — matière du dialogue
   *  « reprendre / abandonner ».
   *  Variante B : un orphelin = verrou de NOTRE machine mais d'une AUTRE
   *  session (sessionId aléatoire par lancement : un verrou n'est jamais
   *  hérité) — détection par lecture des fichiers `verrous/`.
   *  Variante A : le serveur n'enregistre ni machine ni session → détection
   *  par le JOURNAL LOCAL des verrous tenus (tenu à jour à ouvrir/fermer),
   *  croisé avec l'état réel du serveur (encore verrouillé ?).
   */
  async orphelins(): Promise<{ cheminVerrou: string; id: string; verrou: ContenuVerrou }[]> {
    if (this.options.verrouNatif) return await this.orphelinsNatifs()
    const out: { cheminVerrou: string; id: string; verrou: ContenuVerrou }[] = []
    try {
      const liste = await this.client.propfind('verrous')
      for (const e of liste.filter((x) => !x.dossier && x.chemin.endsWith('.lock.json'))) {
        try {
          const brut = await this.client.getTexte(`verrous/${e.chemin}`)
          if (estVerrouLibre(brut)) continue
          const v = analyserContenu(brut)
          if (!v) {
            console.warn('[verrou] illisible, ignoré dans la liste des sessions interrompues :', e.chemin)
            continue
          }
          if (v.machineId === this.identite().machineId && v.sessionId !== this.identite().sessionId) {
            const m = /^verrous\/(.+)\.lock\.json$/.exec(`verrous/${e.chemin}`)
            if (m) out.push({ cheminVerrou: `verrous/${e.chemin}`, id: m[1], verrou: v })
          }
        } catch (erreur) {
          console.warn('[verrou] illisible, ignoré dans la liste des sessions interrompues :', e.chemin, erreur)
        }
      }
    } catch {
      /* pas de dossier verrous : aucun orphelin */
    }
    return out
  }

  /** Relit une seule réservation proposée dans le dialogue de reprise.
   *  'absent' si elle a déjà été levée, null si elle n'est pas une session interrompue de ce poste.
   *  Une panne du serveur remonte, au lieu de faire passer la réservation pour étrangère. */
  async orphelin(cheminVerrou: string): Promise<{ cheminVerrou: string; id: string; verrou: ContenuVerrou } | 'absent' | null> {
    if (this.options.verrouNatif) return (await this.orphelinsNatifs()).find((o) => o.cheminVerrou === cheminVerrou) ?? null
    const id = /^verrous\/(.+)\.lock\.json$/.exec(cheminVerrou)?.[1]
    if (!id || id === 'corpus') return null
    const verrou = await this.lireVerrou(cheminVerrou)
    if (!verrou) return 'absent'
    if (verrou.machineId !== this.identite().machineId || verrou.sessionId === this.identite().sessionId) return null
    return { cheminVerrou, id, verrou }
  }

  /** Orphelins VARIANTE A : entrées du journal local dont le fichier est
   *  ENCORE verrouillé côté serveur (sinon : libéré entre-temps — entrée
   *  purgée silencieusement). Le détenteur affiché est l'utilisateur Nextcloud
   *  de notre propre identité (le serveur ne sait pas plus). */
  private async orphelinsNatifs(): Promise<{
    cheminVerrou: string
    id: string
    verrou: ContenuVerrou
  }[]> {
    const out: { cheminVerrou: string; id: string; verrou: ContenuVerrou }[] = []
    for (const [id, acquiredAt] of Object.entries(this.lireJournal())) {
      const cheminFichier = CHEMIN_ENTRETIEN(id)
      let etat = null
      try {
        etat = await this.client.etatVerrouNatif(cheminFichier)
      } catch {
        continue // réseau : retenter au prochain passage
      }
      if (!etat || !etat.verrouille) {
        this.journalRetirer(id) // déjà libéré (fermeture propre ? nettoyage admin ?)
        continue
      }
      out.push({
        cheminVerrou: cheminFichier,
        id,
        verrou: {
          userId: etat.owner || this.identite().userId,
          machineId: this.identite().machineId,
          sessionId: '', // non enregistré côté serveur en variante A
          acquiredAt,
          refreshedAt: acquiredAt,
          ttl: etat.timeout && etat.timeout > 0 ? etat.timeout : 3600,
        },
      })
    }
    return out
  }

  /** Relit un verrou en réessayant sur panne passagère ; null s'il est absent ou mal formé. */
  private lireVerrou(chemin: string): Promise<ContenuVerrou | null> {
    return new ProviderPutConditionnel(this.client, this.identite).etat(chemin)
  }

  /** Rend libre le verrou des définitions laissé par un plantage de ce poste.
   *  Seulement s'il est périmé ou posé avant le lancement actuel : personne ne s'en sert alors plus.
   *  La suppression est conditionnée à la version lue, pour ne jamais effacer un verrou repris entre-temps.
   *  L'appelant vérifie au préalable qu'aucune opération locale n'est à reprendre.
   */
  async libererVerrouCorpusPerime(): Promise<boolean> {
    const chemin = 'verrous/corpus.lock.json'
    let lu: { contenu: string; etag: string | null }
    try {
      lu = await this.client.getTexteAvecEtag(chemin)
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 404) return false
      if (e instanceof ErreurHttp && e.statut >= 500) return await this.libererVerrouCorpusIllisible(chemin)
      throw e
    }
    let v: Partial<ContenuVerrou>
    try {
      v = JSON.parse(lu.contenu) as Partial<ContenuVerrou>
    } catch {
      return await this.libererVerrouCorpusIllisible(chemin)
    }
    console.info('[verrou corpus] observé à l’ouverture :', lu.contenu.replace(/\s+/g, ' '), 'etag', lu.etag)
    if (!lu.etag || typeof v.refreshedAt !== 'string' || typeof v.ttl !== 'number'
      || v.machineId !== this.identite().machineId || v.sessionId === this.identite().sessionId
      || !abandonneParCePoste(v as ContenuVerrou)) return false
    try {
      await rendreVerrouLibre(this.client, chemin, lu.etag)
    } catch (e) {
      if (e instanceof ErreurHttp && (e.statut === 404 || e.statut === 412)) return false
      throw e
    }
    return true
  }

  /** Un verrou que le serveur ne sait plus relire (fichier abîmé par un plantage) ne dit pas qui le tient.
   *  Son âge suffit : un détenteur vivant le réécrit au moins chaque minute.
   *  Il est donc rendu libre s'il n'a pas changé depuis longtemps, toujours sous condition de la version observée. */
  private async libererVerrouCorpusIllisible(chemin: string): Promise<boolean> {
    const entree = (await this.client.propfind(dossierDe(chemin))).find((e) => e.chemin === nomDe(chemin))
    console.info('[verrou corpus] illisible, observé :', JSON.stringify(entree ?? null))
    if (!entree?.etag || !entree.dernierModifie) return false
    const age = Date.now() - Date.parse(entree.dernierModifie)
    if (!(age > DELAI_VERROU_ILLISIBLE_MS)) return false
    try {
      await rendreVerrouLibre(this.client, chemin, entree.etag)
    } catch (e) {
      if (e instanceof ErreurHttp && (e.statut === 404 || e.statut === 412)) return false
      throw e
    }
    return true
  }

  /** Abandon explicite d'un orphelin (choix « abandonner » du dialogue) :
   *  déverrouille SANS publier — la copie locale du miroir reste en place et
   *  repartira en divergence si elle resurgit plus tard.
   */
  async abandonnerOrphelin(cheminVerrou: string): Promise<void> {
    await this.libererVerrouOrphelin(cheminVerrou)
  }

  /** Reprise d'un orphelin (choix « reprendre et publier » du dialogue) :
   *  la copie locale du miroir (dernier autosave avant crash) est publiée sur
   *  le serveur PUIS le verrou libéré — l'ordre publication-avant-libération
   *  s'applique ici aussi. Personne n'a pu écrire entre-temps sans contourner
   *  le verrou ; la garde If-Match couvre ce résidu (412 → divergence, on ne
   *  publie pas). `cheminVerrou` = le chemin VERROUILLÉ, qui dépend de la
   *  variante (fichier de données en files_lock, fichier annexe sinon).
   */
  async reprendreOrphelin(cheminVerrou: string): Promise<{ ok: boolean; raison?: string }> {
    const id = idDe(cheminVerrou)
    if (!id) return { ok: false, raison: 'chemin invalide' }
    const cheminFichier = CHEMIN_ENTRETIEN(id)
    let contenu: string
    try {
      contenu = readFileSync(join(this.miroir.dirLocal, cheminFichier), 'utf8')
    } catch {
      return { ok: false, raison: 'pas de copie locale' }
    }
    const etagConnu = this.miroir.etagDistant(cheminFichier) // dernière version que NOUS avons publiée
    const etagActuel = await this.etagServeurDe(cheminFichier)
    // Garde : si le serveur ne porte plus la version publiée avant le crash, quelqu'un a écrit DERRIÈRE le verrou (UI web),
    // c'est une divergence — on ne publie pas, on ne libère pas : l'utilisateur tranche.
    if (etagConnu && etagActuel && etagConnu !== etagActuel) {
      return { ok: false, raison: 'divergence' }
    }
    const base = this.options.gardePseudos ? await this.client.getTexteAvecEtag(cheminFichier) : null
    if (base && base.etag !== etagActuel) return { ok: false, raison: 'divergence' }
    if (base && contenu !== base.contenu && Buffer.byteLength(contenu) === Buffer.byteLength(base.contenu)) contenu += '\n'
    try {
      const envoi = (garantir: () => void) => { garantir(); return this.client.putTexte(cheminFichier, contenu, etagActuel ? { ifMatch: etagActuel } : {}) }
      const nouveauEtag = this.options.gardePseudos
        ? await this.options.gardePseudos.publier(contenu, base!.contenu, envoi, cheminFichier)
        : await envoi(() => {})
      const etagFinal = nouveauEtag ?? (await this.etagServeurDe(cheminFichier)) ?? ''
      if (etagFinal) this.miroir.noterEtagPublie(cheminFichier, etagFinal)
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 412) {
        // Le fichier a changé derrière le verrou (contournement pendant le crash) : ne PAS écraser ;
        // la copie locale reste dans le miroir.
        return { ok: false, raison: 'divergence' }
      }
      throw e // réseau : l'orphelin reste en place, retenter plus tard
    }
    await this.libererVerrouOrphelin(cheminVerrou)
    return { ok: true }
  }

  /** Libération d'un verrou orphelin, selon la variante du chemin : UNLOCK
   *  natif (A) ou réécriture « libre » conditionnelle du fichier annexe (B). Purge ensuite le
   *  journal local si l'id y figure (variante A).
   */
  private async libererVerrouOrphelin(cheminVerrou: string): Promise<void> {
    if (this.options.verrouNatif) {
      try {
        await this.client.deverrouiller(cheminVerrou)
      } catch (e) {
        if (!(e instanceof ErreurHttp && (e.statut === 412 || e.statut === 404))) throw e
      }
      const id = idDe(cheminVerrou)
      if (id) this.journalRetirer(id)
      return
    }
    // La signature et la condition proviennent de la même lecture.
    // Un refus conserve le journal pour permettre une nouvelle tentative.
    try {
      const lu = await this.client.getTexteAvecEtag(cheminVerrou)
      const verrou = JSON.parse(lu.contenu) as Partial<ContenuVerrou>
      if (!lu.etag || verrou.machineId !== this.identite().machineId
        || typeof verrou.sessionId !== 'string' || verrou.sessionId === this.identite().sessionId) {
        throw new Error('La réservation ne peut plus être libérée par ce poste. Actualisez le corpus pour vérifier sa situation.')
      }
      await rendreVerrouLibre(this.client, cheminVerrou, lu.etag)
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 412) {
        throw new Error('La réservation a changé ou le serveur refuse sa libération. Rien n’a été supprimé ; actualisez le corpus puis réessayez.')
      }
      if (!(e instanceof ErreurHttp && e.statut === 404)) throw e
    }
    const id = idDe(cheminVerrou)
    if (id) this.journalRetirer(id)
  }

  /* ── Journal LOCAL des sessions tenues ────────────────────────────────
   * Chaque acquisition est consignée avant l'édition afin qu'un redémarrage
   * protège la copie locale avant le premier tirage. Le nom historique du
   * fichier est conservé pour relire les journaux files_lock existants.
   * Format : { id: acquiredAt ISO }.
   * ─────────────────────────────────────────────────────────────────────────*/
  private get fichierJournal(): string {
    return join(this.miroir.dirLocal, 'sessions', '.verrous-natifs.json')
  }

  private lireJournal(): Record<string, string> {
    try {
      const j = JSON.parse(readFileSync(this.fichierJournal, 'utf8')) as Record<string, unknown>
      if (j && typeof j === 'object') {
        return Object.fromEntries(
          Object.entries(j).filter(([, v]) => typeof v === 'string'),
        ) as Record<string, string>
      }
    } catch {
      /* absent/corrompu → journal vide */
    }
    return {}
  }

  private ecrireJournal(j: Record<string, string>): void {
    this.ecrireLocalFichier(this.fichierJournal, JSON.stringify(j, null, 2))
  }

  private journalAjouter(id: string): void {
    const j = this.lireJournal()
    j[id] = new Date().toISOString()
    this.ecrireJournal(j)
  }

  private journalRetirer(id: string): void {
    const j = this.lireJournal()
    if (!(id in j)) return
    delete j[id]
    this.ecrireJournal(j)
  }

  /** ETag serveur courant d'un fichier, observé par PROPFIND. */
  private async etagServeurDe(cheminRelatif: string): Promise<string | null> {
    const dossier = cheminRelatif.includes('/') ? cheminRelatif.slice(0, cheminRelatif.lastIndexOf('/')) : ''
    const nom = cheminRelatif.slice(cheminRelatif.lastIndexOf('/') + 1)
    const entree = (await this.client.propfind(dossier)).find((e) => e.chemin === nom)
    return entree?.etag ?? null
  }

  /** État PUBLIC des fichiers verrou vus au pull (badges fiables) :
   *  chaque verrou est lu et décodé ; ceux de NOTRE propre session sont omis
   *  (on édite ces entretiens soi-même — un badge n'apporte rien). Un fichier
   *  illisible → contenu null (badge omis, jamais deviné).
   */
  async etatVerrousPublics(
    chemins: { chemin: string; etag: string | null }[],
  ): Promise<EntreeVerrouPublic[]> {
    const notreSession = this.identite().sessionId
    const out: EntreeVerrouPublic[] = []
    for (const { chemin, etag } of chemins) {
      let contenu: EntreeVerrouPublic['contenu'] = null
      // Les fichiers de réservation restent en place une fois libres : une version déjà lue n'est pas relue.
      const connu = etag ? this.verrousPublicsLus.get(chemin) : undefined
      const texte = connu?.etag === etag ? connu!.texte : await this.client.getTexte(chemin)
      if (etag) this.verrousPublicsLus.set(chemin, { etag, texte })
      if (estVerrouLibre(texte)) continue
      try {
        const v = JSON.parse(texte) as Partial<ContenuVerrou>
        if (
          typeof v.userId === 'string' &&
          typeof v.sessionId === 'string' &&
          typeof v.acquiredAt === 'string' &&
          v.sessionId !== notreSession
        ) {
          contenu = { userId: v.userId, machineId: v.machineId ?? '', acquiredAt: v.acquiredAt }
        }
      } catch {
        /* Un contenu illisible est omis sans inventer de détenteur. */
      }
      out.push({ chemin, etag, contenu })
    }
    return out
  }

  /** Badges files_lock : le PROPFIND sur `entretiens/`
   *  donne l'état « tenu par X » SUR LES FICHIERS DE DONNÉES EUX-MÊMES — pas
   *  de dossier `verrous/` à scanner. Une seule requête pour tout le corpus.
   *  Les entretiens dont NOUS tenons la session sont omis (on ne se badge pas
   *  soi-même) ; les autres verrous du même utilisateur (autre session/poste)
   *  restent affichés — c'est une information vraie.
   */
  async etatVerrousPublicsNatifs(): Promise<ResultatObservationVerrous> {
    const tenus = new Set(this.idsTenus())
    let carte: Record<string, import('../webdav/client').EtatVerrouNatif>
    try {
      carte = await this.client.etatsVerrouxDossier('entretiens')
    } catch {
      // Serveur injoignable : badges absents ce cycle, jamais devinés.
      return { entrees: [], indisponible: true }
    }
    const entrees: EntreeVerrouPublic[] = []
    for (const [nom, e] of Object.entries(carte)) {
      if (!e.verrouille) continue
      const id = nom.replace(/\.json$/, '')
      if (tenus.has(id)) continue
      entrees.push({
        chemin: `entretiens/${nom}`,
        etag: null,
        contenu: {
          userId: e.owner || this.identite().userId,
          machineId: '',
          acquiredAt: e.time ? new Date(e.time * 1000).toISOString() : new Date().toISOString(),
        },
      })
    }
    return { entrees, indisponible: false }
  }

  /** Écriture locale atomique d'un contenu serveur fraîchement tiré. */
  private ecrireLocalFichier(abs: string, contenu: string): void {
    mkdirSync(dirname(abs), { recursive: true })
    ecrireFichierDurable(abs, contenu)
  }
}
