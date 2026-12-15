import { test, expect } from '@playwright/test'
import { ouvrir, ouvrirEntretienParTitre, ouvrirSurCorpus } from './util'

test('les onglets de gauche affichent leur libellé sous l’icône dans la même police que Notes', async () => {
  const { app, page } = await ouvrir('sonal-libelles-onglets-')
  try {
    const boutons = page.locator('.colonne-gauche .onglets button')
    // Colonne étroite (largeur par défaut) : formes courtes.
    await expect(boutons.locator('span:visible')).toHaveText(['Locuteurs', 'Pseudo.', 'Thèmes', 'Comment.'])
    const reference = await page.locator('[data-onglet="notes"] span').evaluate((element) => {
      const style = getComputedStyle(element)
      return [style.fontFamily, style.fontSize, style.fontWeight]
    })
    for (const onglet of ['locuteurs', 'anon', 'themes', 'commentaires']) {
      const bouton = page.locator(`.colonne-gauche .onglets [data-onglet="${onglet}"]`)
      const libelle = bouton.locator('span:visible')
      await expect(libelle).toBeVisible()
      const presentation = await bouton.evaluate((element) => {
        const texte = [...element.querySelectorAll('span')].find((span) => span.offsetParent !== null)!
        const style = getComputedStyle(texte)
        return {
          police: [style.fontFamily, style.fontSize, style.fontWeight],
          sousIcone: texte.getBoundingClientRect().top >= element.querySelector('img')!.getBoundingClientRect().bottom,
          deborde: element.scrollWidth > element.clientWidth,
        }
      })
      expect(presentation.police).toEqual(reference)
      expect(presentation.sousIcone).toBe(true)
      expect(presentation.deborde).toBe(false)
      await bouton.click()
      await expect(bouton).toHaveClass(/actif/)
    }
    // Colonne assez large : les libellés complets prennent la place des courts.
    await page.evaluate(() => document.querySelector<HTMLElement>('.grille-ent')!.style.setProperty('--largeur-outils', '520px'))
    await expect(boutons.locator('span:visible')).toHaveText(['Locuteurs', 'Pseudonymisation', 'Thématiques', 'Commentaires'])
    for (const bouton of await boutons.all()) {
      expect(await bouton.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(false)
    }
  } finally {
    await app.close()
  }
})

const ordre = (page: import('@playwright/test').Page) =>
  page.locator('.colonne-gauche .onglets button').evaluateAll((boutons) => boutons.map((b) => b.getAttribute('data-onglet')))

test('le bouton ⚙ ouvre les réglages dans une fenêtre : masquer et réordonner les onglets', async () => {
  const { app, page } = await ouvrir('sonal-reglage-onglets-')
  try {
    const bouton = page.locator('.outils-editeur [data-tour="reglage-onglets"]')
    await bouton.click()
    const volet = page.locator('#panneau-onglets-entretien')
    await expect(volet).toBeVisible()
    await expect(bouton).toHaveClass(/actif/)
    // Les choix s'appliquent tout de suite.
    await volet.locator('[data-onglet="anon"]').click()
    await volet.locator('[data-onglet="commentaires"]').click()
    await expect.poll(() => ordre(page)).toEqual(['locuteurs', 'themes'])
    await volet.locator('ul [data-onglet="commentaires"]').click()
    await expect.poll(() => ordre(page)).toEqual(['locuteurs', 'themes', 'commentaires'])
    await volet.getByRole('button', { name: 'Monter Commentaires' }).click()
    await expect.poll(() => ordre(page)).toEqual(['locuteurs', 'commentaires', 'themes'])
    await volet.getByRole('button', { name: 'Onglets par défaut' }).click()
    await expect.poll(() => ordre(page)).toEqual(['locuteurs', 'anon', 'themes', 'commentaires'])
    // Échap referme la fenêtre.
    await page.keyboard.press('Escape')
    await expect(volet).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('avec un cinquième onglet, il s’affiche dans la zone du bas', async () => {
  const { app, page } = await ouvrir('sonal-cinq-onglets-')
  try {
    await page.locator('.outils-editeur [data-tour="reglage-onglets"]').click()
    const volet = page.locator('#panneau-onglets-entretien')
    await volet.locator('ul [data-onglet="balises"]').click()
    // La case cochée change de liste : Échap ferme quand même la fenêtre.
    await page.keyboard.press('Escape')
    await expect(volet).toHaveCount(0)
    await expect(page.locator('[data-zone="haut"] [data-onglet]')).toHaveCount(4)
    await expect(page.locator('[data-zone="bas"] [data-onglet="balises"]')).toBeVisible()
    await expect(page.locator('[data-zone="bas"] .panneau.balises')).toBeVisible()
    // Le haut est plein : il n'y a rien à regrouper.
    await expect(page.getByRole('button', { name: 'Regrouper les onglets en haut' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('le menu Entretiens ouvre les mêmes réglages', async () => {
  const { app, page } = await ouvrir('sonal-menu-onglets-')
  try {
    await expect.poll(() => app.evaluate(({ Menu }) => {
      const entretiens = Menu.getApplicationMenu()!.items.find((item) => item.label === 'Entretiens')!
      return entretiens.submenu!.items.find((item) => item.label === 'Choisir les onglets de l’entretien…')!.enabled
    })).toBe(true)
    await app.evaluate(({ Menu }) => {
      const entretiens = Menu.getApplicationMenu()!.items.find((item) => item.label === 'Entretiens')!
      entretiens.submenu!.items.find((item) => item.label === 'Choisir les onglets de l’entretien…')!.click()
    })
    await expect(page.locator('#panneau-onglets-entretien')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('l’onglet Balises, masqué par défaut, insère une balise dans le texte', async () => {
  const { app, page } = await ouvrir('sonal-balises-')
  try {
    // Le volet de réglage permet de l'afficher à la place d'un autre onglet.
    await page.locator('.outils-editeur [data-tour="reglage-onglets"]').click()
    const volet = page.locator('#panneau-onglets-entretien')
    await expect(page.locator('.colonne-gauche .onglets [data-onglet="balises"]')).toHaveCount(0)
    await volet.locator('ol [data-onglet="commentaires"]').click()
    await volet.locator('ul [data-onglet="balises"]').click()
    await volet.getByRole('button', { name: 'Fermer' }).click()
    const onglet = page.locator('.colonne-gauche .onglets [data-onglet="balises"]')
    await onglet.click()
    await expect(onglet).toHaveClass(/actif/)
    await page.locator('.editeur').click()
    await page.keyboard.press('Control+Home')
    await page.getByRole('button', { name: '[rire]', exact: true }).click()
    await expect(page.locator('.editeur')).toContainText('[rire]')
    // La liste se modifie dans une fenêtre : ajout d'une balise, retrait d'une balise d'origine.
    await page.getByRole('button', { name: 'Modifier la liste des balises' }).click()
    const gestion = page.getByRole('dialog', { name: 'Modifier les balises' })
    await gestion.getByLabel('Ajouter une balise').fill('bruit de fond')
    await gestion.getByRole('button', { name: 'Ajouter', exact: true }).click()
    await gestion.getByRole('button', { name: 'Retirer la balise [toux] de la liste' }).click()
    await page.keyboard.press('Escape')
    await expect(gestion).toHaveCount(0)
    await expect(page.getByRole('button', { name: '[bruit de fond]', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '[toux]', exact: true })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('un onglet seul devient un panneau ; sans onglet ni tour de parole, la colonne de gauche disparaît', async () => {
  const { app, page } = await ouvrir('sonal-sans-onglet-')
  try {
    await page.locator('.outils-editeur [data-tour="reglage-onglets"]').click()
    const volet = page.locator('#panneau-onglets-entretien')
    for (const id of ['anon', 'themes', 'commentaires']) await volet.locator(`ol [data-onglet="${id}"]`).click()
    const colonne = page.locator('.colonne-gauche')
    await expect(colonne.locator('.onglets button')).toHaveCount(0)
    await expect(colonne.locator('.titre-zone')).toHaveText('Locuteurs')
    await volet.locator('ol [data-onglet="locuteurs"]').click()
    await expect(colonne.locator('.titre-zone')).toHaveCount(0)
    await expect(colonne).toBeVisible()
    await volet.locator('[data-option="barre-tour"]').uncheck()
    await expect(colonne).toBeHidden()
    await volet.getByRole('button', { name: 'Onglets par défaut' }).click()
    await volet.locator('[data-option="barre-tour"]').check()
    await expect(colonne.locator('.onglets button')).toHaveCount(4)
  } finally {
    await app.close()
  }
})

test('le réglage permet de masquer le tour de parole en cours au-dessus des onglets', async () => {
  const { app, page } = await ouvrir('sonal-barre-tour-')
  try {
    await page.locator('.outils-editeur [data-tour="reglage-onglets"]').click()
    const option = page.locator('#panneau-onglets-entretien [data-option="barre-tour"]')
    await expect(option).toBeChecked()
    await option.uncheck()
    await expect(page.locator('.barre-tour')).toHaveCount(0)
    await option.check()
    await page.keyboard.press('Escape')
    await page.locator('.editeur').click()
    await expect(page.locator('.barre-tour')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('les flèches du tour de parole font défiler le texte jusqu’au tour affiché', async () => {
  const { app, page } = await ouvrirSurCorpus('sonal-fleches-tour-')
  try {
    await page.evaluate(async () => {
      const api = window.sonal.corpus
      const { id } = await api.creerEntretienVide('Entretien long')
      const lecture = await api.lireEntretien(id)
      if (!lecture.ok) throw new Error('Lecture impossible')
      const { formatVersion: _v, lastModified: _d, ...payload } = lecture.data
      payload.participations = [
        { id: 'a', index: 0, nom: 'Alice', locuteurRef: null, valeursLoc: {} },
        { id: 'b', index: 1, nom: 'Bruno', locuteurRef: null, valeursLoc: {} },
      ]
      payload.corpsTexte = { type: 'doc', content: Array.from({ length: 40 }, (_, i) => ({
        type: 'paragraph', attrs: { loc: i % 2 },
        content: [{ type: 'text', text: `Tour numéro ${i + 1}. ${'Une phrase assez longue pour occuper la ligne. '.repeat(6)}` }],
      })) }
      await api.ecrireEntretien(id, payload)
    })
    await ouvrirEntretienParTitre(page, 'Entretien long')
    const suivant = page.getByRole('button', { name: 'Tour suivant', exact: true })
    await expect(page.locator('.barre-tour .rang')).toContainText('/ 40')
    for (let i = 0; i < 25; i++) await suivant.click()
    await expect(page.locator('.barre-tour .rang')).toContainText('26 / 40')
    await expect(page.locator('.editeur p', { hasText: 'Tour numéro 26.' })).toBeInViewport({ timeout: 5000 })
  } finally {
    await app.close()
  }
})
