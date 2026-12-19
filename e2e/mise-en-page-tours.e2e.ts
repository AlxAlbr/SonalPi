import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { coderTheme, ouvrirEntretienParTitre, ouvrirSurCorpus, selectionner } from './util'

/**
 *  Entretien horodaté à deux tours : temps d'un passage confié à un autre locuteur,
 *  place des cartes de commentaire, volet de droite, bande et passages déjà traités.
 */
const PHRASES = ['Première phrase du tour.', ' Deuxième phrase dite par quelqu’un d’autre.', ' Troisième phrase du tour.']
const REMPLISSAGE = ' Une phrase assez longue pour remplir plusieurs lignes du tour de parole.'.repeat(14)

async function ouvrirHorodate(prefixe: string): Promise<{ app: ElectronApplication; page: Page }> {
  const { app, page } = await ouvrirSurCorpus(prefixe)
  await page.setViewportSize({ width: 1900, height: 950 })
  await page.evaluate(async ({ phrases, remplissage }) => {
    const api = window.sonal.corpus
    const { id } = await api.creerEntretienVide('Entretien horodaté')
    const lecture = await api.lireEntretien(id)
    if (!lecture.ok) throw new Error('Lecture impossible')
    const { formatVersion: _v, lastModified: _d, ...payload } = lecture.data
    payload.participations = [
      { id: 'a', index: 1, nom: 'Alice', locuteurRef: null, valeursLoc: {} },
      { id: 'b', index: 2, nom: 'Bruno', locuteurRef: null, valeursLoc: {} },
    ]
    const tour1 = phrases.join('')
    const tour2 = `Début du second tour.${remplissage} Passage repère ici.${remplissage}`
    const paragraphe = (loc: number, text: string) => ({ type: 'paragraph', attrs: { loc }, content: [{ type: 'text', text }] })
    payload.corpsTexte = { type: 'doc', content: [paragraphe(1, tour1), paragraphe(2, tour2)] }
    // Une borne de phrase toutes les dix secondes, puis le second tour jusqu'à deux minutes.
    let pos = 1
    payload.ancres = [{ pos, t: 0 }]
    phrases.forEach((p, i) => payload.ancres.push({ pos: (pos += p.length), t: (i + 1) * 10 }))
    payload.ancres.push({ pos: pos + 2, t: 30 }, { pos: pos + 2 + tour2.length, t: 120 })
    await api.ecrireEntretien(id, payload)
  }, { phrases: PHRASES, remplissage: REMPLISSAGE })
  await ouvrirEntretienParTitre(page, 'Entretien horodaté')
  return { app, page }
}

async function commenter(page: Page, texte: string) {
  await page.locator('.colonne-gauche [data-onglet="commentaires"]').click()
  await page.locator('.panneau.commentaires').getByRole('button', { name: '+ Commentaire', exact: true }).click()
  await page.locator('[data-test="commentaire-auteur"]').fill('Enquêtrice')
  await page.locator('[data-test="commentaire-texte"]').fill(texte)
  await page.locator('[data-test="commentaire-valider"]').click()
}

test('un passage confié à un autre locuteur garde ses temps, comme les tours voisins', async () => {
  const { app, page } = await ouvrirHorodate('sonal-temps-tours-')
  try {
    await page.locator('.colonne-gauche [data-onglet="locuteurs"]').click()
    await selectionner(page, PHRASES[1].trim())
    await expect(page.locator('.attribuer .boutons-loc')).toBeVisible()
    await page.locator('.boutons-loc .attr', { hasText: 'Bruno' }).click()

    const barre = page.locator('.barre-tour')
    const temps = async () => [
      await barre.getByLabel('Début du tour').inputValue(),
      await barre.getByLabel('Fin du tour').inputValue(),
    ]
    await expect(barre.locator('.rang')).toContainText('/ 4')
    while (!(await barre.locator('.rang').textContent())!.startsWith('1 ')) {
      await barre.getByRole('button', { name: 'Tour précédent' }).click()
    }
    const releves: string[][] = []
    for (let i = 0; i < 4; i++) {
      releves.push(await temps())
      if (i < 3) await barre.getByRole('button', { name: 'Tour suivant' }).click()
      if (i < 3) await expect(barre.locator('.rang')).toContainText(`${i + 2} / 4`)
    }
    expect(releves).toEqual([
      ['0:00.0', '0:10.0'], ['0:10.0', '0:20.0'], ['0:20.0', '0:30.0'], ['0:30.0', '2:00.0'],
    ])

    // Les bornes déduites se corrigent comme les autres.
    await barre.getByRole('button', { name: 'Tour précédent' }).click()
    await barre.getByRole('button', { name: 'Tour précédent' }).click()
    await barre.getByLabel('Début du tour').fill('0:11.0')
    await barre.getByLabel('Début du tour').press('Enter')
    await expect(barre.getByLabel('Début du tour')).toHaveValue('0:11.0')
    await barre.getByRole('button', { name: 'Tour précédent' }).click()
    await expect(barre.getByLabel('Fin du tour')).toHaveValue('0:10.0')
  } finally {
    await app.close()
  }
})

