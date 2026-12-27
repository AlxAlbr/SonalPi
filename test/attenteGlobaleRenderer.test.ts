// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import AttenteGlobale from '../src/renderer/components/app/AttenteGlobale.vue'
import { avecAttente, avecAttenteOuverture, fermetureEnCours, pendantChoixUtilisateur, progressionOuverture } from '../src/renderer/attente'

let app: App | null = null
let terminer: (() => void) | null = null
let operation: Promise<void> | null = null
const fermer = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('sonal', { application: { fermerSansAttendre: fermer } })
})
afterEach(async () => {
  terminer?.()
  await operation
  await nextTick()
  app?.unmount()
  app = null
  terminer = null
  operation = null
  fermetureEnCours.value = false
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  fermer.mockClear()
})

function monter() {
  const host = document.createElement('div')
  document.body.append(host)
  app = createApp(AttenteGlobale)
  app.mount(host)
}
function attendre() {
  operation = avecAttente('Envoi…', () => new Promise<void>((resolve) => { terminer = resolve }))
}
function touche(cible: EventTarget, key: string, shiftKey = false) {
  const evenement = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  cible.dispatchEvent(evenement)
  return evenement
}

test('le bouton de fermeture reste atteignable au clavier et les touches de l’écran derrière sont bloquées', async () => {
  monter()
  attendre()
  fermetureEnCours.value = true
  await nextTick()
  const voile = document.querySelector<HTMLElement>('.voile-attente')!
  expect(document.activeElement).toBe(voile)
  expect(touche(document.body, 'Enter').defaultPrevented).toBe(true)
  await vi.advanceTimersByTimeAsync(5_000)
  await nextTick()
  const bouton = document.querySelector<HTMLButtonElement>('.fermeture-immediate button')!
  expect(bouton).not.toBeNull()
  expect(touche(voile, 'Tab').defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(bouton)
  const raccourciFond = vi.fn()
  window.addEventListener('keydown', raccourciFond)
  try {
    expect(touche(bouton, 'Enter').defaultPrevented).toBe(false)
    expect(touche(bouton, ' ').defaultPrevented).toBe(false)
    touche(bouton, 'f')
    expect(raccourciFond).not.toHaveBeenCalled()
  } finally {
    window.removeEventListener('keydown', raccourciFond)
  }
  bouton.click()
  expect(fermer).toHaveBeenCalledOnce()
  touche(bouton, 'Tab', true)
  expect(document.activeElement).toBe(bouton)
})

test('le focus revient à sa place après l’attente et les touches sont rétablies', async () => {
  const champ = document.createElement('input')
  document.body.append(champ)
  champ.focus()
  monter()
  attendre()
  await nextTick()
  terminer!()
  await operation
  await nextTick()
  expect(document.activeElement).toBe(champ)
  expect(touche(champ, 'Enter').defaultPrevented).toBe(false)
})

test('une question utilisateur suspend le voile et son blocage clavier', async () => {
  monter()
  attendre()
  await nextTick()
  await pendantChoixUtilisateur(async () => {
    await nextTick()
    expect(document.querySelector('.voile-attente')).toBeNull()
    expect(touche(document.body, 'Tab').defaultPrevented).toBe(false)
  })
  await nextTick()
  expect(document.querySelector('.voile-attente')).not.toBeNull()
  expect(touche(document.body, 'Enter').defaultPrevented).toBe(true)
})

test('ouverture : progression, annulation au clavier et disparition après la fin des téléchargements', async () => {
  const annulerOuverture = vi.fn(async () => true)
  vi.stubGlobal('sonal', { distant: { annulerOuverture } })
  monter()
  operation = pendantChoixUtilisateur(() => avecAttenteOuverture(() => new Promise<void>(resolve => { terminer = resolve })))
  progressionOuverture.value = { sens: 'entretiens', ouvertureId: 'ouv', termines: 1, total: 3 }
  await nextTick()
  await vi.advanceTimersByTimeAsync(200)
  await nextTick()
  const barre = document.querySelector('progress')!
  expect([barre.value, barre.max]).toEqual([1, 3])
  expect(document.body.textContent).toContain('1 sur 3')
  await pendantChoixUtilisateur(async () => {
    await nextTick()
    expect(document.querySelector('progress')).toBeNull()
  })
  await nextTick()
  await vi.advanceTimersByTimeAsync(200)
  const bouton = document.querySelector('button')!
  touche(document.body, 'Tab')
  expect(document.activeElement).toBe(bouton)
  bouton.click()
  await nextTick()
  expect(annulerOuverture).toHaveBeenCalledWith('ouv')
  expect(bouton.disabled).toBe(true)
  progressionOuverture.value.termines = 3
  await nextTick()
  expect(document.querySelector('button')).toBeNull()
  expect(document.body.textContent).toContain('Préparation du corpus')
  terminer!()
  await operation
  expect(progressionOuverture.value).toBeNull()
  expect(document.querySelector('progress')).toBeNull()
})

test('une attente déjà active au montage reçoit aussi le focus', async () => {
  attendre()
  monter()
  await nextTick()
  expect(document.activeElement).toBe(document.querySelector('.voile-attente'))
})
