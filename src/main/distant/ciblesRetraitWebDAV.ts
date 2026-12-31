import type { BlocageRetraitAnon } from '../../shared/corpus/lotAnon'
import type { InstantaneAnonWebDAV } from './inventaireAnonWebDAV'
import type { SourceBilanWebDAV } from './bilanAnonWebDAV'
import { messageRefusOperation } from './messagesVerrou'
import { verifierUsagesEnCours } from './usagesReglesWebDAV'
import type { CorpusFichier } from '../../shared/format'
import { ProviderFilesLock } from '../verrous/providerFilesLock'
import { ProviderPutConditionnel } from '../verrous/providerPutConditionnel'
import type { VerrouProvider } from '../verrous/types'
import type { ClientWebDAV } from '../webdav/client'

export type DroitRetrait = { provider: VerrouProvider; chemin: string; echeance?: number; dateNative?: number }

export class RefusRetraitWebDAV extends Error {
  readonly blocage: BlocageRetraitAnon
  constructor(message: string, occupes: BlocageRetraitAnon['occupes'] = []) {
    super(message)
    this.blocage = { statut: 'bloque', occupes }
  }
}

/** Pendant un retrait, les entretiens encore à traiter restent réservés.
 *  Chaque droit est transmis au traitement de sa cible, qui le rend après publication. */
export class ReservationsRegleWebDAV {
  private readonly enAttente = new Map<string, DroitRetrait>()
  private readonly retenus = new Map<string, DroitRetrait>()
  private regleEnCours?: string
  private corpus?: DroitRetrait
  private liberationIncertaine = false

  constructor(private readonly deps: {
    client: ClientWebDAV; utilisateur: () => string; verrouEntretien: (id: string) => DroitRetrait
    verrouCorpus: (regle?: string) => DroitRetrait; machineId?: () => string
    sessionsLocales: () => string[]; maintenant?: () => number
  }, private readonly envoiEnCours: () => boolean, private readonly catalogue: 'continu' | 'par-etape' = 'continu') {}

  private maintenant() { return (this.deps.maintenant ?? Date.now)() }

  sessionPresente(id: string) {
    return this.deps.sessionsLocales().some(s => s === id || s === `entretiens/${id}.json` || s.endsWith(`:${id}`))
  }

  private exigerSansSession(ids: string[]) {
    if (ids.some(id => this.sessionPresente(id))) throw new Error('Fermez la session locale ou récupérable de cette cible puis recalculez la reprise.')
  }

  async reserver(corpus: CorpusFichier, ids: string[]) {
    if (!this.regleEnCours) throw new Error('La règle à modifier est inconnue.')
    await verifierUsagesEnCours(this.deps.client, this.regleEnCours)
    const occupes = await this.verifier(corpus, ids, true)
    if (occupes.length) throw new RefusRetraitWebDAV('Des entretiens sont en cours de modification.', occupes)
  }

  /** Seules les lectures faites sous réservation peuvent servir de référence avant l’envoi. */
  async verifierAccord(frais: InstantaneAnonWebDAV, cibles: { id: string; avant: unknown }[], expire: number) {
    const actuels = new Map(frais.entretiens.map(e => [e.id, e]))
    const sources = new Map<string, SourceBilanWebDAV>()
    for (const e of cibles) {
      const actuel = actuels.get(e.id)
      if (!actuel?.source || JSON.stringify(actuel.data) !== JSON.stringify(e.avant)) {
        throw new RefusRetraitWebDAV('Un entretien a changé. Vérifiez de nouveau le bilan.')
      }
      sources.set(e.id, actuel.source)
    }
    await this.maintenir(true)
    this.exigerSansSession([...sources.keys()])
    this.garantir()
    if (expire <= this.maintenant()) throw new RefusRetraitWebDAV('Le bilan a expiré. Recalculez-le.')
    return sources
  }

