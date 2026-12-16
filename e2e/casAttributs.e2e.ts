import { test, expect } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { entrerCorpus, lancer, ouvrirOrganisation } from './util'
import {
  casModalite,
  corpusFamille,
  familleCas,
  sourceFamille,
} from '../test/fixtures/casFamilles'
import type { EntretienFichier, Variable } from '../src/shared/format'

function variableTaille(): Variable {
  return {
    id: 'taille', lib: 'Taille de l’établissement', portee: "participation", priv: true,
    ordre: 1, vExport: 2,
    modalites: [
      { id: 'petit', lib: 'Moins de 10', mExport: 1 },
      { id: 'grand', lib: '10 à 100', mExport: 2 },
    ],
  }
}

function poserTailles(source: EntretienFichier, valeurs: Record<number, string>): EntretienFichier {
  for (const [index, valeur] of Object.entries(valeurs)) {
    const locuteur = source.participations.find((candidat) => candidat.index === Number(index))
    if (locuteur) locuteur.valeursLoc.taille = valeur
  }
  return source
}

test('attributs saisis et dérivés : confidentialité, suspension familiale et recalcul visible', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-attributs-cas-e2e-'))
  let app = await lancer(dir)
  try {
    let page = await app.firstWindow()
    await entrerCorpus(page)
    await app.close()

    const corpusFile = join(dir, 'corpus', 'corpus.crp')
    const entretienFile = (id: string) => join(dir, 'corpus', 'entretiens', `${id}.json`)
    const corpus = corpusFamille()
    corpus.variables.taille = variableTaille()
    const famille = familleCas()
    corpus.famillesCas = { f: famille }
    corpus.cas = {
      'cas-f-a': { ...casModalite('a', famille), nom: 'A' },
      'cas-f-b': { ...casModalite('b', famille), nom: 'B' },
    }
    corpus.attributsCas = {}
    const e1 = poserTailles(sourceFamille(), { 2: 'petit', 3: 'petit', 4: 'grand', 6: 'petit' })
    const e2 = poserTailles(sourceFamille(true), { 2: 'grand', 3: 'petit', 4: 'grand', 6: 'petit' })
    writeFileSync(corpusFile, JSON.stringify(corpus))
    writeFileSync(entretienFile('e1'), JSON.stringify(e1))
    writeFileSync(entretienFile('e2'), JSON.stringify(e2))

    app = await lancer(dir)
    page = await app.firstWindow()
    await entrerCorpus(page)
    await ouvrirOrganisation(page)
    const modale = page.locator('#contenu-cas-organisation')

    await modale.getByRole('button', { name: 'Gérer les attributs du corpus', exact: true }).click()
    const registre = page.locator('.modale-attributs')
    await expect(registre).toContainText('Aucun attribut pour le moment')
    await registre.getByRole('button', { name: 'Ajouter un attribut de cas' }).click()
    await expect(registre.getByLabel('Nom', { exact: false }).first()).toHaveValue('Nouvel attribut')
    await registre.locator('.nom-attribut').fill('Statut de suivi')
    await registre.locator('.nom-attribut').press('Enter')
    await expect(registre.locator('.liste-attributs li[data-nom="Statut de suivi"]')).toContainText('texte libre')

    // Avec des modalités, l'attribut propose une liste ; un libellé déjà présent n'est pas ajouté deux fois.
    await registre.getByRole('button', { name: 'Ajouter un attribut de cas' }).click()
    await expect(registre.locator('.nom-attribut')).toHaveValue('Nouvel attribut')
    await registre.locator('.nom-attribut').fill('Étape')
    await registre.locator('.nom-attribut').press('Enter')
    for (const modalite of ['En cours', 'en cours', 'Terminée']) {
      await registre.getByLabel('Ajouter une modalité').fill(modalite)
      await registre.getByLabel('Ajouter une modalité').press('Enter')
    }
    const etape = registre.locator('.liste-attributs li[data-nom="Étape"]')
    await expect(etape).toContainText('2 modalités')
    await registre.getByRole('button', { name: 'Privé', exact: true }).click()
    await expect(etape).toContainText('privé')

    // Un nom déjà pris est refusé et l'ancien revient.
    await registre.locator('.nom-attribut').fill('Statut de suivi')
    await registre.locator('.nom-attribut').press('Enter')
    await expect(registre.getByRole('alert')).toContainText('Un autre attribut porte déjà ce nom')
    await expect(registre.locator('.nom-attribut')).toHaveValue('Étape')

    await registre.getByRole('button', { name: 'Supprimer la modalité Terminée' }).click()
    await page.getByRole('dialog', { name: 'Supprimer la modalité « Terminée » ?' }).getByRole('button', { name: 'Supprimer', exact: true }).click()
    await expect(etape).toContainText('1 modalité')
    await registre.getByRole('button', { name: 'Fermer', exact: true }).click()
    await expect(registre).toHaveCount(0)

    await modale.getByRole('button', { name: 'Actions sur la famille' }).click()
    await modale.getByRole('button', { name: 'Attributs de la famille' }).click()
    const ficheFamille = page.locator('.modale-famille')
    await ficheFamille.locator('.liste-candidates').getByRole('button', { name: /Taille de l’établissement/ }).click()
    await expect(ficheFamille.locator('.table-valeurs')).toContainText('Moins de 10')
    await expect(ficheFamille.getByRole('button', { name: 'Privé', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await ficheFamille.getByRole('button', { name: 'Ajouter à la famille' }).click()
    await expect(ficheFamille.locator('.liste-calcules')).toContainText('Taille de l’établissement')
    await expect(ficheFamille.locator('.table-valeurs')).toContainText('Moins de 10')
    await expect(ficheFamille.locator('.table-valeurs')).toContainText('10 à 100')
    await ficheFamille.getByRole('button', { name: 'Fermer', exact: true }).click()

    await modale.locator('.carte-cas .ouvrir').filter({
      has: page.locator('b').filter({ hasText: /^A$/ }),
    }).click()
    const ficheCas = modale.locator('.fiche-cas')
    await expect(ficheCas.locator('.attributs-cas')).toContainText('Taille de l’établissement')
    await expect(ficheCas.locator('.attributs-cas')).toContainText('privé')
    await ficheCas.getByRole('button', { name: 'Ajouter un attribut' }).click()
    const saisie = ficheCas.getByRole('form', { name: 'Ajouter un attribut' })
    await saisie.getByLabel('Attribut', { exact: true }).selectOption({ label: 'Statut de suivi' })
    await saisie.getByLabel('Valeur').fill('À revoir')
    await saisie.getByRole('button', { name: 'Ajouter', exact: true }).click()
    await expect(saisie).toHaveCount(0)
    await expect(ficheCas.getByLabel('Statut de suivi')).toHaveValue('À revoir')
    const taille = ficheCas.locator('.attribut').filter({ hasText: 'Taille de l’établissement' })
    await expect(taille).toContainText('Moins de 10')

    // Un attribut utilisé ne se supprime pas ; son détail mène au cas concerné.
    await modale.getByRole('button', { name: 'Gérer les attributs du corpus', exact: true }).click()
    await registre.locator('.liste-attributs').getByRole('button', { name: /Statut de suivi/ }).click()
    await expect(registre.getByLabel('Ajouter une modalité')).toHaveCount(0)
    await registre.getByRole('button', { name: 'Supprimer cet attribut…' }).click()
    const refus = page.getByRole('dialog', { name: 'Supprimer l’attribut « Statut de suivi » ?' })
    await expect(refus).toContainText('Il est encore utilisé')
    await expect(refus.getByRole('button', { name: 'Supprimer', exact: true })).toHaveCount(0)
    await refus.getByRole('button', { name: 'Annuler' }).click()
    await registre.locator('.usages').getByRole('button', { name: 'A', exact: true }).click()
    await expect(registre).toHaveCount(0)
    await expect(modale.locator('.nom-cas')).toHaveText('A')

    const conflit = JSON.parse(readFileSync(entretienFile('e1'), 'utf8')) as EntretienFichier
    conflit.participations.find((locuteur) => locuteur.index === 3)!.valeursLoc.taille = 'grand'
    writeFileSync(entretienFile('e1'), JSON.stringify(conflit))
    await modale.getByRole('button', { name: /Actualiser/ }).click()
    await expect(taille).toContainText('Plusieurs valeurs différentes : aucune n’est retenue.')

    await modale.locator('.carte-cas .ouvrir').filter({
      has: page.locator('b').filter({ hasText: /^B$/ }),
    }).click()
    await expect(taille).toContainText('En attente')
    await expect(taille.locator('summary span')).toHaveText('—')

    conflit.participations.find((locuteur) => locuteur.index === 3)!.valeursLoc.taille = 'petit'
    writeFileSync(entretienFile('e1'), JSON.stringify(conflit))
    await modale.getByRole('button', { name: /Actualiser/ }).click()
    await expect(taille.locator('summary span')).toHaveText('10 à 100')
    await expect(taille).not.toContainText('En attente')

    const persiste = JSON.parse(readFileSync(corpusFile, 'utf8'))
    expect(Object.values(persiste.attributsCas).map((definition: any) => [definition.lib, definition.priv]))
      .toEqual(expect.arrayContaining([
        ['Statut de suivi', false],
        ['Étape', true],
        ['Taille de l’établissement', true],
      ]))
    expect(persiste.cas['cas-f-a'].valeursAttributsSaisis).toBeTruthy()
    expect(persiste.famillesCas.f.derivationsAttributs).toHaveLength(1)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
