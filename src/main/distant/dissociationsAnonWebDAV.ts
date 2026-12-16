import { randomUUID } from 'node:crypto'
import { ouvrirBilanWebDAV } from './bilanAnonWebDAV'
import { ErreurHttp, type ClientWebDAV } from '../webdav/client'
import type { VerrouProvider } from '../verrous/types'
import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier } from '../../shared/format'
import { inventorierDissociationAnon, preparerDissociationAnon, type ApercuDissociationAnon, type BilanDissociationDistant, type DemandeDissociationAnon, type SuiviDissociationAnon } from '../../shared/corpus/dissociationAnon'
import { declarationDissociationConservee, lireBarriereDissociationWebDAV, verifierBarriereDissociationWebDAV } from '../../shared/corpus/barriereDissociationWebDAV'
import { JournalDissociationAnonWebDAV, barriereDissociationWebDAV, protectionsDissociationWebDAV, egauxDissociationWebDAV as egaux, type LotDissociationWebDAV, type EnvoiDissociationWebDAV } from './journalDissociationAnonWebDAV'
import { etagImportWebDAVFort, idImportWebDAVSain } from './journalCorrespondancesWebDAV'
import { empreinteCorrespondance } from '../tablesCorrespondance'
import { messageRefusOperation } from './messagesVerrou'

interface Lecture { contenu: string; etag: string }
type Verrou = { provider: VerrouProvider; chemin: string; echeance?: number }
interface Dependances {
  client: ClientWebDAV; dirLocal: string; sessionsLocales: () => string[]
  verrouCorpus: () => Verrou; verrouEntretien: (id: string) => Verrou
  /** Identifiant de ce poste, pour dire si un verrou refusé vient de lui. */
  machineId?: () => string
  miroir: (chemin: string, contenu: string, etag: string) => void; maintenant?: () => number
}
interface Instantane {
  corpus: CorpusFichier; sourceCorpus: Lecture
  entretiens: Array<{ id: string; titre: string; data?: EntretienFichier; source?: Lecture }>
}
const sources = (s: Instantane) => s.entretiens.map((e) => ({ id: e.id, titre: e.titre, data: e.data }))
class InventaireTropGrand extends Error {}

