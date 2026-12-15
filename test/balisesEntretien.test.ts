// @vitest-environment happy-dom
import { beforeEach, expect, test } from 'vitest'
import {
  BALISES_PAR_DEFAUT, ajouterBalise, balises, formaterBalise, reinitialiserBalises, retirerBalise, texteBalise,
} from '../src/renderer/composables/entretien/balisesEntretien'

beforeEach(() => reinitialiserBalises())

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

test('les balises s’ajoutent sans doublon, et toutes peuvent être retirées puis rétablies', () => {
  expect(balises.value).toEqual(BALISES_PAR_DEFAUT)
  expect(ajouterBalise('bruit')).toBe('[bruit]')
  ajouterBalise('[BRUIT]')
  ajouterBalise('rire')
  expect(balises.value).toEqual([...BALISES_PAR_DEFAUT, '[bruit]'])
  expect(ajouterBalise('')).toBeNull()
  // Les balises d'origine se retirent comme les autres.
  retirerBalise('[rire]')
  retirerBalise('[bruit]')
  expect(balises.value).not.toContain('[rire]')
  expect(balises.value).toHaveLength(BALISES_PAR_DEFAUT.length - 1)
  reinitialiserBalises()
  expect(balises.value).toEqual(BALISES_PAR_DEFAUT)
})
