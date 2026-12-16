import type { Editor } from '@tiptap/core'
import { reperagePluginKey } from './reperage'

/** Sélectionne un passage, le signale et l'amène au milieu de l'écran. */
export function montrerPassage(editeur: Editor, { from, to }: { from: number; to: number }): void {
  editeur.commands.setTextSelection({ from, to })
  editeur.view.dispatch(editeur.state.tr.setMeta(reperagePluginKey, { de: from, a: to }))
  const dom = editeur.view.domAtPos(from).node
  const element = dom instanceof HTMLElement ? dom : dom.parentElement
  element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
