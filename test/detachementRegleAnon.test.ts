import { expect, test } from 'vitest'
import { fixtureRenommageAnon } from './fixtures/renommageAnon'
import { memoriserDefinitionLocale, regleRemplacee, validerMemoireLocale, type DefinitionAnonLocale } from '../src/shared/entretien/anon/definitionsLocales'
import { scannerRegleDetaille } from '../src/shared/corpus/scanAnon'
import { appliquerRegleAnonEntretienAvecBilan } from '../src/shared/entretien/anon/applicationMasse'
import { inventorierRenommageAnon } from '../src/shared/corpus/renommageAnon'
import { inventorierDissociationAnon } from '../src/shared/corpus/dissociationAnon'

/** Entretien e1 détaché de la règle « Karine » : décisions locales, définition locale marquée. */
function fixtureDetachee() {
  const f = fixtureRenommageAnon()
  const e1 = f.sources[0].data
  for (const a of e1.annotations) if (a.regle === 'personne') { delete a.regle; a.pseudo = 'Nouvelle' }
  e1.definitionsAnonLocales!.push({ entite: ['Karine'], pseudos: ['Nouvelle'], categorie: 'PER', etat: 'declaration', remplaceRegle: 'personne' })
  return f
}

test('la règle quittée est conservée par la validation et par un remplacement de la définition', () => {
  const definitions: DefinitionAnonLocale[] = [{ entite: ['Karine'], pseudos: ['Nouvelle'], etat: 'declaration', remplaceRegle: 'personne' }]
  expect(validerMemoireLocale(definitions)[0].remplaceRegle).toBe('personne')
  memoriserDefinitionLocale(definitions, { entite: ['Karine'], pseudos: [], etat: 'brouillon' })
  expect(definitions[0]).toMatchObject({ etat: 'brouillon', remplaceRegle: 'personne' })
  expect(() => validerMemoireLocale([{ entite: ['Karine'], pseudos: ['X'], etat: 'declaration', remplaceRegle: ' ' }])).toThrow('Règle remplacée')
})

test('le corpus ne propose plus la règle dans l’entretien détaché, et ne peut pas l’y appliquer', () => {
  const f = fixtureDetachee(), regle = f.corpus.reglesAnon.personne
  expect(regleRemplacee(f.sources[0].data, 'personne')).toBe(true)
  expect(scannerRegleDetaille(regle, { id: 'e1', data: f.sources[0].data })).toEqual([])
  expect(scannerRegleDetaille(regle, { id: 'e2', data: f.sources[1].data }).length).toBeGreaterThan(0)
  expect(() => appliquerRegleAnonEntretienAvecBilan(f.sources[0].data, regle, { plages: [], toutes: true, retirer: [], exception: [], retirerException: [] }))
    .toThrow('gère ce nom lui-même')
})

test('les opérations globales ignorent l’entretien détaché sans le bloquer', () => {
  const f = fixtureDetachee()
  const renommage = inventorierRenommageAnon(f.corpus, f.sources, { regleId: 'personne', ancienPseudo: 'Claire', nouveauPseudo: 'Autre' })
  expect(renommage.obstacles.filter((o) => o.entretienId === 'e1')).toEqual([])
  expect(renommage.entretiens.find((e) => e.id === 'e1')!.renommages).toBe(0)
  const dissociation = inventorierDissociationAnon(f.corpus, f.sources, { regleId: 'personne' })
  expect(dissociation.obstacles.filter((o) => o.entretienId === 'e1')).toEqual([])
})
