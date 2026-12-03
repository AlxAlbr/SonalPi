import { test, expect } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { creerLocuteurFixture } from '../test/fixtures/identitesLocuteurs'
import { entrerCorpus, lancer, ouvrirLocuteursCorpus } from './util'

test('la consultation des bulles ne réunit rien ; la réunion explicite conserve les informations de chaque source', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-bulles-reunion-')), app = await lancer(dir)
  try {
    const page = await app.firstWindow(); await entrerCorpus(page)
    const ids = await page.evaluate(async () => {
      const api = window.sonal.corpus, ids: string[] = []
      for (const [titre, nom, pseudo, interviewer] of [['Source A', 'Marie Dupont', 'Alice', true], ['Source B', 'Mme Dupont', 'Lou', false], ['Cible', 'Marie Dupont', '', false]] as const) {
        const { id } = await api.creerEntretienVide(titre), r = await api.lireEntretien(id)
        if (!r.ok) throw new Error('Fixture absente')
        const { formatVersion: _v, lastModified: _d, ...payload } = r.data
        payload.participations = [{ id: 'local', index: 0, nom, pseudo, interviewer, valeursLoc: {}, locuteurRef: null }]
        await api.ecrireEntretien(id, payload); ids.push(id)
      }
      return ids
    })
    creerLocuteurFixture(join(dir, 'corpus'), 'Marie Dupont', ids.slice(0, 2).map((entretienId) => ({ entretienId, participationId: 'local' })))
    creerLocuteurFixture(join(dir, 'corpus'), 'Marie Dupont', [{ entretienId: ids[2], participationId: 'local' }])
    await ouvrirLocuteursCorpus(page)
    const panneau = page.locator('.locuteurs-corpus'), lignes = panneau.locator('.ligne-locuteur')
    await expect(lignes).toHaveCount(2)
    await expect(panneau).not.toContainText('Détails et vérifications')
    await lignes.filter({ has: page.getByText('2 sources', { exact: true }) }).getByRole('button', { name: 'Informations de Marie Dupont', exact: true }).click()
    const informations = page.getByRole('dialog', { name: 'Rôle et pseudonyme de Marie Dupont', exact: true })
    await expect(informations).toContainText('Pseudonyme : Alice')
    await expect(informations).toContainText('Pseudonyme : Lou')
    await page.keyboard.press('Escape')
    const avant = await page.evaluate(() => window.sonal.corpus.inventaireIdentitesLocuteurs())
    expect(avant.locuteurs).toHaveLength(2)
    await expect(lignes.getByRole('checkbox', { checked: true })).toHaveCount(0)
    await lignes.nth(0).getByRole('checkbox').check(); await lignes.nth(1).getByRole('checkbox').check()
    await panneau.getByRole('button', { name: 'C’est le même locuteur…', exact: true }).click()
    const reunir = page.getByRole('dialog', { name: 'Réunir les locuteurs sélectionnés' })
    await reunir.getByLabel('Nom commun', { exact: true }).fill('Marie Dupont')
    await reunir.getByRole('radio', { name: 'Conserver les noms actuels', exact: true }).check()
    await reunir.getByRole('button', { name: 'Réunir les locuteurs', exact: true }).click(); await expect(reunir).toHaveCount(0)
    const apres = await page.evaluate(() => window.sonal.corpus.inventaireIdentitesLocuteurs())
    expect(apres.locuteurs).toHaveLength(1)
    for (const titre of ['Source A', 'Source B', 'Cible']) {
      const a = apres.participations.find((p) => p.entretienTitre === titre)!, b = avant.participations.find((p) => p.entretienTitre === titre)!
      expect(a).toMatchObject({ pseudo: b.pseudo, interviewer: b.interviewer, valeursLoc: b.valeursLoc })
    }
    await panneau.getByRole('button', { name: 'Sources de Marie Dupont', exact: true }).click()
    const sources = page.getByRole('dialog', { name: 'Sources de Marie Dupont', exact: true })
    await expect(sources).toContainText('Source A'); await expect(sources).toContainText('Source B'); await expect(sources).toContainText('Cible')
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})
