import { test, expect } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { creerLocuteurFixture } from '../test/fixtures/identitesLocuteurs'
import { entrerCorpus, lancer, ouvrirAnalyse, ouvrirLocuteursCorpus, ouvrirOrganisation } from './util'

test('Locuteurs, Cas, Synthèse et Lexico partagent les mêmes noms sans réécrire les fichiers', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-noms-affiches-')), app = await lancer(dir)
  try {
    const page = await app.firstWindow(); await entrerCorpus(page)
    const ids = await page.evaluate(async () => {
      const api = window.sonal.corpus, ids: string[] = []
      for (const titre of ['Source A', 'Source B']) {
        const { id } = await api.creerEntretienVide(titre)
        const lecture = await api.lireEntretien(id)
        if (!lecture.ok) throw new Error('Fixture absente')
        const { formatVersion: _v, lastModified: _d, ...payload } = lecture.data
        payload.participations = [
          ...(ids.length === 0 ? [{ id: 'solo', index: 0, nom: 'Fatima', locuteurRef: null, valeursLoc: {} }] : []),
          { id: 'partage', index: 1, nom: 'Marie', locuteurRef: null, valeursLoc: {} },
        ]
        payload.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', attrs: { loc: 1 }, content: [{ type: 'text', text: 'Paroles conservées.' }] }] }
        await api.ecrireEntretien(id, payload); ids.push(id)
      }
      return ids
    })
    const corpusDir = join(dir, 'corpus')
    const solo = creerLocuteurFixture(corpusDir, 'Ancien nom isolé', [{ entretienId: ids[0], participationId: 'solo' }])
    const partage = creerLocuteurFixture(corpusDir, 'Nom commun choisi', ids.map((entretienId) => ({ entretienId, participationId: 'partage' })))
    const fichiers = [join(corpusDir, 'corpus.crp'), ...ids.map((id) => join(corpusDir, 'entretiens', `${id}.json`))]
    const avant = fichiers.map((f) => readFileSync(f, 'utf8'))

    await ouvrirLocuteursCorpus(page)
    const liste = page.locator('.locuteurs-corpus .liste-locuteurs')
    await expect(liste.getByRole('checkbox', { name: 'Fatima', exact: true })).toBeVisible()
    await expect(liste.getByRole('checkbox', { name: 'Nom commun choisi', exact: true })).toBeVisible()
    await expect(liste.getByRole('checkbox', { name: 'Marie', exact: true })).toHaveCount(0)
    await liste.getByRole('checkbox', { name: 'Nom commun choisi', exact: true }).check()
    await page.locator('.locuteurs-corpus').getByRole('button', { name: 'Renommer…', exact: true }).click()
    const renommage = page.getByRole('dialog', { name: 'Renommer ce locuteur', exact: true })
    await expect(renommage.getByLabel('Nouveau nom')).toHaveValue('Nom commun choisi')
    await renommage.getByRole('button', { name: 'Annuler', exact: true }).click()

    await ouvrirOrganisation(page, 'cas')
    const cas = page.locator('.cas-corpus')
    await cas.getByRole('button', { name: 'Nouveau cas', exact: true }).click()
    const personnes = cas.getByRole('combobox', { name: 'Personne *', exact: true })
    await expect(personnes.locator(`option[value="${solo}"]`)).toHaveText('Fatima')
    await expect(personnes.locator(`option[value="${partage}"]`)).toHaveText('Nom commun choisi')
    await personnes.selectOption(solo)
    await expect(cas.getByLabel('Nom du cas *', { exact: true })).toHaveValue('Fatima')
    await cas.getByRole('button', { name: 'Annuler', exact: true }).first().click()
    await cas.getByRole('button', { name: 'Nouveau cas', exact: true }).click()
    await cas.getByRole('radio', { name: 'Plusieurs personnes', exact: true }).check()
    await cas.locator(`[data-tour="source-cas-${solo}"]`).check()
    await cas.locator(`[data-tour="source-cas-${partage}"]`).check()
    await cas.getByRole('button', { name: 'Prévisualiser les cas', exact: true }).click()
    await expect(cas.getByLabel('Nom du cas 1', { exact: true })).toHaveValue('Fatima')
    await expect(cas.getByLabel('Nom du cas 2', { exact: true })).toHaveValue('Nom commun choisi')
    await cas.getByRole('button', { name: 'Annuler', exact: true }).first().click()

    await ouvrirAnalyse(page, 'synthese')
    const synthese = page.locator('.cote-synthese')
    await synthese.getByRole('checkbox', { name: 'Famille', exact: true }).check()
    await synthese.locator('[data-tour="section-locuteurs-synthese"]').click()
    await expect(synthese.getByRole('checkbox', { name: 'Fatima', exact: true })).toBeVisible()
    await expect(synthese.getByRole('checkbox', { name: 'Nom commun choisi', exact: true })).toBeVisible()
    await expect(synthese.getByRole('checkbox', { name: 'Marie', exact: true })).toHaveCount(0)

    await ouvrirAnalyse(page, 'lexico')
    const lexico = page.locator('.cote-lexico')
    await lexico.locator('[data-tour="section-locuteurs-lexico"]').click()
    await expect(lexico.getByRole('checkbox', { name: 'Fatima', exact: true })).toBeVisible()
    await expect(lexico.getByRole('checkbox', { name: 'Nom commun choisi', exact: true })).toBeVisible()
    await expect(lexico.getByRole('checkbox', { name: 'Marie', exact: true })).toHaveCount(0)
    expect(fichiers.map((f) => readFileSync(f, 'utf8'))).toEqual(avant)
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})
