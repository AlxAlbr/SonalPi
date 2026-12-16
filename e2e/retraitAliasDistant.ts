import { expect, type Page } from '@playwright/test'

/** Retire la graphie employée par les deux entretiens du corpus synthétique. */
export async function retirerAliasDistant(page: Page, mode: 'conserver' | 'retirer') {
  await page.getByRole('button', { name: 'Gérer les alias de Karine / Karin', exact: true }).click()
  await page.getByRole('button', { name: 'Retirer l’alias Karine', exact: true }).click()
  const dialogue = page.getByRole('dialog', { name: 'Retirer « Karine » de la règle « Karin » ?', exact: true })
  await expect(dialogue).toContainText('8 passages dans 2 entretiens', { timeout: 90_000 })
  await expect(dialogue.getByRole('checkbox')).toBeDisabled()
  await expect(dialogue).toContainText('Les noms d’origine pourront redevenir visibles.')
  const choix = dialogue.getByRole('radio', { name: mode === 'retirer' ? /Retirer les pseudonymisations/ : /Garder les pseudonymisations/ })
  await choix.click()
  await expect(choix).toBeChecked({ timeout: 90_000 })
  const valider = dialogue.getByRole('button', { name: 'Retirer l’alias', exact: true })
  await expect(valider).toBeDisabled(); await dialogue.getByRole('checkbox').check(); await valider.click()
  await expect(dialogue).toBeHidden({ timeout: 90_000 })
  await expect(page.getByRole('button', { name: 'Gérer les alias de Karin', exact: true })).toBeVisible()
}
