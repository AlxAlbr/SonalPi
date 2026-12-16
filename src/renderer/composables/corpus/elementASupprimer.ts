/** Un thème, une variable ou une modalité en attente de confirmation de suppression. */
export interface ElementASupprimer {
  id: string
  nom: string
  /** Usages dans l'entretien ouvert. */
  n: number
  /** Usages dans les autres entretiens. */
  autres: number
  /** Cas ou familles de cas qui s'en servent. */
  cas: number
  /** Raison de refus liée à l'entretien ouvert. */
  blocage: string | null
  /** Faux si l'élément doit être conservé. */
  possible: boolean
}
