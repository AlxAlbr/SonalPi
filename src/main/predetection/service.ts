import { randomUUID } from 'node:crypto'
import type { LigneImportCorrespondance } from '../../shared/corpus/importCorrespondances'
import type { BilanPredetection, DemandePredetection, EvenementPredetection, PreparationPredetection } from '../../shared/predetection/api'
import { ErreurPredetection } from '../../shared/predetection/types'
import type { ConfigurationPredetection } from '../../shared/predetection/types'
import type { ResultatMutationAnon } from '../../shared/format'
import type { InstantaneOperationTheme } from '../operationsThemes'
import { empreinteDefinitionsCorrespondance } from '../tablesCorrespondance'
import { analyserPredetection, type AnalyseurFragmentPredetection } from './analyser'
import { ClientOpenWebUI } from './clientOpenWebUI'
import { preparerBilanPredetection } from './bilan'
import { compterAVerifier, mutationPredetection, preparerPosesPredetection, type CreationPredetection, type MutationPredetection } from './application'
import type { ReglagesPredetection } from './reglages'

export interface ContextePredetection {
  verifier(): void
  lire(ids: readonly string[]): Promise<InstantaneOperationTheme>
  enregistrer(lignes: LigneImportCorrespondance[], empreinteDefinitions: string, verifier: () => void): Promise<CreationPredetection[]>
  appliquer(id: string, mutation: MutationPredetection, verifier: () => void): Promise<ResultatMutationAnon>
}

/** Une exécution est liée à sa fenêtre et au corpus capturé, jamais à un nom envoyé par l’interface. */
export class ServicePredetection {
  private readonly preparations = new Map<string, { proprietaire: number; contexte: ContextePredetection; expire: number; ids: Set<string> }>()
  private active?: { id: string; proprietaire: number; controleur: AbortController }
  constructor(private readonly options: {
    reglages: ReglagesPredetection
    contexte: () => ContextePredetection
    client?: (configuration: ConfigurationPredetection, cle: string) => AnalyseurFragmentPredetection & { testerConnexion(signal?: AbortSignal): Promise<void> }
  }) {}

  private client() {
    const { configuration, cle, revision } = this.options.reglages.acces()
    return { configuration, revision, client: this.options.client?.(configuration, cle) ?? new ClientOpenWebUI(configuration, cle) }
  }

  private exigerLibre() { if (this.active) throw new ErreurPredetection('occupee') }
  reglages() { return this.options.reglages.lire() }
  enregistrer(configuration: unknown, cle?: string) {
    this.exigerLibre()
    return this.options.reglages.enregistrer(configuration, cle)
  }

  async tester(proprietaire: number): Promise<void> {
    this.exigerLibre()
    const { client } = this.client()
    const active = { id: randomUUID(), proprietaire, controleur: new AbortController() }
    this.active = active
    try { await client.testerConnexion(active.controleur.signal) }
    finally { if (this.active === active) this.active = undefined }
  }

  async preparer(proprietaire: number): Promise<PreparationPredetection> {
    this.exigerLibre()
    const contexte = this.options.contexte()
    const { corpus } = await contexte.lire([])
    contexte.verifier()
    for (const [id, p] of this.preparations) if (p.expire < Date.now() || p.proprietaire === proprietaire) this.preparations.delete(id)
    while (this.preparations.size >= 8) this.preparations.delete(this.preparations.keys().next().value!)
    const id = randomUUID()
    const entretiens = Object.entries(corpus.membership).map(([id, ref]) => ({
      id, titre: ref.titre ?? id, disponible: !!id && id !== '.' && id !== '..' && !/[/\\\0]/u.test(id),
    }))
    this.preparations.set(id, { proprietaire, contexte, expire: Date.now() + 1800000, ids: new Set(entretiens.filter((e) => e.disponible).map((e) => e.id)) })
    return { id, entretiens }
  }

