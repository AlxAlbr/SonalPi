// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { useOngletDroit } from '../src/renderer/composables/entretien/useOngletDroit'
import {
  ONGLETS_PAR_DEFAUT, basculerOnglet, deplacerOngletAffiche,
  normaliserOnglets, ongletsAffiches, reinitialiserOnglets,
  basculerOutilVolet, cibleOutilVolet, consigneOutilVolet, lireOutilsVolet, normaliserOutilsVolet,
  outilsVoletAffiches, deplacerOutilVolet, reinitialiserOutilsVolet, OUTILS_VOLET_PAR_DEFAUT,
} from '../src/renderer/composables/entretien/ongletsEntretien'

const stockage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (cle: string) => stockage.get(cle) ?? null,
  setItem: (cle: string, valeur: string) => { stockage.set(cle, valeur) },
})

beforeEach(() => {
  reinitialiserOnglets()
  reinitialiserOutilsVolet()
  stockage.clear()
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

test('à droite, les cinq onglets peuvent être ordonnés et masqués', () => {
  expect(outilsVoletAffiches.value).toEqual(['notes', 'donnees', 'recueils', 'journal'])
  basculerOutilVolet('cas')
  deplacerOutilVolet('cas', -1)
  expect(lireOutilsVolet()).toEqual(['notes', 'donnees', 'recueils', 'cas', 'journal'])

  // Le guidage passe par les réglages quand le bouton demandé est masqué.
  expect(cibleOutilVolet('notes')).toBe('[data-tour="onglet-notes"]')
  for (const id of outilsVoletAffiches.value) basculerOutilVolet(id)
  expect(lireOutilsVolet()).toEqual([])
  expect(cibleOutilVolet('notes')).toBe('[data-tour="reglage-onglets"]')
  expect(consigneOutilVolet('notes')).toContain('Réglages de l’affichage')

  expect(normaliserOutilsVolet(['recueils', 'cas', 'inconnu', 'cas', 'notes'])).toEqual(['recueils', 'cas', 'notes'])
  expect(normaliserOutilsVolet([])).toEqual([])
  expect(normaliserOutilsVolet('cas')).toEqual(OUTILS_VOLET_PAR_DEFAUT)
  expect(normaliserOutilsVolet(['inconnu'])).toEqual(OUTILS_VOLET_PAR_DEFAUT)
})

test('les boutons déjà masqués le restent, sans faire apparaître les nouveaux', () => {
  expect(lireOutilsVolet()).toEqual(OUTILS_VOLET_PAR_DEFAUT)
  localStorage.setItem('sonalpi.entretien.outilsVoletMasques', '["journal"]')
  expect(lireOutilsVolet()).toEqual(['notes', 'donnees'])
  localStorage.setItem('sonalpi.entretien.outilsVolet', '["cas"]')
  expect(lireOutilsVolet()).toEqual(['cas'])
  localStorage.setItem('sonalpi.entretien.outilsVolet', 'illisible')
  expect(lireOutilsVolet()).toEqual(OUTILS_VOLET_PAR_DEFAUT)
  localStorage.setItem('sonalpi.entretien.outilsVolet', '[]')
  expect(lireOutilsVolet()).toEqual([])
  reinitialiserOutilsVolet()
  expect(lireOutilsVolet()).toEqual(OUTILS_VOLET_PAR_DEFAUT)
})

test('un ancien onglet inconnu ne remplace ni Notes ni l’ordre choisi', () => {
  const scope = effectScope()
  const entretien = ref<string | null>('e1')
  localStorage.setItem('sonalpi.entretien.ongletDroit.local.e1', 'ancien-outil')
  deplacerOutilVolet('notes', 1)
  const volet = scope.run(() => useOngletDroit(ref('local'), entretien, ref(false), vi.fn()))!
  try {
    expect(volet.ongletDroit.value).toBe('notes')
    expect(outilsVoletAffiches.value[0]).toBe('donnees')
    entretien.value = null
    basculerOutilVolet('notes')
    entretien.value = 'e1'
    expect(volet.ongletDroit.value).toBe('donnees')
  } finally { scope.stop() }
})

test('la reprise distingue les corpus et les entretiens, sans mémoriser les demandes temporaires', () => {
  const scope = effectScope()
  const corpus = ref('local1'), entretien = ref('e1'), recherche = ref(false)
  const volet = scope.run(() => useOngletDroit(corpus, entretien, recherche, () => { recherche.value = false }))!
  try {
    volet.choisirOngletDroit('journal')
    corpus.value = 'local2'
    expect(volet.ongletDroit.value).toBe('notes')
    volet.choisirOngletDroit('donnees')
    entretien.value = 'e2'
    expect(volet.ongletDroit.value).toBe('notes')
    entretien.value = 'e1'
    expect(volet.ongletDroit.value).toBe('donnees')
    recherche.value = true
    expect(volet.outilDroitVisible.value).toBeNull()
    volet.choisirOngletDroit('cas')
    expect(volet.outilDroitVisible.value).toBe('cas')
    expect(outilsVoletAffiches.value).not.toContain('cas')
    corpus.value = 'local1'
    expect(volet.ongletDroit.value).toBe('journal')
    deplacerOutilVolet('journal', -1)
    expect(volet.ongletDroit.value).toBe('journal')
    basculerOutilVolet('journal')
    expect(volet.ongletDroit.value).toBe('notes')
    corpus.value = 'local2'
    expect(volet.ongletDroit.value).toBe('donnees')
    corpus.value = 'local1'
    expect(volet.ongletDroit.value).toBe('notes')
    basculerOutilVolet('notes')
    expect(volet.ongletDroit.value).toBe('donnees')
    for (const id of outilsVoletAffiches.value) basculerOutilVolet(id)
    volet.choisirOngletDroit('donnees')
    expect(volet.outilDroitVisible.value).toBe('donnees')
    volet.quitterOutilTemporaire()
    expect(volet.ongletDroit.value).toBeNull()
  } finally { scope.stop() }
})
