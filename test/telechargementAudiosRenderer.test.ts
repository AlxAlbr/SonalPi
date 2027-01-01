// @vitest-environment happy-dom
import { expect, onTestFinished, test, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'
import TelechargementAudios from '../src/renderer/components/distant/TelechargementAudios.vue'

const injection = vi.hoisted(() => ({ contexte: {} as Record<string, unknown> }))
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => injection.contexte }))

async function ouvrir(tailleReelle = 12000000) {
  const vue = ref('corpus')
  const bilanAudios = vi.fn(async (_id: string, tous: boolean) => ({
    demande: 'test', total: tous ? 3 : 1, disponibles: tous ? 1 : 0, aTelecharger: tous ? 2 : 1,
    indisponibles: 0, entretienDisponible: true, tailleEntretien: tailleReelle, tailleLot: tous ? 50000000 : tailleReelle,
  }))
  const telechargerAudio = vi.fn(async () => true)
  vi.stubGlobal('sonal', { distant: { bilanAudios, telechargerAudio, annulerAudios: vi.fn(async () => {}) } })
  injection.contexte = {
    vue, fournisseurCourant: ref('webdav'), idDistantCourant: ref('classe'), ouvertId: ref('a'),
    meta: { audioDistant: { chemin: 'a.wav', taille: 12000000 } }, etatAudioOuvert: ref({ etat: 'distant' }),
    demandeAudios: ref(0), progressionDistant: ref(null), majAudioEntretien: vi.fn(), rafraichirAudios: vi.fn(),
  }
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(TelechargementAudios)
  app.mount(host)
  onTestFinished(() => { app.unmount(); host.remove(); vi.unstubAllGlobals() })
  vue.value = 'entretien'
  await nextTick()
  const cliquer = (texte: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(texte))!.click()
  return { host, cliquer, bilanAudios, telechargerAudio }
}

test('la taille affichée vient de l’entretien, continuer sans audio ne consulte pas le serveur', async () => {
  const b = await ouvrir()
  expect(b.host.textContent).toContain('12 Mo')
  b.cliquer('Continuer sans')
  await nextTick()
  expect(b.bilanAudios).not.toHaveBeenCalled()
  expect(b.telechargerAudio).not.toHaveBeenCalled()
})

test('seul le choix collectif demande le bilan complet, puis attend la confirmation', async () => {
  const b = await ouvrir()
  b.cliquer('Télécharger tous')
  await vi.waitFor(() => expect(b.host.textContent).toContain('50 Mo'))
  expect(b.bilanAudios).toHaveBeenCalledExactlyOnceWith('a', true)
  expect(b.telechargerAudio).not.toHaveBeenCalled()
  b.cliquer('Confirmer')
  await vi.waitFor(() => expect(b.telechargerAudio.mock.calls).toEqual([['test', 0], ['test', 1]]))
})

test('le choix individuel vérifie un seul fichier et signale une taille modifiée avant de le télécharger', async () => {
  const b = await ouvrir(90000000)
  b.cliquer('Télécharger cet enregistrement')
  await vi.waitFor(() => expect(b.host.textContent).toContain('90 Mo'))
  expect(b.bilanAudios).toHaveBeenCalledExactlyOnceWith('a', false)
  expect(b.telechargerAudio).not.toHaveBeenCalled()
  b.cliquer('Confirmer')
  await vi.waitFor(() => expect(b.telechargerAudio).toHaveBeenCalledExactlyOnceWith('test', 0))
})
