import { test, expect } from '@playwright/test'
import { mkdtempSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lancer, entrerCorpus, ajouterParModale, selectionner, coderTheme, attendreAccueil, attendreCorpus, retourCorpus, ouvrirFormulaireNoteDansPanneau } from './util'

/**
 *  Audio : import « un geste » (SRT + audio ensemble), copie dans le corpus
 *  (un dossier = un corpus), forme d'onde dérivée (PNG), lecteur en haut, synchro (plage lue
 *  surligné), seek par clic-tour (gouttière) et par clic sur la bande. Fixtures
 *  SYNTHÉTISÉES : un WAV PCM de 4 s (décodable par Chromium) + un SRT à 3 cues
 *  alignés dessus.
 */

const SRT = `1
00:00:00,000 --> 00:00:01,000
Premier segment de parole.

2
00:00:01,000 --> 00:00:02,500
Deuxième segment un peu plus long.

3
00:00:02,500 --> 00:00:04,000
Troisième et dernier segment.
`

/** WAV PCM 16 bits mono 8 kHz : un la 440 Hz dont l'amplitude ondule (la forme
 *  d'onde dérivée n'est pas plate). */
function ecrireWav(chemin: string, secondes = 4, freqEch = 8000): void {
  const n = secondes * freqEch
  const buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + n * 2, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // mono
  buf.writeUInt32LE(freqEch, 24)
  buf.writeUInt32LE(freqEch * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) {
    const t = i / freqEch
    const amp = 0.2 + 0.6 * Math.abs(Math.sin(Math.PI * t))
    buf.writeInt16LE(Math.round(amp * 32767 * Math.sin(2 * Math.PI * 440 * t)), 44 + i * 2)
  }
  writeFileSync(chemin, buf)
}

function fichiersPngDuCorpus(profil: string): string {
  const pngDir = join(profil, 'corpus', 'png')
  return existsSync(pngDir) ? readdirSync(pngDir).join(',') : ''
}
/** Vérifie qu'aucun fichier audio n'a été copié dans le corpus (modèle par référence). */
function fichiersAudioDansCorpus(profil: string): string {
  const audioDir = join(profil, 'corpus', 'audio')
  return existsSync(audioDir) ? readdirSync(audioDir).join(',') : ''
}

