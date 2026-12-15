import { test, expect } from '@playwright/test'
import { creerLocuteurFixture } from '../test/fixtures/identitesLocuteurs'
import { ouvrir } from './util'

test('un nom proche est proposé par une question directe', async () => {
  const { app, page } = await ouvrir('sonal-personnes-proche-')
  try {
    await page.evaluate(async () => {
      const api = (window as any).sonal.corpus
      const { id } = await api.creerEntretienVide('Source Maria')
      const { data } = await api.lireEntretien(id)
      const { formatVersion, lastModified, ...payload } = data
      payload.participations = [{ id: 'maria-source', index: 0, nom: 'Maria Dupont', interviewer: false, valeursLoc: {}, locuteurRef: null }]
      await api.ecrireEntretien(id, payload)
    })
    await page.locator('.onglets button[data-onglet="locuteurs"]').click()
    await page.getByRole('button', { name: 'Modifier les locuteurs', exact: true }).click()
    const nom = page.locator('.nom-loc').first()
    await nom.fill('Marie Dupont')
    await nom.press('Tab')
    const dialogue = page.getByRole('dialog', { name: 'Est-ce le même locuteur ?' })
    await expect(dialogue).toContainText('« Marie Dupont » de cet entretien est-il le même locuteur que « Maria Dupont » de l’entretien « Source Maria » ?')
    await expect(dialogue.getByRole('radio')).toHaveCount(0)
    await dialogue.getByRole('button', { name: 'Plus tard' }).click()
    await expect(dialogue).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('une identité déjà rapprochée est présentée sur une seule ligne avec ses entretiens', async () => {
  const { app, page } = await ouvrir('sonal-personnes-identite-groupee-')
  try {
    const ids = await page.evaluate(async () => {
      const api = (window as any).sonal.corpus
      const ids: string[] = []
      for (const titre of ['Source A', 'Source B']) {
        const { id } = await api.creerEntretienVide(titre)
        ids.push(id)
        const { data } = await api.lireEntretien(id)
        const { formatVersion, lastModified, ...payload } = data
        payload.participations = [{ id: `marie-${id}`, index: 0, nom: 'Marie Dupont', valeursLoc: {}, locuteurRef: null }]
        await api.ecrireEntretien(id, payload)
      }
      return ids
    })
    creerLocuteurFixture((await page.evaluate(() => window.sonal.corpus.dossierCourant())).dir, 'Marie Dupont', ids.map((id) => ({ entretienId: id, participationId: `marie-${id}` })))
    await page.locator('.onglets button[data-onglet="locuteurs"]').click()
    await page.getByRole('button', { name: 'Modifier les locuteurs', exact: true }).click()
    const nom = page.locator('.nom-loc').first()
    await nom.fill('Marie Dupont')
    await nom.press('Tab')
    const dialogue = page.getByRole('dialog', { name: 'Est-ce le même locuteur ?' })
    await expect(dialogue).toContainText('est-il le même locuteur que « Marie Dupont » des entretiens « Source A » et « Source B » ?')
    await expect(dialogue.getByRole('radio')).toHaveCount(0)
    await expect(dialogue).toContainText('Reprendre aussi son pseudo et son rôle (aucun pseudo, rôle à préciser)')
    await expect(dialogue.getByRole('group', { name: /Ils diffèrent selon l’entretien/ })).toHaveCount(0)
    await expect(dialogue.getByRole('button', { name: 'Oui, c’est le même', exact: true })).toBeEnabled()
    await dialogue.getByRole('button', { name: 'Plus tard' }).click()
  } finally {
    await app.close()
  }
})

test('une référence de locuteur absente est diagnostiquée dans l’éditeur', async () => {
  const { app, page } = await ouvrir('sonal-personnes-reference-absente-')
  try {
    // Retour au corpus par le fil d'Ariane (pas de bouton « ← Corpus » dans la barre).
  await page.locator('.fil .lien-nav', { hasText: 'Corpus' }).click()
    await page.evaluate(async () => {
      const api = (window as any).sonal.corpus
      const corpus = await api.ouvrir()
      const id = Object.keys(corpus.membership)[0]
      const { data } = await api.ouvrirEntretienPourEdition(id)
      const { formatVersion, lastModified, ...payload } = data
      payload.participations[0].locuteurRef = 'pers-absente'
      await api.ecrireEntretien(id, payload)
      await api.fermerEntretien(id)
    })
    const carte = page.locator('.carte-ent', { hasText: 'Entretien Karine' })
    await carte.locator('.crayon').click()
    await page.locator('.onglets button[data-onglet="locuteurs"]').click()
    await page.getByRole('button', { name: 'Modifier les locuteurs', exact: true }).click()
    await expect(page.locator('.reference-personne-absente').first()).toContainText('Ce locuteur n’est pas encore disponible dans le corpus.')
    await expect(page.locator('.reference-personne-absente').first().getByRole('button', { name: 'Enregistrer ce locuteur…' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('deux renommages immédiats ne créent que le locuteur du nom final', async () => {
  const { app, page } = await ouvrir('sonal-personnes-renommage-rapide-')
  try {
    await page.locator('.onglets button[data-onglet="locuteurs"]').click()
    await page.getByRole('button', { name: 'Modifier les locuteurs', exact: true }).click()
    const nom = page.locator('.nom-loc').first()
    await nom.evaluate((element) => {
      const input = element as HTMLInputElement
      input.value = 'Marie Rapide'
      input.dispatchEvent(new Event('change', { bubbles: true }))
      input.value = 'Paul Final'
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect.poll(async () => (await page.evaluate(() => window.sonal.corpus.inventaireIdentitesLocuteurs())).locuteurs.map((p) => p.nom)).toEqual(['Paul Final'])
    await page.getByRole('button', { name: 'Fermer la gestion des locuteurs' }).click()
    // Retour au corpus par le fil d'Ariane (pas de bouton « ← Corpus » dans la barre).
  await page.locator('.fil .lien-nav', { hasText: 'Corpus' }).click()
    const vue = await page.evaluate(async () => (window as any).sonal.corpus.inventaireIdentitesLocuteurs())
    expect(vue.locuteurs.map((personne: any) => personne.nom)).toEqual(['Paul Final'])
    expect(vue.participations.find((locuteur: any) => locuteur.nom === 'Paul Final')?.locuteurRef)
      .toBe(vue.locuteurs[0].id)
  } finally {
    await app.close()
  }
})

test('le nommage propose une identité, lie sans écraser la session, puis renomme dans cet entretien seulement', async () => {
  const { app, page } = await ouvrir('sonal-personnes-dialogue-')
  try {
    await page.evaluate(async () => {
      const api = (window as any).sonal.corpus
      const { id } = await api.creerEntretienVide('Source Marie')
      const { data } = await api.lireEntretien(id)
      const { formatVersion, lastModified, ...payload } = data
      payload.participations = [{ id: 'marie-source', index: 0, nom: 'Marie Dupont', pseudo: 'Alice', interviewer: true, valeursLoc: {}, locuteurRef: null }]
      await api.ecrireEntretien(id, payload)
    })
    await page.locator('.onglets button[data-onglet="locuteurs"]').click()
    await page.getByRole('button', { name: 'Modifier les locuteurs', exact: true }).click()
    const nom = page.locator('.nom-loc').first()
    await nom.fill('Marie Dupont')
    await nom.press('Tab')
    const dialogue = page.getByRole('dialog', { name: 'Est-ce le même locuteur ?' })
    await expect(dialogue).toBeVisible()
    await expect(dialogue.getByRole('button', { name: 'Plus tard' })).toBeFocused()
    await expect(dialogue.getByRole('checkbox', { name: /Reprendre aussi son pseudo et son rôle/ })).toBeChecked()
    await dialogue.getByRole('button', { name: 'Oui, c’est le même', exact: true }).click()
    await expect(dialogue).toHaveCount(0)
    // Le nouveau nom ne concerne que cet entretien : aucune fenêtre ne s'ouvre.
    await nom.fill('Mme Dupont')
    await nom.press('Enter')
    await expect(page.getByRole('dialog', { name: 'Est-ce le même locuteur ?' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Fermer la gestion des locuteurs' }).click()
    // Retour au corpus par le fil d'Ariane (pas de bouton « ← Corpus » dans la barre).
  await page.locator('.fil .lien-nav', { hasText: 'Corpus' }).click()
    const vue = await page.evaluate(async () => (window as any).sonal.corpus.inventaireIdentitesLocuteurs())
    const source = vue.participations.find((l: any) => l.participationId === 'marie-source')
    const cible = vue.participations.find((l: any) => l.entretienId === 'e1' && l.nom === 'Mme Dupont')
    expect(source.nom).toBe('Marie Dupont')
    expect(cible.locuteurRef).toBeTruthy()
    expect(cible.locuteurRef).toBe(source.locuteurRef)
    expect(cible.pseudo).toBe('Alice')
    expect(cible.pseudoEtat).toBe('confirme')
    expect(cible.interviewer).toBe(true)
    expect(vue.locuteurs).toHaveLength(1)
  } finally { await app.close() }
})
