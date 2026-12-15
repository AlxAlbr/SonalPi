// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import { usePanneauxEntretien, type OngletEntretien } from '../src/renderer/composables/entretien/usePanneauxEntretien'

const apps: App[] = []
afterEach(() => {
  apps.splice(0).forEach((app) => app.unmount())
  document.body.replaceChildren()
  vi.useRealTimers()
})

function monter(onglets: OngletEntretien[] = ['locuteurs', 'anon', 'themes', 'commentaires']) {
  const demande = ref<OngletEntretien>(onglets[0])
  const affiches = ref(onglets)
  let panneaux!: ReturnType<typeof usePanneauxEntretien>
  const app = createApp({ setup() {
    panneaux = usePanneauxEntretien(demande, affiches)
    return () => h('div')
  } })
  apps.push(app)
  app.mount(document.body.appendChild(document.createElement('div')))
  return { ...panneaux, demande, affiches }
}

function element(rect: { left: number; top: number; right: number; bottom: number }) {
  const el = document.createElement('div')
  el.getBoundingClientRect = () => ({ ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top }) as DOMRect
  el.setPointerCapture = vi.fn()
  return el
}

function pointeur(el: HTMLElement, type: string, x: number, y: number, id = 1) {
  return { currentTarget: el, type, clientX: x, clientY: y, pointerId: id, button: 0, preventDefault: vi.fn() } as unknown as PointerEvent
}

test('un onglet inactif descend sans remplacer l’outil du haut et revient sans doublon', () => {
  const p = monter()
  p.deplacer('commentaires', 'bas')
  expect(p.partage.value).toBe(true)
  expect(p.actifHaut.value).toBe('locuteurs')
  expect(p.actifBas.value).toBe('commentaires')
  expect(p.visible('locuteurs')).toBe(true)
  expect(p.visible('commentaires')).toBe(true)
  p.deplacer('commentaires', 'bas')
  expect(p.ongletsBas.value).toEqual(['commentaires'])
  p.deplacer('commentaires', 'haut')
  expect(p.partage.value).toBe(false)
  expect(p.actifBas.value).toBeNull()
  expect(p.actifHaut.value).toBe('commentaires')
  expect(p.ongletsHaut.value).toEqual(['locuteurs', 'anon', 'themes', 'commentaires'])
})

test('plusieurs onglets peuvent rejoindre le bas, mais le haut ne reste jamais vide', () => {
  const p = monter()
  for (const id of ['locuteurs', 'anon', 'themes', 'commentaires'] as const) p.deplacer(id, 'bas')
  expect(p.ongletsBas.value).toEqual(['locuteurs', 'anon', 'themes'])
  expect(p.ongletsHaut.value).toEqual(['commentaires'])
  expect(p.actifHaut.value).toBe('commentaires')
  p.deplacer('themes', 'haut')
  expect(p.actifBas.value).toBe('locuteurs')
  expect(p.actifHaut.value).toBe('themes')
})

test('les clics et les ouvertures extérieures activent l’onglet dans sa propre zone', async () => {
  const p = monter()
  p.deplacer('commentaires', 'bas')
  p.deplacer('themes', 'bas')
  p.demande.value = 'commentaires'
  await nextTick()
  expect(p.actifBas.value).toBe('commentaires')
  expect(p.actifHaut.value).toBe('locuteurs')
  p.cliquer('themes')
  await nextTick()
  expect(p.demande.value).toBe('themes')
  expect(p.actifBas.value).toBe('themes')
  p.regrouper()
  expect(p.actifBas.value).toBeNull()
  expect(p.actifHaut.value).toBe('themes')
  expect(p.ongletsBas.value).toEqual([])
})

test('un petit mouvement reste un clic, un dépôt hors des zones ne déplace rien', () => {
  const p = monter()
  const el = element({ left: 0, top: 0, right: 200, bottom: 500 })
  p.cibleHaut.value = el
  p.commencerGlissement(pointeur(el, 'pointerdown', 10, 10), 'commentaires')
  p.glisser(pointeur(el, 'pointermove', 12, 12))
  expect(p.ongletGlisse.value).toBeNull()
  p.terminerGlissement(pointeur(el, 'pointerup', 12, 12))
  p.cliquer('commentaires')
  expect(p.actifHaut.value).toBe('commentaires')
  p.commencerGlissement(pointeur(el, 'pointerdown', 10, 10), 'commentaires')
  p.glisser(pointeur(el, 'pointermove', 400, 200))
  expect(p.destination.value).toBeNull()
  p.terminerGlissement(pointeur(el, 'pointerup', 400, 200))
  expect(p.partage.value).toBe(false)
})

