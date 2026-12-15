import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

export const selectionAfficheePluginKey = new PluginKey('sonal-selection-affichee')

/** Vrai quand le navigateur montre une sélection non vide à l'intérieur de l'éditeur. */
function selectionVisibleDansEditeur(view: EditorView): boolean {
  const dom = view.dom.ownerDocument.getSelection()
  return !!dom && !dom.isCollapsed &&
    !!dom.anchorNode && view.dom.contains(dom.anchorNode) &&
    !!dom.focusNode && view.dom.contains(dom.focusNode)
}

/** Plage sélectionnée telle que l'utilisateur la voit, ou null.
 *  Quand le focus est ailleurs (bouton d'un panneau), l'éditeur garde sa dernière sélection en mémoire ;
 *  on ne la retient que si elle est encore surlignée à l'écran. */
export function selectionAffichee(view: EditorView): { from: number; to: number } | null {
  const { from, to, empty } = view.state.selection
  if (empty) return null
  if (view.hasFocus() || selectionVisibleDansEditeur(view)) return { from, to }
  return null
}

/** Réduit la sélection à un curseur en fin de plage, dans l'éditeur comme à l'écran. */
export function effacerSelection(view: EditorView): void {
  const { to, empty } = view.state.selection
  if (!empty) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, to)))
  const dom = view.dom.ownerDocument.getSelection()
  if (dom?.anchorNode && view.dom.contains(dom.anchorNode)) dom.collapseToEnd()
}

/** Vrai quand la surbrillance couvre exactement la plage que l'éditeur considère sélectionnée.
 *  Un redessin peut la réduire, par exemple au premier tour d'une sélection qui en couvre deux. */
function selectionDomConforme(view: EditorView, dom: Selection): boolean {
  if (!selectionVisibleDansEditeur(view)) return false
  try {
    const debut = view.posAtDOM(dom.anchorNode!, dom.anchorOffset)
    const fin = view.posAtDOM(dom.focusNode!, dom.focusOffset)
    const { from, to } = view.state.selection
    return Math.min(debut, fin) === from && Math.max(debut, fin) === to
  } catch {
    return false
  }
}

/** Garde la sélection surlignée quand l'éditeur est redessiné sans avoir le focus.
 *  Sans cela, coder un passage depuis le panneau des thèmes efface la surbrillance,
 *  alors que l'éditeur continue de considérer le passage comme sélectionné.
 *  Si l'utilisateur a entre-temps cliqué ou sélectionné ailleurs, on ne touche à rien. */
export function pluginSelectionAffichee(): Plugin {
  return new Plugin({
    key: selectionAfficheePluginKey,
    view(view) {
      const doc = view.dom.ownerDocument
      // Dernier état connu : une sélection non vide était visible dans l'éditeur.
      let affichee = false
      const suivre = () => {
        affichee = selectionVisibleDansEditeur(view)
      }
      doc.addEventListener('selectionchange', suivre)
      return {
        update(view) {
          if (!affichee || view.hasFocus() || view.state.selection.empty) return
          const dom = doc.getSelection()
          if (!dom || selectionDomConforme(view, dom)) return
          // Une sélection posée ailleurs dans la page appartient à l'utilisateur.
          if (dom.anchorNode?.isConnected && !view.dom.contains(dom.anchorNode)) return
          const actif = doc.activeElement
          if (actif instanceof HTMLInputElement || actif instanceof HTMLTextAreaElement) return
          const { anchor, head } = view.state.selection
          try {
            const debut = view.domAtPos(anchor)
            const fin = view.domAtPos(head)
            dom.setBaseAndExtent(debut.node, debut.offset, fin.node, fin.offset)
          } catch {
            affichee = false
          }
        },
        destroy() {
          doc.removeEventListener('selectionchange', suivre)
        },
      }
    },
  })
}
