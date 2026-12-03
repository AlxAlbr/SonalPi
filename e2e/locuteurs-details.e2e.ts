import { test, expect, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { creerLocuteurFixture } from '../test/fixtures/identitesLocuteurs'
import { entrerCorpus, lancer, ouvrirLocuteursCorpus, regulariserDansEntretien } from './util'

function fichiers(dir: string, ids: string[]) {
  return [join(dir, 'corpus', 'corpus.crp'), ...ids.map((id) => join(dir, 'corpus', 'entretiens', `${id}.json`))].map((f) => readFileSync(f, 'utf8'))
}
async function preparer(page: Page, dir: string) {
  const ids = await page.evaluate(async () => {
    const api = window.sonal.corpus
    const age = await api.ajouterVariable('Âge', 'participation')
    const avecAge = await api.ajouterModalite(age.id, 'Moins de 40 ans')
    const jeune = avecAge.variables[age.id].modalites[0].id
    const avecAgee = await api.ajouterModalite(age.id, '40 ans et plus')
    const agee = avecAgee.variables[age.id].modalites[1].id
    const metier = await api.ajouterVariable('Métier', 'participation')
    const avecMetier = await api.ajouterModalite(metier.id, 'Enseignante')
    const enseignante = avecMetier.variables[metier.id].modalites[0].id
    const b = await api.creerEntretienVide('Source B'), c = await api.creerEntretienVide('Source Bob')
    for (const [id, nom, informations] of [
      ['e1', 'Alice locale', { interviewer: false, pseudo: 'Nadia', pseudoEtat: 'confirme', valeursLoc: { [age.id]: jeune, [metier.id]: enseignante } }],
      [b.id, 'Autre nom Alice', { interviewer: true, pseudoEtat: 'refuse', valeursLoc: { [age.id]: agee } }],
      [c.id, 'Bob', { valeursLoc: {} }],
    ] as const) {
      const lecture = await api.lireEntretien(id); if (!lecture.ok) throw new Error('Fixture absente')
      const { formatVersion: _v, lastModified: _d, ...payload } = lecture.data
      payload.participations = [{ id: 'local', index: 0, nom, locuteurRef: null, ...informations }]
      await api.ecrireEntretien(id, payload)
    }
    return ['e1', b.id, c.id]
  })
  creerLocuteurFixture(join(dir, 'corpus'), 'Alice', ids.slice(0, 2).map((entretienId) => ({ entretienId, participationId: 'local' })))
  creerLocuteurFixture(join(dir, 'corpus'), 'Bob', [{ entretienId: ids[2], participationId: 'local' }])
  await page.reload(); await entrerCorpus(page); await ouvrirLocuteursCorpus(page)
  return ids
}

test('les bulles donnent sources, variables, rôles et pseudonymes sans sélectionner ni écrire', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-bulles-locuteurs-')), app = await lancer(dir)
  try {
    const page = await app.firstWindow(); await entrerCorpus(page)
    const ids = await preparer(page, dir), avant = fichiers(dir, ids)
    const panneau = page.locator('.locuteurs-corpus'), alice = panneau.locator('.ligne-locuteur').filter({ has: page.getByText('Alice', { exact: true }) })
    const caseAlice = alice.getByRole('checkbox', { name: 'Alice', exact: true })
    await expect(panneau.locator('.details-secondaires, .details-locuteurs')).toHaveCount(0)
    const sources = alice.getByRole('button', { name: 'Sources de Alice', exact: true })
    await expect(sources).toHaveText('2 sources')
    await sources.hover()
    const bulleSources = page.getByRole('dialog', { name: 'Sources de Alice', exact: true })
    await expect(bulleSources).toContainText('Entretien Karine')
    await expect(bulleSources).toContainText('Source B')
    await expect(bulleSources).not.toContainText('Source Bob')
    await bulleSources.hover(); await expect(bulleSources).toBeVisible()
    await sources.click()
    await expect(bulleSources).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(bulleSources).toHaveCount(0)
    await expect(sources).toBeFocused()
    await expect(caseAlice).not.toBeChecked()
    const nombreInterventions = await page.evaluate(async () => (await window.sonal.corpus.locuteursInventaire()).locuteurs.find((l) => l.nom === 'Alice')!.interventions)
    const interventions = alice.getByRole('button', { name: 'Interventions de Alice', exact: true })
    await expect(interventions).toHaveText(`(${nombreInterventions})`)
    await interventions.hover()
    const bulleInterventions = page.getByRole('dialog', { name: 'Interventions de Alice', exact: true })
    await expect(bulleInterventions.locator('p')).toHaveText(`${nombreInterventions} intervention${nombreInterventions !== 1 ? 's' : ''}`)
    await interventions.focus(); await interventions.press('Enter')
    await expect(bulleInterventions).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(caseAlice).not.toBeChecked()
    const variables = alice.getByRole('button', { name: 'Variables de Alice', exact: true })
    await expect(variables).toHaveText('2 var')
    await variables.focus(); await variables.press('Enter')
    const bulleVariables = page.getByRole('dialog', { name: 'Variables renseignées de Alice', exact: true })
    const a = bulleVariables.locator('article').filter({ hasText: 'Entretien Karine' })
    const b = bulleVariables.locator('article').filter({ hasText: 'Source B' })
    await expect(a).toContainText('Moins de 40 ans'); await expect(a).toContainText('Enseignante')
    await expect(b).toContainText('40 ans et plus'); await expect(b).not.toContainText('Enseignante')
    await expect(caseAlice).not.toBeChecked()
    await page.screenshot({ path: test.info().outputPath('locuteur-variables.png') })
    await page.keyboard.press('Escape')
    const informations = alice.getByRole('button', { name: 'Informations de Alice', exact: true })
    await informations.focus(); await informations.press('Space')
    const bulleInformations = page.getByRole('dialog', { name: 'Rôle et pseudonyme de Alice', exact: true })
    await expect(bulleInformations.locator('article').first()).toContainText('Répond aux questions')
    await expect(bulleInformations.locator('article').first()).toContainText('Pseudonyme : Nadia')
    await expect(bulleInformations.locator('article').last()).toContainText('Pose les questions')
    await expect(bulleInformations.locator('article').last()).toContainText('Pseudonyme : non souhaité')
    await expect(caseAlice).not.toBeChecked()
    await page.screenshot({ path: test.info().outputPath('locuteur-informations.png') })
    await bulleInformations.getByRole('button', { name: 'Fermer les informations' }).click()
    expect(fichiers(dir, ids)).toEqual(avant)
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('les bulles restent dans la fenêtre et leur fermeture ne décoche pas le locuteur', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-bulles-fenetre-')), app = await lancer(dir)
  try {
    const page = await app.firstWindow(); await entrerCorpus(page); await preparer(page, dir)
    const panneau = page.locator('.locuteurs-corpus'), bob = panneau.locator('.ligne-locuteur').filter({ has: page.getByText('Bob', { exact: true }) })
    const caseBob = bob.getByRole('checkbox', { name: 'Bob', exact: true })
    await expect(bob.locator('.sources-locuteur')).toHaveText('Source Bob')
    await expect(bob.getByRole('button', { name: 'Sources de Bob', exact: true })).toHaveCount(0)
    await bob.locator('.sources-locuteur').hover()
    await expect(page.locator('.bulle-locuteur')).toHaveCount(0)
    await caseBob.check()
    for (const width of [1280, 650]) {
      await page.setViewportSize({ width, height: 850 })
      await bob.getByRole('button', { name: 'Variables de Bob', exact: true }).click()
      let bulle = page.getByRole('dialog', { name: 'Variables renseignées de Bob', exact: true })
      await expect(bulle).toContainText('Pas de variable')
      await expect(bulle.locator('article')).toHaveCount(0)
      const cadre = (await bulle.boundingBox())!
      expect(cadre.x).toBeGreaterThanOrEqual(0); expect(cadre.x + cadre.width).toBeLessThanOrEqual(width)
      expect(cadre.y).toBeGreaterThanOrEqual(0); expect(cadre.y + cadre.height).toBeLessThanOrEqual(850)
      await page.keyboard.press('Escape'); await expect(caseBob).toBeChecked()
      await bob.getByRole('button', { name: 'Informations de Bob', exact: true }).click()
      bulle = page.getByRole('dialog', { name: 'Rôle et pseudonyme de Bob', exact: true })
      await expect(bulle).toContainText('ni pseudo, ni rôle déclaré')
      await expect(bulle.locator('article')).toHaveCount(0)
      await page.keyboard.press('Escape'); await expect(caseBob).toBeChecked()
    }
    await bob.getByRole('button', { name: 'Informations de Bob', exact: true }).click()
    await panneau.getByRole('searchbox').fill('Alice')
    await expect(page.locator('.bulle-locuteur')).toHaveCount(0)
    await expect(panneau.locator('.compteur-selection')).toContainText('1 masqué')
    await panneau.getByRole('button', { name: 'Effacer la recherche', exact: true }).click()
    await expect(caseBob).toBeChecked()
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('régulariser un retrait ou un lien absent conserve séparément les homonymes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-bulles-regulariser-')), app = await lancer(dir)
  try {
    const page = await app.firstWindow(); await entrerCorpus(page)
    await page.evaluate(async () => {
      const api = window.sonal.corpus, { id } = await api.creerEntretienVide('Lien absent')
      for (const entretienId of ['e1', id]) {
        const r = await api.lireEntretien(entretienId); if (!r.ok) throw new Error('Fixture absente')
        const { formatVersion: _v, lastModified: _d, ...payload } = r.data
        payload.participations = [{ id: 'local', index: 0, nom: 'X', valeursLoc: {}, locuteurRef: entretienId === 'e1' ? null : 'absent', ...(entretienId === 'e1' ? { associationRetiree: true } : {}) }]
        await api.ecrireEntretien(entretienId, payload)
      }
    })
    await ouvrirLocuteursCorpus(page)
    const panneau = page.locator('.locuteurs-corpus'), lignes = panneau.locator('.ligne-locuteur').filter({ has: page.getByText('X', { exact: true }) })
    await expect(lignes).toHaveCount(0)
    await regulariserDansEntretien(page, 'Entretien Karine', 'X')
    await regulariserDansEntretien(page, 'Lien absent', 'X')
    await expect(lignes).toHaveCount(2)
    const inv = await page.evaluate(() => window.sonal.corpus.inventaireIdentitesLocuteurs())
    expect(new Set(inv.participations.filter((p) => p.nom === 'X').map((p) => p.locuteurRef)).size).toBe(2)
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})
