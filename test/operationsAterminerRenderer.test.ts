// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, effectScope, h, nextTick, ref, type App, type EffectScope } from 'vue'
import { useOperationsAterminer } from '../src/renderer/composables/corpus/useOperationsAterminer'
import OperationsAterminer from '../src/renderer/components/app/OperationsAterminer.vue'
import { avecAttente } from '../src/renderer/attente'
import { tirageAutomatiqueSuspendu } from '../src/renderer/tirageAutomatique'
import { installerErreursVue, erreurGlobale, effacerErreurGlobale } from '../src/renderer/erreurs'
import { operationsAterminer, type OperationAterminer } from '../src/shared/corpus/operationsAterminer'

const injection = vi.hoisted(() => ({ contexte: {} as Record<string, unknown> }))
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => injection.contexte }))
const scopes: EffectScope[] = [], apps: App[] = []
afterEach(() => {
  apps.splice(0).forEach((a) => a.unmount()); scopes.splice(0).forEach((s) => s.stop())
  document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); effacerErreurGlobale()
  expect(tirageAutomatiqueSuspendu.value).toBe(false)
})
const operation: OperationAterminer = { type: 'locuteurs', ...operationsAterminer.locuteurs }
async function rendu() { for (let i = 0; i < 10; i++) await nextTick() }
function banc(distantInitial: string | null = 'webdav') {
  vi.useFakeTimers()
  let ecoute: () => void = () => {}
  const lire = vi.fn(async (): Promise<OperationAterminer[]> => [operation]), arreter = vi.fn()
  vi.stubGlobal('window', { sonal: { corpus: {
    operationsAterminer: lire, surFinOperation: (cb: () => void) => { ecoute = cb; return arreter },
  } } })
  const revision = ref(1), distant = ref(distantInitial), scope = effectScope(); scopes.push(scope)
  const suivi = scope.run(() => useOperationsAterminer({ revision, distant }))!
  return { suivi, lire, arreter, revision, distant, scope, finOperation: () => ecoute() }
}
function monter(contexte: Record<string, unknown>) {
  injection.contexte = contexte
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(OperationsAterminer); apps.push(app); app.mount(host)
  return host
}

test('réouverture distante : avertissement sans consulter l’onglet ni relancer une écriture', async () => {
  const b = banc(); await rendu()
  expect(b.suivi.operations.value).toEqual([operation])
  expect(tirageAutomatiqueSuspendu.value).toBe(true)
  expect(b.lire).toHaveBeenCalledOnce()
  const consulter = vi.fn(async () => {})
  const host = monter({ operationsAterminer: b.suivi.operations, erreurOperationsAterminer: b.suivi.erreur,
    lectureOperationsAterminer: b.suivi.lecture, actualiserOperationsAterminer: b.suivi.actualiser, consulterOperationInterrompue: consulter })
  expect(host.textContent).toContain('Certaines actions peuvent être suspendues')
  expect(consulter).not.toHaveBeenCalled()
  const bouton = host.querySelector('button')!
  expect(bouton.textContent).toBe('Voir les locuteurs')
  bouton.click(); await rendu()
  expect(consulter).toHaveBeenCalledExactlyOnceWith(operation)
})

test('une relecture immédiate n’attend pas le délai du bandeau et garde le suivi connu en cas d’échec', async () => {
  const b = banc(); await rendu()
  b.lire.mockResolvedValueOnce([])
  b.finOperation()
  expect(await b.suivi.relire()).toEqual([])
  expect(b.suivi.operations.value).toEqual([])
  expect(b.suivi.lecture.value).toBe(false)
  b.lire.mockRejectedValueOnce(new Error('panne'))
  b.suivi.operations.value = [operation]
  expect(await b.suivi.relire()).toEqual([operation])
  await vi.advanceTimersByTimeAsync(100)
  expect(b.lire).toHaveBeenCalledTimes(3)
})

