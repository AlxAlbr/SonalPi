import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { entrerCorpus, entrerEntretien, lancer, ouvrir, ouvrirEntretienParTitre, retourCorpus } from './util'

const largeur = async (page: Page, selecteur: string) => (await page.locator(selecteur).boundingBox())!.width
const actif = (page: Page) => page.locator('.volet-notes .onglets [aria-pressed="true"]')

test('la reprise de chaque entretien et la largeur du volet survivent à la relance', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-reprise-onglets-'))
  let app = await lancer(dir)
  try {
    let page = await app.firstWindow()
    await entrerCorpus(page)
    await page.evaluate(() => window.sonal.corpus.creerEntretienVide('Autre entretien'))
    await ouvrirEntretienParTitre(page, 'Entretien Karine')
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.locator('.volet-notes [data-onglet="donnees"]').click()
    await page.locator('.poignee-volet').press('ArrowLeft')
    await expect.poll(() => largeur(page, '.volet-notes')).toBe(380)
    await retourCorpus(page)
    await ouvrirEntretienParTitre(page, 'Autre entretien')
    await expect(actif(page)).toHaveText('Notes')
    await page.locator('.volet-notes [data-onglet="journal"]').click()
    await retourCorpus(page)
    await ouvrirEntretienParTitre(page, 'Entretien Karine')
    await expect(actif(page)).toHaveText('Données')
    await retourCorpus(page)
    await app.close()

    app = await lancer(dir)
    page = await app.firstWindow()
    await entrerCorpus(page)
    await page.setViewportSize({ width: 1280, height: 720 })
    await ouvrirEntretienParTitre(page, 'Autre entretien')
    await expect(actif(page)).toHaveText('Journal')
    await expect.poll(() => largeur(page, '.volet-notes')).toBe(380)
    await page.locator('.poignee-volet').dblclick()
    await expect.poll(() => largeur(page, '.volet-notes')).toBe(360)
    await retourCorpus(page)
    await ouvrirEntretienParTitre(page, 'Entretien Karine')
    await expect(actif(page)).toHaveText('Données')
    await page.locator('.bouton-reglages').click()
    await page.locator('.modale-reglages [data-outil="donnees"]').uncheck()
    await page.keyboard.press('Escape')
    await expect(actif(page)).toHaveText('Notes')
  } finally { await app.close() }
})

test('Ctrl+F reste accessible sans onglets, sans rétablir les outils masqués', async () => {
  const { app, page } = await ouvrir('sonal-droite-masquee-')
  try {
    const volet = page.locator('.volet-notes')
    const initiale = await largeur(page, '.colonne-droite')
    await page.locator('.bouton-reglages').click()
    const reglages = page.locator('.modale-reglages [data-cote="droite"]')
    for (const id of ['journal', 'notes', 'donnees', 'recueils']) await reglages.locator(`[data-outil="${id}"]`).uncheck()
    await expect(reglages.locator('.indication')).toContainText('retrouver la colonne')
    await page.keyboard.press('Escape')
    await expect(volet).toBeHidden()
    expect(await largeur(page, '.colonne-droite')).toBeGreaterThan(initiale + 200)
    await page.keyboard.press('Control+f')
    await expect(page.locator('#champ-recherche')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(volet).toBeHidden()
    await retourCorpus(page)
    await entrerEntretien(page)
    await expect(volet).toBeHidden()
    await page.locator('.bouton-reglages').click()
    await reglages.locator('.defaut').click()
    await page.keyboard.press('Escape')
    await expect(actif(page)).toHaveText('Notes')
  } finally { await app.close() }
})

test('à 760 px, les deux groupes restent accessibles sans écraser le texte', async () => {
  const { app, page } = await ouvrir('sonal-panneaux-etroits-')
  try {
    await page.setViewportSize({ width: 760, height: 700 })
    const haut = (await page.locator('.colonne-gauche').boundingBox())!
    const bas = (await page.locator('.volet-notes').boundingBox())!
    expect(haut.y + haut.height).toBeLessThanOrEqual(bas.y)
    expect(await largeur(page, '.colonne-droite')).toBeGreaterThanOrEqual(400)
    await page.locator('.colonne-gauche [data-onglet="themes"]').click()
    await page.locator('.volet-notes [data-onglet="donnees"]').click()
    await expect(page.locator('.panneau.donnees')).toBeInViewport()
    await expect(page.locator('.panneau.themes-coder')).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/onglets-760.png` })
  } finally { await app.close() }
})

test('les deux panneaux laissent la place au texte et retrouvent leur largeur', async () => {
  const { app, page } = await ouvrir('sonal-largeurs-')
  try {
    for (const taille of [1280, 1100, 1920]) {
      await page.setViewportSize({ width: taille, height: taille === 1280 ? 720 : 800 })
      await expect.poll(() => largeur(page, '.volet-notes')).toBe(taille === 1100 ? 320 : 360)
      const texte = await largeur(page, '.colonne-droite')
      expect(texte).toBeGreaterThanOrEqual(taille === 1280 ? 520 : 400)
      expect(await page.locator('.panneau.notes').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.locator('.bouton-affichage').click()
      const menu = page.locator('.affichage-texte')
      await expect(menu).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/onglets-${taille}.png` })
      await page.keyboard.press('Escape')
    }
    await page.locator('.bouton-reglages').click()
    await page.locator('.modale-reglages [data-outil="cas"]').check()
    await page.keyboard.press('Escape')
    await page.locator('.poignee-largeur').press('End')
    await page.locator('.poignee-volet').press('End')
    const largeurs = () => Promise.all(['.colonne-gauche', '.volet-notes'].map(s => largeur(page, s)))
    const grandes = await largeurs()
    expect(grandes[0]).toBeGreaterThan(500)
    expect(grandes[1]).toBeGreaterThan(400)
    await page.setViewportSize({ width: 1100, height: 800 })
    await expect.poll(() => largeur(page, '.volet-notes')).toBe(240)
    expect(await largeur(page, '.colonne-droite')).toBeGreaterThanOrEqual(400)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    const boutons = page.locator('.volet-notes .onglets button')
    await expect(boutons).toHaveCount(5)
    expect(await boutons.evaluateAll(liste => new Set(liste.map(el => el.getBoundingClientRect().top)).size)).toBe(2)
    expect(await boutons.evaluateAll(liste => liste.every(el => el.scrollWidth <= el.clientWidth))).toBe(true)
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/onglets-240.png` })
    await page.locator('.bouton-affichage').click()
    const menu = page.locator('.affichage-texte')
    for (let i = 0; i < 10; i++) await menu.getByRole('button', { name: 'Agrandir le texte' }).click()
    await expect(menu.locator('output')).toHaveText('200 %')
    await expect(menu.getByRole('button', { name: 'Agrandir le texte' })).toBeDisabled()
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/texte-200.png` })
    for (const id of ['notes', 'donnees', 'recueils', 'cas', 'journal', 'recherche']) {
      await page.locator(`button[data-onglet="${id}"]`).click()
      const contenu = page.locator(`#panneau-${id}-entretien`)
      await expect(contenu).toBeVisible()
      expect(await contenu.evaluate(el => el.scrollWidth <= el.clientWidth), id).toBe(true)
    }
    await page.setViewportSize({ width: 1920, height: 800 })
    await expect.poll(largeurs).toEqual(grandes)
  } finally { await app.close() }
})
