// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, h, type App } from 'vue'
import ConnexionNextcloud from '../src/renderer/components/accueil/ConnexionNextcloud.vue'
import type { ApiWebDAV, ConnexionNextcloudPublique, ContenuDossierNextcloud } from '../src/shared/webdav'

const injection = vi.hoisted(() => ({ contexte: {} as Record<string, unknown> }))
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => injection.contexte }))
const apps: App[] = []
afterEach(() => {
  apps.splice(0).forEach((app) => app.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const SERVEUR = { urlServeur: 'https://nuage.example.org', nom: 'nuage.example.org', origine: 'poste' as const }
const connexion: ConnexionNextcloudPublique = {
  sessionId: 'session-1',
  urlServeur: 'https://nuage.example.org',
  utilisateur: 'moi',
}
const racine: ContenuDossierNextcloud = {
  chemin: '',
  dossiers: [{ nom: 'Projets', chemin: 'Projets' }],
  contientCorpus: false,
}
const projets: ContenuDossierNextcloud = { chemin: 'Projets', dossiers: [], contientCorpus: true }
const racineAvecCorpus: ContenuDossierNextcloud = { ...racine, contientCorpus: true }

async function monter(mode: 'ouvrir' | 'creer', webdav: Partial<ApiWebDAV>) {
  const ouvrirCorpusNextcloudChoisi = vi.fn(async () => undefined)
  injection.contexte = { ouvrirCorpusNextcloudChoisi }
  ;(window as any).sonal = { webdav: { serveursConnus: async () => [SERVEUR], ...webdav } }
  const evenements = { fermer: vi.fn(), connexion: vi.fn(), chemin: vi.fn() }
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp({
    render: () => h(ConnexionNextcloud, {
      mode,
      onFermer: evenements.fermer,
      'onUpdate:connexion': evenements.connexion,
      'onUpdate:chemin': evenements.chemin,
    }),
  })
  apps.push(app)
  app.mount(host)
  return { host, ouvrirCorpusNextcloudChoisi, ...evenements }
}

const attendreQue = (condition: () => unknown) =>
  vi.waitFor(() => { if (!condition()) throw new Error('condition non remplie') })
const cliquer = (host: HTMLElement, selecteur: string) => host.querySelector<HTMLButtonElement>(selecteur)!.click()
const texte = (host: HTMLElement) => host.textContent?.replace(/\s+/g, ' ') ?? ''
const serveursAffiches = (host: HTMLElement) =>
  [...host.querySelectorAll('.serveur-nom')].map((n) => n.textContent?.trim())
const bouton = (host: HTMLElement, libelle: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === libelle)

test('connexion par le navigateur puis ouverture du corpus choisi', async () => {
  let terminer: (valeur: { ok: true; connexion: ConnexionNextcloudPublique }) => void = () => {}
  const parcourir = vi.fn(async (_session: string, chemin: string) => chemin ? projets : racine)
  const b = await monter('ouvrir', {
    demarrerConnexion: vi.fn(async () => ({ etat: 'attente' as const, tentativeId: 't1', lien: 'https://nuage.example.org/login/v2/flow/x' })),
    attendreConnexion: vi.fn(() => new Promise((resolve) => { terminer = resolve as typeof terminer })),
    parcourir,
  })
  await attendreQue(() => serveursAffiches(b.host).length === 1)
  expect(serveursAffiches(b.host)).toEqual(['Se connecter à nuage.example.org'])
  expect(bouton(b.host, 'Autre serveur…')).toBeDefined()
  expect(b.host.querySelector('input')).toBeNull()

  cliquer(b.host, '.serveur')
  await attendreQue(() => texte(b.host).includes('Terminez la connexion dans votre navigateur'))

  terminer({ ok: true, connexion })
  await attendreQue(() => b.host.querySelector('.dossier'))
  expect(parcourir).toHaveBeenCalledWith('session-1', '')
  expect(b.connexion).toHaveBeenCalledWith(connexion)
  expect(texte(b.host)).toContain('Connecté : moi')
  expect(b.host.querySelector('.dossier')?.textContent).toContain('Projets')
  expect(bouton(b.host, 'Ouvrir ce corpus')).toBeUndefined()

  cliquer(b.host, '.dossier')
  await attendreQue(() => bouton(b.host, 'Ouvrir ce corpus'))
  expect(parcourir).toHaveBeenLastCalledWith('session-1', 'Projets')
  expect(b.chemin).toHaveBeenLastCalledWith('Projets')

  bouton(b.host, 'Ouvrir ce corpus')!.click()
  await attendreQue(() => b.fermer.mock.calls.length === 1)
  expect(b.ouvrirCorpusNextcloudChoisi).toHaveBeenCalledWith('session-1', 'Projets')
})

test('un compte déjà enregistré évite le navigateur', async () => {
  const b = await monter('ouvrir', {
    demarrerConnexion: vi.fn(async () => ({ etat: 'connecte' as const, connexion })),
    parcourir: vi.fn(async () => racine),
  })
  await attendreQue(() => serveursAffiches(b.host).length === 1)
  cliquer(b.host, '.serveur')
  await attendreQue(() => texte(b.host).includes('Connecté : moi'))
  expect(texte(b.host)).not.toContain('Terminez la connexion')
})

test('annuler pendant l’attente prévient le serveur et revient au choix', async () => {
  const annulerConnexion = vi.fn(async () => undefined)
  const b = await monter('ouvrir', {
    demarrerConnexion: vi.fn(async () => ({ etat: 'attente' as const, tentativeId: 't1', lien: 'https://nuage.example.org/login/v2/flow/x' })),
    attendreConnexion: vi.fn(() => new Promise(() => {})),
    annulerConnexion,
  })
  await attendreQue(() => serveursAffiches(b.host).length === 1)
  cliquer(b.host, '.serveur')
  await attendreQue(() => b.host.querySelector('.annuler-connexion'))
  cliquer(b.host, '.annuler-connexion')
  await attendreQue(() => serveursAffiches(b.host).length === 1)
  expect(annulerConnexion).toHaveBeenCalledWith('t1')
})

test('sans serveur connu, seule l’adresse du site est demandée', async () => {
  const detecterServeur = vi.fn(async () => ({ ok: false as const, note: 'Ce serveur n’a pas été reconnu comme un Nextcloud.' }))
  const b = await monter('ouvrir', { serveursConnus: async () => [], detecterServeur })
  await attendreQue(() => b.host.querySelector('input[type="text"]'))
  const champ = b.host.querySelector<HTMLInputElement>('input[type="text"]')!
  expect(champ.placeholder).toBe('nuage.exemple.org')
  expect(b.host.querySelector('input[type="password"]')).toBeNull()

  champ.value = 'exemple.org'
  champ.dispatchEvent(new Event('input'))
  b.host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
  await attendreQue(() => b.host.querySelector('[role="alert"]'))
  expect(detecterServeur).toHaveBeenCalledWith('exemple.org')
  expect(b.host.querySelector('[role="alert"]')?.textContent).toContain('pas été reconnu')
})

test('en création, l’emplacement est annoncé dès la racine et aucun sous-dossier n’est imposé', async () => {
  const b = await monter('creer', {
    demarrerConnexion: vi.fn(async () => ({ etat: 'connecte' as const, connexion })),
    parcourir: vi.fn(async () => racine),
  })
  await attendreQue(() => serveursAffiches(b.host).length === 1)
  cliquer(b.host, '.serveur')
  await attendreQue(() => texte(b.host).includes('Le corpus sera créé'))
  expect(b.connexion).toHaveBeenCalledWith(connexion)
  expect(b.chemin).toHaveBeenLastCalledWith('')
  expect(texte(b.host)).toContain('Le corpus sera créé dans un nouveau dossier de « Mes fichiers »')
  expect(texte(b.host)).toContain('Pour choisir un autre emplacement, ouvrez un dossier')
  expect(b.host.querySelector('.alerte-emplacement')).toBeNull()
  expect(bouton(b.host, 'Ouvrir ce corpus')).toBeUndefined()
})

test('en création, un dossier qui contient déjà un corpus ne parle pas d’ouvrir : il invite à changer d’emplacement', async () => {
  const b = await monter('creer', {
    demarrerConnexion: vi.fn(async () => ({ etat: 'connecte' as const, connexion })),
    parcourir: vi.fn(async () => racineAvecCorpus),
  })
  await attendreQue(() => serveursAffiches(b.host).length === 1)
  cliquer(b.host, '.serveur')
  await attendreQue(() => b.host.querySelector('.alerte-emplacement'))
  expect(texte(b.host)).toContain('Le corpus sera créé dans un nouveau dossier de « Mes fichiers »')
  expect(b.host.querySelector('.alerte-emplacement')?.textContent).toContain('choisissez plutôt un autre emplacement')
  expect(texte(b.host)).not.toContain('ouvrez-le plutôt')
  expect(bouton(b.host, 'Ouvrir ce corpus')).toBeUndefined()
})
