import { createHash, randomUUID } from 'node:crypto'
import type { ClientWebDAV } from '../webdav/client'
import { ouvrirBilanWebDAV, verifierVersionsPublieesWebDAV, type SourceBilanWebDAV as Lecture } from './bilanAnonWebDAV'
import { ErreurHttp } from '../webdav/client'
import { avecReessais, rendreVerrouLibre } from '../verrous/providerPutConditionnel'
import type { EntretienFichier } from '../../shared/format'
import type { ReservationCorrectionLocuteurs as Reservation, SessionCorrectionLocuteursWebDAV, CopieSessionLocuteursWebDAV, ContexteSessionLocuteursWebDAV } from './sessionCorrectionLocuteurs'
import type { DetailsLocuteurs } from '../../shared/corpus/detailsLocuteurs'
import type { SuiviCorrectionLocuteurs } from '../../shared/corpus/suiviCorrectionsLocuteurs'
import type { CommandeCorrectionLocuteurs, CommandeRenommageLocuteur, OperationNommageLocuteurs } from '../../shared/corpus/contratsLocuteurs'
import { validerOperationNommageLocuteurs, validerCommandeCorrectionLocuteurs } from '../../shared/corpus/contratsLocuteurs'
import { inventorierLocuteurs, repriseVariablesLocuteurs } from '../../shared/corpus/inventaireLocuteurs'
import { verifierReferencesVariables } from '../../shared/corpus/referencesDefinitions'
import { normaliserCategoriesNote } from '../../shared/entretien/notes'
import { validerCorpusNatif, validerEntretienNatif } from '../../shared/natif/validation'
import { exigerAbsenceDissociationWebDAV } from '../../shared/corpus/barriereDissociationWebDAV'
import { referencesLocuteurs } from './planCorrectionsLocuteursWebDAV'
import { planRetraitAliasDistant, type CommandeRetraitAliasDistant } from '../retraitAliasDistant'
import { inventorierRetraitAliasAnon } from '../../shared/corpus/retraitAliasAnon'
import { verifierUsagesEnCours } from './usagesReglesWebDAV'
import { lireInventaireRetraitWebDAV } from './inventaireAnonWebDAV'
import { preparerNommageLocuteurs, preparerCorrectionLocuteurs } from '../preparationCorrectionsLocuteurs'
import { JournalCorrectionsLocuteursWebDAV, idSourceLocuteursValide, type JournalCorrectionLocuteursWebDAV, type FichierCorrectionLocuteurs } from './journalCorrectionsLocuteursWebDAV'

interface Dependances {
  client: ClientWebDAV
  dirLocal: string
  utilisateur: () => string
  sessionsLocales: () => string[]
  verifierContexte: (session?: ContexteSessionLocuteursWebDAV, cibles?: readonly string[]) => void
  verrouCorpus: (regle?: string) => Reservation
  verrouEntretien: (id: string) => Reservation
  miroir: (chemin: string, contenu: string, etag: string) => void
}

type CorrectionAvecBilan = CommandeCorrectionLocuteurs | CommandeRetraitAliasDistant | Extract<OperationNommageLocuteurs, { type: 'rapprocherAuNommage' }>
const MAX_OCTETS_SOURCES = 64 * 1024 * 1024
const margePublication = 60_000
const CHEMIN_VERROU_CORPUS = 'verrous/corpus.lock.json'

export function destinationCorrectionLocuteurs(baseUrl: string, utilisateur: string): string {
  return createHash('sha256').update(JSON.stringify([baseUrl.replace(/\/+$/, ''), utilisateur])).digest('hex')
}

function sourcesEntretiens(courants: Map<string, Lecture>) {
  return [...courants].filter(([chemin]) => chemin !== 'corpus.crp')
    .map(([chemin, s]) => ({ id: chemin.slice(11, -5), contenu: s.contenu }))
}

/** Refaire les mêmes contrôles avant et après la réservation des cibles. */
function preparerCorrection(corpus: string, sources: ReturnType<typeof sourcesEntretiens>,
  commande: JournalCorrectionLocuteursWebDAV['commande'], genererId?: () => string) {
  if (commande.type === 'retirerAlias') return { ...planRetraitAliasDistant(corpus, sources, commande), locuteurId: '' }
  const options = { webdav: true, genererId }
  const plan = commande.type === 'identifierAuNommage' || commande.type === 'renommerParticipation' || commande.type === 'rapprocherAuNommage'
    ? preparerNommageLocuteurs(corpus, sources, commande, options)
    : preparerCorrectionLocuteurs(corpus, sources, commande, options)
  // Une ancienne modalité absente du catalogue ne doit pas être copiée sur une autre voix.
  for (const e of plan.entretiens) verifierReferencesVariables(e.apres, plan.corpusApres, e.avant)
  return plan
}

