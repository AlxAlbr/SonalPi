import { test, expect } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ajouterParModale, entrerCorpus, lancer, retourCorpus } from './util'

test('choisir une occurrence déplie le transcript sous son entretien, avec le passage surligné', async () => {
  const app = await lancer(mkdtempSync(join(tmpdir(), 'sonal-recherche-corpus-')))
  try {
    const page = await app.firstWindow()
    await entrerCorpus(page)
    await page.getByRole('button', { name: 'Rechercher dans tous les entretiens' }).click()
    await page.getByLabel('Rechercher dans le corpus').fill('Lyon')
    await page.getByLabel('Rechercher dans le corpus').press('Enter')
    await expect(page.locator('.occ-rech-btn').first()).toBeVisible()

    // Depuis le panneau de gauche : le transcript suit la carte, l'entretien reste fermé.
    await page.locator('.occ-rech-btn').first().click()
    const transcript = page.locator('.transcript-ent')
    await expect(transcript).toBeVisible()
    await expect(page.locator('.entretien-ecran')).toBeHidden()
    await expect(transcript.locator('mark.courante')).toHaveText('Lyon')
    await expect(page.locator('.carte-ent + .transcript-ent')).toHaveCount(1)
    await expect(page.locator('.occ-rech-btn.actif')).toHaveCount(1)
    await expect(page.locator('.occ-marqueur.courant')).toHaveCount(1)

    // Depuis une barre du mur d'ondes : même transcript, même occurrence.
    await page.getByRole('button', { name: 'Replier le transcript' }).click()
    await expect(transcript).toHaveCount(0)
    await page.locator('.occ-marqueur').first().click()
    await expect(transcript.locator('mark.courante')).toHaveText('Lyon')

    // Fermer la recherche replie le transcript et retire les marqueurs.
    await page.getByRole('button', { name: 'Fermer la recherche' }).click()
    await expect(transcript).toHaveCount(0)
    await expect(page.locator('.occ-marqueur')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('les flèches parcourent les occurrences d’un entretien, ou de tout le corpus', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-recherche-fleches-'))
  const srt = join(dir, 'village.srt')
  const heure = (s: number) => `00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')},000`
  writeFileSync(srt, Array.from({ length: 60 }, (_, i) =>
    `${i + 1}\n${heure(i * 2)} --> ${heure(i * 2 + 2)}\nPhrase ${i}${i % 5 ? '' : ' sur la famille'} au village.\n`).join('\n'))
  const app = await lancer(dir)
  try {
    const page = await app.firstWindow()
    await entrerCorpus(page)
    await app.evaluate(({ dialog }, chemin) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chemin] })
    }, srt)
    await ajouterParModale(page, ['texte'])
    await expect(page.locator('.editeur')).toContainText('Phrase 0')
    await retourCorpus(page)

    await page.getByRole('button', { name: 'Rechercher dans tous les entretiens' }).click()
    await page.getByLabel('Rechercher dans le corpus').fill('famille')
    await page.getByLabel('Rechercher dans le corpus').press('Enter')
    const corpus = page.getByRole('group', { name: 'Occurrences du corpus' })
    const compteCorpus = corpus.locator('.compte')
    const suivante = corpus.getByRole('button', { name: 'Occurrence suivante dans le corpus' })
    const precedente = corpus.getByRole('button', { name: 'Occurrence précédente dans le corpus' })
    const transcript = page.locator('.transcript-ent')
    const compteEntretien = transcript.locator('.compte')
    const courante = transcript.locator('mark.courante')
    await expect(compteCorpus).toHaveText('–/13')

    // D'un entretien au suivant, puis retour : le passage choisi est toujours à l'écran.
    await suivante.click()
    await expect(compteCorpus).toHaveText('1/13')
    await expect(compteEntretien).toHaveText('1/1')
    await suivante.click()
    await expect(compteCorpus).toHaveText('2/13')
    await expect(compteEntretien).toHaveText('1/12')
    await precedente.click()
    await expect(compteEntretien).toHaveText('1/1')
    await expect(courante).toBeInViewport()

    // Avant la première vient la dernière ; les deux listes suivent, les flèches ne bougent pas.
    const place = await suivante.boundingBox()
    await precedente.click()
    await expect(compteCorpus).toHaveText('13/13')
    await expect(compteEntretien).toHaveText('12/12')
    await expect(courante).toBeInViewport()
    await expect(page.locator('.occ-rech-btn.actif')).toBeInViewport()
    expect(await suivante.boundingBox()).toEqual(place)
    if (process.env.SONAL_CAPTURES) {
      await page.waitForTimeout(600)
      await page.screenshot({ path: join(process.env.SONAL_CAPTURES, 'fleches.png') })
    }

    // Les flèches du transcript restent dans l'entretien.
    await transcript.getByRole('button', { name: 'Occurrence suivante dans cet entretien' }).click()
    await expect(compteEntretien).toHaveText('1/12')
    await expect(compteCorpus).toHaveText('2/13')

    // Elles parcourent aussi la vue Extraits.
    await page.getByRole('button', { name: 'Extraits', exact: true }).click()
    await precedente.click()
    await precedente.click()
    await expect(page.locator('.extraits-recherche .extrait.selection')).toBeInViewport()
    await expect(page.locator('.extraits-recherche .extrait').last()).toHaveClass(/selection/)
    if (process.env.SONAL_CAPTURES) await page.screenshot({ path: join(process.env.SONAL_CAPTURES, 'fleches-extraits.png') })
  } finally {
    await app.close()
  }
})
