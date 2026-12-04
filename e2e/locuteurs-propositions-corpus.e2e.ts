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
      const valeurs: Record<string, string>[] = [{}, {}]
      for (const lib of ['Âge', 'CSP', 'Donnée identique']) {
        const variable = await api.ajouterVariable(lib, 'participation')
        await api.ajouterModalite(variable.id, 'Première valeur')
        const resultat = await api.ajouterModalite(variable.id, 'Seconde valeur')
        const modalites = resultat.variables[variable.id].modalites
        valeurs[0][variable.id] = modalites[0].id
        valeurs[1][variable.id] = modalites[lib === 'Donnée identique' ? 0 : 1].id
      }
      for (const [titre, nom, pseudo, interviewer] of [['Source A', 'Marie Dupont', 'Alice', true], ['Source B', 'Mme Dupont', 'Lou', false], ['Cible', 'Marie Dupont', '', false]] as const) {
        const { id } = await api.creerEntretienVide(titre), r = await api.lireEntretien(id)
        if (!r.ok) throw new Error('Fixture absente')
        const { formatVersion: _v, lastModified: _d, ...payload } = r.data
        payload.participations = [{ id: 'local', index: 0, nom, pseudo, interviewer, valeursLoc: valeurs[ids.length % 2], locuteurRef: null }]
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
    await expect(page.getByRole('dialog', { name: 'Réunir les locuteurs sélectionnés', exact: true })).toHaveCount(0)
    const bilan = page.getByRole('dialog', { name: 'Locuteurs réunis', exact: true })
    await expect(bilan).toContainText('« Marie Dupont » de l’entretien « Source A »')
    await expect(bilan).toContainText('« Mme Dupont » de l’entretien « Source B »')
    await expect(bilan).toContainText('« Marie Dupont » de l’entretien « Cible »')
    await expect(bilan).toContainText('sont maintenant bien définis comme étant le même locuteur.')
    await expect(bilan).toContainText('Pour ce locuteur, il existe actuellement 2 pseudos différents : Alice et Lou.')
    await expect(bilan).toContainText('2 variables diffèrent : Âge et CSP.')
    await expect(bilan).not.toContainText('Donnée identique')
    await expect(bilan.locator('p')).toHaveCount(3)
    await expect(bilan.getByRole('button')).toHaveCount(1)
    await expect(bilan.locator('input, form')).toHaveCount(0)
    await expect(lignes).toHaveCount(1)
    await page.screenshot({ path: test.info().outputPath('reunion-meme-nom.png') })
    await bilan.getByRole('button', { name: 'Fermer', exact: true }).click()
    await expect(bilan).toHaveCount(0)
    await expect(panneau.getByRole('button', { name: 'Renommer…', exact: true })).toBeFocused()
    const apres = await page.evaluate(() => window.sonal.corpus.inventaireIdentitesLocuteurs())
    expect(apres.locuteurs).toHaveLength(1)
    for (const titre of ['Source A', 'Source B', 'Cible']) {
      const a = apres.participations.find((p) => p.entretienTitre === titre)!, b = avant.participations.find((p) => p.entretienTitre === titre)!
      expect(a).toMatchObject({ nom: b.nom, pseudo: b.pseudo, interviewer: b.interviewer, valeursLoc: b.valeursLoc })
    }
    await panneau.getByRole('button', { name: 'Sources de Marie Dupont', exact: true }).click()
    const sources = page.getByRole('dialog', { name: 'Sources de Marie Dupont', exact: true })
    await expect(sources).toContainText('Source A'); await expect(sources).toContainText('Source B'); await expect(sources).toContainText('Cible')
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})
