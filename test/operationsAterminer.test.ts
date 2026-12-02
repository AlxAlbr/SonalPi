import { expect, test, vi } from 'vitest'
import { lireOperationsAterminer } from '../src/main/distant/operationsAterminer'
import { operationsAterminer, type TypeOperationAterminer } from '../src/shared/corpus/operationsAterminer'

test('aucun suivi : aucune alerte, notamment avant une confirmation', () => {
  expect(lireOperationsAterminer({})).toEqual([])
  expect(lireOperationsAterminer({ locuteurs: () => null, themes: () => null })).toEqual([])
})

test.each(Object.keys(operationsAterminer) as TypeOperationAterminer[])('%s : indique où continuer sans exposer les données privées', (type) => {
  const lire = vi.fn(() => ({ operationId: 'prive', fichier: 'secret', etapes: ['contenu privé'] }))
  expect(lireOperationsAterminer({ [type]: lire })).toEqual([{ type, ...operationsAterminer[type] }])
  expect(lire).toHaveBeenCalledOnce()
})

test('un suivi illisible reste visible et ne masque pas les autres opérations', () => {
  expect(lireOperationsAterminer({
    locuteurs: () => { throw new Error('Journal incompatible') },
    themes: () => ({ operationId: 'autre' }),
  })).toEqual([
    { type: 'locuteurs', ...operationsAterminer.locuteurs, verificationImpossible: true, detail: 'Journal incompatible' },
    { type: 'themes', ...operationsAterminer.themes },
  ])
})