function compterSource(octets: number, source: Lecture): number {
  const total = octets + Buffer.byteLength(source.contenu)
  if (total > MAX_OCTETS_SOURCES) throw new Error('Le corpus est trop volumineux pour cette correction protégée.')
  return total
}

function serialiser(valeur: unknown, precedents: string[]): string {
  let texte = JSON.stringify(valeur, null, 2)
  while (precedents.some((p) => Buffer.byteLength(p) === Buffer.byteLength(texte))) texte += '\n'
  return texte
}

function contenuAvant(etape: FichierCorrectionLocuteurs): string {
  return etape.avant + '\n'.repeat(etape.retoursReprise ?? 0)
}

/** Publie des candidats fixes, sans retirer une identité avant ses dernières références. */
export class CorrectionsLocuteursWebDAV {
  private readonly journal: JournalCorrectionsLocuteursWebDAV
  private enCours = false
  /** Vrai pendant une simple lecture des locuteurs, qui ne laisse rien à terminer. */
  private lectureEnCours = false
  private publicationIncertaine = false
  private contexteSession?: ContexteSessionLocuteursWebDAV
  private sessionCourante?: SessionCorrectionLocuteursWebDAV
  private entretienUnique?: string
  private cibles?: readonly string[]
  constructor(private readonly deps: Dependances) {
    this.journal = new JournalCorrectionsLocuteursWebDAV(deps.dirLocal,
      destinationCorrectionLocuteurs(deps.client.config.baseUrl, deps.utilisateur()))
  }
  get occupe() { return this.enCours }

  lireSuivi(): SuiviCorrectionLocuteurs | null {
    const j = this.journal.lire()
    if (!j || j.termine || j.abandonne) return null
    const actions: Record<JournalCorrectionLocuteursWebDAV['commande']['type'], string> = {
      retirerAlias: 'Retrait d’un alias de pseudonymisation', identifierAuNommage: 'Création du locuteur', rapprocherAuNommage: 'Rapprochement des locuteurs',
      renommerGlobal: 'Renommage des locuteurs', renommerParticipation: 'Renommage dans un entretien', regrouperSelection: 'Réunion des locuteurs',
      dissocierSelection: 'Dissociation des locuteurs', individualiserSelection: 'Conservation séparée des voix',
      supprimerVide: 'Suppression d’un locuteur sans entretien', ecarterRapprochement: 'Distinction des locuteurs',
      retablirRapprochement: 'Réexamen d’une distinction', reprendreInformations: 'Reprise des informations',
    }
    return { operationId: j.operationId, action: actions[j.commande.type], etat: j.envoi === undefined ? 'a-reprendre' : 'a-verifier', termines: j.position, total: j.etapes.length }
  }

  exigerDisponible(): void {
    if (this.lectureEnCours && !this.lireSuivi()) throw new Error('La liste des locuteurs est en cours de lecture. Réessayez dans un instant.')
    if (this.enCours || this.lireSuivi()) throw new Error('Une correction des locuteurs reste à terminer. Ouvrez l’onglet Locuteurs pour consulter son suivi avant de modifier le corpus.')
  }

  sessionInterrompue() {
    const j = this.journal.lire(), session = j?.sessionLocale
    if (!session || j.abandonne) return null
    const source = j.sources.find((s) => s.id === session.entretienId)!
    return { session, avant: source.avant, apres: source.apres, terminee: j.termine }
  }

  async lireDetails(copie?: CopieSessionLocuteursWebDAV): Promise<DetailsLocuteurs> {
    this.exigerDisponible(); this.enCours = true; this.lectureEnCours = true
    this.contexteSession = copie ? { entretienId: copie.entretienId, creation: copie.creation === true } : undefined
    try {
      const lecture = await this.lireEnsemble('apercu')
      const entretiens = [...lecture.sources].map(([id, s]) => {
        if (id === copie?.entretienId && (s.contenu !== copie.avant || s.etag !== copie.etag)) throw new Error('La version publiée de cet entretien a changé. Rouvrez-le avant de modifier ses locuteurs.')
        const data: unknown = JSON.parse(id === copie?.entretienId ? copie.candidat : s.contenu); validerEntretienNatif(data)
        return { id, titre: lecture.corpus.membership[id].titre, data }
      })
      if (copie && !lecture.sources.has(copie.entretienId)) throw new Error('Cet entretien ne fait plus partie du corpus.')
      return { inventaire: { ...inventorierLocuteurs(lecture.corpus, entretiens), indisponibles: [] },
        variables: Object.values(lecture.corpus.variables), categories: normaliserCategoriesNote(lecture.corpus.categoriesNote) }
    } finally { this.enCours = false; this.lectureEnCours = false; this.contexteSession = undefined }
  }

