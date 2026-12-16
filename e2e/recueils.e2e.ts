import { test, expect } from '@playwright/test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lancer, entrerCorpus, entrerEntretien, ouvrirOrganisation, selectionner } from './util'

test('recueil vivant dans l’organisation, ajout contextuel et retour à l’entretien', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'sonal-recueil-e2e-'))
  const app = await lancer(userDataDir)
  try {
    const page = await app.firstWindow()
    await entrerCorpus(page)
    await expect(page.locator('.barre-outils .btn-recueils')).toHaveCount(0)
    await expect(page.locator('.onglets-corpus').getByRole('button', { name: 'Recueils' })).toHaveCount(0)
    await ouvrirOrganisation(page, 'recueils')
    const panneau = page.locator('#contenu-recueils-organisation')
    await expect(panneau).toBeVisible()
    await panneau.getByRole('button', { name: '＋ Nouveau recueil', exact: true }).click()
    await panneau.getByPlaceholder('Nom du nouveau recueil').fill('Synthèse terrain')
    await panneau.getByPlaceholder('Nom du nouveau recueil').press('Enter')
    await expect(panneau.locator('.nom-recueil')).toHaveText('Synthèse terrain')
    await panneau.getByRole('button', { name: 'Ajouter un titre', exact: true }).click()
    await page.keyboard.type('Contexte')
    await page.getByRole('button', { name: 'Importer & Traiter', exact: true }).click()

    await entrerEntretien(page)
    await expect(page.locator('.onglets button[data-onglet="recueils"]')).toHaveCount(0)
    await selectionner(page, 'Karine habite Lyon')
    const centre = await page.evaluate(() => {
      const plage = window.getSelection()!.getRangeAt(0).getBoundingClientRect()
      return { x: plage.x + plage.width / 2, y: plage.y + plage.height / 2 }
    })
    await page.mouse.click(centre.x, centre.y, { button: 'right' })
    await page.getByRole('menuitem', { name: /recueil/ }).click()
    const dialogue = page.getByRole('dialog', { name: 'Ajouter à un recueil', exact: true })
    await expect(dialogue).toBeVisible()
    await expect(dialogue.locator('.recueils-corpus')).toHaveCount(0)
    // Le recueil s'affiche avec le passage à sa future place : à la fin, puis là où l'on clique.
    const lignes = dialogue.locator('.items-recueil > li').filter({ has: page.locator('input, blockquote') })
    await expect(lignes.last().locator('blockquote')).toHaveText('Karine habite Lyon')
    await dialogue.getByRole('button', { name: 'Placer le passage avant « Contexte »' }).click()
    await expect(lignes.first().locator('blockquote')).toHaveText('Karine habite Lyon')
    await dialogue.getByRole('button', { name: 'Ajouter le passage', exact: true }).click()
    await expect(dialogue).toHaveCount(0)
    await expect(page.locator('.entretien-ecran')).toBeVisible()
    await page.getByRole('button', { name: 'Ouvrir le recueil « Synthèse terrain »', exact: true }).click()
    await expect(panneau.locator('.passage blockquote')).toContainText('Karine habite Lyon')
    await page.getByRole('button', { name: /Revenir au passage/ }).click()
    await expect(page.locator('.editeur')).toBeFocused()
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('Karine habite Lyon')

    await selectionner(page, 'habite')
    await page.keyboard.type('réside')
    await expect(page.locator('.tete .etat')).toHaveText('à jour')
    await ouvrirOrganisation(page, 'recueils')
    await expect(panneau.locator('.passage blockquote')).toContainText('Karine réside Lyon')
    await expect(panneau.locator('.passage blockquote')).not.toContainText('habite')
    await expect(page.locator('.modale-recueils')).toBeHidden()
    await expect(page.locator('.recueils-corpus')).toHaveCount(1)
    await panneau.getByLabel('Numérotation des titres').selectOption('plan')
    const voir = panneau.getByRole('button', { name: 'Voir dans l’entretien', exact: true })
    await expect(voir.locator('..')).toHaveCSS('opacity', '0')
    await panneau.locator('.passage blockquote').hover()
    await expect(voir.locator('..')).toHaveCSS('opacity', '1')
    await voir.click()
    await expect(page.locator('.entretien-ecran')).toBeVisible()
    await page.getByRole('button', { name: /Revenir au recueil « Synthèse terrain »/ }).click()
    await expect(panneau.locator('.nom-recueil')).toHaveText('Synthèse terrain')
    await expect(panneau.getByLabel('Numérotation des titres')).toHaveValue('plan')
    await page.getByRole('button', { name: 'Importer & Traiter', exact: true }).click()
    await expect(page.locator('.editeur')).toContainText('Karine réside Lyon')

    const corpus = JSON.parse(readFileSync(join(userDataDir, 'corpus', 'corpus.crp'), 'utf8'))
    const recueil = Object.values(corpus.recueils)[0] as any
    expect(recueil.items[0].source).toMatchObject({ entretienId: 'e1' })
    expect(recueil.items[1]).toMatchObject({ type: 'titre', libelle: 'Contexte' })
    expect(recueil.items[0]).not.toHaveProperty('texte')
    expect(recueil.items[0].source).not.toHaveProperty('from')
    const entretien = JSON.parse(readFileSync(join(userDataDir, 'corpus', 'entretiens', 'e1.json'), 'utf8'))
    expect(entretien.reperesPassages).toHaveLength(1)
  } finally {
    await app.close()
  }
})

