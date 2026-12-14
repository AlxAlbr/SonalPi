import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lancer, attendreAccueil, ecrireSeedDemo } from './util'
import { choisirDossierExemple, decompresserExemple, ouvrirExempleTelecharge, preparerApprentissage } from './exemples-util'

const catalogue = (page: Page) => page.getByRole('dialog', { name: 'Choisir un parcours pas à pas' })
function lireCorpus(dir: string) { return JSON.parse(readFileSync(join(dir, 'corpus.crp'), 'utf8')) }
async function ouvrirLibre(app: ElectronApplication, page: Page, dir: string, annote = false) {
  await ouvrirExempleTelecharge(app, page, dir, annote ? 'Corpus annoté' : 'Entretiens déjà importés')
}
const telechargement = (page: Page) => page.locator('.telechargement-exemple')
const ouvrirTelecharge = (page: Page) => telechargement(page).getByRole('button', { name: 'Ouvrir le corpus téléchargé…', exact: true }).click()

test('le catalogue se consulte sans créer de fichier ni changer le corpus courant', async () => {
  const profil = mkdtempSync(join(tmpdir(), 'sonal-catalogue-'))
  const app = await lancer(profil)
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    const avant = await page.evaluate(() => window.sonal.corpus.dossierCourant())
    await page.locator('.carte-demo.parcours').click()
    await expect(catalogue(page)).toBeVisible()
    await expect(catalogue(page).locator('.liste-pp li')).toHaveCount(4)
    await catalogue(page).getByRole('button', { name: /^Importer et traiter/ }).click()
    await expect(catalogue(page).locator('.liste-pp li')).toHaveCount(6)
    await expect(catalogue(page).locator('.liste-pp')).toHaveCSS('list-style-type', 'none')
    await expect(catalogue(page).locator('.liste-pp .num')).toHaveText(['1', '2', '3', '4', '5', '6'])
    await expect(page.locator('.modale-nouveau')).toHaveCount(0)
    expect(await page.evaluate(() => window.sonal.corpus.dossierCourant())).toEqual(avant)
    expect((await page.evaluate(() => window.sonal.exemples.etat())).travaux).toHaveLength(0)
    await page.keyboard.press('Escape')
    await expect(page.locator('.carte-demo.parcours')).toBeFocused()
  } finally { await app.close(); rmSync(profil, { recursive: true, force: true }) }
})

test('les quatre cartes partagent une ligne et s’adaptent aux petites fenêtres', async () => {
  const profil = mkdtempSync(join(tmpdir(), 'sonal-catalogue-cartes-'))
  const app = await lancer(profil)
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    await page.setViewportSize({ width: 1100, height: 800 })
    await page.locator('.carte-demo.parcours').click()
    const cartes = catalogue(page).locator('.carte-parcours')
    await expect(cartes).toHaveCount(4)
    await expect(cartes.locator('strong')).toHaveText([
      'Préparer et suivre', 'Importer et traiter', 'Analyser et interpréter', 'Organiser et exporter',
    ])
    await expect(cartes.locator('span:first-of-type')).toHaveText([
      'Tableau de bord et documents du projet.', 'Import, notes et codage.', 'Thèmes, mots et comparaisons.', 'Cas, recueils et exports.',
    ])
    for (const [largeur, colonnes] of [[1100, 4], [740, 2], [360, 1]]) {
      await page.setViewportSize({ width: largeur, height: 800 })
      const positions = await cartes.evaluateAll((elements) => elements.map((e) => {
        const rect = e.getBoundingClientRect()
        return { haut: Math.round(rect.top), hauteur: Math.round(rect.height) }
      }))
      expect(new Set(positions.map((p) => p.haut)).size).toBe(4 / colonnes)
      expect(positions.slice(0, colonnes).every((p) => p.haut === positions[0].haut && p.hauteur === positions[0].hauteur)).toBe(true)
      expect(await catalogue(page).evaluate((d) => d.scrollWidth > d.clientWidth)).toBe(false)
    }
    await cartes.last().click()
    await expect(catalogue(page).locator('#detail-parcours h3')).toHaveText('Organiser et exporter')
    await expect(catalogue(page).locator('.liste-pp li')).toHaveCount(4)
  } finally { await app.close(); rmSync(profil, { recursive: true, force: true }) }
})