  retirerAlias(commande: CommandeRetraitAliasDistant) { return this.appliquerOperation(commande) }

  appliquer(commande: CommandeCorrectionLocuteurs): Promise<string> {
    validerCommandeCorrectionLocuteurs(commande)
    return this.appliquerOperation(commande)
  }

  async appliquerDepuisSession(commande: CommandeRenommageLocuteur | OperationNommageLocuteurs, session: SessionCorrectionLocuteursWebDAV): Promise<Lecture> {
    this.exigerDisponible()
    if (commande.type === 'renommerGlobal') validerCommandeCorrectionLocuteurs(commande)
    else validerOperationNommageLocuteurs(commande)
    this.sessionCourante = session
    this.contexteSession = { entretienId: session.identite.entretienId, creation: commande.type === 'identifierAuNommage' }
    this.entretienUnique = commande.type === 'identifierAuNommage' || commande.type === 'renommerParticipation' ? session.identite.entretienId : undefined
    try {
      await this.appliquerOperation(commande)
      session.verifier()
      const j = this.journal.lire()!, source = await this.lire(`entretiens/${session.identite.entretienId}.json`)
      if (source.contenu !== j.sources.find((s) => s.id === session.identite.entretienId)?.apres) throw new Error('Le résultat reste à vérifier. Rouvrez le corpus avant de modifier cet entretien.')
      return source
    } finally { this.sessionCourante = undefined; this.contexteSession = undefined; this.entretienUnique = undefined }
  }

  private async appliquerOperation(commande: JournalCorrectionLocuteursWebDAV['commande']): Promise<string> {
    this.exigerDisponible(); this.enCours = true
    try {
      const local = commande.type === 'identifierAuNommage' || commande.type === 'renommerParticipation'
      const bilan = local ? undefined : commande
      return await this.avecProtections({ bilan }, async (courants, reservations, reserver) => {
        const corpus = courants.get('corpus.crp')!
        const sources = sourcesEntretiens(courants)
        const plan = preparerCorrection(corpus.contenu, sources, commande)
        if (this.sessionCourante) {
          const id = this.sessionCourante.identite.entretienId
          const avant = sources.find((s) => s.id === id)?.contenu
          if (avant !== this.sessionCourante.avant || courants.get(`entretiens/${id}.json`)?.etag !== this.sessionCourante.etag) throw new Error('La version publiée de cet entretien a changé. Aucun locuteur modifié.')
          this.sessionCourante.verifierResultat(plan.entretiens.find((e) => e.id === id)?.apres ?? JSON.parse(avant) as EntretienFichier)
        }
        const modifies = new Map(plan.entretiens.map((e) => [e.id, e.apres]))
        const intermediaire = structuredClone(plan.corpusAvant)
        const nouvellesIdentites: string[] = []
        for (const [id, definition] of Object.entries(plan.corpusApres.locuteurs)) {
          if (Object.hasOwn(intermediaire.locuteurs, id)) continue
          intermediaire.locuteurs[id] = definition
          nouvellesIdentites.push(id)
        }
        const etapes: FichierCorrectionLocuteurs[] = []
        let corpusCourant = corpus.contenu
        if (JSON.stringify(intermediaire) !== JSON.stringify(plan.corpusAvant)) {
          const apres = serialiser(intermediaire, [corpus.contenu])
          etapes.push({ chemin: 'corpus.crp', avant: corpusCourant, apres }); corpusCourant = apres
        }
        const fichiers = sources.map((s) => {
          const apres = modifies.has(s.id) ? serialiser(modifies.get(s.id), [s.contenu]) : s.contenu
          if (apres !== s.contenu) etapes.push({ chemin: `entretiens/${s.id}.json`, avant: s.contenu, apres })
          return { id: s.id, avant: s.contenu, apres }
        })
        if (JSON.stringify(plan.corpusApres) !== JSON.stringify(JSON.parse(corpusCourant))) {
          const apres = serialiser(plan.corpusApres, [corpus.contenu, corpusCourant])
          etapes.push({ chemin: 'corpus.crp', avant: corpusCourant, apres }); corpusCourant = apres
        }
        const j: JournalCorrectionLocuteursWebDAV = { version: 1, destination: destinationCorrectionLocuteurs(this.deps.client.config.baseUrl, this.deps.utilisateur()),
          operationId: randomUUID(), commande: structuredClone(commande), locuteurId: plan.locuteurId,
          ...(this.sessionCourante ? { sessionLocale: { ...this.sessionCourante.identite } } : {}),
          corpusAvant: corpus.contenu, corpusApres: corpusCourant, sources: fichiers, etapes, position: 0, termine: false }
        await reserver([...modifies.keys()], nouvellesIdentites)
        if (etapes.length) this.sessionCourante?.engager()
        this.journal.ecrire(j)
        return this.continuer(j, courants, reservations, false)
      })
    } finally { this.enCours = false; this.cibles = undefined }
  }

