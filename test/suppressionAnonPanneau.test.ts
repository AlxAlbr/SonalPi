// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import PseudonymisationCorpus from '../src/renderer/components/traiter/corpus/PseudonymisationCorpus.vue'
import { fixtureRetraitVarianteAnon } from './fixtures/retraitVarianteAnon'
import { scannerCorpus } from '../src/shared/corpus/scanAnon'
import type { SuiviSuppressionAnon } from '../src/shared/corpus/suppressionAnon'

let modele: ReturnType<typeof modeleDe>
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => modele }))
function modeleDe() {
  const f = fixtureRetraitVarianteAnon(), regles = Object.values(f.corpus.reglesAnon)
  return {
    membership: ref(f.corpus.membership), reglesAnon: ref(regles), scanAnon: ref(scannerCorpus(regles, f.sources)),
    rafraichirScanAnon: vi.fn(async () => true), rafraichirReglesAnon: vi.fn(async () => {}), perimerScanAnon: vi.fn(),
    scanAnonCharge: ref(true), scanAnonPerime: ref(false), scanAnonEnCours: ref(false), scanAnonErreur: ref<string | null>(null),
    paramsAnon: ref({ prioriteValidation: 'corpus' }), majParamsAnon: vi.fn(), lectureSeule: ref(false), badgeVerrou: vi.fn(() => null),
    capacitesDisponibles: ref(true), pseudonymisationLigneEditable: vi.fn(() => true), gesteDisponible: vi.fn(() => true), vue: ref('corpus'), dernierTirage: ref(null),
    fournisseurCourant: ref<string | null>('webdav'), demandeDissociationAnon: ref(null), revisionCorpus: ref(1),
  }
}
const apps: App[] = []
afterEach(() => { apps.splice(0).forEach((a) => a.unmount()); document.body.replaceChildren(); vi.restoreAllMocks() })
async function rendu() { for (let i = 0; i < 6; i++) { await nextTick(); await Promise.resolve() } }
const bouton = (texte: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === texte)
async function monter(entretiens = 0) {
  modele = modeleDe()
  const regleId = modele.reglesAnon.value[0].id
  let suivi: SuiviSuppressionAnon | null = {
    annotations: entretiens * 2, anonymisees: 0, exceptions: 0, inclusesRetirees: 0, inclusesRevelees: 0, entretiens,
    regleRetiree: false, operationId: 'suppression-anon-prive', miroirIncomplet: false, statut: 'partiel', differes: [], nouvellesCibles: [],
    motif: 'Un verrou reste tenu.', demande: { regleId },
  }
  const api = {
    suiviSuppressionAnon: vi.fn(async () => structuredClone(suivi)),
    relireSuiviSuppressionAnon: vi.fn(async () => { throw new Error("Error invoking remote method 'corpus:relireSuiviSuppressionAnon': Error: Le corpus est réservé sur ce poste.") }),
    abandonnerSuppressionAnon: vi.fn(async () => { suivi = null }),
    suiviRetraitVarianteAnon: vi.fn(async () => null), suiviDissociationAnon: vi.fn(async () => null), suiviRenommageAnon: vi.fn(async () => null),
  }
  Object.defineProperty(window, 'sonal', { value: { corpus: api }, configurable: true })
  const host = document.createElement('div'); document.body.append(host)
  const app = createApp({ render: () => h(PseudonymisationCorpus, { actif: true }) })
  apps.push(app); app.mount(host); await rendu()
  return { api }
}

test('une vérification qui échoue affiche sa raison sans empêcher la reprise', async () => {
  await monter()
  expect(document.body.textContent).toContain('Suppression de règle à terminer')
  bouton('Vérifier l’état')!.click(); await rendu()
  expect(document.body.textContent).toContain('La vérification n’a pas abouti : Le corpus est réservé sur ce poste.')
  expect(bouton('Reprendre la suppression')!.disabled).toBe(false)
})

test('abandon confirmé : la règle est conservée et le suivi disparaît', async () => {
  const { api } = await monter(2)
  bouton('Abandonner…')!.click(); await rendu()
  expect(document.body.textContent).toContain('Les choix déjà retirés dans 2 entretien(s) ne seront pas rétablis.')
  expect(api.abandonnerSuppressionAnon).not.toHaveBeenCalled()
  bouton('Abandonner la suppression')!.click(); await rendu()
  expect(api.abandonnerSuppressionAnon).toHaveBeenCalledWith('suppression-anon-prive')
  expect(document.body.textContent).not.toContain('Suppression de règle à terminer')
  expect(document.body.textContent).toContain('Suppression abandonnée : la règle est conservée.')
})

test('abandon annulé : rien n’est envoyé', async () => {
  const { api } = await monter()
  bouton('Abandonner…')!.click(); await rendu()
  bouton('Annuler')!.click(); await rendu()
  expect(api.abandonnerSuppressionAnon).not.toHaveBeenCalled()
  expect(bouton('Abandonner…')).toBeDefined()
})
