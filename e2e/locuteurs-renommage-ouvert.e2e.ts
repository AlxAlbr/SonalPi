import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CorpusFichier, EntretienFichier } from '../src/shared/format'
import { creerLocuteurFixture } from '../test/fixtures/identitesLocuteurs'
import { entrerCorpus, entrerEntretien, lancer, retourCorpus } from './util'

function lire(dir: string, id: string): EntretienFichier {
  return JSON.parse(readFileSync(join(dir, 'corpus/entretiens', `${id}.json`), 'utf8'))
}
async function preparer(page: Page) {
  const { dir } = await page.evaluate(() => window.sonal.corpus.dossierCourant())
  const locuteurId = creerLocuteurFixture(dir, 'Nom commun')
  return page.evaluate(async (locuteurId) => {
    const api = window.sonal.corpus
    const variable = await api.ajouterVariable('Donnée locale', 'participation')
    const corpus = await api.ajouterModalite(variable.id, 'Valeur conservée')
    const modalite = corpus.variables[variable.id].modalites[0].id
    const courant = await api.lireEntretien('e1')
    if (!courant.ok) throw new Error('Entretien absent')
    const cible = courant.data.participations.find((p) => p.nom === 'Karine')!
    cible.locuteurRef = locuteurId
    cible.pseudo = 'Pseudo conservé'; cible.couleur = '#123456'; cible.valeursLoc = { [variable.id]: modalite }
    courant.data.notes = [{ id: 'note', categorieId: 'ncat_generale', titre: 'Note conservée', corps: '<p>Contenu local.</p>', date: null,
      statut: 'prive', rang: 0, creeLe: '2026-01-01T00:00:00Z', modifieLe: null, participationIds: [cible.id] }]
    await api.ecrireEntretien('e1', courant.data)
    const autre = await api.creerEntretienVide('Autre entretien associé')
    const lecture = await api.lireEntretien(autre.id)
    if (!lecture.ok) throw new Error('Autre entretien absent')
    lecture.data.participations = [{ ...cible, nom: 'Karine ailleurs', valeursLoc: { ...cible.valeursLoc } }]
    lecture.data.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', attrs: { loc: cible.index }, content: [{ type: 'text', text: 'Paroles de l’autre entretien.' }] }] }
    await api.ecrireEntretien(autre.id, lecture.data)
    return { autreId: autre.id, locuteurId }
  }, locuteurId)
}
async function gestion(page: Page) {
  await page.getByRole('button', { name: 'Modifier les locuteurs', exact: true }).click()
  return page.getByRole('dialog', { name: 'Gestion des locuteurs', exact: true })
}
const fenetreRenommage = (page: Page) => page.getByRole('dialog', { name: /^Renommer ce locuteur/ })
const corpusCrp = (dir: string) => JSON.parse(readFileSync(join(dir, 'corpus/corpus.crp'), 'utf8')) as CorpusFichier

/** Retient la réponse du renommage puis la fait échouer, une fois l'enregistrement fait. */
async function installerReponsePerdue(app: ElectronApplication) {
  await app.evaluate(({ ipcMain }) => {
    const interne = ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> }
    const canal = 'corpus:renommerParticipationDepuisEntretien'
    const renommer = interne._invokeHandlers.get(canal)
    if (!renommer) throw new Error('Handler de renommage absent')
    const etat = { attente: false, appels: 0, liberer: () => {} }
    const attente = new Promise<void>((resolve) => { etat.liberer = resolve })
    Reflect.set(globalThis, 'qualificationRenommageOuvert', etat)
    ipcMain.removeHandler(canal)
    ipcMain.handle(canal, async (...args) => {
      etat.attente = true; etat.appels++
      await attente
      await renommer(...args)
      etat.attente = false
      throw new Error('Réponse perdue simulée après enregistrement')
    })
  })
}
async function etatReponse(app: ElectronApplication, liberer = false) {
  return app.evaluate((_electron, liberer) => {
    const etat = Reflect.get(globalThis, 'qualificationRenommageOuvert') as { attente: boolean; appels: number; liberer: () => void } | undefined
    if (liberer) etat?.liberer()
    return etat ? { attente: etat.attente, appels: etat.appels } : null
  }, liberer)
}