  async reprendre(operationId: string): Promise<string> {
    if (this.enCours) throw new Error('Attendez la fin de la correction en cours.')
    const j = this.exigerJournal(operationId)
    if (j.envoi !== undefined) throw new Error('Vérifiez d’abord le résultat de la correction. Aucun envoi ne sera répété sans vérification.')
    this.entretienUnique = j.commande.type === 'identifierAuNommage' || j.commande.type === 'renommerParticipation' ? j.commande.demande.entretienId : undefined
    this.enCours = true
    try {
      await this.libererProtectionReconnue(j)
      return await this.avecProtections({ reprise: j }, (courants, reservations) => this.continuer(j, courants, reservations, true))
    }
    finally { this.enCours = false; this.entretienUnique = undefined; this.cibles = undefined }
  }

  async arreter(operationId: string): Promise<void> {
    if (this.enCours) throw new Error('Attendez la fin de la correction en cours.')
    const j = this.exigerJournal(operationId)
    if (j.envoi !== undefined) throw new Error('Vérifiez d’abord le résultat de la correction avant de l’arrêter.')
    this.enCours = true
    try {
      await this.libererProtectionReconnue(j)
      j.abandonne = true; this.journal.ecrire(j)
    } finally { this.enCours = false }
  }

  async reconcilier(operationId: string): Promise<void> {
    if (this.enCours) throw new Error('Attendez la fin de la correction en cours.')
    const j = this.exigerJournal(operationId)
    this.entretienUnique = j.commande.type === 'identifierAuNommage' || j.commande.type === 'renommerParticipation' ? j.commande.demande.entretienId : undefined
    this.enCours = true
    try {
      if (j.envoi !== undefined && j.verrouCorpus) await this.reconnaitreEnvoiRetenu(j)
      await this.libererProtectionReconnue(j)
      await this.avecProtections({ reprise: j }, async (courants, reservations) => {
        if (j.envoi !== undefined) {
          await this.reconnaitreEnvoiRetenu(j, reservations)
          courants = await this.lireEtatCorrection(j)
          await this.libererProtectionReconnue(j)
        }
        this.verifierContenus(j, courants)
        if (j.position === j.etapes.length) { j.termine = true; this.journal.ecrire(j) }
        this.installerCorrection(j, courants)
      })
    } finally { this.enCours = false; this.entretienUnique = undefined; this.cibles = undefined }
  }

  /** Un autre poste peut avoir associé une voix ou refusé un rapprochement depuis la confirmation. */
  private async verifierRetraitIdentites(etape: FichierCorrectionLocuteurs, courants: Map<string, Lecture>, reprise: boolean) {
    // Un rapprochement peut réunir deux identités ou simplement associer une voix sans identité.
    const avant = JSON.parse(etape.avant).locuteurs, apres = JSON.parse(etape.apres).locuteurs
    const retires = new Set(Object.keys(avant).filter(id => !Object.hasOwn(apres, id)))
    if (!retires.size) return
    const cibles = new Set(this.cibles)
    // À la reprise, les témoins du journal ne remplacent jamais la lecture des membres actuels.
    const { sources } = await this.lireEnsemble(courants.get('corpus.crp')!, reprise ? undefined : new Set(), cibles)
    for (const [id, source] of sources) {
      if (cibles.has(id) && source.contenu !== courants.get(`entretiens/${id}.json`)?.contenu) {
        throw new Error('Un entretien déjà traité a changé. Les locuteurs sont conservés.')
      }
      if (referencesLocuteurs(JSON.parse(source.contenu)).some(ref => retires.has(ref))) {
        throw new Error('Un entretien utilise encore un locuteur à supprimer. Arrêtez la correction puis actualisez la liste des locuteurs.')
      }
    }
  }

  /** Une autre personne a pu réutiliser l’alias pendant une interruption, même hors des cibles initiales. */
  private async verifierRetraitAlias(commande: CommandeRetraitAliasDistant, courants: Map<string, Lecture>, reprise: boolean) {
    const cibles = new Set(this.cibles)
    const controle = await lireInventaireRetraitWebDAV(this.deps.client, 'retrait', reprise ? 'reprise' : { cibles })
    const corpus = courants.get('corpus.crp')!
    if (controle.sourceCorpus.etag !== corpus.etag || controle.sourceCorpus.contenu !== corpus.contenu) {
      throw new Error('Le corpus a changé. L’alias reste en place.')
    }
    for (const e of controle.entretiens) {
      if (!e.data) throw new Error('Impossible de vérifier tous les entretiens. L’alias reste en place.')
      validerEntretienNatif(e.data)
      if (cibles.has(e.id) && e.source?.contenu !== courants.get(`entretiens/${e.id}.json`)?.contenu) {
        throw new Error('Un entretien déjà traité a changé. L’alias reste en place.')
      }
    }
    const inventaire = inventorierRetraitAliasAnon(controle.corpus, controle.entretiens, commande.demande)
    if (!inventaire.faisable || inventaire.bilan.decisions) {
      throw new Error('Des passages utilisent encore cet alias. Il reste en place. Arrêtez la correction puis recalculez le bilan.')
    }
  }

