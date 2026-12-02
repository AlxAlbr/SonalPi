// @vitest-environment happy-dom
import { beforeEach, expect, test } from 'vitest'
import {
  MAX_ONGLETS, MIN_ONGLETS, ONGLETS_PAR_DEFAUT, basculerOnglet, deplacerOngletAffiche,
  normaliserOnglets, ongletsAffiches, reinitialiserOnglets,
} from '../src/renderer/composables/entretien/ongletsEntretien'

beforeEach(() => reinitialiserOnglets())

test('le choix des onglets garde l’ordre de l’utilisateur et reste entre les limites', () => {
  expect(MIN_ONGLETS).toBe(2)
  expect(MAX_ONGLETS).toBe(4)
  expect(normaliserOnglets(['commentaires', 'locuteurs'])).toEqual(['commentaires', 'locuteurs'])
  expect(normaliserOnglets(['themes', 'themes', 'inconnu', 'anon'])).toEqual(['themes', 'anon'])
  // Trop peu d'onglets, ou une valeur illisible : retour aux onglets par défaut.
  for (const choix of [['themes'], [], 'themes', null, undefined]) {
    expect(normaliserOnglets(choix)).toEqual(ONGLETS_PAR_DEFAUT)
  }
})

test('masquer, afficher et réordonner respectent les limites de 2 à 4 onglets', () => {
  basculerOnglet('anon')
  basculerOnglet('commentaires')
  expect(ongletsAffiches.value).toEqual(['locuteurs', 'themes'])
  // Deux onglets restent toujours affichés.
  basculerOnglet('themes')
  expect(ongletsAffiches.value).toEqual(['locuteurs', 'themes'])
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
  reinitialiserOnglets()
  expect(ongletsAffiches.value).toEqual(ONGLETS_PAR_DEFAUT)
})