test('la zone de dépôt superposée prime sur le haut et le clic suivant est ignoré', async () => {
  vi.useFakeTimers()
  const p = monter()
  const el = element({ left: 0, top: 0, right: 200, bottom: 500 })
  p.cibleHaut.value = el
  p.cibleBas.value = element({ left: 0, top: 350, right: 200, bottom: 500 })
  p.commencerGlissement(pointeur(el, 'pointerdown', 10, 10), 'commentaires')
  p.glisser(pointeur(el, 'pointermove', 100, 400, 2))
  expect(p.ongletGlisse.value).toBeNull()
  p.glisser(pointeur(el, 'pointermove', 100, 400))
  expect(p.destination.value).toBe('bas')
  p.terminerGlissement(pointeur(el, 'pointerup', 100, 400))
  expect(p.partage.value).toBe(true)
  p.cliquer('anon')
  expect(p.actifHaut.value).toBe('locuteurs')
  await vi.runAllTimersAsync()
  p.cliquer('anon')
  expect(p.actifHaut.value).toBe('anon')
})

test('Échap et l’annulation du pointeur abandonnent un déplacement', () => {
  const p = monter()
  const el = element({ left: 0, top: 0, right: 200, bottom: 500 })
  p.cibleBas.value = el
  for (const annulation of ['clavier', 'pointeur']) {
    p.commencerGlissement(pointeur(el, 'pointerdown', 10, 10), 'commentaires')
    p.glisser(pointeur(el, 'pointermove', 100, 400))
    if (annulation === 'clavier') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    else p.terminerGlissement(pointeur(el, 'pointercancel', 100, 400))
    p.terminerGlissement(pointeur(el, 'pointerup', 100, 400))
    expect(p.ongletGlisse.value).toBeNull()
    expect(p.partage.value).toBe(false)
  }
})

test('après Échap, relâcher plus tard le pointeur sur l’onglet ne l’active pas', async () => {
  vi.useFakeTimers()
  const p = monter()
  const el = element({ left: 0, top: 0, right: 200, bottom: 500 })
  p.commencerGlissement(pointeur(el, 'pointerdown', 10, 10), 'commentaires')
  p.glisser(pointeur(el, 'pointermove', 10, 40))
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await vi.runAllTimersAsync()
  p.terminerGlissement(pointeur(el, 'pointerup', 10, 40))
  p.cliquer('commentaires')
  expect(p.actifHaut.value).toBe('locuteurs')
  await vi.runAllTimersAsync()
  p.cliquer('commentaires')
  expect(p.actifHaut.value).toBe('commentaires')
})