test('import SRT+audio en un geste → copie dans le corpus, forme d’onde, lecture qui suit les blocs, seeks', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-audio-'))
  const srt = join(dir, 'entretien-audio.srt')
  const wav = join(dir, 'entretien-audio.wav')
  writeFileSync(srt, SRT)
  ecrireWav(wav)

  const app = await lancer(dir)
  const page = await app.firstWindow()
  await entrerCorpus(page)

  // Modale à deux zones : chaque clic de zone consomme UN dialogue stubbé
  // (1er = zone texte → SRT, 2e = zone son → WAV).
  await app.evaluate(({ dialog }, args) => {
    const fichiers = [args.srt, args.wav]
    let i = 0
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [fichiers[Math.min(i++, fichiers.length - 1)]],
    })
  }, { srt, wav })
  await ajouterParModale(page, ['texte', 'audio'])

  // L'entretien s'ouvre, le LECTEUR est en haut (audio assigné à l'import).
  await expect(page.locator('.editeur')).toContainText('Premier segment', { timeout: 10_000 })
  await expect(page.locator('.lecteur-audio')).toBeVisible()

  // Pas de copie d'audio dans le corpus (modèle par référence) ; le PNG dérivé
  // est dans `png/`.
  await expect.poll(() => fichiersAudioDansCorpus(dir), { timeout: 10_000 }).toBe('')
  await expect.poll(() => fichiersPngDuCorpus(dir), { timeout: 10_000 }).toContain('.png')
  await expect(page.locator('.lecteur-audio img.onde')).toBeVisible()

  // L'audio est chargé (métadonnées lues → durée connue).
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).duration))
    .toBeGreaterThan(3)

  // --- Synchro (itération 1) : caler la lecture au milieu du cue 2 → SON bloc est surligné.
  await page.evaluate(() => {
    document.body.dataset.defilementsAudio = '0'
    HTMLElement.prototype.scrollIntoView = function () {
      if (this.closest('.editeur')) {
        document.body.dataset.defilementsAudio = String(Number(document.body.dataset.defilementsAudio) + 1)
      }
    }
  })
  const suiviLecture = page.locator('.suivi-lecture')
  await expect(suiviLecture).toHaveAttribute('aria-pressed', 'true')
  await expect(suiviLecture).toHaveAttribute('title', 'Désactiver le défilement automatique')
  await expect(suiviLecture.locator('svg path').last()).toHaveAttribute('d', 'M11.5 10V7a4 4 0 0 0-8 0v2')
  await page.evaluate(() => {
    ;(document.querySelector('audio') as HTMLAudioElement).currentTime = 1.8
  })
  await expect(page.locator('.editeur .plage-lue')).toHaveCount(1)
  await expect(page.locator('.editeur .plage-lue')).toContainText('Deuxième segment')
  await expect.poll(() => page.locator('body').getAttribute('data-defilements-audio')).toBe('1')

  // --- S7 : CLIC dans le texte → la tête de lecture se cale au temps interpolé
  // à cet endroit (comme SonalPi1) — cliquer DANS LE TEXTE du cue 2 (pas au
  // centre de la boîte : au-delà de la fin de ligne, ProseMirror résout la
  // position sur la frontière suivante → seek au deb du cue 3, invariant voulu).
  await page.locator('.editeur p').nth(1).click({ position: { x: 30, y: 14 } })
  const tClic = await page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).currentTime)
  expect(tClic).toBeGreaterThanOrEqual(1)
  expect(tClic).toBeLessThanOrEqual(2.5)
  await expect(page.locator('.editeur .plage-lue')).toContainText('Deuxième segment')

  // Le lien de clic au texte est indépendant du défilement automatique.
  const audioClicTexte = page.locator('.audio-clic-texte')
  await expect(audioClicTexte).toHaveAttribute('aria-pressed', 'true')
  await audioClicTexte.click()
  await expect(audioClicTexte).toHaveAttribute('aria-pressed', 'false')
  await page.evaluate(() => {
    ;(document.querySelector('audio') as HTMLAudioElement).currentTime = 0
  })
  await page.locator('.editeur p').first().click({ position: { x: 30, y: 14 } })
  expect(await page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).currentTime)).toBe(0)
  await audioClicTexte.click()
  await expect(audioClicTexte).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(600)
  await page.locator('.editeur p').nth(1).click({ position: { x: 30, y: 14 } })
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).currentTime))
    .toBeGreaterThan(1)

  // --- S7 : ÉDITER pendant la lecture — les ancres sont remappées comme les
  //  annotations, le surlignage reste sur le MÊME texte (une seule décoration).