  private async continuer(j: JournalCorrectionLocuteursWebDAV, courants: Map<string, Lecture>, reservations: Reservation[], reprise: boolean): Promise<string> {
    this.verifierContenus(j, courants)
    while (j.position < j.etapes.length) {
      const etape = j.etapes[j.position]
      if (etape.chemin === 'corpus.crp') {
        if (j.commande.type === 'retirerAlias') await this.verifierRetraitAlias(j.commande, courants, reprise)
        if (j.commande.type === 'regrouperSelection' || j.commande.type === 'supprimerVide' || j.commande.type === 'rapprocherAuNommage') {
          await this.verifierRetraitIdentites(etape, courants, reprise)
        }
      }
      const cheminAnnexe = `verrous/${etape.chemin.slice(11, -5)}.lock.json`
      const droits = reservations.filter((r) => r.chemin === CHEMIN_VERROU_CORPUS
        || r.chemin === etape.chemin || r.chemin === cheminAnnexe)
      await this.verifierDroits(droits)
      j.verrouCorpus = await this.preuveCorpus(reservations[0])
      j.envoi = j.position; this.journal.ecrire(j)
      try { this.garantir(droits) }
      catch (e) { delete j.envoi; delete j.verrouCorpus; this.journal.ecrire(j); throw e }
      this.publicationIncertaine = true
      let etag: string | null
      try {
        etag = await this.deps.client.putTexte(etape.chemin, etape.apres, { ifMatch: courants.get(etape.chemin)!.etag })
      } catch (e) {
        if (e instanceof ErreurHttp && [400, 401, 403, 404, 409, 412, 413, 423].includes(e.statut)) {
          delete j.envoi; delete j.verrouCorpus; this.journal.ecrire(j)
          this.publicationIncertaine = false
          throw e
        }
        throw new Error('Le résultat de la correction doit être vérifié avant de poursuivre. Aucun envoi ne sera répété automatiquement.')
      }
      const confirme = etag && !/^W\//i.test(etag) ? { contenu: etape.apres, etag } : await this.lire(etape.chemin)
      if (confirme.contenu !== etape.apres) throw new Error('La correction doit être vérifiée avant de poursuivre.')
      j.position++; delete j.envoi; delete j.verrouCorpus; this.journal.ecrire(j)
      this.publicationIncertaine = false
      courants.set(etape.chemin, confirme)
    }
    const resultat = await this.lireEtatCorrection(j)
    this.verifierContenus(j, resultat)
    j.termine = true; this.journal.ecrire(j)
    try { this.installerCorrection(j, resultat) }
    catch { throw new Error('La correction est enregistrée, mais la copie de cet ordinateur n’a pas pu être actualisée. Actualisez ou rouvrez le corpus avant de poursuivre.') }
    return j.locuteurId
  }

  private async preuveCorpus(reservation: Reservation): Promise<Lecture> {
    if (reservation.chemin !== CHEMIN_VERROU_CORPUS) throw new Error('La protection du corpus est indisponible.')
    const preuve = await this.lire(CHEMIN_VERROU_CORPUS)
    if (!reservation.etag || reservation.etag !== preuve.etag) throw new Error('La protection du corpus a changé. Aucun nouvel envoi autorisé.')
    return preuve
  }