/** Transfère les seules cibles consenties ; le verrou corpus et la barrière protègent le retrait final. */
export class DissociationsAnonWebDAV {
  private readonly journal: JournalDissociationAnonWebDAV
  private readonly destination: string
  private readonly retenus = new Map<string, Verrou>()
  /** Pendant une application, la réservation du corpus est gardée d'une étape à l'autre.
   *  La rendre puis la reprendre aussitôt échoue sur certains serveurs, qui montrent encore le verrou supprimé. */
  private corpusGarde: { actif: boolean; verrou?: Verrou } = { actif: false }
  private readonly cache = new Map<string, { expire: number; instantane: Instantane; plan: ReturnType<typeof preparerDissociationAnon>; reprise?: string }>()
  private enCours = false
  private miroirIncomplet = false
  constructor(private readonly deps: Dependances) {
    this.destination = empreinteCorrespondance(deps.client.config.baseUrl.replace(/\/+$/, ''))
    this.journal = new JournalDissociationAnonWebDAV(deps.dirLocal, this.destination)
  }
  get occupe() { return this.enCours }
  private maintenant() { return (this.deps.maintenant ?? Date.now)() }
  private exigerLibre() {
    if (this.enCours) throw new Error('Une dissociation WebDAV est déjà en cours.')
    this.exigerMiroirComplet()
  }
  exigerMiroirComplet() {
    if (this.miroirIncomplet) throw new Error('Le miroir de dissociation reste incomplet. Relisez le suivi ou rouvrez sans rejouer.')
  }
  oublierApercu(token: string) { this.cache.delete(token) }
  viderApercus() { this.cache.clear() }
  ciblesApercu(token: string): string[] {
    const p = this.cache.get(token)
    if (!p || p.expire <= this.maintenant()) throw new Error('L’aperçu de dissociation a expiré. Recalculez-le.')
    return p.plan.entretiens.map((e) => e.id)
  }
  cibleProtegee(id: string) {
    const j = this.journal.lire()
    return !!j && !j.regleRetiree && (j.cibles.some((c) => c.id === id && c.etat === 'a-faire') || j.nouvellesCibles.includes(id))
  }
  lireSuivi(): SuiviDissociationAnon | null {
    const j = this.journal.lire()
    return j && (!j.regleRetiree || this.miroirIncomplet) ? { ...this.bilan(j), demande: structuredClone(j.demande) } : null
  }
  private bilan(j: LotDissociationWebDAV): BilanDissociationDistant {
    const b: BilanDissociationDistant = { annotations: 0, anonymisees: 0, exceptions: 0, incluses: 0, entretiens: 0, definitionsLocales: 0,
      ...(this.miroirIncomplet ? { miroirIncomplet: true } : {}),
      regleRetiree: j.regleRetiree, operationId: j.operationId, statut: j.envoi ? 'indetermine' : j.regleRetiree && !this.miroirIncomplet ? 'termine' : 'partiel',
      differes: j.cibles.filter((c) => c.etat === 'a-faire').map((c) => ({ id: c.id, motif: c.motif ?? 'Transfert restant à publier.' })),
      nouvellesCibles: [...j.nouvellesCibles], ...(j.motif ? { motif: j.motif } : {}) }
    for (const c of j.cibles.filter((c) => c.etat === 'confirme')) {
      for (const k of ['annotations', 'anonymisees', 'exceptions', 'incluses', 'entretiens', 'definitionsLocales'] as const) b[k] += c.bilan[k]
    }
    return b
  }
  async preparer(demande: DemandeDissociationAnon): Promise<ApercuDissociationAnon> {
    this.exigerLibre()
    if (this.lireSuivi()) throw new Error('Un lot de dissociation reste à reprendre.')
    this.enCours = true
    try {
      const s = await this.lireInventaire(undefined, true)
      if (s.corpus.dissociationAnon !== undefined) throw new Error('Une dissociation publiée est déjà engagée.')
      return this.memoriser(s, demande)
    } finally { this.enCours = false }
  }
  async preparerReprise(operationId: string): Promise<ApercuDissociationAnon> {
    this.exigerLibre()
    const j = this.exigerLot(operationId)
    if (j.envoi) throw new Error('La publication reste indéterminée. Relisez son suivi, aucun rejeu autorisé.')
    this.enCours = true
    try {
      const s = await this.lireInventaire()
      this.verifierCorpus(j, s.corpus); this.verifierMemoires(j, s)
      return this.memoriser(s, j.demande, j.operationId)
    } finally { this.enCours = false }
  }
  private memoriser(s: Instantane, demande: DemandeDissociationAnon, reprise?: string): ApercuDissociationAnon {
    const plan = preparerDissociationAnon(s.corpus, sources(s), demande)
    const j = reprise ? this.exigerLot(reprise) : null
    if (j && plan.entretiens.some((e) => j.cibles.some((c) => c.id === e.id && c.etat === 'confirme'))) {
      throw new Error('De nouveaux liens figurent dans une cible acquise. Examinez leur provenance avant tout transfert.')
    }
    const token = randomUUID()
    const apercu: ApercuDissociationAnon = { ...structuredClone(plan.inventaire), token, lecture: 'webdav', applicationDisponible: true,
      ciblesRetirees: j?.cibles.filter((c) => c.etat === 'a-faire' && !plan.entretiens.some((e) => e.id === c.id)).map((c) => c.id) ?? [], ...(reprise ? { reprise } : {}) }
    if (Buffer.byteLength(JSON.stringify(apercu)) > 8 * 1024 * 1024) throw new Error('L’aperçu de dissociation dépasse 8 Mio.')
    for (const [t, p] of this.cache) if (p.expire <= this.maintenant()) this.cache.delete(t)
    while (this.cache.size >= 3) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(token, { expire: this.maintenant() + 300_000, instantane: structuredClone(s), plan, reprise })
    return apercu
  }
  async appliquer(token: string, confirmee: boolean): Promise<BilanDissociationDistant> {
    const p = this.cache.get(token); this.cache.delete(token)
    if (!p || p.expire <= this.maintenant()) throw new Error('L’aperçu de dissociation a expiré. Recalculez-le.')
    if (confirmee !== true) throw new Error('Confirmez explicitement la dissociation globale et ses définitions locales complètes.')
    this.exigerLibre()
    let j = p.reprise ? this.exigerLot(p.reprise) : null
    if (j?.envoi) throw new Error('La publication reste indéterminée. Aucun rejeu autorisé.')
    if (!j && this.lireSuivi()) throw new Error('Un lot de dissociation reste à reprendre.')
    this.enCours = true; this.corpusGarde = { actif: true }
    try {
      await this.avecVerrous([], async (maintenir, garantir) => {
        const frais = await this.lireInventaire(maintenir)
        if (!egaux(frais.corpus, p.instantane.corpus) || frais.sourceCorpus.etag !== p.instantane.sourceCorpus.etag) throw new Error('Le corpus a changé depuis l’aperçu. Recalculez la dissociation.')
        if (j) { this.verifierCorpus(j, frais.corpus); this.verifierMemoires(j, frais) }
        const controle = inventorierDissociationAnon(frais.corpus, sources(frais), p.plan.inventaire.demande)
        if (!controle.faisable) throw new Error('L’inventaire publié présente des obstacles. Aucun transfert autorisé.')
        const ids = new Set(p.plan.entretiens.map((e) => e.id))
        if (controle.entretiens.some((e) => e.annotations && !ids.has(e.id))) throw new Error('De nouveaux usages exigent un nouvel aperçu et consentement.')
        if (!j) j = { version: 1, destination: this.destination, operationId: `dissociation-${randomUUID()}`, demande: structuredClone(p.plan.inventaire.demande),
          corpusAvant: structuredClone(frais.corpus), barriereConfirmee: false, protegees: [], regleRetiree: false, cibles: [], nouvellesCibles: [] }
        for (const c of j.cibles.filter((c) => c.etat === 'a-faire' && !ids.has(c.id))) c.etat = 'retire'
        for (const e of p.plan.entretiens) {
          j.cibles = j.cibles.filter((c) => c.id !== e.id)
          j.corpusAvant.membership[e.id] = structuredClone(frais.corpus.membership[e.id])
          const corpus = { ...structuredClone(j.corpusAvant), membership: { [e.id]: j.corpusAvant.membership[e.id] } }
          const plan = preparerDissociationAnon(corpus, [{ id: e.id, titre: e.id, data: e.avant }], j.demande)
          j.cibles.push({ id: e.id, avant: JSON.stringify(e.avant), apres: JSON.stringify(e.apres), bilan: plan.bilan, etat: 'a-faire' })
        }
        j.nouvellesCibles = []; delete j.motif; this.journal.ecrire(j)
        const protegees = protectionsDissociationWebDAV(j)
        if (!j.barriereConfirmee || !egaux(protegees, j.protegees)) {
          const apres = structuredClone(frais.corpus)
          apres.dissociationAnon = { ...barriereDissociationWebDAV(j), cibles: protegees }
          await this.publier(j, { phase: 'barriere', chemin: 'corpus.crp', avant: frais.sourceCorpus.contenu,
            apres: this.serialiser(apres, frais.sourceCorpus.contenu), etagAvant: frais.sourceCorpus.etag }, garantir)
        }
      })
      for (const c of j!.cibles.filter((c) => c.etat === 'a-faire')) {
        try {
          await this.avecVerrous([c.id], async (maintenir, garantir) => {
            await maintenir()
            const corpusSource = await this.lire('corpus.crp'), corpus = this.corpus(corpusSource.contenu)
            this.verifierCorpus(j!, corpus)
            if (!Object.hasOwn(corpus.membership, c.id)) throw new Error('La cible ne fait plus partie du corpus. Recalculez la reprise.')
            const source = await this.lire(`entretiens/${c.id}.json`)
            if (!egaux(this.entretien(source.contenu), JSON.parse(c.avant))) throw new Error('La cible a changé. Recalculez la reprise, aucun écrasement autorisé.')
            const apres = JSON.parse(c.apres) as EntretienFichier
            apres.lastModified = new Date(this.maintenant()).toISOString()
            verifierBarriereDissociationWebDAV(corpus, apres, c.id)
            c.avant = source.contenu; c.apres = this.serialiser(apres, source.contenu)
            const garde = await this.lire('corpus.crp')
            if (garde.etag !== corpusSource.etag || garde.contenu !== corpusSource.contenu) throw new Error('Le corpus a changé avant le PUT de la cible.')
            await this.publier(j!, { phase: 'entretien', chemin: `entretiens/${c.id}.json`, avant: c.avant, apres: c.apres, etagAvant: source.etag }, garantir)
          })
        } catch (e) {
          if (j!.envoi || this.miroirIncomplet) throw e
          c.motif = 'Cible tenue, modifiée, indisponible ou droit perdu. Recalculez la reprise.'; this.journal.ecrire(j!)
        }
      }
      await this.avecVerrous([], async (maintenir, garantir) => {
        const final = await this.lireInventaire(maintenir)
        this.verifierCorpus(j!, final.corpus); this.verifierMemoires(j!, final)
        const controle = inventorierDissociationAnon(final.corpus, sources(final), j!.demande)
        j!.nouvellesCibles = controle.entretiens.filter((e) => e.annotations && !j!.cibles.some((c) => c.id === e.id && c.etat === 'a-faire')).map((e) => e.id)
        if (!controle.faisable || controle.entretiens.some((e) => e.annotations) || j!.cibles.some((c) => c.etat === 'a-faire')) {
          j!.motif = 'Le contrôle final reste incomplet. La règle partagée et la barrière sont conservées.'; this.journal.ecrire(j!); return
        }
        const apres = structuredClone(final.corpus)
        delete apres.reglesAnon[j!.demande.regleId]; delete apres.dissociationAnon
        await this.publier(j!, { phase: 'retrait', chemin: 'corpus.crp', avant: final.sourceCorpus.contenu,
          apres: this.serialiser(apres, final.sourceCorpus.contenu), etagAvant: final.sourceCorpus.etag }, garantir)
      })
      return this.bilan(j!)
    } catch (e) {
      if (!j) throw e
      j.motif = this.miroirIncomplet ? 'Une publication est acquise mais le miroir reste incomplet. Relisez le suivi ou rouvrez sans rejouer.'
        : j.envoi ? 'Une publication reste indéterminée. Aucun rejeu ni libération automatique des verrous.'
          : e instanceof Error ? e.message : 'La dissociation reste incomplète.'
      this.journal.ecrire(j); return this.bilan(j)
    } finally { this.enCours = false; await this.rendreCorpusGarde() }
  }
  async relireSuivi(operationId: string): Promise<BilanDissociationDistant> {
    if (this.enCours) throw new Error('Attendez la fin de la dissociation avant de relire son suivi.')
    const j = this.journal.lire()
    if (!j || j.operationId !== operationId) throw new Error('Le lot de dissociation n’existe plus.')
    this.enCours = true
    try {
      const incertain = !!j.envoi
      if (j.envoi) {
        const id = /^entretiens\/([^/]+)\.json$/.exec(j.envoi.chemin)?.[1]
        await this.avecVerrous(id ? [id] : [], async (maintenir) => {
          await maintenir()
          const source = await this.lire(j.envoi!.chemin)
          if (source.contenu !== j.envoi!.apres) throw new Error('La publication reste indéterminée. L’original ne prouve pas un refus ; aucun rejeu autorisé.')
          this.confirmer(j)
        })
      }
      if (incertain || this.miroirIncomplet) {
        this.miroirIncomplet = true
        const s = await this.lireInventaire()
        this.installerActuels(j, s); this.miroirIncomplet = false
        delete j.motif; this.journal.ecrire(j)
      }
      return this.bilan(j)
    } finally { this.enCours = false }
  }
  private installerActuels(j: LotDissociationWebDAV, s: Instantane) {
    try {
      this.deps.miroir('corpus.crp', s.sourceCorpus.contenu, s.sourceCorpus.etag)
      for (const c of j.cibles.filter((c) => c.etat === 'confirme' && Object.hasOwn(s.corpus.membership, c.id) && !this.sessionPresente(c.id))) {
        const source = s.entretiens.find((e) => e.id === c.id)?.source
        if (!source) throw new Error()
        this.deps.miroir(`entretiens/${c.id}.json`, source.contenu, source.etag)
      }
    } catch { this.miroirIncomplet = true; throw new Error('Le miroir de dissociation reste incomplet. Rouvrez sans rejouer.') }
  }
  private verifierCorpus(j: LotDissociationWebDAV, corpus: CorpusFichier) {
    if (!egaux(corpus.reglesAnon?.[j.demande.regleId], j.corpusAvant.reglesAnon[j.demande.regleId])
      || (j.barriereConfirmee ? !egaux(lireBarriereDissociationWebDAV(corpus), barriereDissociationWebDAV(j)) : corpus.dissociationAnon !== undefined)) {
      throw new Error('La définition ou la barrière de dissociation a changé. Aucune poursuite forcée autorisée.')
    }
  }
  private verifierMemoires(j: LotDissociationWebDAV, s: Instantane) {
    for (const c of j.cibles.filter((c) => c.etat === 'confirme' && Object.hasOwn(s.corpus.membership, c.id))) {
      const d = s.entretiens.find((e) => e.id === c.id)?.data
      if (!d || !declarationDissociationConservee(d.definitionsAnonLocales ?? [], s.corpus, j.demande.regleId)) {
        throw new Error('Une déclaration locale acquise a changé ou reste indisponible. Aucun retrait de règle ni restauration forcée autorisé.')
      }
    }
  }
  private exigerLot(id: string): LotDissociationWebDAV {
    const j = this.journal.lire()
    if (!j || j.operationId !== id || j.regleRetiree) throw new Error('Lot de dissociation absent ou terminé.')
    return j
  }
  private async publier(j: LotDissociationWebDAV, envoi: EnvoiDissociationWebDAV, garantir: () => void) {
    const frais = await this.lire(envoi.chemin)
    if (frais.etag !== envoi.etagAvant || frais.contenu !== envoi.avant) throw new Error('La source a changé avant publication. Aucun écrasement autorisé.')
    garantir(); j.envoi = envoi; this.journal.ecrire(j)
    try { garantir() } catch (e) { delete j.envoi; this.journal.ecrire(j); throw e }
    try { await this.deps.client.putTexte(envoi.chemin, envoi.apres, { ifMatch: envoi.etagAvant }) }
    catch (e) {
      if (e instanceof ErreurHttp && [400, 401, 403, 404, 409, 412, 413, 423].includes(e.statut)) {
        delete j.envoi; this.journal.ecrire(j); throw new Error('Le serveur a refusé le PUT de dissociation.')
      }
    }
    const source = await this.lire(envoi.chemin)
    if (source.contenu !== envoi.apres) throw new Error('Publication indéterminée. Aucun rejeu autorisé.')
    this.confirmer(j)
    try { this.deps.miroir(envoi.chemin, source.contenu, source.etag) }
    catch { this.miroirIncomplet = true; throw new Error('Le miroir de dissociation reste incomplet.') }
  }
  private confirmer(j: LotDissociationWebDAV) {
    const e = j.envoi!
    if (e.phase === 'barriere') { j.barriereConfirmee = true; j.protegees = [...lireBarriereDissociationWebDAV(this.corpus(e.apres))!.cibles] }
    else if (e.phase === 'retrait') { j.regleRetiree = true; delete j.motif }
    else { const c = j.cibles.find((c) => `entretiens/${c.id}.json` === e.chemin)!; c.etat = 'confirme'; delete c.motif }
    delete j.envoi; this.journal.ecrire(j)
  }
  private sessionPresente(id: string) { return this.deps.sessionsLocales().some((s) => s === id || s === `entretiens/${id}.json` || s.endsWith(`:${id}`)) }
  private exigerSansSession(ids: string[]) { if (ids.some((id) => this.sessionPresente(id))) throw new Error('Fermez la session locale ou récupérable de cette cible puis recalculez la reprise.') }
  /** Rend la réservation du corpus gardée pendant l'application, sauf si un envoi reste à vérifier. */
  private async rendreCorpusGarde() {
    const v = this.corpusGarde.verrou; this.corpusGarde = { actif: false }
    if (!v || this.journal.lire()?.envoi) return
    this.retenus.delete(v.chemin); await v.provider.liberer(v.chemin).catch(() => {})
  }
  private async avecVerrous<T>(ids: string[], action: (maintenir: () => Promise<void>, garantir: () => void) => Promise<T>): Promise<T> {
    this.exigerSansSession(ids)
    const verrous: Verrou[] = []
    try {
      for (const demande of [this.deps.verrouCorpus(), ...ids.map((id) => this.deps.verrouEntretien(id))]) {
        this.exigerSansSession(ids)
        const existant = this.retenus.get(demande.chemin), v = existant ?? demande
        if (!existant) {
          const debut = this.maintenant(), acquisition = await v.provider.acquerir(v.chemin)
          if (!acquisition.ok) throw new Error(messageRefusOperation(v.chemin, acquisition.tenuPar, this.deps.machineId?.()))
          v.echeance = debut + acquisition.dureeGarantieMs
        }
        verrous.push(v)
      }
      const maintenir = async () => {
        this.exigerSansSession(ids)
        for (const v of verrous) {
          const debut = this.maintenant(), preuve = await v.provider.battre(v.chemin)
          if (!preuve.ok) throw new Error('Le verrou de dissociation a été perdu.')
          v.echeance = debut + preuve.dureeGarantieMs
        }
      }
      const garantir = () => {
        this.exigerSansSession(ids)
        if (verrous.some((v) => this.maintenant() + 60_000 >= (v.echeance ?? 0))) throw new Error('Un verrou va expirer ; aucun PUT envoyé.')
      }
      await maintenir(); garantir(); return await action(maintenir, garantir)
    } finally {
      const incertain = !!this.journal.lire()?.envoi
      const corpus = verrous[0]
      for (const v of verrous.reverse()) {
        if (incertain) this.retenus.set(v.chemin, v)
        else if (this.corpusGarde.actif && v === corpus) { this.retenus.set(v.chemin, v); this.corpusGarde.verrou = v }
        else { this.retenus.delete(v.chemin); await v.provider.liberer(v.chemin).catch(() => {}) }
      }
    }
  }
  private async lireInventaire(maintenir?: () => Promise<void>, premierBilan = false): Promise<Instantane> {
    await maintenir?.()
    const premier = await this.lire('corpus.crp'), corpus = this.corpus(premier.contenu)
    const bilan = premierBilan ? await ouvrirBilanWebDAV(this.deps.client) : null
    const entretiens: Instantane['entretiens'] = []
    let octets = Buffer.byteLength(premier.contenu)
    if (octets > 64 * 1024 * 1024) throw new InventaireTropGrand('L’inventaire de dissociation dépasse 64 Mio.')
    for (const [id, membre] of Object.entries(corpus.membership)) {
      await maintenir?.()
      try {
        if (!idImportWebDAVSain(id)) throw new Error()
        const source = bilan?.retrouver(id) ?? await this.lire(`entretiens/${id}.json`)
        octets += Buffer.byteLength(source.contenu)
        if (octets > 64 * 1024 * 1024) throw new InventaireTropGrand('L’inventaire de dissociation dépasse 64 Mio.')
        entretiens.push({ id, titre: membre.titre ?? id, data: this.entretien(source.contenu), source })
        bilan?.noter(id, source)
      } catch (e) {
        if (e instanceof InventaireTropGrand) throw e
        entretiens.push({ id, titre: membre.titre ?? id })
      }
    }
    await maintenir?.()
    const dernier = await this.lire('corpus.crp')
    if (dernier.etag !== premier.etag || dernier.contenu !== premier.contenu) throw new Error('Le corpus a changé pendant l’inventaire. Recalculez la dissociation.')
    bilan?.terminer(entretiens.length)
    return { corpus, sourceCorpus: dernier, entretiens }
  }
  private async lire(chemin: string): Promise<Lecture> {
    const source = await this.deps.client.getTexteAvecEtag(chemin)
    if (!etagImportWebDAVFort(source.etag)) throw new Error('Le serveur ne fournit pas d’ETag fort : dissociation refusée.')
    return { contenu: source.contenu, etag: source.etag }
  }
  private corpus(contenu: string): CorpusFichier {
    try {
      const data = JSON.parse(contenu) as CorpusFichier
      if (data?.formatVersion !== FORMAT_VERSION || !data.membership || typeof data.membership !== 'object' || Array.isArray(data.membership) || !data.reglesAnon) throw new Error()
      return data
    } catch { throw new Error('Le corpus publié n’est pas pris en charge.') }
  }
  private entretien(contenu: string): EntretienFichier {
    try {
      const data = JSON.parse(contenu) as EntretienFichier
      if (data?.formatVersion !== FORMAT_VERSION || !Array.isArray(data.annotations)) throw new Error()
      return data
    } catch { throw new Error('L’entretien publié n’est pas pris en charge.') }
  }
  private serialiser(data: unknown, avant: string) {
    const contenu = JSON.stringify(data, null, 2)
    // Nextcloud peut conserver un ETag à taille et date identiques.
    return Buffer.byteLength(contenu) === Buffer.byteLength(avant) ? `${contenu}\n` : contenu
  }
}
