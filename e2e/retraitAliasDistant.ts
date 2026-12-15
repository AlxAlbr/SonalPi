import { expect, type Page } from '@playwright/test'

/** Retire la graphie employée par les deux entretiens du corpus synthétique. */
export async function retirerAliasDistant(page: Page, mode: 'conserver' | 'retirer') {
  await page.getByRole('button', { name: 'Gérer les alias de Karine / Karin', exact: true }).click()
  await page.getByRole('button', { name: 'Retirer l’alias Karine', exact: true }).click()
  const dialogue = page.getByRole('dialog', { name: 'Retirer un alias', exact: true })
  if (mode === 'retirer') await dialogue.getByRole('radio', { name: /Enlever ces pseudonymisations/ }).check()
  await expect(dialogue).toContainText('8 passage(s) concerné(s) dans 2 entretien(s)')
  const valider = dialogue.getByRole('button', { name: 'Retirer l’alias', exact: true })
  await expect(valider).toBeDisabled(); await dialogue.getByRole('checkbox').check(); await valider.click()
  await expect(dialogue).toBeHidden({ timeout: 90_000 })
  await expect(page.getByRole('button', { name: 'Gérer les alias de Karin', exact: true })).toBeVisible()
}