//  Le caret va en FIN de ligne avant la frappe (le clic ci-dessus l'a posé
//  au milieu d'un mot) — l'insertion reste DANS le cue surligné.
  await page.keyboard.press('End')
  await page.keyboard.type('Ajout en cours de lecture. ')
  await expect(page.locator('.editeur')).toContainText('Ajout en cours de lecture.')
  await expect(page.locator('.editeur .plage-lue')).toHaveCount(1)
  await expect(page.locator('.editeur .plage-lue')).toContainText('Deuxième segment')

  // Le surlignage continue de suivre la lecture sans déplacer le texte.
  await suiviLecture.click()
  await expect(suiviLecture).toHaveAttribute('aria-pressed', 'false')
  await expect(suiviLecture.locator('svg path').last()).toHaveAttribute('d', 'M8 10V7a4 4 0 0 1 8 0v3')
  await page.evaluate(() => {
    document.body.dataset.defilementsAudio = '0'
    ;(document.querySelector('audio') as HTMLAudioElement).currentTime = 3.0
  })
  await expect(page.locator('.editeur .plage-lue')).toContainText('Troisième')
  await expect.poll(() => page.locator('body').getAttribute('data-defilements-audio')).toBe('0')

  // Réactiver le suivi rejoint immédiatement le passage en cours.
  await suiviLecture.click()
  await expect(suiviLecture).toHaveAttribute('aria-pressed', 'true')
  await expect(suiviLecture).toHaveAttribute('title', 'Désactiver le défilement automatique')
  await expect.poll(() => page.locator('body').getAttribute('data-defilements-audio')).toBe('1')

  // Parcourir le texte audio à l'arrêt ne coupe pas le suivi.
  await page.locator('.editeur').dispatchEvent('wheel', { deltaY: 300 })
  await expect(suiviLecture).toHaveAttribute('aria-pressed', 'true')

  // Pendant la lecture, un petit mouvement ne coupe pas le suivi ; un déplacement net le désactive.
  await page.evaluate(() => document.querySelector('audio')!.dispatchEvent(new Event('play')))
  await page.waitForTimeout(300)
  await page.locator('.editeur').dispatchEvent('wheel', { deltaY: 20 })
  await expect(suiviLecture).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.editeur').dispatchEvent('wheel', { deltaY: 48 })
  await expect(suiviLecture).toHaveAttribute('aria-pressed', 'false')
  await expect(suiviLecture).toHaveAttribute('title', 'Activer le défilement automatique')
  await page.evaluate(() => document.querySelector('audio')!.dispatchEvent(new Event('pause')))

  // --- Clic-tour : la gouttière du 1er bloc cale le lecteur au deb du tour (0 s).
  await page.locator('.editeur .gouttiere-loc').first().click()
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).currentTime))
    .toBeLessThan(0.1)

  // --- Clic sur la BANDE : seek TEMPOREL proportionnel (au milieu ≈ durée/2).
  const bande = page.locator('.lecteur-audio .bande')
  const box = (await bande.boundingBox())!
  await page.evaluate(() => { document.body.dataset.defilementsAudio = '0' })
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(() => page.locator('body').getAttribute('data-defilements-audio')).toBe('1')
  const t = await page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).currentTime)
  expect(t).toBeGreaterThan(1.5)
  expect(t).toBeLessThan(2.5)

  // --- S8 : coder un passage → le calque thématique apparaît sur la BANDE du
  // lecteur, calé sur l'axe TEMPS via les ancres : « Premier segment » couvre
  // 0 → ~0,56 s (≈ 15/27 du cue 1) sur 4 s → left 0 %, width ≈ 13-14 %.
  await selectionner(page, 'Premier segment')
  await coderTheme(page, 'Famille')
  const segBande = page.locator('.bande .xtr-bande')
  await expect(segBande).toHaveCount(1)
  await expect(segBande).toHaveAttribute('style', /left:\s*0%/)
  await expect(segBande).toHaveAttribute('style', /width:\s*1[34]\./)
  await expect(segBande).toHaveAttribute('style', /linear-gradient/)

  await app.close()
})

