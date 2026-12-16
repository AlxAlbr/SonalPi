import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { ClientWebDAV } from '../src/main/webdav/client'
import { estVerrouLibre } from '../src/main/verrous/types'
import { paramsAnonDefaut } from '../src/shared/format'
import { ProviderFilesLock } from '../src/main/verrous/providerFilesLock'
import { ProviderPutConditionnel } from '../src/main/verrous/providerPutConditionnel'
import { retirerAliasDistant } from './retraitAliasDistant'
import { fixtureRenommageAnon } from '../test/fixtures/renommageAnon'
import { lancer, attendreAccueil, fermerAiguillage } from './util'

type Sonde = { mode: 'normal' | 'perte' | 'kill'; accepte: boolean; publies: string[]; lecturesEntretiens: number }
async function instrumenter(app: ElectronApplication, racine: string, mode: Sonde['mode'] = 'normal') {
  await app.evaluate((_electron, args) => {
    const g = globalThis as typeof globalThis & { sondeVarianteWebDAV: Sonde }, original = g.fetch
    g.sondeVarianteWebDAV = { mode: args.mode, accepte: false, publies: [], lecturesEntretiens: 0 }
    g.fetch = async (url, init) => {
      const adresse = url instanceof Request ? url.url : String(url), methode = init?.method ?? (url instanceof Request ? url.method : 'GET')
      const s = g.sondeVarianteWebDAV, corpus = adresse === `${args.racine}/corpus.crp`
      if (adresse.startsWith(`${args.racine}/entretiens/`) && methode === 'GET') s.lecturesEntretiens++
      if (s.mode === 'perte' && s.accepte && corpus && methode === 'GET') throw new Error('Relecture synthétique indisponible')
      const r = await original(url, init)
      if (methode === 'PUT' && r.ok && (corpus || adresse.startsWith(`${args.racine}/entretiens/`))) {
        s.publies.push(adresse.split('/').at(-1)!)
        if (corpus) {
          s.accepte = true
          if (s.mode === 'kill') { await r.body?.cancel(); await new Promise(() => {}) }
          if (s.mode === 'perte') { await r.body?.cancel(); throw new Error('Réponse synthétique perdue') }
        }
      }
      return r
    }
  }, { racine, mode })
}
async function connecter(page: Page, url: string, nouveau = true, identifiants = { utilisateur: 'max', motDePasse: 'max-max-1234' }) {
  await attendreAccueil(page); await page.locator('.carte-demo.distant-corpus').click()
  if (nouveau) {
    await page.locator('.modale-distant .lien-saisie').click()
    await page.locator('.modale-distant input.champ').nth(0).fill(url)
    await page.locator('.modale-distant input.champ').nth(1).fill(identifiants.utilisateur)
    await page.locator('.modale-distant input[type=password]').fill(identifiants.motDePasse)
    await page.locator('.modale-distant .valider').click()
  }
  await expect(page.locator('.modale-distant .comptes')).toBeVisible({ timeout: 30_000 })
  const secrets = page.locator('.modale-distant .secret-compte')
  for (let n = 0; n < await secrets.count(); n++) await secrets.nth(n).fill(identifiants.motDePasse)
  await page.locator('.modale-distant .mini.ouvrir').first().click()
  // Première ouverture de ce corpus sur le poste : l'aiguillage mène aux entretiens.
  if (nouveau) await fermerAiguillage(page, 'entretiens', 120_000)
  await expect(page.locator('.corpus-ecran')).toBeVisible({ timeout: 90_000 })
  await page.getByRole('button', { name: 'Pseudonymisation', exact: true }).click()
}
async function editer(page: Page, entite = 'Karine', saisie = 'Claire / Rebecca') {
  await page.getByRole('button', { name: `Modifier les pseudonymes de ${entite}`, exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Modifier la règle', exact: true })
  const ajoutee = saisie.split('/').map((p) => p.trim()).at(-1)!
  await modal.getByRole('button', { name: '+ Ajouter une variante', exact: true }).click()
  await modal.getByLabel('Nouvelle variante', { exact: true }).fill(ajoutee)
  return modal
}
async function banc(port: number, option?: 'alias' | 'categories') {
  const base = `http://localhost:${port}`, parent = new ClientWebDAV({ baseUrl: `${base}/remote.php/dav/files/max/MonCorpus`, identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
  const dossier = `sonde/electron-variante-${randomUUID()}`
  await parent.creerDossier('sonde'); await parent.creerDossier(dossier)
  const client = new ClientWebDAV({ ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` })
  const tiers = new ClientWebDAV({ baseUrl: `${base}/remote.php/dav/files/olivier/MonCorpus/${dossier}`, identifiants: { utilisateur: 'olivier', motDePasse: 'olivier-olivier-5678' } })
  await client.creerDossier('entretiens'); await client.creerDossier('verrous')
  const f = fixtureRenommageAnon(); f.corpus.nom = 'Variantes synthétiques'; f.corpus.reglesAnon.personne.pseudos = ['Claire']
  if (option === 'alias') f.corpus.reglesAnon.personne.entite.push('Karin')
  // Afficher la catégorie sans enregistrer un changement de paramètres pendant le test.
  if (option === 'categories') f.corpus.paramsAnon = { ...paramsAnonDefaut(), thematiques: { actif: true, liste: ['PER', 'Autre'] } }
  f.corpus.variables.modalite = { id: 'modalite', lib: 'Variable', portee: "participation", priv: false, ordre: 0, vExport: 0, modalites: [{ id: 'Valeur', lib: 'Valeur', mExport: 1 }] }
  await client.putTexte('corpus.crp', JSON.stringify(f.corpus, null, 2), { ifNoneMatch: '*' })
  for (const s of f.sources) await client.putTexte(`entretiens/${s.id}.json`, JSON.stringify(s.data, null, 2), { ifNoneMatch: '*' })
  const profil = mkdtempSync(join(tmpdir(), 'sonal-variante-webdav-electron-'))
  // Aucun corpus local ne doit se charger pendant la première connexion distante.
  writeFileSync(join(profil, 'settings.json'), JSON.stringify({ recents: [] }), 'utf8')
  const tenir = async (id: string) => {
    const identite = { userId: 'olivier', machineId: 'autre-poste', sessionId: randomUUID() }
    const provider = id !== 'corpus' && port === 8080 ? new ProviderFilesLock(tiers, () => identite) : new ProviderPutConditionnel(tiers, () => identite)
    const chemin = id !== 'corpus' && port === 8080 ? `entretiens/${id}.json` : `verrous/${id}.lock.json`
    expect((await provider.acquerir(chemin)).ok).toBe(true); return () => provider.liberer(chemin)
  }
  const sources = () => Promise.all(f.sources.map((s) => client.getTexteAvecEtag(`entretiens/${s.id}.json`)))
  const verrou = () => client.getTexteAvecEtag('verrous/corpus.lock.json')
  return { client, tiers, f, tenir, sources, verrou, lancement: () => lancer(profil, { preserverSettings: true }), relance: () => lancer(profil, { preserverSettings: true }),
    nettoyer: async () => { await parent.supprimer(dossier); rmSync(profil, { recursive: true, force: true }) } }
}
for (const port of [8080, 8081]) test.describe(`Ajout de variante WebDAV :${port}`, () => {
  test.beforeEach(async () => {
    test.setTimeout(240_000)
    const pret = await fetch(`http://localhost:${port}/status.php`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok).catch(() => false)
    test.skip(!pret, 'Banc Nextcloud absent.')
  })
  test('un entretien verrouillé interdit l’ajout de pseudonymes en lecture seule', async ({}, info) => {
    const b = await banc(port)
    const profilOlivier = mkdtempSync(join(tmpdir(), 'sonal-pseudo-lecture-seule-'))
    writeFileSync(join(profilOlivier, 'settings.json'), JSON.stringify({ recents: [] }), 'utf8')
    let appMax: ElectronApplication | undefined, appOlivier: ElectronApplication | undefined
    const ouvrir = async (page: Page) => {
      await page.locator('.onglets-corpus').getByRole('button', { name: 'Entretiens', exact: true }).click()
      await page.locator('.carte-ent', { hasText: 'Entretien e1' }).locator('.crayon').click()
      await expect(page.locator('.editeur')).toBeVisible()
      await page.locator('[data-onglet="anon"]').click()
    }
    const retour = async (page: Page) => {
      await page.locator('.fil .lien-nav', { hasText: 'Corpus' }).click()
      await expect(page.locator('.corpus-ecran')).toBeVisible()
    }
    try {
      appMax = await b.lancement()
      appOlivier = await lancer(profilOlivier, { preserverSettings: true })
      const max = await appMax.firstWindow(), olivier = await appOlivier.firstWindow()
      await connecter(max, b.client.config.baseUrl)
      await ouvrir(max)
      await expect(max.locator('.editeur')).toHaveAttribute('contenteditable', 'true')
      await connecter(olivier, b.tiers.config.baseUrl, true, { utilisateur: 'olivier', motDePasse: 'olivier-olivier-5678' })
      await ouvrir(olivier)
      await expect(olivier.locator('.banniere-ro')).toContainText('max')
      await expect(olivier.locator('.editeur')).toHaveAttribute('contenteditable', 'false')
      const avant = await b.sources(), corpusAvant = await b.client.getTexteAvecEtag('corpus.crp')
      const saisie = olivier.locator('.saisie-anon').first()
      await olivier.screenshot({ path: info.outputPath('pseudonymisation-lecture-seule.png') })
      await expect(olivier.locator('[data-cle-anon="nom témoin"]')).toHaveCount(0)
      for (const champ of ['.nom-saisie', '.pseudo-anon', '.ok-anon']) await expect(saisie.locator(champ)).toBeDisabled()
      for (const champ of await olivier.locator('.ligne-anon:not(.saisie-anon) .pseudo-anon').all()) await expect(champ).toBeDisabled()
      await retour(olivier)
      expect(await b.sources()).toEqual(avant)
      expect(await b.client.getTexteAvecEtag('corpus.crp')).toEqual(corpusAvant)
      await expect(max.locator('.editeur')).toHaveAttribute('contenteditable', 'true')

      await retour(max)
      await olivier.locator('.btn-table', { hasText: 'Actualiser' }).click()
      await ouvrir(olivier)
      await expect(olivier.locator('.banniere-ro')).toHaveCount(0)
      await expect(saisie.locator('.pseudo-anon')).toBeEnabled()
      await saisie.locator('.nom-saisie').fill('Nom témoin')
      await saisie.locator('.pseudo-anon').fill('Pseudo témoin')
      await saisie.locator('.ok-anon').click()
      await expect(olivier.locator('[data-cle-anon="nom témoin"] .pseudo-anon')).toHaveValue('Pseudo témoin')
      await retour(olivier)
      const publie = JSON.parse(await b.client.getTexte('entretiens/e1.json'))
      expect(publie.definitionsAnonLocales).toContainEqual(expect.objectContaining({ entite: ['Nom témoin'], pseudos: ['Pseudo témoin'] }))
    } finally {
      await appOlivier?.close()
      await appMax?.close()
      await b.nettoyer()
      rmSync(profilOlivier, { recursive: true, force: true })
    }
  })
  test('retrait d’alias distant conserve les décisions dans les entretiens', async () => {
    const b = await banc(port, 'alias'), app = await b.lancement()
    try {
      const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      await retirerAliasDistant(page, 'conserver')
      expect(JSON.parse(await b.client.getTexte('corpus.crp')).reglesAnon.personne.entite).toEqual(['Karin'])
      for (const [i, source] of (await b.sources()).entries()) {
        const data = JSON.parse(source.contenu)
        expect(data.annotations).toEqual(b.f.sources[i].data.annotations.map(({ regle, ...a }) => regle === 'personne' ? a : { ...a, regle }))
        expect(data.definitionsAnonLocales).toContainEqual({ entite: ['Karine'], pseudos: ['Claire'], categorie: 'PER', etat: 'declaration' })
      }
    } finally { await app.close(); await b.nettoyer() }
  })
  test('slash, annulation, corpus tenu puis ajout ; entretien du second compte intact', async ({}, info) => {
    const b = await banc(port); let app: ElectronApplication | undefined; const rendre = await b.tenir('e1')
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl)
      const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      const avant = await b.sources(); let modal = await editer(page)
      await modal.getByRole('button', { name: 'Annuler', exact: true }).click()
      expect(JSON.parse(await b.client.getTexte('corpus.crp')).reglesAnon.personne.pseudos).toEqual(['Claire'])
      const rendreCorpus = await b.tenir('corpus')
      try { modal = await editer(page); await modal.getByRole('button', { name: 'Ajouter la variante', exact: true }).click(); await expect(modal.getByRole('alert')).toContainText('non confirmé'); await modal.getByRole('button', { name: 'Fermer', exact: true }).click() }
      finally { await rendreCorpus() }
      modal = await editer(page)
      await page.screenshot({ path: info.outputPath('variante-webdav-normale.png') }); await page.setViewportSize({ width: 760, height: 700 })
      await page.screenshot({ path: info.outputPath('variante-webdav-reduite.png') })
      // Une troisième variante n'est pas proposée : le bouton d'ajout disparaît une fois le champ ouvert.
      await expect(modal.getByRole('button', { name: '+ Ajouter une variante', exact: true })).toHaveCount(0)
      await app.evaluate(() => { (globalThis as unknown as { sondeVarianteWebDAV: Sonde }).sondeVarianteWebDAV.lecturesEntretiens = 0 })
      await modal.getByRole('button', { name: 'Ajouter la variante', exact: true }).click(); await expect(modal).toBeHidden()
      await expect(page.locator('.pseudo-table tr', { hasText: 'Karine' }).getByText('Claire / Rebecca', { exact: true })).toBeVisible()
      const attendu = structuredClone(b.f.corpus); attendu.reglesAnon.personne.pseudos.push('Rebecca')
      expect(JSON.parse(await b.client.getTexte('corpus.crp'))).toEqual(attendu); expect(await b.sources()).toEqual(avant)
      expect(await app.evaluate(() => (globalThis as unknown as { sondeVarianteWebDAV: Sonde }).sondeVarianteWebDAV)).toMatchObject({ publies: ['corpus.crp'], lecturesEntretiens: 0 })
    } finally { await rendre(); if (app) await app.close(); await b.nettoyer() }
  })
  test('définition distante changée : refus puis nouveau choix après actualisation', async () => {
    const b = await banc(port, 'categories'); let app: ElectronApplication | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl); const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      let modal = await editer(page); const s = await b.tiers.getTexteAvecEtag('corpus.crp'), c = JSON.parse(s.contenu); c.reglesAnon.personne.categorie = 'Autre'
      await b.tiers.putTexte('corpus.crp', JSON.stringify(c, null, 2), { ifMatch: s.etag! })
      await modal.getByRole('button', { name: 'Ajouter la variante', exact: true }).click(); await expect(modal.getByRole('alert')).toContainText('non confirmé')
      await modal.getByRole('button', { name: 'Fermer', exact: true }).click(); await page.locator('.synchro-zone button').click()
      await expect(page.locator('.synchro-zone button')).toBeEnabled()
      await expect(page.getByLabel('Catégorie de Karine', { exact: true })).toHaveValue('Autre')
      expect(await app.evaluate(() => (globalThis as unknown as { sondeVarianteWebDAV: Sonde }).sondeVarianteWebDAV.publies)).toEqual([])
      modal = await editer(page); await modal.getByRole('button', { name: 'Ajouter la variante', exact: true }).click(); await expect(modal).toBeHidden()
      expect(JSON.parse(await b.client.getTexte('corpus.crp')).reglesAnon.personne).toMatchObject({ pseudos: ['Claire', 'Rebecca'], categorie: 'Autre' })
      expect(await app.evaluate(() => (globalThis as unknown as { sondeVarianteWebDAV: Sonde }).sondeVarianteWebDAV.publies)).toEqual(['corpus.crp'])
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
  test('réponse perdue : nouvel envoi bloqué puis Actualiser reconnaît sans répétition', async () => {
    const b = await banc(port); let app: ElectronApplication | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl, 'perte'); const page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      const avant = await b.sources(), modal = await editer(page)
      await modal.getByRole('button', { name: 'Ajouter la variante', exact: true }).click(); await expect(modal.getByRole('alert')).toContainText('non confirmé')
      await expect(modal.getByRole('button', { name: 'Ajouter la variante', exact: true })).toBeDisabled()
      await modal.getByRole('button', { name: 'Fermer', exact: true }).click()
      await app.evaluate(() => { (globalThis as unknown as { sondeVarianteWebDAV: Sonde }).sondeVarianteWebDAV.mode = 'normal' })
      await page.locator('.synchro-zone button').click()
      await expect(page.locator('.pseudo-table tr', { hasText: 'Karine' }).getByText('Claire / Rebecca', { exact: true })).toBeVisible()
      expect(await b.sources()).toEqual(avant); expect(estVerrouLibre((await b.verrou()).contenu)).toBe(true)
      expect(await app.evaluate(() => (globalThis as unknown as { sondeVarianteWebDAV: Sonde }).sondeVarianteWebDAV.publies)).toEqual(['corpus.crp'])
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
  test('SIGKILL après acceptation : ajout reconnu sans rejeu, réservation de ce poste rendue, celle d’un tiers respectée', async ({}, info) => {
    const b = await banc(port); let app: ElectronApplication | undefined
    try {
      app = await b.lancement(); await instrumenter(app, b.client.config.baseUrl, 'kill'); let page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl)
      const avant = await b.sources(), modal = await editer(page)
      await modal.getByRole('button', { name: 'Ajouter la variante', exact: true }).click()
      await expect.poll(() => app!.evaluate(() => (globalThis as unknown as { sondeVarianteWebDAV: Sonde }).sondeVarianteWebDAV.accepte), { timeout: 90_000 }).toBe(true)
      const bail = await b.verrou()
      expect(JSON.parse(bail.contenu)).toMatchObject({ userId: 'max', sessionId: expect.stringMatching(/^ajout-variante-/) })
      const processus = app.process(), sortie = new Promise<NodeJS.Signals | null>((r) => processus.once('exit', (_code, signal) => r(signal)))
      processus.kill('SIGKILL'); expect(await sortie).toBe('SIGKILL'); app = undefined
      app = await b.relance(); await instrumenter(app, b.client.config.baseUrl); page = await app.firstWindow(); await connecter(page, b.client.config.baseUrl, false)
      await expect(page.locator('.pseudo-table tr', { hasText: 'Karine' }).getByText('Claire / Rebecca', { exact: true })).toBeVisible()
      await expect.poll(async () => estVerrouLibre((await b.verrou()).contenu)).toBe(true)
      expect(await b.sources()).toEqual(avant)
      const rendre = await b.tenir('corpus')
      try {
        const tiers = await b.verrou()
        const autre = await editer(page, 'Ailleurs', 'Nouvelle / Alba')
        await autre.getByRole('button', { name: 'Ajouter la variante', exact: true }).click()
        await expect(autre.getByRole('alert')).toContainText('non confirmé')
        await page.screenshot({ path: info.outputPath('variante-webdav-bail-tiers.png') })
        await autre.getByRole('button', { name: 'Fermer', exact: true }).click()
        expect(await b.verrou()).toEqual(tiers)
        expect(await app.evaluate(() => (globalThis as unknown as { sondeVarianteWebDAV: Sonde }).sondeVarianteWebDAV.publies)).toEqual([])
      } finally { await rendre() }
      const autre = await editer(page, 'Ailleurs', 'Nouvelle / Alba'); await autre.getByRole('button', { name: 'Ajouter la variante', exact: true }).click(); await expect(autre).toBeHidden()
      expect(await app.evaluate(() => (globalThis as unknown as { sondeVarianteWebDAV: Sonde }).sondeVarianteWebDAV.publies)).toEqual(['corpus.crp'])
      expect(JSON.parse(await b.client.getTexte('corpus.crp')).reglesAnon.personne.pseudos).toEqual(['Claire', 'Rebecca']); expect(await b.sources()).toEqual(avant)
    } finally { if (app) await app.close(); await b.nettoyer() }
  })
})