test('une opération terminée ou échouée déclenche une relecture groupée, sans boucle', async () => {
  const b = banc(); await rendu()
  b.lire.mockResolvedValue([])
  b.finOperation(); b.finOperation(); b.finOperation()
  await vi.advanceTimersByTimeAsync(100); await rendu()
  expect(b.suivi.operations.value).toEqual([])
  expect(tirageAutomatiqueSuspendu.value).toBe(false)
  expect(b.lire).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(b.lire).toHaveBeenCalledTimes(2)
})

test('aucun avertissement local ni relecture tardive d’un ancien corpus', async () => {
  const b = banc(null); await rendu(); expect(b.lire).not.toHaveBeenCalled()
  let finir!: (operations: OperationAterminer[]) => void
  b.lire.mockImplementationOnce(() => new Promise((resolve) => { finir = resolve }))
  b.distant.value = 'webdav'; await rendu()
  b.revision.value++; b.distant.value = null
  finir([operation]); await rendu()
  expect(b.suivi.operations.value).toEqual([])
  expect(b.suivi.erreur.value).toBe(false)
})

test('une panne de lecture ne fait pas disparaître le suivi déjà connu', async () => {
  const b = banc(); await rendu()
  b.lire.mockRejectedValueOnce(new Error('Disque inaccessible'))
  await b.suivi.actualiser()
  expect(b.suivi.operations.value).toEqual([operation]); expect(b.suivi.erreur.value).toBe(true)
  b.lire.mockResolvedValue([]); await b.suivi.actualiser()
  expect(b.suivi.operations.value).toEqual([]); expect(b.suivi.erreur.value).toBe(false)
})

test('attend la fin de l’enregistrement avant de montrer une opération comme inachevée', async () => {
  const b = banc(); await rendu()
  let finir!: () => void
  const travail = avecAttente('Enregistrement…', () => new Promise<void>((resolve) => { finir = resolve }))
  b.finOperation(); await vi.advanceTimersByTimeAsync(100)
  expect(b.lire).toHaveBeenCalledOnce()
  finir(); await travail; await rendu(); await vi.advanceTimersByTimeAsync(100)
  expect(b.lire).toHaveBeenCalledTimes(2)
})

test('le désabonnement annule aussi les relectures programmées', async () => {
  const b = banc(); await rendu(); b.finOperation(); b.scope.stop()
  await vi.advanceTimersByTimeAsync(100)
  expect(b.arreter).toHaveBeenCalledOnce(); expect(b.lire).toHaveBeenCalledOnce()
})

test.each(Object.entries(operationsAterminer))('%s : un accès au suivi, sans détails techniques au premier plan', async (type, description) => {
  const consulter = vi.fn(async () => {})
  const host = monter({ operationsAterminer: ref([{ type, ...description, verificationImpossible: true, detail: 'ETag privé' }]),
    erreurOperationsAterminer: ref(false), lectureOperationsAterminer: ref(false),
    actualiserOperationsAterminer: vi.fn(), consulterOperationInterrompue: consulter })
  expect(host.querySelector('details')?.open).toBe(false)
  expect(host.querySelector('[role=status]')?.textContent).not.toContain('ETag')
  host.querySelector('button')!.click(); await rendu()
  expect(consulter).toHaveBeenCalledOnce()
})

test('une erreur asynchrone d’un clic Vue est affichée au lieu de rester en console', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const app = createApp({ render: () => h('button', { onClick: async () => {
    throw new Error("Error invoking remote method 'corpus:ouvrirEntretienPourEdition': Error: Une correction des locuteurs reste à terminer.")
  } }, 'Ouvrir') })
  installerErreursVue(app); apps.push(app)
  const host = document.body.appendChild(document.createElement('div')); app.mount(host)
  host.querySelector('button')!.click(); await rendu()
  expect(erreurGlobale.value).toBe('Une correction des locuteurs reste à terminer.')
})
