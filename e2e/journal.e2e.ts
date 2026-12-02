import { test, expect, type Page } from '@playwright/test'
import { ouvrir, coderTheme, selectionner, ouvrirFormulaireNoteDansPanneau } from './util'

/**
 *  Journal d'actions (actions de modèle seules ; volatil, jamais persisté).
 *  (1) coder 3 passages, annuler le 1er → les 2 autres intacts ;
 *  (2) annuler une attribution de locuteur → l'ancien loc restauré (la scission
 *  demeure — jamais de fusion) ; (3) une entrée dont la cible a disparu est grisée.
 */

async function ongletJournal(page: Page) {
  const bouton = page.locator('.outils-editeur [data-onglet="journal"]')
  if (await bouton.getAttribute('aria-expanded') !== 'true') await bouton.click()
}

/** Code la 1re occurrence de `mot` avec `theme` (sélection réelle + clic-thème S3). */
async function coder(page: Page, mot: string, theme: string) {
  await selectionner(page, mot)
  await coderTheme(page, theme)
}

test('Recherche, Journal, Notes et Données partagent le volet de droite', async () => {
  const { app, page } = await ouvrir('sonal-volet-journal-')
  try {
    const volet = page.locator('.volet-notes')
    const outils = page.locator('.colonne-droite .outils-editeur')
    await expect(outils.locator('.bouton-volet')).toHaveText(['Journal', 'Notes', 'Données', 'Onglets'])
    await expect(page.locator('.colonne-gauche [data-onglet="journal"]')).toHaveCount(0)
    await expect(page.locator('.barre .outils-editeur')).toHaveCount(0)

    // Un seul contenu à la fois dans le volet ; les onglets de gauche restent en place.
    for (const onglet of ['notes', 'donnees', 'notes']) {
      const bouton = outils.locator(`[data-onglet="${onglet}"]`)
      await bouton.click()
      await expect(bouton).toHaveAttribute('aria-expanded', 'true')
      await expect(outils.locator('button.actif')).toHaveCount(1)
      await expect(volet.locator(`#panneau-${onglet}-entretien`)).toBeVisible()
      await expect(page.locator('.colonne-gauche .locuteurs-coder')).toBeVisible()
      for (const autre of ['notes', 'donnees'].filter((nom) => nom !== onglet)) {
        await expect(volet.locator(`#panneau-${autre}-entretien`)).toBeHidden()
      }
    }

    const boite = await page.locator('.outils-editeur').boundingBox()
    const cadre = await page.locator('.cadre').boundingBox()
    expect(boite!.y + boite!.height).toBeLessThanOrEqual(cadre!.y + 1)
    await expect(page.locator('.entete-editeur')).toHaveCSS('position', 'sticky')
    expect(Math.abs(boite!.width - cadre!.width)).toBeLessThan(1)

    // Le journal remplace les notes dans le volet et prend le focus ; Échap le referme.
    const journal = outils.locator('[data-onglet="journal"]')
    const panneauJournal = volet.locator('#panneau-journal-entretien')
    await journal.click()
    await expect(panneauJournal).toBeVisible()
    await expect(panneauJournal).toBeFocused()
    await expect(volet.locator('#panneau-notes-entretien')).toBeHidden()
    await expect(journal).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
    await expect(panneauJournal).toHaveCount(0)
    await expect(volet).not.toHaveClass(/ouvert/)
    await expect(journal).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(panneauJournal).toBeVisible()

    // La recherche s'affiche à son tour dans le volet, à la place du journal.
    await page.locator('.ouvrir-recherche').click()
    await expect(panneauJournal).toHaveCount(0)
    await expect(volet.locator('.barre-recherche')).toBeVisible()
    await expect(page.locator('#champ-recherche')).toBeFocused()
    await journal.click()
    await expect(page.locator('.barre-recherche')).toHaveCount(0)
    await volet.getByRole('button', { name: 'Fermer le journal' }).click()
    await expect(journal).toHaveAttribute('aria-expanded', 'false')
    await expect(volet).not.toHaveClass(/ouvert/)
  } finally {
    await app.close()
  }
})

test('la barre reste accessible en défilant sans cacher le début ni laisser de jour au-dessus', async () => {
  const { app, page } = await ouvrir('sonal-journal-defilement-')
  try {
    await page.locator('.cadre').evaluate((element) => {
      (element as HTMLElement).style.minHeight = '2500px'
    })
    const entete = page.locator('.entete-editeur')
    const debut = page.locator('.editeur p').first()
    const verifierDebut = async () => {
      const barre = await entete.boundingBox()
      const paragraphe = await debut.boundingBox()
      expect(paragraphe!.y).toBeGreaterThanOrEqual(barre!.y + barre!.height)
      expect(await debut.evaluate((element) => {
        const rect = element.getBoundingClientRect()
        return element.contains(document.elementFromPoint(rect.x + 5, rect.y + rect.height / 2))
      })).toBe(true)
    }
    await verifierDebut()
    for (const y of [400, 900]) {
      await page.evaluate((position) => window.scrollTo(0, position), y)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
      // L'en-tête du texte reste à la hauteur du haut des panneaux voisins.
      const colonneGauche = await page.locator('.colonne-gauche').boundingBox()
      const barreEditeur = await entete.boundingBox()
      expect(Math.abs(barreEditeur!.y - colonneGauche!.y)).toBeLessThan(1)
      for (const bouton of ['.ouvrir-recherche', '[data-onglet="journal"]']) {
        expect(await entete.locator(bouton).evaluate((element) => {
          const rect = element.getBoundingClientRect()
          return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
        })).toBe(true)
      }
    }
    await entete.locator('[data-onglet="journal"]').click()
    await expect(page.locator('.volet-notes .fenetre-journal')).toBeVisible()
    await page.getByRole('button', { name: 'Fermer le journal' }).click()
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await verifierDebut()
  } finally {
    await app.close()
  }
})

