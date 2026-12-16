import { expect, test } from 'vitest'
import { avancement, bilanLot, copieIncomplete, incertitude, motifDiffere, nombre, portee, reveles } from '../src/renderer/messagesPseudonymisation'

test('la portée distingue passages, exceptions et entretiens', () => {
  expect(portee(0, 0)).toBe('Aucun entretien ne sera modifié.')
  expect(portee(1, 1, 1)).toBe('1 passage dans 1 entretien, dont 1 laissé en clair.')
  expect(portee(32, 5, 2)).toBe('32 passages dans 5 entretiens, dont 2 laissés en clair.')
  expect(portee(2, 1)).toBe('2 passages dans 1 entretien.')
  expect(nombre(2, 'choix', 'choix')).toBe('2 choix')
  expect(reveles(1)).toBe('1 choix masqué redevient visible.')
  expect(reveles(0)).toBe('')
})
test('les échecs restent visibles sans annoncer une réussite totale', () => {
  expect(bilanLot(0, 1)).toBe('1 entretien reste à traiter.')
  expect(bilanLot(3, 2)).toBe('3 entretiens mis à jour. 2 entretiens restent à traiter.')
  expect(bilanLot(1, 0)).toBe('1 entretien mis à jour.')
})
test('un motif inconnu ne divulgue ni message technique ni identifiant', () => {
  const motif = 'PUT /prive?t=secret'
  expect(motifDiffere(motif)).toBe('Vérifiez l’accès et les changements dans cet entretien.')
  expect(avancement({ entretiens: 1, motif })).toBe('1 entretien mis à jour.')
  expect(avancement({ entretiens: 1, motif: 'La ressource est tenue par un autre poste. Aucun forçage autorisé.' })).toContain('autre poste')
})
test('la dernière vérification et l’incertitude priment sur une copie incomplète', () => {
  const s = { statut: 'indetermine' as const, entretiens: 2, miroirIncomplet: true, nouvellesCibles: ['prive'] }
  expect(avancement(s, true)).toBe('Dernier état connu : 2 entretiens mis à jour.')
  expect(avancement(s)).toBe(`${incertitude} 2 entretiens mis à jour.`)
  expect(avancement({ ...s, statut: 'partiel' })).toBe(copieIncomplete)
  expect(avancement({ ...s, statut: 'partiel', miroirIncomplet: false })).toBe('2 entretiens mis à jour. 1 autre entretien est maintenant concerné.')
  expect(avancement({ entretiens: 0, statut: 'indetermine' })).toBe(incertitude)
})
