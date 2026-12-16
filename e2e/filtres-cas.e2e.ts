import { expect, test } from '@playwright/test'
import { ouvrirAnalyse, ouvrirOrganisation, ouvrirSurCorpus } from './util'

test('Cas apparaît au premier cas vide et sa disparition ne retire pas les filtres mémorisés', async () => {
  const { app, page } = await ouvrirSurCorpus('sonal-filtres-cas-')
  try {
    await ouvrirAnalyse(page, 'synthese')
    const synthese = page.locator('.cote-synthese')
    const sectionCasSynthese = synthese.locator('[data-tour="section-cas-synthese"]')
    const bilanSynthese = page.locator('.panneau-synthese')
    await expect(sectionCasSynthese).toHaveCount(0)
    await expect(bilanSynthese).toContainText('Choisissez un ou plusieurs thèmes')
    await ouvrirAnalyse(page, 'lexico')
    const lexico = page.locator('.cote-lexico')
    const sectionCasLexico = lexico.locator('[data-tour="section-cas-lexico"]')
    const bilanLexico = page.locator('.panneau-lexico')
    await expect(sectionCasLexico).toHaveCount(0)

    await ouvrirOrganisation(page, 'cas')
    const cas = page.locator('.cas-corpus')
    await cas.getByRole('button', { name: 'Nouveau cas' }).click()
    await cas.getByRole('button', { name: 'Rien pour l’instant' }).click()
    await cas.getByLabel('Nom du cas').fill('Dossier vide')
    await cas.getByRole('button', { name: 'Créer le cas', exact: true }).click()
    await ouvrirAnalyse(page, 'lexico')
    await expect(sectionCasLexico).toBeVisible()
    await expect(sectionCasLexico).toHaveAttribute('aria-expanded', 'false')
    await sectionCasLexico.click()
    await lexico.getByRole('checkbox', { name: 'Dossier vide' }).check()

    // Dans Tri et synthèse, un cas suffit à lancer le calcul, même sans thème.
    await ouvrirAnalyse(page, 'synthese')
    await expect(sectionCasSynthese).toBeVisible()
    await expect(sectionCasSynthese).toHaveAttribute('aria-expanded', 'false')
    await sectionCasSynthese.click()
    await synthese.getByRole('checkbox', { name: 'Dossier vide' }).check()
    await expect(bilanSynthese.locator('.bilan')).toHaveText(/0 extrait\s*dans 0 entretien/)

    await ouvrirOrganisation(page, 'cas')
    page.once('dialog', (dialogue) => dialogue.accept())
    await cas.getByRole('button', { name: 'Actions sur le cas « Dossier vide »' }).click()
    await cas.getByRole('button', { name: 'Supprimer le cas…', exact: true }).click()
    await ouvrirAnalyse(page, 'synthese')
    await expect(sectionCasSynthese).toHaveCount(0)
    await expect(bilanSynthese).toContainText('Un cas choisi n’existe plus.')
    await bilanSynthese.getByRole('button', { name: 'Retirer ce critère', exact: true }).click()
    await expect(bilanSynthese).not.toContainText('Un cas choisi n’existe plus.')
    await expect(bilanSynthese).toContainText('Choisissez un ou plusieurs thèmes')

    await ouvrirAnalyse(page, 'lexico')
    await expect(sectionCasLexico).toHaveCount(0)
    await expect(bilanLexico.getByRole('button', { name: 'Retirer le filtre Cas', exact: true })).toBeVisible()
    await bilanLexico.getByRole('button', { name: 'Retirer le filtre Cas', exact: true }).click()
    await expect(bilanLexico.getByRole('button', { name: 'Retirer le filtre Cas', exact: true })).toHaveCount(0)
  } finally {
    await app.close()
  }
})
