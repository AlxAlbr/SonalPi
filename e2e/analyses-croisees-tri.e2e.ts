import { test, expect } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { attendreAccueil, lancer } from './util'
import { preparerApprentissage } from './exemples-util'

test('les en-têtes de la matrice trient les thèmes comme dans un tableur', async () => {
  const racine = mkdtempSync(join(tmpdir(), 'sonal-tri-matrice-'))
  const app = await lancer(join(racine, 'profil'))
  try {
    const page = await app.firstWindow()
    await attendreAccueil(page)
    await preparerApprentissage(app, page, join(racine, 'sources'), join(racine, 'analyse'), 'analyse')
    await page.locator('[data-tour="ouvrir-analyses-croisees"]').click()
    const panneau = page.locator('.panneau-analyses')
    await expect(panneau.locator('.cellule').first()).toBeVisible({ timeout: 30_000 })

    const entetes = panneau.locator('thead th')
    const themes = () => panneau.locator('tbody th').allInnerTexts()
    const valeurs = async (rang: number) => (await panneau.locator(`tbody tr > :nth-child(${rang})`).allInnerTexts())
      .map((texte) => Number(texte.replace(/[^\d,]/g, '').replace(',', '.')))
    const croissant = (liste: number[]) => [...liste].sort((a, b) => a - b)
    const ordreCorpus = await themes()
    expect(ordreCorpus.length).toBeGreaterThan(3)

    // Une colonne d'entretien, puis le total : croissant, puis décroissant.
    for (const rang of [2, await entetes.count()]) {
      const entete = entetes.nth(rang - 1)
      await entete.getByRole('button').click()
      await expect(entete).toHaveAttribute('aria-sort', 'ascending')
      expect(await valeurs(rang)).toEqual(croissant(await valeurs(rang)))
      await entete.getByRole('button').click()
      await expect(entete).toHaveAttribute('aria-sort', 'descending')
      expect(await valeurs(rang)).toEqual(croissant(await valeurs(rang)).reverse())
      expect(new Set(await valeurs(rang)).size).toBeGreaterThan(1)
    }
    if (process.env.SONAL_CAPTURES) await page.screenshot({ path: join(process.env.SONAL_CAPTURES, 'matrice-tri.png') })

    // Le tri suit la valeur affichée.
    await panneau.locator('[data-tour="mesure-analyse"]').selectOption('couverture')
    const total = await entetes.count()
    expect(await valeurs(total)).toEqual(croissant(await valeurs(total)).reverse())

    await entetes.first().getByRole('button', { name: 'Thème', exact: true }).click()
    const noms = (await themes()).map((nom) => nom.trim())
    expect(noms).toEqual([...noms].sort((a, b) => a.localeCompare(b, 'fr')))

    // Les options ramènent l'ordre du corpus.
    await panneau.getByRole('button', { name: 'Options' }).click()
    const retour = panneau.getByRole('button', { name: 'Remettre les thèmes dans l’ordre du corpus' })
    await retour.click()
    expect(await themes()).toEqual(ordreCorpus)
    await expect(retour).toBeDisabled()
    if (process.env.SONAL_CAPTURES) await page.screenshot({ path: join(process.env.SONAL_CAPTURES, 'matrice-options.png') })
  } finally {
    await app.close()
    rmSync(racine, { recursive: true, force: true })
  }
})
