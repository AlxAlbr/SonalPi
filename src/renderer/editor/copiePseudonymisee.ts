import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Node as NoeudPM } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { estOrpheline, type Annotation } from '../../shared/entretien/annotation'
import type { Entretien } from '../../shared/entretien/entretien'

export const copiePseudonymiseePluginKey = new PluginKey('sonal-copie-pseudonymisee')

/** Vrai quand l'éditeur montre le texte pseudonymisé (onglet Pseudonymisation fermé). */
export function affichagePseudonymise(view: EditorView): boolean {
  return view.dom.closest('.noms-pseudonymise') !== null
}

/** Texte de la plage tel qu'il est affiché en vue pseudonymisée :
 *  chaque occurrence anonymisée est remplacée par « [pseudo] ».
 *  Le nom réel n'est jamais repris, même quand la sélection ne couvre qu'une partie de l'occurrence. */
export function textePseudonymise(doc: NoeudPM, annotations: Annotation[], from: number, to: number): string {
  const occurrences = annotations
    .filter((a) => a.type === 'anon' && a.etat !== 'exception' && !estOrpheline(a) && a.to > from && a.from < to)
    // À début égal, la plus large d'abord : celles qu'elle contient sont alors ignorées.
    .sort((a, b) => a.from - b.from || b.to - a.to)
  let texte = ''
  let pos = from
  for (const occurrence of occurrences) {
    if (occurrence.to <= pos) continue
    if (occurrence.from > pos) texte += doc.textBetween(pos, occurrence.from, '\n')
    if (occurrence.pseudo) texte += `[${occurrence.pseudo}]`
    pos = Math.min(occurrence.to, to)
  }
  if (pos < to) texte += doc.textBetween(pos, to, '\n')
  return texte
}

/** Texte de la sélection courante, tel que l'utilisateur le voit. */
export function texteSelectionAffichee(view: EditorView, entretien: Entretien): string {
  const { from, to } = view.state.selection
  return affichagePseudonymise(view)
    ? textePseudonymise(view.state.doc, entretien.annotations, from, to)
    : view.state.doc.textBetween(from, to, '\n')
}

/** En vue pseudonymisée, copier donne les pseudos affichés plutôt que les noms réels. */
export function pluginCopiePseudonymisee(entretien: Entretien): Plugin {
  return new Plugin({
    key: copiePseudonymiseePluginKey,
    props: {
      handleDOMEvents: {
        copy(view, event) {
          if (view.state.selection.empty || !affichagePseudonymise(view) || !event.clipboardData) return false
          event.preventDefault()
          event.clipboardData.setData('text/plain', texteSelectionAffichee(view, entretien))
          return true
        },
      },
    },
  })
}
