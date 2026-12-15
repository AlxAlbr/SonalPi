import { test, expect, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { coderTheme, entrerCorpus, entrerEntretien, lancer, ouvrirAnalyse, retourCorpus } from './util'

/** Ouvre le corpus de démonstration, complété d'un entretien sans texte qui ne correspond à aucun critère. */
async function ouvrirAvecEntretienVide() {
  const app = await lancer(mkdtempSync(join(tmpdir(), 'sonal-vues-')))
  const page = await app.firstWindow()
  await entrerCorpus(page)
  await page.evaluate(async () => { await window.sonal.corpus.creerEntretienVide('Entretien sans texte') })
  await page.reload()
  await entrerCorpus(page)
  await expect(page.locator('.carte-ent')).toHaveCount(2)
  return { app, page }
}
const capture = (page: Page, nom: string) =>
  process.env.SONAL_CAPTURES ? page.screenshot({ path: join(process.env.SONAL_CAPTURES, `${nom}.png`) }) : undefined

test('pendant une recherche, la liste peut se limiter aux entretiens concernés', async () => {
  const { app, page } = await ouvrirAvecEntretienVide()
  try {
    const cartes = page.locator('.carte-ent')
    const vues = page.getByRole('group', { name: 'Présentation des résultats' })
    const champ = page.getByLabel('Rechercher dans le corpus')
    // L'entretien sélectionné est celui que le filtre va masquer.
    await cartes.filter({ hasText: 'Entretien sans texte' }).click()
    await page.getByRole('button', { name: 'Rechercher dans tous les entretiens' }).click()
    await expect(vues).toHaveCount(0)

    await champ.fill('Lyon')
    await champ.press('Enter')
    await expect(vues.getByRole('button', { name: 'Vue d’ensemble' })).toHaveAttribute('aria-pressed', 'true')
    await expect(cartes).toHaveCount(2)
    await capture(page, 'recherche-ensemble')
    await vues.getByRole('button', { name: 'Entretiens concernés' }).click()
    await expect(cartes).toHaveCount(1)
    await expect(cartes).not.toContainText('Entretien sans texte')
    // La liste reste accessible au clavier.
    await expect(cartes).toHaveAttribute('tabindex', '0')
    await capture(page, 'recherche-concernes')

    // Un extrait choisi reste choisi en revenant aux cartes.
    await vues.getByRole('button', { name: 'Extraits' }).click()
    const extraits = page.locator('.extraits-recherche .extrait')
    await expect(extraits).toHaveCount(1)
    await expect(extraits.locator('mark')).toHaveText('Lyon')
    await expect(page.locator('.cartes-ent')).toBeHidden()
    await page.locator('.occ-rech-btn').first().click()
    await expect(extraits).toHaveClass(/selection/)
    await capture(page, 'recherche-extraits')
    await vues.getByRole('button', { name: 'Entretiens concernés' }).click()
    await expect(page.locator('.transcript-ent mark.courante')).toHaveText('Lyon')

    await champ.fill('introuvable')
    await champ.press('Enter')
    await expect(cartes).toHaveCount(0)
    await expect(page.locator('.liste-entretiens')).toContainText('Aucun entretien ne contient « introuvable ».')

    // Fermer la recherche fait revenir toutes les cartes.
    await page.getByRole('button', { name: 'Fermer la recherche' }).click()
    await expect(vues).toHaveCount(0)
    await expect(cartes).toHaveCount(2)
  } finally {
    await app.close()
  }
})

test('Tri et synthèse propose les entretiens concernés parmi ses vues', async () => {
  const { app, page } = await ouvrirAvecEntretienVide()
  try {
    await entrerEntretien(page)
    const editeur = page.locator('.editeur')
    await editeur.click()
    await editeur.press('ControlOrMeta+a')
    await coderTheme(page, 'Famille')
    await expect.poll(() => editeur.locator('.annot').count()).toBeGreaterThan(0)
    await retourCorpus(page)
    await ouvrirAnalyse(page, 'synthese')
    const panneau = page.locator('.panneau-synthese')
    await page.locator('.cote-synthese label').filter({ hasText: 'Famille' }).locator('input').check()
    await expect(panneau.locator('.bilan')).toContainText('dans 1 entretien')

    const vues = panneau.getByRole('group', { name: 'Présentation des résultats' })
    await expect(vues.getByRole('button')).toHaveText(['Vue d’ensemble', 'Entretiens concernés', 'Extraits'])
    await expect(panneau.locator('.carte')).toHaveCount(2)
    await vues.getByRole('button', { name: 'Entretiens concernés' }).click()
    await expect(panneau.locator('.carte')).toHaveCount(1)
    await capture(page, 'synthese-concernes')
    await vues.getByRole('button', { name: 'Extraits' }).click()
    await expect(panneau.locator('.carte')).toHaveCount(0)
    await expect(panneau.locator('.liste')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('dans Lexico, les en-têtes trient comme dans un tableur', async () => {
  const { app, page } = await ouvrirAvecEntretienVide()
  try {
    await entrerEntretien(page)
    const editeur = page.locator('.editeur')
    await editeur.click()
    await editeur.press('ControlOrMeta+a')
    await coderTheme(page, 'Famille')
    await expect.poll(() => editeur.locator('.annot').count()).toBeGreaterThan(0)
    await retourCorpus(page)
    await ouvrirAnalyse(page, 'lexico')
    const panneau = page.locator('.panneau-lexico')
    await panneau.locator('.comparer select').selectOption('aucune')
    const entete = (nom: string) => panneau.locator('thead th').filter({ has: page.getByRole('button', { name: nom, exact: true }) })
    const colonne = (rang: number) => panneau.locator(`tbody tr td:nth-child(${rang})`).allInnerTexts()
    await expect(entete('Total')).toHaveAttribute('aria-sort', 'descending')

    await entete('Forme').getByRole('button').click()
    await expect(entete('Forme')).toHaveAttribute('aria-sort', 'ascending')
    const formes = await colonne(2)
    expect(formes).toEqual([...formes].sort((a, b) => a.localeCompare(b, 'fr')))
    await entete('Forme').getByRole('button').click()
    await expect(entete('Forme')).toHaveAttribute('aria-sort', 'descending')
    expect(await colonne(2)).toEqual([...formes].reverse())

    await entete('Total').getByRole('button').click()
    await expect(entete('Total')).toHaveAttribute('aria-sort', 'ascending')
    const totaux = (await colonne(3)).map(Number)
    expect(totaux).toEqual([...totaux].sort((a, b) => a - b))
    await capture(page, 'lexico-total')

    // Une colonne de comparaison se trie aussi ; si elle disparaît, le tri par total revient.
    await panneau.locator('.comparer select').selectOption('themes')
    await entete('Famille').getByRole('button').click()
    await expect(entete('Famille')).toHaveAttribute('aria-sort', 'ascending')
    await entete('Famille').getByRole('button').click()
    await expect(entete('Famille')).toHaveAttribute('aria-sort', 'descending')
    await capture(page, 'lexico-themes')
    await panneau.locator('.comparer select').selectOption('aucune')
    await expect(entete('Total')).toHaveAttribute('aria-sort', 'descending')
  } finally {
    await app.close()
  }
})
