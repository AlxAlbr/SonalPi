import { randomUUID } from 'node:crypto'
import { ErreurHttp, type ClientWebDAV } from '../webdav/client'
import { analyserContenu, ProviderPutConditionnel, rendreVerrouLibre } from '../verrous/providerPutConditionnel'
import type { IdentiteSession } from './sessions'
import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier, type RegleAnon, type Locuteur } from '../../shared/format'
import { verifierBarriereDissociationWebDAV } from '../../shared/corpus/barriereDissociationWebDAV'
import { verifierReferencesLocuteurs } from '../../shared/corpus/identitesLocuteurs'
import { verifierChoixPseudosAnon } from '../../shared/corpus/choixPseudosAnon'
import { etagImportWebDAVFort } from './journalCorrespondancesWebDAV'
import { JournalGardePseudosWebDAV, type EnvoiGardePseudosWebDAV } from './journalGardePseudosWebDAV'
import { empreinteCorrespondance } from '../tablesCorrespondance'
import { messageRefusDefinitions } from './messagesVerrou'

export class RefusAvantEnvoiPseudos extends Error {}

const cheminCorpus = 'verrous/corpus.lock.json'
const droitsIncertains = new WeakSet<ProviderPutConditionnel>()

/** Garde la définition jusqu’à une issue connue du PUT, même si l’entretien est déjà verrouillé. */
export class GardePseudosWebDAV {
  private readonly journal: JournalGardePseudosWebDAV
  private readonly destination: string
  private retenu?: { provider: ProviderPutConditionnel; envoi: EnvoiGardePseudosWebDAV }
  private enCours = false
  constructor(private readonly client: ClientWebDAV, private readonly identite: () => IdentiteSession, dirLocal: string,
    private readonly surConfirmation?: (chemin: string, contenu: string, etag: string) => void) {
    this.destination = empreinteCorrespondance(client.config.baseUrl.replace(/\/+$/, ''))
    this.journal = new JournalGardePseudosWebDAV(dirLocal, this.destination)
  }
  verrouIncertain(provider: ProviderPutConditionnel) { return droitsIncertains.has(provider) }
  /** Vrai si une publication incertaine retient volontairement le verrou des définitions. */
  get retientVerrou() { return !!this.retenu || this.enCours }
  lireEnvoi() { return this.journal.lire() }
  exigerDisponible() {
    if (this.journal.lire()) throw new Error('Une publication d’entretien WebDAV reste indéterminée. Actualisez le corpus pour relire son issue avant toute nouvelle mutation ; aucun rejeu ni forçage de verrou.')
  }
  /** Un arrêt après acceptation laisse la réservation du corpus en place.
   *  Seules sa signature exacte et la version envoyée permettent de conclure sans nouvel envoi. */
  async reconnaitreEditionInterrompue(j: EnvoiGardePseudosWebDAV): Promise<boolean> {
    const garde = j.gardeEdition, moi = this.identite()
    if (!garde || garde.sessionEdition === moi.sessionId || this.retenu || this.enCours) return false
    this.enCours = true
    try {
      const source = await this.client.getTexteAvecEtag(j.chemin)
      if (!etagImportWebDAVFort(source.etag) || source.contenu !== j.contenu) return false
      const lu = await this.client.getTexteAvecEtag(cheminCorpus).catch(e => {
        if (e instanceof ErreurHttp && e.statut === 404) return null
        throw e
      })
      if (!lu || lu.etag !== garde.etag) return false
      const v = analyserContenu(lu.contenu)
      if (!v || v.nature || v.machineId !== moi.machineId || v.userId !== moi.userId || v.sessionId !== garde.sessionGarde) return false
      if (JSON.stringify(this.journal.lire()) !== JSON.stringify(j)) throw new Error('La publication a changé pendant la vérification. Rouvrez le corpus.')
      this.surConfirmation?.(j.chemin, j.contenu, source.etag)
      this.journal.effacer()
      await rendreVerrouLibre(this.client, cheminCorpus, lu.etag)
      return true
    } finally { this.enCours = false }
  }
  /** Reconnaît seulement l’image acceptée ; l’original ne prouve jamais un refus. */
  async reconcilier(): Promise<void> {
    const j = this.journal.lire()
    if (!j) return
    if (this.enCours) throw new Error('Une publication d’entretien WebDAV est en cours. Attendez son issue.')
    if (this.retenu && JSON.stringify(this.retenu.envoi) !== JSON.stringify(j)) throw new Error('L’intention de publication a changé. Aucun rejeu autorisé.')
    if (j.gardeEdition && await this.reconnaitreEditionInterrompue(j)) return
    const provider = this.retenu?.provider ?? this.provider()
    if (!this.retenu) {
      if (!(await provider.acquerir(cheminCorpus)).ok) throw new Error('Le verrou corpus d’une publication incertaine reste tenu. Aucun forçage autorisé.')
      this.retenu = { provider, envoi: j }
      droitsIncertains.add(provider)
    }
    this.enCours = true
    try {
      if (!(await provider.battre(cheminCorpus)).ok) throw new Error('Le droit de la publication incertaine a été perdu.')
      const source = await this.client.getTexteAvecEtag(j.chemin)
      if (!etagImportWebDAVFort(source.etag) || source.contenu !== j.contenu) throw new Error('La publication reste indéterminée. Aucun rejeu ni libération automatique autorisé.')
      this.surConfirmation?.(j.chemin, j.contenu, source.etag)
      this.journal.effacer()
      droitsIncertains.delete(provider)
      this.retenu = undefined
      await provider.liberer(cheminCorpus)
    } finally { this.enCours = false }
  }
  private provider(sessionId = `garde-${randomUUID()}`) {
    const identite = { ...this.identite(), sessionId }
    return new ProviderPutConditionnel(this.client, () => identite)
  }
  /** Les envois d'entretien de ce poste passent l'un après l'autre.
   *  Sans cela, un envoi automatique encore en cours ferait refuser l'envoi demandé à la fermeture de l'entretien. */
  async publier<T>(contenu: string, contenuAvant: string, envoi: (garantir: () => void) => Promise<T>, chemin: string, editionCooperative = false): Promise<T> {
    const precedent = this.fileEnvois
    let terminer!: () => void
    this.fileEnvois = new Promise<void>((resolve) => { terminer = resolve })
    await precedent
    try { return await this.publierSeul(contenu, contenuAvant, envoi, chemin, editionCooperative) }
    finally { terminer() }
  }
  private fileEnvois: Promise<void> = Promise.resolve()
  private async publierSeul<T>(contenu: string, contenuAvant: string, envoi: (garantir: () => void) => Promise<T>, chemin: string, editionCooperative: boolean): Promise<T> {
    await this.reconcilier()
    const sessionGarde = `garde-${randomUUID()}`
    const provider = this.provider(sessionGarde)
    const debut = Date.now()
    const acquisition = await provider.acquerir(cheminCorpus)
    if (!acquisition.ok) {
      // L'interface rappelle elle-même que le travail reste sur ce poste.
      throw new Error(messageRefusDefinitions(acquisition.tenuPar, this.identite().machineId))
    }
    // Le verrou vient d'être posé : sa durée garantie suffit, sans le relire tout de suite.
    const gardeEdition = editionCooperative && etagImportWebDAVFort(acquisition.etag)
      ? { sessionEdition: this.identite().sessionId, sessionGarde, etag: acquisition.etag } : undefined
    const droitFrais = { debut, dureeGarantieMs: acquisition.dureeGarantieMs, gardeEdition }
    try { return await this.publierSousVerrou(contenu, contenuAvant, envoi, provider, chemin, {}, {}, droitFrais) }
    finally { if (!this.verrouIncertain(provider)) await provider.liberer(cheminCorpus).catch(() => {}) }
  }
  /** Réutilise uniquement le provider déjà acquis par une transaction main. */
  async publierSousVerrou<T>(contenu: string, contenuAvant: string, envoi: (garantir: () => void) => Promise<T>, provider: ProviderPutConditionnel,
    chemin: string, nouvellesRegles: Record<string, RegleAnon> = {}, nouvellesIdentites: Record<string, Locuteur> = {},
    droitFrais?: { debut: number; dureeGarantieMs: number; gardeEdition?: EnvoiGardePseudosWebDAV['gardeEdition'] }): Promise<T> {
    this.exigerDisponible()
    const debut = droitFrais?.debut ?? Date.now()
    const preuve = droitFrais ? { ok: true as const, dureeGarantieMs: droitFrais.dureeGarantieMs } : await provider.battre(cheminCorpus)
    if (!preuve.ok) throw new Error('Le verrou des définitions a été perdu. Aucun PUT envoyé.')
    const source = await this.client.getTexteAvecEtag('corpus.crp')
    if (!etagImportWebDAVFort(source.etag)) throw new Error('Le serveur ne fournit pas d’ETag fort. Aucun PUT envoyé.')
    let corpus: CorpusFichier; let avant: EntretienFichier; let candidat: EntretienFichier
    try { corpus = JSON.parse(source.contenu); avant = JSON.parse(contenuAvant); candidat = JSON.parse(contenu) }
    catch { throw new Error('La base publiée ou le candidat est illisible. Aucun PUT envoyé.') }
    if (corpus.formatVersion !== FORMAT_VERSION || candidat.formatVersion !== FORMAT_VERSION
      || !Array.isArray(avant.annotations) || !Array.isArray(candidat.annotations)) throw new Error('La publication n’est pas prise en charge dans ce format.')
    const id = /^entretiens\/([^/]+)\.json$/.exec(chemin)?.[1]
    if (!id) throw new Error('La destination de publication d’entretien est invalide.')
    const locuteurs: Record<string, Locuteur> = Object.assign(Object.create(null), corpus.locuteurs)
    for (const [id, identite] of Object.entries(nouvellesIdentites)) {
      if (Object.hasOwn(locuteurs, id)) throw new Error('Un locuteur importé existe déjà. Recalculez l’import.')
      locuteurs[id] = identite
    }
    verifierReferencesLocuteurs(candidat, { locuteurs })
    verifierBarriereDissociationWebDAV(corpus, candidat, id)
    const regles: Record<string, RegleAnon> = Object.assign(Object.create(null), corpus.reglesAnon ?? {})
    for (const [id, regle] of Object.entries(nouvellesRegles)) {
      if (Object.hasOwn(regles, id)) throw new Error('Une règle importée existe déjà. Recalculez l’import.')
      regles[id] = regle
    }
    verifierChoixPseudosAnon(candidat.annotations, regles, avant.annotations)
    const frais = await this.client.getTexteAvecEtag('corpus.crp')
    if (frais.etag !== source.etag || frais.contenu !== source.contenu) throw new Error('Les définitions ont changé. Aucun PUT envoyé.')
    if (Date.now() + 60_000 >= debut + preuve.dureeGarantieMs) throw new Error('Le verrou des définitions va expirer. Aucun PUT envoyé.')
    const intention: EnvoiGardePseudosWebDAV = { version: 1, destination: this.destination, chemin, contenu, gardeEdition: droitFrais?.gardeEdition }
    try { this.journal.ecrire(intention) } catch (e) {
      try { this.journal.effacer() } catch { this.retenu = { provider, envoi: intention }; droitsIncertains.add(provider) }
      throw e
    }
    if (Date.now() + 60_000 >= debut + preuve.dureeGarantieMs) {
      this.journal.effacer()
      throw new Error('Le verrou des définitions va expirer. Aucun PUT envoyé.')
    }
    this.enCours = true
    try {
      const resultat = await envoi(() => {
        if (Date.now() + 60_000 >= debut + preuve.dureeGarantieMs) throw new RefusAvantEnvoiPseudos('Le verrou des définitions va expirer. Aucun PUT envoyé.')
      })
      this.journal.effacer()
      return resultat
    } catch (e) {
      if (e instanceof RefusAvantEnvoiPseudos || (e instanceof ErreurHttp && [400, 401, 403, 404, 409, 412, 413, 423].includes(e.statut))) this.journal.effacer()
      else { this.retenu = { provider, envoi: intention }; droitsIncertains.add(provider) }
      throw e
    } finally { this.enCours = false }
  }
}