  /** L’aperçu observe seulement. À la confirmation, seule une acquisition effective suffit. */
  async verifier(corpus: CorpusFichier, ids: string[], reserver = false) {
    const occupes: BlocageRetraitAnon['occupes'] = []
    const observer = !reserver && ids.length >= 3 ? await this.observerDossier(ids[0]) : undefined
    for (const id of [...ids].sort()) {
      const titre = corpus.membership[id].titre || id
      if (this.sessionPresente(id)) {
        occupes.push({ titre, utilisateur: 'sur ce poste' })
        continue
      }
      const v = this.deps.verrouEntretien(id)
      if (!reserver || occupes.length) {
        const utilisateur = observer ? await observer(id, v) : await this.detenteur(v)
        if (utilisateur !== undefined) occupes.push({ titre, utilisateur })
        continue
      }
      const debut = this.maintenant()
      const prise = await v.provider.acquerir(v.chemin)
      if (!prise.ok) {
        const utilisateur = v.provider instanceof ProviderFilesLock ? await this.detenteur(v) : prise.tenuPar?.userId
        occupes.push({ titre, utilisateur: utilisateur || null })
        continue
      }
      v.echeance = debut + prise.dureeGarantieMs
      this.enAttente.set(v.chemin, v)
      await this.identifier(v)
      await this.maintenir()
    }
    return occupes
  }

  /** Une seule consultation suffit pour les droits natifs.
   *  En coopératif, seuls les fichiers de réservation présents peuvent nommer un titulaire. */
  private async observerDossier(id: string) {
    try {
      if (this.deps.verrouEntretien(id).provider instanceof ProviderFilesLock) {
        const etats = await this.deps.client.etatsVerrouxDossier('entretiens')
        return (id: string) => {
          const etat = etats[`${id}.json`]
          return etat?.verrouille ? etat.owner || null : undefined
        }
      }
      const fichiers = await this.deps.client.propfind('verrous')
      const presents = new Set(fichiers.map(f => `verrous/${f.chemin}`))
      return (_id: string, v: DroitRetrait) => presents.has(v.chemin) ? this.detenteur(v) : undefined
    } catch {
      // Si le dossier est inaccessible, interroger chaque cible séparément.
      return undefined
    }
  }

  private async detenteur(v: DroitRetrait) {
    if (v.provider instanceof ProviderFilesLock) {
      const etat = await this.deps.client.etatVerrouNatif(v.chemin)
      return etat?.verrouille ? etat.owner || null : undefined
    }
    const etat = await v.provider.etat(v.chemin)
    if (etat && v.provider instanceof ProviderPutConditionnel && v.provider.operationAbandonneeSurCePoste(etat)) return undefined
    return etat?.userId
  }

  private async identifier(v: DroitRetrait) {
    if (!(v.provider instanceof ProviderFilesLock)) return
    const etat = await this.deps.client.etatVerrouNatif(v.chemin)
    if (!etat?.verrouille || !etat.owner || etat.owner !== this.deps.utilisateur() || !etat.time || etat.time < 0 || !Number.isSafeInteger(etat.time)
      || etat.timeout !== null && (!Number.isSafeInteger(etat.timeout) || etat.timeout < 0)
      || v.dateNative !== undefined && v.dateNative !== etat.time) throw new Error('Le droit de modifier l’entretien a changé.')
    v.dateNative = etat.time
    v.echeance = Math.min(v.echeance!, (etat.time + (etat.timeout || 3600)) * 1000)
  }

  /** Contrôler la même prise, pas seulement le même compte.
   *  En coopératif, le fournisseur compare aussi le poste, la session et la date de prise. */
  private async verifierDroit(v: DroitRetrait) {
    if (this.maintenant() >= v.echeance!) throw new Error('Le droit de modifier l’entretien a expiré.')
    if (v.provider instanceof ProviderFilesLock) {
      if (v.dateNative === undefined) throw new Error('Le titulaire de l’entretien est inconnu.')
      await this.identifier(v)
    } else if (!(v.provider instanceof ProviderPutConditionnel) || !await v.provider.verifierDetention(v.chemin)) {
      throw new Error('Le droit de modifier l’entretien a changé.')
    }
    if (this.maintenant() >= v.echeance!) throw new Error('Le droit de modifier l’entretien a expiré.')
  }

  private async maintenir(verifierTous = false) {
    for (const v of this.enAttente.values()) {
      if (verifierTous || this.maintenant() + 120_000 >= v.echeance!) await this.maintenirCible(v)
    }
  }