test('remonter à la molette retrouve le premier paragraphe après plusieurs allers-retours', async () => {
  const { app, page } = await ouvrir('sonal-journal-molette-')
  try {
    await page.locator('.editeur').fill(Array.from({ length: 100 }, (_, i) => `Paragraphe ${i + 1} de l’entretien.`).join('\n'))
    for (const hauteur of [720, 500]) {
      await page.setViewportSize({ width: 1200, height: hauteur })
      for (let tour = 0; tour < 3; tour++) {
        const editeur = await page.locator('.cadre').boundingBox()
        await page.mouse.move(editeur!.x + editeur!.width / 2, hauteur - 100)
        await page.mouse.wheel(0, 1000)
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
        await page.mouse.wheel(0, -10000)
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
        const outils = await page.locator('.entete-editeur').boundingBox()
        const debut = await page.locator('.editeur p').first().boundingBox()
        expect(debut!.y).toBeGreaterThanOrEqual(outils!.y + outils!.height)
        expect(await page.locator('.editeur p').first().evaluate((element) => {
          const rect = element.getBoundingClientRect()
          return element.contains(document.elementFromPoint(rect.x + 5, rect.y + rect.height / 2))
        })).toBe(true)
      }
    }
  } finally {
    await app.close()
  }
})

test('les flèches du clavier permettent de retrouver le début sous la barre fixe', async () => {
  const { app, page } = await ouvrir('sonal-journal-fleches-')
  try {
    await page.locator('.editeur').fill(Array.from({ length: 60 }, (_, i) => `Paragraphe ${i + 1} de l’entretien.`).join('\n'))
    await page.keyboard.press('Control+Home')
    for (let i = 0; i < 35; i++) await page.keyboard.press('ArrowDown')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowUp')
    await expect.poll(() => page.evaluate(() => {
      const selection = window.getSelection()
      const barre = document.querySelector('.entete-editeur')!
      if (!selection?.rangeCount) return false
      const curseur = selection.getRangeAt(0).getBoundingClientRect()
      const basBarre = barre.getBoundingClientRect().bottom
      return curseur.top >= basBarre ? 'visible' : JSON.stringify({ curseur: curseur.toJSON(), basBarre, scroll: window.scrollY, ancre: selection.anchorNode?.nodeName, offset: selection.anchorOffset })
    })).toBe('visible')
    for (let i = 0; i < 50; i++) await page.keyboard.press('ArrowUp')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    const barre = await page.locator('.entete-editeur').boundingBox()
    const debut = await page.locator('.editeur p').first().boundingBox()
    expect(debut!.y).toBeGreaterThanOrEqual(barre!.y + barre!.height)
    expect(await page.locator('.editeur p').first().evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return element.contains(document.elementFromPoint(rect.x + 5, rect.y + rect.height / 2))
    })).toBe(true)
  } finally {
    await app.close()
  }
})

