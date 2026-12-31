import { randomUUID } from 'node:crypto'
import { ErreurHttp, type ClientWebDAV } from '../webdav/client'
import { analyserContenu, operationDuVerrou, ProviderPutConditionnel, rendreVerrouLibre } from '../verrous/providerPutConditionnel'
import { estPerime, type ContenuVerrou } from '../verrous/types'
import type { IdentiteSession } from './sessions'
import { type AjoutsDefinitionsWebDAV, verifierReferencesWebDAV } from './referencesDefinitionsWebDAV'
import { etagWebDAVFort } from '../webdav/validation'
import { JournalGardePublicationWebDAV, type EnvoiGardePublicationWebDAV } from './journalGardePublicationWebDAV'
import { empreinteCorrespondance } from '../tablesCorrespondance'
import { messageRefusDefinitions } from './messagesVerrou'
import { annoncerUsages, type UsagesReglesWebDAV } from './usagesReglesWebDAV'

export class RefusAvantEnvoiWebDAV extends Error {}

const cheminCorpus = 'verrous/corpus.lock.json'
const droitsIncertains = new WeakSet<ProviderPutConditionnel>()

interface EditionWebDAV {
  cooperative: boolean
  correctionLocale: boolean
  usages?: UsagesReglesWebDAV
  revalider: () => Promise<string>
}

/** Seule une publication ordinaire peut attendre la fin d’une autre garde courte.
 *  Le décalage évite que plusieurs postes redemandent tous la place au même instant. */
async function attendreRestitution(provider: ProviderPutConditionnel, titulaire: ContenuVerrou) {
  const limite = performance.now() + 2000
  for (const pause of [120, 300, 650]) {
    await new Promise(resolve => setTimeout(resolve, pause * (1 + Math.random() / 2)))
    if (performance.now() >= limite) break
    const resultat = await provider.acquerirSiRendu(cheminCorpus, titulaire, limite)
    if (resultat !== 'occupe') return resultat
  }
  return null
}

/** Les corrections indépendantes gardent seulement la réservation de l’entretien.
 *  Pour les autres envois, le catalogue reste réservé jusqu’à vérification du résultat. */