  private async maintenirCible(v: DroitRetrait) {
    await this.verifierDroit(v)
    const debut = this.maintenant()
    if (debut + 120_000 < v.echeance!) return
    if (debut >= v.echeance!) throw new Error('Le droit de modifier l’entretien a expiré.')
    const preuve = await v.provider.battre(v.chemin)
    if (!preuve.ok) throw new Error('Le droit de modifier l’entretien a changé.')
    v.echeance = debut + preuve.dureeGarantieMs
    if (v.provider instanceof ProviderFilesLock) {
      delete v.dateNative
      await this.identifier(v)
    }
  }

  private garantir() {
    for (const v of this.enAttente.values()) {
      if (this.maintenant() + 60_000 >= v.echeance!) throw new Error('Le droit de modifier un entretien va expirer.')
    }
  }

  private prendre(chemin: string) {
    const v = this.enAttente.get(chemin)
    this.enAttente.delete(chemin)
    return v
  }

  private async rendre(v: DroitRetrait) {
    try {
      if (v.provider instanceof ProviderFilesLock || this.catalogue === 'par-etape') await this.verifierDroit(v)
      await v.provider.liberer(v.chemin)
    } catch { this.liberationIncertaine = true }
  }

  /** Le retrait de variante reconnaît un envoi par lecture, sans reprendre les droits. */
  async rendreRetenus() {
    for (const v of this.retenus.values()) await this.rendre(v)
    this.retenus.clear()
  }

  commencer(regle: string) { this.regleEnCours = regle; this.liberationIncertaine = false }

  async terminer(refus?: RefusRetraitWebDAV) {
    this.regleEnCours = undefined
    const v = this.corpus
    this.corpus = undefined
    for (const cible of [...this.enAttente.values()].reverse()) await this.rendre(cible)
    this.enAttente.clear()
    if (v && !this.envoiEnCours()) {
      this.retenus.delete(v.chemin)
      await this.rendre(v)
    }
    if (refus && this.liberationIncertaine) refus.blocage.liberationIncertaine = true
  }

  /** La dissociation et la suppression gardent le catalogue entre les étapes.
   *  Un envoi incertain conserve ses droits jusqu’à la vérification du suivi. */
  async avecVerrous<T>(ids: string[], action: (maintenir: () => Promise<void>, garantir: (relire?: boolean) => Promise<void>) => Promise<T>): Promise<T> {
    this.exigerSansSession(ids)
    const verrous: DroitRetrait[] = []
    try {
      for (const demande of [this.deps.verrouCorpus(this.regleEnCours), ...ids.map((id) => this.deps.verrouEntretien(id))]) {
        this.exigerSansSession(ids)
        const existant = this.retenus.get(demande.chemin) ?? this.prendre(demande.chemin)
        const v = existant ?? demande
        if (!existant) {
          const debut = this.maintenant(), acquisition = await v.provider.acquerir(v.chemin)
          if (!acquisition.ok) throw new Error(messageRefusOperation(v.chemin, acquisition.tenuPar, this.deps.machineId?.()))
          v.echeance = debut + acquisition.dureeGarantieMs
        }
        verrous.push(v)
        if (!existant) await this.identifier(v)
      }
      const maintenir = async () => {
        this.exigerSansSession(ids)
        await this.maintenir()
        for (const v of verrous) {
          if (this.maintenant() + 120_000 >= v.echeance!) await this.maintenirCible(v)
        }
      }
      const garantir = async (relire = false) => {
        if (relire) for (const v of verrous) await this.verifierDroit(v)
        this.exigerSansSession(ids)
        this.garantir()
        if (verrous.some((v) => this.maintenant() + 60_000 >= (v.echeance ?? 0))) throw new Error('Un verrou va expirer ; aucun PUT envoyé.')
      }
      await maintenir()
      // Pendant l’application, les droits sont relus juste avant l’envoi.
      await garantir(!this.regleEnCours)
      return await action(maintenir, garantir)
    } finally {
      const incertain = this.envoiEnCours()
      const corpus = verrous[0]
      for (const v of verrous.reverse()) {
        if (incertain) this.retenus.set(v.chemin, v)
        else if (this.regleEnCours && this.catalogue === 'continu' && v === corpus) { this.retenus.set(v.chemin, v); this.corpus = v }
        else { this.retenus.delete(v.chemin); await this.rendre(v) }
      }
    }
  }
}
