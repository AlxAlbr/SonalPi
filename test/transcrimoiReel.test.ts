import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { ServiceTranscription } from '../src/main/transcription/service'
import type { FinTranscription, ProgressionTranscription } from '../src/shared/transcription'

/**
 *  Essai avec un vrai Transcrimoi, lancé seulement si TRANSCRIMOI_CLI désigne son exécutable.
 *  TRANSCRIMOI_AUDIO peut désigner un audio court ; par défaut, un entretien du corpus d'exemple.
 */
const executable = process.env.TRANSCRIMOI_CLI
const audio = process.env.TRANSCRIMOI_AUDIO ?? join(__dirname, '..', 'CorpusTest', 'CorpusSynth', 'audio', '1Coordinatrice.mp3')
const racine = mkdtempSync(join(tmpdir(), 'sonal-transcrimoi-reel-'))
afterAll(() => rmSync(racine, { recursive: true, force: true }))

function service(): ServiceTranscription {
  return new ServiceTranscription({
    lireChemin: () => executable,
    memoriserChemin: () => undefined,
    dossierTravail: join(racine, 'transcriptions'),
  })
}

function suivre() {
  const progressions: ProgressionTranscription[] = []
  let resoudre!: (f: FinTranscription) => void
  const fin = new Promise<FinTranscription>((r) => { resoudre = r })
  return { progressions, fin, emettre: { progression: (p: ProgressionTranscription) => progressions.push(p), fin: resoudre } }
}

describe.skipIf(!executable)('Transcrimoi réel', () => {
  test('transcrit un audio en SRT avec locuteurs', async () => {
    const s = service()
    expect((await s.etat()).etat).toBe('pret')
    const suivi = suivre()
    await s.lancer('essai', audio, suivi.emettre)
    const fin = await suivi.fin
    expect(fin.issue).toBe('reussie')
    if (fin.issue === 'reussie') expect(fin.srt.contenu).toMatch(/^Speaker \d+: /m)
    expect(suivi.progressions.map((p) => p.libelle)).toContain('Repérage des locuteurs')
  }, 600_000)

  test('s’arrête à la demande pendant la transcription', async () => {
    const s = service()
    const suivi = suivre()
    await s.lancer('arret', audio, suivi.emettre)
    while (!suivi.progressions.some((p) => p.libelle === 'Transcription')) await new Promise((r) => setTimeout(r, 200))
    s.annuler('arret')
    expect(await suivi.fin).toEqual({ entretienId: 'arret', issue: 'annulee' })
  }, 120_000)
})
