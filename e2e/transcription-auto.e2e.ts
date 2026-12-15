import { test, expect, type ElectronApplication } from '@playwright/test'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { lancer, entrerCorpus, ouvrirEntretienParTitre, retourCorpus } from './util'

/**
 *  Transcription automatique proposée à l'ajout d'un entretien audio seul.
 *  Le deuxième scénario joue l'avancement sans Transcrimoi, pour vérifier son affichage.
 *  Le troisième utilise un vrai Transcrimoi, désigné par TRANSCRIMOI_CLI,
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

/** WAV d'une seconde au volume variable, suffisant pour l'ajout d'un entretien. */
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
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(i / 3) * Math.sin(i / 400) * 16000), 44 + i * 2)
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
  await page.screenshot({ path: join(process.env.CAPTURES_TRANSCRIPTION ?? dir, 'modale-ouverture.png') })
  await page.locator('.zone-audio').click()
  const choix = page.getByLabel('Transcrire automatiquement cet audio')
  await expect(choix).toBeVisible()
  await expect(choix).not.toBeChecked()

  // La zone du texte propose la transcription au même titre qu'un fichier.
  const zoneTexte = page.locator('.zone-texte')
  await zoneTexte.getByRole('button', { name: 'Transcrire l’audio choisi avec Transcrimoi' }).click()
  await expect(choix).toBeChecked()
  await expect(zoneTexte).toContainText('Transcription de « retour-terrain.wav » avec Transcrimoi')
  await expect(zoneTexte.getByRole('button')).toHaveCount(0)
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

