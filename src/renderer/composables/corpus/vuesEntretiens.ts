/**
 *  Vues proposées quand un critère ou une recherche s'applique au corpus.
 *  « concernes » montre les mêmes cartes que « ensemble », sans les entretiens qui ne correspondent pas.
 */
export const VUES_ENTRETIENS = [
  { id: 'ensemble', libelle: 'Vue d’ensemble' },
  { id: 'concernes', libelle: 'Entretiens concernés' },
  { id: 'extraits', libelle: 'Extraits' },
] as const

export type VueEntretiens = typeof VUES_ENTRETIENS[number]['id']
