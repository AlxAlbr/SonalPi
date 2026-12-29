/// <reference lib="dom" />
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { ClientWebDAV } from '../src/main/webdav/client'
import { observerInterruption } from './interruptionAnonWebDAV'
import { ProviderFilesLock } from '../src/main/verrous/providerFilesLock'
import { ProviderPutConditionnel } from '../src/main/verrous/providerPutConditionnel'
import { fixtureDissociationAnon as fixtureSuppressionAnon } from '../test/fixtures/dissociationAnon'
import { lancer, attendreAccueil, fermerAiguillage, retourCorpus } from './util'

type Sonde = { perte: 'aucune' | 'finale' | 'kill' | 'prise'; accepte: boolean; publies: string[]; probes: Array<{ methode: string; chemin: string; statut: number; authConforme: boolean }> }
async function instrumenter(app: ElectronApplication, racine: string, perte: Sonde['perte'] = 'aucune', retarderPremiereCible = false) {
  await app.evaluate((_electron, args) => {
    const g = globalThis as typeof globalThis & { sondeSuppression: Sonde }
    const original = g.fetch
    g.sondeSuppression = { perte: args.perte, accepte: false, publies: [], probes: [] }
    g.fetch = async (url, init) => {
      const adresse = url instanceof Request ? url.url : String(url), methode = init?.method ?? (url instanceof Request ? url.method : 'GET')
      const id = adresse.startsWith(`${args.racine}/entretiens/`) || adresse === `${args.racine}/corpus.crp` ? adresse.split('/').at(-1)! : ''
      const s = g.sondeSuppression
      if (s.perte === 'finale' && s.accepte && id === 'corpus.crp' && methode === 'GET') throw new Error('Relecture synthétique indisponible')
      const r = await original(url, init)
      if (adresse.startsWith(args.racine)) {
        const auth = new Headers(init?.headers ?? (url instanceof Request ? url.headers : undefined)).get('Authorization')
        s.probes.push({ methode, chemin: adresse.slice(args.racine.length), statut: r.status,
          authConforme: auth === `Basic ${Buffer.from('max:max-max-1234').toString('base64')}` })
      }
      if (s.perte === 'prise' && r.ok && (methode === 'LOCK' && id === 'e2.json'
        || methode === 'PUT' && adresse === `${args.racine}/verrous/e2.lock.json`)) {
        s.accepte = true; await r.body?.cancel(); await new Promise(() => {})
      }
      if (id && methode === 'PUT' && r.ok) {
        const retrait = id === 'corpus.crp' && !JSON.parse(init!.body as string).suppressionAnon
        s.publies.push(id === 'corpus.crp' ? retrait ? 'retrait' : 'barriere' : id)
        // Dépasse le délai du tirage automatique pendant une publication réelle.
        if (args.retarderPremiereCible && id === 'e1.json' && s.publies.filter((p) => p === id).length === 1) await new Promise((r) => setTimeout(r, 65_000))
        if (s.perte === 'finale' && retrait || s.perte === 'kill' && id === 'e1.json') {
          s.accepte = true; await r.body?.cancel()
          if (s.perte === 'kill') await new Promise(() => {})
          throw new Error('Réponse synthétique perdue')
        }
      }
      return r
    }
  }, { racine, perte, retarderPremiereCible })
}
async function connecter(page: Page, url: string, nouveau = true, app?: ElectronApplication) {
  await attendreAccueil(page); await page.locator('.carte-demo.distant-corpus').click()
  if (nouveau) {
    await page.locator('.modale-distant .lien-saisie').click()
    await page.locator('.modale-distant input.champ').nth(0).fill(url)
    await page.locator('.modale-distant input.champ').nth(1).fill('max')
    await page.locator('.modale-distant input[type=password]').fill('max-max-1234')
    await page.locator('.modale-distant .valider').click()
  }
  try { await expect(page.locator('.modale-distant .comptes')).toBeVisible({ timeout: 30_000 }) }
  catch (e) {
    const probes = app ? await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.probes) : []
    throw new Error(`Connexion du banc refusée : ${JSON.stringify(probes)} ; ${String(e)}`)
  }
  const secrets = page.locator('.modale-distant .secret-compte')
  for (let i = 0; i < await secrets.count(); i++) await secrets.nth(i).fill('max-max-1234')
  await page.locator('.modale-distant .mini.ouvrir').first().click()
  // Première ouverture de ce corpus sur le poste : l'aiguillage mène aux entretiens.
  if (nouveau) await fermerAiguillage(page, 'entretiens', 120_000)
  await expect(page.locator('.corpus-ecran')).toBeVisible({ timeout: 90_000 })
  await page.locator('.onglets-corpus').getByRole('button', { name: 'Pseudonymisation', exact: true }).click()
}
async function dialogue(page: Page) {
  await page.getByRole('button', { name: 'Supprimer partout Karine', exact: true }).click()
  const modal = page.getByRole('dialog', { name: /^(Supprimer la règle|Suppression à terminer)/ })
  await expect(modal).toBeVisible(); return modal
}
async function preparer(page: Page) {
  const modal = await dialogue(page)

  await expect(modal).toContainText('Les noms d’origine pourront redevenir visibles', { timeout: 90_000 })
  await expect(modal.getByRole('checkbox')).toHaveCount(0)
  return modal
}
async function banc(port: number) {
  const base = `http://localhost:${port}`
  const parent = new ClientWebDAV({ baseUrl: `${base}/remote.php/dav/files/max/MonCorpus`, identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
  const dossier = `sonde/electron-suppression-${randomUUID()}`
  await parent.creerDossier('sonde'); await parent.creerDossier(dossier)
  const client = new ClientWebDAV({ ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` })
  await client.creerDossier('entretiens'); await client.creerDossier('verrous')
  const f = fixtureSuppressionAnon()
  f.corpus.nom = 'Suppression synthétique'
  f.corpus.variables.modalite = { id: 'modalite', lib: 'Variable', portee: "participation", priv: false, ordre: 0, vExport: 0, modalites: [{ id: 'Valeur', lib: 'Valeur', mExport: 1 }] }
  await client.putTexte('corpus.crp', JSON.stringify(f.corpus, null, 2), { ifNoneMatch: '*' })
  for (const s of f.sources) await client.putTexte(`entretiens/${s.id}.json`, JSON.stringify(s.data, null, 2), { ifNoneMatch: '*' })
  const profil = mkdtempSync(join(tmpdir(), 'sonal-electron-suppression-'))
  const lancement = () => lancer(profil)
  const tiers = new ClientWebDAV({ baseUrl: `${base}/remote.php/dav/files/olivier/MonCorpus/${dossier}`, identifiants: { utilisateur: 'olivier', motDePasse: 'olivier-olivier-5678' } })
  const tenir = async (id: string) => {
    const identite = () => ({ userId: 'olivier', machineId: 'tiers', sessionId: 'qualification-tiers' })
    const provider = port === 8080 ? new ProviderFilesLock(tiers, identite) : new ProviderPutConditionnel(tiers, identite)
    const chemin = port === 8080 ? `entretiens/${id}.json` : `verrous/${id}.lock.json`
    expect((await provider.acquerir(chemin)).ok).toBe(true); return () => provider.liberer(chemin)
  }
  const relance = () => lancer(profil, { preserverSettings: true })
  return { client, tiers, f, profil, lancement, relance, tenir,
    nettoyer: async () => { await parent.supprimer(dossier); rmSync(profil, { recursive: true, force: true }) } }
}
for (const port of [8080, 8081]) test.describe(`suppression WebDAV :${port}`, () => {
  test.beforeEach(async () => {
    test.setTimeout(360_000)
    const pret = await fetch(`http://localhost:${port}/status.php`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok).catch(() => false)
    test.skip(!pret, 'Banc Nextcloud absent.')
  })
  test('annulation, cible tenue puis nouveaux usages sous consentement renouvelé', async ({}, info) => {
    const b = await banc(port); let app: ElectronApplication | undefined, rendre: (() => Promise<void>) | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl, 'aucune', port === 8081)
      const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl, true, app)
      let modal = await preparer(page)
      await expect(modal).not.toContainText('8 passages')
      await page.screenshot({ path: info.outputPath('suppression-webdav-normale.png') })
      await page.setViewportSize({ width: 760, height: 700 }); await page.screenshot({ path: info.outputPath('suppression-webdav-reduite.png') })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await modal.getByRole('button', { name: 'Annuler', exact: true }).click()
      expect(await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.publies)).toEqual([])
      modal = await preparer(page)
      rendre = await b.tenir('e2')
      await modal.getByRole('button', { name: 'Supprimer partout', exact: true }).click()
      modal = page.getByRole('dialog', { name: 'Suppression impossible' })
      await expect(modal).toContainText('Entretien e2 — olivier', { timeout: 90_000 })
      await expect(modal).not.toContainText('Entretien e1')
      await expect(modal).toContainText('Rien n’a été supprimé')
      expect(await page.evaluate(() => window.sonal.corpus.suiviSuppressionAnon())).toBeNull()
      expect(await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.publies)).toEqual([])
      await page.screenshot({ path: info.outputPath('suppression-webdav-indisponible.png') })
      await rendre(); rendre = undefined
      const e3 = await b.tiers.getTexteAvecEtag('entretiens/e3.json')
      await b.tiers.putTexte('entretiens/e3.json', JSON.stringify(b.f.sources[0].data, null, 2), { ifMatch: e3.etag! })
      await modal.getByRole('button', { name: 'Vérifier à nouveau' }).click()
      modal = page.getByRole('dialog', { name: /^Supprimer la règle/ })
      await modal.getByRole('button', { name: 'Supprimer partout', exact: true }).click({ timeout: 90_000 })
      // Sur le banc coopératif, le test retient volontairement la première réponse pendant 65 secondes.
      try { await expect(modal).toBeHidden({ timeout: 90_000 + (port === 8081 ? 65_000 : 0) }) }
      catch (e) {
        const bilan = await page.evaluate(() => window.sonal.corpus.suiviSuppressionAnon())
        const sonde = await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression)
        throw new Error(`Suppression incomplète (${bilan?.statut ?? 'sans suivi'}) : ${sonde.publies.length} envois acceptés. ${String(e)}`)
      }
      const e1 = JSON.parse(await b.client.getTexte('entretiens/e1.json'))
      expect(e1.definitionsAnonLocales).toEqual(b.f.sources[0].data.definitionsAnonLocales)
      const attendu = structuredClone(b.f.sources[0].data); attendu.annotations = attendu.annotations.filter((a) => a.regle !== "personne"); attendu.lastModified = e1.lastModified
      expect(e1).toEqual(attendu)
      expect(e1.participations).toEqual(b.f.sources[0].data.participations)
      expect(await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.publies)).toEqual(['barriere', 'e1.json', 'e2.json', 'e3.json', 'retrait'])
    } finally { if (rendre) await rendre(); if (app) await app.close(); await b.nettoyer() }
  })
  test('édition sauvegardée puis annulation, texte et mémoire conservés après suppression exacte', async () => {
    const b = await banc(port); let app: ElectronApplication | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl)
      const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      await page.locator('.onglets-corpus').getByRole('button', { name: 'Entretiens', exact: true }).click()
      await page.locator('.carte-ent .crayon').first().click()
      await expect(page.locator('.editeur')).toContainText(/Rue Karine(\[[^\]]*\])?\. Local(\[[^\]]*\])?\./, { timeout: 30_000 })
      await page.locator('.editeur').press('Control+End'); await page.locator('.editeur').press('End')
      await page.keyboard.insertText(' Note indépendante conservée.')
      await expect(page.locator('.statut-session.sale')).toBeVisible({ timeout: 15_000 })
      await retourCorpus(page)
      await page.locator('.onglets-corpus').getByRole('button', { name: 'Pseudonymisation', exact: true }).click()
      const modal = await preparer(page), publie = await b.client.getTexte('entretiens/e1.json')
      expect(publie).toContain('Note indépendante conservée.')
      await modal.getByRole('button', { name: 'Annuler', exact: true }).click()
      expect(await b.client.getTexte('entretiens/e1.json')).toBe(publie)
      const consentement = await preparer(page)
      await consentement.getByRole('button', { name: 'Supprimer partout', exact: true }).click()
      await expect(consentement).toBeHidden({ timeout: 90_000 })
      const actuel = JSON.parse(await b.client.getTexte('entretiens/e1.json')), attendu = JSON.parse(publie)
      attendu.annotations = attendu.annotations.filter((a: { regle?: string }) => a.regle !== "personne"); attendu.lastModified = actuel.lastModified
      expect(actuel).toEqual(attendu)
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
  test('retrait accepté et réponse perdue : suivi indéterminé puis succès sans rejeu', async ({}, info) => {
    const b = await banc(port); let app: ElectronApplication | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl, 'finale')
      const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      const modal = await preparer(page)
      await modal.getByRole('button', { name: 'Supprimer partout', exact: true }).click()
      await expect(modal).toContainText('Impossible de savoir si la dernière modification a été enregistrée', { timeout: 90_000 })
      await expect(modal.getByRole('button', { name: 'Voir la suite', exact: true })).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('suppression-webdav-indeterminee.png') })
      expect(JSON.parse(await b.client.getTexte('corpus.crp')).reglesAnon.personne).toBeUndefined()
      await app.evaluate(() => { (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.perte = 'aucune' })
      await modal.getByRole('button', { name: 'Vérifier l’état', exact: true }).click()
      await expect(modal).toBeHidden({ timeout: 90_000 })
      expect(await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.publies)).toEqual(['barriere', 'e1.json', 'e2.json', 'retrait'])
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
  test('SIGKILL avant engagement : aucun retrait, nouvelle confirmation pour les deux cibles', async () => {
    const b = await banc(port); let app: ElectronApplication | undefined
    try {
      const url = b.client.config.baseUrl, avant = await b.client.getTexte('corpus.crp')
      app = await b.lancement(); await instrumenter(app, url, 'prise')
      let page = await app.firstWindow(); await connecter(page, url)
      const modal = await preparer(page)
      await modal.getByRole('button', { name: 'Supprimer partout', exact: true }).click()
      await expect.poll(() => app!.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.accepte), { timeout: 90_000 }).toBe(true)
      const premiere = await observerInterruption(b.client, port, /^suppression-anon-/)
      const seconde = await observerInterruption(b.client, port, /^suppression-anon-/, 'e2')
      const processus = app.process(), sortie = new Promise<NodeJS.Signals | null>(resolve => processus.once('exit', (_, signal) => resolve(signal)))
      processus.kill('SIGKILL'); expect(await sortie).toBe('SIGKILL'); app = undefined
      app = await b.relance(); await instrumenter(app, url)
      page = await app.firstWindow(); await connecter(page, url, false)
      expect(await page.evaluate(() => window.sonal.corpus.suiviSuppressionAnon())).toBeNull()
      await page.getByRole('button', { name: 'Supprimer partout Karine', exact: true }).click()
      const boite = page.getByRole('dialog', { name: /^Suppression impossible|^Supprimer la règle/ })
      if (port === 8080) {
        await expect(boite).toContainText('Entretien e1 — max', { timeout: 90_000 })
        await expect(boite).toContainText('Entretien e2 — max')
        await premiere.rendreCibleNative(); await seconde.rendreCibleNative()
        await boite.getByRole('button', { name: 'Vérifier à nouveau' }).click()
      }
      await expect(boite).toContainText('Les noms d’origine pourront redevenir visibles', { timeout: 90_000 })
      expect(await b.client.getTexte('corpus.crp')).toBe(avant)
      expect(await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.publies)).toEqual([])
      await boite.getByRole('button', { name: 'Supprimer partout', exact: true }).click()
      await expect(boite).toBeHidden({ timeout: 90_000 })
      expect(await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.publies)).toEqual(['barriere', 'e1.json', 'e2.json', 'retrait'])
      await premiere.verifierLiberation(); await seconde.verifierLiberation()
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
  test('SIGKILL après premier retrait : vérification sans rejeu et accord pour la seule cible restante', async ({}, info) => {
    const b = await banc(port); let app: ElectronApplication | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl, 'kill')
      let page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      let modal = await preparer(page)
      await modal.getByRole('button', { name: 'Supprimer partout', exact: true }).click()
      await expect.poll(() => app!.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.accepte), { timeout: 90_000 }).toBe(true)
      const interruption = await observerInterruption(b.client, port, /^suppression-anon-/)
      const suivante = port === 8080 ? await observerInterruption(b.client, port, /^suppression-anon-/, 'e2') : null
      const processus = app.process(), sortie = new Promise<NodeJS.Signals | null>((resolve) => processus.once('exit', (_code, signal) => resolve(signal)))
      processus.kill('SIGKILL'); expect(await sortie).toBe('SIGKILL'); app = undefined
      app = await b.relance(); await instrumenter(app, b.client.config.baseUrl)
      page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl, false)
      const suivi = page.locator('section[role=status]', { hasText: 'Suppression de règle à terminer' }).first()
      await expect(suivi).toBeVisible({ timeout: 30_000 })
      await interruption.verifierInchanges()
      const verifier = suivi.getByRole('button', { name: 'Vérifier l’état', exact: true })
      const reprendre = suivi.getByRole('button', { name: 'Reprendre la suppression', exact: true })
      await verifier.click()
      if (port === 8080) {
        await expect(suivi.getByRole('alert')).toContainText('Impossible de vérifier l’avancement', { timeout: 30_000 })
        await expect(reprendre).toHaveCount(0)
        await page.screenshot({ path: info.outputPath('suppression-webdav-bail-persistant.png') })
        await interruption.verifierRepriseCorpus()
        await interruption.rendreCibleNative()
        await suivante!.rendreCibleNative()
        await verifier.click()
      }
      await expect(reprendre).toBeEnabled({ timeout: 90_000 })
      await interruption.verifierLiberation()
      expect(await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.publies)).toEqual([])
      await reprendre.click()
      modal = page.getByRole('dialog', { name: /^(Supprimer la règle|Suppression à terminer)/ })
      await modal.getByRole('button', { name: 'Voir la suite', exact: true }).click()
      await expect(modal).toContainText('4 passages', { timeout: 90_000 })
      await expect(modal.getByRole('checkbox')).not.toBeChecked()
      await modal.getByRole('checkbox').check(); await modal.getByRole('button', { name: 'Supprimer partout', exact: true }).click()
      await expect(modal).toBeHidden({ timeout: 90_000 })
      expect(await b.client.getTexte('entretiens/e1.json')).toBe(interruption.acquis)
      expect(await app.evaluate(() => (globalThis as unknown as { sondeSuppression: Sonde }).sondeSuppression.publies)).toEqual(['e2.json', 'retrait'])
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
})
