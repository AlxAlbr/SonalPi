import { test, expect } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { entrerCorpus, lancer, ouvrirOrganisation } from './util'
import { corpusFamille, sourceFamille, dateFamille } from '../test/fixtures/casFamilles'

for (const portee of ['participation', 'entretien'] as const) {
  test(`famille de variable ${portee} : aperçu, opt-in, complément explicite, réouverture et dissolution`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sonal-familles-e2e-'))
    let app = await lancer(dir)
    try {
      let page = await app.firstWindow()
      await entrerCorpus(page)
      await app.close()
      const fichier = join(dir, 'corpus', 'corpus.crp')
      const corpus = corpusFamille(portee)
      writeFileSync(fichier, JSON.stringify(corpus))
      for (const id of ['e1', 'e2']) writeFileSync(join(dir, 'corpus', 'entretiens', `${id}.json`), JSON.stringify(sourceFamille(id === 'e2')))
      app = await lancer(dir)
      page = await app.firstWindow()
      await entrerCorpus(page)
      await ouvrirOrganisation(page)
      let modale = page.locator('#contenu-cas-organisation')
      const avant = readFileSync(fichier, 'utf8')
      await modale.getByRole('button', { name: 'Nouveau cas' }).click()
      await modale.getByRole('button', { name: 'Des groupes à comparer' }).click()
      await modale.getByRole('radio', { name: 'Établissement', exact: true }).check()
      await expect(modale.locator('.prevu')).toHaveCount(3)
      await expect(modale.locator('.prevu').nth(2).getByRole('checkbox')).not.toBeChecked()
      if (portee === "participation") {
        await expect(modale.locator('.creation-cas')).toContainText('2 personnes sans valeur')
      }
      await modale.getByRole('button', { name: 'Annuler', exact: true }).click()
      expect(readFileSync(fichier, 'utf8')).toBe(avant)
      await modale.getByRole('button', { name: 'Nouveau cas' }).click()
      await modale.getByRole('button', { name: 'Des groupes à comparer' }).click()
      await modale.getByRole('radio', { name: 'Établissement', exact: true }).check()
      await modale.getByRole('button', { name: 'Créer les 2 cas', exact: true }).click()
      await expect(modale.locator('.carte-cas')).toHaveCount(2)
      await modale.locator('.carte-cas .ouvrir').filter({ has: page.locator('b').filter({ hasText: /^A$/ }) }).click()
      const textes = modale.locator('.passage-cas blockquote')
      if (portee === "participation") {
        await expect(textes).toHaveCount(3)
        await expect(modale.locator('.feuille')).not.toContainText('Question')
        await expect(modale.getByLabel('Origine des passages')).toContainText('Toutes les paroles des personnes dont « Établissement » vaut « A »')
      } else {
        await expect(textes).toHaveCount(1)
        await expect(textes).toContainText('Question')
        await expect(textes).toContainText('Sans locuteur')
      }
      const cree = JSON.parse(readFileSync(fichier, 'utf8'))
      const familleId = Object.keys(cree.famillesCas)[0]
      expect(Object.values(cree.cas).every((cas: any) => cas.familleId === familleId)).toBe(true)
      expect(Object.values(cree.cas).every((cas: any) => cas.rattachements.length === 0)).toBe(true)
      const casA: any = Object.values(cree.cas).find((cas: any) => cas.nom === 'A')
      await page.evaluate(async ({ casId, date }) => {
        await (window as any).sonal.corpus.casCommander({ type: 'ajouter-rattachements', casIds: [casId],
          rattachement: { id: 'manuel-famille', source: { entretienId: 'e1', repereId: 'r' }, provenance: 'manuel', creeLe: date } })
      }, { casId: casA.id, date: dateFamille })
      await app.close()
      const etendu = JSON.parse(readFileSync(fichier, 'utf8'))
      etendu.variables.v.modalites.push({ id: 'd', lib: 'D', mExport: 4 })
      etendu.variables.v.modalites[0].lib = 'A renommée'
      writeFileSync(fichier, JSON.stringify(etendu))
      app = await lancer(dir)
      page = await app.firstWindow()
      await entrerCorpus(page)
      await ouvrirOrganisation(page)
      modale = page.locator('#contenu-cas-organisation')
      await expect(modale.locator('.carte-cas')).toHaveCount(2)
      await modale.locator('.carte-cas .ouvrir').filter({ has: page.locator('b').filter({ hasText: /^A$/ }) }).click()
      await modale.getByLabel('Passages affichés').selectOption('manuels')
      await expect(modale.locator('.passage-cas blockquote')).toHaveCount(1)
      await expect(modale.locator('.passage-cas blockquote')).toContainText('Question')
      expect(JSON.parse(readFileSync(fichier, 'utf8')).cas[casA.id].nom).toBe('A')
      await modale.getByRole('button', { name: 'Actions sur la famille' }).click()
      await modale.getByRole('button', { name: 'Ajouter les cas manquants' }).click()
      // Seules les valeurs qui n'ont pas encore leur cas sont proposées.
      await expect(modale.locator('.prevu')).toHaveCount(2)
      await modale.locator('.prevu').nth(0).getByRole('checkbox').check()
      await modale.locator('.prevu').nth(1).getByRole('checkbox').check()
      await modale.getByRole('button', { name: 'Créer les 2 cas', exact: true }).click()
      await expect(modale.locator('.carte-cas')).toHaveCount(4)
      expect(JSON.parse(readFileSync(fichier, 'utf8')).cas[casA.id].rattachements).toHaveLength(1)
      page.once('dialog', (dialog) => dialog.accept())
      await modale.getByRole('button', { name: 'Actions sur la famille' }).click()
      await modale.getByRole('button', { name: 'Dégrouper, garder les cas…' }).click()
      await expect(modale.locator('.famille')).toHaveCount(0)
      await expect(modale.locator('.carte-cas')).toHaveCount(4)
      const dissous = JSON.parse(readFileSync(fichier, 'utf8'))
      expect(dissous.famillesCas).toEqual({})
      expect(Object.values(dissous.cas).every((cas: any) => !cas.familleId && cas.regles[0].type === 'modalite')).toBe(true)
      expect(dissous.cas[casA.id].rattachements).toHaveLength(1)
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
}
