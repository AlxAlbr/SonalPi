import { nomsChoisis, type ElementNommeBandeau, type LigneBandeauRequete } from '../corpus/bandeauRequete'

/** Critères résumés par le bandeau, dans l'ordre des sections de la colonne de gauche. */
export type CritereBandeauAnalyse = 'themes' | 'entretiens'

export type LigneBandeauAnalyse = LigneBandeauRequete<CritereBandeauAnalyse>

export interface ContexteBandeauAnalyse {
  themes: ElementNommeBandeau[]
  entretiens: ElementNommeBandeau[]
}

const LIBELLES: Record<CritereBandeauAnalyse, string> = { themes: 'Thèmes', entretiens: 'Entretiens' }

/** Les analyses croisées partent de tous les thèmes et de tous les entretiens. */
function ligne(critere: CritereBandeauAnalyse, ids: readonly string[], univers: readonly ElementNommeBandeau[]): LigneBandeauAnalyse {
  const total = univers.length
  const tous = univers.every((element) => ids.includes(element.id))
  const pastilles = tous ? [] : nomsChoisis(ids, univers)
  const libelle = LIBELLES[critere]
  return {
    critere,
    libelle,
    pastilles,
    texte: tous ? `Tous (${total})` : 'Aucun',
    parDefaut: tous,
    bilan: tous ? `tous (${total})` : `${pastilles.length} sur ${total}`,
    libelleEffacer: `Reprendre tous les ${libelle.toLowerCase()}`,
  }
}

/** Résume la sélection des analyses croisées, une ligne par critère de la colonne de gauche. */
export function lignesBandeauAnalyse(
  selection: Record<CritereBandeauAnalyse, readonly string[]>,
  contexte: ContexteBandeauAnalyse,
  criteres: readonly CritereBandeauAnalyse[],
): LigneBandeauAnalyse[] {
  return criteres.map((critere) => ligne(critere, selection[critere], contexte[critere]))
}
