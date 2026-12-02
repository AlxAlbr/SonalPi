import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixturePredetection } from '../test/fixtures/predetection'
import { ouvrirSurCorpus } from './util'

async function fauxOpenWebUI() {
  const requetes: Array<{ model: string; messages: Array<{ role: string; content: string }> }> = []
  let suspendre = false
  const serveur = createServer((req, res) => {
    let corps = ''
    req.on('data', (b) => { corps += String(b) })
    req.on('end', () => {
      if (req.url !== '/api/chat/completions' || req.headers.authorization !== 'Bearer cle-synthetique-e2e') {
        res.writeHead(401); res.end(); return
      }
      const contenu = JSON.parse(corps)
      requetes.push(contenu)
      if (suspendre) return
      const content = contenu.messages[0].content.includes('Réponds uniquement par OK.')
        ? 'OK' : JSON.stringify({ propositions: fixturePredetection().propositions })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }] }))
    })
  })
  await new Promise<void>((resolve) => serveur.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/api`, requetes,
    suspendre: () => { suspendre = true },
    fermer: async () => { serveur.closeAllConnections(); await new Promise<void>((resolve) => serveur.close(() => resolve())) },
  }
}

async function preparerInterface(url: string) {
  const banc = await ouvrirSurCorpus('sonal-predetection-ia-')
  const f = fixturePredetection()
  const id = await banc.page.evaluate(async (data) => (await window.sonal.corpus.importer('Récit synthétique', data, [], [], [])).id, f.data)
  const { dir } = await banc.page.evaluate(() => window.sonal.corpus.dossierCourant())
  const chemin = join(dir, 'entretiens', `${id}.json`), avant = readFileSync(chemin, 'utf8')
  await banc.page.getByRole('button', { name: 'Pseudonymisation', exact: true }).click()
  await banc.page.getByRole('button', { name: 'Prédétecter avec l’IA', exact: true }).click()
  const dialogue = banc.page.getByRole('dialog', { name: 'Prédétecter avec l’IA', exact: true })
  await expect(dialogue.getByRole('button', { name: 'Tout désélectionner' })).toBeEnabled()
  await dialogue.getByLabel('URL de l’API').fill(url)
  await dialogue.getByLabel('Clé d’accès').fill('cle-synthetique-e2e')
  await dialogue.getByLabel('Modèle', { exact: true }).fill('modele-synthetique')
  await dialogue.getByRole('button', { name: 'Tout désélectionner' }).click()
  await dialogue.getByRole('checkbox', { name: 'Récit synthétique', exact: true }).check()
  return { ...banc, dialogue, id, chemin, avant }
}

test('Open WebUI simulé : configuration, création directe et bilan court en trois rubriques', async ({}, testInfo) => {
  const serveur = await fauxOpenWebUI()
  const { app, page, dialogue, chemin, avant, id } = await preparerInterface(serveur.url)
  try {
    await app.evaluate(({ ipcMain }) => {
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> })._invokeHandlers
      const original = handlers.get('corpus:scanAnon')!
      const compter = Object.assign((...args: unknown[]) => { compter.appels++; return original(...args) }, { appels: 0 })
      ipcMain.removeHandler('corpus:scanAnon')
      ipcMain.handle('corpus:scanAnon', compter)
    })
    const scansComplets = () => app.evaluate(({ ipcMain }) =>
      (ipcMain as unknown as { _invokeHandlers: Map<string, { appels: number }> })._invokeHandlers.get('corpus:scanAnon')!.appels)
    await expect(dialogue.getByRole('button', { name: 'Analyser et pseudonymiser les cas clairs' })).toBeDisabled()
    expect(serveur.requetes).toHaveLength(0)
    await dialogue.getByRole('button', { name: 'Tester la connexion sans envoyer le corpus' }).click()
    await expect(dialogue.getByRole('status')).toContainText('Connexion réussie')
    expect(serveur.requetes).toHaveLength(1)
    expect(JSON.stringify(serveur.requetes[0])).not.toContain('Jean')
    await expect(dialogue.getByLabel('Clé d’accès')).toHaveValue('')
    await dialogue.getByRole('checkbox', { name: /J’autorise cet envoi/ }).check()
    await dialogue.getByRole('button', { name: 'Analyser et pseudonymiser les cas clairs' }).click()
    await expect(dialogue.locator('.ia-resume')).toContainText('1 occurrence pseudonymisée · 1 à vérifier')
    await expect(dialogue).toContainText('2 règles créées')
    await expect(dialogue.locator('.ia-rubrique')).toHaveCount(3)
    await expect(dialogue.locator('.ia-rubrique[open]')).toHaveCount(0)
    await expect(dialogue.locator('.ia-rubrique > summary')).toHaveText([
      'À remplacer 1', 'À examiner 1', 'Examiné mais non retenu 1',
    ])
    await expect(dialogue.getByText('Les cas incertains et les autres correspondances', { exact: false })).toBeVisible()
    expect(serveur.requetes).toHaveLength(2)
    expect(serveur.requetes[1].model).toBe('modele-synthetique')
    expect(serveur.requetes[1].messages[1].content).toContain('seul vétérinaire du canton')
    expect(serveur.requetes[1].messages[1].content).not.toContain('Karine')
    expect(JSON.parse(readFileSync(chemin, 'utf8')).corpsTexte).toEqual(JSON.parse(avant).corpsTexte)
    const lecture = await page.evaluate(async (id) => window.sonal.corpus.lireEntretien(id), id)
    expect(lecture.ok && lecture.data.annotations).toHaveLength(1)
    expect(lecture.ok && lecture.data.annotations[0]).toMatchObject({ pseudo: 'Paul', etat: 'anonymise' })
    expect(JSON.stringify(await page.evaluate(() => window.sonal.predetection.reglages()))).not.toContain('cle-synthetique-e2e')
    await page.screenshot({ path: testInfo.outputPath('bilan-predetection-ia.png') })
    await dialogue.locator('.ia-rubrique > summary').nth(1).click()
    await expect(dialogue.locator('.ia-rubrique li strong', { hasText: 'seul vétérinaire du canton' })).toBeVisible()
    await expect(dialogue.getByRole('button', { name: 'Créer les règles sélectionnées' })).toHaveCount(0)
    await dialogue.getByRole('button', { name: 'Fermer', exact: true }).click()
    const jean = page.locator('.pseudo-table tbody tr', { hasText: 'Jean' })
    await expect(jean).toBeVisible()
    await expect(jean.locator('.cell-etat')).toHaveText('—')
    await expect(jean.getByLabel('Occurrences non calculées', { exact: true })).toBeVisible()
    await expect(page.getByText('Compteurs non actualisés', { exact: false })).toBeVisible()
    expect(await scansComplets()).toBe(0)
    await page.locator('.actualiser-pseudo').click()
    await expect(jean.locator('.badge.anon')).toHaveText('1')
    await expect(page.locator('.pseudo-table tbody tr', { hasText: 'seul vétérinaire du canton' }).locator('.badge.non')).toHaveText('1')
    await expect(page.getByText('Compteurs non actualisés', { exact: false })).toHaveCount(0)
    expect(await scansComplets()).toBe(1)
  } finally { await app.close(); await serveur.fermer() }
})

test('arrêter une analyse en cours ne crée aucune règle et produit un bilan d’arrêt', async () => {
  const serveur = await fauxOpenWebUI()
  const { app, page, dialogue, chemin, avant } = await preparerInterface(serveur.url)
  try {
    serveur.suspendre()
    await dialogue.getByRole('checkbox', { name: /J’autorise cet envoi/ }).check()
    await dialogue.getByRole('button', { name: 'Analyser et pseudonymiser les cas clairs' }).click()
    await expect.poll(() => serveur.requetes.length).toBe(1)
    await dialogue.getByRole('button', { name: 'Arrêter' }).click()
    await expect(dialogue.locator('.ia-resume')).toContainText('0 occurrence pseudonymisée')
    await expect(dialogue).toContainText('0 règle créée')
    await expect(dialogue).toContainText('Analyse arrêtée.')
    expect(readFileSync(chemin, 'utf8')).toBe(avant)
    expect(await page.evaluate(() => window.sonal.corpus.reglesAnon())).toEqual([])
  } finally { await app.close(); await serveur.fermer() }
})
