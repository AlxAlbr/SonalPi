import { test, expect, type ElectronApplication } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createReadStream, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { lancer, entrerCorpus, ouvrirEntretienParTitre, retourCorpus } from './util'

/**
 *  Transcription automatique proposée à l'ajout d'un entretien audio seul.
 *  Le second scénario utilise un vrai Transcrimoi, désigné par TRANSCRIMOI_CLI,
 *  et un audio court désigné par TRANSCRIMOI_AUDIO.
 *  Le dernier installe l'archive Windows désignée par TRANSCRIMOI_ARCHIVE, servie en local.
 */

/** Les dialogues natifs rendent, dans l'ordre, les fichiers donnés. */
async function stubDialogues(app: ElectronApplication, fichiers: string[]): Promise<void> {
  await app.evaluate(({ dialog }, liste) => {
    let i = 0
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [liste[Math.min(i++, liste.length - 1)]] })
  }, fichiers)
}

/** WAV muet d'une seconde, suffisant pour l'ajout d'un entretien. */
function ecrireWav(chemin: string): void {
  const n = 8000
  const buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + n * 2, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(8000, 24)
  buf.writeUInt32LE(16000, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(n * 2, 40)
  writeFileSync(chemin, buf)
}

test('sans Transcrimoi, la transcription est proposée avec son installation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-transcription-'))
  const wav = join(dir, 'retour-terrain.wav')
  ecrireWav(wav)
  const app = await lancer(dir)
  const page = await app.firstWindow()
  await entrerCorpus(page)
  await stubDialogues(app, [wav])

  await page.locator('.ajout-ent').click()
  await expect(page.locator('.bloc-transcription')).toHaveCount(0)
  await page.locator('.zone-audio').click()
  const choix = page.getByLabel('Transcrire automatiquement cet audio')
  await expect(choix).toBeVisible()
  await expect(choix).not.toBeChecked()

  await choix.check()
  await expect(page.locator('.choix-transcrimoi')).toContainText('logiciel libre et gratuit')
  await expect(page.getByRole('button', { name: 'Télécharger Transcrimoi' })).toBeVisible()
  await expect(page.locator('.modale-ajout .valider')).toBeDisabled()
  await page.screenshot({ path: join(process.env.CAPTURES_TRANSCRIPTION ?? dir, 'modale-sans-transcrimoi.png') })

  // Un fichier qui n'est pas Transcrimoi est refusé sans être mémorisé.
  await page.getByRole('button', { name: 'Indiquer où se trouve Transcrimoi…' }).click()
  await expect(page.locator('.choix-transcrimoi')).toContainText('n\'est pas une version de Transcrimoi')

  // Décocher permet d'ajouter l'entretien comme avant.
  await choix.uncheck()
  await page.locator('.modale-ajout .valider').click()
  await expect(page.locator('.modale-ajout')).toHaveCount(0)
  await expect(page.locator('.suivi-transcription')).toHaveCount(0)
  await app.close()
})

const executable = process.env.TRANSCRIMOI_CLI
const audio = process.env.TRANSCRIMOI_AUDIO

