import type { EditorView } from '@tiptap/pm/view'

/** Une carte de commentaire et la position du passage qu'elle commente. */
export interface CarteAPlacer {
  carte: HTMLElement
  passage: number
}

/** Petit débord admis sous la dernière ligne (px) : il ne dépasse pas l'interligne. */
const DEBORD = 4

/**
 *  Descend chaque carte à hauteur de son passage, sans dépasser le bas du texte du tour :
 *  près de la fin, la carte remonte pour rester à droite du texte.
 *  Un tour plus court que ses cartes les garde depuis sa première ligne.
 *
 *  Les cartes flottent depuis le début du tour. Chacune raccourcit les lignes voisines,
 *  ce qui peut décaler les passages suivants : elles sont donc posées l'une après l'autre.
 */
export function placerCartes(view: EditorView, cartes: CarteAPlacer[]): void {
  // Cartes masquées (fenêtre étroite) ou éditeur absent de l'écran : rien à mesurer.
  if (!cartes.some(({ carte }) => carte.offsetHeight > 0)) return

  // La hauteur du texte varie pendant les mesures : la bloquer évite de faire bouger le défilement.
  view.dom.style.minHeight = `${view.dom.offsetHeight}px`
  for (const { carte } of cartes) carte.style.removeProperty('--descente')

  const parTour = new Map<HTMLElement, CarteAPlacer[]>()
  for (const c of cartes) {
    const tour = c.carte.parentElement
    if (tour) parTour.set(tour, [...(parTour.get(tour) ?? []), c])
  }
  const tours = [...parTour].map(([tour, liste]) => {
    const haut = tour.getBoundingClientRect().top
    const rects = liste.map(({ carte }) => carte.getBoundingClientRect())
    return {
      tour,
      liste,
      // Place des cartes empilées en haut du tour, avant toute descente.
      hauts: rects.map((r) => r.top - haut),
      bas: rects[rects.length - 1].bottom - haut,
      descentes: [] as number[],
    }
  })
  for (const { carte } of cartes) carte.style.display = 'none'

  // Toutes les mesures d'une étape précèdent ses changements : la page n'est recalculée qu'une fois.
  const etapes = Math.max(...tours.map((t) => t.liste.length))
  for (let i = 0; i < etapes; i++) {
    const concernes = tours.filter((t) => i < t.liste.length)
    for (const t of concernes) {
      const passage = view.coordsAtPos(t.liste[i].passage, 1).top - t.tour.getBoundingClientRect().top
      t.descentes.push(Math.max(passage - t.hauts[i], t.descentes[i - 1] ?? 0))
    }
    for (const t of concernes) {
      t.liste[i].carte.style.display = ''
      appliquer(t.liste, t.descentes)
    }
  }

  const limites = tours.map((t) => {
    const fin = view.state.doc.resolve(t.liste[0].passage).end()
    return view.coordsAtPos(fin, -1).bottom + DEBORD - t.tour.getBoundingClientRect().top
  })
  tours.forEach((t, i) => {
    const maximum = Math.max(0, limites[i] - t.bas)
    appliquer(t.liste, t.descentes.map((d) => Math.min(d, maximum)))
  })
  view.dom.style.minHeight = ''
}

/** Les cartes d'un tour se suivent : chacune n'ajoute que sa descente propre. */
function appliquer(liste: CarteAPlacer[], descentes: number[]): void {
  descentes.forEach((d, i) => {
    liste[i].carte.style.setProperty('--descente', `${d - (descentes[i - 1] ?? 0)}px`)
  })
}
