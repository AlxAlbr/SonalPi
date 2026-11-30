import { describe, expect, test } from 'vitest'
import { basculerBrancheTheme, brancheTheme, etatCocheTheme } from '../src/shared/corpus/categories'

const themes = [
  { id: 'parent', parent: null },
  { id: 'enfant-a', parent: 'parent' },
  { id: 'petit-enfant', parent: 'enfant-a' },
  { id: 'enfant-b', parent: 'parent' },
  { id: 'autre', parent: null },
]

describe('cases à cocher d’une liste de thèmes', () => {
  test('une branche contient le thème et tous ses descendants', () => {
    expect(brancheTheme(themes, 'parent').sort()).toEqual(['enfant-a', 'enfant-b', 'parent', 'petit-enfant'])
    expect(brancheTheme(themes, 'autre')).toEqual(['autre'])
  })
  test('cocher puis décocher un parent agit sur toute la branche, sans toucher aux autres thèmes', () => {
    const coches = basculerBrancheTheme(themes, ['autre'], 'parent')
    expect([...coches].sort()).toEqual(['autre', 'enfant-a', 'enfant-b', 'parent', 'petit-enfant'])
    expect(basculerBrancheTheme(themes, coches, 'parent')).toEqual(['autre'])
  })
  test('une branche cochée en partie est signalée, puis se coche entièrement', () => {
    const partiel = ['parent', 'enfant-a', 'enfant-b']
    expect(etatCocheTheme(themes, partiel, 'parent')).toBe('partiel')
    expect(etatCocheTheme(themes, partiel, 'enfant-b')).toBe('coche')
    expect(etatCocheTheme(themes, partiel, 'autre')).toBe('vide')
    expect(basculerBrancheTheme(themes, partiel, 'parent')).toContain('petit-enfant')
  })
})