test('ajouter, déplacer, régler et retirer les éléments d’un recueil', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'sonal-recueil-actions-e2e-'))
  const fichier = join(userDataDir, 'corpus', 'corpus.crp')
  const items = () => {
    const recueil = Object.values(JSON.parse(readFileSync(fichier, 'utf8')).recueils)[0] as any
    return recueil.items.map((item: any) =>
      item.type === 'titre' ? `${item.niveau} ${item.libelle}` : item.texte)
  }
  const app = await lancer(userDataDir)
  try {
    const page = await app.firstWindow()
    await entrerCorpus(page)
    await ouvrirOrganisation(page, 'recueils')
    const panneau = page.locator('#contenu-recueils-organisation')
    await panneau.getByRole('button', { name: '＋ Nouveau recueil', exact: true }).click()
    await page.keyboard.type('Synthèse')
    await page.keyboard.press('Enter')
    const actions = panneau.getByRole('complementary', { name: 'Modifier le contenu du recueil' })
    const ajouter = (type: 'titre' | 'texte') => actions.getByRole('button', { name: `Ajouter un ${type}`, exact: true })
    const lignes = panneau.locator('[data-recueil-item]')
    const titres = panneau.getByRole('textbox', { name: 'Titre', exact: true })

    // Les ajouts s'écrivent dans le document et se suivent ; un ajout laissé vide disparaît.
    await ajouter('titre').click()
    await page.keyboard.type('Contexte')
    await ajouter('titre').click()
    await page.keyboard.type('Parcours')
    await ajouter('texte').click()
    await page.keyboard.type('Une transition.')
    await ajouter('texte').click()
    await expect(lignes).toHaveCount(4)
    await titres.first().click()
    await expect(lignes).toHaveCount(3)
    await expect.poll(items).toEqual(['1 Contexte', '1 Parcours', 'Une transition.'])

    // L'emplacement du prochain ajout se voit avant le clic ; le niveau se règle avant d'écrire.
    await ajouter('titre').hover()
    await expect(lignes.first()).toHaveClass(/ajout-apres/)
    await ajouter('titre').click()
    await actions.getByRole('button', { name: 'Niveau 2', exact: true }).click()
    await page.keyboard.type('Méthode')
    await page.keyboard.press('Enter')
    await expect.poll(items).toEqual(['1 Contexte', '2 Méthode', '1 Parcours', 'Une transition.'])

    // Le champ quitté et le bouton cliqué s'enregistrent tous les deux.
    await titres.nth(2).fill('Trajectoires')
    await actions.getByRole('button', { name: 'Niveau 2', exact: true }).click()
    await expect.poll(items).toEqual(['1 Contexte', '2 Méthode', '2 Trajectoires', 'Une transition.'])
    await actions.getByRole('button', { name: 'Niveau 1', exact: true }).click()
    await expect.poll(items).toEqual(['1 Contexte', '2 Méthode', '1 Trajectoires', 'Une transition.'])
    await titres.nth(2).fill('')
    await titres.first().click()
    await expect(titres.nth(2)).toHaveValue('Trajectoires')

    // Au survol, les flèches déplacent un titre avec sa section, colorée avant le clic.
    const fleche = (rang: number, name: string) => lignes.nth(rang).getByRole('button', { name, exact: true })
    await titres.nth(2).hover()
    await fleche(2, 'Monter').hover()
    await expect(panneau.locator('[data-recueil-item].bouge')).toHaveCount(2)
    await fleche(2, 'Monter').click()
    await expect.poll(items).toEqual(['1 Trajectoires', 'Une transition.', '1 Contexte', '2 Méthode'])
    await expect(fleche(0, 'Monter')).toBeDisabled()
    const texte = panneau.getByRole('textbox', { name: 'Texte libre', exact: true })
    await texte.hover()
    await fleche(1, 'Descendre').click()
    await expect.poll(items).toEqual(['1 Trajectoires', '1 Contexte', 'Une transition.', '2 Méthode'])

    // Un retrait s'annule et remet les éléments à leur place.
    const annuler = panneau.getByRole('button', { name: 'Annuler', exact: true })
    await titres.nth(1).click()
    await actions.getByRole('button', { name: /^Retirer ce titre et sa section/ }).click()
    await expect.poll(items).toEqual(['1 Trajectoires'])
    await annuler.click()
    await expect.poll(items).toEqual(['1 Trajectoires', '1 Contexte', 'Une transition.', '2 Méthode'])
    await expect(annuler).toHaveCount(0)
    await titres.nth(1).click()
    await actions.getByRole('button', { name: 'Retirer ce titre seulement', exact: true }).click()
    await expect.poll(items).toEqual(['1 Trajectoires', 'Une transition.', '2 Méthode'])
    await annuler.click()
    await expect.poll(items).toEqual(['1 Trajectoires', '1 Contexte', 'Une transition.', '2 Méthode'])

    await actions.getByText('Comment ajouter un passage ?').click()
    await expect(actions).toContainText('faites un clic droit')

    const carte = panneau.locator('.carte-recueil')
    const points = panneau.getByRole('button', { name: /^Actions sur le recueil/ })
    await points.click()
    await carte.getByRole('button', { name: 'Renommer', exact: true }).click()
    await page.keyboard.type('Synthèse finale')
    await page.keyboard.press('Enter')
    await expect(panneau.locator('.nom-recueil')).toHaveText('Synthèse finale')
    page.on('dialog', (dialogue) => { void dialogue.accept() })
    await points.click()
    await carte.getByRole('button', { name: 'Supprimer le recueil…', exact: true }).click()
    await expect(carte).toHaveCount(0)
    await expect(actions).toContainText('Ouvrez un recueil')
  } finally {
    await app.close()
  }
})
