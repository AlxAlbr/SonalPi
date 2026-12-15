import { estOrpheline, type Annotation } from '../../shared/entretien/annotation'

/**
 *  Passage déjà traité (codé, commenté, pseudonymisé) qui contient la position.
 *  Quand plusieurs s'emboîtent, c'est le plus large : un nouveau traitement
 *  appliqué sans sélection porte ainsi sur tout le passage, pas sur un morceau.
 *  Les codages d'un thème masqué sont ignorés, puisqu'ils ne se voient pas.
 */
export function passageTraite(
  annotations: Annotation[],
  pos: number,
  estCodeActif: (code: string) => boolean = () => true,
): { from: number; to: number } | null {
  let large: Annotation | null = null
  for (const a of annotations) {
    if (estOrpheline(a) || a.from > pos || pos >= a.to) continue
    if (a.type === 'codage' && !estCodeActif(a.code ?? '')) continue
    if (!large || a.to - a.from > large.to - large.from) large = a
  }
  return large && { from: large.from, to: large.to }
}