test('lecture : le texte ne défile qu’au changement de locuteur ou près du bas de la zone visible', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-suivi-'))
  const srt = join(dir, 'suivi.srt')
  const wav = join(dir, 'suivi.wav')
  // Alice parle sans interruption, sauf une courte réponse de Bob au passage 20.
  const passages = 60
  const temps = (s: number) => `00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')},000`
  writeFileSync(srt, Array.from({ length: passages }, (_, i) =>
    `${i + 1}\n${temps(i)} --> ${temps(i + 1)}\n${i === 20 ? 'Bob' : 'Alice'}: Passage numéro ${i} ${'de cet entretien assez long pour occuper plusieurs lignes '.repeat(4)}.\n`).join('\n'))
  ecrireWav(wav, passages)

  const app = await lancer(dir)
  const page = await app.firstWindow()
  await entrerCorpus(page)
  // La fréquence de défilement dépend du nombre de lignes visibles par passage.
  await page.setViewportSize({ width: 1920, height: 1080 })
  await app.evaluate(({ dialog }, args) => {
    const fichiers = [args.srt, args.wav]
    let i = 0
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fichiers[Math.min(i++, fichiers.length - 1)]] })
  }, { srt, wav })
  await ajouterParModale(page, ['texte', 'audio'])
  await expect(page.locator('.editeur')).toContainText('Passage numéro 59', { timeout: 10_000 })
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).duration))
    .toBeGreaterThan(passages - 1)

  // Les défilements sont comptés et rendus immédiats, pour mesurer la position d'arrivée.
  await page.evaluate(() => {
    document.body.dataset.defilementsAudio = '0'
    const original = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = function () {
      if (this.closest('.editeur')) {
        document.body.dataset.defilementsAudio = String(Number(document.body.dataset.defilementsAudio) + 1)
      }
      original.call(this, { block: 'center', behavior: 'instant' })
    }
  })
  const lire = async (i: number) => {
    await page.evaluate((t) => {
      document.body.dataset.defilementsAudio = '0'
      ;(document.querySelector('audio') as HTMLAudioElement).currentTime = t
    }, i + 0.5)
    await expect(page.locator('.editeur .plage-lue')).toContainText(`Passage numéro ${i} `)
    return page.evaluate(() => {
      const passage = document.querySelector('.editeur .plage-lue')!.getBoundingClientRect()
      const haut = document.querySelector('.entete-editeur')!.getBoundingClientRect().bottom
      return {
        defilements: Number(document.body.dataset.defilementsAudio),
        visible: passage.top >= haut,
        hauteur: (passage.bottom - haut) / (window.innerHeight - haut),
      }
    })
  }

  const defiles: number[] = []
  for (let i = 0; i < 40; i++) {
    const { defilements, visible, hauteur } = await lire(i)
    if (defilements) defiles.push(i)
    expect(visible, `passage ${i} caché`).toBe(true)
    expect(hauteur, `passage ${i} trop bas`).toBeLessThanOrEqual(0.75)
  }
  // Début de lecture, réponse de Bob, puis reprise d'Alice.
  expect(defiles).toEqual(expect.arrayContaining([0, 20, 21]))
  // Le texte reste immobile pour la plupart des passages, mais suit aussi un long tour.
  expect(defiles.length).toBeLessThan(20)
  expect(defiles.filter((i) => i > 0 && i < 20).length).toBeGreaterThan(0)

  // Revenir à un passage sorti par le haut le ramène à l'écran.
  expect((await lire(2)).defilements).toBe(1)

  await app.close()
})

test('corriger le passage lu ne déplace pas la lecture ; cliquer ailleurs y amène', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-correction-'))
  const srt = join(dir, 'correction.srt')
  const wav = join(dir, 'correction.wav')
  writeFileSync(srt, `1
00:00:00,000 --> 00:00:20,000
Premier passage à corriger pendant son écoute.

2
00:00:20,000 --> 00:00:40,000
Second passage écouté plus tard.
`)
  ecrireWav(wav, 40)

  const app = await lancer(dir)
  const page = await app.firstWindow()
  await entrerCorpus(page)
  await app.evaluate(({ dialog }, args) => {
    const fichiers = [args.srt, args.wav]
    let i = 0
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fichiers[Math.min(i++, fichiers.length - 1)]] })
  }, { srt, wav })
  await ajouterParModale(page, ['texte', 'audio'])
  await expect(page.locator('.editeur')).toContainText('Second passage', { timeout: 10_000 })
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).duration))
    .toBeGreaterThan(39)

  // Chaque déplacement de la lecture est compté.
  await page.evaluate(async () => {
    const audio = document.querySelector('audio') as HTMLAudioElement
    audio.currentTime = 2
    await audio.play()
    await new Promise((r) => setTimeout(r, 300))
    document.body.dataset.sauts = '0'
    audio.addEventListener('seeking', () => { document.body.dataset.sauts = String(Number(document.body.dataset.sauts) + 1) })
  })
  const sauts = () => page.evaluate(() => Number(document.body.dataset.sauts))
  const etat = () => page.evaluate(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement
    return { t: audio.currentTime, pause: audio.paused }
  })
  const lu = page.locator('.editeur .plage-lue')
  await expect(lu.first()).toContainText('Premier passage')

  // Clic vers la fin du passage lu, puis correction au clavier.
  const boite = (await lu.first().boundingBox())!
  await page.mouse.click(boite.x + boite.width * 0.8, boite.y + boite.height / 2)
  await page.keyboard.type('xyz', { delay: 40 })
  await page.keyboard.press('Backspace')
  await expect(page.locator('.editeur')).toContainText('xy')
  expect(await sauts()).toBe(0)
  expect((await etat()).pause).toBe(false)
  expect((await etat()).t).toBeLessThan(12)
  await expect(lu.first()).toContainText('Premier passage')

  // Un clic dans un autre passage y amène la lecture.
  await page.locator('.editeur').getByText('Second passage').click()
  await expect.poll(async () => (await etat()).t).toBeGreaterThanOrEqual(20)
  expect((await etat()).pause).toBe(false)

  await app.close()
})

