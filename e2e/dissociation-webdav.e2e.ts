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
import { fixtureDissociationAnon } from '../test/fixtures/dissociationAnon'
import { lancer, attendreAccueil, fermerAiguillage } from './util'

type Sonde = { perte: 'aucune' | 'finale' | 'kill'; accepte: boolean; publies: string[]; probes: Array<{ methode: string; chemin: string; statut: number; authConforme: boolean }> }
async function instrumenter(app: ElectronApplication, racine: string, perte: Sonde['perte'] = 'aucune', retarderPremiereCible = false) {
  await app.evaluate((_electron, args) => {
    const g = globalThis as typeof globalThis & { sondeDissociation: Sonde }
    const original = g.fetch
    g.sondeDissociation = { perte: args.perte, accepte: false, publies: [], probes: [] }
    g.fetch = async (url, init) => {
      const adresse = url instanceof Request ? url.url : String(url), methode = init?.method ?? (url instanceof Request ? url.method : 'GET')
      const id = adresse.startsWith(`${args.racine}/entretiens/`) || adresse === `${args.racine}/corpus.crp` ? adresse.split('/').at(-1)! : ''
      const s = g.sondeDissociation
      if (s.perte === 'finale' && s.accepte && id === 'corpus.crp' && methode === 'GET') throw new Error('Relecture synthétique indisponible')
      const r = await original(url, init)
      if (adresse.startsWith(args.racine)) {
        const auth = new Headers(init?.headers ?? (url instanceof Request ? url.headers : undefined)).get('Authorization')
        s.probes.push({ methode, chemin: adresse.slice(args.racine.length), statut: r.status,
          authConforme: auth === `Basic ${Buffer.from('max:max-max-1234').toString('base64')}` })
      }
      if (id && methode === 'PUT' && r.ok) {
        const retrait = id === 'corpus.crp' && !JSON.parse(init!.body as string).dissociationAnon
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
    const probes = app ? await app.evaluate(() => (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.probes) : []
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
  await page.getByRole('button', { name: 'Dissocier globalement Karine', exact: true }).click()
  const modal = page.getByRole('dialog', { name: /^(Gérer « .* » séparément|Dissociation à terminer)/ })
  await expect(modal).toBeVisible(); return modal
}
async function preparer(page: Page) {
  const modal = await dialogue(page)

  await expect(modal).toContainText('8 passages', { timeout: 90_000 }); return modal
}
async function banc(port: number) {
  const base = `http://localhost:${port}`
  const parent = new ClientWebDAV({ baseUrl: `${base}/remote.php/dav/files/max/MonCorpus`, identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
  const dossier = `sonde/electron-dissociation-${randomUUID()}`
  await parent.creerDossier('sonde'); await parent.creerDossier(dossier)
  const client = new ClientWebDAV({ ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` })
  await client.creerDossier('entretiens'); await client.creerDossier('verrous')
  const f = fixtureDissociationAnon()
  f.corpus.variables.modalite = { id: 'modalite', lib: 'Variable', portee: "participation", priv: false, ordre: 0, vExport: 0, modalites: [{ id: 'Valeur', lib: 'Valeur', mExport: 1 }] }
  await client.putTexte('corpus.crp', JSON.stringify(f.corpus, null, 2), { ifNoneMatch: '*' })
  for (const s of f.sources) await client.putTexte(`entretiens/${s.id}.json`, JSON.stringify(s.data, null, 2), { ifNoneMatch: '*' })
  const profil = mkdtempSync(join(tmpdir(), 'sonal-electron-dissociation-'))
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
for (const port of [8080, 8081]) test.describe(`dissociation WebDAV :${port}`, () => {
  test.beforeEach(async () => {
    test.setTimeout(360_000)
    const pret = await fetch(`http://localhost:${port}/status.php`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok).catch(() => false)
    test.skip(!pret, 'Banc Nextcloud absent.')
  })
  test('annulation, mémoire entière, cible tenue puis nouveaux usages sous consentement renouvelé', async ({}, info) => {
    const b = await banc(port); let app: ElectronApplication | undefined, rendre: (() => Promise<void>) | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl, 'aucune', port === 8081)
      const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl, true, app)
      let modal = await preparer(page)
      await expect(modal).toContainText('En cas d’interruption, les changements déjà enregistrés seront conservés.')
      await expect(modal).toContainText('Claire / Rebecca ; catégorie PER')
      await page.screenshot({ path: info.outputPath('dissociation-webdav-normale.png') })
      await page.setViewportSize({ width: 760, height: 700 }); await page.screenshot({ path: info.outputPath('dissociation-webdav-reduite.png') })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await modal.getByRole('button', { name: 'Annuler', exact: true }).click()
      expect(await app.evaluate(() => (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.publies)).toEqual([])
      modal = await preparer(page); rendre = await b.tenir('e2')
      await modal.getByRole('checkbox').check(); await modal.getByRole('button', { name: 'Dissocier', exact: true }).click()
      modal = page.getByRole('dialog', { name: 'Dissociation impossible' })
      await expect(modal).toContainText('Entretien e2 — olivier', { timeout: 90_000 })
      await expect(modal).not.toContainText('Entretien e1')
      await expect(modal).toContainText('Rien n’a été modifié')
      expect(await page.evaluate(() => window.sonal.corpus.suiviDissociationAnon())).toBeNull()
      expect(await app.evaluate(() => (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.publies)).toEqual([])
      await page.screenshot({ path: info.outputPath('dissociation-webdav-indisponible.png') })
      await rendre(); rendre = undefined
      const e3 = await b.tiers.getTexteAvecEtag('entretiens/e3.json')
      await b.tiers.putTexte('entretiens/e3.json', JSON.stringify(b.f.sources[0].data, null, 2), { ifMatch: e3.etag! })
      await modal.getByRole('button', { name: 'Vérifier à nouveau' }).click()
      modal = page.getByRole('dialog', { name: /^Gérer «/ })
      await expect(modal).toContainText('12 passages', { timeout: 90_000 })
      await expect(modal.getByRole('checkbox')).not.toBeChecked()
      await expect(modal.getByRole('button', { name: 'Dissocier', exact: true })).toBeDisabled()
      await modal.getByRole('checkbox').check(); await modal.getByRole('button', { name: 'Dissocier', exact: true }).click()
      // Le banc coopératif retient la première réponse pendant 65 secondes.
      await expect(modal).toBeHidden({ timeout: 90_000 + (port === 8081 ? 65_000 : 0) })
      const e1 = JSON.parse(await b.client.getTexte('entretiens/e1.json'))
      expect(e1.definitionsAnonLocales).toContainEqual({ entite: ['Karine'], pseudos: ['Claire', 'Rebecca'], categorie: 'PER', etat: 'declaration' })
      expect(e1.participations).toEqual(b.f.sources[0].data.participations)
      expect(await app.evaluate(() => (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.publies)).toEqual(['barriere', 'e1.json', 'e2.json', 'e3.json', 'retrait'])
    } finally { if (rendre) await rendre(); if (app) await app.close(); await b.nettoyer() }
  })
  test('depuis l’entretien édité : refus garde la session ; accord sauvegarde et ferme, annulation garde les liens', async () => {
    const b = await banc(port); let app: ElectronApplication | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl)
      const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      await page.locator('.onglets-corpus').getByRole('button', { name: 'Entretiens', exact: true }).click()
      await page.locator('.carte-ent .crayon').first().click()
      await expect(page.locator('.editeur')).toContainText(/Rue Karine(\[[^\]]*\])?\. Local(\[[^\]]*\])?\./, { timeout: 30_000 })
      await page.locator('.editeur').click(); await page.keyboard.press('Control+End'); await page.keyboard.insertText(' Note indépendante.')
      await page.locator('[data-onglet="anon"]').click()
      const passage = page.locator('.ligne-anon.etat-corpus', { hasText: 'Karine' }).first()
      const bouton = passage.locator('.portee-cran').nth(1)
      // La confirmation n'arrive qu'après l'enregistrement de l'entretien : on l'attend explicitement.
      const [refus] = await Promise.all([page.waitForEvent('dialog', { timeout: 30_000 }), bouton.click()]); await refus.dismiss()
      await expect(page.locator('.editeur')).toBeVisible()
      expect(await app.evaluate(() => (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.publies)).not.toContain('barriere')
      const [accord] = await Promise.all([page.waitForEvent('dialog', { timeout: 30_000 }), bouton.click()]); await accord.accept()
      const modal = page.getByRole('dialog', { name: /^(Gérer « .* » séparément|Dissociation à terminer)/ })
      await expect(modal).toBeVisible({ timeout: 90_000 })
      const publie = await b.client.getTexte('entretiens/e1.json'); expect(publie).toContain('Note indépendante.')
      const rendre = await b.tenir('e1'); await rendre()
      await modal.getByRole('button', { name: 'Annuler', exact: true }).click()
      expect(await b.client.getTexte('entretiens/e1.json')).toBe(publie)
      const consentement = await preparer(page)
      await consentement.getByRole('checkbox').check(); await consentement.getByRole('button', { name: 'Dissocier', exact: true }).click()
      await expect(page.getByRole('dialog', { name: /^(Gérer « .* » séparément|Dissociation à terminer)/ })).toBeHidden({ timeout: 90_000 })
      expect(JSON.parse(await b.client.getTexte('entretiens/e1.json')).corpsTexte).toEqual(JSON.parse(publie).corpsTexte)
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
  test('retrait accepté et réponse perdue : suivi indéterminé puis succès sans rejeu', async ({}, info) => {
    const b = await banc(port); let app: ElectronApplication | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl, 'finale')
      const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      const modal = await preparer(page); await modal.getByRole('checkbox').check()
      await modal.getByRole('button', { name: 'Dissocier', exact: true }).click()
      await expect(modal).toContainText('Impossible de savoir si la dernière modification a été enregistrée', { timeout: 90_000 })
      await expect(modal.getByRole('button', { name: 'Voir la suite', exact: true })).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('dissociation-webdav-indeterminee.png') })
      expect(JSON.parse(await b.client.getTexte('corpus.crp')).reglesAnon.personne).toBeUndefined()
      await app.evaluate(() => { (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.perte = 'aucune' })
      await modal.getByRole('button', { name: 'Vérifier l’état', exact: true }).click()
      await expect(modal).toBeHidden({ timeout: 90_000 })
      expect(await app.evaluate(() => (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.publies)).toEqual(['barriere', 'e1.json', 'e2.json', 'retrait'])
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
  test('SIGKILL après premier transfert : vérification sans rejeu et accord pour la seule cible restante', async ({}, info) => {
    const b = await banc(port); let app: ElectronApplication | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl, 'kill')
      let page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      let modal = await preparer(page); await modal.getByRole('checkbox').check()
      await modal.getByRole('button', { name: 'Dissocier', exact: true }).click()
      await expect.poll(() => app!.evaluate(() => (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.accepte), { timeout: 90_000 }).toBe(true)
      const interruption = await observerInterruption(b.client, port, /^dissociation-/)
      const suivante = await observerInterruption(b.client, port, /^dissociation-/, 'e2')
      const processus = app.process(), sortie = new Promise<NodeJS.Signals | null>((resolve) => processus.once('exit', (_code, signal) => resolve(signal)))
      processus.kill('SIGKILL'); expect(await sortie).toBe('SIGKILL'); app = undefined
      app = await b.relance(); await instrumenter(app, b.client.config.baseUrl)
      page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl, false)
      const suivi = page.locator('section[role=status]', { hasText: 'Dissociation à terminer' }).first()
      await expect(suivi).toBeVisible({ timeout: 30_000 })
      await interruption.verifierInchanges()
      await suivante.verifierInchanges()
      const verifier = suivi.getByRole('button', { name: 'Vérifier l’état', exact: true })
      const reprendre = suivi.getByRole('button', { name: 'Reprendre la dissociation', exact: true })
      await verifier.click()
      if (port === 8080) {
        await expect(suivi.getByRole('alert')).toContainText('Impossible de vérifier l’avancement', { timeout: 30_000 })
        await expect(reprendre).toHaveCount(0)
        await page.screenshot({ path: info.outputPath('dissociation-webdav-bail-persistant.png') })
        await interruption.verifierRepriseCorpus()
        await interruption.rendreCibleNative()
        await suivante.rendreCibleNative()
        await verifier.click()
      }
      await expect(reprendre).toBeEnabled({ timeout: 90_000 })
      await interruption.verifierLiberation()
      expect(await app.evaluate(() => (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.publies)).toEqual([])
      await reprendre.click()
      modal = page.getByRole('dialog', { name: /^(Gérer « .* » séparément|Dissociation à terminer)/ })
      await modal.getByRole('button', { name: 'Voir la suite', exact: true }).click()
      await expect(modal).toContainText('4 passages', { timeout: 90_000 })
      await expect(modal.getByRole('checkbox')).not.toBeChecked()
      await modal.getByRole('checkbox').check(); await modal.getByRole('button', { name: 'Dissocier', exact: true }).click()
      await expect(modal).toBeHidden({ timeout: 90_000 })
      expect(await b.client.getTexte('entretiens/e1.json')).toBe(interruption.acquis)
      await suivante.verifierLiberation()
      expect(await app.evaluate(() => (globalThis as unknown as { sondeDissociation: Sonde }).sondeDissociation.publies)).toEqual(['e2.json', 'retrait'])
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
})
