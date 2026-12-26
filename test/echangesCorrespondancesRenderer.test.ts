// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import EchangesCorrespondances from '../src/renderer/components/traiter/corpus/EchangesCorrespondances.vue'
import type { SuiviImportCorrespondances } from '../src/shared/corpus/importCorrespondances'

const apps: App[] = []
afterEach(() => { apps.splice(0).forEach((a) => a.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals() })
async function rendu() { for (let n = 0; n < 12; n++) { await Promise.resolve(); await nextTick() } }
function bouton(texte: string) {
  const b = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === texte)
  if (!b) throw new Error('Bouton attendu absent.')
  return b
}
function lot(): SuiviImportCorrespondances {
  return { operationId: 'lot-synthétique', confirmes: 1, restants: 1, indeterminee: true,
    definitionsCorpus: false, bilanPrevu: { ajouts: 0, variantes: 0, remplacements: 0, ignores: 0,
      entretiens: { definitionsLocales: 2, locuteurs: 2, entretiens: 2 } },
    cibles: [{ entretienId: 'e1', titre: 'Premier entretien', etat: 'confirme' }, { entretienId: 'e2', titre: 'Second entretien', etat: 'envoi' }] }
}
async function monter(suivi: SuiviImportCorrespondances | null, disponible = true, lecture?: () => Promise<SuiviImportCorrespondances | null>, reprise = disponible) {
  const api = { suiviImportCorrespondances: vi.fn(lecture ?? (async () => structuredClone(suivi))),
    reprendreImportCorrespondances: vi.fn(), apercuImportCorrespondances: vi.fn(), importerCorrespondances: vi.fn() }
  vi.stubGlobal('sonal', { corpus: api })
  const importe = vi.fn(), activite = vi.fn(), repris = vi.fn()
  const conteneur = document.createElement('div'); document.body.append(conteneur)
  const app = createApp(EchangesCorrespondances, { mode: 'import', importDisponible: disponible, repriseDisponible: reprise, onImporte: importe, onRepris: repris, onActivite: activite })
  apps.push(app); app.mount(conteneur)
  await rendu()
  return { api, importe, activite, repris, app }
}
function confirmer() { document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click() }

test('reprise durable : état partiel, cibles, garde explicite et aucune libération de verrou proposée', async () => {
  const b = await monter(lot())
  expect(document.body.textContent).toContain('Impossible de savoir si la dernière modification a été enregistrée')
  expect(document.body.textContent).toContain('Premier entretien — Enregistré')
  expect(document.body.textContent).toContain('aucun verrou natif n’est forcé')
  expect(document.querySelector('input[type="file"]')).toBeNull()
  expect(bouton('Reprendre l’import').disabled).toBe(true)
  let terminer!: (v: unknown) => void
  b.api.reprendreImportCorrespondances.mockImplementation(() => new Promise((resolve) => { terminer = resolve }))
  confirmer(); await rendu()
  bouton('Reprendre l’import').click(); bouton('Reprendre l’import').click()
  await rendu()
  expect(b.api.reprendreImportCorrespondances).toHaveBeenCalledExactlyOnceWith('lot-synthétique', true)
  expect(bouton('Reprendre l’import').disabled).toBe(true)
  terminer(lot().bilanPrevu); await rendu()
  expect(b.importe).toHaveBeenCalledTimes(1)
  expect(b.api.importerCorrespondances).not.toHaveBeenCalled()
})
test('un refus concurrent conserve le lot, relit le suivi et invalide la confirmation', async () => {
  const b = await monter(lot())
  b.api.reprendreImportCorrespondances.mockRejectedValue(new Error('Une source du plan a changé ; Reprise interrompue.'))
  confirmer(); await rendu(); bouton('Reprendre l’import').click(); await rendu()
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('Reprise interrompue')
  expect(b.api.suiviImportCorrespondances).toHaveBeenCalledTimes(2)
  expect(bouton('Reprendre l’import').disabled).toBe(true)
  expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false)
  expect(b.importe).not.toHaveBeenCalled()
})
test('suivi indisponible : aucun nouvel import, une relecture réussie rétablit le formulaire', async () => {
  const b = await monter(null, true, async () => { throw new Error('panne') })
  expect(document.querySelector('input[type="file"]')).toBeNull()
  expect(document.body.textContent).toContain('Impossible de vérifier l’avancement')
  b.api.suiviImportCorrespondances.mockResolvedValue(null)
  bouton('Vérifier l’état').click(); await rendu()
  expect(document.querySelector('input[type="file"]')).not.toBeNull()
  expect(b.api.importerCorrespondances).not.toHaveBeenCalled()
})
test('un autre suivi ne remplace pas celui qui a été présenté pour accord', async () => {
  const b = await monter(lot())
  confirmer(); await rendu()
  b.api.suiviImportCorrespondances.mockResolvedValueOnce({ ...lot(), operationId: 'autre' })
  bouton('Vérifier l’état').click(); await rendu()
  expect(document.body.textContent).toContain('Avancement introuvable')
  expect(bouton('Reprendre l’import').disabled).toBe(true)
  expect(b.api.reprendreImportCorrespondances).not.toHaveBeenCalled()
})