test('raccourcis audio : double-espace play/pause, double Alt et Alt Gr ±5 secondes sans modifier le texte', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-audio-'))
  const srt = join(dir, 'entretien-audio.srt')
  const wav = join(dir, 'entretien-audio.wav')
  writeFileSync(srt, SRT)
  ecrireWav(wav, 30)

  const app = await lancer(dir)
  const page = await app.firstWindow()
  await entrerCorpus(page)

  await app.evaluate(({ dialog }, args) => {
    const fichiers = [args.srt, args.wav]
    let i = 0
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [fichiers[Math.min(i++, fichiers.length - 1)]],
    })
  }, { srt, wav })
  await ajouterParModale(page, ['texte', 'audio'])

  // Entretien ouvert, audio chargé (durée connue).
  await expect(page.locator('.editeur')).toContainText('Premier segment', { timeout: 10_000 })
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).duration))
    .toBeGreaterThan(3)

  const estEnPause = () =>
    page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).paused)

  // Curseur dans le texte ; on mémorise le contenu (le double-espace ne doit rien
  // y ajouter — la 1ʳᵉ espace insérée est retirée, la 2ᵉ est consommée).
  await page.locator('.editeur p').first().click()
  const avant = await page.locator('.editeur').innerText()
  expect(await estEnPause()).toBe(true)

  // Double-espace rapproché → LECTURE, et AUCUNE espace ajoutée au texte.
  await page.keyboard.type('  ', { delay: 0 })
  await expect.poll(estEnPause).toBe(false)
  expect(await page.locator('.editeur').innerText()).toBe(avant)

  // Nouveau double-espace → PAUSE, toujours sans altérer le texte.
  await page.keyboard.type('  ', { delay: 0 })
  await expect.poll(estEnPause).toBe(true)
  expect(await page.locator('.editeur').innerText()).toBe(avant)

  await page.evaluate(() => {
    ;(document.querySelector('audio') as HTMLAudioElement).currentTime = 12
  })
  const position = () => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).currentTime)
  await page.keyboard.press('AltLeft')
  await expect.poll(position).toBeCloseTo(12, 1)
  await page.keyboard.press('AltLeft')
  await expect.poll(position).toBeCloseTo(7, 1)
  await page.keyboard.press('AltRight')
  await page.keyboard.press('AltRight')
  await expect.poll(position).toBeCloseTo(12, 1)
  expect(await estEnPause()).toBe(true)
  expect(await page.locator('.editeur').innerText()).toBe(avant)

  // Le recul reste borné au début du média.
  await page.evaluate(() => {
    ;(document.querySelector('audio') as HTMLAudioElement).currentTime = 2
  })
  await page.keyboard.press('AltLeft')
  await page.keyboard.press('AltLeft')
  await expect.poll(position).toBe(0)

  // Les déplacements fonctionnent aussi pendant la lecture, sans la suspendre.
  await page.keyboard.type('  ', { delay: 0 })
  await expect.poll(estEnPause).toBe(false)
  await page.keyboard.press('AltRight')
  await page.keyboard.press('AltRight')
  await expect.poll(position).toBeGreaterThanOrEqual(5)
  expect(await estEnPause()).toBe(false)
  await page.keyboard.type('  ', { delay: 0 })
  await expect.poll(estEnPause).toBe(true)

  await page.getByRole('button', { name: 'Aide sur les raccourcis clavier du lecteur' }).click()
  const aide = page.getByRole('dialog', { name: 'Raccourcis clavier du lecteur' })
  await expect(aide).toContainText('Alt gauche')
  await expect(aide).toContainText('Alt Gr')
  await aide.getByRole('button', { name: 'Fermer' }).click()
  await expect(aide).not.toBeVisible()

  await app.close()
})