  /** Une version sans changement métier empêche une ancienne requête d’aboutir après l’arrêt. */
  private async reconnaitreEnvoiRetenu(j: JournalCorrectionLocuteursWebDAV, reservations: Reservation[] = []): Promise<void> {
    const preuve = j.verrouCorpus!, verrou = await this.lire(CHEMIN_VERROU_CORPUS)
    if (verrou.etag !== preuve.etag || verrou.contenu !== preuve.contenu) throw new Error('La protection de cette correction a changé. Conservez son suivi pour l’assistance ; aucun nouvel envoi autorisé.')
    const etape = j.etapes[j.envoi!]
    const reconnaitre = (cible: Lecture): boolean => {
      if (cible.contenu === etape.apres) j.position++
      else if (j.neutralisation !== undefined && cible.contenu === etape.avant + '\n'.repeat(j.neutralisation)) etape.retoursReprise = j.neutralisation
      else return false
      delete j.envoi; delete j.neutralisation; this.journal.ecrire(j)
      this.publicationIncertaine = false
      return true
    }
    let cible = await this.lire(etape.chemin)
    if (reconnaitre(cible)) return
    if (cible.contenu !== contenuAvant(etape)) throw new Error('Le fichier a changé. La correction est suspendue sans écraser ces modifications.')
    let reservation: Reservation | undefined
    try {
      if (etape.chemin !== 'corpus.crp') {
        const droit = this.deps.verrouEntretien(etape.chemin.slice(11, -5))
        if (!reservations.some((r) => r.chemin === droit.chemin)) {
          const acquisition = await droit.provider.acquerir(droit.chemin)
          if (!acquisition.ok) throw new Error('Cet entretien est en cours de modification. Fermez son édition avant de vérifier la correction.')
          reservation = droit
          if (droit.chemin === etape.chemin) {
            cible = await this.lire(etape.chemin)
            if (reconnaitre(cible)) return
            if (cible.contenu !== contenuAvant(etape)) throw new Error('Le fichier a changé. Aucun contenu remplacé.')
          }
        }
      }
      if (j.neutralisation === undefined) {
        j.neutralisation = (etape.retoursReprise ?? 0) + 1
        if (Buffer.byteLength(etape.avant) + j.neutralisation === Buffer.byteLength(etape.apres)) j.neutralisation++
      }
      this.journal.ecrire(j)
      try { await this.deps.client.putTexte(etape.chemin, etape.avant + '\n'.repeat(j.neutralisation), { ifMatch: cible.etag }) }
      catch (e) { if (!(e instanceof ErreurHttp && e.statut === 412)) throw e }
      if (!reconnaitre(await this.lire(etape.chemin))) throw new Error('Le résultat reste à vérifier. Réessayez lorsque la connexion sera rétablie.')
    } finally { await reservation?.provider.liberer(reservation.chemin).catch(() => {}) }
  }

  private async libererProtectionReconnue(j: JournalCorrectionLocuteursWebDAV): Promise<void> {
    if (!j.verrouCorpus) return
    if (j.envoi !== undefined) throw new Error('Vérifiez le résultat avant de libérer la protection de cette correction.')
    try { await rendreVerrouLibre(this.deps.client, CHEMIN_VERROU_CORPUS, j.verrouCorpus.etag) }
    catch (e) { if (!(e instanceof ErreurHttp && [404, 412].includes(e.statut))) throw e }
    delete j.verrouCorpus; this.journal.ecrire(j)
    this.publicationIncertaine = false
  }

  private verifierContenus(j: JournalCorrectionLocuteursWebDAV, courants: Map<string, Lecture>): void {
    const attendus = new Map([['corpus.crp', j.corpusAvant], ...j.sources.filter((s) => s.avant !== s.apres)
      .map((s): [string, string] => [`entretiens/${s.id}.json`, s.avant])])
    for (const etape of j.etapes.slice(0, j.position)) attendus.set(etape.chemin, etape.apres)
    const suivante = j.etapes[j.position]
    if (suivante?.retoursReprise !== undefined) attendus.set(suivante.chemin, contenuAvant(suivante))
    if ([...attendus].some(([chemin, contenu]) => courants.get(chemin)?.contenu !== contenu)) {
      throw new Error('Le corpus ou un entretien a changé. La correction est suspendue sans écraser ces modifications ; conservez son suivi pour l’assistance.')
    }
  }

  private installerCorrection(j: JournalCorrectionLocuteursWebDAV, courants: Map<string, Lecture>): void {
    const chemins = new Set(['corpus.crp', ...j.sources.filter((s) => s.avant !== s.apres).map((s) => `entretiens/${s.id}.json`)])
    for (const [chemin, s] of courants) if (chemins.has(chemin)) this.deps.miroir(chemin, s.contenu, s.etag)
  }

  private async lireEtatCorrection(j: JournalCorrectionLocuteursWebDAV, corpus?: Lecture): Promise<Map<string, Lecture>> {
    const courants = new Map([['corpus.crp', corpus ?? await this.lire('corpus.crp')]])
    for (const source of j.sources) if (source.avant !== source.apres) {
      const chemin = `entretiens/${source.id}.json`
      courants.set(chemin, await this.lire(chemin))
    }
    return courants
  }

  private exigerJournal(id: string): JournalCorrectionLocuteursWebDAV {
    const j = this.journal.lire()
    if (!j || j.operationId !== id || j.termine || j.abandonne) throw new Error('Cette correction n’est plus à reprendre dans ce corpus.')
    return j
  }

