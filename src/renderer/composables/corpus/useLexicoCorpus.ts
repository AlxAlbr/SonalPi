import { computed, ref, shallowRef, toRaw, watch, type Ref } from 'vue'
import type { Categorie, EntretienFichier, EntretienRef, Variable } from '../../../shared/format'
import type { Locuteur } from '../../../shared/locuteurs'
import { projeterNomsLocuteurs } from '../../../shared/corpus/nomsLocuteurs'
import type { Cas } from '../../../shared/corpus/cas'
import { agregerOccurrencesLexico, selectionnerOccurrencesLexico } from '../../../shared/lexico/moteur'
import { filtresLexicoParDefaut, type DiagnosticLexico, type FiltresLexico, type OccurrenceLexico, type PlageLexico, type TraitementsLexico } from '../../../shared/lexico/types'
import { appliquerTraitementsLexico, LISTES_MOTS_OUTILS, normaliserFormeLexico, normaliserTraitementsLexico, traitementsLexicoParDefaut } from '../../../shared/lexico/traitements'
import { nombreCriteresLexico, resumerFiltresLexico } from '../../../shared/lexico/resume'
import { repartirLexico, type GroupeLexico, type ValeurColonneLexico } from '../../../shared/lexico/comparaison'
import { brancheTheme } from '../../../shared/corpus/categories'
import { extraireOccurrencesLexico } from '../../editor/lexico'
import { textePassage, type ModeTextePassage, type SourcePassagePreparee } from '../../editor/passages'
import { projeterCasDepuisSourcesPreparees } from "../../editor/cas"
import type { SourcesAnalyseCorpus } from './useSourcesAnalyseCorpus'

/** Section de critères de la colonne de gauche. */
export type SectionCriteresLexico = 'entretiens' | 'themes' | 'locuteurs' | 'variables' | 'cas'

/** Groupes comparés dans les colonnes du tableau : aucun, thèmes, cas ou modalités d'une variable. */
export type ComparaisonLexico = 'aucune' | 'themes' | 'cas' | `variable:${string}`

/** Réglages d'affichage qu'on choisit une fois, rangés dans le menu « Options ». */
export interface ReglagesLexico {
  frequenceMin: number
  afficherNombres: boolean
  valeur: ValeurColonneLexico
  /** Indice de spécificité à partir duquel une case est mise en évidence. */
  seuil: number
  modeTexte: 'pseudonymise' | 'original'
}

/** Seuils proposés ; 2 correspond à une chance sur 100 que l'écart soit dû au hasard. */
export const SEUILS_LEXICO = [
  { valeur: 1.3, libelle: 'Plus de cases colorées' },
  { valeur: 2, libelle: 'Par défaut' },
  { valeur: 4, libelle: 'Moins de cases colorées' },
] as const

export function reglagesLexicoParDefaut(): ReglagesLexico {
  return { frequenceMin: 1, afficherNombres: false, valeur: 'effectifs', seuil: 2, modeTexte: 'pseudonymise' }
}