test('la carte d’un commentaire est à hauteur du passage et ne réduit que les lignes voisines', async () => {
  const { app, page } = await ouvrirHorodate('sonal-carte-passage-')
  try {
    await selectionner(page, 'Passage repère ici')
    await commenter(page, 'À reprendre')
    const carte = page.locator('.carte-commentaire')
    await expect(carte).toHaveCount(1)
    const mesures = await page.evaluate(() => {
      const passage = document.querySelector('.editeur .annot')!.getBoundingClientRect()
      const carte = document.querySelector('.carte-commentaire')!.getBoundingClientRect()
      const tour = document.querySelector('.carte-commentaire')!.closest('p')!
      const cadre = tour.getBoundingClientRect()
      const plage = document.createRange()
      plage.selectNodeContents(tour)
      // Bord droit du texte sur les lignes situées au-dessus et au-dessous de la carte.
      const lignes = [...plage.getClientRects()].filter((r) => r.width > 0)
      const droite = (rects: DOMRect[]) => Math.max(...rects.map((r) => r.right))
      return {
        ecart: carte.top - passage.top,
        hauteurLigne: parseFloat(getComputedStyle(tour).lineHeight),
        avantCarte: carte.top - cadre.top,
        retraitApres: cadre.right - droite(lignes.filter((r) => r.top > carte.bottom + 10)),
        largeurCarte: carte.width,
      }
    })
    expect(mesures.ecart).toBeGreaterThanOrEqual(-10)
    expect(mesures.ecart).toBeLessThanOrEqual(mesures.hauteurLigne * 1.5)
    expect(mesures.avantCarte).toBeGreaterThan(mesures.hauteurLigne * 2)
    expect(mesures.retraitApres).toBeLessThan(mesures.largeurCarte)
  } finally {
    await app.close()
  }
})

