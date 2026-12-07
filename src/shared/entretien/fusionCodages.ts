import { estOrpheline, type Annotation } from './annotation'
import { retirerAnnotation, type Entretien } from './entretien'

/** Écart maximal, en caractères, espaces compris, entre deux passages d'un même thème pour proposer de les fusionner. */
export const ECART_MAX_JOINTURE = 5

/** Texte du document entre deux positions, un saut de ligne marquant chaque changement de paragraphe. */
export type TexteEntre = (from: number, to: number) => string

/** Vrai quand deux passages se touchent ou ne sont séparés que par de la ponctuation, sans aucun espace. */
export function sontColles(ecart: string): boolean {
  return /^\p{P}*$/u.test(ecart)
}

/** Vrai quand l'écart est assez court pour proposer une fusion, sans changer de paragraphe. */
export function estJointureProche(ecart: string): boolean {
  return ecart.length > 0 && ecart.length <= ECART_MAX_JOINTURE && !ecart.includes('\n')
}

/** Codages du thème `code` qui chevauchent la plage ou y sont collés, de proche en proche.
 *  Renvoie la plage élargie qui les couvre tous, et les codages absorbés. */
export function plageFusionnee(
  entretien: Entretien,
  plage: { from: number; to: number },
  code: string,
  texteEntre: TexteEntre,
): { from: number; to: number; absorbes: Annotation[] } {
  let { from, to } = plage
  const candidats = entretien.annotations.filter(
    (a) => a.type === 'codage' && a.code === code && !estOrpheline(a),
  )
  const absorbes = new Set<Annotation>()
  let elargie = true
  while (elargie) {
    elargie = false
    for (const a of candidats) {
      if (absorbes.has(a)) continue
      const touche =
        (a.from < to && a.to > from) ||
        (a.to <= from && sontColles(texteEntre(a.to, from))) ||
        (a.from >= to && sontColles(texteEntre(to, a.from)))
      if (!touche) continue
      absorbes.add(a)
      if (a.from < from || a.to > to) elargie = true
      from = Math.min(from, a.from)
      to = Math.max(to, a.to)
    }
  }
  return { from, to, absorbes: [...absorbes] }
}

/** Remplace les codages absorbés par un seul codage couvrant [from, to[.
 *  Renvoie le nouveau codage ; les absorbés sont retirés du modèle. */
export function remplacerParFusion(
  entretien: Entretien,
  args: { from: number; to: number; code: string; auteur: string; absorbes: Annotation[] },
  genId: () => string,
): Annotation {
  for (const a of args.absorbes) retirerAnnotation(entretien, a.id)
  const fusion: Annotation = {
    id: genId(),
    type: 'codage',
    from: args.from,
    to: args.to,
    auteur: args.auteur,
    code: args.code,
  }
  entretien.annotations.push(fusion)
  return fusion
}

/** Paires de passages voisins d'un même thème, séparés par un écart assez court pour proposer leur fusion. */
export function jointuresProches(
  codages: Annotation[],
  texteEntre: TexteEntre,
): { avant: Annotation; apres: Annotation }[] {
  const parCode = new Map<string, Annotation[]>()
  for (const a of codages) {
    if (a.type !== 'codage' || !a.code || estOrpheline(a)) continue
    if (!parCode.has(a.code)) parCode.set(a.code, [])
    parCode.get(a.code)!.push(a)
  }
  const jointures: { avant: Annotation; apres: Annotation }[] = []
  for (const liste of parCode.values()) {
    liste.sort((x, y) => x.from - y.from || y.to - x.to)
    // Le passage qui va le plus loin jusqu'ici : c'est lui le voisin du suivant.
    let precedent = liste[0]
    for (const a of liste.slice(1)) {
      if (a.from > precedent.to && estJointureProche(texteEntre(precedent.to, a.from))) {
        jointures.push({ avant: precedent, apres: a })
      }
      if (a.to > precedent.to) precedent = a
    }
  }
  return jointures
}