  /** Lit un fichier et sa version ; une panne passagère du serveur est réessayée, une lecture ne modifiant rien. */
  private async lire(chemin: string): Promise<Lecture> {
    const r = await avecReessais(() => this.deps.client.getTexteAvecEtag(chemin, chemin.startsWith('entretiens/')))
    if (!r.etag || /^W\//i.test(r.etag)) throw new Error('La version de ce fichier ne permet pas une correction protégée.')
    return { contenu: r.contenu, etag: r.etag, ...(r.dateStable && { dateStable: r.dateStable }) }
  }

  private async verifierCorpusInchange(depart: Lecture) {
    const fin = await this.lire('corpus.crp')
    if (fin.etag !== depart.etag || fin.contenu !== depart.contenu) throw new Error('Le corpus a changé pendant sa lecture. Actualisez avant de confirmer.')
  }

  private async lireEnsemble(depart: 'apercu' | Lecture, reutilises?: Set<string>, ciblesPubliees?: ReadonlySet<string>) {
    this.deps.verifierContexte(this.contexteSession)
    const lecture = depart === 'apercu' ? await this.lire('corpus.crp') : depart
    const corpus: unknown = JSON.parse(lecture.contenu)
    validerCorpusNatif(corpus); exigerAbsenceDissociationWebDAV(corpus)
    const ids = this.entretienUnique === undefined ? Object.keys(corpus.membership) : [this.entretienUnique]
    if (ids.some((id) => !Object.hasOwn(corpus.membership, id))) throw new Error('Cet entretien ne fait plus partie du corpus.')
    if (!ids.every(idSourceLocuteursValide)) throw new Error('Un identifiant d’entretien est invalide. Aucune correction effectuée.')
    const bilan = depart === 'apercu' ? await ouvrirBilanWebDAV(this.deps.client) : undefined
    const publie = reutilises ? await verifierVersionsPublieesWebDAV(this.deps.client) : undefined
    const sources = new Map<string, Lecture>()
    let octets = compterSource(0, lecture)
    for (const id of ids) {
      // La session doit comparer sa base aux octets et à la version lus directement sur le serveur.
      const relire = ciblesPubliees?.has(id) || id === this.sessionCourante?.identite.entretienId
      const confirme = relire ? undefined : publie?.(id)
      if (confirme) reutilises?.add(id)
      const source = confirme ?? bilan?.retrouver(id) ?? await this.lire(`entretiens/${id}.json`)
      octets = compterSource(octets, source)
      validerEntretienNatif(JSON.parse(source.contenu)); sources.set(id, source)
      bilan?.noter(id, source)
    }
    // Pendant la relecture des cibles, un entretien non réservé a pu changer.
    if (ciblesPubliees && reutilises?.size && reutilises.size < ids.length) {
      const verifier = await verifierVersionsPublieesWebDAV(this.deps.client)
      for (const id of reutilises) {
        const source = sources.get(id)!
        if (verifier?.(id, source)) continue
        const frais = await this.lire(`entretiens/${id}.json`)
        octets = compterSource(octets - Buffer.byteLength(source.contenu), frais)
        validerEntretienNatif(JSON.parse(frais.contenu)); sources.set(id, frais)
      }
    }
    await this.verifierCorpusInchange(lecture)
    bilan?.terminer(ids.length)
    return { lecture, corpus, sources }
  }

  /** Une source non réservée peut changer pendant la réservation des entretiens à modifier. */
  private async confirmerBilan(commande: CorrectionAvecBilan, courants: Map<string, Lecture>, ids: string[], nouvellesIdentites: string[]) {
    const corpus = courants.get('corpus.crp')!, cibles = new Set(ids)
    const confirme = await verifierVersionsPublieesWebDAV(this.deps.client)
    const reprise = commande.type === 'retirerAlias' ? undefined : repriseVariablesLocuteurs(commande)
    let changement = false, octets = compterSource(0, corpus)
    for (const [chemin, avant] of courants) {
      if (chemin === 'corpus.crp') continue
      const id = chemin.slice(11, -5)
      // Les valeurs à copier peuvent changer sans changement visible de la version du fichier.
      const relire = id === reprise?.source.entretienId || id === reprise?.cible.entretienId
      if (!cibles.has(id) && (relire || !confirme?.(id, avant))) {
        const frais = await this.lire(chemin)
        if (frais.contenu !== avant.contenu) changement = true
        courants.set(chemin, frais)
      }
      octets = compterSource(octets, courants.get(chemin)!)
    }
    await this.verifierCorpusInchange(corpus)
    if (changement) {
      // Le retrait d’alias compare toutes les données, les corrections de locuteurs seulement leur inventaire.
      const sources = sourcesEntretiens(courants)
      // La vérification reprend les identités préparées dans l’ordre de la sélection, sans en créer d’autres.
      let prochaine = 0
      const plan = preparerCorrection(corpus.contenu, sources, commande, () => nouvellesIdentites[prochaine++])
      if (prochaine !== nouvellesIdentites.length || plan.entretiens.length !== cibles.size || plan.entretiens.some(e => !cibles.has(e.id))) {
        throw new Error('Les entretiens concernés ont changé. Actualisez avant de confirmer.')
      }
    }
  }

  private async avecProtections<T>({ reprise: j, bilan }: { reprise?: JournalCorrectionLocuteursWebDAV; bilan?: CorrectionAvecBilan },
    action: (courants: Map<string, Lecture>, reservations: Reservation[], reserver: (ids: string[], nouvellesIdentites: string[]) => Promise<void>) => Promise<T>): Promise<T> {
    const reservations: Reservation[] = []
    const reutilises = bilan ? new Set<string>() : undefined
    let courants: Map<string, Lecture> | undefined
    const prendre = async (r: Reservation) => {
      const debut = Date.now(), acquisition = await r.provider.acquerir(r.chemin)
      if (!acquisition.ok) {
        console.warn('[verrou] correction des locuteurs refusée :', r.chemin, 'détenteur :', JSON.stringify(acquisition.tenuPar))
        throw new Error(`Un entretien ou le corpus est en cours de modification par ${acquisition.tenuPar?.userId ?? 'un autre utilisateur'}.`)
      }
      r.echeance = debut + acquisition.dureeGarantieMs; r.etag = acquisition.etag; reservations.push(r)
    }
    const reserver = async (ids: string[], nouvellesIdentites: string[] = []) => {
      const controleSystematique = bilan && bilan.type !== 'renommerGlobal' && bilan.type !== 'supprimerVide'
      this.cibles = ids
      this.verifierSession()
      for (const id of [...ids].sort()) {
        if (id === this.sessionCourante?.identite.entretienId) reservations.push(this.sessionCourante.reservation)
        else {
          const droit = this.deps.verrouEntretien(id)
          await prendre(droit)
          // Une correction indépendante a pu être publiée entre la lecture et la réservation.
          const chemin = `entretiens/${id}.json`
          if (courants) {
            const frais = await this.lire(chemin)
            if (frais.contenu !== courants.get(chemin)?.contenu) throw new Error('Cet entretien a changé. Actualisez avant de confirmer la correction.')
            courants.set(chemin, frais)
          }
        }
      }
      if (bilan && courants && (reutilises?.size || controleSystematique)) {
        await this.confirmerBilan(bilan, courants, ids, nouvellesIdentites)
      }
    }
    try {
      this.verifierSession()
      const commande = j?.commande ?? bilan
      const regle = commande?.type === 'retirerAlias' ? commande.demande.regleAvant.id : undefined
      await prendre(this.deps.verrouCorpus(regle))
      if (regle) await verifierUsagesEnCours(this.deps.client, regle)
      if (j?.envoi !== undefined) {
        j.verrouCorpus = await this.preuveCorpus(reservations[0]); this.journal.ecrire(j)
        this.publicationIncertaine = true
      }
      const corpus = await this.lire('corpus.crp')
      if (j) {
        await reserver(j.sources.filter((s) => s.avant !== s.apres).map((s) => s.id))
        courants = await this.lireEtatCorrection(j, corpus)
      } else {
        const lecture = await this.lireEnsemble(corpus, reutilises)
        courants = new Map([['corpus.crp', lecture.lecture], ...[...lecture.sources].map(([id, s]): [string, Lecture] => [`entretiens/${id}.json`, s])])
      }
      return await action(courants, reservations, reserver)
    } finally {
      for (const r of reservations.reverse()) {
        if (!r.empruntee && (r.chemin !== CHEMIN_VERROU_CORPUS || !this.publicationIncertaine)) await r.provider.liberer(r.chemin).catch(() => {})
      }
    }
  }

  private verifierSession(): void {
    this.deps.verifierContexte(this.contexteSession, this.cibles)
    this.sessionCourante?.verifier()
    if (this.deps.sessionsLocales().some((id) => this.cibles?.includes(id) && id !== this.contexteSession?.entretienId)) {
      throw new Error('Enregistrez et fermez les entretiens concernés avant de corriger leurs locuteurs.')
    }
  }

  private async verifierDroits(reservations: Reservation[]): Promise<void> {
    this.verifierSession()
    for (const r of reservations) {
      const debut = Date.now(), preuve = await (r.battre ? r.battre() : r.provider.battre(r.chemin))
      if (!preuve.ok) throw new Error('La protection d’un entretien a été perdue. La correction reste à reprendre.')
      r.echeance = debut + preuve.dureeGarantieMs; r.etag = preuve.etag
    }
    this.garantir(reservations)
  }

  private garantir(reservations: Reservation[]): void {
    this.verifierSession()
    if (reservations.some((r) => !r.echeance || Date.now() + margePublication >= r.echeance)) throw new Error('La protection des entretiens va expirer. Aucun nouvel envoi n’est autorisé.')
  }
}