test('l’avancement remplit la carte du corpus et la place du texte attendu', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-transcription-suivi-'))
  const captures = process.env.CAPTURES_TRANSCRIPTION ?? dir
  const wav = join(dir, 'retour-terrain.wav')
  ecrireWav(wav)
  const app = await lancer(dir)
  const page = await app.firstWindow()
  const annoncer = (canal: 'progression' | 'fin', donnees: object) => app.evaluate(
    ({ BrowserWindow }, [c, d]) => BrowserWindow.getAllWindows()[0].webContents.send(`transcription:${c}`, d),
    [canal, donnees] as const,
  )
  await entrerCorpus(page)
  await stubDialogues(app, [wav])
  await page.locator('.ajout-ent').click()
  await page.locator('.zone-audio').click()
  await page.locator('.modale-ajout .valider').click()
  await expect(page.locator('.editeur')).toBeVisible({ timeout: 20_000 })

  const carte = page.locator('.carte-ent', { hasText: 'retour-terrain' })
  const entretienId = (await carte.getAttribute('data-entretien-id'))!
  const avancement = { entretienId, etape: 4, etapes: 7, libelle: 'Transcription', fraction: 0.42 }

  // Sans texte, la transcription est proposée au milieu du cadre ; elle passe d'abord par l'installation.
  const proposition = page.getByRole('button', { name: 'Transcrire automatiquement' })
  const preparation = page.getByRole('dialog', { name: 'Transcrire « retour-terrain »' })
  await expect(proposition).toBeVisible()
  await page.screenshot({ path: join(captures, 'entretien-proposition.png') })
  await proposition.click()
  await expect(preparation).toContainText('logiciel libre et gratuit')
  await expect(preparation.getByRole('button', { name: 'Transcrire', exact: true })).toBeDisabled()
  await page.screenshot({ path: join(captures, 'preparation.png') })
  await preparation.getByRole('button', { name: 'Annuler' }).click()
  await expect(preparation).toHaveCount(0)
  await expect(proposition).toBeVisible()

  // Dans l'entretien vide, l'avancement occupe la place du texte, qui ne peut pas être saisi.
  const dansEntretien = page.locator('.entretien-ecran .suivi-transcription')
  await expect(dansEntretien).toHaveCount(0)
  await annoncer('progression', avancement)
  await expect(dansEntretien).toContainText('Transcription (étape 4 sur 7) — 42 %')
  await expect(dansEntretien).toContainText('Le texte apparaîtra ici')
  await expect(dansEntretien.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
  await expect(page.locator('.editeur')).toBeHidden()
  await expect(proposition).toHaveCount(0)
  await page.screenshot({ path: join(captures, 'entretien-en-cours.png') })

  // Dans le corpus, l'avancement tient dans la carte sans changer sa hauteur, à tous les zooms.
  await retourCorpus(page)
  const dansCarte = carte.locator('.suivi-transcription')
  const voisine = page.locator('.carte-ent').filter({ hasNotText: 'retour-terrain' }).first()
  for (const [zoom, nom] of [['2', 'aere'], ['1', 'compact'], ['0', 'tres-compact']] as const) {
    await page.locator('input[type="range"][max="2"]:visible').fill(zoom)
    await expect(dansCarte).toContainText('42 %')
    await expect(dansCarte.getByRole('button', { name: 'Arrêter' })).toBeVisible()
    const cadre = (await carte.boundingBox())!
    const suivi = (await dansCarte.locator('.suivi-contenu').boundingBox())!
    expect(cadre.height).toBeCloseTo((await voisine.boundingBox())!.height, 0)
    expect(suivi.y).toBeGreaterThanOrEqual(cadre.y)
    expect(suivi.y + suivi.height).toBeLessThanOrEqual(cadre.y + cadre.height)
    await page.screenshot({ path: join(captures, `carte-${nom}.png`) })
  }
  await page.locator('input[type="range"][max="2"]:visible').fill('2')

  // La fiche propose aussi la transcription, sauf pendant qu'elle est en cours.
  await carte.click()
  const fiche = page.getByLabel('Fiche de l’entretien')
  await expect(fiche.getByRole('button', { name: 'Assigner un SRT…' })).toBeDisabled()
  await expect(fiche.getByRole('button', { name: 'Transcrire l’audio' })).toHaveCount(0)
  await annoncer('fin', { entretienId, issue: 'annulee' })
  await expect(fiche.getByRole('button', { name: 'Assigner un SRT…' })).toBeEnabled()
  await page.screenshot({ path: join(captures, 'fiche.png') })
  await fiche.getByRole('button', { name: 'Transcrire l’audio' }).click()
  await preparation.getByRole('button', { name: 'Annuler' }).click()

  // Dès que du texte est écrit, plus rien ne propose de le transcrire.
  await ouvrirEntretienParTitre(page, 'retour-terrain')
  await page.locator('.editeur').click()
  await page.keyboard.type('Texte écrit à la main')
  await expect(proposition).toHaveCount(0)
  await retourCorpus(page)
  await expect(fiche.getByRole('button', { name: 'Transcrire l’audio' })).toHaveCount(0)

  // Un texte déjà présent n'est remplacé qu'avec l'accord de l'utilisateur.
  const srt = { nom: 'transcription.srt', contenu: '1\n00:00:00,000 --> 00:00:01,000\nSpeaker 0: Bonjour et merci.\n' }
  await annoncer('fin', { entretienId, issue: 'reussie', srt })
  await expect(dansCarte.getByRole('button', { name: 'Remplacer le texte' })).toBeVisible()
  await page.screenshot({ path: join(captures, 'carte-a-confirmer.png') })
  await ouvrirEntretienParTitre(page, 'retour-terrain')
  await expect(dansEntretien).toContainText('remplacera entièrement')
  await page.screenshot({ path: join(captures, 'entretien-a-confirmer.png') })
  // Une note en cours de rédaction survit à l'arrivée de la transcription.
  await page.locator('.outils-editeur [data-onglet="notes"]').click()
  await page.locator('.volet-notes').getByRole('button', { name: /Créer une note/ }).click()
  const corpsNote = page.locator('[contenteditable="true"]:visible').last()
  await corpsNote.click()
  await page.keyboard.type('Idée à garder')
  await page.getByRole('button', { name: /[Rr]éduire/ }).click()
  await dansEntretien.getByRole('button', { name: 'Remplacer le texte' }).click()
  await expect(page.locator('.editeur')).toContainText('Bonjour et merci.')
  await expect(page.locator('.nouvelle-note-inline')).toContainText('Idée à garder')
  await expect(dansEntretien).toHaveCount(0)

  // Un échec reste visible aux deux endroits ; le fermer dans la carte n'ouvre pas l'entretien.
  await annoncer('fin', { entretienId, issue: 'echec', message: 'Aucune piste audio' })
  await expect(dansEntretien).toContainText('n’a pas abouti')
  await dansEntretien.locator('summary').click()
  await expect(dansEntretien).toContainText('Aucune piste audio')
  await retourCorpus(page)
  await page.screenshot({ path: join(captures, 'carte-echec.png') })
  await dansCarte.getByRole('button', { name: 'Fermer' }).click()
  await expect(page.locator('.suivi-transcription')).toHaveCount(0)
  await expect(page.locator('.corpus-ecran')).toBeVisible()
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
    await page.locator('.zone-texte').getByRole('button', { name: 'Transcrire un audio avec Transcrimoi' }).click()
    await expect(page.locator('.zone-audio')).toContainText(basename(audio!))
    await expect(page.getByLabel('Transcrire automatiquement cet audio')).toBeChecked()
    await stubDialogues(app, [executable!])
    await page.getByRole('button', { name: 'Indiquer où se trouve Transcrimoi…' }).click()
    await expect(page.locator('.aide-transcription')).toContainText('l\'audio n\'est envoyé nulle part', { timeout: 60_000 })
    await page.screenshot({ path: join(process.env.CAPTURES_TRANSCRIPTION ?? dir, 'modale-transcrimoi-pret.png') })
    await page.locator('.modale-ajout .valider').click()

    // L'entretien s'ouvre et montre l'avancement, comme sa carte dans le corpus.
    await expect(page.locator('.entretien-ecran .suivi-transcription')).toContainText('Transcription automatique en cours', { timeout: 20_000 })
    await expect(page.locator('.editeur')).toBeHidden()
    await retourCorpus(page)
    const titre = basename(audio!).replace(/\.[^.]+$/, '')
    const suivi = page.locator('.carte-ent').getByRole('group', { name: `Transcription automatique de ${titre}` })
    await expect(suivi).toContainText('étape', { timeout: 60_000 })
    await page.screenshot({ path: join(process.env.CAPTURES_TRANSCRIPTION ?? dir, 'carte-en-cours.png') })

    // À la fin, le suivi disparaît et le texte est dans l'entretien.
    await expect(suivi).toHaveCount(0, { timeout: 240_000 })
    await ouvrirEntretienParTitre(page, titre)
    await expect(page.locator('.editeur')).toContainText('merci', { timeout: 20_000 })
    await page.screenshot({ path: join(process.env.CAPTURES_TRANSCRIPTION ?? dir, 'entretien-transcrit.png') })

    // Un entretien ajouté sans transcription la lance depuis le cadre vide, puis, après un arrêt, depuis sa fiche.
    await retourCorpus(page)
    const relance = join(dir, 'relance.mp3')
    copyFileSync(audio!, relance)
    await stubDialogues(app, [relance])
    await page.locator('.ajout-ent').click()
    await page.locator('.zone-audio').click()
    await page.getByLabel('Transcrire automatiquement cet audio').uncheck()
    await page.locator('.modale-ajout .valider').click()
    await page.getByRole('button', { name: 'Transcrire automatiquement' }).click()
    const dansEntretien = page.locator('.entretien-ecran .suivi-transcription')
    await expect(dansEntretien).toContainText('étape', { timeout: 60_000 })
    await dansEntretien.getByRole('button', { name: 'Arrêter' }).click()
    await expect(dansEntretien).toHaveCount(0, { timeout: 60_000 })
    await retourCorpus(page)
    await page.locator('.carte-ent', { hasText: 'relance' }).click()
    await page.getByLabel('Fiche de l’entretien').getByRole('button', { name: 'Transcrire l’audio' }).click()
    await expect(page.locator('.carte-ent .suivi-transcription')).toHaveCount(1)
    await expect(page.locator('.carte-ent .suivi-transcription')).toHaveCount(0, { timeout: 240_000 })
    await ouvrirEntretienParTitre(page, 'relance')
    await expect(page.locator('.editeur')).toContainText('merci', { timeout: 20_000 })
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
