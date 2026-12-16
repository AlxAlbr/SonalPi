import { expect, test, type Page } from '@playwright/test'
import { entrerEntretien, ouvrirSurCorpus, selectionner } from './util'

async function ouvrirAjoutRecueil(page: Page) {
  await selectionner(page, 'Karine habite Lyon')
  const centre = await page.evaluate(() => {
    const plage = window.getSelection()!.getRangeAt(0).getBoundingClientRect()
    return { x: plage.x + plage.width / 2, y: plage.y + plage.height / 2 }
  })
  await page.mouse.click(centre.x, centre.y, { button: 'right' })
  await page.getByRole('menuitem', { name: /recueil/ }).click()
  return page.getByRole('dialog', { name: 'Ajouter à un recueil', exact: true })
}

test('créer un recueil depuis un passage : annulation sans écriture, focus et sélection conservés', async () => {
  const { app, page } = await ouvrirSurCorpus('sonal-ajout-cible-')
  try {
    await entrerEntretien(page)
    await page.setViewportSize({ width: 760, height: 700 })
    const avant = await page.evaluate(async () => ({
      source: await window.sonal.corpus.lireEntretien('e1'),
      recueils: (await window.sonal.corpus.ouvrir()).recueils,
    }))
    let dialogue = await ouvrirAjoutRecueil(page)
    await dialogue.getByLabel('Nom du nouveau recueil').fill('Brouillon annulé')
    await dialogue.press('Tab')
    expect(await dialogue.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await dialogue.press('Escape')
    await expect(dialogue).toHaveCount(0)
    await expect(page.locator('.editeur')).toBeFocused()
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('Karine habite Lyon')
    const apres = await page.evaluate(async () => ({
      source: await window.sonal.corpus.lireEntretien('e1'),
      recueils: (await window.sonal.corpus.ouvrir()).recueils,
    }))
    expect(apres).toEqual(avant)
    const largeurPage = () => page.evaluate(() => document.documentElement.scrollWidth)
    const largeurSansDialogue = await largeurPage()
    dialogue = await ouvrirAjoutRecueil(page)
    await dialogue.getByLabel('Nom du nouveau recueil').fill('Citations du terrain')
    // Dans une fenêtre étroite, le dialogue tient en entier et n'élargit pas la page.
    const cadre = (await dialogue.boundingBox())!
    expect(cadre.x).toBeGreaterThanOrEqual(0)
    expect(cadre.x + cadre.width).toBeLessThanOrEqual(760)
    expect(await largeurPage()).toBeLessThanOrEqual(largeurSansDialogue)
    await dialogue.getByRole('button', { name: 'Ajouter le passage', exact: true }).click()
    await expect(page.locator('.entretien-ecran')).toBeVisible()
    await expect(page.locator('.editeur')).toBeFocused()
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('Karine habite Lyon')
    await page.getByRole('button', { name: 'Ouvrir le recueil « Citations du terrain »', exact: true }).click()
    await expect(page.locator('.recueils-corpus .nom-recueil')).toHaveText('Citations du terrain')
    await expect(page.locator('.passage blockquote')).toHaveText('Karine habite Lyon')
    const recueils = await page.evaluate(async () => (await window.sonal.corpus.ouvrir()).recueils)
    expect(Object.values(recueils ?? {})).toHaveLength(1)
    expect(Object.values(recueils ?? {})[0].items).toHaveLength(1)
  } finally {
    await app.close()
  }
})

test('un ajout interrompu se termine sans doublon, même après avoir fermé la fenêtre', async () => {
  const { app, page } = await ouvrirSurCorpus('sonal-ajout-reprise-')
  try {
    await entrerEntretien(page)
    // Le recueil est créé, puis l'ajout du passage échoue une fois.
    await app.evaluate(({ ipcMain }) => {
      type Commande = (evenement: unknown, commande: { type: string }) => unknown
      const commandes = (ipcMain as unknown as { _invokeHandlers: Map<string, Commande> })._invokeHandlers
      const enregistrer = commandes.get('corpus:recueilsCommander')!
      let panne = true
      commandes.set('corpus:recueilsCommander', (evenement, commande) => {
        if (commande.type !== 'inserer-item' || !panne) return enregistrer(evenement, commande)
        panne = false
        throw new Error('Panne simulée')
      })
    })
    const dialogue = await ouvrirAjoutRecueil(page)
    await dialogue.getByLabel('Nom du nouveau recueil').fill('Citations du terrain')
    await dialogue.getByRole('button', { name: 'Ajouter le passage', exact: true }).click()
    await expect(dialogue.getByRole('alert')).toContainText('L’ajout n’a pas pu être terminé')
    await expect(dialogue.locator('.passage-a-placer')).toContainText('Karine habite Lyon')
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/echec-recueil.png` })
    await page.keyboard.press('Escape')
    await expect(dialogue).toHaveCount(0)

    await ouvrirAjoutRecueil(page)
    await dialogue.getByRole('button', { name: 'Réessayer l’ajout' }).click()
    await expect(dialogue).toHaveCount(0)
    const recueils = await page.evaluate(async () => Object.values((await window.sonal.corpus.ouvrir()).recueils ?? {}))
    expect(recueils.map(({ nom, items }) => [nom, items.length])).toEqual([['Citations du terrain', 1]])
  } finally {
    await app.close()
  }
})
