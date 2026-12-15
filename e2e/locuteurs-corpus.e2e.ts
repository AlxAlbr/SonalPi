import { test, expect } from '@playwright/test'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { entrerCorpus, lancer } from './util'
import { creerLocuteurFixture } from '../test/fixtures/identitesLocuteurs'

test('Locuteurs : liste unifiée, sélection multiple, interventions et retour au corpus sans écriture de consultation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-locuteurs-corpus-e2e-'))
  const app = await lancer(dir)
  try {
    const page = await app.firstWindow()
    await entrerCorpus(page)
    await page.evaluate(async () => {
      const api = window.sonal.corpus
      const inventaire = await api.inventaireIdentitesLocuteurs()
      const karine = inventaire.participations.find((l) => l.nom === 'Karine')!
      await api.ouvrirEntretienPourEdition(karine.entretienId)
      const identifie = await api.identifierParticipationAuNommage({ entretienId: karine.entretienId, participationId: karine.participationId, nom: 'Karine' })
      const personneId = identifie.participations.find((p) => p.id === karine.participationId)!.locuteurRef
      const enqueteur = inventaire.participations.find((l) => l.nom === 'Enquêteur')!
      await api.identifierParticipationAuNommage({ entretienId: enqueteur.entretienId, participationId: enqueteur.participationId, nom: enqueteur.nom })
      await api.fermerEntretien(karine.entretienId)
      for (const [titre, nom, lien] of [
        ['Deuxième entretien', 'Mme Dupont', personneId],
        ['Homonyme indépendant', 'Karine', null],
      ] as const) {
        const { id } = await api.creerEntretienVide(titre)
        const lecture = await api.lireEntretien(id)
        if (!lecture.ok) throw new Error('Lecture impossible')
        const { formatVersion: _version, lastModified: _date, ...payload } = lecture.data
        payload.participations = [{ id: `loc-${id}`, index: 0, nom, locuteurRef: lien, valeursLoc: {} }]
        payload.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', attrs: { loc: 0 }, content: [{ type: 'text', text: 'Une intervention dans cet entretien.' }] }] }
        await api.ecrireEntretien(id, payload)
        if (!lien) {
          await api.ouvrirEntretienPourEdition(id)
          await api.identifierParticipationAuNommage({ entretienId: id, participationId: `loc-${id}`, nom })
          await api.fermerEntretien(id)
        }
      }
    })
    const fichiers = [join(dir, 'corpus', 'corpus.crp'), ...readdirSync(join(dir, 'corpus', 'entretiens')).filter((f) => f.endsWith('.json')).map((f) => join(dir, 'corpus', 'entretiens', f))]
    const avant = fichiers.map((f) => readFileSync(f, 'utf8'))
    await page.locator('.onglets-corpus').getByRole('button', { name: 'Locuteurs', exact: true }).click()
    const panneau = page.locator('.locuteurs-corpus')
    const liste = panneau.getByRole('group', { name: 'Locuteurs', exact: true })
    const legende = panneau.getByRole('list', { name: 'Locuteurs sélectionnés', exact: true })
    await expect(legende).toHaveCount(0)
    await expect(panneau.locator('.entete-locuteurs button')).toHaveCount(0)
    await expect(panneau).not.toContainText('Cochez un ou plusieurs locuteurs pour retrouver leurs tours de parole dans les entretiens.')
    await expect(panneau).not.toContainText('Sélectionnez un locuteur pour mettre ses tours de parole en évidence.')
    await expect(panneau).not.toContainText('Les couleurs suivent le déroulement du texte, pas le temps audio exact.')
    await expect(liste.getByRole('checkbox')).toHaveCount(3)
    await expect(panneau.locator('.entretien-interventions')).toHaveCount(0)
    await expect(panneau).toContainText('Sélectionnez un ou plusieurs locuteurs dans la liste pour voir leurs interventions dans les entretiens.')
    const premiereCarte = panneau.locator('.entretien-interventions').first()
    const groupe = liste.locator('.ligne-locuteur').filter({ has: page.getByText('Karine', { exact: true }) }).first()
    const homonyme = liste.locator('.ligne-locuteur').filter({ has: page.getByText('Karine', { exact: true }) }).last()
    await groupe.click()
    await expect(legende).toContainText('Karine')
    const hautAvecSelection = (await premiereCarte.boundingBox())!.y
    await groupe.getByRole('checkbox').uncheck()
    await expect(legende).toHaveCount(0)
    await expect(panneau.locator('.entretien-interventions')).toHaveCount(0)
    await groupe.getByRole('checkbox').check()
    await expect(legende).toContainText('Karine')
    expect((await premiereCarte.boundingBox())!.y).toBeCloseTo(hautAvecSelection, 1)
    expect((await legende.boundingBox())!.y).toBeLessThan((await panneau.locator('.cartes-interventions').boundingBox())!.y)
    await expect(panneau.locator('.contenu-interventions .legende-locuteurs')).toBeVisible()
    const rangs = await panneau.locator('.actions-selection > button, .actions-selection .actions-correction > button').evaluateAll((boutons) => [...new Set(boutons.map((b) => Math.round(b.getBoundingClientRect().top)))])
    expect(rangs).toHaveLength(1)
    await expect(panneau.locator('.entretien-interventions')).toHaveCount(2)
    const masquer = panneau.getByRole('checkbox', { name: 'Masquer les entretiens qui ne correspondent pas', exact: true })
    await expect(masquer).toBeChecked()
    await expect(panneau.getByRole('radio')).toHaveCount(0)
    await masquer.uncheck()
    await expect(panneau.locator('.entretien-interventions')).toHaveCount(3)
    await expect(groupe.getByRole('checkbox')).toBeChecked()
    await masquer.check()
    await expect(panneau.locator('.entretien-interventions')).toHaveCount(2)
    await homonyme.click()
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(2)
    await homonyme.getByRole('checkbox').uncheck()
    await expect(groupe.getByRole('checkbox')).toBeChecked()
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(1)
    await homonyme.click()
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(2)
    await expect(panneau.locator('.entretien-interventions')).toHaveCount(3)
    await panneau.getByRole('button', { name: 'Statistiques', exact: true }).click()
    await expect(panneau.getByRole('region', { name: 'Statistiques de la sélection' })).toContainText('interventions')
    await panneau.getByRole('searchbox').fill('Mme Dupont')
    await panneau.getByRole('searchbox').press('Enter')
    await expect(liste.getByRole('checkbox')).toHaveCount(1)
    await expect(panneau.locator('.compteur-selection')).toContainText('2 sélectionnés, dont 1 masqué')
    await panneau.getByRole('searchbox').fill('Homonyme')
    await panneau.getByRole('searchbox').press('Enter')
    await expect(liste.getByRole('checkbox')).toHaveCount(2)
    await panneau.getByRole('button', { name: 'Effacer la recherche', exact: true }).click()
    await expect(liste.getByRole('checkbox')).toHaveCount(3)
    expect(fichiers.map((f) => readFileSync(f, 'utf8'))).toEqual(avant)
    await expect(panneau.locator('.entretien-interventions', { hasText: 'Deuxième entretien' }).locator('h3')).toContainText('(1 intervention)')
    await expect(panneau.getByRole('button', { name: /^Ouvrir Deuxième entretien$/ })).toHaveCount(0)
    await expect(panneau.getByRole('button', { name: /Intervention (précédente|suivante) dans Deuxième entretien/ })).toHaveCount(0)
    await page.screenshot({ path: test.info().outputPath('locuteurs-corpus.png') })
    await panneau.getByRole('button', { name: 'Ouvrir une intervention sélectionnée dans Deuxième entretien', exact: true }).click()
    await expect(page.locator('.entretien-ecran')).toBeVisible()
    await expect(page.locator('.tiptap')).toContainText('Une intervention dans cet entretien.')
    await page.locator('.fil .lien-nav', { hasText: 'Corpus' }).click()
    await expect(panneau).toBeVisible()
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(2)
    await expect(panneau.locator('.entretien-interventions')).toHaveCount(3)
    await expect(panneau.locator('.details-secondaires, .details-locuteurs')).toHaveCount(0)
    await groupe.getByRole('button', { name: 'Sources de Karine', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Sources de Karine', exact: true })).toContainText('Deuxième entretien')
    await page.keyboard.press('Escape')
    await expect(panneau.locator('.personnes-corpus')).toHaveCount(0)
    await expect(panneau.getByRole('group', { name: 'Locuteurs', exact: true })).toBeVisible()
    await expect(liste).toBeVisible()
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(2)
    await expect(panneau.getByRole('button', { name: 'Effacer la sélection', exact: true })).toHaveCount(0)
    await liste.getByRole('checkbox').first().press('Escape')
    await liste.locator('.ligne-locuteur').first().click()
    await liste.locator('.ligne-locuteur').last().click({ modifiers: ['Shift'] })
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(3)
    await liste.getByRole('checkbox').last().click({ modifiers: ['Shift'] })
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(3)
    await liste.getByRole('checkbox').last().focus()
    await page.keyboard.press('ArrowUp')
    await expect(liste.getByRole('checkbox').nth(1)).toBeFocused()
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(3)
    await page.keyboard.press('Space')
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(2)
    await panneau.getByRole('button', { name: 'Statistiques', exact: true }).click()
    const zoom = panneau.getByRole('slider', { name: 'Densité des entretiens et des locuteurs', exact: true })
    await zoom.press('End')
    const hauteurLocuteur = (await liste.locator('.ligne-locuteur').first().boundingBox())!.height
    const hauteurEntretien = (await panneau.locator('.entretien-interventions').first().boundingBox())!.height
    await zoom.press('Home')
    await expect(panneau.locator('.vue-locuteurs')).toHaveClass(/densite-tres-compact/)
    expect((await liste.locator('.ligne-locuteur').first().boundingBox())!.height).toBeLessThan(hauteurLocuteur / 2)
    expect((await panneau.locator('.entretien-interventions').first().boundingBox())!.height).toBeLessThan(hauteurEntretien / 2)
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(2)
    const canvas = panneau.locator('.entretien-interventions canvas').first()
    await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.height)).toBe(await canvas.evaluate((c) => Math.round(c.clientHeight * window.devicePixelRatio)))
    const carteCompacte = panneau.locator('.entretien-interventions').first()
    const titreCompact = carteCompacte.getByRole('heading')
    await expect(titreCompact).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(titreCompact).toHaveCSS('opacity', '1')
    await expect(carteCompacte.locator('.compte-interventions')).toBeVisible()
    await expect(carteCompacte.locator('.compte-interventions')).toHaveText('(1)')
    await expect(carteCompacte.locator('.compte-interventions')).toHaveCSS('font-weight', '400')
    await page.screenshot({ path: test.info().outputPath('locuteurs-tres-compact.png') })
    await carteCompacte.hover()
    await expect(titreCompact).toHaveCSS('opacity', '0')
    await page.screenshot({ path: test.info().outputPath('locuteurs-titre-survol.png') })
    await zoom.hover()
    await expect(titreCompact).toHaveCSS('opacity', '1')
    await carteCompacte.getByRole('button').focus()
    await expect(titreCompact).toHaveCSS('opacity', '0')
    await zoom.focus()
    await expect(titreCompact).toHaveCSS('opacity', '1')
    await expect.poll(() => page.evaluate(() => window.sonal.profil.zoomEntretiens())).toBe(0)
    await masquer.uncheck()
    await panneau.getByRole('button', { name: 'Ouvrir une intervention sélectionnée dans Homonyme indépendant', exact: true }).click({ position: { x: 14, y: 8 } })
    await expect(page.locator('.entretien-ecran')).toBeVisible()
    await page.locator('.fil .lien-nav', { hasText: 'Corpus' }).click()
    await expect(panneau.locator('.vue-locuteurs')).toHaveClass(/densite-tres-compact/)
    await expect(masquer).not.toBeChecked()
    await expect(panneau.locator('.entretien-interventions')).toHaveCount(3)
    await expect(liste.getByRole('checkbox', { checked: true })).toHaveCount(2)
    let hauteurOndePrecedente = 0
    for (const valeur of [0, 0.25, 0.49, 0.5, 0.51, 0.75, 1, 1.25, 1.49, 1.5, 1.51, 1.75, 2]) {
      await zoom.evaluate((element: HTMLInputElement, valeur) => {
        element.value = String(valeur)
        element.dispatchEvent(new Event('input', { bubbles: true }))
        element.dispatchEvent(new Event('change', { bubbles: true }))
      }, valeur)
      const carte = panneau.locator('.entretien-interventions').first()
      await expect(carte.locator('.compte-interventions')).toBeVisible()
      await expect(carte.locator('.compte-interventions')).toHaveCSS('font-weight', '400')
      await expect(carte.locator('.compte-interventions')).toHaveText(valeur < .5 ? '(1)' : '(1 intervention)')
      const cadre = (await carte.boundingBox())!
      const onde = (await carte.locator('.spectro-cadre').boundingBox())!
      expect(onde.width).toBeGreaterThan(cadre.width * .9)
      expect(onde.height).toBeGreaterThanOrEqual(18)
      expect(onde.height).toBeGreaterThanOrEqual(hauteurOndePrecedente)
      hauteurOndePrecedente = onde.height
      if (valeur >= .5) {
        const titre = (await carte.getByRole('heading').boundingBox())!
        expect(titre.y + titre.height).toBeLessThanOrEqual(onde.y)
      }
      if (valeur === .5) await page.screenshot({ path: test.info().outputPath('locuteurs-deux-lignes.png') })
      if (valeur === 1) {
        await expect(panneau.locator('.vue-locuteurs')).toHaveClass(/densite-compact/)
        await page.screenshot({ path: test.info().outputPath('locuteurs-compact.png') })
      }
    }
    await zoom.press('End')
    await expect(panneau.locator('.vue-locuteurs')).toHaveClass(/densite-aere/)
    const separateur = panneau.getByRole('separator')
    const largeur = Number(await separateur.getAttribute('aria-valuenow'))
    await separateur.focus(); await separateur.press('ArrowRight')
    await expect(separateur).toHaveAttribute('aria-valuenow', String(largeur + 20))
    await page.setViewportSize({ width: 650, height: 850 })
    await expect(panneau.locator('.vue-locuteurs')).toHaveCSS('grid-template-columns', /^\d+(?:\.\d+)?px$/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('la liste suit l’ordre des entretiens plutôt que l’alphabet des locuteurs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-locuteurs-ordre-')), app = await lancer(dir)
  try {
    const page = await app.firstWindow(); await entrerCorpus(page)
    const ids = await page.evaluate(async () => {
      const api = window.sonal.corpus, ids: string[] = []
      for (const [titre, nom] of [['Source Z', 'Zoé'], ['Source A', 'Alice']]) {
        const { id } = await api.creerEntretienVide(titre), lecture = await api.lireEntretien(id)
        if (!lecture.ok) throw new Error('Fixture absente')
        const { formatVersion: _v, lastModified: _d, ...payload } = lecture.data
        payload.participations = [{ id: 'local', index: 0, nom, locuteurRef: null, valeursLoc: {} }]
        await api.ecrireEntretien(id, payload); ids.push(id)
      }
      return ids
    })
    creerLocuteurFixture(join(dir, 'corpus'), 'Zoé', [{ entretienId: ids[0], participationId: 'local' }])
    creerLocuteurFixture(join(dir, 'corpus'), 'Alice', [{ entretienId: ids[1], participationId: 'local' }])
    await page.locator('.onglets-corpus').getByRole('button', { name: 'Locuteurs', exact: true }).click()
    const panneau = page.locator('.locuteurs-corpus'), noms = panneau.locator('.ligne-locuteur strong')
    await expect(noms).toHaveText(['Zoé', 'Alice'])
    await page.evaluate(() => window.sonal.corpus.trierEntretiens('alpha'))
    await panneau.getByRole('button', { name: 'Actualiser', exact: true }).click()
    await expect(noms).toHaveText(['Alice', 'Zoé'])
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }) }
})
