import {
  ligneListeComplete,
  ligneLocuteurs,
  ligneVariables,
  nomsSelection,
  pluriel,
  type LigneBandeauRequete,
} from '../corpus/bandeauRequete'
import type { ContexteResumeLexico } from './resume'
import { filtresLexicoParDefaut, type FiltresLexico } from './types'

/** Critères résumés par le bandeau, dans l'ordre des sections de la colonne de gauche. */
export type CritereBandeauLexico = 'entretiens' | 'themes' | 'locuteurs' | 'variables' | 'cas'

export type LigneBandeauLexico = LigneBandeauRequete<CritereBandeauLexico>

/** Tous les thèmes sont retenus par défaut, avec les passages qui n'en ont aucun. */
function ligneThemes(filtres: FiltresLexico, contexte: ContexteResumeLexico): LigneBandeauLexico {
  const total = contexte.themes.length
  const sansTheme = filtres.passagesSansTheme
  const tous = filtres.themes.mode === 'sans-restriction'
  const noms = nomsSelection(filtres.themes, contexte.themes)
  const pastilles = tous ? [] : [...noms, ...(sansTheme ? ['Passages sans thème'] : [])]
  let texte = 'Aucun'
  if (tous) texte = sansTheme ? `Tous (${total})` : 'Passages codés seulement'
  let bilan = `${noms.length} sur ${total}${sansTheme ? ', passages sans thème inclus' : ''}`
  if (tous) bilan = sansTheme ? `tous (${total})` : 'passages codés seulement'
  return {
    critere: 'themes',
    libelle: 'Thèmes',
    pastilles,
    texte,
    parDefaut: tous && sansTheme,
    bilan,
    libelleEffacer: 'Reprendre tous les thèmes',
  }
}

/** Sans cas choisi, les passages ne sont pas restreints aux matériaux des cas. */
function ligneCas(filtres: FiltresLexico, contexte: ContexteResumeLexico): LigneBandeauLexico {
  const pastilles = nomsSelection(filtres.cas, contexte.cas)
  return {
    critere: 'cas',
    libelle: 'Cas',
    pastilles,
    texte: filtres.cas.mode === 'sans-restriction' ? 'Tous' : 'Aucun',
    parDefaut: filtres.cas.mode === 'sans-restriction',
    bilan: pastilles.length ? pluriel(pastilles.length, 'choisi') : 'tous',
    libelleEffacer: 'Effacer : cas',
  }
}

/** Résume la requête de Lexico, une ligne par critère affiché dans la colonne de gauche. */
export function lignesBandeauLexico(
  filtres: FiltresLexico,
  contexte: ContexteResumeLexico,
  criteres: readonly CritereBandeauLexico[],
): LigneBandeauLexico[] {
  const construire: Record<CritereBandeauLexico, () => LigneBandeauLexico> = {
    entretiens: () => ligneListeComplete('entretiens', 'Entretiens', filtres.entretiens, contexte.entretiens),
    themes: () => ligneThemes(filtres, contexte),
    locuteurs: () => ligneLocuteurs('locuteurs', filtres.locuteurs, filtres.inclureEnqueteurs, contexte.locuteurs),
    variables: () => ligneVariables('variables', filtres.variables, contexte.variables),
    cas: () => ligneCas(filtres, contexte),
  }
  return criteres.map((critere) => construire[critere]())
}

/** Remet un seul critère dans son état initial, sans toucher aux autres. */
export function effacerCritereLexico(filtres: FiltresLexico, critere: CritereBandeauLexico): FiltresLexico {
  const defaut = filtresLexicoParDefaut()
  if (critere === 'themes') return { ...filtres, themes: defaut.themes, passagesSansTheme: defaut.passagesSansTheme }
  if (critere === 'locuteurs') return { ...filtres, locuteurs: defaut.locuteurs, inclureEnqueteurs: defaut.inclureEnqueteurs }
  return { ...filtres, [critere]: defaut[critere] }
}
