/** Choix d'affichage du texte d'un entretien, proposés dans le volet de droite et dans le menu. */

/** Limites de la taille du texte, en pourcentage de la taille normale. */
export const TAILLE_MIN = 80
export const TAILLE_MAX = 200

export const INTERLIGNES = [
  { id: 'serre', libelle: 'Serré', valeur: 1.5 },
  { id: 'normal', libelle: 'Normal', valeur: 1.9 },
  { id: 'aere', libelle: 'Aéré', valeur: 2.4 },
] as const
export type Interligne = (typeof INTERLIGNES)[number]['id']