test('changer le nom dans un entretien ne touche ni les autres entretiens ni le corpus', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-portee-nom-')), app = await lancer(dir)
  try {
    const page = await app.firstWindow(); await entrerCorpus(page)
    const { autreId, locuteurId } = await preparer(page), autreAvant = lire(dir, autreId), corpusAvant = corpusCrp(dir)
    await entrerEntretien(page)
    const avant = lire(dir, 'e1'), fenetre = await gestion(page), champ = fenetre.locator('.nom-loc').nth(1)
    await expect(fenetre.getByRole('button', { name: /^(Valider le nom|Renommer)/ })).toHaveCount(0)
    await champ.fill('Nom réservé à cet entretien'); await champ.press('Enter')
    await expect.poll(() => lire(dir, 'e1').participations[1].nom).toBe('Nom réservé à cet entretien')
    await expect(champ).toBeEnabled(); await expect(fenetreRenommage(page)).toHaveCount(0)
    expect(lire(dir, 'e1')).toEqual({ ...avant, lastModified: expect.any(String), participations: avant.participations.map((p, i) => i === 1 ? { ...p, nom: 'Nom réservé à cet entretien' } : p) })
    await champ.fill('Deuxième nom'); await champ.press('Tab')
    await expect.poll(() => lire(dir, 'e1').participations[1].nom).toBe('Deuxième nom')
    await expect(fenetreRenommage(page)).toHaveCount(0)
    expect(lire(dir, autreId)).toEqual(autreAvant)
    expect(corpusCrp(dir).locuteurs[locuteurId]).toEqual(corpusAvant.locuteurs[locuteurId])
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('un nom local reste modifiable même si un autre entretien associé est absent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-portee-nom-absent-')), app = await lancer(dir)
  try {
    const page = await app.firstWindow(); await entrerCorpus(page)
    const { autreId, locuteurId } = await preparer(page)
    unlinkSync(join(dir, 'corpus/entretiens', `${autreId}.json`))
    await entrerEntretien(page)
    const fenetre = await gestion(page), champ = fenetre.locator('.nom-loc').nth(1)
    await champ.fill('Libellé local corrigé'); await champ.press('Tab')
    await expect.poll(() => lire(dir, 'e1').participations[1].nom).toBe('Libellé local corrigé')
    await expect(champ).toBeEnabled(); await expect(fenetreRenommage(page)).toHaveCount(0)
    expect(corpusCrp(dir).locuteurs[locuteurId].nom).toBe('Nom commun')
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('une réponse perdue est relue sans répéter le renommage ni rétablir l’ancien nom', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-portee-nom-perdue-')), app = await lancer(dir)
  try {
    const page = await app.firstWindow(); await entrerCorpus(page)
    const { autreId, locuteurId } = await preparer(page), autreAvant = lire(dir, autreId)
    await entrerEntretien(page)
    const fenetre = await gestion(page), champ = fenetre.locator('.nom-loc').nth(1)
    await installerReponsePerdue(app)
    await champ.fill('Nom local après coupure'); await champ.press('Enter')
    await expect.poll(async () => (await etatReponse(app))?.attente).toBe(true)
    await expect(page.locator('.editeur')).toHaveAttribute('contenteditable', 'false')
    await etatReponse(app, true)
    await expect(champ).toHaveValue('Nom local après coupure'); await expect(champ).toBeEnabled()
    await expect(page.locator('.editeur')).toHaveAttribute('contenteditable', 'true')
    expect((await etatReponse(app))?.appels).toBe(1)
    expect(lire(dir, autreId)).toEqual(autreAvant)
    expect(corpusCrp(dir).locuteurs[locuteurId].nom).toBe('Nom commun')
  } finally { await etatReponse(app, true).catch(() => {}); await app.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('renommer depuis l’entretien sauvegarde le texte, conserve les données et ne rétablit pas l’ancien nom à l’autosave', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-renommage-ouvert-'))
  const app = await lancer(dir)
  try {
    const page = await app.firstWindow()
    await entrerCorpus(page)
    const { autreId, locuteurId } = await preparer(page)
    const autreAvant = lire(dir, autreId)
    await entrerEntretien(page)
    await page.locator('.tiptap').click(); await page.keyboard.press('Control+Home'); await page.keyboard.insertText('TEXTE AVANT RENOMMAGE ')
    let fenetre = await gestion(page)
    const champ = fenetre.locator('.nom-loc').nth(1)
    const avant = lire(dir, 'e1')
    await champ.fill('Nouveau nom'); await champ.press('Enter')
    await expect.poll(() => lire(dir, 'e1').participations[1].nom).toBe('Nouveau nom')
    expect(JSON.stringify(lire(dir, 'e1').corpsTexte)).toContain('TEXTE AVANT RENOMMAGE')
    await fenetre.getByRole('button', { name: 'Fermer la gestion des locuteurs', exact: true }).click()
    await page.locator('.tiptap').click(); await page.keyboard.press('Control+Home'); await page.keyboard.insertText('APRÈS RENOMMAGE ')
    await expect.poll(() => JSON.stringify(lire(dir, 'e1').corpsTexte)).toContain('APRÈS RENOMMAGE')
    await retourCorpus(page)
    const apres = lire(dir, 'e1')
    expect(apres.participations[1]).toEqual({ ...avant.participations[1], nom: 'Nouveau nom' })
    expect(apres.notes).toEqual(avant.notes)
    expect(apres.annotations).toEqual(avant.annotations)
    expect(apres.meta).toEqual(avant.meta)
    expect(lire(dir, autreId)).toEqual(autreAvant)
    expect(corpusCrp(dir).locuteurs[locuteurId].nom).toBe('Nom commun')
    await entrerEntretien(page)
    await expect(page.locator('.tiptap')).toContainText('APRÈS RENOMMAGE TEXTE AVANT RENOMMAGE')
    fenetre = await gestion(page)
    await expect(fenetre.locator('.nom-loc').nth(1)).toHaveValue('Nouveau nom')
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})
