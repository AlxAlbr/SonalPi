// @vitest-environment happy-dom
import { beforeEach, expect, test } from 'vitest'
import {
  BALISES_PAR_DEFAUT, ajouterBalise, balisesPersonnalisees, formaterBalise, retirerBalise, texteBalise,
} from '../src/renderer/composables/entretien/balisesEntretien'

beforeEach(() => { balisesPersonnalisees.value = [] })

test('une saisie devient une balise entre crochets, ou est refusée', () => {
  expect(formaterBalise('bruit de fond')).toBe('[bruit de fond]')
  expect(formaterBalise('  [rire]  ')).toBe('[rire]')
  expect(formaterBalise('')).toBeNull()
  expect(formaterBalise('[]')).toBeNull()
  expect(formaterBalise('a [b] c')).toBeNull()
  expect(formaterBalise('x'.repeat(41))).toBeNull()
})

test('la balise ne colle pas aux mots voisins mais ne double pas les espaces', () => {
  expect(texteBalise('[rire]', 'x', ' ')).toBe(' [rire]')
  expect(texteBalise('[rire]', ' ', 'm')).toBe('[rire] ')
  expect(texteBalise('[rire]', '', '')).toBe('[rire]')
  expect(texteBalise('[rire]', '\n', 'Oui')).toBe('[rire] ')
  expect(texteBalise('[rire]', 'x', '.')).toBe(' [rire]')
  expect(texteBalise('[rire]', '(', ')')).toBe('[rire]')
})

test('les balises ajoutées s’additionnent sans doublon avec celles d’origine, et se retirent', () => {
  expect(ajouterBalise('bruit')).toBe('[bruit]')
  ajouterBalise('[BRUIT]')
  ajouterBalise('rire')
  expect(balisesPersonnalisees.value).toEqual(['[bruit]'])
  expect(BALISES_PAR_DEFAUT).toContain('[rire]')
  expect(ajouterBalise('')).toBeNull()
  retirerBalise('[bruit]')
  expect(balisesPersonnalisees.value).toEqual([])
})
