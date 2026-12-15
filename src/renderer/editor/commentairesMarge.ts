import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { estOrpheline } from '../../shared/entretien/annotation'
import type { Annotation } from '../../shared/entretien/annotation'
import type { Entretien } from '../../shared/entretien/entretien'
import { decorationsPluginKey } from './decorations'

export const commentairesPluginKey = new PluginKey('sonal-commentaires-marge')

/**
 *  Marge des commentaires : chaque commentaire a UNE carte, même s'il couvre
 *  plusieurs tours de parole. Elle est insérée au début du passage commenté et
 *  flotte à droite du texte (voir editeur.css) : elle s'affiche donc à sa hauteur,
 *  et les cartes proches s'empilent sans se recouvrir.
 *
 *  Le survol d’une plage repère sa carte par une méta de transaction.
 *  Le survol inverse reste un simple style CSS.
 *  Reconstruire la carte sous la souris empêcherait son clic d’ouvrir l’édition.
 *
 *  Le clic sur une carte ouvre l'édition (callback `editer`, branché par la
 *  couche Vue). Les cartes sont `contenteditable=false` : jamais de curseur
 *  dans un widget ProseMirror.
 */

/** Commentaires visibles d'un entretien (les orphelines ne s'affichent pas). */
function commentairesVisibles(entretien: Entretien): Annotation[] {
  return entretien.annotations.filter((a) => a.type === 'commentaire' && !estOrpheline(a))
}

/** Carte d'un commentaire : auteur + extrait ;
 *  clic = éditer, survol = surligner la plage dans le texte (via la méta, pas le DOM direct).
 *  Exportée pour être testable headless. */
export function construireCarteCommentaire(
  a: Pick<Annotation, 'id' | 'auteur' | 'texte'>,
  editer: (id: string) => void,
  survolee: boolean,
): HTMLElement {
  const carte = document.createElement('div')
  carte.className = 'carte-commentaire' + (survolee ? ' survol' : '')
  carte.dataset.commentaireId = a.id
  carte.contentEditable = 'false'
  const qui = document.createElement('span')
  qui.className = 'carte-auteur'
  qui.textContent = a.auteur || 'Sans auteur'
  const quoi = document.createElement('div')
  quoi.className = 'carte-texte'
  quoi.textContent = a.texte ?? ''
  carte.title = `${a.auteur || 'Sans auteur'} : ${a.texte ?? ''}`
  carte.appendChild(qui)
  carte.appendChild(quoi)
  // Mousedown avalé : le clic sur une carte ne doit ni déplacer le curseur,
  // ni déclencher le seek audio du clic-texte.
  carte.addEventListener('mousedown', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  carte.addEventListener('click', (e) => {
    e.stopPropagation()
    editer(a.id)
  })
  return carte
}

/** Début du texte commenté. Une sélection partie de la toute fin d'un paragraphe
 *  ne commente rien dans celui-ci : sa carte va au paragraphe suivant. */
function debutPassage(state: EditorState, a: Annotation): number {
  if (a.from > state.doc.content.size) return a.from
  const $from = state.doc.resolve(a.from)
  if (!$from.parent.isTextblock || $from.parentOffset < $from.parent.content.size) return a.from
  const suivant = $from.after() + 1
  return suivant < a.to ? suivant : a.from
}

interface EtatMarge {
  decos: DecorationSet
  /** Ids de commentaires actuellement survolés (souris sur carte ou plage). */
  survol: string[]
}

function construire(
  state: EditorState,
  entretien: Entretien,
  editer: (id: string) => void,
  surSurvol: (ids: string[]) => void,
  survol: string[],
): DecorationSet {
  const commentaires = commentairesVisibles(entretien)
  if (commentaires.length === 0) return DecorationSet.empty

  const survolSet = new Set(survol)
  const decos: Decoration[] = []

  // Plages surlignées au survol (décorations INLINE : PM gère son propre DOM).
  for (const a of commentaires) {
    if (!survolSet.has(a.id)) continue
    decos.push(Decoration.inline(a.from, a.to, { class: 'survol-commentaire' }))
  }

  // Empilement par position dans le texte, pas par ordre d'édition :
  // modifier un commentaire ancien ne déplace pas sa carte.
  for (const a of [...commentaires].sort((x, y) => x.from - y.from || x.to - y.to)) {
    const survolee = survolSet.has(a.id)
    decos.push(
      Decoration.widget(debutPassage(state, a), () => construireCarteCommentaire(a, editer, survolee), {
        // Après le nom du locuteur, qui occupe la même position en début de tour.
        side: -0.5,
        // Une modification comme un survol doivent redessiner la carte.
        key: `c:${a.id}:${a.auteur}:${a.texte}:${survolee ? 1 : 0}`,
      }),
    )
  }
  return DecorationSet.create(state.doc, decos)
}

/**
 *  Plugin de la marge. Se reconstruit quand le doc change OU qu'un « refresh »
 *  passe (le sien ou celui des décorations : toute mutation du modèle — poser,
 *  éditer, supprimer un commentaire — repasse par rafraichirDecorations) OU que
 *  l'état de survol change.
 */
export function pluginCommentairesMarge(entretien: Entretien, editer: (id: string) => void): Plugin {
  /** Survol → méta (PM reste maître du DOM ; cf. note d'en-tête). Dédoublonné :
   *  ne pas re-dispatcher pour le même état (sinon boucle de redraws). */
  let survolCourant: string[] = []
  function surSurvol(ids: string[], view?: EditorView) {
    if (view) {
      const actuel = survolCourant.join(',')
      const demande = [...ids].sort().join(',')
      if (actuel === demande) return
      view.dispatch(view.state.tr.setMeta(commentairesPluginKey, ids))
    }
  }
  return new Plugin({
    key: commentairesPluginKey,
    state: {
      init: (_config, state): EtatMarge => ({
        decos: construire(state, entretien, editer, surSurvol, []),
        survol: [],
      }),
      apply(tr, value, _old, newState) {
        let survol = value.survol
        const meta = tr.getMeta(commentairesPluginKey)
        if (Array.isArray(meta)) survol = meta
        survolCourant = survol
        if (
          tr.docChanged ||
          Array.isArray(meta) ||
          tr.getMeta(decorationsPluginKey) === 'refresh'
        ) {
          return {
            decos: construire(newState, entretien, editer, surSurvol, survol),
            survol,
          }
        }
        return { decos: value.decos.map(tr.mapping, tr.doc), survol }
      },
    },
    props: {
      decorations(state) {
        return this.getState(state)?.decos ?? DecorationSet.empty
      },
      handleDOMEvents: {
        // Sens TEXTE → CARTE : le curseur entre sur un segment annoté,
        // on surligne les cartes des commentaires qui le couvrent (via méta).
        mouseover(view, event) {
          const cible = event.target as HTMLElement | null
          const ids = cible?.closest?.('[data-annot-ids]')?.getAttribute('data-annot-ids')
          const commentaires = (ids ?? '')
            .split(' ')
            .filter((id) =>
              entretien.annotations.some((a) => a.id === id && a.type === 'commentaire'),
            )
            .sort()
          surSurvol(commentaires, view)
          return false // non consommé : le survol reste un geste passif
        },
      },
    },
  })
}