test('la limite du bilan porte sur les entretiens distincts, pas sur les lignes', async () => {
  const b = await monter(null)
  const cibles = ['e1', 'e1', 'e2'].map((entretienId, i) => ({ id: String(i), entretienId, titre: entretienId,
    nature: 'texte', actionsPossibles: ['ajouter'], pseudosAvant: [] }))
  b.api.apercuImportCorrespondances.mockResolvedValueOnce({ token: 't', lecture: 'gitlab', lignes: [], cibles, limiteEntretiens: 1 })
  const fichier = document.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(fichier, 'files', { value: [new File(['{}'], 'table.json')] })
  fichier.dispatchEvent(new Event('change')); await rendu()
  const [un, deux, trois, accord] = document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')
  un.click(); deux.click(); await rendu(); accord.click(); await rendu()
  expect(bouton('Confirmer l’import ciblé').disabled).toBe(false)
  trois.click(); await rendu()
  expect(document.body.textContent).toContain('Sélectionnez au maximum 1 entretien')
  expect(accord.checked).toBe(false)
  expect(bouton('Confirmer l’import ciblé').disabled).toBe(true)
  expect(b.api.importerCorrespondances).not.toHaveBeenCalled()
  trois.click(); await rendu()
  expect(bouton('Confirmer l’import ciblé').disabled).toBe(true)
  b.api.importerCorrespondances.mockResolvedValueOnce(lot().bilanPrevu)
  accord.click(); await rendu(); bouton('Confirmer l’import ciblé').click(); await rendu()
  expect(b.api.importerCorrespondances).toHaveBeenCalledExactlyOnceWith('t', {}, [
    { cibleId: '0', action: 'ajouter' }, { cibleId: '1', action: 'ajouter' },
  ], true)
})

test('la lecture seule interdit la reprise, même si le suivi est connu', async () => {
  const b = await monter(lot(), false)
  expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(true)
  bouton('Reprendre l’import').click(); await rendu()
  expect(b.api.reprendreImportCorrespondances).not.toHaveBeenCalled()
})
test('hors ligne, la reprise reste possible sans rouvrir de nouvel import', async () => {
  const b = await monter(lot(), false, undefined, true)
  expect(document.body.textContent).toContain('Vérifiez votre connexion')
  expect(document.querySelector('input[type="file"]')).toBeNull()
  b.api.reprendreImportCorrespondances.mockResolvedValue(lot().bilanPrevu)
  confirmer(); await rendu(); bouton('Reprendre l’import').click(); await rendu()
  expect(b.api.reprendreImportCorrespondances).toHaveBeenCalledExactlyOnceWith('lot-synthétique', true)
  expect(b.repris).toHaveBeenCalledTimes(1)
  expect(b.api.importerCorrespondances).not.toHaveBeenCalled()
})
test('une réponse après destruction du dialogue ne déclenche aucune importation annoncée', async () => {
  const b = await monter(lot())
  let terminer!: (v: unknown) => void
  b.api.reprendreImportCorrespondances.mockImplementation(() => new Promise((resolve) => { terminer = resolve }))
  confirmer(); await rendu(); bouton('Reprendre l’import').click(); await rendu()
  b.app.unmount(); apps.splice(apps.indexOf(b.app), 1)
  terminer(lot().bilanPrevu); await rendu()
  expect(b.importe).not.toHaveBeenCalled()
  expect(b.activite.mock.calls.at(-1)).toEqual([false])
})