  async lancer(proprietaire: number, demande: DemandePredetection, progression: (etat: EvenementPredetection) => void): Promise<BilanPredetection> {
    this.exigerLibre()
    if (!demande || demande.confirme !== true || typeof demande.preparationId !== 'string' ||
      !Array.isArray(demande.entretiens) || !demande.entretiens.length || demande.entretiens.length > 1000 ||
      demande.entretiens.some((id) => typeof id !== 'string') || new Set(demande.entretiens).size !== demande.entretiens.length) {
      throw new ErreurPredetection('configuration')
    }
    const preparation = this.preparations.get(demande.preparationId)
    if (!preparation || preparation.proprietaire !== proprietaire || preparation.expire < Date.now()) throw new ErreurPredetection('perimee')
    const selection = [...demande.entretiens]
    if (selection.some((id) => !preparation.ids.has(id))) throw new ErreurPredetection('source')
    const { client, configuration, revision } = this.client()
    if (demande.revisionReglages !== revision) throw new ErreurPredetection('configuration')
    this.preparations.delete(demande.preparationId)
    const active = { id: demande.preparationId, proprietaire, controleur: new AbortController() }
    this.active = active
    const contexte = preparation.contexte
    const verifier = () => {
      contexte.verifier()
      if (active.controleur.signal.aborted) throw new ErreurPredetection('annulee')
    }
    const signaler = (etat: Omit<EvenementPredetection, 'operationId'>) => { progression({ operationId: active.id, ...etat }) }
    try {
      verifier()
      signaler({ phase: 'preparation' })
      const instantane = await contexte.lire(selection)
      verifier()
      const sources = selection.map((id) => {
        const source = instantane.entretiens.find((e) => e.id === id)
        if (!source?.ok) throw new ErreurPredetection('source')
        return { id, data: structuredClone(source.data) }
      })
      const resultat = await analyserPredetection(configuration, sources.map((s) => ({ entretienId: s.id, corpsTexte: s.data.corpsTexte })), client, {
        signal: active.controleur.signal,
        progression: (etat) => { contexte.verifier(); signaler({ phase: 'analyse', ...etat }) },
      })
      contexte.verifier()
      const { corpus } = await contexte.lire([])
      contexte.verifier()
      const { bilan, lignes } = preparerBilanPredetection(resultat, { ...instantane, corpus }, selection)
      let creations: CreationPredetection[] = []
      if (active.controleur.signal.aborted) bilan.etat = 'annulee'
      if (lignes.length && !active.controleur.signal.aborted) {
        try {
          verifier()
          signaler({ phase: 'enregistrement' })
          creations = await contexte.enregistrer(lignes, empreinteDefinitionsCorrespondance(corpus.reglesAnon ?? {}), verifier)
          if (creations.length !== lignes.length || new Set(creations.map((c) => c.regle.id)).size !== creations.length ||
            creations.some((c) => !lignes.some((l) => l.id === c.elementId))) throw new Error('Résultat d’enregistrement incohérent.')
          bilan.reglesCreees = creations.length
          const ids = new Set(creations.map((c) => c.elementId))
          for (const e of bilan.elements) if (ids.has(e.id)) {
            e.statut = 'cree'; delete e.motif
            const regle = creations.find((c) => c.elementId === e.id)!.regle
            const autres = [...Object.values(corpus.reglesAnon ?? {}), ...creations.map((c) => c.regle)]
            const collisions = autres.filter((r) => r.id !== regle.id && r.pseudos.some((p) =>
              regle.pseudos.some((q) => p.normalize('NFC').toLocaleLowerCase('fr') === q.normalize('NFC').toLocaleLowerCase('fr'))))
            if (collisions.length) e.collisionsPseudos = collisions.length
          }
        } catch (erreur) {
          contexte.verifier()
          creations = []
          const annulee = active.controleur.signal.aborted || (erreur instanceof ErreurPredetection && erreur.code === 'annulee')
          bilan.etat = annulee ? 'annulee' : 'partielle'
          bilan.enregistrementNonConfirme = !(erreur instanceof ErreurPredetection)
          const ids = new Set(lignes.map((l) => l.id))
          for (const e of bilan.elements) if (ids.has(e.id)) e.motif = bilan.enregistrementNonConfirme
            ? 'Enregistrement non confirmé. Actualisez le corpus avant de relancer une analyse.'
            : annulee ? 'Analyse annulée avant l’enregistrement de cette règle.' : 'Cette règle n’a pas été créée. Rouvrez l’analyse.'
        }
      }
      const images = new Map(sources.map((s) => [s.id, s.data]))
      let comptageConnu = !bilan.enregistrementNonConfirme
      let suspendre = false
      for (const source of sources) {
        const poses = preparerPosesPredetection(resultat, creations, source.id)
        if (!poses.length) continue
        if (suspendre || active.controleur.signal.aborted) {
          bilan.applications.push({ entretienId: source.id, occurrencesAppliquees: 0, etat: 'a-verifier', motif: 'Ces occurrences restent à vérifier.' })
          continue
        }
        let ecriturePossible = false
        let image = source.data
        try {
          verifier()
          signaler({ phase: 'application', entretienId: source.id })
          const mutation = mutationPredetection(source.data, poses, verifier)
          const application = await contexte.appliquer(source.id, (data, frais) => {
            const r = mutation(data, frais)
            image = structuredClone(data)
            ecriturePossible = r.nb > 0
            return r
          }, verifier)
          bilan.occurrencesAppliquees += application.actions.poses
          images.set(source.id, image)
          bilan.applications.push({ entretienId: source.id, occurrencesAppliquees: application.actions.poses,
            etat: application.actions.poses ? 'appliquee' : 'a-verifier',
            ...(application.actions.poses ? {} : { motif: 'Ces occurrences nécessitent une vérification dans l’entretien.' }) })
        } catch (erreur) {
          contexte.verifier()
          comptageConnu = false
          const incertaine = ecriturePossible && !(erreur instanceof ErreurPredetection)
          suspendre ||= incertaine
          bilan.etat = active.controleur.signal.aborted ? 'annulee' : 'partielle'
          bilan.applications.push({ entretienId: source.id, occurrencesAppliquees: 0,
            etat: incertaine ? 'non-confirmee' : 'a-verifier',
            motif: incertaine ? 'L’enregistrement de ces occurrences n’a pas pu être confirmé. Actualisez le corpus avant de réessayer.'
              : erreur instanceof ErreurPredetection ? erreur.message : 'Cet entretien ne peut pas être modifié maintenant. Ses occurrences restent à vérifier.' })
        }
      }
      if (active.controleur.signal.aborted) {
        bilan.etat = 'annulee'
        for (const e of bilan.elements) if (e.statut === 'obstacle' && e.motif === 'Enregistrement en attente.') {
          e.motif = 'Analyse annulée avant l’enregistrement de cette règle.'
        }
      }
      if (comptageConnu) bilan.occurrencesAVerifier = compterAVerifier(creations.map((c) => c.regle), sources.map((s) => ({ id: s.id, data: images.get(s.id)! })))
      return bilan
    } finally { if (this.active === active) this.active = undefined }
  }

  annuler(proprietaire: number, id: string): void {
    if (this.active?.proprietaire === proprietaire && this.active.id === id) this.active.controleur.abort()
    const preparation = this.preparations.get(id)
    if (preparation?.proprietaire === proprietaire) this.preparations.delete(id)
  }

  invalider(): void {
    this.preparations.clear()
    this.active?.controleur.abort()
  }

  fermerFenetre(proprietaire: number): void {
    if (this.active?.proprietaire === proprietaire) this.active.controleur.abort()
    for (const [id, p] of this.preparations) if (p.proprietaire === proprietaire) this.preparations.delete(id)
  }
}
