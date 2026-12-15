import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../src/main/webdav/client'
import { fixtureLocuteursDistants } from '../test/fixtures/locuteursDistants'
import { lancer, attendreAccueil, fermerAiguillage } from './util'

// Connexion à Nextcloud par le navigateur, puis choix du dossier dans l'application.
// L'ouverture du navigateur est remplacée par une fenêtre Electron cachée, pilotée
// comme le ferait une personne : connexion, puis « Autoriser l'accès ».

const SITE = 'http://localhost:8080'
const BASE = `${SITE}/remote.php/dav/files/max/MonCorpus`

/** Le navigateur du poste est remplacé par une fenêtre cachée de l'application. */
async function intercepterNavigateur(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ shell, BrowserWindow }) => {
    ;(globalThis as { __liensOuverts?: string[] }).__liensOuverts = []
    shell.openExternal = async (url: string) => {
      ;(globalThis as { __liensOuverts?: string[] }).__liensOuverts!.push(url)
      const fenetre = new BrowserWindow({ show: false })
      void fenetre.loadURL(url)
    }
  })
}

const liensOuverts = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(() => (globalThis as { __liensOuverts?: string[] }).__liensOuverts ?? [])

async function autoriserDansNavigateur(app: ElectronApplication): Promise<void> {
  let navigateur: Page | undefined
  await expect.poll(() => {
    navigateur = app.windows().find((fenetre) => fenetre.url().includes('/login/v2'))
    return navigateur !== undefined
  }, { timeout: 30_000 }).toBe(true)
  const fenetre = navigateur!
  await fenetre.waitForLoadState('load')
  await fenetre.locator('form :is(button, input)[type=submit]').first().click()
  await fenetre.locator('input[name=user]').fill('max')
  await fenetre.locator('input[name=password]').fill('max-max-1234')
  await fenetre.locator(':is(button, input)[type=submit]').first().click()
  await fenetre.locator('form[action*="grant"] :is(button, input)[type=submit]').click()
  await expect(fenetre.locator('body')).toContainText(/Compte connecté|Account connected/, { timeout: 30_000 })
}

async function ouvrirDossiers(page: Page, ...noms: string[]): Promise<void> {
  for (const nom of noms) {
    await page.locator('.modale-distant .dossier, .modale-nouveau-distant .dossier').filter({ hasText: nom }).click()
  }
}

test.describe('connexion Nextcloud par le navigateur', () => {
  test.beforeEach(async () => {
    const pret = await fetch(`${SITE}/status.php`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok).catch(() => false)
    test.skip(!pret, 'Banc Nextcloud absent.')
  })

  test('ouvrir un corpus en parcourant ses dossiers, sans saisir d’adresse ni de mot de passe', async () => {
    test.setTimeout(300_000)
    const parent = new ClientWebDAV({ baseUrl: BASE, identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
    const nom = `nav-${randomUUID()}`
    const dossier = `sonde/${nom}`
    await parent.creerDossier('sonde').catch(() => {})
    await parent.creerDossier(dossier)
    const client = new ClientWebDAV({ ...parent.config, baseUrl: `${BASE}/${dossier}` })
    const f = fixtureLocuteursDistants()
    await client.creerDossier('entretiens'); await client.creerDossier('verrous')
    await client.putTexte('corpus.crp', JSON.stringify(f.corpus), { ifNoneMatch: '*' })
    for (const s of f.sources()) await client.putTexte(`entretiens/${s.id}.json`, s.contenu, { ifNoneMatch: '*' })

    const profil = mkdtempSync(join(tmpdir(), 'sonal-e2e-nav-nextcloud-'))
    const app = await lancer(profil)
    try {
      await intercepterNavigateur(app)
      const page = await app.firstWindow()
      await attendreAccueil(page)
      await page.locator('.carte-demo.distant-corpus').click()
      const modale = page.locator('.modale-distant')

      // Aucun champ de mot de passe : seule la connexion dans le navigateur est proposée.
      await expect(modale.locator('input[type=password]')).toHaveCount(0)
      await modale.locator('input[type=text]').fill(SITE)
      await modale.getByRole('button', { name: 'Continuer' }).click()
      await expect(modale).toContainText('Terminez la connexion dans votre navigateur')
      await autoriserDansNavigateur(app)

      await expect(modale).toContainText('Connecté : max', { timeout: 30_000 })
      await ouvrirDossiers(page, 'MonCorpus', 'sonde', nom)
      await expect(modale).toContainText('Un corpus Sonal se trouve dans ce dossier')
      await modale.getByRole('button', { name: 'Ouvrir ce corpus' }).click()
      await fermerAiguillage(page, 'entretiens', 120_000)
      await expect(page.locator('.carte-ent').filter({ hasText: 'Entretien C' })).toBeVisible({ timeout: 90_000 })
      expect(await liensOuverts(app)).toHaveLength(1)

      // Le corpus ouvert apparaît aussitôt dans les récents de l'accueil.
      await page.getByRole('button', { name: 'Accueil', exact: true }).click()
      await expect(page.locator('.recents .recent').filter({ hasText: 'MonCorpus' }).first()).toBeVisible()
    } finally {
      await app.close()
      await parent.supprimer(dossier).catch(() => {})
      rmSync(profil, { recursive: true, force: true })
    }
  })

  test('créer un corpus à la racine ou dans un dossier choisi : le nouveau corpus rejoint les récents', async () => {
    test.setTimeout(300_000)
    const parent = new ClientWebDAV({ baseUrl: BASE, identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
    const nom = `Nav création ${randomUUID().slice(0, 8)}`
    await parent.creerDossier('sonde').catch(() => {})
    const profil = mkdtempSync(join(tmpdir(), 'sonal-e2e-nav-creation-'))
    const app = await lancer(profil)
    try {
      await intercepterNavigateur(app)
      const page = await app.firstWindow()
      await attendreAccueil(page)
      await page.locator('.carte-demo.nouveau-corpus-distant').first().click()
      const modale = page.locator('.modale-nouveau-distant')
      await expect(modale).toBeVisible()
      await modale.locator('input[type=text]').first().fill(SITE)
      await modale.getByRole('button', { name: 'Continuer' }).click()
      await autoriserDansNavigateur(app)
      await expect(modale).toContainText('Connecté : max', { timeout: 30_000 })

      // Dès la racine, la phrase d'emplacement est visible : aucun sous-dossier n'est obligatoire.
      await expect(modale).toContainText('Le corpus sera créé dans un nouveau dossier de « Mes fichiers »')
      await ouvrirDossiers(page, 'MonCorpus', 'sonde')
      await expect(modale).toContainText('Le corpus sera créé dans un nouveau dossier de « MonCorpus/sonde »')
      await modale.locator('input.champ-nom').fill(nom)
      await modale.getByRole('button', { name: 'Créer le corpus et l’ouvrir' }).click()
      await fermerAiguillage(page, 'entretiens', 120_000)
      await expect(page.locator('.corpus-ecran')).toBeVisible({ timeout: 90_000 })
      await page.getByRole('button', { name: 'Accueil', exact: true }).click()
      await expect(page.locator('.recents .recent').filter({ hasText: nom }).first()).toBeVisible()
    } finally {
      await app.close()
      await parent.supprimer(`sonde/${nom}`).catch(() => {})
      rmSync(profil, { recursive: true, force: true })
    }
  })
})
