// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, nextTick, ref, type App } from 'vue'
import CorpusDistant from '../src/renderer/components/accueil/CorpusDistant.vue'
import type { DestinationWebDAVPublic } from '../src/shared/webdav'
import type { DestinationGitLabPublic } from '../src/shared/gitlab'

const injection = vi.hoisted(() => ({ contexte: {} as Record<string, unknown> }))
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => injection.contexte }))
const apps: App[] = []
afterEach(() => {
  apps.splice(0).forEach((app) => app.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const compteGitLab = {
  id: 'c1', urlInstance: 'https://gitlab.exemple.org', utilisateur: 'devrieju',
  authentification: 'oauth' as const, connecte: true, aRafraichir: false, scopes: ['api'],
}
const etatGitLab = {
  urlInstance: 'https://gitlab.exemple.org', applicationConnue: true, uriCallback: '', comptes: [compteGitLab],
}

const compte = (id: string, nom: string, dossier: string, utilisateur = 'devrieju'): DestinationWebDAVPublic => ({
  fournisseur: 'webdav',
  id,
  nom,
  urlServeur: `https://cloud.example.org/remote.php/dav/files/${utilisateur}/${dossier}`,
  utilisateur,
  motDePasseDisponible: true,
})

async function monter(comptes: DestinationWebDAVPublic[], gitlab: DestinationGitLabPublic[] = [], fournisseurInitiale?: 'gitlab') {
  const ouvrirCorpusWebDAV = vi.fn(async () => undefined)
  const enregistrerEtOuvrirGitLab = vi.fn(async () => true)
  injection.contexte = {
    ouvrirCorpusWebDAV,
    ouvrirDestinationGitLab: vi.fn(),
    enregistrerEtOuvrirGitLab,
    oublierDestinationWebDAV: vi.fn(async () => []),
    ouvrirRepriseMigrationGitLab: vi.fn(),
    ouvrirCorpusNextcloudChoisi: vi.fn(),
    modaleNouveauCorpus: ref(false),
  }
  ;(window as any).sonal = {
    webdav: { lister: async () => comptes, serveursConnus: async () => [] },
    gitlab: {
      lister: async () => gitlab,
      serveursConnus: async () => [{ nom: 'gitlab.exemple.org', urlInstance: 'https://gitlab.exemple.org', applicationConnue: true }],
      etat: async () => etatGitLab,
      listerProjets: async () => [{ nom: 'Équipe / Terrain', chemin: 'equipe/terrain', url: 'https://gitlab.exemple.org/equipe/terrain' }],
      preparerProjet: async (demande: { urlProjet: string; compteId: string }) => ({
        compteId: demande.compteId, urlInstance: 'https://gitlab.exemple.org', utilisateur: 'devrieju',
        projetId: 7, nomProjet: 'Terrain', branche: 'main',
      }),
    },
    distant: { stockageSecuriseDisponible: async () => true },
    migrer: { gitlab: { listerSuivis: async () => [] } },
  }
  // La fenêtre est téléportée dans le body : c'est lui qu'on interroge.
  const host = document.body
  const app = createApp(CorpusDistant, { fournisseurInitiale })
  apps.push(app)
  app.mount(document.body.appendChild(document.createElement('div')))
  await vi.waitFor(() => { if (!host.querySelector('.comptes li')) throw new Error('liste absente') })
  return { host, ouvrirCorpusWebDAV, enregistrerEtOuvrirGitLab }
}

test('la liste présente les corpus par leur nom, avec le compte sur chaque carte', async () => {
  const b = await monter([
    compte('b', 'Terrain été', 'Terrain%20%C3%A9t%C3%A9'),
    compte('a', 'Entretiens 2025', 'Entretiens2025'),
    compte('c', 'Autre équipe', 'Equipe', 'martin'),
  ])
  expect(b.host.querySelector('.bloc-comptes .q-lbl')?.textContent).toBe('Vos corpus en ligne')
  const cartes = [...b.host.querySelectorAll('.comptes li')]
  expect(cartes.map((c) => c.querySelector('.compte-user')?.textContent)).toEqual([
    'Autre équipe', 'Entretiens 2025', 'Terrain été',
  ])
  expect(cartes.map((c) => c.querySelector('.compte-url')?.textContent)).toEqual([
    'martin · cloud.example.org', 'devrieju · cloud.example.org', 'devrieju · cloud.example.org',
  ])
  expect(cartes[1].querySelector('.compte-info')?.getAttribute('title')).toContain('/Entretiens2025')
})

test('annuler le téléchargement rend le choix disponible sans afficher un refus', async () => {
  const b = await monter([compte('a', 'Entretiens 2025', 'Entretiens2025')])
  const ouverture = Promise.withResolvers<undefined>()
  b.ouvrirCorpusWebDAV.mockReturnValueOnce(ouverture.promise)
  const bouton = b.host.querySelector<HTMLButtonElement>('.mini.ouvrir')!
  bouton.click()
  await nextTick()
  expect(bouton.disabled).toBe(true)
  ouverture.reject(new Error("Error invoking remote method 'webdav:ouvrir': Error: Ouverture annulée."))
  await vi.waitFor(() => {
    expect(b.ouvrirCorpusWebDAV).toHaveBeenCalledOnce()
    expect(bouton.disabled).toBe(false)
    expect(b.host.textContent).not.toContain('Ouverture annulée')
  })
  bouton.click()
  await vi.waitFor(() => expect(b.ouvrirCorpusWebDAV).toHaveBeenCalledTimes(2))
})

test('ouvrir une carte ouvre ce corpus précis', async () => {
  const b = await monter([compte('a', 'Entretiens 2025', 'Entretiens2025'), compte('b', 'Terrain été', 'Terrain')])
  const cartes = [...b.host.querySelectorAll<HTMLElement>('.comptes li')]
  cartes[1].querySelector<HTMLButtonElement>('.mini.ouvrir')!.click()
  await vi.waitFor(() => expect(b.ouvrirCorpusWebDAV).toHaveBeenCalledWith('b', undefined))
})

test('l’onglet GitLab présente aussi les corpus par leur nom, avec le compte sur chaque carte', async () => {
  const destination = (id: string, nom: string): DestinationGitLabPublic => ({
    fournisseur: 'gitlab', id, compteId: 'compte-1', urlInstance: 'https://gitlab.example.org',
    utilisateur: 'devrieju', authentification: 'oauth', projetId: 7, nomProjet: 'equipe/terrain', nom,
    branche: 'main', racine: '', connexionDisponible: true, baseMedia: null,
  })
  const b = await monter([], [destination('d2', 'Terrain été'), destination('d1', 'Entretiens 2025')], 'gitlab')
  const cartes = [...b.host.querySelectorAll('.comptes li')]
  expect(cartes.map((c) => c.querySelector('.compte-user')?.textContent)).toEqual(['Entretiens 2025', 'Terrain été'])
  expect(cartes[0].querySelector('.compte-url')?.textContent?.replace(/s+/g, ' ').trim()).toBe('devrieju · gitlab.example.org')
  expect(cartes[0].querySelector('.compte-info')?.getAttribute('title')).toContain('equipe/terrain')
})

