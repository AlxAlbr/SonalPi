import { estOrpheline, type Annotation } from '../../shared/entretien/annotation'

/**
 *  Passage déjà traité (codé, commenté, pseudonymisé) qui contient la position.
 *  Quand plusieurs s'emboîtent, c'est le plus petit :
 *  pour viser le plus grand, il suffit de se placer là où il est seul.
 *  Les codages d'un thème masqué sont ignorés, puisqu'ils ne se voient pas.
 */
export function passageTraite(
  annotations: Annotation[],
  pos: number,
  estCodeActif: (code: string) => boolean = () => true,
): { from: number; to: number } | null {
  let petit: Annotation | null = null
  for (const a of annotations) {
    if (estOrpheline(a) || a.from > pos || pos >= a.to) continue
    if (a.type === 'codage' && !estCodeActif(a.code ?? '')) continue
    if (!petit || a.to - a.from < petit.to - petit.from) petit = a
  }
  return petit && { from: petit.from, to: petit.to }
}