/** Charge une session Lexico et dérive toutes ses vues du même index. */
export function useLexicoCorpus(deps: {
  membership: Ref<Record<string, EntretienRef>>
  variables: Ref<Variable[]>
  codebook: Ref<Categorie[]>
  cas: Ref<Record<string, Cas>>
  traitements: Ref<TraitementsLexico>
  ouvertId: Ref<string | null>
  sourceOuverte: () => EntretienFichier | null
  ouvrirSource: (entretienId: string, pos: number) => Promise<void> | void
  sources: SourcesAnalyseCorpus
}) {
  const chargementLexico = ref(false)
  /** Lecture des entretiens, puis construction de l'index : deux étapes montrées à l'écran. */
  const etapeLexico = ref<'lecture' | 'analyse'>('lecture')
  const analyseLexico = ref({ faits: 0, total: 0 })
  const progressionLexico = computed(() => ({
    etape: etapeLexico.value,
    ...(etapeLexico.value === 'lecture' ? deps.sources.progressionSourcesAnalyse.value : analyseLexico.value),
  }))
  /** Les gros tableaux ne sont pas rendus réactifs en profondeur : ce serait des dizaines de fois plus lent. */
  const occurrencesLexico = shallowRef<OccurrenceLexico[]>([])
  /** Index déjà construit pour chaque source lue ; une source modifiée est un nouvel objet. */
  let indexParSource = new WeakMap<object, OccurrenceLexico[]>()
  const diagnosticsSourcesLexico = ref<DiagnosticLexico[]>([])
  const diagnosticsCasLexico = ref<Record<string, DiagnosticLexico[]>>({})
  const locuteursLexico = ref<Locuteur[]>([])
  const plagesCasLexico = ref<Record<string, PlageLexico[]>>({})
  /** Sources lues au dernier calcul ; l'index, lui, ne garde que le texte pseudonymisé. */
  const sourcesLexico = shallowRef<Map<string, SourcePassagePreparee>>(new Map())
  const filtresLexico = ref<FiltresLexico>(filtresLexicoParDefaut())
  /**
   *  Critères appliqués au tableau, recopiés en données simples peu après chaque clic :
   *  la case cochée et le tableau grisé s'affichent d'abord, le recalcul vient ensuite.
   */
  const copierFiltres = (filtres: FiltresLexico): FiltresLexico => JSON.parse(JSON.stringify(filtres)) as FiltresLexico
  const filtresAppliquesLexico = shallowRef<FiltresLexico>(filtresLexicoParDefaut())
  const miseAJourFiltresLexico = ref(false)
  let minuterieFiltres: ReturnType<typeof setTimeout> | undefined
  watch(filtresLexico, () => {
    miseAJourFiltresLexico.value = true
    clearTimeout(minuterieFiltres)
    minuterieFiltres = setTimeout(() => {
      filtresAppliquesLexico.value = copierFiltres(filtresLexico.value)
      miseAJourFiltresLexico.value = false
    }, 120)
  }, { deep: true })
  /** Sections de critères dépliées ; état de vue, réinitialisé avec le corpus. */
  const sectionsOuvertesLexico = ref<SectionCriteresLexico[]>([])
  const casDisponiblesLexico = computed(() => Object.keys(deps.cas.value).length > 0)
  const sectionsLexico = computed(() => (['entretiens', 'themes', 'locuteurs', 'variables', 'cas'] as const)
    .filter((section) => section !== 'cas' || casDisponiblesLexico.value))
  watch(casDisponiblesLexico, (disponibles) => {
    if (!disponibles) sectionsOuvertesLexico.value = sectionsOuvertesLexico.value.filter((section) => section !== 'cas')
  }, { flush: 'sync' })
  function basculerSectionLexico(section: SectionCriteresLexico): void {
    const ouvertes = sectionsOuvertesLexico.value
    sectionsOuvertesLexico.value = ouvertes.includes(section)
      ? ouvertes.filter((item) => item !== section)
      : [...ouvertes, section]
  }
  const reglagesLexico = ref<ReglagesLexico>(reglagesLexicoParDefaut())
  const filtreCasIndisponibleLexico = computed(() => filtresLexico.value.cas.mode === 'choix'
    && (!casDisponiblesLexico.value || filtresLexico.value.cas.ids.some((id) => !deps.cas.value[id])))
  function retirerFiltreCasLexico(): void {
    filtresLexico.value = { ...filtresLexico.value, cas: { mode: 'sans-restriction' } }
  }
  const traitementsLexico = deps.traitements
  const historiqueTraitementsLexico = ref<TraitementsLexico[]>([])
  const enregistrementTraitementsLexico = ref(false)
  const resultatsPerimesLexico = ref(false)
  const calculeLeLexico = ref<Date | null>(null)
  let generation = 0

  const variablesLexico = computed(() => deps.variables.value.map((variable) => ({
    ...variable, portee: variable.portee === "participation" ? 'participation' as const : variable.portee,
  })))
  const contexteSelection = computed(() => ({
    variables: variablesLexico.value,
    cas: plagesCasLexico.value,
  }))
  const occurrencesTraiteesLexico = computed(() => appliquerTraitementsLexico(
    occurrencesLexico.value,
    traitementsLexico.value,
  ))
  const occurrencesRetenuesLexico = computed(() => selectionnerOccurrencesLexico(
    occurrencesTraiteesLexico.value,
    filtresAppliquesLexico.value,
    contexteSelection.value,
  ))
  const diagnosticsLexico = computed(() => {
    const selection = filtresLexico.value.cas
    const diagnosticsCas = selection.mode === 'choix'
      ? selection.ids.flatMap((id) => deps.cas.value[id]
        ? diagnosticsCasLexico.value[id] ?? []
        : [{ titre: 'Cas introuvable', message: id }])
      : []
    return [...diagnosticsSourcesLexico.value, ...diagnosticsCas]
  })
  const formeSelectionneeLexico = ref('')
  const lignesLexico = computed(() => agregerOccurrencesLexico(occurrencesRetenuesLexico.value))

  const comparaisonLexico = ref<ComparaisonLexico>('themes')
  const optionsComparaisonLexico = computed(() => [
    { valeur: 'aucune' as ComparaisonLexico, libelle: 'Aucune comparaison' },
    ...(deps.codebook.value.length ? [{ valeur: 'themes' as ComparaisonLexico, libelle: 'Thèmes' }] : []),
    ...(casDisponiblesLexico.value ? [{ valeur: 'cas' as ComparaisonLexico, libelle: 'Cas' }] : []),
    ...deps.variables.value.map((variable) => ({ valeur: `variable:${variable.id}` as ComparaisonLexico, libelle: variable.lib })),
  ])
  /** Choix réellement appliqué : un thème, un cas ou une variable disparus ramènent à « aucune ». */
  const comparaisonEffectiveLexico = computed<ComparaisonLexico>(() =>
    optionsComparaisonLexico.value.some((option) => option.valeur === comparaisonLexico.value) ? comparaisonLexico.value : 'aucune')
  const repartitionLexico = computed(() => {
    const comparaison = comparaisonEffectiveLexico.value
    if (comparaison === 'aucune') return null
    const occurrences = occurrencesRetenuesLexico.value
    if (comparaison === 'themes') {
      // Sans thème choisi, on compare les thèmes de premier niveau, sous-thèmes compris.
      const choisis = filtresAppliquesLexico.value.themes.mode === 'choix' ? filtresAppliquesLexico.value.themes.ids : null
      const themes = deps.codebook.value.filter((theme) => choisis
        ? choisis.includes(theme.id)
        : !theme.parent || !deps.codebook.value.some((parent) => parent.id === theme.parent))
      const groupesParTheme = new Map<string, number[]>()
      themes.forEach((theme, index) => {
        for (const id of brancheTheme(deps.codebook.value, theme.id)) {
          groupesParTheme.set(id, [...(groupesParTheme.get(id) ?? []), index])
        }
      })
      return repartirLexico(occurrences, themes.map((theme) => ({ id: theme.id, libelle: theme.nom.trim() || 'Thème sans nom' })),
        (occurrence) => {
          // Cas courant, zéro ou un thème : pas d'ensemble à créer pour chacune des occurrences.
          if (occurrence.themeIds.length < 2) return groupesParTheme.get(occurrence.themeIds[0]) ?? []
          return new Set(occurrence.themeIds.flatMap((id) => groupesParTheme.get(id) ?? []))
        })
    }
    if (comparaison === 'cas') {
      const choisis = filtresAppliquesLexico.value.cas.mode === 'choix' ? filtresAppliquesLexico.value.cas.ids : null
      const liste = Object.values(deps.cas.value)
        .filter((item) => !choisis || choisis.includes(item.id))
        .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
      const plages = liste.map((item) => plagesCasLexico.value[item.id] ?? [])
      return repartirLexico(occurrences, liste.map((item) => ({ id: item.id, libelle: item.nom.trim() || 'Cas sans nom' })),
        (occurrence) => plages.flatMap((plagesCas, index) => plagesCas.some((plage) => plage.entretienId === occurrence.entretienId
          && occurrence.from < plage.to && occurrence.to > plage.from) ? [index] : []))
    }
    const variable = deps.variables.value.find((item) => `variable:${item.id}` === comparaison)
    if (!variable) return null
    const groupes: GroupeLexico[] = [
      ...variable.modalites.map((modalite) => ({ id: modalite.id, libelle: modalite.lib.trim() || 'Modalité sans nom' })),
      { id: '', libelle: 'Non renseigné' },
    ]
    const rangs = new Map(variable.modalites.map((modalite, index) => [modalite.id, index]))
    return repartirLexico(occurrences, groupes, (occurrence) => {
      const valeurs = variable.portee === 'entretien' ? occurrence.valeursEntretien : occurrence.valeursParticipation
      if (!valeurs) return []
      const valeur = valeurs[variable.id]
      return [valeur ? rangs.get(valeur) ?? groupes.length - 1 : groupes.length - 1]
    })
  })
  const entretiensAvecResultatsLexico = computed(() =>
    new Set(occurrencesRetenuesLexico.value.map((occurrence) => occurrence.entretienId)).size)
  /** Noms des éléments du corpus, pour résumer les critères dans l'export et le bandeau de requête. */
  const contexteResumeLexico = computed(() => ({
    entretiens: Object.entries(deps.membership.value).map(([id, reference]) => ({ id, nom: reference.titre })),
    variables: variablesLexico.value,
    locuteurs: locuteursLexico.value,
    themes: deps.codebook.value,
    cas: Object.values(deps.cas.value),
  }))
  const lignesResumeLexico = computed(() => resumerFiltresLexico(
    filtresLexico.value,
    contexteResumeLexico.value,
  ))
  const criteresActifsLexico = computed(() => nombreCriteresLexico(filtresLexico.value))
  const exportLexicoPossible = computed(() => Boolean(calculeLeLexico.value)
    && !resultatsPerimesLexico.value
    && !chargementLexico.value
    && diagnosticsLexico.value.length === 0)

  /** Laisse l'écran se redessiner pendant un long calcul. */
  const pause = () => new Promise<void>((resoudre) => setTimeout(resoudre, 0))

  async function actualiserLexico(): Promise<void> {
    const jeton = ++generation
    chargementLexico.value = true
    etapeLexico.value = 'lecture'
    const diagnostics: DiagnosticLexico[] = []
    try {
      let locuteurs: Locuteur[] = []
      try {
        // L'inventaire ne force pas la publication de l'entretien ouvert.
        // Ses locuteurs seront relus depuis l'instantané en mémoire ci-dessous.
        locuteurs = projeterNomsLocuteurs(await window.sonal.corpus.inventaireIdentitesLocuteurs())
      } catch (erreur) {
        diagnostics.push({ titre: 'Locuteurs', message: erreur instanceof Error ? erreur.message : String(erreur) })
      }
      const entrees = Object.entries(deps.membership.value)
      // Les lectures sont partagées avec Tri et synthèse : un entretien inchangé n'est pas relu.
      const preparees = await deps.sources.chargerSourcesAnalyse(entrees.map(([id]) => id))
      if (jeton !== generation) return
      etapeLexico.value = 'analyse'
      analyseLexico.value = { faits: 0, total: entrees.length }
      await pause()
      const morceaux: OccurrenceLexico[][] = []
      let dernierePause = performance.now()
      for (const [rang, [id, reference]] of entrees.entries()) {
        const source = preparees.get(id)
        if (!source?.ok) {
          diagnostics.push({ entretienId: id, titre: reference.titre, message: source?.raison ?? 'Source indisponible.' })
          continue
        }
        try {
          // L'index d'un entretien inchangé est repris tel quel.
          let occurrences = indexParSource.get(source)
          if (!occurrences || occurrences[0]?.titreEntretien !== reference.titre) {
            occurrences = extraireOccurrencesLexico(id, reference, source.data)
            indexParSource.set(source, occurrences)
          }
          morceaux.push(occurrences)
          const erreursValeurs: string[] = []
          for (const [variableId, modaliteId] of Object.entries(source.data.meta?.valeursGen ?? {})) {
            const variable = deps.variables.value.find((candidate) => candidate.id === variableId)
            if (!variable || variable.portee !== 'entretien' || !variable.modalites.some((modalite) => modalite.id === modaliteId)) {
              erreursValeurs.push(variable?.lib ?? variableId)
            }
          }
          for (const locuteur of source.data.participations) {
            for (const [variableId, modaliteId] of Object.entries(locuteur.valeursLoc ?? {})) {
              const variable = deps.variables.value.find((candidate) => candidate.id === variableId)
              if (!variable || variable.portee !== "participation" || !variable.modalites.some((modalite) => modalite.id === modaliteId)) {
                erreursValeurs.push(`${variable?.lib ?? variableId} (${locuteur.nom})`)
              }
            }
          }
          if (erreursValeurs.length) diagnostics.push({
            entretienId: id,
            titre: reference.titre,
            message: `Valeur(s) de variable invalide(s) : ${[...new Set(erreursValeurs)].join(', ')}.`,
          })
        } catch {
          diagnostics.push({ entretienId: id, titre: reference.titre, message: 'La transcription ne peut pas être analysée.' })
        }
        if (performance.now() - dernierePause > 40) {
          analyseLexico.value = { faits: rang + 1, total: entrees.length }
          await pause()
          if (jeton !== generation) return
          dernierePause = performance.now()
        }
      }
      analyseLexico.value = { faits: entrees.length, total: entrees.length }
      const index = morceaux.flat()

      const locuteursParId = Object.fromEntries(locuteurs.map((locuteur) => [locuteur.id, locuteur]))
      const variablesParId = Object.fromEntries(deps.variables.value.map((variable) => [variable.id, variable]))
      const plagesCas: Record<string, PlageLexico[]> = {}
      const diagnosticsParCas: Record<string, DiagnosticLexico[]> = {}
      for (const cas of Object.values(deps.cas.value)) {
        const projection = projeterCasDepuisSourcesPreparees({
          membership: deps.membership.value,
          locuteurs: locuteursParId,
          variables: variablesParId,
        }, structuredClone(toRaw(cas)), preparees, 'pseudonymise')
        plagesCas[cas.id] = projection.passages.flatMap((passage) => {
          if (passage.etat !== 'disponible' || passage.from === null || passage.to === null) return []
          const entretienId = passage.origine.type === 'manuel'
            ? passage.origine.source.entretienId
            : passage.origine.entretienId
          return [{ entretienId, from: passage.from, to: passage.to }]
        })
        diagnosticsParCas[cas.id] = [
          ...projection.diagnosticsRegles.map((probleme) => ({
            entretienId: probleme.entretienId ?? undefined,
            titre: cas.nom,
            message: probleme.diagnostic,
          })),
          ...projection.passages.filter((item) => item.etat !== 'disponible').map((passage) => ({
            titre: cas.nom,
            message: passage.diagnostic ?? 'Un matériau du cas est indisponible.',
          })),
        ]
      }
      if (jeton !== generation) return
      occurrencesLexico.value = index
      diagnosticsSourcesLexico.value = diagnostics
      diagnosticsCasLexico.value = diagnosticsParCas
      locuteursLexico.value = locuteurs
      plagesCasLexico.value = plagesCas
      sourcesLexico.value = preparees
      calculeLeLexico.value = new Date()
      resultatsPerimesLexico.value = false
    } finally {
      if (jeton === generation) chargementLexico.value = false
    }
  }

  /** Charge l'index au premier accès ou lorsque les sources ont changé. */
  async function preparerLexico(): Promise<void> {
    if (chargementLexico.value) return
    if (!calculeLeLexico.value || resultatsPerimesLexico.value) await actualiserLexico()
  }

  function perimerLexico(): void {
    if (calculeLeLexico.value) resultatsPerimesLexico.value = true
  }

  function reinitialiserSelectionLexico(): void {
    filtresLexico.value = filtresLexicoParDefaut()
    clearTimeout(minuterieFiltres)
    filtresAppliquesLexico.value = filtresLexicoParDefaut()
    miseAJourFiltresLexico.value = false
  }

  async function enregistrerTraitementsLexico(
    traitements: TraitementsLexico,
    memoriser: TraitementsLexico | null,
  ): Promise<void> {
    if (enregistrementTraitementsLexico.value) throw new Error('Un enregistrement Lexico est déjà en cours.')
    const attendu = structuredClone(toRaw(traitementsLexico.value))
    enregistrementTraitementsLexico.value = true
    try {
      const corpus = await window.sonal.corpus.lexicoCommander({ type: 'remplacer', attendu, traitements })
      traitementsLexico.value = normaliserTraitementsLexico(corpus.lexico)
      if (memoriser) historiqueTraitementsLexico.value = [
        ...historiqueTraitementsLexico.value.slice(-29),
        structuredClone(toRaw(memoriser)),
      ]
    } finally {
      enregistrementTraitementsLexico.value = false
    }
  }

  async function modifierTraitementsLexico(mutateur: (copie: TraitementsLexico) => void): Promise<void> {
    const avant = structuredClone(toRaw(traitementsLexico.value))
    const copie = structuredClone(avant)
    mutateur(copie)
    await enregistrerTraitementsLexico(copie, avant)
  }

  async function ajouterMotsOutilsLexico(formes: string[]): Promise<void> {
    const nouvelles = formes.map(normaliserFormeLexico).filter(Boolean)
    if (!nouvelles.length) return
    await modifierTraitementsLexico((traitements) => {
      traitements.motsOutils = [...new Set([...traitements.motsOutils, ...nouvelles])].sort((a, b) => a.localeCompare(b, 'fr'))
    })
  }

  async function personnaliserListeMotsOutilsLexico(nom: string, formes: string[]): Promise<void> {
    if (!Object.hasOwn(LISTES_MOTS_OUTILS, nom)) throw new Error('Cette liste de mots outils n’existe pas.')
    await modifierTraitementsLexico((traitements) => {
      traitements.listesMotsOutils ??= {}
      traitements.listesMotsOutils[nom] = formes
    })
  }

  async function restaurerListeMotsOutilsLexico(nom: string): Promise<void> {
    if (!traitementsLexico.value.listesMotsOutils?.[nom]) return
    await modifierTraitementsLexico((traitements) => {
      if (!traitements.listesMotsOutils) return
      delete traitements.listesMotsOutils[nom]
      if (!Object.keys(traitements.listesMotsOutils).length) delete traitements.listesMotsOutils
    })
  }

  async function retirerMotOutilLexico(forme: string): Promise<void> {
    const normalisee = normaliserFormeLexico(forme)
    await modifierTraitementsLexico((traitements) => {
      traitements.motsOutils = traitements.motsOutils.filter((mot) => mot !== normalisee)
    })
  }

  async function regrouperFormesLexico(formes: string[], formeCible: string): Promise<void> {
    const membres = [...new Set(formes.map(normaliserFormeLexico).filter(Boolean))]
    const cible = normaliserFormeLexico(formeCible)
    if (!membres.length || !cible) throw new Error('Choisissez au moins une forme et indiquez la forme de regroupement.')
    await modifierTraitementsLexico((traitements) => {
      traitements.regroupements = traitements.regroupements.flatMap((regroupement) => {
        const restants = regroupement.membres.filter((membre) => !membres.includes(membre))
        return restants.length ? [{ ...regroupement, membres: restants }] : []
      })
      traitements.regroupements.push({ id: globalThis.crypto.randomUUID(), forme: cible, membres })
    })
  }

  async function retirerRegroupementLexico(id: string): Promise<void> {
    await modifierTraitementsLexico((traitements) => {
      traitements.regroupements = traitements.regroupements.filter((regroupement) => regroupement.id !== id)
    })
  }

  async function ajouterConcatenationLexico(sequenceBrute: string[], formeCible: string): Promise<void> {
    const sequence = sequenceBrute.map(normaliserFormeLexico).filter(Boolean)
    if (sequence.length < 2) throw new Error('Une concaténation demande au moins deux formes successives.')
    const forme = normaliserFormeLexico(formeCible) || sequence.join(' ')
    await modifierTraitementsLexico((traitements) => {
      traitements.concatenations = traitements.concatenations.filter((regle) => regle.sequence.join('\0') !== sequence.join('\0'))
      traitements.concatenations.push({ id: globalThis.crypto.randomUUID(), forme, sequence })
    })
  }

  async function retirerConcatenationLexico(id: string): Promise<void> {
    await modifierTraitementsLexico((traitements) => {
      traitements.concatenations = traitements.concatenations.filter((regle) => regle.id !== id)
    })
  }

  async function annulerTraitementLexico(): Promise<void> {
    const precedent = historiqueTraitementsLexico.value.at(-1)
    if (!precedent) return
    await enregistrerTraitementsLexico(structuredClone(toRaw(precedent)), null)
    historiqueTraitementsLexico.value = historiqueTraitementsLexico.value.slice(0, -1)
  }

  async function reinitialiserTraitementsLexico(): Promise<void> {
    if (!traitementsLexico.value.motsOutils.length
      && !traitementsLexico.value.regroupements.length
      && !traitementsLexico.value.concatenations.length) return
    await modifierTraitementsLexico((traitements) => {
      traitements.motsOutils = []
      traitements.regroupements = []
      traitements.concatenations = []
    })
  }

  function reinitialiserLexico(): void {
    generation++
    chargementLexico.value = false
    etapeLexico.value = 'lecture'
    analyseLexico.value = { faits: 0, total: 0 }
    occurrencesLexico.value = []
    indexParSource = new WeakMap()
    formeSelectionneeLexico.value = ''
    diagnosticsSourcesLexico.value = []
    diagnosticsCasLexico.value = {}
    locuteursLexico.value = []
    plagesCasLexico.value = {}
    sourcesLexico.value = new Map()
    filtresLexico.value = filtresLexicoParDefaut()
    clearTimeout(minuterieFiltres)
    filtresAppliquesLexico.value = filtresLexicoParDefaut()
    miseAJourFiltresLexico.value = false
    sectionsOuvertesLexico.value = []
    comparaisonLexico.value = 'themes'
    reglagesLexico.value = reglagesLexicoParDefaut()
    traitementsLexico.value = traitementsLexicoParDefaut()
    historiqueTraitementsLexico.value = []
    enregistrementTraitementsLexico.value = false
    resultatsPerimesLexico.value = false
    calculeLeLexico.value = null
  }

  /**
   *  Contexte d'une occurrence, lu dans la source seulement à l'affichage,
   *  avec les mêmes règles de pseudonymisation que les exports.
   */
  function contexteOccurrenceLexico(occurrence: OccurrenceLexico, mode: ModeTextePassage): { avant: string; texte: string; apres: string } {
    const source = sourcesLexico.value.get(occurrence.entretienId)
    const fin = source?.ok ? source.doc.content.size : 0
    if (!source?.ok || occurrence.from < 0 || occurrence.to > fin || occurrence.from >= occurrence.to) {
      return { avant: '', texte: occurrence.texte, apres: '' }
    }
    const texte = (debut: number, arret: number) => textePassage(source.doc, source.data, Math.max(0, debut), Math.min(fin, arret), mode)
    return {
      avant: texte(occurrence.from - 200, occurrence.from),
      texte: mode === 'original' ? texte(occurrence.from, occurrence.to) : occurrence.texte,
      apres: texte(occurrence.to, occurrence.to + 200),
    }
  }

  async function voirOccurrenceLexico(occurrence: OccurrenceLexico): Promise<void> {
    await deps.ouvrirSource(occurrence.entretienId, occurrence.from)
  }

  watch([deps.membership, deps.variables, deps.codebook, deps.cas], perimerLexico, { deep: true })

  return {
    chargementLexico, progressionLexico, occurrencesLexico, formeSelectionneeLexico,
    occurrencesTraiteesLexico, occurrencesRetenuesLexico, lignesLexico, diagnosticsLexico, locuteursLexico,
    casDisponiblesLexico, sectionsLexico, sectionsOuvertesLexico, basculerSectionLexico,
    filtreCasIndisponibleLexico, retirerFiltreCasLexico,
    comparaisonLexico, optionsComparaisonLexico, comparaisonEffectiveLexico, repartitionLexico,
    reglagesLexico,
    filtresLexico, filtresAppliquesLexico, miseAJourFiltresLexico, traitementsLexico, historiqueTraitementsLexico, enregistrementTraitementsLexico,
    resultatsPerimesLexico, calculeLeLexico,
    entretiensAvecResultatsLexico, contexteResumeLexico, lignesResumeLexico, criteresActifsLexico,
    exportLexicoPossible, preparerLexico, actualiserLexico,
    perimerLexico, reinitialiserSelectionLexico, reinitialiserLexico,
    ajouterMotsOutilsLexico, retirerMotOutilLexico,
    personnaliserListeMotsOutilsLexico, restaurerListeMotsOutilsLexico,
    regrouperFormesLexico, retirerRegroupementLexico,
    ajouterConcatenationLexico, retirerConcatenationLexico,
    annulerTraitementLexico, reinitialiserTraitementsLexico,
    voirOccurrenceLexico, contexteOccurrenceLexico,
  }
}
