import { afterEach, expect, test, vi } from 'vitest'
import { confirmerSuppression, type DemandeSuppression } from '../src/renderer/composables/corpus/confirmationSuppression'
import { operationGlobaleEnCours, reinitialiserOperationGlobale } from '../src/renderer/operationGlobaleCorpus'
import { descriptionReservation } from '../src/shared/distant'

const demande = (): DemandeSuppression => ({ elements: [], partage: true })
afterEach(reinitialiserOperationGlobale)

test('la confirmation montre la cible et le refus ; un deuxième clic ne relance pas la commande', async () => {
  const d = demande()
  const refus = { entretienId: 'e1', motif: 'perimee' as const, message: 'La réservation a expiré.' }
  const supprimer = vi.fn(async () => ({ ok: false as const, usages: 0, refus }))
  const appliquer = vi.fn()
  const lancer = () => confirmerSuppression(d, () => true, async () => {}, supprimer, 'utilisée', appliquer)
  await Promise.all([lancer(), lancer()])
  expect(supprimer).toHaveBeenCalledTimes(1)
  expect(d.refus).toEqual(refus)
  expect(d.erreur).toBe(refus.message)
  expect(appliquer).not.toHaveBeenCalled()
  expect(operationGlobaleEnCours.value).toBe(false)
  await lancer()
  expect(supprimer).toHaveBeenCalledTimes(2)
})

test('une erreur de sauvegarde ou un changement de corpus empêche la suppression', async () => {
  const d = demande(), supprimer = vi.fn()
  await confirmerSuppression(d, () => true, async () => {
    throw new Error("Error invoking remote method 'corpus:ecrireEntretien': Error: Enregistrement impossible.")
  }, supprimer, 'utilisée', vi.fn())
  expect(d.erreur).toBe('Enregistrement impossible.')
  await confirmerSuppression(d, () => false, async () => {}, supprimer, 'utilisée', vi.fn())
  expect(supprimer).not.toHaveBeenCalled()
})

test('le message distingue une réservation expirée sans inventer de date pour les autres fournisseurs', () => {
  const observation = { userId: 'Julie', machineId: 'test', acquiredAt: '2025-01-15T12:00:00Z' }
  expect(descriptionReservation({ ...observation, perime: true })).toMatch(/Julie.*15\/01\/2025.*expiré/)
  expect(descriptionReservation({ ...observation, acquiredAt: '' })).toBe('Entretien ouvert par Julie.')
})
