import { computed, ref, toRaw, watch, type Ref } from 'vue'
import { nettoyerMessage } from '../../erreurs'
import type { EntretienFichier, EntretienRef, Variable } from '../../../shared/format'
import type { InventaireIdentitesLocuteurs } from '../../../shared/corpus/inventaireLocuteurs'
import { projeterNomsLocuteurs } from '../../../shared/corpus/nomsLocuteurs'
import {
  normaliserNomCas,
  compterUsagesAttributCas,
  porteeObservationsCas,
  type FamilleCas,
  type CommandeFamilleCas,
  type Cas,
  type CommandeCas,
  type RattachementCas,
  type RegleCas,
  type DefinitionAttributCas,
  type DerivationAttributCas,
  membresPersonnesRegle,
} from '../../../shared/corpus/cas'
import {
  evaluerDerivationFamille,
  libelleValeurSaisie,
  projeterAttributsCas,
  resoudreDerivationCas,
  variablesDisponiblesFamille,
  type AttributCasProjete,
  type DiagnosticAttributCas,
  type VariableCandidateFamille,
} from "../../../shared/corpus/observationsAttributs"
import {
  projeterCasDepuisSourcesPreparees,
  type PassageCasProjete,
  type ProjectionCas,
  type SourceCasChargee,
  type ModeMateriauxCas,
} from "../../editor/cas"
import { entretiensDesCas } from '../../editor/associationsEntretien'
import { preparerSourcesPassages, type ModeTextePassage } from '../../editor/passages'
import { lancerOperationGlobale } from '../../operationGlobaleCorpus'

const nouvelId = (prefixe: string): string => `${prefixe}-${globalThis.crypto.randomUUID()}`

export type ChoixLotCas =
  | { type: "locuteurs"; ids: string[]; inclureEnqueteurs: boolean }
  | { type: 'entretiens'; ids: string[] }

export interface ApercuFamilleCas {
  famille: FamilleCas
  completion: boolean
  cas: Array<{ cas: Cas; projection: ProjectionCas; selectionne: boolean; dejaPresent: boolean }>
}

export interface ApercuLotCas {
  cas: Cas
  membres: number
  enqueteursExclus: number
  sources: number
  passages: number
  problemes: number
  diagnostics: string[]
  casExistants: string[]
}

/** Deux cas réunissent la même chose quand cette clé est identique. */
export function cleRegles(regles: RegleCas[]): string {
  return JSON.stringify(regles.flatMap((regle) => regle.type === 'modalite'
    ? [`modalite:${regle.variableId}:${regle.modaliteId}:${regle.portee}:${regle.portee === "participation" && regle.inclureEnqueteurs}`]
    : regle.type === 'entretiens'
    ? regle.entretienIds.map((id) => `entretien:${id}`)
    : membresPersonnesRegle(regle).map((membre) => `personne:${membre.locuteurId}:${membre.inclureEnqueteurs}`))
    .sort())
}

export interface SelectionAssociationCas {
  entretienId: string
  titreEntretien: string
  from: number
  to: number
  texte: string
}

