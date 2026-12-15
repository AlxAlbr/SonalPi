import { expect, test } from 'vitest'
import { nomAfficheLocuteur, projeterNomsLocuteurs } from '../src/shared/corpus/nomsLocuteurs'
import { inventaireCorrections } from './fixtures/correctionsLocuteursCorpus'

test.each([
  { participations: [], attendu: 'Nom commun' },
  { participations: [{ entretienId: 'A', nom: ' Nom local ' }], attendu: 'Nom local' },
  { participations: [{ entretienId: 'A', nom: 'Marie' }, { entretienId: 'B', nom: 'Marie' }], attendu: 'Nom commun' },
  { participations: [{ entretienId: 'A', nom: 'Marie' }, { entretienId: 'B', nom: 'Mme Dupont' }], attendu: 'Nom commun' },
  { participations: [{ entretienId: 'A', nom: 'Marie' }, { entretienId: 'A', nom: 'Marie' }], attendu: 'Marie' },
  { participations: [{ entretienId: 'A', nom: 'Marie' }, { entretienId: 'A', nom: 'Autre voix' }], attendu: 'Nom commun' },
  { participations: [{ entretienId: 'A', nom: '   ' }], attendu: 'Nom commun' },
])('le nom dépend du nombre d’entretiens, pas de la concordance des noms : %j', ({ participations, attendu }) => {
  expect(nomAfficheLocuteur(' Nom commun ', participations)).toBe(attendu)
})

test('une vue incomplète conserve le nom commun au lieu de supposer une présence unique', () => {
  expect(nomAfficheLocuteur('Paul', [{ entretienId: 'A', nom: 'Marie' }], false)).toBe('Paul')
  expect(nomAfficheLocuteur('', [])).toBe('Locuteur sans nom')
})

test('les libellés sont triés sans modifier les noms enregistrés ni la signature de l’inventaire', () => {
  const inventaire = inventaireCorrections(), avant = JSON.stringify(inventaire)
  const locuteurs = projeterNomsLocuteurs(inventaire)
  expect(locuteurs).toEqual([{ id: 'p1', nom: 'Alice' }, { id: 'p2', nom: 'Bob local' }, { id: 'p3', nom: 'Chloé' }])
  expect(JSON.stringify(inventaire)).toBe(avant)
  locuteurs[0].nom = 'Autre nom'
  expect(inventaire.locuteurs[0].nom).toBe('Alice')
})

test('un renommage local ne change pas le nom d’une identité partagée, même si les noms finissent par concorder', () => {
  const inventaire = inventaireCorrections()
  inventaire.participations[0].nom = 'Marie'
  inventaire.participations[1].nom = 'Marie'
  expect(projeterNomsLocuteurs(inventaire).find((l) => l.id === 'p1')?.nom).toBe('Alice')
  inventaire.participations[2].nom = 'Robert'
  expect(projeterNomsLocuteurs(inventaire).find((l) => l.id === 'p2')?.nom).toBe('Robert')
})

test('les liens retirés ne comptent pas comme associations actives', () => {
  const inventaire = inventaireCorrections()
  inventaire.participations[1].associationRetiree = true
  expect(projeterNomsLocuteurs(inventaire).find((l) => l.id === 'p1')?.nom).toBe('Alice locale')
})

test('les sources manquantes empêchent de déduire un nouveau nom local et ne sont pas modifiées', () => {
  const inventaire = inventaireCorrections()
  inventaire.indisponibles.push({ id: 'absent', titre: 'Source manquante', raison: 'Absent' })
  const avant = JSON.stringify(inventaire)
  expect(projeterNomsLocuteurs(inventaire)).toEqual(inventaire.locuteurs)
  expect(JSON.stringify(inventaire)).toBe(avant)
})
