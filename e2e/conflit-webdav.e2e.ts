import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../src/main/webdav/client'
import { fixtureLocuteursDistants } from '../test/fixtures/locuteursDistants'
import { lancer, attendreAccueil, fermerAiguillage } from './util'

// Entretien modifié sur le serveur pendant son ouverture : l'entretien ouvert ne change pas
// et rien n'est envoyé tant que l'utilisateur n'a pas choisi la version à garder.

const BASE = 'http://localhost:8080/remote.php/dav/files/max/MonCorpus'

/** Lecture côté test : le serveur refuse parfois brièvement un fichier qu'il vient d'écrire. */
async function lire(client: ClientWebDAV, chemin: string): Promise<string> {
  for (let essai = 0; ; essai++) {
    try { return await client.getTexte(chemin) } catch (e) {
      if (essai >= 5) throw e
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
}

async function connecter(page: Page, url: string) {
  await attendreAccueil(page); await page.locator('.carte-demo.distant-corpus').click()
  await page.locator('.modale-distant .lien-saisie').click()
  await page.locator('.modale-distant input.champ').nth(0).fill(url)
  await page.locator('.modale-distant input.champ').nth(1).fill('max')
  await page.locator('.modale-distant input[type=password]').fill('max-max-1234')
  await page.locator('.modale-distant .valider').click()
  await expect(page.locator('.modale-distant .comptes')).toBeVisible({ timeout: 90_000 })
  const secrets = page.locator('.modale-distant .secret-compte')
  for (let i = 0; i < await secrets.count(); i++) await secrets.nth(i).fill('max-max-1234')
  await page.locator('.modale-distant .mini.ouvrir').first().click()
  await fermerAiguillage(page, 'entretiens', 120_000)
}

/** Ouvre l'entretien C, y tape du texte, puis le modifie sur le serveur comme depuis le site. */
async function preparerConflit(): Promise<{ app: ElectronApplication; page: Page; client: ClientWebDAV; nettoyer: () => Promise<void> }> {
  const parent = new ClientWebDAV({ baseUrl: BASE, identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
  const dossier = `sonde/conflit-electron-${randomUUID()}`
  await parent.creerDossier('sonde').catch(() => {}); await parent.creerDossier(dossier)
  const client = new ClientWebDAV({ ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` }), f = fixtureLocuteursDistants()
  await client.creerDossier('entretiens'); await client.creerDossier('verrous')
  await client.putTexte('corpus.crp', JSON.stringify(f.corpus), { ifNoneMatch: '*' })
  for (const s of f.sources()) await client.putTexte(`entretiens/${s.id}.json`, s.contenu, { ifNoneMatch: '*' })
  const profil = mkdtempSync(join(tmpdir(), 'sonal-e2e-conflit-webdav-')), app = await lancer(profil)
  const nettoyer = async () => { await app.close(); await parent.supprimer(dossier).catch(() => {}); rmSync(profil, { recursive: true, force: true }) }
  const page = await app.firstWindow()
  await connecter(page, client.config.baseUrl)
  await page.locator('.carte-ent').filter({ hasText: 'Entretien C' }).locator('.crayon').click()
  await expect(page.locator('.entretien-ecran')).toBeVisible({ timeout: 90_000 })
  await page.locator('.editeur').click(); await page.keyboard.press('Control+Home'); await page.keyboard.insertText('LOCAL ')
  await page.waitForTimeout(2000)
  const distant = JSON.parse(await lire(client, 'entretiens/C.json'))
  distant.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ÉCRIT SUR LE SITE' }] }] }
  await client.putTexte('entretiens/C.json', JSON.stringify(distant))
  // Signalé à la vérification suivante, sans toucher à l'entretien ouvert.
  await expect(page.locator('.conflit-distant')).toBeVisible({ timeout: 100_000 })
  await expect(page.locator('.editeur')).toContainText('LOCAL')
  await expect(page.locator('.editeur')).not.toContainText('ÉCRIT SUR LE SITE')
  return { app, page, client, nettoyer }
}

test.describe('entretien modifié sur le serveur pendant son ouverture', () => {
  test.beforeEach(async () => {
    const pret = await fetch('http://localhost:8080/status.php', { signal: AbortSignal.timeout(800) }).then((r) => r.ok).catch(() => false)
    test.skip(!pret, 'Banc Nextcloud absent.')
  })

  test('garder ma version : elle remplace celle du serveur ; le renommage d’un locuteur reste lisible pendant l’envoi', async () => {
    test.setTimeout(400_000)
    const { page, client, nettoyer } = await preparerConflit()
    try {
      const bandeau = page.locator('.conflit-distant')
      await bandeau.getByRole('button', { name: 'Voir les différences' }).click()
      const comparaison = page.getByRole('dialog', { name: 'Différences avec la version du serveur' })
      await expect(comparaison).toContainText('ÉCRIT SUR LE SITE')
      await comparaison.getByRole('button', { name: 'Fermer' }).click()
      await bandeau.getByRole('button', { name: 'Garder ma version' }).click()
      await bandeau.getByRole('button', { name: 'Oui, remplacer la version du serveur' }).click()
      await expect(bandeau).toHaveCount(0, { timeout: 60_000 })
      await expect.poll(async () => JSON.stringify(JSON.parse(await lire(client, 'entretiens/C.json')).corpsTexte), { timeout: 60_000 }).toContain('LOCAL')

      await page.getByRole('button', { name: 'Modifier les locuteurs', exact: true }).click()
      const champ = page.getByRole('dialog', { name: 'Gestion des locuteurs', exact: true }).locator('.nom-loc').first()
      await champ.fill('Bob renommé'); await champ.press('Enter')
      await expect(page.locator('.locuteurs-coder .nom-attribution').first()).toHaveText('Bob renommé')
      await expect(page.locator('.locuteurs-coder').getByRole('button', { name: 'Modifier les locuteurs', exact: true })).toBeVisible()
      await expect.poll(async () => JSON.parse(await lire(client, 'entretiens/C.json')).participations[0].nom, { timeout: 60_000 }).toBe('Bob renommé')
    } finally {
      await nettoyer()
    }
  })

  test('prendre la version du serveur : elle remplace celle de l’écran, sans rien renvoyer', async () => {
    test.setTimeout(400_000)
    const { page, client, nettoyer } = await preparerConflit()
    try {
      const bandeau = page.locator('.conflit-distant')
      await bandeau.getByRole('button', { name: 'Prendre la version du serveur' }).click()
      await bandeau.getByRole('button', { name: 'Oui, abandonner mes modifications' }).click()
      await expect(bandeau).toHaveCount(0, { timeout: 60_000 })
      await expect(page.locator('.editeur')).toContainText('ÉCRIT SUR LE SITE')
      await expect(page.locator('.editeur')).not.toContainText('LOCAL')
      await page.waitForTimeout(3000)
      expect(JSON.stringify(JSON.parse(await lire(client, 'entretiens/C.json')).corpsTexte)).not.toContain('LOCAL')
    } finally {
      await nettoyer()
    }
  })
})
