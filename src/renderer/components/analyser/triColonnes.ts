/** Tri d'un tableau par une colonne : 1 pour croissant, -1 pour décroissant. */
export interface TriColonne<C extends string> { colonne: C; sens: 1 | -1 }
export type OrdreTri = 'ascending' | 'descending' | 'none'

/** Comme dans un tableur : croissant au premier clic sur une colonne, puis le sens s'inverse à chaque clic. */
export function triSuivant<C extends string>(tri: TriColonne<C> | null, colonne: C): TriColonne<C> {
  return { colonne, sens: tri?.colonne === colonne && tri.sens === 1 ? -1 : 1 }
}

/** Ordre d'une colonne, tel que l'attend l'attribut `aria-sort` de son en-tête. */
export function ordreColonne<C extends string>(tri: TriColonne<C> | null, colonne: C): OrdreTri {
  if (tri?.colonne !== colonne) return 'none'
  return tri.sens === 1 ? 'ascending' : 'descending'
}
