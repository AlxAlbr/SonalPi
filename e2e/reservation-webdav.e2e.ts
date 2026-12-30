import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../src/main/webdav/client'
import { contenuVerrou } from '../src/main/verrous/providerPutConditionnel'
import { corpusSuppressionDefinitions, entretienSuppressionDefinitions } from '../test/fixtures/suppressionDefinitions'
import { attendreAccueil, entrerDonnees, fermerAiguillage, lancer, ouvrirEditionVariables, ouvrirEntretienParTitre, retourCorpus } from './util'

const fichier = 'verrous/e1.lock.json'
const chemin = 'entretiens/e1.json'

async function avecCorpus(scenario: (client: ClientWebDAV, corpus: string) => Promise<void>) {
  test.setTimeout(240_000)
  const site = 'http://localhost:8081'
  const pret = await fetch(`${site}/status.php`, { signal: AbortSignal.timeout(800) }).then(r => r.ok).catch(() => false)
  test.skip(!pret, 'Banc Nextcloud B absent.')
  const parent = new ClientWebDAV({ baseUrl: `${site}/remote.php/dav/files/max/MonCorpus`, identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
  const dossier = `sonde/reservation-electron-${randomUUID()}`
  await parent.creerDossier('sonde')
  await parent.creerDossier(dossier)
  const client = new ClientWebDAV({ ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` })
  try {
    await client.creerDossier('entretiens')
    await client.creerDossier('verrous')
    const corpus = JSON.stringify(corpusSuppressionDefinitions())
    await client.putTexte('corpus.crp', corpus, { ifNoneMatch: '*' })
    for (const id of ['e1', 'e2']) await client.putTexte(`entretiens/${id}.json`, JSON.stringify(entretienSuppressionDefinitions()), { ifNoneMatch: '*' })
    await scenario(client, corpus)
  } finally { await parent.supprimer(dossier) }
}

async function connecter(app: ElectronApplication, client: ClientWebDAV, premiere = true) {
  const page = await app.firstWindow()
  await attendreAccueil(page)
  await page.locator('.carte-demo.distant-corpus').click()
  const connexion = page.locator('.modale-distant')
  const { utilisateur, motDePasse } = client.config.identifiants
  if (premiere) {
    await connexion.locator('.lien-saisie').click()
    await connexion.locator('input.champ').nth(0).fill(client.config.baseUrl)
    await connexion.locator('input.champ').nth(1).fill(utilisateur)
    await connexion.locator('input[type=password]').fill(motDePasse)
    await connexion.locator('.valider').click()
  }
  await expect(connexion.locator('.comptes')).toBeVisible({ timeout: 30_000 })
  for (const champ of await connexion.locator('.secret-compte').all()) await champ.fill(motDePasse)
  await connexion.locator('.mini.ouvrir').first().click()
  if (premiere) await fermerAiguillage(page, 'entretiens', 90_000)
  await expect(page.locator('.corpus-ecran')).toBeVisible({ timeout: 60_000 })
  return page
}

async function saisir(page: Page, texte: string) {
  await page.locator('.editeur').click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.insertText(texte)
  await expect(page.locator('.editeur')).toContainText(texte.trim())
}

function miroir(profil: string) {
  const racine = join(profil, 'miroirs')
  const dossiers = readdirSync(racine)
  expect(dossiers).toHaveLength(1)
  return join(racine, dossiers[0])
}

/** Seule l’attente de sept minutes est simulée, après l’arrêt du détenteur. */
async function simulerExpiration(client: ClientWebDAV, prise: { contenu: string; etag: string | null }) {
  const date = new Date(Date.now() - 480_000).toISOString()
  await client.putTexte(fichier, JSON.stringify({ ...JSON.parse(prise.contenu), acquiredAt: date, refreshedAt: date }), { ifMatch: prise.etag! })
}

async function tuer(app: ElectronApplication) {
  const processus = app.process()
  const sortie = new Promise<void>(resolve => processus.once('exit', () => resolve()))
  expect(processus.kill('SIGKILL')).toBe(true)
  await sortie
  expect(processus.signalCode).toBe('SIGKILL')
}

for (const titulaire of ['max', 'olivier']) test(titulaire === 'max'
  ? 'reprise explicite de la dernière version en ligne sur un autre ordinateur'
  : 'réservation tierce expirée : refus visible dans la confirmation de suppression et aucune reprise', () => avecCorpus(async (client, corpus) => {
  const profil = mkdtempSync(join(tmpdir(), 'sonal-reservation-'))
  const app = await lancer(profil)
  try {
    const reservation = JSON.stringify({ ...contenuVerrou({ userId: titulaire, machineId: 'poste-test', sessionId: randomUUID() }, 300, new Date('2025-01-15T12:00:00Z')), nature: 'edition' })
    await client.putTexte(fichier, reservation, { ifNoneMatch: '*' })
    const page = await connecter(app, client)
    await ouvrirEntretienParTitre(page, 'e1')
    const bandeau = page.locator('.banniere-ro')
    await expect(bandeau).toContainText('expiré')
    const reprendre = bandeau.getByRole('button', { name: 'Reprendre l’édition ici' })
    if (titulaire === 'max') {
      await reprendre.click()
      const dialogue = page.getByRole('dialog', { name: 'Reprendre l’édition ici' })
      await expect(dialogue).toContainText('non envoyées')
      await dialogue.getByRole('button', { name: 'Annuler' }).click()
      expect(await client.getTexte(fichier)).toBe(reservation)
      const base = await client.getTexteAvecEtag(chemin)
      const derniere = base.contenu.replace('Texte conservé.', 'Dernière publication en ligne.')
      const version = await client.putTexte(chemin, derniere, { ifMatch: base.etag! })
      expect(version).toBeTruthy()
      await reprendre.click()
      await dialogue.getByRole('button', { name: 'Reprendre l’édition ici' }).click()
      await expect(bandeau).not.toBeVisible({ timeout: 30_000 })
      await expect(page.locator('.editeur')).toContainText('Dernière publication en ligne.')
      const reprise = await client.getTexteAvecEtag(chemin)
      expect(reprise.etag).toBeTruthy()
      expect(reprise.etag).not.toBe(version)
      expect(reprise.contenu).toBe(derniere + '\n')
      await saisir(page, 'REPRIS ')
      await retourCorpus(page)
      expect(await client.getTexte(chemin)).toContain('REPRIS')
      expect(JSON.parse(await client.getTexte(fichier))).toMatchObject({ libre: true })
      return
    }
    await expect(reprendre).toHaveCount(0)
    await retourCorpus(page)
    await entrerDonnees(page)
    await ouvrirEditionVariables(page)
    await page.locator('.modale-vars .supprimer-var').click()
    const confirmation = page.locator('dialog.dialogue-suppression')
    await confirmation.getByRole('button', { name: 'Supprimer', exact: true }).click()
    await expect(confirmation.getByRole('alert')).toContainText(/olivier.*15\/01\/2025.*expiré/, { timeout: 30_000 })
    await expect(confirmation.getByRole('button', { name: 'Réessayer' })).toBeEnabled()
    await confirmation.getByRole('button', { name: 'Annuler' }).click()
    await expect(confirmation).not.toBeVisible()
    expect(await client.getTexte('corpus.crp')).toBe(corpus)
    expect(await client.getTexte(fichier)).toBe(reservation)
  } finally {
    await app.close()
    rmSync(profil, { recursive: true, force: true })
  }
}))

test('deux profils : arrêts brutaux, reprise sur B puis comparaison et récupération sur A', () => avecCorpus(async client => {
  const profilA = mkdtempSync(join(tmpdir(), 'sonal-reservation-A-'))
  const profilB = mkdtempSync(join(tmpdir(), 'sonal-reservation-B-'))
  let a: ElectronApplication | undefined, b: ElectronApplication | undefined
  try {
    a = await lancer(profilA)
    const pageA = await connecter(a, client)
    await ouvrirEntretienParTitre(pageA, 'e1')
    await saisir(pageA, 'BROUILLON A ')
    const dir = miroir(profilA), local = join(dir, chemin), sessions = join(dir, 'sessions')
    const journal = join(sessions, '.verrous-natifs.json')
    const copies = () => readdirSync(sessions).filter(nom => nom.startsWith('e1.divergence-') && nom.endsWith('.json'))
    await expect.poll(() => readFileSync(local, 'utf8')).toContain('BROUILLON A')
    await tuer(a); a = undefined
    expect(await client.getTexte(chemin)).not.toContain('BROUILLON A')
    const prise = await client.getTexteAvecEtag(fichier)
    const ancienne = JSON.parse(prise.contenu)
    expect(JSON.parse(readFileSync(journal, 'utf8')).e1.sessionId).toBe(ancienne.sessionId)
    await simulerExpiration(client, prise)
    b = await lancer(profilB)
    const pageB = await connecter(b, client)
    await ouvrirEntretienParTitre(pageB, 'e1')
    await pageB.locator('.banniere-ro').getByRole('button', { name: 'Reprendre l’édition ici' }).click()
    await pageB.getByRole('dialog', { name: 'Reprendre l’édition ici' }).getByRole('button', { name: 'Reprendre l’édition ici' }).click()
    await expect(pageB.locator('.banniere-ro')).not.toBeVisible({ timeout: 30_000 })
    expect(JSON.parse(await client.getTexte(fichier)).machineId).not.toBe(ancienne.machineId)
    await saisir(pageB, 'PREMIER B ')
    await pageB.getByRole('button', { name: 'Publier maintenant' }).click()
    await expect.poll(() => client.getTexte(chemin), { timeout: 30_000 }).toContain('PREMIER B')
    await saisir(pageB, 'SECOND B ')
    await retourCorpus(pageB)
    const publie = await client.getTexte(chemin)
    expect(publie).toContain('SECOND B PREMIER B')
    expect(publie).not.toContain('BROUILLON A')
    expect(JSON.parse(await client.getTexte(fichier)).libre).toBe(true)
    await b.close(); b = undefined

    // Couper la récupération juste avant le remplacement du miroir, puis avant celui du journal.
    for (const cible of [local, journal]) {
      a = await lancer(profilA, { preserverSettings: true })
      await a.evaluate((_electron, cible) => {
        const fs = process.getBuiltinModule('fs') as typeof import('node:fs'), renommer = fs.renameSync
        fs.renameSync = (avant, apres) => {
          if (String(apres) === cible) process.kill(process.pid, 'SIGKILL')
          renommer(avant, apres)
        }
      }, cible)
      const processus = a.process()
      // La fenêtre peut disparaître avant que Node ne reçoive le signal de fin du processus.
      const erreur = await connecter(a, client, false).then(() => null, e => e)
      await expect.poll(() => processus.signalCode).toBe('SIGKILL').catch(e => { throw erreur ?? e })
      a = undefined
      expect(copies()).toHaveLength(1)
      expect(readFileSync(join(sessions, copies()[0]), 'utf8')).toContain('BROUILLON A')
      expect(JSON.parse(readFileSync(journal, 'utf8')).e1).toBeTruthy()
      expect(readFileSync(local, 'utf8')).toContain(cible === local ? 'BROUILLON A' : 'SECOND B')
    }
    a = await lancer(profilA, { preserverSettings: true })
    const retour = await connecter(a, client, false)
    expect(JSON.parse(readFileSync(journal, 'utf8')).e1).toBeUndefined()
    await ouvrirEntretienParTitre(retour, 'e1')
    const dialogue = retour.locator('.modale-divergence')
    await expect(retour.locator('.editeur')).toContainText('SECOND B PREMIER B')
    await dialogue.getByRole('button', { name: 'Comparer' }).click()
    await expect(dialogue.locator('.texte-version')).toContainText('BROUILLON A')
    await dialogue.getByRole('button', { name: 'Garder ma version' }).click()
    await dialogue.getByRole('button', { name: 'Annuler' }).click()
    expect(copies()).toHaveLength(1)
    expect(await client.getTexte(chemin)).toBe(publie)
    await dialogue.getByRole('button', { name: 'Garder ma version' }).click()
    await dialogue.getByRole('button', { name: 'Effacer la version en ligne' }).click()
    await expect(dialogue).not.toBeVisible()
    expect(readFileSync(local, 'utf8')).toContain('BROUILLON A')
    expect(copies()).toHaveLength(0)
    expect(await client.getTexte(chemin)).toBe(publie)
    await retourCorpus(retour)
    expect(await client.getTexte(chemin)).toContain('BROUILLON A')
  } finally {
    await a?.close().catch(() => {}); await b?.close().catch(() => {})
    for (const profil of [profilA, profilB]) rmSync(profil, { recursive: true, force: true })
  }
}))

test('publication acceptée avant SIGKILL : B ne force pas la reprise, A confirme sans renvoyer', () => avecCorpus(async client => {
  const profilA = mkdtempSync(join(tmpdir(), 'sonal-envoi-A-'))
  const profilB = mkdtempSync(join(tmpdir(), 'sonal-envoi-B-'))
  const garde = 'verrous/corpus.lock.json'
  let a: ElectronApplication | undefined, b: ElectronApplication | undefined
  try {
    a = await lancer(profilA)
    await a.evaluate((_electron, cible) => {
      const envoyer = globalThis.fetch
      globalThis.fetch = async (url, init) => {
        const reponse = await envoyer(url, init)
        if (String(url) === cible && init?.method === 'PUT' && reponse.ok) {
          await reponse.body?.cancel()
          await new Promise(() => {})
        }
        return reponse
      }
    }, `${client.config.baseUrl}/${chemin}`)
    const pageA = await connecter(a, client)
    await ouvrirEntretienParTitre(pageA, 'e1')
    await saisir(pageA, 'ENVOI A ')
    await pageA.getByRole('button', { name: 'Publier maintenant' }).click()
    await expect.poll(() => client.getTexte(chemin), { timeout: 30_000 }).toContain('ENVOI A')
    await tuer(a); a = undefined
    const resultat = await client.getTexteAvecEtag(chemin)
    const gardeAvant = await client.getTexteAvecEtag(garde)
    const dir = miroir(profilA), intention = join(dir, '.publication-pseudos-webdav.json')
    expect(JSON.parse(readFileSync(intention, 'utf8')).contenu).toBe(resultat.contenu)
    await simulerExpiration(client, await client.getTexteAvecEtag(fichier))
    b = await lancer(profilB)
    const pageB = await connecter(b, client)
    await ouvrirEntretienParTitre(pageB, 'e1')
    await pageB.locator('.banniere-ro').getByRole('button', { name: 'Reprendre l’édition ici' }).click()
    await pageB.getByRole('dialog', { name: 'Reprendre l’édition ici' }).getByRole('button', { name: 'Reprendre l’édition ici' }).click()
    await expect(pageB.locator('.banniere-ro [role=alert]')).toContainText('en cours', { timeout: 20_000 })
    expect(await client.getTexteAvecEtag(garde)).toEqual(gardeAvant)
    expect(await client.getTexteAvecEtag(chemin)).toEqual(resultat)
    await retourCorpus(pageB)
    await b.close(); b = undefined
    a = await lancer(profilA, { preserverSettings: true })
    const retour = await connecter(a, client, false)
    expect(existsSync(intention)).toBe(false)
    await expect(retour.locator('.modale-reprise')).not.toBeVisible()
    expect(JSON.parse(await client.getTexte(garde)).libre).toBe(true)
    expect(JSON.parse(await client.getTexte(fichier)).libre).toBe(true)
    expect(await client.getTexteAvecEtag(chemin)).toEqual(resultat)
    await ouvrirEntretienParTitre(retour, 'e1')
    await expect(retour.locator('.editeur')).toContainText('ENVOI A')
    await expect(retour.locator('.modale-divergence')).not.toBeVisible()
  } finally {
    await a?.close().catch(() => {}); await b?.close().catch(() => {})
    for (const profil of [profilA, profilB]) rmSync(profil, { recursive: true, force: true })
  }
}))
