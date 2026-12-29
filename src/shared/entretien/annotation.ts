export type AnnotationType = 'codage' | 'anon' | 'commentaire'

export interface Annotation {
  id: string
  type: AnnotationType
  /** Positions dans la transcription, ajustées à chaque modification du texte.
   *  Elles sont enregistrées dans le fichier de l’entretien. */
  from: number
  to: number
  auteur: string
  code?: string
  regle?: string
  /** Choix propre à cette occurrence, même si elle est liée à une règle du corpus.
   *  Une exception peut conserver le dernier pseudonyme choisi. */
  pseudo?: string
  etat?: 'anonymise' | 'exception'
  texte?: string
}

/** Une annotation dont la plage a disparu reste disponible pour la relecture. */
export function estOrpheline(a: Annotation): boolean {
  return a.from >= a.to
}