test('en fin de tour, les cartes restent à droite du texte sans déborder sur le tour suivant', async () => {
  const { app, page } = await ouvrirSurCorpus('sonal-carte-fin-')
  try {
    await page.setViewportSize({ width: 1366, height: 700 })
    await page.evaluate(async () => {
      const api = window.sonal.corpus
      const { id } = await api.creerEntretienVide('Fins de tour')
      const lecture = await api.lireEntretien(id)
      if (!lecture.ok) throw new Error('Lecture impossible')
      const { formatVersion: _v, lastModified: _d, ...payload } = lecture.data
      payload.participations = [
        { id: 'a', index: 1, nom: 'Alice', locuteurRef: null, valeursLoc: {} },
        { id: 'b', index: 2, nom: 'Bruno', locuteurRef: null, valeursLoc: {} },
      ]
      const paragraphe = (loc: number, text: string) => ({ type: 'paragraph', attrs: { loc }, content: [{ type: 'text', text }] })
      payload.corpsTexte = { type: 'doc', content: [
        paragraphe(2, 'Vous diriez que le quartier a changé depuis que vous êtes arrivé ?'),
        paragraphe(1, 'Ah oui, les tilleuls ont beaucoup changé. Avant, c’était plus comment dire ? Il y avait plus de commerce, plus de vie. Maintenant, beaucoup de gens travaillent ailleurs. Mais la solidarité, elle est toujours là, ça je peux le dire.'),
        paragraphe(2, 'Et l’avenir de l’association, vous le voyez comment ?'),
        paragraphe(1, 'Bien.'),
        paragraphe(2, 'C’est-à-dire ?'),
      ] }
      await api.ecrireEntretien(id, payload)
    })
    await ouvrirEntretienParTitre(page, 'Fins de tour')

    /** Pour chaque carte : sa place par rapport au texte de son tour et au tour suivant. */
    const mesurer = () => page.evaluate(() => [...document.querySelectorAll('.carte-commentaire')].map((carte) => {
      const tour = carte.closest('p')!
      const rectCarte = carte.getBoundingClientRect()
      const marcheur = document.createTreeWalker(tour, NodeFilter.SHOW_TEXT, (n) =>
        n.parentElement!.closest('.carte-commentaire, .gouttiere-loc') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
      const lignes: DOMRect[] = []
      for (let n = marcheur.nextNode(); n; n = marcheur.nextNode()) {
        const plage = document.createRange()
        plage.selectNodeContents(n)
        lignes.push(...plage.getClientRects())
      }
      const voisines = lignes.filter((l) => l.bottom > rectCarte.top && l.top < rectCarte.bottom)
      return {
        texte: carte.querySelector('.carte-texte')!.textContent,
        sousLeTexte: rectCarte.bottom - Math.max(...lignes.map((l) => l.bottom)),
        aCote: voisines.length > 0 && voisines.every((l) => l.right <= rectCarte.left),
        // Place perdue à droite de la ligne qui précède la carte.
        retraitAvant: tour.getBoundingClientRect().right
          - Math.max(...lignes.filter((l) => l.bottom <= rectCarte.top && l.bottom > rectCarte.top - 25).map((l) => l.right)),
        avantSuivant: tour.nextElementSibling!.getBoundingClientRect().top - rectCarte.bottom,
      }
    }))

    await selectionner(page, 'peux')
    await commenter(page, 'Fin de tour')
    await expect(page.locator('.carte-commentaire')).toHaveCount(1)
    const verifierFin = async () => {
      const fin = (await mesurer()).find((m) => m.texte === 'Fin de tour')!
      expect(fin.sousLeTexte).toBeLessThanOrEqual(5)
      expect(fin.aCote).toBe(true)
      expect(fin.avantSuivant).toBeGreaterThanOrEqual(0)
    }
    await verifierFin()
    // Les lignes au-dessus de la carte gardent toute la largeur.
    expect((await mesurer())[0].retraitAvant).toBeLessThan(150)

    // Une réponse plus courte que sa carte lui laisse la place, sans toucher au tour suivant.
    await selectionner(page, 'Bien')
    await commenter(page, 'Tour court')
    await expect(page.locator('.carte-commentaire')).toHaveCount(2)
    const court = (await mesurer()).find((m) => m.texte === 'Tour court')!
    expect(court.aCote).toBe(true)
    expect(court.avantSuivant).toBeGreaterThanOrEqual(0)

    // La place est revue quand la fenêtre change de largeur ou quand le texte change.
    for (const largeur of [1100, 1800]) {
      await page.setViewportSize({ width: largeur, height: 700 })
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(largeur)
      await expect(verifierFin).toPass({ timeout: 5000 })
    }
    await page.locator('.editeur p').nth(1).getByText('Ah oui').click()
    await page.keyboard.type('Une phrase ajoutée au milieu du tour. ')
    await verifierFin()
  } finally {
    await app.close()
  }
})

test('un commentaire sur plusieurs tours n’affiche qu’une carte', async () => {
  const { app, page } = await ouvrirHorodate('sonal-carte-unique-')
  try {
    await page.evaluate(() => {
      const textes = [...document.querySelectorAll('.editeur p')].map((p) => {
        const marcheur = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
        let dernier: Node | null = null
        for (let n = marcheur.nextNode(); n; n = marcheur.nextNode()) dernier = n
        return dernier!
      })
      document.querySelector<HTMLElement>('.editeur')!.focus()
      const plage = document.createRange()
      plage.setStart(textes[0], 25)
      plage.setEnd(textes[1], 20)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(plage)
    })
    await commenter(page, 'Sur deux tours')
    await expect(page.locator('.carte-commentaire')).toHaveCount(1)
    await expect(page.locator('.editeur p').first().locator('.carte-commentaire')).toHaveCount(1)
  } finally {
    await app.close()
  }
})

test('l’écran occupe toute la fenêtre, avec le texte au centre et sa taille réglable depuis Aa', async () => {
  const { app, page } = await ouvrirHorodate('sonal-affichage-texte-')
  try {
    const { gauche, droite, bord, fenetre } = await page.evaluate(() => {
      const texte = document.querySelector('.colonne-droite .cadre')!.getBoundingClientRect()
      return {
        gauche: texte.left,
        droite: document.documentElement.clientWidth - texte.right,
        bord: document.documentElement.clientWidth - document.querySelector('.volet-notes')!.getBoundingClientRect().right,
        fenetre: document.documentElement.clientWidth,
      }
    })
    expect(fenetre).toBeGreaterThan(1650)
    expect(bord).toBeLessThan(20)
    expect(Math.abs(gauche - droite)).toBeLessThan(40)

    const boutonAa = page.getByRole('button', { name: 'Affichage du texte', exact: true })
    const reglages = page.getByRole('dialog', { name: 'Affichage du texte' })
    await boutonAa.click()
    await expect(boutonAa).toHaveAttribute('aria-expanded', 'true')
    const taille = () => page.locator('.editeur').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
    const normale = await taille()
    await reglages.getByRole('button', { name: 'Agrandir le texte' }).click()
    await reglages.getByRole('button', { name: 'Agrandir le texte' }).click()
    expect(await taille()).toBeCloseTo(normale * 1.2, 1)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    await reglages.getByRole('button', { name: 'Aéré' }).click()
    expect(await page.locator('.editeur').evaluate((e) =>
      parseFloat(getComputedStyle(e).lineHeight) / parseFloat(getComputedStyle(e).fontSize))).toBeCloseTo(2.4, 1)
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/affichage.png` })
    const lettres = await reglages.locator('.petit-a, .grand-a').evaluateAll((boutons) => boutons.map((b) => {
      const bouton = b.getBoundingClientRect()
      const lettre = b.querySelector('span')!.getBoundingClientRect()
      return [bouton.x + bouton.width / 2 - lettre.x - lettre.width / 2, bouton.y + bouton.height / 2 - lettre.y - lettre.height / 2]
    }))
    for (const ecart of lettres.flat()) expect(Math.abs(ecart)).toBeLessThan(0.6)
    if (process.env.CAPTURES) await reglages.screenshot({ path: `${process.env.CAPTURES}/reglages.png` })

    // Le menu Entretiens et le bouton Aa partagent les mêmes réglages.
    const menu = (action?: string) => app.evaluate(({ Menu }, choix) => {
      const entrees = Menu.getApplicationMenu()!.items.find((i) => i.label === 'Entretiens')!.submenu!.items
      const toutes = entrees.flatMap((i) => [i, ...(i.submenu?.items ?? [])])
      if (choix) toutes.find((i) => i.label === choix)!.click()
      return {
        taille: entrees.find((i) => i.label.startsWith('Taille du texte'))!.label,
        interligne: entrees.find((i) => i.label === 'Interligne')!.submenu!.items.find((i) => i.checked)!.label,
      }
    }, action)
    await expect.poll(() => menu()).toEqual({ taille: 'Taille du texte (120 %)', interligne: 'Aéré' })
    await menu('Agrandir le texte')
    await expect(reglages.locator('.taille')).toHaveText('130 %')
    await menu('Serré')
    await expect(reglages.getByRole('button', { name: 'Serré' })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => menu()).toEqual({ taille: 'Taille du texte (130 %)', interligne: 'Serré' })
    await menu('Revenir à l’affichage normal du texte')
    await expect.poll(taille).toBeCloseTo(normale, 1)
    await expect(reglages.getByRole('button', { name: 'Revenir à l’affichage normal' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(reglages).toBeHidden()
    await expect(boutonAa).toBeFocused()
    await boutonAa.click()
    await boutonAa.click()
    await expect(reglages).toBeHidden()
    await boutonAa.click()
    await page.locator('.editeur p').first().click({ position: { x: 8, y: 8 } })
    await expect(reglages).toBeHidden()
    await expect(page.locator('.editeur')).toBeFocused()
  } finally {
    await app.close()
  }
})

test('le zoom garde la ligne du curseur ou, après défilement, le passage au centre', async () => {
  const { app, page } = await ouvrirHorodate('sonal-zoom-passage-')
  try {
    await page.setViewportSize({ width: 1280, height: 720 })
    const aa = page.getByRole('button', { name: 'Affichage du texte', exact: true })
    const reglages = page.getByRole('dialog', { name: 'Affichage du texte' })
    const agrandir = reglages.getByRole('button', { name: 'Agrandir le texte' })
    const normal = reglages.getByRole('button', { name: 'Revenir à l’affichage normal' })
    await selectionner(page, 'repère ici')
    const passage = await page.evaluateHandle(() => {
      const selection = window.getSelection()!
      selection.collapseToStart()
      const lettre = selection.getRangeAt(0).cloneRange()
      lettre.setEnd(lettre.startContainer, lettre.startOffset + 1)
      return lettre
    })
    const hauteur = () => passage.evaluate((lettre) => {
      const r = lettre.getBoundingClientRect()
      return r.top + r.height / 2
    })
    const placer = async (part: number) => {
      const cible = await page.evaluate((fraction) => {
        const haut = document.querySelector('.entete-editeur')!.getBoundingClientRect().bottom
        return haut + (window.innerHeight - haut) * fraction
      }, part)
      await page.evaluate((delta) => window.scrollBy(0, delta), await hauteur() - cible)
      return hauteur()
    }

    // Le curseur est dans un long paragraphe, bien au-dessus du milieu de l’écran.
    const curseur = await placer(0.25)
    await aa.click()
    for (let i = 0; i < 5; i++) await agrandir.click()
    expect(Math.abs(await hauteur() - curseur)).toBeLessThan(3)
    await reglages.getByRole('button', { name: 'Aéré' }).click()
    expect(Math.abs(await hauteur() - curseur)).toBeLessThan(3)
    await normal.click()
    expect(Math.abs(await hauteur() - curseur)).toBeLessThan(3)
    await page.keyboard.press('Escape')

    // On lit maintenant le même passage sans y avoir déplacé le curseur.
    await selectionner(page, 'Première phrase')
    const milieu = await placer(0.5)
    await expect(page.locator('.editeur p').first()).not.toBeInViewport()
    await aa.click()
    for (let i = 0; i < 5; i++) await agrandir.click()
    expect(Math.abs(await hauteur() - milieu)).toBeLessThan(55)
    await reglages.getByRole('button', { name: 'Réduire le texte' }).click()
    expect(Math.abs(await hauteur() - milieu)).toBeLessThan(55)
    await normal.click()
    expect(Math.abs(await hauteur() - milieu)).toBeLessThan(32)
  } finally {
    await app.close()
  }
})

test('sans audio, un clic sur la bande mène au texte correspondant', async () => {
  const { app, page } = await ouvrirHorodate('sonal-bande-sans-audio-')
  try {
    await page.setViewportSize({ width: 1200, height: 520 })
    const passage = page.locator('.editeur .reperage-hit')
    const bande = page.locator('.sans-audio .bande')
    const largeur = (await bande.boundingBox())!.width
    await bande.click({ position: { x: largeur - 4, y: 15 } })
    await expect(passage.first()).toBeInViewport({ timeout: 5000 })
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expect(page.locator('.barre-tour .rang')).toContainText('2 / 2')
    // Le repère s'efface seul ; le début de la bande ramène au premier tour.
    await expect(passage).toHaveCount(0)
    await bande.click({ position: { x: 2, y: 15 } })
    await expect(passage.first()).toContainText('Première phrase du tour.')
    await expect(passage.first()).toBeInViewport({ timeout: 5000 })
    await expect(page.locator('.barre-tour .rang')).toContainText('1 / 2')
  } finally {
    await app.close()
  }
})

/** Place le curseur, ou fait un clic droit, au milieu d'un texte. */
async function cliquerSur(page: Page, texte: string, button: 'left' | 'right') {
  const point = await page.evaluate((t) => {
    const marcheur = document.createTreeWalker(document.querySelector('.editeur')!, NodeFilter.SHOW_TEXT)
    for (let n = marcheur.nextNode(); n; n = marcheur.nextNode()) {
      const i = n.textContent!.indexOf(t)
      if (i < 0) continue
      const plage = document.createRange()
      plage.setStart(n, i)
      plage.setEnd(n, i + t.length)
      const r = plage.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }
    throw new Error(`texte « ${t} » introuvable`)
  }, texte)
  await page.mouse.click(point.x, point.y, { button })
}

test('sans sélection, un nouveau traitement porte sur tout le passage déjà traité', async () => {
  const { app, page } = await ouvrirHorodate('sonal-passage-traite-')
  try {
    const textes = () => page.evaluate(() => {
      const parId = new Map<string, string>()
      for (const el of document.querySelectorAll('.editeur .annot')) {
        for (const id of (el.getAttribute('data-annot-ids') ?? '').split(' ')) parId.set(id, (parId.get(id) ?? '') + el.textContent)
      }
      return [...parId.values()]
    })

    // Coder des mots prend aussi la ponctuation qui suit.
    await selectionner(page, 'Passage repère ici')
    await coderTheme(page, 'Famille')
    await expect.poll(() => textes()).toEqual(['Passage repère ici.'])

    // Curseur dans le passage : le second thème couvre le passage entier, pas le mot.
    await cliquerSur(page, 'repère', 'left')
    await coderTheme(page, 'Travail')
    await expect.poll(() => textes()).toEqual(['Passage repère ici.', 'Passage repère ici.'])

    // Clic droit sans sélection : le commentaire aussi, et les cas et recueils sont proposés.
    await cliquerSur(page, 'ici', 'right')
    await expect(page.getByRole('menuitem', { name: /Associer à un cas/ })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /Ajouter au recueil/ })).toBeVisible()
    await page.getByRole('menuitem', { name: /Commenter ce passage/ }).click()
    await page.locator('[data-test="commentaire-auteur"]').fill('Enquêtrice')
    await page.locator('[data-test="commentaire-texte"]').fill('Sur tout le passage')
    await page.locator('[data-test="commentaire-valider"]').click()
    await expect.poll(() => textes()).toEqual(Array(3).fill('Passage repère ici.'))

    // Passages emboîtés : le curseur vise le plus petit, ou le grand là où il est seul.
    await selectionner(page, 'repère')
    await coderTheme(page, 'Lieu')
    await expect.poll(textes).toHaveLength(4)
    await cliquerSur(page, 'repère', 'left')
    // Le thème du petit passage est retiré, sans toucher au grand.
    await coderTheme(page, 'Lieu')
    await expect.poll(textes).toEqual(Array(3).fill('Passage repère ici.'))
    await cliquerSur(page, 'ici', 'left')
    await coderTheme(page, 'Lieu')
    await expect.poll(textes).toEqual(Array(4).fill('Passage repère ici.'))

    // Ailleurs dans le texte, un simple curseur ne code toujours rien.
    await cliquerSur(page, 'Deuxième phrase', 'left')
    await coderTheme(page, 'Lieu')
    await expect.poll(() => textes()).toHaveLength(4)
  } finally {
    await app.close()
  }
})

test('un message du panneau Thèmes reste visible quand la liste a défilé', async () => {
  const { app, page } = await ouvrirHorodate('sonal-message-themes-')
  try {
    await page.locator('.onglets button[data-onglet="themes"]').click()
    const panneau = page.locator('.panneau.themes-coder')
    // Une fenêtre basse suffit à faire défiler la liste des thèmes.
    await page.setViewportSize({ width: 1200, height: 420 })
    const defiler = () => panneau.evaluate((el) => {
      const zone = el.closest('.zone-defilement')!
      zone.scrollTop = zone.scrollHeight
      return zone.scrollTop
    })
    await expect.poll(defiler).toBeGreaterThan(60)
    await panneau.locator('.theme-coder').last().click()
    const message = panneau.locator('.hint-codage')
    await expect(message).toContainText('Sélectionne d’abord du texte')
    await defiler()
    const visible = await message.evaluate((el) => {
      const zone = el.closest('.zone-defilement')!.getBoundingClientRect()
      const boite = el.getBoundingClientRect()
      const dessus = document.elementFromPoint(boite.x + boite.width / 2, boite.y + boite.height / 2)
      return boite.top >= zone.top && boite.bottom <= zone.bottom && el.contains(dessus)
    })
    expect(visible).toBe(true)
    if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/message.png` })
  } finally {
    await app.close()
  }
})