test('S6 rev. : AUDIO SEUL dans la modale → entretien au texte vide (à taper) + lecteur', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-audio-'))
  const wav = join(dir, 'a-transcrire.wav')
  ecrireWav(wav, 2)

  const app = await lancer(dir)
  const page = await app.firstWindow()
  await entrerCorpus(page)

  await app.evaluate(({ dialog }, args) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [args.wav] })
  }, { wav })

  // L'audio seul suffit et masque le titre proposé pour un entretien sans fichier.
  await page.locator('.ajout-ent').click()
  await expect(page.locator('.modale-ajout .valider')).toBeEnabled()
  await page.locator('.zone-audio').click()
  await expect(page.locator('.zone-audio .zone-fichier')).toContainText('a-transcrire.wav')
  await page.locator('.modale-ajout .valider').click()

  // Entretien créé (titre = nom du fichier son), ouvert, lecteur présent. Le fil
  // d'Ariane affiche « Entretien (titre) » : on vérifie que le TITRE y figure.
  await expect(page.locator('.editeur')).toBeVisible()
  await expect(page.locator('.lecteur-audio')).toBeVisible()
  await expect(page.locator('.fil .lien-nav.courant')).toContainText('a-transcrire')

  // On peut TAPER la transcription directement (c'est un document ordinaire).
  await page.locator('.editeur').click()
  await page.keyboard.type('Début de transcription.')
  await expect(page.locator('.editeur')).toContainText('Début de transcription.')

  await app.close()
})