test('la hauteur des zones se règle à la main, puis revient au réglage automatique', async () => {
  const p = monter()
  p.deplacer('commentaires', 'bas')
  // Haut de 300 px, bas de 100 px : le clavier part de la disposition affichée (75 %).
  p.cibleHaut.value = element({ left: 0, top: 100, right: 200, bottom: 400 })
  p.cibleBas.value = element({ left: 0, top: 400, right: 200, bottom: 500 })
  expect(p.proportionHaut.value).toBeNull()
  p.redimensionnerAuClavier(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
  expect(p.proportionHaut.value).toBe(70)
  for (const [key, valeur] of [['Home', 20], ['ArrowUp', 20], ['End', 80], ['ArrowDown', 80]] as const) {
    p.redimensionnerAuClavier(new KeyboardEvent('keydown', { key }))
    expect(p.proportionHaut.value).toBe(valeur)
  }
  // Au pointeur, la limite de la zone du haut suit le pointeur, entre 20 % et 80 %.
  const poignee = element({ left: 0, top: 395, right: 200, bottom: 409 })
  p.commencerRedimensionnement(pointeur(poignee, 'pointerdown', 10, 400))
  p.redimensionner(pointeur(poignee, 'pointermove', 10, 300))
  expect(p.proportionHaut.value).toBe(50)
  p.redimensionner(pointeur(poignee, 'pointermove', 10, 120))
  expect(p.proportionHaut.value).toBe(20)
  p.terminerRedimensionnement()
  p.redimensionner(pointeur(poignee, 'pointermove', 10, 300))
  expect(p.proportionHaut.value).toBe(20)
  p.revenirAuReglageAutomatique()
  expect(p.proportionHaut.value).toBeNull()
  // Regrouper les onglets efface aussi le réglage à la main.
  p.redimensionnerAuClavier(new KeyboardEvent('keydown', { key: 'Home' }))
  p.regrouper()
  await nextTick()
  expect(p.proportionHaut.value).toBeNull()
})

test('seuls les onglets choisis s’affichent ; retirer l’onglet actif passe au premier restant', async () => {
  const p = monter()
  p.cliquer('anon')
  p.affiches.value = ['locuteurs', 'themes', 'commentaires']
  await nextTick()
  expect(p.ongletsHaut.value).toEqual(['locuteurs', 'themes', 'commentaires'])
  expect(p.actifHaut.value).toBe('locuteurs')
  expect(p.demande.value).toBe('locuteurs')
  expect(p.visible('anon')).toBe(false)
})

test('un onglet masqué demandé ailleurs reste invisible et ne change rien', async () => {
  const p = monter(['locuteurs', 'themes'])
  p.demande.value = 'commentaires'
  await nextTick()
  expect(p.ongletsHaut.value).toEqual(['locuteurs', 'themes'])
  expect(p.visible('commentaires')).toBe(false)
  expect(p.actifHaut.value).toBe('locuteurs')
})

test('sans onglet, aucun outil n’est actif ; le premier onglet rajouté redevient actif', async () => {
  const p = monter(['locuteurs', 'themes'])
  p.deplacer('themes', 'bas')
  p.affiches.value = []
  await nextTick()
  expect(p.actifHaut.value).toBeNull()
  expect(p.actifBas.value).toBeNull()
  expect(p.partage.value).toBe(false)
  expect(p.visible('locuteurs')).toBe(false)
  p.affiches.value = ['commentaires']
  await nextTick()
  expect(p.actifHaut.value).toBe('commentaires')
  expect(p.demande.value).toBe('commentaires')
})

test('au-delà de quatre onglets, les suivants passent en bas ; remonter un onglet fait descendre le dernier du haut', async () => {
  const p = monter(['locuteurs', 'anon', 'themes', 'commentaires', 'balises'])
  expect(p.ongletsHaut.value).toEqual(['locuteurs', 'anon', 'themes', 'commentaires'])
  expect(p.ongletsBas.value).toEqual(['balises'])
  expect(p.actifBas.value).toBe('balises')
  expect(p.peutRegrouper.value).toBe(false)
  p.deplacer('balises', 'haut')
  expect(p.ongletsHaut.value).toEqual(['locuteurs', 'anon', 'themes', 'balises'])
  expect(p.ongletsBas.value).toEqual(['commentaires'])
  expect(p.actifHaut.value).toBe('balises')
  expect(p.actifBas.value).toBe('commentaires')
  // Le regroupement garde quatre onglets en haut.
  p.deplacer('anon', 'bas')
  expect(p.peutRegrouper.value).toBe(true)
  p.regrouper()
  expect(p.ongletsHaut.value).toHaveLength(4)
  expect(p.ongletsBas.value).toHaveLength(1)
  // Un onglet ajouté à un haut plein s'ouvre en bas ; l'outil affiché en haut qui descend reste affiché.
  const q = monter(['locuteurs', 'anon', 'themes', 'commentaires'])
  q.cliquer('commentaires')
  q.affiches.value = ['locuteurs', 'anon', 'themes', 'balises', 'commentaires']
  await nextTick()
  expect(q.ongletsBas.value).toEqual(['commentaires'])
  expect(q.actifBas.value).toBe('commentaires')
  expect(q.actifHaut.value).toBe('locuteurs')
  q.affiches.value = ['locuteurs', 'themes']
  await nextTick()
  expect(q.partage.value).toBe(false)
  expect(q.actifHaut.value).toBe('locuteurs')
})

test('les onglets rangés en bas suivent aussi le choix, sans jamais vider le haut', async () => {
  const p = monter()
  p.deplacer('themes', 'bas')
  p.deplacer('commentaires', 'bas')
  p.affiches.value = ['themes', 'commentaires']
  await nextTick()
  expect(p.partage.value).toBe(false)
  expect(p.ongletsHaut.value).toEqual(['themes', 'commentaires'])
  expect(['themes', 'commentaires']).toContain(p.actifHaut.value)
  expect(p.actifBas.value).toBeNull()
})
