// @vitest-environment happy-dom
import { describe, test, expect, afterEach } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { avecPonctuation, snapToWord } from '../src/renderer/editor/snap'
import { BlocAttributs } from '../src/renderer/editor/schema'

let editor: Editor | null = null
afterEach(() => {
  editor?.destroy()
  editor = null
})
function ed(text: string): Editor {
  editor = new Editor({
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    extensions: [StarterKit, BlocAttributs],
  })
  return editor
}
function texteDe(from: number, to: number, editor: Editor): string {
  return editor.state.doc.textBetween(from, to, ' ')
}

describe('snapToWord — la sélection « mot + espace » ne doit pas avaler le mot suivant', () => {
  test('sélection « Thomas » + espace de fin → juste « Thomas » (pas « Bonjour »)', () => {
    const e = ed('Thomas Bonjour.')
    const sel = snapToWord(e.state, 1, 8)
    expect(texteDe(sel.from, sel.to, e)).toBe('Thomas')
  })
  test('sélection exacte du mot seul → « Thomas »', () => {
    const e = ed('Thomas Bonjour.')
    const sel = snapToWord(e.state, 1, 7)
    expect(texteDe(sel.from, sel.to, e)).toBe('Thomas')
  })
  test('sélection partielle « omas » (+espace) → tout « Thomas » (snap arrière) mais pas le suivant', () => {
    const e = ed('Thomas Bonjour.')
    const sel = snapToWord(e.state, 3, 8)
    expect(texteDe(sel.from, sel.to, e)).toBe('Thomas')
  })
  test('sélection de « Thomas Bonjour » + espace → les deux mots (pas « tout »)', () => {
    const e = ed('Thomas Bonjour tout.')
    const sel = snapToWord(e.state, 1, 15)
    expect(texteDe(sel.from, sel.to, e)).toBe('Thomas Bonjour')
  })
  test.each([
    ['Thomas Bonjour suite', ' Bonjour', 'Bonjour'],
    ['Thomas Bonjour suite', ' Bonjour ', 'Bonjour'],
    ['Thomas   Bonjour suite', '   Bonjour ', 'Bonjour'],
    ['Thomas, Bonjour suite', ', Bonjour ', 'Bonjour'],
    ['Thomas Bonjour suite', ' Bon', 'Bonjour'],
    ['Thomas Bonjour suite', ' Bonjour sui', 'Bonjour suite'],
  ])('dans « %s », sélectionner « %s » donne « %s »', (texte, selection, attendu) => {
    const e = ed(texte)
    const from = 1 + texte.indexOf(selection)
    const sel = snapToWord(e.state, from, from + selection.length)
    expect(texteDe(sel.from, sel.to, e)).toBe(attendu)
  })
  test.each([' ', '   ', ', '])('sélection de séparateurs seuls « %s » → aucun mot', (selection) => {
    const e = ed(`Thomas${selection}Bonjour`)
    const sel = snapToWord(e.state, 7, 7 + selection.length)
    expect(sel.from).toBe(sel.to)
  })
  test('curseur vide dans un mot → le mot entier', () => {
    const e = ed('Thomas Bonjour.')
    const sel = snapToWord(e.state, 4, 4)
    expect(texteDe(sel.from, sel.to, e)).toBe('Thomas')
  })
})

describe('avecPonctuation — un passage codé prend la ponctuation qui l’entoure', () => {
  test.each([
    ['collée', 'Il part. Elle reste.', 'part', 'part.'],
    ['séparée par une espace', 'Il part ? Elle reste.', 'part', 'part ?'],
    ['séparée par une espace insécable', 'Il part\u00a0! Elle reste.', 'part', 'part\u00a0!'],
    ['plusieurs signes', 'Il dit « je pars ! ». Puis rien.', 'je pars', '« je pars ! ».'],
    ['guillemets droits', 'Il dit "oui" puis "non" encore.', 'oui', '"oui"'],
    ['guillemet droit du mot suivant laissé', 'Il dit "non" encore.', 'dit', 'dit'],
    ['parenthèse du mot suivant laissée', 'Il part (vite) ce soir.', 'part', 'part'],
    ['point de la phrase précédente laissé', 'Il part. Elle reste là.', 'Elle', 'Elle'],
    ['aucune ponctuation', 'Il part demain.', 'part', 'part'],
  ])('%s', (_cas, texte, mots, attendu) => {
    const e = ed(texte)
    const from = texte.indexOf(mots) + 1
    const plage = avecPonctuation(e.state, { from, to: from + mots.length })
    expect(texteDe(plage.from, plage.to, e)).toBe(attendu)
  })
})