test('entretien sans fichier : création immédiate pour prendre des notes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-vide-'))
  const app = await lancer(dir)
  const page = await app.firstWindow()
  await entrerCorpus(page)

  await page.locator('.ajout-ent').click()
  const titre = page.locator('.titre-vide input')
  await expect(titre).toHaveValue('Nouvel entretien')
  await titre.fill('Notes avant collecte')
  await expect(page.locator('.modale-ajout .valider')).toBeEnabled()
  await page.locator('.modale-ajout .valider').click()

  await expect(page.locator('.editeur')).toBeVisible()
  await expect(page.locator('.fil .lien-nav.courant')).toContainText('Notes avant collecte')
  await page.locator('.volet-notes button[data-onglet="notes"]').click()
  await ouvrirFormulaireNoteDansPanneau(page)
  await expect(page.locator('[data-tour="creer-note"]')).toBeVisible()

  await retourCorpus(page)
  await page.locator('.carte-ent', { hasText: 'Notes avant collecte' }).click()
  await expect(page.locator('.meta-infos li', { hasText: 'Audio' })).toContainText('—')
  await expect(page.locator('.meta-infos li', { hasText: 'SRT' })).toContainText('—')
  await expect(page.getByRole('button', { name: 'Assigner un audio…', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Assigner un SRT…', exact: true })).toBeVisible()

  await app.close()
})

test('J3 : audio référencé supprimé après assignation → bandeau d’intégrité à l’ouverture, app fonctionnelle', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-integrity-'))
  const wav = join(dir, 'integrity.wav')
  ecrireWav(wav, 2)

  const app = await lancer(dir)
  const page = await app.firstWindow()
  await entrerCorpus(page)

  // Assigner l'audio au premier entretien (Entretien Karine) — RÉFÉRENCE, pas copie.
  await app.evaluate(({ dialog }, args) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [args.wav] })
  }, { wav })
  await page.locator('.carte-ent').first().click()
  await expect(page.locator('.meta-ent')).toBeVisible()
  await page.locator('.meta-ent').getByRole('button', { name: 'Assigner un audio…', exact: true }).click()
  await expect(page.locator('.meta-infos li', { hasText: 'Audio' })).toContainText('lié', { timeout: 10_000 })

  // Supprimer le fichier SOURCE — le geste qui casse la référence.
  rmSync(wav)

  // Ré-ouvrir le corpus (Accueil → récent) → le bandeau d'intégrité apparaît.
  await page.locator('.lien-nav', { hasText: 'Accueil' }).click()
  await attendreAccueil(page)
  await page.locator('.recents .recent').first().click()
  await attendreCorpus(page)
  await expect(page.locator('.bandeau-audio')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.bandeau-audio')).toContainText('fichier(s) média introuvable')
  await expect(page.locator('.bandeau-audio')).toContainText('Entretien Karine')

  // L'app reste FONCTIONNELLE : clic sur l'entretien du bandeau → le lecteur
  // affiche « Audio introuvable » + ré-assignation, le texte reste utilisable.
  await page.locator('.bandeau-audio-ent').first().click()
  await expect(page.locator('.editeur')).toBeVisible()
  await expect(page.locator('.editeur')).toContainText('Karine', { timeout: 10_000 })
  await expect(page.locator('.lecteur-erreur')).toBeVisible()
  await expect(page.locator('.lecteur-erreur')).toContainText('Audio introuvable')
  await expect(page.locator('.lecteur-erreur', { hasText: 'Assigner un audio' })).toBeVisible()

  // L'édition reste possible (on ne crash jamais pour un média manquant).
  await page.locator('.editeur').click()
  await page.keyboard.type('La transcription reste utilisable.')
  await expect(page.locator('.editeur')).toContainText('La transcription reste utilisable.')

  // Le message se ferme : la bande colorée reprend sa place, avec le bouton d'ajout.
  await page.getByRole('button', { name: 'Fermer le message sur l’audio', exact: true }).click()
  await expect(page.locator('.lecteur-erreur')).toHaveCount(0)
  await expect(page.locator('.lecteur-audio.sans-audio .bande')).toBeVisible()
  await expect(page.locator('.lecteur-audio.sans-audio').getByRole('button', { name: 'Ajouter un audio…', exact: true })).toBeEnabled()

  // Le bandeau du corpus se ferme aussi.
  await retourCorpus(page)
  await expect(page.locator('.bandeau-audio')).toBeVisible()
  await page.getByRole('button', { name: 'Fermer le message sur les médias introuvables', exact: true }).click()
  await expect(page.locator('.bandeau-audio')).toHaveCount(0)

  await app.close()
})

test('S6 : « Assigner un audio » à un entretien existant → audio lié + forme d’onde sur la carte', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-audio-'))
  const wav = join(dir, 'karine.wav')
  ecrireWav(wav, 2)

  const app = await lancer(dir)
  const page = await app.firstWindow()
  await entrerCorpus(page)

  await app.evaluate(({ dialog }, args) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [args.wav] })
  }, { wav })

  // Sélectionner la carte du seed (Karine) → panneau méta → assigner.
  await page.locator('.carte-ent').first().click()
  await expect(page.locator('.meta-ent')).toBeVisible()
  await page.locator('.meta-ent').getByRole('button', { name: 'Assigner un audio…', exact: true }).click()

  // Le méta passe à « lié », la carte affiche la forme d'onde, les fichiers sont là.
  await expect(page.locator('.meta-infos li', { hasText: 'Audio' })).toContainText('lié', { timeout: 10_000 })
  await expect(page.locator('.carte-ent img.spectro').first()).toBeVisible()
  await expect.poll(() => fichiersPngDuCorpus(dir)).toContain('.png')

  // Ouvrir l'entretien : le lecteur est présent ; texte SANS timecodes → aucun
  // surlignage (indexBlocCourant sans ancre → null), pas d'erreur.
  await page.locator('.carte-ent .crayon').first().click()
  await expect(page.locator('.editeur')).toBeVisible()
  await expect(page.locator('.lecteur-audio')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).duration))
    .toBeGreaterThan(1)
  await page.evaluate(() => {
    ;(document.querySelector('audio') as HTMLAudioElement).currentTime = 1.0
  })
  await expect(page.locator('.editeur .plage-lue')).toHaveCount(0)

  await app.close()
})
