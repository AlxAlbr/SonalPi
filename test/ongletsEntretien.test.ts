// @vitest-environment happy-dom
import { beforeEach, expect, test } from 'vitest'
import {
  MAX_ONGLETS, ONGLETS_PAR_DEFAUT, basculerOnglet, deplacerOngletAffiche,
  normaliserOnglets, ongletsAffiches, reinitialiserOnglets,
} from '../src/renderer/composables/entretien/ongletsEntretien'

beforeEach(() => reinitialiserOnglets())

test('le choix des onglets garde l’ordre de l’utilisateur et reste dans la limite', () => {
  expect(MAX_ONGLETS).toBe(4)
  expect(normaliserOnglets(['commentaires', 'locuteurs'])).toEqual(['commentaires', 'locuteurs'])
  expect(normaliserOnglets(['themes', 'themes', 'inconnu', 'anon'])).toEqual(['themes', 'anon'])
  // Un seul onglet, ou aucun, est un choix valable.
  expect(normaliserOnglets(['themes'])).toEqual(['themes'])
  expect(normaliserOnglets([])).toEqual([])
  // Une valeur illisible, trop longue ou faite d'onglets inconnus : retour aux onglets par défaut.
  for (const choix of [['inconnu'], ['locuteurs', 'anon', 'themes', 'commentaires', 'balises'], 'themes', null, undefined]) {
    expect(normaliserOnglets(choix)).toEqual(ONGLETS_PAR_DEFAUT)
  }
})

test('masquer, afficher et réordonner respectent la limite de 4 onglets', () => {
  basculerOnglet('anon')
  basculerOnglet('commentaires')
  expect(ongletsAffiches.value).toEqual(['locuteurs', 'themes'])
  // Tous les onglets peuvent être masqués.
  basculerOnglet('themes')
  basculerOnglet('locuteurs')
  expect(ongletsAffiches.value).toEqual([])
  basculerOnglet('locuteurs')
  basculerOnglet('themes')
  // Un onglet ajouté se place en dernier.
  basculerOnglet('anon')
  expect(ongletsAffiches.value).toEqual(['locuteurs', 'themes', 'anon'])
  deplacerOngletAffiche('anon', -1)
  expect(ongletsAffiches.value).toEqual(['locuteurs', 'anon', 'themes'])
  // Les extrémités ne bougent pas.
  deplacerOngletAffiche('locuteurs', -1)
  deplacerOngletAffiche('themes', 1)
  expect(ongletsAffiches.value).toEqual(['locuteurs', 'anon', 'themes'])
  basculerOnglet('commentaires')
  expect(ongletsAffiches.value).toHaveLength(MAX_ONGLETS)
  basculerOnglet('balises')
  expect(ongletsAffiches.value).toHaveLength(MAX_ONGLETS)
  reinitialiserOnglets()
  expect(ongletsAffiches.value).toEqual(ONGLETS_PAR_DEFAUT)
})
