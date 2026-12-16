import { expect, test, type Page } from '@playwright/test'
import { entrerEntretien, ouvrirSurCorpus, selectionner } from './util'

const boutons = (page: Page) => page.locator('.outils-editeur .bouton-volet')

async function reglages(page: Page, action: (fenetre: ReturnType<Page['locator']>) => Promise<void>) {
  await page.locator('.outils-editeur [data-tour="reglage-onglets"]').click()
  const fenetre = page.locator('#panneau-onglets-entretien')
  await action(fenetre)
  await page.keyboard.press('Escape')
  await expect(fenetre).toHaveCount(0)
}

test('Cas et Recueils s’ajoutent au-dessus du texte et montrent ce qui reprend l’entretien', async () => {
  const { app, page } = await ouvrirSurCorpus('sonal-volet-associations-')
  try {
    await entrerEntretien(page)
    await expect(boutons(page)).toHaveText(['Journal', 'Notes', 'Données'])

    // Trois boutons au plus : il faut en retirer un pour en ajouter un autre.
    await reglages(page, async (fenetre) => {
      await expect(fenetre.locator('[data-outil="cas"]')).toBeDisabled()
      await expect(fenetre.getByText('Décochez un bouton pour en ajouter un autre.')).toBeVisible()
      await fenetre.locator('[data-outil="journal"]').uncheck()
      await fenetre.locator('[data-outil="notes"]').uncheck()
      await fenetre.locator('[data-outil="cas"]').check()
      await fenetre.locator('[data-outil="recueils"]').check()
      await expect(fenetre.locator('[data-outil="notes"]')).toBeDisabled()
      if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/entretien-reglages.png` })
    })
    await expect(boutons(page)).toHaveText(['Données', 'Cas', 'Recueils'])

    // Sans cas, le panneau dit quoi faire ; sans sélection, le bouton aussi.
    await boutons(page).filter({ hasText: 'Cas' }).click()
    const cas = page.locator('#panneau-cas-entretien')
    await expect(cas.getByText('Aucun cas ne contient cet entretien')).toBeVisible()
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/entretien-cas-vide.png` })

    await selectionner(page, 'Karine habite Lyon')
    await cas.getByRole('button', { name: '+ Passage' }).click()
    const dialogueCas = page.getByRole('dialog', { name: 'Ajouter à un cas', exact: true })
    await dialogueCas.getByRole('button', { name: 'Créer un nouveau cas', exact: true }).click()
    await dialogueCas.getByLabel('Nom du nouveau cas *').fill('Portrait de Karine')
    await dialogueCas.getByRole('button', { name: 'Créer et associer', exact: true }).click()
    await page.getByRole('button', { name: 'Fermer la confirmation' }).click()
    await expect(cas.locator('.association .nom')).toHaveText(['Portrait de Karine'])
    const passage = cas.locator('.gabarit-ligne')
    await expect(passage).toContainText('Karine habite Lyon')

    // Le recueil s'ouvre à la place des cas.
    await boutons(page).filter({ hasText: 'Recueils' }).click()
    await expect(cas).toHaveCount(0)
    const recueils = page.locator('#panneau-recueils-entretien')
    await selectionner(page, 'Karine habite Lyon')
    await recueils.getByRole('button', { name: '+ Passage' }).click()
    const dialogueRecueil = page.getByRole('dialog', { name: 'Ajouter à un recueil', exact: true })
    await dialogueRecueil.getByLabel('Nom du nouveau recueil').fill('Citations terrain')
    await dialogueRecueil.getByRole('button', { name: 'Ajouter le passage', exact: true }).click()
    await page.getByRole('button', { name: 'Fermer la confirmation' }).click()
    await expect(recueils.locator('.association .nom')).toHaveText(['Citations terrain'])
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/entretien-recueils.png` })

    // Un clic retrouve le passage, même après une correction placée avant lui.
    await page.locator('.cadre .ProseMirror p').first().click()
    await page.keyboard.press('Home')
    await page.keyboard.type('Bonjour. ')
    await recueils.locator('.gabarit-ligne').click()
    await expect(page.locator('.reperage-hit')).toHaveText('Karine habite Lyon')

    // La liste suit le texte pendant la frappe.
    await page.keyboard.press('Control+End')
    await selectionner(page, 'habite')
    await page.keyboard.type('quitte')
    await expect(recueils.locator('.gabarit-ligne')).toContainText('Karine quitte Lyon')

    // Ouvrir le recueil, puis revenir : le panneau est toujours là.
    await recueils.locator('.association h4 button').click()
    await expect(page.locator('[data-recueil-item]').first()).toBeVisible()
    await page.getByRole('button', { name: /Revenir au passage/ }).click()
    await expect(recueils.locator('.association .nom')).toHaveText(['Citations terrain'])

    // Masquer le bouton ouvert referme le volet ; le choix est retrouvé ensuite.
    await reglages(page, async (fenetre) => { await fenetre.locator('[data-outil="recueils"]').uncheck() })
    await expect(recueils).toHaveCount(0)
    await expect(boutons(page)).toHaveText(['Données', 'Cas'])
    await boutons(page).filter({ hasText: 'Cas' }).click()
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/entretien-cas.png` })
    await cas.locator('.association h4 button').click()
    const ecranCas = page.locator('#contenu-cas-organisation')
    await expect(ecranCas.getByText('Portrait de Karine').first()).toBeVisible()

    // Un cas créé ailleurs apparaît aussi, avec ce qu'il réunit de lui-même.
    await ecranCas.getByRole('button', { name: 'Nouveau cas' }).click()
    await ecranCas.getByRole('button', { name: 'Des entretiens entiers' }).click()
    await ecranCas.getByRole('checkbox', { name: 'Entretien Karine' }).check()
    const creer = ecranCas.getByRole('button', { name: /^Créer (le|les \d+) cas$/ })
    await creer.click()
    await expect(creer).toHaveCount(0)
    await page.getByRole('button', { name: /Revenir au passage/ }).click()
    await expect(cas.locator('.association')).toHaveCount(2)
    await expect(cas.locator('.automatique')).toContainText('Tout l’entretien')
    if (process.env.CAPTURES) {
      await cas.locator('.association h4 button').last().hover()
      await page.screenshot({ path: `${process.env.CAPTURES}/entretien-cas-deux.png` })
    }
  } finally {
    await app.close()
  }
})
