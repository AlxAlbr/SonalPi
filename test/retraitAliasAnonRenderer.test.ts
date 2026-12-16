// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import RetraitAliasAnon from '../src/renderer/components/traiter/corpus/RetraitAliasAnon.vue'
import type { ApercuRetraitAliasAnon, DemandeRetraitAliasAnon } from '../src/shared/corpus/retraitAliasAnon'

let app: App

afterEach(() => {
  app.unmount()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

async function rendu() {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

async function monter() {
  const regle = { id: 'r', entite: ['Karine', 'Karin'], pseudos: ['Claire'] }
  let numero = 0
  const preparer = vi.fn(async (demande: DemandeRetraitAliasAnon): Promise<ApercuRetraitAliasAnon> => ({
    token: `bilan-${++numero}`, demande, regle, faisable: true, applicationDisponible: true, obstacles: [],
    entretiens: [{ id: 'e1', titre: 'Premier entretien', anonymisees: 1, exceptions: 1, passages: [] }],
    bilan: { decisions: 2, entretiens: 1, exceptions: 1, anonymisees: 1, mode: demande.mode },
  }))
  const appliquer = vi.fn()
  vi.stubGlobal('sonal', { corpus: { apercuRetraitAliasAnon: preparer, retirerAliasAnon: appliquer } })
  const host = document.createElement('div')
  document.body.append(host)
  app = createApp(RetraitAliasAnon, { regle, alias: 'Karin', distant: true, disponible: true, contexte: 1 })
  app.mount(host)
  await rendu()
  const accord = () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!
  const valider = () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Retirer l’alias')!
  async function choisir(mode: DemandeRetraitAliasAnon['mode']) {
    host.querySelector<HTMLInputElement>(`input[value="${mode}"]`)!.click()
    await rendu()
  }
  return { host, preparer, appliquer, accord, valider, choisir }
}

test('garder les choix réutilise le bilan initial sans présélection ni envoi automatique', async () => {
  const b = await monter()
  expect(b.host.querySelector('input[type=radio]:checked')).toBeNull()
  expect(b.accord().disabled).toBe(true)
  await b.choisir('conserver')
  expect(b.preparer).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mode: 'conserver' }))
  expect(b.accord().disabled).toBe(false)
  expect(b.valider().disabled).toBe(true)
  b.accord().click(); await rendu()
  expect(b.appliquer).not.toHaveBeenCalled()
  b.valider().click()
  expect(b.appliquer).toHaveBeenCalledExactlyOnceWith('bilan-1', true)
})

test('changer de mode exige un nouveau bilan et un nouvel accord, même au retour', async () => {
  const b = await monter()
  await b.choisir('retirer')
  expect(b.preparer.mock.calls.map(([d]) => d.mode)).toEqual(['conserver', 'retirer'])
  b.accord().click(); await rendu()
  expect(b.valider().disabled).toBe(false)
  await b.choisir('conserver')
  expect(b.preparer.mock.calls.map(([d]) => d.mode)).toEqual(['conserver', 'retirer', 'conserver'])
  expect(b.accord().checked).toBe(false)
  expect(b.valider().disabled).toBe(true)
  expect(b.appliquer).not.toHaveBeenCalled()
  b.accord().click(); await rendu(); b.valider().click()
  expect(b.appliquer).toHaveBeenCalledExactlyOnceWith('bilan-3', true)
})
