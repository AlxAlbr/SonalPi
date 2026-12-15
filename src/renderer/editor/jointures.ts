import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/** Jointure survolée : ses deux codages et l'écart qui les sépare. */
type Survol = { cle: string; de: number; a: number } | null

export const jointuresPluginKey = new PluginKey<Survol>('sonal-jointures')

/** Délai avant de masquer la proposition, le temps d'amener la souris jusqu'au bouton. */
const DELAI_MASQUAGE = 250

/** Icône « arrows-in-line-horizontal » de Phosphor (https://phosphoricons.com), licence MIT. */
const ICONE_FUSION =
  '<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M136,40V216a8,8,0,0,1-16,0V40a8,8,0,0,1,16,0Z' +
  'M69.66,90.34a8,8,0,0,0-11.32,11.32L76.69,120H16a8,8,0,0,0,0,16H76.69L58.34,154.34a8,8,0,0,0,11.32,11.32l32-32a8,8,0,0,0,0-11.32Z' +
  'M240,120H179.31l18.35-18.34a8,8,0,0,0-11.32-11.32l-32,32a8,8,0,0,0,0,11.32l32,32a8,8,0,0,0,11.32-11.32L179.31,136H240a8,8,0,0,0,0-16Z"/></svg>'

/** Au survol de la jointure entre deux passages proches d'un même thème,
 *  l'éclaire en entier et propose un bouton pour les réunir en un seul codage.
 *  Une jointure peut être découpée en plusieurs morceaux par d'autres marquages :
 *  la proposition reste la même, quel que soit le morceau survolé. */
export function pluginJointures(fusionner: (idAvant: string, idApres: string) => void): Plugin<Survol> {
  return new Plugin<Survol>({
    key: jointuresPluginKey,
    state: {
      init: () => null,
      apply(tr, survol) {
        const meta = tr.getMeta(jointuresPluginKey)
        if (meta !== undefined) return meta as Survol
        // Le texte a bougé : la proposition affichée ne correspond plus.
        return tr.docChanged ? null : survol
      },
    },
    props: {
      decorations(state) {
        const survol = jointuresPluginKey.getState(state)
        if (!survol) return DecorationSet.empty
        return DecorationSet.create(state.doc, [Decoration.inline(survol.de, survol.a, { class: 'jointure-survolee' })])
      },
    },
    view(view) {
      const doc = view.dom.ownerDocument
      const bulle = doc.createElement('div')
      bulle.className = 'proposition-fusion'
      bulle.hidden = true
      doc.body.appendChild(bulle)
      let minuterie: ReturnType<typeof setTimeout> | null = null

      const survolCourant = () => jointuresPluginKey.getState(view.state)
      const annulerMasquage = () => {
        if (minuterie) clearTimeout(minuterie)
        minuterie = null
      }
      const masquer = () => {
        annulerMasquage()
        bulle.hidden = true
        if (survolCourant() && !view.isDestroyed) view.dispatch(view.state.tr.setMeta(jointuresPluginKey, null))
      }
      const masquerBientot = () => {
        annulerMasquage()
        minuterie = setTimeout(masquer, DELAI_MASQUAGE)
      }

      /** Remplit la bulle : une proposition par thème dont la jointure passe sous la souris. */
      const remplir = (jointures: HTMLElement[]) => {
        bulle.replaceChildren(...jointures.map((j) => {
          const [idAvant, idApres] = (j.dataset.jointure ?? '').split(' ')
          const theme = j.dataset.theme ?? ''
          const bouton = doc.createElement('button')
          bouton.type = 'button'
          bouton.title = `Réunir les deux passages codés « ${theme} » en un seul`
          bouton.innerHTML = ICONE_FUSION
          bouton.append(`Fusionner « ${theme} »`)
          // Même pastille que dans la liste des thèmes.
          const pastille = doc.createElement('span')
          pastille.className = 'gabarit-pastille'
          pastille.style.background = j.dataset.couleur ?? ''
          bouton.append(pastille)
          // Garde la sélection du texte intacte.
          bouton.addEventListener('mousedown', (e) => e.preventDefault())
          bouton.addEventListener('click', () => {
            masquer()
            fusionner(idAvant, idApres)
          })
          return bouton
        }))
      }

      /** Place la bulle au-dessus du début de la jointure, sans déborder de la fenêtre. */
      const placer = (de: number, a: number) => {
        const debut = view.coordsAtPos(de, 1)
        const fin = view.coordsAtPos(a, -1)
        const surUneLigne = Math.abs(debut.top - fin.top) < 2
        const milieu = surUneLigne ? (debut.left + fin.right) / 2 : debut.left
        bulle.style.top = `${debut.top}px`
        bulle.hidden = false
        const demiLargeur = bulle.offsetWidth / 2
        const largeurFenetre = doc.documentElement.clientWidth
        bulle.style.left = `${Math.min(Math.max(milieu, demiLargeur + 4), largeurFenetre - demiLargeur - 4)}px`
      }

      const survoler = (event: MouseEvent) => {
        if (!view.editable) return
        const jointures: HTMLElement[] = []
        let el = event.target instanceof Element ? event.target.closest<HTMLElement>('.jointure-codage') : null
        while (el && view.dom.contains(el)) {
          jointures.push(el)
          el = el.parentElement?.closest<HTMLElement>('.jointure-codage') ?? null
        }
        if (!jointures.length) {
          if (!bulle.hidden) masquerBientot()
          return
        }
        annulerMasquage()
        const cle = jointures.map((j) => j.dataset.jointure).join('|')
        if (survolCourant()?.cle === cle && !bulle.hidden) return
        const de = Math.min(...jointures.map((j) => Number(j.dataset.de)))
        const a = Math.max(...jointures.map((j) => Number(j.dataset.a)))
        remplir(jointures)
        view.dispatch(view.state.tr.setMeta(jointuresPluginKey, { cle, de, a }))
        placer(de, a)
      }

      view.dom.addEventListener('mouseover', survoler)
      view.dom.addEventListener('mouseleave', masquerBientot)
      bulle.addEventListener('mouseenter', annulerMasquage)
      bulle.addEventListener('mouseleave', masquerBientot)
      doc.addEventListener('scroll', masquer, true)

      return {
        update() {
          if (!survolCourant() && !bulle.hidden) {
            annulerMasquage()
            bulle.hidden = true
          }
        },
        destroy() {
          annulerMasquage()
          view.dom.removeEventListener('mouseover', survoler)
          view.dom.removeEventListener('mouseleave', masquerBientot)
          doc.removeEventListener('scroll', masquer, true)
          bulle.remove()
        },
      }
    },
  })
}