test('le catalogue réel reste utilisable au clavier dans une fenêtre étroite', async () => {
  const profil = mkdtempSync(join(tmpdir(), 'sonal-catalogue-clavier-'))
  const app = await lancer(profil)
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    await page.setViewportSize({ width: 360, height: 640 })
    await page.locator('.carte-demo.parcours').click()
    await expect(catalogue(page)).toBeVisible()
    await expect(catalogue(page).getByRole('button', { name: 'Fermer les parcours', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(catalogue(page).locator('.carte-parcours').first()).toBeFocused()
    const deborde = await catalogue(page).evaluate((d) => d.scrollWidth > d.clientWidth)
    expect(deborde).toBe(false)
    await page.keyboard.press('Escape')
    await expect(page.locator('.carte-demo.parcours')).toBeFocused()
  } finally { await app.close(); rmSync(profil, { recursive: true, force: true }) }
})

test('Préparation se télécharge, s’ouvre depuis le catalogue et n’entre jamais dans les Récents', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-creation-guide-'))
  const profil = join(racine, 'profil'), dir = join(racine, 'exercice')
  const app = await lancer(profil)
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    await page.locator('.carte-demo.parcours').click()
    await catalogue(page).getByRole('button', { name: 'Commencer le parcours', exact: true }).click()
    await expect(telechargement(page)).toContainText('Obtenir la démo « Préparer et suivre »')
    await expect(telechargement(page)).toContainText('Sonal-parcours-preparer-et-suivre.zip')
    await telechargement(page).getByRole('button', { name: 'Retour aux parcours' }).click()
    await expect(catalogue(page).locator('.progression-pp')).toHaveText('0 étape sur 4')
    decompresserExemple('preparation', dir)
    await choisirDossierExemple(app, dir)
    await catalogue(page).locator('.liste-pp').getByRole('button', { name: /Organiser le suivi/ }).click()
    await ouvrirTelecharge(page)
    await expect(telechargement(page)).toHaveCount(0)
    await expect(page.getByTestId('consigne-pas-a-pas')).toContainText('Organiser le suivi')
    const corpus = lireCorpus(dir)
    expect(corpus.nom).toBe('Préparer et suivre')
    expect(corpus.demo.usage).toBe('apprentissage')
    expect(corpus.demo.parcours.preparation.validees).toEqual([])
    expect(Object.keys(corpus.membership)).toHaveLength(0)
    const recents = await page.evaluate(() => window.sonal.corpus.recents())
    expect(recents.some((r) => r.type === 'local' && r.dir === dir)).toBe(false)
    await page.getByRole('button', { name: 'Revenir aux parcours', exact: true }).first().click()
    await expect(catalogue(page).locator('.progression-pp')).toHaveText('0 étape sur 4')
    await expect(catalogue(page).locator('select')).toHaveCount(0)
    await expect(catalogue(page).getByRole('button', { name: 'Retrouver mon dossier…', exact: true })).toHaveCount(0)
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('une étape de Préparation choisie directement est rejointe après ouverture de la démo', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-etape-preparation-'))
  const app = await lancer(join(racine, 'profil'))
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    decompresserExemple('preparation', join(racine, 'exercice'))
    await choisirDossierExemple(app, join(racine, 'exercice'))
    await page.locator('.carte-demo.parcours').click()
    await catalogue(page).locator('.liste-pp').getByRole('button', { name: /Ajouter les documents du projet/ }).click()
    await expect(telechargement(page)).toContainText('Obtenir la démo « Préparer et suivre »')
    await ouvrirTelecharge(page)
    await expect(page.locator('.spotlight-bulle')).toContainText('Ajouter les documents du projet')
    expect(lireCorpus(join(racine, 'exercice')).demo.parcours.preparation.validees).toEqual([])
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('l’entrée directe par Traitement ouvre le corpus téléchargé puis garde l’étape choisie', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-traitement-direct-'))
  const app = await lancer(join(racine, 'profil'))
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    decompresserExemple('traitement', join(racine, 'corpus'))
    await choisirDossierExemple(app, join(racine, 'corpus'))
    await page.locator('.carte-demo.parcours').click()
    await catalogue(page).getByRole('button', { name: /^Importer et traiter/ }).click()
    await catalogue(page).getByRole('button', { name: /Prendre des notes à chaud/ }).click()
    await ouvrirTelecharge(page)
    await expect(page.locator('.spotlight-bulle')).toContainText('Prendre des notes à chaud')
    await page.getByRole('button', { name: 'Revenir aux parcours', exact: true }).first().click()
    await catalogue(page).getByRole('button', { name: /^Préparer et suivre/ }).click()
    await expect(catalogue(page).locator('.progression-pp')).toHaveText('0 étape sur 4')
    await catalogue(page).locator('.liste-pp').getByRole('button', { name: /Organiser le suivi/ }).click()
    await expect(telechargement(page)).toContainText('Obtenir la démo « Préparer et suivre »')
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('l’exploration transcrite ouvre quatre entretiens et leurs audios livrés avec le corpus', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-libre-'))
  const app = await lancer(join(racine, 'profil'))
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    const dir = join(racine, 'corpus')
    await ouvrirLibre(app, page, dir)
    await expect(page.locator('.corpus-ecran')).toBeVisible()
    await expect(page.locator('.carte-ent')).toHaveCount(4)
    const corpus = lireCorpus(dir)
    expect(corpus.demo).toMatchObject({ exemple: 'synth', usage: 'libre', racineSources: '.' })
    for (const id of Object.keys(corpus.membership)) {
      const entretien = JSON.parse(readFileSync(join(dir, 'entretiens', `${id}.json`), 'utf8'))
      expect(entretien.meta.audioRef).toBe(`audio/${corpus.membership[id].titre}.mp3`)
      expect(existsSync(join(dir, entretien.meta.audioRef))).toBe(true)
    }
    expect((await page.evaluate(() => window.sonal.corpus.recents())).some((r) => r.type === 'local' && r.dir === dir)).toBe(true)
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('l’exemple annoté ouvre Synthèse sans guide et conserve les 324 annotations', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-annote-'))
  const app = await lancer(join(racine, 'profil'))
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    const dir = join(racine, 'corpus')
    await ouvrirLibre(app, page, dir, true)
    await expect(page.locator('.espace-analyse')).toBeVisible()
    await expect(page.locator('.spotlight-bulle')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Masquer le repère du corpus exemple' })).toBeVisible()
    const corpus = lireCorpus(dir)
    expect(corpus.demo.exemple).toBe('synth-annote')
    const entretiens = Object.keys(corpus.membership).map((id) => JSON.parse(readFileSync(join(dir, 'entretiens', `${id}.json`), 'utf8')))
    expect(entretiens.reduce((n, e) => n + e.annotations.length, 0)).toBe(324)
    expect(entretiens.every((e) => existsSync(join(dir, e.meta.audioRef)))).toBe(true)
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('reprendre une exploration ne réimporte pas les entretiens renommés ou supprimés', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-reprise-exemple-'))
  const profil = join(racine, 'profil'), dir = join(racine, 'corpus')
  let app = await lancer(profil)
  try {
    let page = await app.firstWindow()
    await attendreAccueil(page)
    await ouvrirLibre(app, page, dir)
    await app.close()
    const corpus = lireCorpus(dir)
    const [premier, retire] = Object.keys(corpus.membership)
    corpus.membership[premier].titre = 'Mon titre conservé'
    delete corpus.membership[retire]
    corpus.ordreEntretiens = corpus.ordreEntretiens.filter((id: string) => id !== retire)
    writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(corpus))
    rmSync(join(dir, 'entretiens', `${retire}.json`))
    app = await lancer(profil, { preserverSettings: true })
    page = await app.firstWindow()
    await attendreAccueil(page)
    await page.locator('.carte-demo.exemples').click()
    await page.locator('.exemple').filter({ has: page.getByRole('heading', { name: 'Entretiens déjà importés', exact: true }) }).getByRole('button', { name: 'Reprendre mon corpus', exact: true }).click()
    await expect(page.locator('.carte-ent')).toHaveCount(3)
    expect(Object.values(lireCorpus(dir).membership).map((m: any) => m.titre)).toContain('Mon titre conservé')
    await expect(telechargement(page)).toHaveCount(0)
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('une nouvelle session retrouve les démos enregistrées et leurs acquis sans lancer le guide', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-reprise-exercice-'))
  const profil = join(racine, 'profil'), dir = join(racine, 'exercice'), sources = join(racine, 'sources')
  ecrireSeedDemo(dir)
  const corpus = lireCorpus(dir)
  corpus.demo = { id: 'exercice-traitement', exemple: 'synth', usage: 'apprentissage',
    racineSources: sources, parcoursApprentissage: 'traitement', dernierParcoursId: 'traitement',
    parcours: { traitement: { validees: ['coder'] } } }
  writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(corpus))
  ecrireSeedDemo(join(profil, 'corpus'))
  writeFileSync(join(profil, 'settings.json'), JSON.stringify({
    recents: [join(profil, 'corpus')],
    exemples: { sources, travaux: [{ id: corpus.demo.id, dir, nom: 'Exercice',
      exemple: 'synth', usage: 'apprentissage', parcoursApprentissage: 'traitement' }],
    apprentissages: { traitement: corpus.demo.id }, libres: {} },
  }))
  const app = await lancer(profil, { preserverSettings: true })
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    expect((await page.evaluate(() => window.sonal.corpus.recents())).some((r) => r.type === 'local' && r.dir === dir)).toBe(false)
    await page.locator('.carte-demo.parcours').click()
    await catalogue(page).getByRole('button', { name: /^Importer et traiter/ }).click()
    await expect(catalogue(page).locator('.progression-pp')).toHaveText('1 étape sur 6')
    await expect(catalogue(page).getByRole('button', { name: 'Recommencer avec un nouveau téléchargement…' })).toBeVisible()
    expect(lireCorpus(dir).demo.parcours.traitement.validees).toEqual(['coder'])
    await expect(page.locator('.spotlight-bulle')).toHaveCount(0)
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('ouvrir manuellement un corpus d’apprentissage le rattache sans bascule ni guide automatique', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-rattachement-'))
  const dir = join(racine, 'exercice')
  ecrireSeedDemo(dir)
  const corpus = lireCorpus(dir)
  corpus.demo = { id: 'exercice-traitement', exemple: 'synth', usage: 'apprentissage',
    racineSources: join(racine, 'sources'), parcoursApprentissage: 'traitement',
    parcours: { traitement: { validees: ['coder'] } } }
  writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(corpus))
  const app = await lancer(join(racine, 'profil'))
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    const avant = await page.evaluate(() => window.sonal.corpus.dossierCourant())
    await choisirDossierExemple(app, dir)
    await page.locator('.ouvrir-corpus').click()
    await expect(catalogue(page)).toBeVisible()
    expect(await page.evaluate(() => window.sonal.corpus.dossierCourant())).toEqual(avant)
    await expect(page.locator('.spotlight-bulle')).toHaveCount(0)
    await catalogue(page).getByRole('button', { name: /^Importer et traiter/ }).click()
    await expect(catalogue(page).getByRole('button', { name: 'Recommencer avec un nouveau téléchargement…' })).toBeVisible()
    expect((await page.evaluate(() => window.sonal.corpus.recents())).some((r) => r.type === 'local' && r.dir === dir)).toBe(false)
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('un corpus déplacé se retrouve sans nouveau téléchargement et sans modifier le corpus actif avant reprise', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-exercice-deplace-'))
  const profil = join(racine, 'profil'), dir = join(racine, 'ancien'), nouveau = join(racine, 'deplace')
  let app = await lancer(profil)
  try {
    let page = await app.firstWindow()
    await attendreAccueil(page)
    await preparerApprentissage(app, page, join(racine, 'sources'), dir, 'preparation')
    await app.close()
    const id = lireCorpus(dir).demo.id
    renameSync(dir, nouveau)
    app = await lancer(profil, { preserverSettings: true })
    page = await app.firstWindow()
    await attendreAccueil(page)
    const avant = await page.evaluate(() => window.sonal.corpus.dossierCourant())
    await page.locator('.carte-demo.parcours').click()
    await expect(catalogue(page)).toContainText('Nous ne retrouvons plus cette démo')
    await choisirDossierExemple(app, nouveau)
    await catalogue(page).getByRole('button', { name: 'Retrouver mon dossier…', exact: true }).click()
    await expect(catalogue(page).getByRole('button', { name: 'Recommencer avec un nouveau téléchargement…' })).toBeVisible()
    expect(await page.evaluate(() => window.sonal.corpus.dossierCourant())).toEqual(avant)
    await catalogue(page).getByRole('button', { name: 'Commencer le parcours', exact: true }).click()
    await expect(page.getByTestId('consigne-pas-a-pas')).toContainText('Organiser le suivi')
    expect(lireCorpus(nouveau).demo.id).toBe(id)
    await expect(telechargement(page)).toHaveCount(0)
    await expect(page.locator('.modale-nouveau')).toHaveCount(0)
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('ouvrir un exemple téléchargé avec le bouton standard le reconnaît comme exemple', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-ouverture-standard-'))
  const parcoursDir = join(racine, 'parcours'), libreDir = join(racine, 'libre')
  decompresserExemple('traitement', parcoursDir)
  decompresserExemple('synth-annote', libreDir)
  const app = await lancer(join(racine, 'profil'))
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    const avant = await page.evaluate(() => window.sonal.corpus.dossierCourant())
    await choisirDossierExemple(app, parcoursDir)
    await page.locator('.ouvrir-corpus').click()
    await expect(catalogue(page)).toBeVisible()
    await expect(catalogue(page).getByRole('button', { name: /^Importer et traiter/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(catalogue(page).getByRole('button', { name: 'Recommencer avec un nouveau téléchargement…' })).toBeVisible()
    expect(await page.evaluate(() => window.sonal.corpus.dossierCourant())).toEqual(avant)
    expect(lireCorpus(parcoursDir).demo).toMatchObject({ usage: 'apprentissage', parcoursApprentissage: 'traitement' })
    await page.keyboard.press('Escape')
    await choisirDossierExemple(app, libreDir)
    await page.locator('.ouvrir-corpus').click()
    await expect.poll(async () => (await page.evaluate(() => window.sonal.corpus.dossierCourant())).dir).toBe(realpathSync(libreDir))
    expect(lireCorpus(libreDir).demo).toMatchObject({ exemple: 'synth-annote', usage: 'libre' })
    const recents = await page.evaluate(() => window.sonal.corpus.recents())
    expect(recents.find((r) => r.type === 'local' && r.dir === realpathSync(libreDir))).toMatchObject({ exemple: 'synth-annote' })
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})

test('le corpus d’un autre exemple est refusé sans être modifié', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-refus-exercice-'))
  const dir = join(racine, 'analyse')
  decompresserExemple('analyse', dir)
  const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
  const app = await lancer(join(racine, 'profil'))
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    await choisirDossierExemple(app, dir)
    await page.locator('.carte-demo.parcours').click()
    await catalogue(page).getByRole('button', { name: 'Commencer le parcours', exact: true }).click()
    await ouvrirTelecharge(page)
    await expect(telechargement(page).getByRole('alert')).toContainText('« Analyser et interpréter »')
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
    expect((await page.evaluate(() => window.sonal.exemples.etat())).travaux).toHaveLength(0)
  } finally { await app.close(); rmSync(racine, { recursive: true, force: true }) }
})