export class GardePublicationWebDAV {
  private readonly journal: JournalGardePublicationWebDAV
  private readonly destination: string
  private retenu?: { provider: ProviderPutConditionnel; envoi: EnvoiGardePublicationWebDAV }
  private enCours = false
  constructor(private readonly client: ClientWebDAV, private readonly identite: () => IdentiteSession, dirLocal: string,
    private readonly surConfirmation?: (chemin: string, contenu: string, etag: string) => void) {
    this.destination = empreinteCorrespondance(client.config.baseUrl.replace(/\/+$/, ''))
    this.journal = new JournalGardePublicationWebDAV(dirLocal, this.destination)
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
  async reconnaitreEditionInterrompue(j: EnvoiGardePublicationWebDAV): Promise<boolean> {
    const garde = j.gardeEdition, moi = this.identite()
    if (!garde || garde.sessionEdition === moi.sessionId || this.retenu || this.enCours) return false
    this.enCours = true
    try {
      const source = await this.client.getTexteAvecEtag(j.chemin)
      if (!etagWebDAVFort(source.etag) || source.contenu !== j.contenu) return false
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
  /** Une réponse perdue ne vaut confirmation que si le fichier contient exactement l’envoi. */
  async reconnaitreCorrection(j: EnvoiGardePublicationWebDAV): Promise<boolean> {
    if (!j.editionSeule || this.enCours || this.retenu) return false
    this.enCours = true
    try {
      const source = await this.client.getTexteAvecEtag(j.chemin)
      if (!etagWebDAVFort(source.etag) || source.etag === j.editionSeule.etagAvant || source.contenu !== j.contenu) return false
      if (JSON.stringify(this.journal.lire()) !== JSON.stringify(j)) throw new Error('La publication a changé pendant la vérification. Rouvrez le corpus.')
      this.surConfirmation?.(j.chemin, j.contenu, source.etag)
      this.journal.effacer()
      return true
    } finally { this.enCours = false }
  }
  /** Reconnaît seulement l’image acceptée ; l’original ne prouve jamais un refus. */
  async reconcilier(): Promise<void> {
    const j = this.journal.lire()
    if (!j) return
    if (this.enCours) throw new Error('Une publication d’entretien WebDAV est en cours. Attendez son issue.')
    if (this.retenu && JSON.stringify(this.retenu.envoi) !== JSON.stringify(j)) throw new Error('L’intention de publication a changé. Aucun rejeu autorisé.')
    if (j.editionSeule) {
      if (await this.reconnaitreCorrection(j)) return
      throw new Error('L’envoi reste à vérifier. Votre travail est conservé sur ce poste. Aucun nouvel envoi effectué.')
    }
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
      if (!etagWebDAVFort(source.etag) || source.contenu !== j.contenu) throw new Error('La publication reste indéterminée. Aucun rejeu ni libération automatique autorisé.')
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
  async publier<T>(contenu: string, contenuAvant: string, envoi: (garantir: () => void) => Promise<T>, chemin: string, edition?: EditionWebDAV): Promise<T> {
    const precedent = this.fileEnvois
    let terminer!: () => void
    this.fileEnvois = new Promise<void>((resolve) => { terminer = resolve })
    await precedent
    try { return await this.publierSeul(contenu, contenuAvant, envoi, chemin, edition) }
    finally { terminer() }
  }
  private fileEnvois: Promise<void> = Promise.resolve()
  private async publierSeul<T>(contenu: string, contenuAvant: string, envoi: (garantir: () => void) => Promise<T>, chemin: string, edition?: EditionWebDAV): Promise<T> {
    await this.reconcilier()
    if (edition?.correctionLocale) {
      const annonce = edition.usages && await annoncerUsages(this.client, chemin, edition.usages)
      let depart = false
      try {
        await annonce?.verifier()
        const source = await this.client.getTexteAvecEtag('corpus.crp')
        if (!etagWebDAVFort(source.etag)) throw new Error('Impossible de vérifier le corpus. Aucun envoi effectué.')
        verifierReferencesWebDAV({ chemin, contenu, contenuAvant, contenuCorpus: source.contenu, ajouts: {}, edition: true })
        const etagAvant = await edition.revalider()
        if (edition.usages && edition.usages.etag !== etagAvant) throw new RefusAvantEnvoiWebDAV('L’entretien a changé. Vérifiez votre travail avant de publier.')
        const editionSeule = { sessionEdition: this.identite().sessionId, etagAvant }
        depart = true
        return await this.envoyer({ version: 1, destination: this.destination, chemin, contenu, editionSeule }, envoi, () => {})
      } finally {
        if (annonce && (!depart || !this.journal.lire())) await annonce.terminer()
      }
    }
    const sessionGarde = `garde-${randomUUID()}`
    const provider = this.provider(sessionGarde)
    const debut = Date.now()
    const premiere = await provider.acquerir(cheminCorpus)
    let acquisition: Extract<typeof premiere, { ok: true }>
    if (premiere.ok) acquisition = premiere
    else {
      const tiers = premiere.tenuPar, poste = this.identite().machineId
      if (!edition || !tiers?.machineId || tiers.machineId === poste || tiers.nature
        || operationDuVerrou(tiers.sessionId) !== 'garde' || estPerime(tiers, Date.now())) {
        throw new Error(messageRefusDefinitions(tiers, poste))
      }
      const prise = await attendreRestitution(provider, tiers)
      if (!prise) throw new Error(messageRefusDefinitions(tiers, poste))
      acquisition = prise
    }
    const gardeEdition = edition?.cooperative && etagWebDAVFort(acquisition.etag)
      ? { sessionEdition: this.identite().sessionId, sessionGarde, etag: acquisition.etag } : undefined
    const droitFrais = { debut, dureeGarantieMs: acquisition.dureeGarantieMs, gardeEdition, edition: !!edition }
    try {
      if (!premiere.ok && edition) await edition.revalider()
      return await this.publierSousVerrou(contenu, contenuAvant, envoi, provider, chemin, {}, droitFrais)
    } finally { if (!this.verrouIncertain(provider)) await provider.liberer(cheminCorpus).catch(() => {}) }
  }
  /** Réutilise uniquement le provider déjà acquis par une transaction main. */
  async publierSousVerrou<T>(contenu: string, contenuAvant: string, envoi: (garantir: () => void) => Promise<T>, provider: ProviderPutConditionnel,
    chemin: string, ajouts: AjoutsDefinitionsWebDAV = {},
    droitFrais?: { debut: number; dureeGarantieMs: number; gardeEdition?: EnvoiGardePublicationWebDAV['gardeEdition']; edition: boolean }): Promise<T> {
    this.exigerDisponible()
    const debut = droitFrais?.debut ?? Date.now()
    const preuve = droitFrais ? { ok: true as const, dureeGarantieMs: droitFrais.dureeGarantieMs } : await provider.battre(cheminCorpus)
    if (!preuve.ok) throw new Error('Le verrou des définitions a été perdu. Aucun PUT envoyé.')
    const source = await this.client.getTexteAvecEtag('corpus.crp')
    if (!etagWebDAVFort(source.etag)) throw new Error('Le serveur ne fournit pas d’ETag fort. Aucun PUT envoyé.')
    verifierReferencesWebDAV({
      chemin, contenu, contenuAvant, contenuCorpus: source.contenu, ajouts, edition: droitFrais?.edition,
    })
    const frais = await this.client.getTexteAvecEtag('corpus.crp')
    if (frais.etag !== source.etag || frais.contenu !== source.contenu) throw new Error('Les définitions ont changé. Aucun PUT envoyé.')
    if (Date.now() + 60_000 >= debut + preuve.dureeGarantieMs) throw new Error('Le verrou des définitions va expirer. Aucun PUT envoyé.')
    const intention: EnvoiGardePublicationWebDAV = { version: 1, destination: this.destination, chemin, contenu, gardeEdition: droitFrais?.gardeEdition }
    return this.envoyer(intention, envoi, () => {
      if (Date.now() + 60_000 >= debut + preuve.dureeGarantieMs) throw new RefusAvantEnvoiWebDAV('Le verrou des définitions va expirer. Aucun PUT envoyé.')
    }, provider)
  }

  /** Les deux parcours partagent le journal et la règle de non-rejeu. */
  private async envoyer<T>(intention: EnvoiGardePublicationWebDAV, envoi: (garantir: () => void) => Promise<T>,
    garantir: () => void, provider?: ProviderPutConditionnel): Promise<T> {
    // Une transaction de ce poste a pu commencer pendant les dernières lectures.
    // Ne jamais remplacer son intention, ni l’effacer en cas de refus.
    if (this.enCours) throw new Error('Une autre publication est en cours sur ce poste. Réessayez après sa fin.')
    this.exigerDisponible()
    const retenir = () => {
      if (!provider) return
      this.retenu = { provider, envoi: intention }
      droitsIncertains.add(provider)
    }
    try { this.journal.ecrire(intention) } catch (e) {
      try { this.journal.effacer() } catch { retenir() }
      throw e
    }
    this.enCours = true
    try {
      garantir()
      const resultat = await envoi(garantir)
      this.journal.effacer()
      return resultat
    } catch (e) {
      if (e instanceof RefusAvantEnvoiWebDAV || (e instanceof ErreurHttp && [400, 401, 403, 404, 409, 412, 413, 423].includes(e.statut))) this.journal.effacer()
      else retenir()
      throw e
    } finally { this.enCours = false }
  }
}