test.describe(() => {
  test.skip(!executable || !audio, 'TRANSCRIMOI_CLI et TRANSCRIMOI_AUDIO désignent un vrai Transcrimoi et un audio court.')

  test('avec Transcrimoi, le texte transcrit arrive dans l’entretien', async () => {
    test.setTimeout(300_000)
    const dir = mkdtempSync(join(tmpdir(), 'sonal-transcription-reelle-'))
    const app = await lancer(dir)
    const page = await app.firstWindow()
    await entrerCorpus(page)
    await stubDialogues(app, [audio!])

    // Transcrimoi est d'abord désigné depuis la modale, comme le ferait l'utilisateur.
    await page.locator('.ajout-ent').click()
    await page.locator('.zone-audio').click()
    await stubDialogues(app, [executable!])
    await page.getByLabel('Transcrire automatiquement cet audio').check()
    await page.getByRole('button', { name: 'Indiquer où se trouve Transcrimoi…' }).click()
    await expect(page.locator('.aide-transcription')).toContainText('l\'audio n\'est envoyé nulle part', { timeout: 60_000 })
    await page.screenshot({ path: join(process.env.CAPTURES_TRANSCRIPTION ?? dir, 'modale-transcrimoi-pret.png') })
    await page.locator('.modale-ajout .valider').click()

    // L'entretien s'ouvre ; la carte du corpus montre l'avancement.
    await expect(page.locator('.editeur')).toBeVisible({ timeout: 20_000 })
    await retourCorpus(page)
    const titre = basename(audio!).replace(/\.[^.]+$/, '')
    const suivi = page.getByRole('status', { name: `Transcription automatique de ${titre}` })
    await expect(suivi).toContainText('Transcription automatique')
    await expect(suivi).toContainText('étape', { timeout: 60_000 })
    await page.screenshot({ path: join(process.env.CAPTURES_TRANSCRIPTION ?? dir, 'carte-en-cours.png') })

    // À la fin, le bandeau disparaît et le texte est dans l'entretien.
    await expect(suivi).toHaveCount(0, { timeout: 240_000 })
    await ouvrirEntretienParTitre(page, titre)
    await expect(page.locator('.editeur')).toContainText('merci', { timeout: 20_000 })
    await page.screenshot({ path: join(process.env.CAPTURES_TRANSCRIPTION ?? dir, 'entretien-transcrit.png') })
    await app.close()
  })
})

const archive = process.env.TRANSCRIMOI_ARCHIVE

test.describe(() => {
  test.skip(!archive || !audio, 'TRANSCRIMOI_ARCHIVE et TRANSCRIMOI_AUDIO désignent une archive Windows et un audio court.')

  test('une version précise s’installe depuis la fenêtre d’ajout, puis transcrit', async () => {
    test.setTimeout(600_000)
    const dir = mkdtempSync(join(tmpdir(), 'sonal-transcrimoi-installation-'))
    const captures = process.env.CAPTURES_TRANSCRIPTION ?? dir
    const octets = statSync(archive!).size
    const hachage = createHash('sha256')
    for await (const bloc of createReadStream(archive!)) hachage.update(bloc as Buffer)
    const serveur = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Length': octets })
      createReadStream(archive!).on('error', () => res.destroy()).pipe(res)
    })
    await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/transcrimoi.zip`
    const paquet = { url, octets, sha256: hachage.digest('hex'), executable: 'transcrimoi-cli.exe' }
    const versions = join(dir, 'versions.json')
    writeFileSync(versions, JSON.stringify(['0.6.0', '0.5.0'].map((id) => ({ id, paquets: { 'win32-x64': paquet } }))))

    const app = await lancer(dir, { env: { SONALPI_VERSIONS_TRANSCRIMOI: versions } })
    try {
      const page = await app.firstWindow()
      await entrerCorpus(page)
      await stubDialogues(app, [audio!])
      await page.locator('.ajout-ent').click()
      await page.locator('.zone-audio').click()
      await page.getByLabel('Transcrire automatiquement cet audio').check()

      const choix = page.locator('.choix-transcrimoi')
      const version = choix.getByLabel('Version')
      await expect(version).toHaveValue('0.6.0')
      await version.selectOption('0.5.0')
      await page.screenshot({ path: join(captures, 'choix-version.png') })

      // Annuler revient au choix, sans rien installer.
      await choix.getByRole('button', { name: 'Installer Transcrimoi' }).click()
      await expect(choix.getByRole('status')).toContainText('Transcrimoi 0.5.0')
      await page.screenshot({ path: join(captures, 'installation.png') })
      await choix.getByRole('button', { name: 'Annuler l\'installation' }).click()

      await choix.getByRole('button', { name: 'Installer Transcrimoi' }).click()
      await expect(choix.locator('summary')).toContainText('Transcrimoi 0.5.0', { timeout: 300_000 })
      await choix.locator('summary').click()
      await expect(version.locator('option')).toContainText([/^0\.6\.0 \(recommandée, .* à télécharger\)$/, '0.5.0 (utilisée)'])
      await page.screenshot({ path: join(captures, 'version-installee.png') })

      await page.locator('.modale-ajout .valider').click()
      await expect(page.locator('.editeur')).toContainText('merci', { timeout: 240_000 })
    } finally {
      await app.close()
      serveur.closeAllConnections()
      serveur.close()
      rmSync(join(dir, 'transcrimoi'), { recursive: true, force: true, maxRetries: 5 })
    }
  })
})