test('créer et supprimer des notes apparaît au Journal ; annuler restaure leur place et leur contenu', async () => {
  const { app, page } = await ouvrir('sonal-journal-notes-')
  try {
    await page.locator('.outils-editeur button[data-onglet="notes"]').click()
    const panneau = page.locator('.panneau.notes')
    const cartes = panneau.locator('.carte-note')
    for (const titre of ['Première', 'Milieu', 'Dernière']) {
      await ouvrirFormulaireNoteDansPanneau(page)
      await panneau.locator('.nouvelle-note-inline .champ-titre-note input').fill(titre)
      await panneau.locator('.nouvelle-note-inline .zone-corps-note').fill(`Contenu de ${titre}`)
      await panneau.getByRole('button', { name: 'Valider', exact: true }).click()
    }
    await expect(cartes.locator('.titre-note')).toHaveText(['Dernière', 'Milieu', 'Première'])
    await ongletJournal(page)
    const entrees = page.locator('.liste-journal li')
    await expect(entrees).toHaveCount(3)
    await expect(entrees.first()).toContainText('Note créée : Dernière')

    // Le journal et les notes se relaient dans le volet de droite.
    await page.getByRole('button', { name: 'Fermer le journal' }).click()
    await page.locator('.outils-editeur button[data-onglet="notes"]').click()
    await cartes.filter({ hasText: 'Milieu' }).getByTitle('Supprimer', { exact: true }).click()
    await ongletJournal(page)
    const creationMilieu = entrees.filter({ hasText: 'Note créée : Milieu' })
    const suppression = entrees.filter({ hasText: 'Note supprimée : Milieu' })
    await expect(suppression).toHaveCount(1)
    await expect(creationMilieu.locator('.annuler-entree')).toBeDisabled()
    await suppression.locator('.annuler-entree').click()
    await expect(cartes.locator('.titre-note')).toHaveText(['Dernière', 'Milieu', 'Première'])
    await expect(creationMilieu.locator('.annuler-entree')).toBeEnabled()

    await page.getByRole('button', { name: 'Fermer le journal' }).click()
    await page.locator('.outils-editeur button[data-onglet="notes"]').click()
    await panneau.getByTitle('Vue feuille (toutes les notes à la suite, éditables)', { exact: true }).click()
    await expect(panneau.locator('.corps-notes-texte').nth(1)).toHaveText('Contenu de Milieu')
    await ongletJournal(page)
    await entrees.filter({ hasText: 'Note créée : Première' }).locator('.annuler-entree').click()
    await expect(panneau.locator('.titre-feuille')).toHaveCount(2)
    await expect(panneau.locator('.titre-feuille').first()).toHaveValue('Dernière')
    await expect(panneau.locator('.titre-feuille').last()).toHaveValue('Milieu')
    await expect(entrees).toHaveCount(2)
    await expect(page.locator('.tete .etat')).toHaveText('à jour')
  } finally {
    await app.close()
  }
})

test('coder 3 passages, annuler le 1er → les 2 autres intacts', async () => {
  const { app, page } = await ouvrir('sonal-journal-')
  const ed = page.locator('.editeur')

  await coder(page, 'Karine', 'Famille')
  await coder(page, 'Lyon', 'Lieu')
  await coder(page, 'retraite', 'Travail')
  await expect(ed.locator('.annot')).toHaveCount(3)

  // Journal : 3 entrées, la plus ancienne (1er codage) en DERNIER.
  await ongletJournal(page)
  const entrees = page.locator('.liste-journal li')
  await expect(entrees).toHaveCount(3)
  await expect(entrees.last()).toContainText('Codage posé : Famille')
  await entrees.last().locator('.annuler-entree').click()

  // Le 1er codage est annulé, les 2 autres sont INTACTS.
  await expect(ed.locator('.annot')).toHaveCount(2)
  await expect(ed.locator('.annot', { hasText: 'Karine' })).toHaveCount(0)
  await expect(ed.locator('.annot', { hasText: 'Lyon' })).toHaveCount(1)
  await expect(ed.locator('.annot', { hasText: 'retraite' })).toHaveCount(1)
  await expect(page.locator('.liste-journal li')).toHaveCount(2) // l'entrée est sortie
  await app.close()
})

test('annuler une attribution de locuteur → l’ancien loc restauré, la scission demeure', async () => {
  const { app, page } = await ouvrir('sonal-journal-')

  // Attribuer « Lyon » (sous-partie du bloc 1, loc 1) à Karine → scission, loc 2.
  await selectionner(page, 'Lyon')
  await page.locator('.onglets button[data-onglet="locuteurs"]').click()
  await expect(page.locator('.attribuer .boutons-loc')).toBeVisible()
  await page.locator('.boutons-loc .attr', { hasText: 'Karine' }).click()
  await expect(page.locator('.editeur p')).toHaveCount(4)
  await expect(page.locator('.editeur p[data-loc="2"]', { hasText: 'Lyon' })).toHaveCount(1)

  // Journal → annuler l'attribution.
  await ongletJournal(page)
  const entree = page.locator('.liste-journal li', { hasText: 'Locuteur attribué : Karine' })
  await entree.locator('.annuler-entree').click()

  // L'ancien loc est restauré ; les 4 blocs restent (aucune fusion).
  await expect(page.locator('.editeur p[data-loc="2"]', { hasText: 'Lyon' })).toHaveCount(0)
  await expect(page.locator('.editeur p')).toHaveCount(4)
  await app.close()
})

test('une entrée dont la cible a disparu est grisée (non annulable)', async () => {
  const { app, page } = await ouvrir('sonal-journal-')
  const ed = page.locator('.editeur')

  // Coder puis retirer (toggle S3) : l'annotation du « posé » n'existe plus.
  await coder(page, 'Karine', 'Famille')
  await coder(page, 'Karine', 'Famille')
  await expect(ed.locator('.annot')).toHaveCount(0)

  await ongletJournal(page)
  const entrees = page.locator('.liste-journal li')
  await expect(entrees).toHaveCount(2)
  // « Codage posé » (le plus ancien) : sa cible a disparu → grisé, bouton désactivé.
  const posee = entrees.last()
  await expect(posee).toContainText('Codage posé')
  await expect(posee).toHaveClass(/grisee/)
  await expect(posee.locator('.annuler-entree')).toBeDisabled()
  // « Codage retiré » : annulable → l'annuler re-pose le codage.
  await entrees.first().locator('.annuler-entree').click()
  await expect(ed.locator('.annot')).toHaveText('Karine')
  await app.close()
})
