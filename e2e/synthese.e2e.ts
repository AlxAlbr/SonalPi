import { test, expect } from '@playwright/test'
import { creerLocuteurFixture } from '../test/fixtures/identitesLocuteurs'
import { ouvrir, coderTheme, ouvrirAnalyse, retourCorpus } from './util'

test('recalcule les extraits dès que la sélection change dans l’espace d’analyse', async () => {
  const { app, page } = await ouvrir()
  try {
    const editeur = page.locator('.editeur')
    await editeur.click()
    await editeur.press('ControlOrMeta+a')
    await coderTheme(page, 'Famille')
    await expect.poll(() => editeur.locator('.annot').count()).toBeGreaterThan(0)
    await retourCorpus(page)

    const fixture = await page.evaluate(async () => {
      const inventaire = await window.sonal.corpus.inventaireIdentitesLocuteurs()
      const participation = inventaire.participations.find((p) => p.nom === 'Karine')
      if (!participation) throw new Error('Participation de Karine absente du corpus de test.')
      return { dir: (await window.sonal.corpus.dossierCourant()).dir, reference: { entretienId: participation.entretienId, participationId: participation.participationId } }
    })
    creerLocuteurFixture(fixture.dir, 'Identité corpus de Karine', [fixture.reference])

    await ouvrirAnalyse(page, 'synthese')
    const cote = page.locator('.espace-analyse .cote-synthese')
    const panneau = page.locator('.espace-analyse .panneau-synthese')
    // Sans thème choisi, le panneau invite à en cocher un.
    await expect(panneau).toContainText('Choisissez un ou plusieurs thèmes')

    // Tous les entretiens sont retenus par défaut.
    await cote.locator('[data-tour="section-entretiens-synthese"]').click()
    const entretiens = cote.locator('.section.ouverte').filter({ has: page.locator('[data-tour="section-entretiens-synthese"]') }).locator('.choix input')
    expect(await entretiens.count()).toBeGreaterThan(0)
    for (let index = 0; index < await entretiens.count(); index++) await expect(entretiens.nth(index)).toBeChecked()
    await expect(cote.locator('[data-tour="section-entretiens-synthese"] .resume')).toHaveText(/^tous/)

    // Cocher un thème suffit : le calcul part seul.
    await cote.locator('label').filter({ hasText: 'Famille' }).locator('input').check()
    await expect(panneau.locator('.bilan')).toHaveText(/[1-9]\d* extraits?\s*dans 1 entretien/)
    await expect(cote.locator('[data-tour="section-themes-synthese"] .resume')).toHaveText('1 choisi')

    // Restreindre aux paroles d'un locuteur relance le calcul, sans bouton à cliquer.
    await cote.locator('[data-tour="section-locuteurs-synthese"]').click()
    await expect(cote.getByRole('checkbox', { name: 'Identité corpus de Karine', exact: true })).toHaveCount(0)
    await cote.getByRole('checkbox', { name: 'Karine', exact: true }).check()
    await expect(panneau.locator('.bilan')).toHaveText(/^1 extrait\s*dans 1 entretien/)
    await expect(cote.locator('[data-tour="section-locuteurs-synthese"] .resume')).toHaveText('1 choisi')
    await expect(cote.getByRole('checkbox', { name: 'Locuteurs non associés', exact: true })).not.toBeChecked()
    await expect(cote.getByRole('checkbox', { name: 'Passages sans locuteur', exact: true })).not.toBeChecked()
  } finally {
    await app.close()
  }
})
