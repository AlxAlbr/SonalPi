import { describe, expect, test } from 'vitest'
import { passageTraite } from '../src/renderer/editor/passageTraite'
import type { Annotation } from '../src/shared/entretien/annotation'

const annotations: Annotation[] = [
  { id: 'court', type: 'codage', code: 'a', from: 10, to: 15, auteur: 'moi' },
  { id: 'large', type: 'commentaire', texte: 'note', from: 5, to: 30, auteur: 'moi' },
  { id: 'masque', type: 'codage', code: 'inactif', from: 1, to: 50, auteur: 'moi' },
  { id: 'orphelin', type: 'codage', code: 'a', from: 40, to: 40, auteur: 'moi' },
]
const actif = (code: string) => code !== 'inactif'

describe('passageTraite', () => {
  test('rend le passage le plus petit qui contient la position', () => {
    expect(passageTraite(annotations, 12, actif)).toEqual({ from: 10, to: 15 })
  })
  test('rend le grand passage là où il est seul', () => {
    expect(passageTraite(annotations, 8, actif)).toEqual({ from: 5, to: 30 })
    expect(passageTraite(annotations, 15, actif)).toEqual({ from: 5, to: 30 })
  })
  test('le début fait partie du passage, la fin non', () => {
    expect(passageTraite(annotations, 5, actif)).toEqual({ from: 5, to: 30 })
    expect(passageTraite(annotations, 30, actif)).toBeNull()
  })
  test('ignore les thèmes masqués et les passages dont le texte a disparu', () => {
    expect(passageTraite(annotations, 40, actif)).toBeNull()
    expect(passageTraite(annotations, 40)).toEqual({ from: 1, to: 50 })
  })
})
