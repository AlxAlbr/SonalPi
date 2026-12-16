import { expect, test, type Page } from '@playwright/test'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { attendreCorpus, entrerEntretien, fermerAiguillage, ouvrirSurCorpus, selectionner } from './util'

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

    // « Modifier » ouvre le recueil par-dessus l'entretien ; le panneau montre ensuite tout son contenu.
    await recueils.getByRole('button', { name: 'Modifier « Citations terrain »' }).click()
    const fenetre = page.getByRole('dialog', { name: 'Modifier un recueil', exact: true })
    await expect(fenetre.locator('.passage blockquote')).toHaveText('Karine habite Lyon')
    await fenetre.getByRole('button', { name: 'Ajouter un titre', exact: true }).click()
    await page.keyboard.type('Lieux')
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/fenetre-recueil-modifier.png` })
    await fenetre.getByRole('button', { name: 'Fermer', exact: true }).click()
    await expect(fenetre).toHaveCount(0)
    await expect(recueils.locator('.elements > li')).toHaveText([/Karine habite Lyon/, 'Lieux'])

    // Un nouveau passage se place dans le recueil, entre deux éléments.
    await selectionner(page, 'travail passé')
    await recueils.getByRole('button', { name: '+ Passage' }).click()
    await dialogueRecueil.getByLabel('Commentaire du passage à ajouter').fill('À comparer')
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/fenetre-recueil-fin.png` })
    await dialogueRecueil.getByRole('button', { name: 'Placer le passage avant « Lieux »' }).click()
    await expect(dialogueRecueil.locator('.passage-a-placer')).toBeFocused()
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/fenetre-recueil-place.png` })
    await dialogueRecueil.getByRole('button', { name: 'Ajouter le passage', exact: true }).click()
    await page.getByRole('button', { name: 'Fermer la confirmation' }).click()
    await expect(recueils.locator('.elements > li')).toHaveText([/Karine habite Lyon/, /travail passé\s*À comparer/, 'Lieux'])
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/entretien-recueils-complet.png` })

    // Un clic retrouve le passage, même après une correction placée avant lui.
    await page.locator('.cadre .ProseMirror p').first().click()
    await page.keyboard.press('Home')
    await page.keyboard.type('Bonjour. ')
    await recueils.locator('.gabarit-ligne').first().click()
    await expect(page.locator('.reperage-hit')).toHaveText('Karine habite Lyon')

    // La liste suit le texte pendant la frappe.
    await page.keyboard.press('Control+End')
    await selectionner(page, 'habite')
    await page.keyboard.type('quitte')
    await expect(recueils.locator('.gabarit-ligne').first()).toContainText('Karine quitte Lyon')

    // Ouvrir le recueil, puis revenir : le panneau est toujours là.
    await recueils.getByRole('button', { name: 'Modifier « Citations terrain »' }).click()
    await fenetre.getByRole('button', { name: 'Ouvrir dans « Organiser et exporter »' }).click()
    await expect(page.locator('#contenu-recueils-organisation .nom-recueil')).toHaveText('Citations terrain')
    await page.getByRole('button', { name: /Revenir au passage/ }).click()
    await expect(recueils.locator('.association .nom')).toHaveText(['Citations terrain'])

    // Masquer le bouton ouvert referme le volet ; le choix est retrouvé ensuite.
    await reglages(page, async (fenetre) => { await fenetre.locator('[data-outil="recueils"]').uncheck() })
    await expect(recueils).toHaveCount(0)
    await expect(boutons(page)).toHaveText(['Données', 'Cas'])
    await boutons(page).filter({ hasText: 'Cas' }).click()
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/entretien-cas.png` })
    await cas.getByRole('button', { name: 'Modifier « Portrait de Karine »' }).click()
    const fenetreCas = page.getByRole('dialog', { name: 'Modifier un cas', exact: true })
    await expect(fenetreCas.locator('.passage-cas blockquote')).toContainText('Lyon')
    // Le mémo est enregistré même si on ferme sans quitter le champ.
    await fenetreCas.getByLabel('Mémo', { exact: true }).fill('Parcours à suivre.')
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/fenetre-cas-modifier.png` })
    await page.keyboard.press('Escape')
    await expect(fenetreCas).toHaveCount(0)
    await selectionner(page, 'travail passé')
    await cas.getByRole('button', { name: '+ Passage' }).click()
    await dialogueCas.getByRole('checkbox', { name: 'Portrait de Karine' }).check()
    await expect(dialogueCas.locator('.a-ajouter blockquote')).toHaveText('travail passé')
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/fenetre-cas-ajouter.png` })
    await dialogueCas.getByRole('button', { name: 'Annuler', exact: true }).click()
    await expect(cas.locator('.gabarit-ligne')).toHaveCount(1)

    await cas.getByRole('button', { name: 'Modifier « Portrait de Karine »' }).click()
    await expect(fenetreCas.getByLabel('Mémo', { exact: true })).toHaveValue('Parcours à suivre.')
    await fenetreCas.getByRole('button', { name: 'Ouvrir dans « Organiser et exporter »' }).click()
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
    // Aucun de ces cas ne sort de l'entretien : il n'y a rien d'autre à proposer.
    await expect(cas.getByText('Dans les autres entretiens')).toHaveCount(0)
    if (process.env.CAPTURES) {
      await page.screenshot({ path: `${process.env.CAPTURES}/entretien-cas-deux.png` })
    }
  } finally {
    await app.close()
  }
})

test('un recueil et un cas montrent aussi ce qu’ils prennent dans les autres entretiens', async () => {
  const { app, page } = await ouvrirSurCorpus('sonal-volet-autres-')
  const dossier = mkdtempSync(join(tmpdir(), 'sonal-volet-corpus-'))
  cpSync(join(process.cwd(), 'CorpusTest/CorpusSynthAnnot'), dossier, { recursive: true })
  try {
    await app.evaluate(({ dialog }, chemin) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chemin] })
    }, join(dossier, 'corpus.crp'))
    await page.locator('.fil .lien-nav', { hasText: 'Accueil' }).click()
    await page.locator('.ouvrir-corpus').click()
    await fermerAiguillage(page, 'entretiens', 10_000)
    await attendreCorpus(page)

    const cas = page.locator('#panneau-cas-entretien')
    const recueils = page.locator('#panneau-recueils-entretien')
    const dialogueCas = page.getByRole('dialog', { name: 'Ajouter à un cas', exact: true })
    const dialogueRecueil = page.getByRole('dialog', { name: 'Ajouter à un recueil', exact: true })

    await page.locator('[data-tour="carte-1Coordinatrice"] .crayon').click()
    await reglages(page, async (fenetre) => {
      await fenetre.locator('[data-outil="journal"]').uncheck()
      await fenetre.locator('[data-outil="notes"]').uncheck()
      await fenetre.locator('[data-outil="cas"]').check()
      await fenetre.locator('[data-outil="recueils"]').check()
    })
    await boutons(page).filter({ hasText: 'Recueils' }).click()
    await selectionner(page, 'merci beaucoup de me recevoir')
    await recueils.getByRole('button', { name: '+ Passage' }).click()
    await dialogueRecueil.getByLabel('Nom du nouveau recueil').fill('Premiers mots')
    await dialogueRecueil.getByRole('button', { name: 'Ajouter le passage', exact: true }).click()
    await page.getByRole('button', { name: 'Fermer la confirmation' }).click()
    await boutons(page).filter({ hasText: 'Cas' }).click()
    await selectionner(page, 'merci beaucoup de me recevoir')
    await cas.getByRole('button', { name: '+ Passage' }).click()
    await dialogueCas.getByRole('button', { name: 'Créer un nouveau cas', exact: true }).click()
    await dialogueCas.getByLabel('Nom du nouveau cas *').fill('Accueil')
    await dialogueCas.getByRole('button', { name: 'Créer et associer', exact: true }).click()
    await page.getByRole('button', { name: 'Fermer la confirmation' }).click()
    await expect(cas.locator('.association .nom')).toHaveText(['Accueil'])
    await page.getByRole('button', { name: 'Revenir au corpus' }).click()

    // Depuis un autre entretien, la fenêtre montre déjà le passage du premier.
    await page.locator('[data-tour="carte-2RetraiteAnticipee"] .crayon').click()
    await boutons(page).filter({ hasText: 'Recueils' }).click()
    await selectionner(page, 'merci de me recevoir ici')
    await recueils.getByRole('button', { name: '+ Passage' }).click()
    await expect(dialogueRecueil.locator('.passage blockquote')).toHaveText('merci beaucoup de me recevoir')
    if (process.env.CAPTURES) {
      await page.setViewportSize({ width: 760, height: 700 })
      await page.screenshot({ path: `${process.env.CAPTURES}/fenetre-etroite.png` })
      await page.setViewportSize({ width: 960, height: 700 })
      await page.screenshot({ path: `${process.env.CAPTURES}/fenetre-moyenne.png` })
      await page.setViewportSize({ width: 1184, height: 700 })
    }
    await dialogueRecueil.getByRole('button', { name: 'Ajouter le passage', exact: true }).click()
    await page.getByRole('button', { name: 'Fermer la confirmation' }).click()
    const elements = recueils.locator('.elements > li')
    await expect(elements).toHaveCount(2)
    await expect(elements.first()).toContainText(/1Coordinatrice[^]*merci beaucoup de me recevoir/)
    await expect(elements.first().getByRole('button')).toHaveCount(0)
    await expect(elements.last().getByRole('button')).toContainText('merci de me recevoir ici')
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/panneau-recueil-autres.png` })

    await boutons(page).filter({ hasText: 'Cas' }).click()
    await selectionner(page, 'merci de me recevoir ici')
    await cas.getByRole('button', { name: '+ Passage' }).click()
    await dialogueCas.getByRole('checkbox', { name: 'Accueil' }).check()
    await expect(dialogueCas.locator('.passage-cas blockquote')).toHaveText(['merci beaucoup de me recevoir', 'merci de me recevoir ici'])
    await dialogueCas.getByRole('button', { name: 'Associer la sélection', exact: true }).click()
    await page.getByRole('button', { name: 'Fermer la confirmation' }).click()
    await cas.getByText('Dans les autres entretiens').click()
    await cas.getByText('1Coordinatrice').click()
    await expect(cas.locator('.passage')).toContainText('merci beaucoup de me recevoir')
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/panneau-cas-autres.png` })
  } finally {
    await app.close()
    rmSync(dossier, { recursive: true, force: true })
  }
})
