import { expect, test } from 'vitest'
import { fixtureRenommageAnon } from './fixtures/renommageAnon'
import { appliquerRegleAnonEntretienAvecBilan } from '../src/shared/entretien/anon/applicationMasse'
import { empreinteAnon } from '../src/shared/entretien/anon/classification'
import { construireDiff, scannerRegleDetaille, cleOccurrence, etatsDepuisDetails } from '../src/shared/corpus/scanAnon'
import { regrouperCiblesAnon } from '../src/shared/corpus/lotAnon'

/** Règle « Karine » à deux variantes (Claire / Rebecca) ; e1 a un passage encore à traiter. */
function banc() {
  const f = fixtureRenommageAnon()
  const data = f.sources[0].data, regle = f.corpus.reglesAnon.personne
  const occurrences = scannerRegleDetaille(regle, { id: 'e1', data })
  const aTraiter = occurrences.find((o) => o.etat === 'non' && o.actionnable)!
  const claire = occurrences.find((o) => o.etat === 'anon' && o.pseudo === 'Claire' && o.actionnable)!
  return { data, regle, occurrences, aTraiter, claire, empreinte: empreinteAnon(data, regle) }
}

test('poser un passage avec la variante choisie', () => {
  const b = banc()
  const r = appliquerRegleAnonEntretienAvecBilan(b.data, b.regle, { empreinte: b.empreinte, plages: [{ from: b.aTraiter.from, to: b.aTraiter.to, pseudo: 'Rebecca' }] })
  expect(r.actions.poses).toBe(1)
  expect(b.data.annotations.find((a) => a.from === b.aTraiter.from && a.to === b.aTraiter.to)).toMatchObject({ pseudo: 'Rebecca', regle: 'personne' })
})

test('changer la variante d’un passage déjà pseudonymisé par la règle', () => {
  const b = banc()
  const r = appliquerRegleAnonEntretienAvecBilan(b.data, b.regle, { empreinte: b.empreinte, variantes: [{ from: b.claire.from, to: b.claire.to, pseudo: 'Rebecca' }] })
  expect(r.actions).toMatchObject({ variantes: 1, poses: 0 })
  expect(b.data.annotations.find((a) => a.id === b.claire.annotationId)).toMatchObject({ pseudo: 'Rebecca', etat: 'anonymise', regle: 'personne' })
})

test.each([
  ['variante inconnue à la pose', (b: ReturnType<typeof banc>) => ({ plages: [{ from: b.aTraiter.from, to: b.aTraiter.to, pseudo: 'Inconnue' }] }), 'n’appartient plus'],
  ['variante inconnue au changement', (b: ReturnType<typeof banc>) => ({ variantes: [{ from: b.claire.from, to: b.claire.to, pseudo: 'Inconnue' }] }), 'n’appartient plus'],
  ['changement sur un passage non pseudonymisé', (b: ReturnType<typeof banc>) => ({ variantes: [{ from: b.aTraiter.from, to: b.aTraiter.to, pseudo: 'Rebecca' }] }), 'Seul un passage'],
] as const)('refus sans mutation : %s', (_cas, cible, message) => {
  const b = banc(), avant = structuredClone(b.data)
  expect(() => appliquerRegleAnonEntretienAvecBilan(b.data, b.regle, { empreinte: b.empreinte, ...cible(b) })).toThrow(message)
  expect(b.data).toEqual(avant)
})

test('l’écran ne demande un changement de variante que pour un choix explicite', () => {
  const b = banc(), details = { e1: b.occurrences }
  const etats = etatsDepuisDetails(details)
  expect(construireDiff('personne', details, etats.cochees, etats.exceptions).cibles).toEqual([])
  etats.cochees.e1[cleOccurrence(b.aTraiter)] = true
  const diff = construireDiff('personne', details, etats.cochees, etats.exceptions, {
    e1: { [cleOccurrence(b.aTraiter)]: 'Rebecca', [cleOccurrence(b.claire)]: 'Rebecca' },
  })
  expect(diff).toMatchObject({ poses: 1, variantes: 1 })
  expect(diff.cibles[0].plages).toEqual([{ from: b.aTraiter.from, to: b.aTraiter.to, pseudo: 'Rebecca' }])
  expect(diff.cibles[0].variantes).toEqual([{ from: b.claire.from, to: b.claire.to, pseudo: 'Rebecca' }])
  // Le regroupement par entretien garde les variantes.
  const { groupes } = regrouperCiblesAnon([...diff.cibles, ...diff.cibles])
  expect(groupes.get('e1')!.variantes).toEqual(diff.cibles[0].variantes)
})
