import type { FiltresLexico, ContexteSelectionLexico, LigneLexico, OccurrenceLexico, PlageLexico, SelectionLexico } from './types'

/** Liste choisie sous forme d'ensemble, ou null quand la dimension ne restreint rien. */
function ensemble(selection: SelectionLexico): Set<string> | null {
  return selection.mode === 'sans-restriction' ? null : new Set(selection.ids)
}

/**
 *  Prépare une fois les critères, puis renvoie le test appliqué à chaque occurrence.
 *  Les critères sont recopiés en données simples : les relire à travers la réactivité de l'interface,
 *  pour des centaines de milliers d'occurrences, figerait l'écran.
 */
export function compilerFiltresLexico(
  filtresSource: FiltresLexico,
  contexteSource: ContexteSelectionLexico,
): (occurrence: OccurrenceLexico) => boolean {
  const filtres = JSON.parse(JSON.stringify(filtresSource)) as FiltresLexico
  const entretiens = ensemble(filtres.entretiens)
  const themes = ensemble(filtres.themes)
  const locuteurs = filtres.locuteurs.selection.mode === 'choix' ? new Set(filtres.locuteurs.selection.ids) : null
  const variables = Object.entries(filtres.variables).map(([id, filtre]) => {
    const variable = contexteSource.variables.find((candidate) => candidate.id === id)
    return {
      id,
      portee: filtre.portee,
      valide: Boolean(variable && variable.portee === filtre.portee),
      modalitesExistantes: new Set(variable?.modalites.map((modalite) => modalite.id) ?? []),
      modalitesChoisies: new Set(filtre.modaliteIds),
      nonRenseigne: filtre.nonRenseigne,
    }
  })
  // Plages des cas choisis, regroupées par entretien.
  let plagesCas: Map<string, PlageLexico[]> | null = null
  if (filtres.cas.mode === 'choix') {
    plagesCas = new Map()
    for (const id of filtres.cas.ids) {
      for (const plage of contexteSource.cas[id] ?? []) {
        plagesCas.set(plage.entretienId, [...(plagesCas.get(plage.entretienId) ?? []), { ...plage }])
      }
    }
  }

  return (occurrence) => {
    if (entretiens && !entretiens.has(occurrence.entretienId)) return false
    if (!filtres.inclureEnqueteurs && occurrence.interviewer) return false

    for (const variable of variables) {
      if (!variable.valide) return false
      const valeurs = variable.portee === 'entretien' ? occurrence.valeursEntretien : occurrence.valeursParticipation
      // L'absence de participation n'est pas une valeur locale manquante.
      if (!valeurs) return false
      const valeur = valeurs[variable.id]
      if (valeur && !variable.modalitesExistantes.has(valeur)) return false
      if (!(valeur ? variable.modalitesChoisies.has(valeur) : variable.nonRenseigne)) return false
    }

    if (locuteurs) {
      const retient = occurrence.participationIndex === null
        ? filtres.locuteurs.sansParticipation
        : occurrence.locuteurId === null
          ? filtres.locuteurs.sansIdentiteCommune
          : locuteurs.has(occurrence.locuteurId)
      if (!retient) return false
    }

    // Chaque case compte pour elle-même : un passage codé suit ses thèmes,
    // un passage sans thème suit la case « Passages sans thème ».
    if (!occurrence.themeIds.length) {
      if (!filtres.passagesSansTheme) return false
    } else if (themes && !occurrence.themeIds.some((id) => themes.has(id))) {
      return false
    }

    if (plagesCas) {
      const plages = plagesCas.get(occurrence.entretienId)
      if (!plages?.some((plage) => occurrence.from < plage.to && occurrence.to > plage.from)) return false
    }
    return true
  }
}

/** Applique toutes les dimensions à la même occurrence. */
export function retenirOccurrenceLexico(
  occurrence: OccurrenceLexico,
  filtres: FiltresLexico,
  contexte: ContexteSelectionLexico,
): boolean {
  return compilerFiltresLexico(filtres, contexte)(occurrence)
}

export function selectionnerOccurrencesLexico(
  occurrences: OccurrenceLexico[],
  filtres: FiltresLexico,
  contexte: ContexteSelectionLexico,
): OccurrenceLexico[] {
  return occurrences.filter(compilerFiltresLexico(filtres, contexte))
}

/** Agrège sans perdre les occurrences qui alimentent les concordances. */
export function agregerOccurrencesLexico(occurrences: OccurrenceLexico[]): LigneLexico[] {
  const groupes = new Map<string, OccurrenceLexico[]>()
  for (const occurrence of occurrences) {
    const groupe = groupes.get(occurrence.forme)
    if (groupe) groupe.push(occurrence)
    else groupes.set(occurrence.forme, [occurrence])
  }
  return [...groupes.entries()].map(([forme, details]) => ({
    forme,
    occurrences: details.length,
    entretiens: new Set(details.map((occurrence) => occurrence.entretienId)).size,
    details,
  }))
}
