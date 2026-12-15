// @vitest-environment happy-dom
import { beforeEach, expect, test } from 'vitest'
import {
  ONGLETS_PAR_DEFAUT, basculerOnglet, deplacerOngletAffiche,
  normaliserOnglets, ongletsAffiches, reinitialiserOnglets,
} from '../src/renderer/composables/entretien/ongletsEntretien'

beforeEach(() => reinitialiserOnglets())

test('le choix des onglets garde l’ordre de l’utilisateur', () => {
  expect(normaliserOnglets(['commentaires', 'locuteurs'])).toEqual(['commentaires', 'locuteurs'])
  expect(normaliserOnglets(['themes', 'themes', 'inconnu', 'anon'])).toEqual(['themes', 'anon'])
  // Un seul onglet, aucun, ou tous, sont des choix valables.
  expect(normaliserOnglets(['themes'])).toEqual(['themes'])
  expect(normaliserOnglets([])).toEqual([])
  const tous = ['balises', 'locuteurs', 'anon', 'themes', 'commentaires']
  expect(normaliserOnglets(tous)).toEqual(tous)
  // Une valeur illisible ou faite d'onglets inconnus : retour aux onglets par défaut.
  for (const choix of [['inconnu'], 'themes', null, undefined]) {
    expect(normaliserOnglets(choix)).toEqual(ONGLETS_PAR_DEFAUT)
  }
})

test('masquer, afficher et réordonner les onglets, sans limite de nombre', () => {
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
  basculerOnglet('balises')
  expect(ongletsAffiches.value).toEqual(['locuteurs', 'anon', 'themes', 'commentaires', 'balises'])
  reinitialiserOnglets()
  expect(ongletsAffiches.value).toEqual(ONGLETS_PAR_DEFAUT)
})
