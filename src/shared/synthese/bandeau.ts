import {
  ligneListeComplete,
  ligneLocuteurs,
  ligneVariables,
  nomsSelection,
  pluriel,
  type LigneBandeauRequete,
} from '../corpus/bandeauRequete'
import type { ContexteResumeSynthese } from './resume'
import type { FiltresSynthese } from './types'

export { pastillesVisibles } from '../corpus/bandeauRequete'

/** Critères résumés par le bandeau, dans l'ordre des sections de la colonne de gauche. */
export type CritereBandeauSynthese = 'themes' | 'cas' | 'entretiens' | 'locuteurs' | 'variables'

export type LigneBandeauSynthese = LigneBandeauRequete<CritereBandeauSynthese>

function ligneThemes(filtres: FiltresSynthese, contexte: ContexteResumeSynthese): LigneBandeauSynthese {
  const pastilles = nomsSelection(filtres.themes, contexte.themes)
  const correspondance = pastilles.length > 1
    ? filtres.correspondanceThemes === 'tous-au-meme-endroit' ? ', tous au même endroit' : ', au moins un'
    : ''
  return {
    critere: 'themes',
    libelle: 'Thèmes',
    pastilles,
    texte: 'Aucun thème',
    parDefaut: filtres.themes.mode === 'sans-restriction',
    bilan: pastilles.length ? `${pluriel(pastilles.length, 'choisi')}${correspondance}` : 'aucun',
    libelleEffacer: 'Effacer : thèmes',
  }
}

function ligneCas(filtres: FiltresSynthese, contexte: ContexteResumeSynthese): LigneBandeauSynthese {
  const pastilles = nomsSelection(filtres.cas, contexte.cas)
  return {
    critere: 'cas',
    libelle: 'Cas',
    pastilles,
    texte: 'Aucun',
    parDefaut: filtres.cas.mode === 'sans-restriction',
    bilan: pastilles.length ? pluriel(pastilles.length, 'choisi') : 'aucun',
    libelleEffacer: 'Effacer : cas',
  }
}

/** Résume la requête de « Tri et synthèse », une ligne par critère affiché dans la colonne de gauche. */
export function lignesBandeauSynthese(
  filtres: FiltresSynthese,
  contexte: ContexteResumeSynthese,
  criteres: readonly CritereBandeauSynthese[],
): LigneBandeauSynthese[] {
  const construire: Record<CritereBandeauSynthese, () => LigneBandeauSynthese> = {
    themes: () => ligneThemes(filtres, contexte),
    cas: () => ligneCas(filtres, contexte),
    entretiens: () => ligneListeComplete('entretiens', 'Entretiens', filtres.entretiens, contexte.entretiens),
    locuteurs: () => ligneLocuteurs('locuteurs', filtres.locuteurs, filtres.inclureEnqueteurs, contexte.locuteurs),
    variables: () => ligneVariables('variables', filtres.variables, contexte.variables),
  }
  return criteres.map((critere) => construire[critere]())
}

/** Remet un seul critère dans son état initial, sans toucher aux autres. */
export function effacerCritereSynthese(filtres: FiltresSynthese, critere: CritereBandeauSynthese): FiltresSynthese {
  if (critere === 'variables') return { ...filtres, variables: {} }
  if (critere === 'locuteurs') {
    return {
      ...filtres,
      inclureEnqueteurs: false,
      locuteurs: { selection: { mode: 'sans-restriction' }, sansIdentiteCommune: false, sansParticipation: false },
    }
  }
  return { ...filtres, [critere]: { mode: 'sans-restriction' } }
}
