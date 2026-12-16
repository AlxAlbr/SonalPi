// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { Editor, Extension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { BlocAttributs } from '../src/renderer/editor/schema'
import { pluginRemap } from '../src/renderer/editor/remap'
import { pluginCommentairesMarge } from '../src/renderer/editor/commentairesMarge'
import { ajouterCommentaire, type Entretien } from '../src/shared/entretien/entretien'

let editor: Editor | null = null
afterEach(() => {
  editor?.destroy()
  editor = null
})

function ouvrir(content: string, commentaires: Array<{ from: number; to: number; texte: string }>): Editor {
  const entretien: Entretien = { annotations: [], ancres: [], reperesPassages: [] }
  let n = 0
  for (const c of commentaires) ajouterCommentaire(entretien, { ...c, auteur: 'K' }, () => `c${++n}`)
  const Marge = Extension.create({
    name: 'margeTest',
    addProseMirrorPlugins: () => [pluginRemap(entretien), pluginCommentairesMarge(entretien, () => {})],
  })
  editor = new Editor({ content, extensions: [StarterKit, BlocAttributs, Marge] })
  return editor
}
const cartes = (ed: Editor) => [...ed.view.dom.querySelectorAll<HTMLElement>('.carte-commentaire')]
/** Texte du paragraphe placé avant la carte, sans celui des autres cartes. */
function texteAvant(carte: HTMLElement): string {
  let texte = ''
  for (let n = carte.previousSibling; n; n = n.previousSibling) {
    if (!(n instanceof HTMLElement && n.classList.contains('carte-commentaire'))) texte = (n.textContent ?? '') + texte
  }
  return texte
}

describe('cartes des commentaires', () => {
  test('la carte est insérée en tête du tour, avant tout le texte', () => {
    const ed = ouvrir('<p>un deux trois</p>', [{ from: 4, to: 8, texte: 'note' }])
    expect(cartes(ed)).toHaveLength(1)
    expect(texteAvant(cartes(ed)[0])).toBe('')
    expect(cartes(ed)[0].parentElement!.classList.contains('tour-commente')).toBe(true)
  })

  test('un commentaire sur plusieurs tours n’a qu’une carte', () => {
    // Blocs : « un deux » [1, 8], « trois » [10, 15], « quatre » [17, 23].
    const ed = ouvrir('<p data-loc="1">un deux</p><p data-loc="2">trois</p><p data-loc="1">quatre</p>',
      [{ from: 4, to: 20, texte: 'note' }])
    expect(cartes(ed)).toHaveLength(1)
    expect(cartes(ed)[0].closest('p')!.textContent).toContain('un ')
  })

  test('une sélection partie de la fin d’un paragraphe place la carte au suivant', () => {
    const ed = ouvrir('<p>un deux</p><p>trois</p>', [{ from: 8, to: 15, texte: 'note' }])
    expect(cartes(ed)[0].closest('p')!.textContent).toContain('trois')
  })

  test('les cartes suivent l’ordre du texte, quel que soit l’ordre de création', () => {
    const ed = ouvrir('<p>un deux trois</p>', [
      { from: 9, to: 14, texte: 'second' },
      { from: 1, to: 3, texte: 'premier' },
    ])
    expect(cartes(ed).map((c) => c.querySelector('.carte-texte')!.textContent)).toEqual(['premier', 'second'])
  })
})
