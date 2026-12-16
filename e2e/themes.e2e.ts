import { test, expect, type Page } from '@playwright/test'
import {
  ouvrir,
  ouvrirSurCorpus,
  retourCorpus,
  coderTheme,
  compterAnnotations,
  ouvrirEditionThemes,
  fermerEditionThemes,
  choisirTheme,
  demanderSuppressionTheme,
  selectionner,
} from './util'

/**
 *  Les thèmes s'ÉDITENT dans la fenêtre EditionThemes
 *  (crayon, parité SonalPi1 : nom/couleur/taille/arbre), ouverte depuis l'écran
 *  Corpus OU l'onglet Thématique ; le CODAGE se fait à l'écran Entretien (clic = coder).
 *  Invariants : (1) recolorer/retailler se reflète en direct SANS
 *  écrire dans l'entretien ; (2) cliquer un thème code la sélection ; (3)
 *  supprimer un thème demande une confirmation, qui signale son usage.
 */

/** Sélectionne le 1er mot (« Karine ») puis code avec « Famille » (cat_001) :
 *  le codage exige une sélection (le curseur posé ne suffit plus). */
async function coderPremierMot(page: Page) {
  await selectionner(page, 'Karine')
  await coderTheme(page, 'Famille')
}

test('recolorer un thème (fenêtre d’édition, écran Corpus) se reflète sur le codage, sans réécrire l’entretien', async () => {
  const { app, page } = await ouvrir('sonal-thm-')
  await coderPremierMot(page) // code cat_001 sur « Karine » (écran Entretien)
  await expect.poll(() => compterAnnotations(page)).toBe(1)
  await expect(page.locator('.tete .etat')).toHaveText('à jour') // autosave terminé

  // Retour Corpus (FERME l'entretien, sortir = fermer), puis recolore cat_001 en rouge
  // dans la fenêtre d'édition (fill dispatche input+change).
  await retourCorpus(page)
  await ouvrirEditionThemes(page)
  await (await choisirTheme(page, 'Famille')).locator('.swatch').fill('#ff0000')
  await fermerEditionThemes(page)

  await retourCorpus(page)
  // Rouvrir via la reprise : le surlignage porte la nouvelle couleur, résolue
  // par id à la projection (jamais copiée dans l'entretien), et l'entretien
  // n'a pas été touché par le recoloriage (pas de re-sauvegarde).
  await page.locator('.tete .btn-reprise').click()
  await expect(page.locator('.editeur .soulignes')).toHaveAttribute('style', /rgb\(255, 0, 0\)|#ff0000/i)
  await expect(page.locator('.tete .etat')).toHaveText('à jour')
  await app.close()
})

test('cliquer un thème dans l’onglet Thématique code la sélection (clic = coder)', async () => {
  const { app, page } = await ouvrir('sonal-thm-')

  // Sélection de « Karine », puis clic sur « Travail » (cat_002).
  await selectionner(page, 'Karine')
  await coderTheme(page, 'Travail')
  // Le titre de l'annotation porte le NOM du thème (résolu au codebook).
  await expect(page.locator('.editeur .annot').first()).toHaveAttribute('title', 'Travail')
  await app.close()
})

test('renommer un thème dans la fenêtre d’édition → reflété dans le panneau', async () => {
  const { app, page } = await ouvrirSurCorpus('sonal-thm-')
  await ouvrirEditionThemes(page)
  const champ = (await choisirTheme(page, 'Famille')).locator('.nom-thm')
  await champ.fill('Famille élargie')
  await champ.press('Enter')
  await expect(page.locator('.liste-thm li[data-nom="Famille élargie"]')).toHaveCount(1)
  await fermerEditionThemes(page)
  // Le panneau compact (consultation) reflète le nouveau nom.
  await expect(page.locator('.liste-thm-lecture li').first()).toContainText('Famille élargie')
  await app.close()
})

test('ajouter une description la rend consultable sans déclencher de codage', async () => {
  const { app, page } = await ouvrir('sonal-description-theme-')
  await page.locator('.onglets button[data-onglet="themes"]').click()
  await ouvrirEditionThemes(page)

  const description = (await choisirTheme(page, 'Famille')).locator('.description-thm')
  await description.fill('Liens familiaux et relations entre générations.')
  await description.press('Tab')
  await fermerEditionThemes(page)

  const theme = page.locator('.ligne-coder').filter({ has: page.locator('.theme-nom', { hasText: 'Famille' }) })
  await page.getByRole('button', { name: 'Afficher toutes les descriptions' }).click()
  await expect(theme.locator('.description-theme')).toHaveText('Liens familiaux et relations entre générations.')
  await page.getByRole('button', { name: 'Masquer toutes les descriptions' }).click()
  await expect(theme.locator('.description-theme')).toHaveCount(0)

  await theme.getByRole('button', { name: 'Afficher la description de Famille' }).click()
  await expect(theme.locator('.description-theme')).toHaveText('Liens familiaux et relations entre générations.')
  await expect(page.locator('.editeur .annot')).toHaveCount(0)
  await app.close()
})

test('poser une taille de police sur un thème → les passages codés la portent', async () => {
  const { app, page } = await ouvrir('sonal-thm-')
  await coderPremierMot(page) // cat_001 sur « Karine »
  await expect.poll(() => compterAnnotations(page)).toBe(1)

  // Taille 24 sur « Famille » depuis la fenêtre d'édition, ouverte ICI
  // (dans l'entretien — même fenêtre que côté Corpus).
  await ouvrirEditionThemes(page)
  await (await choisirTheme(page, 'Famille')).locator('.taille-thm').selectOption('24')
  await fermerEditionThemes(page)
  // Taille + GRAS, indissociables (parité SonalPi1 : son CSS généré pose les deux).
  // L'effet ne s'applique QU'AU marquage dans le texte ; le nom du thème dans
  // l'onglet reste en taille uniforme (décision utilisateur).
  await expect(page.locator('.editeur .annot')).toHaveCSS('font-size', '24px')
  await expect(page.locator('.editeur .annot')).toHaveAttribute('style', /font-weight:\s*bold/)
  await expect(page.locator('.theme-coder .theme-nom', { hasText: 'Famille' })).not.toHaveAttribute(
    'style',
    /font-size/,
  )

  // Revenir à la taille du texte (défaut 16) → le font-size disparaît du marquage.
  await ouvrirEditionThemes(page)
  await (await choisirTheme(page, 'Famille')).locator('.taille-thm').selectOption('')
  await fermerEditionThemes(page)
  await expect(page.locator('.editeur .annot')).not.toHaveAttribute('style', /font-size/)
  await app.close()
})

test('coder → la carte Corpus porte le résumé thématique (calque, clic = rouvrir au texte)', async () => {
  const { app, page } = await ouvrir('sonal-resume-')
  await coderPremierMot(page) // « Famille » sur « Karine » (début du texte)
  await expect(page.locator('.tete .etat')).toHaveText('à jour') // codage sur disque

  // Retour Corpus : la carte porte UN segment de résumé, calé au début,
  // en % du texte (parité SonalPi1), coloré et titré par le thème.
  await retourCorpus(page)
  const seg = page.locator('.carte-ent .xtr-graph')
  await expect(seg).toHaveCount(1)
  await expect(seg).toHaveAttribute('title', 'Famille')
  await expect(seg).toHaveAttribute('style', /left:\s*0%/)
  // La couleur du thème est dessinée dans l'image de la bande, sous le segment.
  await expect.poll(() => page.locator('.carte-ent .bande-themes').evaluate((toile: HTMLCanvasElement) => {
    const pixel = toile.getContext('2d')!.getImageData(1, Math.floor(toile.height / 2), 1, 1).data
    return pixel[3]
  })).toBeGreaterThan(0)

  // Clic sur le segment → rouvre l'entretien (le texte codé est là).
  await seg.click()
  await expect(page.locator('.editeur')).toContainText('Karine')
  await app.close()
})

test('une annotation à cheval sur deux blocs reste UNE entité (ids des décorations)', async () => {
  const { app, page } = await ouvrir('sonal-thm-')
  const ed = page.locator('.editeur')

  // Tout sélectionner (le seed = 2 blocs) puis coder → UNE seule annotation,
  // qui enjambe les deux blocs : PLUSIEURS segments décorés (un par bloc), mais
  // tous porteurs du MÊME id d'annotation (l'invariant « le codage enjambe »).
  await ed.click()
  await ed.press('ControlOrMeta+a')
  await coderTheme(page, 'Famille')

  await expect.poll(() => compterAnnotations(page)).toBe(1) // UNE entité…
  expect(await ed.locator('.annot').count()).toBeGreaterThan(1) // …en plusieurs segments
  await expect(ed.locator('.annot', { hasText: 'retraite' })).toHaveCount(1) // bloc 1
  await expect(ed.locator('.annot', { hasText: 'Elle parle' })).toHaveCount(1) // bloc 2
  await app.close()
})

test('créer un sous-thème → apparaît indenté sous son parent (hiérarchie)', async () => {
  const { app, page } = await ouvrirSurCorpus('sonal-hier-')
  await ouvrirEditionThemes(page)

  // « Ajouter un sous-thème » sur « Famille » (thème racine, ordre 0).
  await (await choisirTheme(page, 'Famille')).locator('.ajouter-sous').click()

  // Un sous-thème apparaît, indenté (profondeur 1 → padding-left 1.1rem inline).
  const sous = page.locator('.liste-thm li[data-nom="Nouveau sous-thème"]')
  await expect(sous).toHaveCount(1)
  await expect(sous).toHaveAttribute('style', /padding-left:\s*1\.1rem/)
  // Le thème racine « Famille » reste à plat (padding-left 0rem).
  await expect(page.locator('.liste-thm li[data-nom="Famille"]')).toHaveAttribute(
    'style',
    /padding-left:\s*0rem/,
  )
  await app.close()
})

test('supprimer un thème : confirmation toujours, usage signalé ; un thème utilisé peut être supprimé quand même', async () => {
  const { app, page } = await ouvrir('sonal-thm-')
  await coderPremierMot(page) // cat_001 utilisé 1×
  await expect(page.locator('.tete .etat')).toHaveText('à jour') // sur disque → compte fiable

  await retourCorpus(page)
  await ouvrirEditionThemes(page)
  // Supprimer cat_001 (utilisé) → confirmation avec l'usage signalé, annulée : toujours 7 thèmes
  // (3 démo + le bloc Pondérations : parent + 3 enfants).
  await demanderSuppressionTheme(page, 'Famille')
  await expect(page.locator('.confirm-suppr .alerte-usage')).toContainText('1 passage(s) codé(s)')
  await page.locator('.confirm-actions').getByRole('button', { name: 'Annuler', exact: true }).click()
  await expect(page.locator('.liste-thm li')).toHaveCount(7)

  // Supprimer « Lieu » (inutilisé) → confirmation sans alerte, puis retiré.
  await demanderSuppressionTheme(page, 'Lieu')
  await expect(page.locator('.confirm-suppr')).toContainText('n’est utilisé nulle part')
  await expect(page.locator('.confirm-suppr .alerte-usage')).toHaveCount(0)
  await page.locator('.confirm-actions').getByRole('button', { name: 'Supprimer', exact: true }).click()
  await expect(page.locator('.liste-thm li')).toHaveCount(6)

  // Le thème utilisé se supprime aussi, avec ses codages.
  await demanderSuppressionTheme(page, 'Famille')
  await page.locator('.confirm-actions').getByRole('button', { name: 'Supprimer quand même', exact: true }).click()
  await expect(page.locator('.liste-thm li')).toHaveCount(5)
  await app.close()
})

test('cocher des thèmes : même taille, désactivation, déplacement puis suppression groupée', async () => {
  const { app, page } = await ouvrir('sonal-thm-lot-')
  await coderPremierMot(page) // « Famille » utilisé 1×
  await expect(page.locator('.tete .etat')).toHaveText('à jour')
  await retourCorpus(page)
  await ouvrirEditionThemes(page)
  const volet = page.locator('.modale-themes .fe-detail')
  const ligne = (nom: string) => page.locator(`.liste-thm li[data-nom="${nom}"]`)
  const cocher = (nom: string) => page.getByRole('checkbox', { name: `Cocher ${nom}`, exact: true })
  const definitions = () => page.evaluate(async () => {
    const { codebook } = await window.sonal.corpus.ouvrir()
    return Object.values(codebook).map(({ nom, taille, parent }) => ({ nom, taille, parent: parent && codebook[parent].nom }))
  })

  // Une même taille pour deux thèmes ; les autres ne bougent pas.
  await cocher('Famille').check()
  await cocher('Travail').check()
  await expect(volet.locator('h3')).toHaveText('2 thèmes cochés')
  await volet.locator('.taille-thm').selectOption('28')
  await expect.poll(async () => (await definitions()).filter((t) => t.taille === 28).map((t) => t.nom)).toEqual(['Famille', 'Travail'])

  // La couleur d'un des thèmes cochés peut être donnée à tous.
  const pastilles = page.locator('.liste-thm .pastille')
  const couleur = await pastilles.first().getAttribute('style')
  await volet.getByRole('button', { name: 'Donner cette couleur à tous les thèmes cochés' }).first().click()
  await expect(ligne('Travail').locator('.pastille')).toHaveAttribute('style', couleur!)

  // Désactivation groupée, puis retour.
  await volet.getByRole('button', { name: 'Désactivés', exact: true }).click()
  await expect(page.locator('.liste-thm li.inactif')).toHaveCount(2)
  await volet.getByRole('button', { name: 'Actifs', exact: true }).click()
  await expect(page.locator('.liste-thm li.inactif')).toHaveCount(0)

  // Consulter un thème garde les cases ; « Actions… » ramène aux actions groupées.
  await ligne('Lieu').locator('.fe-choix').click()
  await expect(volet.locator('.nom-thm')).toHaveValue('Lieu')
  await page.getByRole('button', { name: 'Actions…', exact: true }).click()
  await expect(volet.locator('h3')).toHaveText('2 thèmes cochés')

  // Déplacement groupé sous « Lieu ».
  await volet.locator('.choix-parent > button').click()
  await volet.locator('.choix-parent .fe-menu').getByRole('button', { name: 'Lieu', exact: true }).click()
  await expect.poll(async () => (await definitions()).filter((t) => t.parent === 'Lieu').map((t) => t.nom)).toEqual(['Famille', 'Travail'])

  // Cocher un parent coche ses sous-thèmes ; un sous-thème peut être repris seul.
  await volet.getByRole('button', { name: 'Tout décocher', exact: true }).click()
  await cocher('Lieu').check()
  await expect(volet.locator('h3')).toHaveText('3 thèmes cochés')
  await cocher('Travail').uncheck()
  await expect(cocher('Lieu')).toBeChecked()

  // La confirmation détaille chaque thème ; Annuler ne change rien.
  await volet.getByRole('button', { name: 'Supprimer ces 2 thèmes…', exact: true }).click()
  const confirmation = page.locator('dialog.dialogue-suppression')
  await expect(confirmation.locator('.alerte-usage')).toContainText('1 passage(s) codé(s)')
  await expect(confirmation.locator('.supprimes li')).toHaveText(['Lieunon utilisé', 'Famille1 passage codé'])
  await confirmation.getByRole('button', { name: 'Annuler', exact: true }).click()
  await expect(page.locator('.liste-thm li')).toHaveCount(7)
  await volet.getByRole('button', { name: 'Supprimer ces 2 thèmes…', exact: true }).click()
  await confirmation.getByRole('button', { name: 'Supprimer ces 2 thèmes', exact: true }).click()
  await expect(page.locator('.liste-thm li')).toHaveCount(5)
  await expect(ligne('Travail')).toHaveCount(1)
  expect(await page.evaluate(() => window.sonal.corpus.usagesParCategorie())).toEqual({})

  // « Tout cocher » prend aussi les branches repliées, ou seulement les résultats d'une recherche.
  await page.locator('.liste-thm .depliant[title="Replier les sous-thèmes"]').click()
  await page.locator('.cocher-tout').check()
  await expect(volet.locator('h3')).toHaveText('5 thèmes cochés')
  await page.locator('.cocher-tout').uncheck()
  await page.getByRole('searchbox', { name: 'Rechercher un thème' }).fill('important')
  await page.locator('.cocher-tout').check()
  await expect(volet.locator('h3')).toHaveText('3 thèmes cochés')
  await app.close()
})