export function useCasCorpus(deps: {
  panneauActif?: Ref<boolean>
  cas: Ref<Record<string, Cas>>
  famillesCas?: Ref<Record<string, FamilleCas>>
  attributsCas?: Ref<Record<string, DefinitionAttributCas>>
  variables?: Ref<Variable[]>
  membership: Ref<Record<string, EntretienRef>>
  ouvertId: Ref<string | null>
  sourceOuverte: () => EntretienFichier | null
  selectionCourante: () => Omit<SelectionAssociationCas, 'titreEntretien'> | null
  enregistrerRepereSelection: (attendu: {
    entretienId: string
    from: number
    to: number
  }) => Promise<{ id: string; from: number; to: number }>
  lireIdentitesLocuteurs: () => Promise<InventaireIdentitesLocuteurs>
  ouvrirSource: (entretienId: string, pos: number) => Promise<void> | void
  fermerRecueils: () => void
  /** Le fournisseur sait-il garder les sources qu'un rattachement ou une
   *  recette désignent ? Un corpus distant peut refuser. */
  definitionsAvecSources: () => boolean
}) {
  function exigerSources(): void {
    if (deps.definitionsAvecSources()) return
    throw new Error(
      'Ce corpus ne sait pas relire les entretiens publiés : '
      + 'cette opération n’est pas disponible ici.',
    )
  }
  const casOuverts = ref(false)
  /** Vrai quand la fenêtre sert à modifier un cas, faux quand elle ajoute un passage. */
  const modificationCas = ref(false)
  const casActifs = computed(() => Boolean(deps.panneauActif?.value) || casOuverts.value)
  const casOuvertId = ref<string | null>(null)
  const modeTexteCas = ref<ModeTextePassage>('pseudonymise')
  const modeMateriauxCas = ref<ModeMateriauxCas>('tous')
  const projectionsCas = ref<Record<string, ProjectionCas>>({})
  const inventaireLocuteursCas = ref<InventaireIdentitesLocuteurs | null>(null)
  const chargementCas = ref(false)
  const messageCas = ref<string | null>(null)
  const etatSauvegardeCas = ref<'à jour' | 'enregistrement…' | 'conflit'>('à jour')
  const associationCas = ref<SelectionAssociationCas | null>(null)
  const ajoutCasEnAttente = ref<{
    casIds: string[]
    rattachement: RattachementCas
    nouveauCas?: Cas
  } | null>(null)
  const creationCasEnAttente = ref<Extract<CommandeCas, { type: 'creer-lot' }> | null>(null)
  const famillesCas = deps.famillesCas ?? ref<Record<string, FamilleCas>>({})
  const variablesCas = deps.variables ?? ref<Variable[]>([])
  const creationFamilleEnAttente = ref<Exclude<CommandeFamilleCas, { type: 'dissoudre-famille' }> | null>(null)
  const attributsCasRef = deps.attributsCas ?? ref<Record<string, DefinitionAttributCas>>({})
  const attributsProjeteCas = ref<Record<string, AttributCasProjete[]>>({})
  let familleEnCours = false
  const generationsApercus = new WeakMap<object, number>()
  let generation = 0
  let generationCorpus = 0
  let generationActualisation = 0
  let generationInventaire = 0
  let creationLotEnCours = false

  const casOuvert = computed(() =>
    casOuvertId.value ? deps.cas.value[casOuvertId.value] ?? null : null,
  )
  const projectionCas = computed(() =>
    casOuvertId.value ? projectionsCas.value[casOuvertId.value] ?? null : null,
  )
  const attributsCasOuvert = computed(() =>
    casOuvertId.value ? attributsProjeteCas.value[casOuvertId.value] ?? [] : [],
  )
  const vueMateriauxCas = computed(() =>
    projectionCas.value?.vues[modeMateriauxCas.value] ?? null,
  )
  const listeCas = computed(() =>
    Object.values(deps.cas.value)
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id)),
  )

  const entretiensCas = computed(() => Object.entries(deps.membership.value)
    .map(([id, reference]) => ({ id, nom: reference.titre }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id)))

  async function chargerInventaireLocuteurs(force = false): Promise<InventaireIdentitesLocuteurs> {
    if (!force && inventaireLocuteursCas.value) return inventaireLocuteursCas.value
    const corpusAttendu = generationCorpus
    const lecture = ++generationInventaire
    const inventaire = await deps.lireIdentitesLocuteurs()
    if (corpusAttendu !== generationCorpus) throw new Error('Le corpus a changé pendant la lecture des personnes.')
    if (lecture === generationInventaire) inventaireLocuteursCas.value = inventaire
    return inventaire
  }

  async function chargerSources(ids: Iterable<string>): Promise<Map<string, SourceCasChargee>> {
    const sources = new Map<string, SourceCasChargee>()
    await Promise.all([...new Set(ids)].map(async (entretienId) => {
      if (entretienId === deps.ouvertId.value) {
        const data = deps.sourceOuverte()
        sources.set(entretienId, data
          ? { ok: true, data }
          : { ok: false, raison: 'Source ouverte indisponible.' })
        return
      }
      try {
        const lecture = await window.sonal.corpus.lireEntretien(entretienId)
        sources.set(entretienId, lecture.ok
          ? { ok: true, data: lecture.data }
          : { ok: false, raison: lecture.raison, invalide: lecture.raison === 'version' })
      } catch (erreur) {
        sources.set(entretienId, {
          ok: false,
          raison: nettoyerMessage(erreur),
        })
      }
    }))
    return sources
  }

  function corpusPourProjections() {
    return {
      membership: deps.membership.value,
      locuteurs: {},
      variables: Object.fromEntries(variablesCas.value.map((v) => [v.id, v])),
      famillesCas: famillesCas.value,
      attributsCas: attributsCasRef.value,
      cas: deps.cas.value,
    }
  }

  async function rafraichirProjections(): Promise<void> {
    const courants = Object.values(deps.cas.value)
    const maGeneration = ++generation
    if (!courants.length) {
      projectionsCas.value = {}
      attributsProjeteCas.value = {}
      chargementCas.value = false
      return
    }
    chargementCas.value = true
    try {
      const inventaire = courants.some((courant) => courant.regles.some((regle) => membresPersonnesRegle(regle).length > 0))
        ? await chargerInventaireLocuteurs()
        : null
      const sources = await chargerSources(entretiensDesCas(courants, deps.membership.value))
      if (maGeneration !== generation) return
      const personnes = Object.fromEntries((inventaire ? projeterNomsLocuteurs(inventaire) : []).map((personne) => [personne.id, personne]))
      const preparees = preparerSourcesPassages(sources)
      const corpus = corpusPourProjections()
      projectionsCas.value = Object.fromEntries(courants.map((courant) => [
        courant.id,
        projeterCasDepuisSourcesPreparees(
          { membership: deps.membership.value, locuteurs: personnes, variables: corpus.variables },
          structuredClone(toRaw(courant)),
          preparees,
          modeTexteCas.value,
        ),
      ]))
      // Les attributs dérivés sont recalculés depuis ces mêmes sources : aucune
      // valeur issue d'un état antérieur n'est jamais réaffichée comme valide.
      attributsProjeteCas.value = Object.fromEntries(courants.map((courant) => [
        courant.id,
        projeterAttributsCas(corpus, structuredClone(toRaw(courant)), sources),
      ]))
    } finally {
      if (maGeneration === generation) chargementCas.value = false
    }
  }

  async function actualiserMateriauxCas(): Promise<void> {
    const corpusAttendu = generationCorpus
    try {
      await rafraichirProjections()
    } catch (erreur) {
      if (corpusAttendu === generationCorpus) messageCas.value = nettoyerMessage(erreur)
    }
  }

  /** Relit tout ; une actualisation automatique laisse en place le message d'un refus récent. */
  async function actualiserCas(automatique = false): Promise<void> {
    const corpusAttendu = generationCorpus
    const actualisation = ++generationActualisation
    chargementCas.value = true
    if (!automatique) messageCas.value = null
    try {
      await chargerInventaireLocuteurs(true)
      if (corpusAttendu !== generationCorpus || actualisation !== generationActualisation) return
      await rafraichirProjections()
    } catch (erreur) {
      if (corpusAttendu === generationCorpus && actualisation === generationActualisation) {
        messageCas.value = nettoyerMessage(erreur)
      }
    } finally {
      if (corpusAttendu === generationCorpus && actualisation === generationActualisation) chargementCas.value = false
    }
  }

  async function afficherCasPourAssociation(): Promise<void> {
    const selection = ajoutCasEnAttente.value && associationCas.value
      ? associationCas.value : deps.selectionCourante()
    if (!selection) throw new Error('Sélectionnez un passage avant de l’associer à un cas.')
    deps.fermerRecueils()
    associationCas.value = {
      ...selection,
      titreEntretien: deps.membership.value[selection.entretienId]?.titre
        ?? selection.entretienId,
    }
    modificationCas.value = false
    casOuverts.value = true
    casOuvertId.value = ajoutCasEnAttente.value?.casIds[0] ?? null
    messageCas.value = null
  }

  /** Ouvre un cas par-dessus l'entretien, sans passage à ajouter. */
  async function modifierCasDansFenetre(id: string): Promise<void> {
    deps.fermerRecueils()
    modificationCas.value = true
    casOuverts.value = true
    messageCas.value = null
    await ouvrirCas(id)
  }

  function fermerCas(): void {
    casOuverts.value = false
    if (!ajoutCasEnAttente.value) associationCas.value = null
  }

  function annulerAssociationCas(): void {
    associationCas.value = null
    ajoutCasEnAttente.value = null
    messageCas.value = null
    casOuverts.value = false
  }

  function reinitialiserCas(): void {
    generation += 1
    generationCorpus += 1
    creationCasEnAttente.value = null
    creationFamilleEnAttente.value = null
    famillesCas.value = {}
    attributsCasRef.value = {}
    attributsProjeteCas.value = {}
    casOuverts.value = false
    casOuvertId.value = null
    modeTexteCas.value = 'pseudonymise'
    modeMateriauxCas.value = 'tous'
    projectionsCas.value = {}
    inventaireLocuteursCas.value = null
    chargementCas.value = false
    messageCas.value = null
    etatSauvegardeCas.value = 'à jour'
    associationCas.value = null
    ajoutCasEnAttente.value = null
  }

  async function ouvrirCas(id: string): Promise<void> {
    if (!deps.cas.value[id]) return
    casOuvertId.value = id
    if (!projectionsCas.value[id]) await rafraichirProjections()
  }

  async function commanderCas(commande: CommandeCas): Promise<void> {
    const corpusAttendu = generationCorpus
    messageCas.value = null
    etatSauvegardeCas.value = 'enregistrement…'
    try {
      const corpus = await window.sonal.corpus.casCommander(toRaw(commande))
      if (corpusAttendu !== generationCorpus) throw new Error('Le corpus a changé pendant la commande.')
      deps.cas.value = corpus.cas ?? {}
      famillesCas.value = corpus.famillesCas ?? {}
      attributsCasRef.value = corpus.attributsCas ?? {}
      variablesCas.value = Object.values(corpus.variables ?? {})
      etatSauvegardeCas.value = 'à jour'
      await rafraichirProjections()
    } catch (erreur) {
      if (corpusAttendu !== generationCorpus) throw erreur
      etatSauvegardeCas.value = 'conflit'
      messageCas.value = `Modification non enregistrée : ${nettoyerMessage(erreur)}`
      try {
        const corpus = await window.sonal.corpus.ouvrir()
        if (corpusAttendu !== generationCorpus) throw erreur
        deps.cas.value = corpus.cas ?? {}
        famillesCas.value = corpus.famillesCas ?? {}
        attributsCasRef.value = corpus.attributsCas ?? {}
        variablesCas.value = Object.values(corpus.variables ?? {})
        await rafraichirProjections()
      } catch {
        // L'erreur initiale reste celle affichée.
      }
      throw erreur
    }
  }

  async function preparerLotCas(choix: ChoixLotCas, regroupement: 'collectif' | 'individuel'): Promise<ApercuLotCas[]> {
    if (!choix.ids.length || new Set(choix.ids).size !== choix.ids.length) {
      throw new Error('Choisissez au moins une source, sans doublon.')
    }
    const corpusAttendu = generationCorpus
    const inventaire = choix.type === "locuteurs" ? await chargerInventaireLocuteurs(true) : null
    const candidats = choix.type === "locuteurs" ? projeterNomsLocuteurs(inventaire!) : entretiensCas.value
    const parId = new Map(candidats.map((candidat) => [candidat.id, candidat.nom]))
    for (const id of choix.ids) {
      if (!parId.has(id)) throw new Error('Une source sélectionnée n’existe plus. Actualisez la sélection.')
    }
    const groupes = regroupement === 'collectif' ? [choix.ids] : choix.ids.map((id) => [id])
    const noms = new Set(Object.values(deps.cas.value).map((cas) => normaliserNomCas(cas.nom)))
    const date = new Date().toISOString()
    const nouveaux = groupes.map((ids): Cas => {
      const base = ids.length === 1 ? parId.get(ids[0])! : choix.type === "locuteurs" ? 'Groupe de personnes' : 'Groupe d’entretiens'
      let nom = base
      for (let suffixe = 2; noms.has(normaliserNomCas(nom)); suffixe++) nom = `${base} (${suffixe})`
      noms.add(normaliserNomCas(nom))
      const regle: RegleCas = choix.type === "locuteurs"
        ? { type: "locuteurs", membres: ids.map((locuteurId) => ({ locuteurId, inclureEnqueteurs: choix.inclureEnqueteurs })) }
        : { type: 'entretiens', entretienIds: [...ids] }
      return {
        id: nouvelId('cas'), nom, memo: '', creeLe: date, modifieLe: date,
        regles: [regle], rattachements: [],
      }
    })
    const sources = preparerSourcesPassages(await chargerSources(entretiensDesCas(nouveaux, deps.membership.value)))
    if (corpusAttendu !== generationCorpus) throw new Error('Le corpus a changé. Recommencez la création.')
    const personnes = Object.fromEntries((inventaire ? projeterNomsLocuteurs(inventaire) : []).map((personne) => [personne.id, personne]))
    return nouveaux.map((cas) => {
      const personnesRetenues = new Set(cas.regles.flatMap(membresPersonnesRegle).map((membre) => membre.locuteurId))
      const projection = projeterCasDepuisSourcesPreparees({ membership: deps.membership.value, locuteurs: personnes, variables: Object.fromEntries(variablesCas.value.map((v) => [v.id, v])) }, cas, sources, modeTexteCas.value)
      return {
        cas,
        membres: choix.type === "locuteurs" ? personnesRetenues.size
          : cas.regles.reduce((total, regle) => total + (regle.type === 'entretiens' ? regle.entretienIds.length : 0), 0),
        enqueteursExclus: choix.type === "locuteurs" && !choix.inclureEnqueteurs
          ? (inventaire?.participations ?? []).filter((locuteur) => locuteur.interviewer && locuteur.locuteurRef !== null && personnesRetenues.has(locuteur.locuteurRef)).length
          : 0,
        sources: projection.metriques.sourcesDistinctes,
        passages: projection.metriques.passagesDisponibles,
        problemes: projection.problemes,
        diagnostics: projection.diagnosticsRegles.map((diagnostic) =>
          `${diagnostic.entretienId ? deps.membership.value[diagnostic.entretienId]?.titre ?? diagnostic.entretienId : cas.nom} : ${diagnostic.diagnostic}`),
        casExistants: Object.values(deps.cas.value)
          .filter((courant) => cleRegles(courant.regles) === cleRegles(cas.regles))
          .map((courant) => courant.nom),
      }
    })
  }

  async function preparerFamilleCas(params: {
    variableId: string; nom: string; inclureEnqueteurs: boolean; familleId?: string
  }): Promise<ApercuFamilleCas> {
    const corpusAttendu = generationCorpus
    const existante = params.familleId ? famillesCas.value[params.familleId] : undefined
    if (params.familleId && !existante) throw new Error('La famille n’existe plus.')
    const variable = variablesCas.value.find((v) => v.id === (existante?.origine.variableId ?? params.variableId))
    if (!variable) throw new Error('Choisissez une variable.')
    const date = new Date().toISOString()
    const famille: FamilleCas = existante ? structuredClone(toRaw(existante)) : {
      id: nouvelId('famille'), nom: params.nom.trim() || variable.lib, creeLe: date,
      origine: variable.portee === "participation"
        ? { variableId: variable.id, portee: "participation", inclureEnqueteurs: params.inclureEnqueteurs }
        : { variableId: variable.id, portee: 'entretien' },
    }
    const sources = preparerSourcesPassages(await chargerSources(Object.keys(deps.membership.value)))
    if (corpusAttendu !== generationCorpus) throw new Error('Le corpus a changé. Recommencez l’aperçu.')
    const noms = new Set(Object.values(deps.cas.value).map((cas) => normaliserNomCas(cas.nom)))
    const apercu: ApercuFamilleCas = { famille, completion: Boolean(existante), cas: variable.modalites.map((modalite) => {
      let nom = modalite.lib
      for (let suffixe = 2; noms.has(normaliserNomCas(nom)); suffixe++) nom = `${modalite.lib} (${suffixe})`
      noms.add(normaliserNomCas(nom))
      const cas: Cas = { id: nouvelId('cas'), nom, memo: '', creeLe: date, modifieLe: date,
        familleId: famille.id, regles: [{ type: 'modalite', ...famille.origine, modaliteId: modalite.id }], rattachements: [] }
      const projection = projeterCasDepuisSourcesPreparees({ membership: deps.membership.value, locuteurs: {},
        variables: Object.fromEntries(variablesCas.value.map((v) => [v.id, v])) }, cas, sources, modeTexteCas.value)
      const dejaPresent = Object.values(deps.cas.value).some((courant) => courant.familleId === famille.id
        && courant.regles.some((regle) => regle.type === 'modalite' && regle.modaliteId === modalite.id))
      return { cas, projection, dejaPresent, selectionne: !dejaPresent && projection.observationsModalite.membres > 0 }
    }) }
    // Les identités de cet aperçu ne sont valables que dans le corpus qui l’a produit.
    generationsApercus.set(apercu, corpusAttendu)
    return apercu
  }

  async function creerOuCompleterFamilleCas(apercu?: ApercuFamilleCas): Promise<void> {
    if (familleEnCours) throw new Error('Une opération de famille est déjà en cours.')
    if (!creationFamilleEnAttente.value) {
      const brut = apercu ? toRaw(apercu) : undefined
      if (!brut || generationsApercus.get(brut) !== generationCorpus) {
        throw new Error('Prévisualisez la famille dans le corpus courant.')
      }
      const cas = brut.cas.filter((item) => item.selectionne && !item.dejaPresent).map((item) => structuredClone(toRaw(item.cas)))
      if (!cas.length) throw new Error('Choisissez au moins un cas à créer.')
      creationFamilleEnAttente.value = { type: brut.completion ? 'completer-famille' : 'creer-famille', famille: structuredClone(toRaw(brut.famille)), cas }
    }
    const commande = structuredClone(toRaw(creationFamilleEnAttente.value!))
    const corpusAttendu = generationCorpus
    familleEnCours = true
    try {
      await commanderCas(commande)
      if (corpusAttendu !== generationCorpus) throw new Error('Le corpus a changé pendant la création.')
      creationFamilleEnAttente.value = null
      casOuvertId.value = commande.cas[0].id
    } finally {
      familleEnCours = false
    }
  }

  function abandonnerCreationFamilleCas(): void {
    if (!familleEnCours) creationFamilleEnAttente.value = null
  }

  async function dissoudreFamilleCas(famille: FamilleCas, membresAttendus: string[]): Promise<void> {
    await commanderCas({ type: 'dissoudre-famille', famille: structuredClone(toRaw(famille)), membresAttendus: [...membresAttendus] })
  }

  async function creerLotCas(nouveaux?: Cas[]): Promise<string[]> {
    if (creationLotEnCours) throw new Error('Une création de cas est déjà en cours.')
    if (!creationCasEnAttente.value) {
      if (!nouveaux?.length) throw new Error('Prévisualisez les cas avant de les créer.')
      creationCasEnAttente.value = { type: 'creer-lot', cas: nouveaux.map((cas) => structuredClone(toRaw(cas))) }
    }
    const commande = structuredClone(toRaw(creationCasEnAttente.value))
    const corpusAttendu = generationCorpus
    creationLotEnCours = true
    try {
      await commanderCas(commande)
      if (corpusAttendu !== generationCorpus) throw new Error('Le corpus a changé pendant la création.')
      creationCasEnAttente.value = null
      casOuvertId.value = commande.cas[0].id
      return commande.cas.map((cas) => cas.id)
    } finally {
      creationLotEnCours = false
    }
  }

  function abandonnerCreationCas(): void {
    if (!creationLotEnCours) creationCasEnAttente.value = null
  }

  async function creerCasVide(params: { nom: string; memo: string }): Promise<string> {
    const date = new Date().toISOString()
    const id = nouvelId('cas')
    await commanderCas({
      type: 'creer',
      cas: {
        id,
        nom: params.nom,
        memo: params.memo,
        creeLe: date,
        modifieLe: date,
        regles: [],
        rattachements: [],
      },
    })
    casOuvertId.value = id
    return id
  }

  async function associerSelectionCas(
    casIds: string[],
    nouveau?: { nom: string; memo: string },
  ): Promise<string[]> {
    const corpusAttendu = generationCorpus
    exigerSources()
    const selection = associationCas.value
    if (!selection) throw new Error('La sélection à associer n’est plus disponible.')
    let attente = ajoutCasEnAttente.value
    if (!attente) {
      if (!casIds.length && !nouveau) throw new Error('Choisissez au moins un cas.')
      if (casIds.some((id) => !deps.cas.value[id])) {
        throw new Error("Un cas sélectionné n'existe plus. Actualisez la liste.")
      }
      if (nouveau) {
        if (!nouveau.nom.trim()) throw new Error('Le nom du cas est obligatoire.')
        const cle = normaliserNomCas(nouveau.nom)
        if (Object.values(deps.cas.value).some((courant) => normaliserNomCas(courant.nom) === cle)) {
          throw new Error('Un cas porte déjà ce nom. Associez plutôt la sélection au cas existant.')
        }
      }
      const repere = await deps.enregistrerRepereSelection(selection)
      if (corpusAttendu !== generationCorpus) throw new Error('Le corpus a changé.')
      const date = new Date().toISOString()
      const rattachement: RattachementCas = {
        id: nouvelId('rattachement'),
        source: { entretienId: selection.entretienId, repereId: repere.id },
        provenance: 'manuel',
        creeLe: date,
      }
      attente = {
        casIds: [...casIds],
        rattachement,
        ...(nouveau ? {
          nouveauCas: {
            id: nouvelId('cas'),
            nom: nouveau.nom,
            memo: nouveau.memo,
            creeLe: date,
            modifieLe: date,
            regles: [],
            rattachements: [structuredClone(rattachement)],
          },
        } : {}),
      }
      ajoutCasEnAttente.value = attente
    }
    try {
      const commande = structuredClone(toRaw(attente))
      await commanderCas({ type: 'ajouter-rattachements', ...commande })
      if (corpusAttendu !== generationCorpus) throw new Error('Le corpus a changé.')
      const ids = [...attente.casIds, ...(attente.nouveauCas ? [attente.nouveauCas.id] : [])]
      ajoutCasEnAttente.value = null
      associationCas.value = null
      casOuverts.value = false
      return ids
    } catch (erreur) {
      if (corpusAttendu !== generationCorpus) throw erreur
      messageCas.value = 'Le repère a été conservé. Réessayez pour terminer l’association ou abandonnez la tentative.'
      throw erreur
    }
  }

  async function renommerCas(nom: string, id = casOuvertId.value): Promise<void> {
    const courant = id ? deps.cas.value[id] : null
    if (courant) await commanderCas({
      type: 'renommer', casId: courant.id, attendu: courant.nom, nom,
    })
  }

  async function modifierMemoCas(memo: string, id = casOuvertId.value): Promise<void> {
    const courant = id ? deps.cas.value[id] : null
    if (courant && courant.memo !== memo) await commanderCas({
      type: 'modifier-memo', casId: courant.id, attendu: courant.memo, memo,
    })
  }

  async function supprimerCas(id = casOuvertId.value): Promise<void> {
    const courant = id ? deps.cas.value[id] : null
    if (!courant) return
    await commanderCas({
      type: 'supprimer-cas', casId: courant.id, attenduModifieLe: courant.modifieLe,
    })
    if (casOuvertId.value === courant.id) casOuvertId.value = null
  }

  async function retirerRattachementCas(rattachement: RattachementCas): Promise<void> {
    const courant = casOuvert.value
    if (!courant) return
    await commanderCas({
      type: 'retirer-rattachement',
      casId: courant.id,
      rattachementId: rattachement.id,
      attendu: structuredClone(toRaw(rattachement)),
    })
  }

  /** Remettre un passage demande de pouvoir relire son entretien publié. */
  const retraitCasAnnulable = (): boolean => deps.definitionsAvecSources()

  /** Remet dans son cas un passage qui vient d'en être retiré. */
  async function retablirRattachementCas(casId: string, rattachement: RattachementCas): Promise<void> {
    await commanderCas({
      type: 'ajouter-rattachements', casIds: [casId],
      rattachement: structuredClone(toRaw(rattachement)),
    })
  }

  /** Inventaire des usages d'une définition, pour annoncer la suppression. */
  function usagesAttribut(attributId: string) {
    return compterUsagesAttributCas(
      { cas: deps.cas.value, famillesCas: famillesCas.value },
      attributId,
    )
  }

  /** Enregistre une définition partagée, à la fin de la liste, et renvoie son identifiant. */
  async function creerDefinitionAttribut(params: {
    lib: string
    type: 'texte' | 'modalites'
    priv: boolean
    modalites: Array<{ id?: string; lib: string }>
  }): Promise<string> {
    const id = nouvelId('attribut-cas')
    const ordre = Object.values(attributsCasRef.value)
      .reduce((maximum, definition) => Math.max(maximum, definition.ordre), 0)
    await commanderCas({
      type: 'creer-attribut',
      definition: {
        id,
        lib: params.lib,
        type: params.type,
        priv: params.priv,
        ordre: ordre + 1,
        modalites: params.type === 'texte' ? [] : params.modalites.map((modalite) => ({
          id: modalite.id ?? nouvelId('mod-attribut'),
          lib: modalite.lib,
        })),
      },
    })
    return id
  }

  /** Modifie une définition ; une modalité fournie sans identifiant est nouvelle. */
  async function modifierDefinitionAttribut(
    attributId: string,
    changements: Partial<Pick<DefinitionAttributCas, 'lib' | 'priv'>> & { modalites?: Array<{ id?: string; lib: string }> },
  ): Promise<void> {
    const courante = attributsCasRef.value[attributId]
    if (!courante) throw new Error("Cet attribut n'existe plus.")
    await commanderCas({
      type: 'modifier-attribut',
      attributId,
      attendu: structuredClone(toRaw(courante)),
      patch: {
        ...(changements.lib !== undefined ? { lib: changements.lib } : {}),
        ...(changements.priv !== undefined ? { priv: changements.priv } : {}),
        ...(changements.modalites ? {
          modalites: changements.modalites.map(({ id, lib }) => ({ id: id ?? nouvelId('mod-attribut'), lib })),
        } : {}),
      },
    })
  }

  async function supprimerDefinitionAttribut(attributId: string): Promise<void> {
    await commanderCas({ type: 'supprimer-attribut', attributId })
  }

  /** Saisit une valeur sur un cas, ou l'efface ; par défaut sur le cas ouvert. */
  async function definirValeurAttribut(attributId: string, valeur: string | null, id = casOuvertId.value): Promise<void> {
    const courant = id ? deps.cas.value[id] : null
    if (!courant) throw new Error('Aucun cas ouvert.')
    await commanderCas({
      type: 'definir-valeur-attribut',
      casId: courant.id,
      attributId,
      attendu: courant.valeursAttributsSaisis?.[attributId] ?? null,
      valeur,
    })
  }

  /** Variables de la portée de la famille, avec disponibilité et diagnostics. */
  async function apercuVariablesFamille(familleId: string): Promise<VariableCandidateFamille[]> {
    const famille = famillesCas.value[familleId]
    if (!famille) throw new Error('La famille n’existe plus.')
    const sources = await chargerSources(Object.keys(deps.membership.value))
    return variablesDisponiblesFamille(corpusPourProjections(), famille, sources)
  }

  /** Évalue une recette pour toute la famille, sans écrire dans le corpus. */
  async function apercuDerivationFamille(
    familleId: string,
    variableSourceId: string,
  ): Promise<{ famille: FamilleCas; derivation: DerivationAttributCas; evaluation: ReturnType<typeof evaluerDerivationFamille> }> {
    const famille = famillesCas.value[familleId]
    if (!famille) throw new Error('La famille n’existe plus.')
    const derivation: DerivationAttributCas = {
      attributId: 'apercu', variableSourceId, porteeSource: famille.origine.portee,
    }
    const sources = await chargerSources(Object.keys(deps.membership.value))
    return {
      famille, derivation,
      evaluation: evaluerDerivationFamille(corpusPourProjections(), famille, derivation, sources),
    }
  }

  async function ajouterDerivationFamille(
    familleId: string,
    params: {
      variableSourceId: string
      attributExistantId?: string
      nouvelleDefinition?: { lib: string; priv: boolean }
    },
  ): Promise<boolean> {
    exigerSources()
    const famille = famillesCas.value[familleId]
    if (!famille) throw new Error('La famille n’existe plus.')
    const variable = variablesCas.value.find((v) => v.id === params.variableSourceId)
    if (!variable || variable.portee !== famille.origine.portee) {
      throw new Error('Cette variable ne peut pas être utilisée pour cette famille.')
    }
    const { derivation, definition } = construireRecette(
      params, famille.origine.portee,
    )
    const membresAttendus = Object.values(deps.cas.value)
      .filter((courant) => courant.familleId === familleId).map((courant) => courant.id).sort()
    return lancerOperationGlobale(() => commanderCas({
      type: 'ajouter-derivation-famille', familleId,
      membresAttendus, derivation,
      ...(definition ? { definition } : {}),
    }))
  }

  async function retirerDerivationFamille(familleId: string, attributId: string): Promise<void> {
    const famille = famillesCas.value[familleId]
    if (!famille) throw new Error('La famille n’existe plus.')
    const attendu = (famille.derivationsAttributs ?? []).find((derivation) =>
      derivation.attributId === attributId)
    if (!attendu) throw new Error('Cet attribut a déjà été retiré.')
    await commanderCas({
      type: 'retirer-derivation-famille', familleId, attributId,
      attendu: structuredClone(toRaw(attendu)),
    })
  }

  /** Variables dérivables pour le cas ouvert : même portée que ses observations. */
  async function apercuVariablesDerivationCas(casId: string): Promise<Variable[]> {
    exigerSources()
    const courant = deps.cas.value[casId]
    if (!courant) throw new Error('Ce cas n’existe plus.')
    const portee = porteeObservationsCas(courant)
    if (!portee) return []
    return variablesCas.value.filter((variable) => variable.portee === portee)
  }

  /** Évalue une dérivation propre sur le cas, sans écrire dans le corpus. */
  async function apercuDerivationPropre(
    casId: string,
    variableSourceId: string,
  ): Promise<DiagnosticAttributCas> {
    const courant = deps.cas.value[casId]
    if (!courant) throw new Error('Ce cas n’existe plus.')
    const variable = variablesCas.value.find((v) => v.id === variableSourceId)
    const portee = porteeObservationsCas(courant)
    if (!variable || variable.portee !== portee) {
      throw new Error('Cette variable ne peut pas être utilisée pour ce cas.')
    }
    const derivation: DerivationAttributCas = {
      attributId: 'apercu', variableSourceId, porteeSource: variable.portee,
    }
    const sources = await chargerSources(entretiensDesCas([courant], deps.membership.value))
    return resoudreDerivationCas(corpusPourProjections(), courant, derivation, sources)
  }

  /** Construit la recette et, si demandé, la définition cible (ordre suivant
   *  le registre, sans modalités : la valeur dérivée se résout depuis la
   *  variable source, aucune copie n'est persistée). */
  function construireRecette(
    params: { variableSourceId: string; attributExistantId?: string; nouvelleDefinition?: { lib: string; priv: boolean } },
    porteeSource: DerivationAttributCas['porteeSource'],
  ): { derivation: DerivationAttributCas; definition?: DefinitionAttributCas } {
    if (params.attributExistantId) {
      return {
        derivation: { attributId: params.attributExistantId, variableSourceId: params.variableSourceId, porteeSource },
      }
    }
    const lib = params.nouvelleDefinition?.lib?.trim()
    if (!lib) throw new Error('Le libellé du nouvel attribut est obligatoire.')
    const ordre = Object.values(attributsCasRef.value)
      .reduce((maximum, definition) => Math.max(maximum, definition.ordre), 0)
    const id = nouvelId('attribut-cas')
    return {
      derivation: { attributId: id, variableSourceId: params.variableSourceId, porteeSource },
      definition: {
        id, lib, type: 'modalites',
        priv: params.nouvelleDefinition?.priv ?? false,
        ordre: ordre + 1, modalites: [],
      },
    }
  }

  async function ajouterDerivationPropre(
    casId: string,
    params: {
      variableSourceId: string
      attributExistantId?: string
      nouvelleDefinition?: { lib: string; priv: boolean }
    },
  ): Promise<boolean> {
    exigerSources()
    const courant = deps.cas.value[casId]
    if (!courant) throw new Error('Ce cas n’existe plus.')
    const portee = porteeObservationsCas(courant)
    if (!portee) throw new Error('Ce cas ne réunit rien automatiquement : ses attributs se remplissent à la main.')
    const { derivation, definition } = construireRecette(params, portee)
    return lancerOperationGlobale(() => commanderCas({
      type: 'ajouter-derivation-cas', casId, derivation,
      ...(definition ? { definition } : {}),
    }))
  }

  async function retirerDerivationPropre(casId: string, attributId: string): Promise<void> {
    const courant = deps.cas.value[casId]
    if (!courant) throw new Error('Ce cas n’existe plus.')
    const attendu = (courant.derivationsPropres ?? []).find((derivation) =>
      derivation.attributId === attributId)
    if (!attendu) throw new Error('Cet attribut a déjà été retiré.')
    await commanderCas({
      type: 'retirer-derivation-cas', casId, attributId,
      attendu: structuredClone(toRaw(attendu)),
    })
  }

  async function changerModeTexteCas(mode: ModeTextePassage): Promise<void> {
    modeTexteCas.value = mode
    await rafraichirProjections()
  }

  async function voirPassageCas(passage: PassageCasProjete): Promise<void> {
    if (passage.etat !== 'disponible' || passage.from === null) return
    const entretienId = passage.origine.type === 'manuel'
      ? passage.origine.source.entretienId
      : passage.origine.entretienId
    casOuverts.value = false
    await deps.ouvrirSource(entretienId, passage.from)
  }

  watch(casOuvertId, () => { modeMateriauxCas.value = 'tous' }, { flush: 'sync' })

  // La fenêtre emprunte le cas ouvert : l'écran des cas retrouve le sien à la fermeture.
  let avantFenetre: { id: string | null; mode: ModeMateriauxCas } = { id: null, mode: 'tous' }
  watch(casOuverts, (ouverts) => {
    if (ouverts) {
      avantFenetre = { id: casOuvertId.value, mode: modeMateriauxCas.value }
      return
    }
    casOuvertId.value = avantFenetre.id && deps.cas.value[avantFenetre.id] ? avantFenetre.id : null
    modeMateriauxCas.value = avantFenetre.mode
  }, { flush: 'sync' })

  watch(casActifs, (actifs) => {
    if (actifs) void actualiserCas()
  }, { immediate: true })
  watch([deps.cas, variablesCas, famillesCas, attributsCasRef, deps.membership], () => {
    if (casOuvertId.value && !deps.cas.value[casOuvertId.value]) casOuvertId.value = null
    if (casActifs.value && etatSauvegardeCas.value !== 'enregistrement…') {
      void actualiserCas(true)
    }
  })

  return {
    famillesCas, variablesCas, preparerFamilleCas, creerOuCompleterFamilleCas,
    creationFamilleEnAttente, abandonnerCreationFamilleCas, dissoudreFamilleCas,
    attributsCas: attributsCasRef,
    attributsProjeteCas,
    attributsCasOuvert,
    usagesAttribut,
    creerDefinitionAttribut,
    modifierDefinitionAttribut,
    supprimerDefinitionAttribut,
    definirValeurAttribut,
    apercuVariablesFamille,
    apercuDerivationFamille,
    ajouterDerivationFamille,
    retirerDerivationFamille,
    apercuVariablesDerivationCas,
    apercuDerivationPropre,
    ajouterDerivationPropre,
    retirerDerivationPropre,
    listeCas,
    casOuvert,
    casOuvertId,
    casOuverts,
    modificationCas,
    modifierCasDansFenetre,
    casActifs,
    actualiserCas,
    actualiserMateriauxCas,
    projectionCas,
    projectionsCas,
    inventaireLocuteursCas,
    modeTexteCas,
    modeMateriauxCas,
    vueMateriauxCas,
    chargementCas,
    messageCas,
    etatSauvegardeCas,
    associationCas,
    ajoutCasEnAttente,
    afficherCasPourAssociation,
    fermerCas,
    annulerAssociationCas,
    reinitialiserCas,
    ouvrirCas,
    rafraichirProjectionsCas: rafraichirProjections,
    entretiensCas,
    preparerLotCas,
    creerLotCas,
    creationCasEnAttente,
    abandonnerCreationCas,
    creerCasVide,
    associerSelectionCas,
    renommerCas,
    modifierMemoCas,
    supprimerCas,
    retirerRattachementCas,
    retraitCasAnnulable,
    retablirRattachementCas,
    changerModeTexteCas,
    voirPassageCas,
  }
}
