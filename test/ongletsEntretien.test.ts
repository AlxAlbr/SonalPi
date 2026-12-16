// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from 'vitest'
import {
  ONGLETS_PAR_DEFAUT, basculerOnglet, deplacerOngletAffiche,
  normaliserOnglets, ongletsAffiches, reinitialiserOnglets,
  afficherOutilVolet, cibleOutilVolet, consigneOutilVolet, lireOutilsVolet, normaliserOutilsVolet,
  outilsVoletAffiches, outilsVoletComplets,
} from '../src/renderer/composables/entretien/ongletsEntretien'

const stockage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (cle: string) => stockage.get(cle) ?? null,
  setItem: (cle: string, valeur: string) => { stockage.set(cle, valeur) },
})

beforeEach(() => {
  stockage.clear()
  reinitialiserOnglets()
})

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

test('au-dessus du texte : Cas et Recueils s’ajoutent à la demande, trois boutons au plus', () => {
  expect(outilsVoletAffiches.value).toEqual(['journal', 'notes', 'donnees'])
  expect(outilsVoletComplets.value).toBe(true)
  // Sans place libre, l'ajout est ignoré.
  afficherOutilVolet('cas', true)
  expect(outilsVoletAffiches.value).toEqual(['journal', 'notes', 'donnees'])

  afficherOutilVolet('journal', false)
  expect(outilsVoletComplets.value).toBe(false)
  afficherOutilVolet('recueils', true)
  expect(outilsVoletAffiches.value).toEqual(['notes', 'donnees', 'recueils'])
  expect(lireOutilsVolet()).toEqual(['notes', 'donnees', 'recueils'])

  // Le guidage passe par les réglages quand le bouton demandé est masqué.
  expect(cibleOutilVolet('notes')).toBe('[data-tour="onglet-notes"]')
  afficherOutilVolet('notes', false)
  expect(cibleOutilVolet('notes')).toBe('[data-tour="reglage-onglets"]')
  expect(consigneOutilVolet('notes')).toContain('Réglages de l’affichage')

  expect(normaliserOutilsVolet(['recueils', 'cas', 'inconnu', 'donnees', 'notes'])).toEqual(['notes', 'donnees', 'cas'])
  expect(normaliserOutilsVolet([])).toEqual([])
  expect(normaliserOutilsVolet('cas')).toEqual(['journal', 'notes', 'donnees'])
})

test('les boutons déjà masqués le restent, sans faire apparaître les nouveaux', () => {
  expect(lireOutilsVolet()).toEqual(['journal', 'notes', 'donnees'])
  localStorage.setItem('sonalpi.entretien.outilsVoletMasques', '["journal"]')
  expect(lireOutilsVolet()).toEqual(['notes', 'donnees'])
  localStorage.setItem('sonalpi.entretien.outilsVolet', '["cas"]')
  expect(lireOutilsVolet()).toEqual(['cas'])
  localStorage.setItem('sonalpi.entretien.outilsVolet', 'illisible')
  expect(lireOutilsVolet()).toEqual(['journal', 'notes', 'donnees'])
})
