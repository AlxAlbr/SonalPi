import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const systeme = vi.hoisted(() => ({ lancer: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn: systeme.lancer }))

import {
  analyserCapacites,
  ecrireRequete,
  executerTranscrimoi,
  interpreterEvenement,
  lireCapacites,
} from '../src/main/transcription/transcrimoi'

/** Processus simulé : on écrit ses événements et on décide de sa sortie. */
class FauxProcessus extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  pid = 4242
  exitCode: number | null = null
  signalCode: string | null = null
  kill = vi.fn()
  emettre(ev: Record<string, unknown>): void {
    this.stdout.write(JSON.stringify(ev) + '\n')
  }
  async terminer(code: number): Promise<void> {
    this.stdout.end()
    this.stderr.end()
    await new Promise((r) => setImmediate(r))
    this.exitCode = code
    this.emit('close', code)
  }
}

const CAPACITES = {
  protocol_version: 1,
  run_id: null,
  seq: 1,
  event: 'capabilities',
  capabilities: {
    runtime_defaults: { project_root: 'C:\\T\\_internal', engine_build: 'C:\\T\\_internal\\build\\engine-build.json' },
    application_version: '0.5.0',
    protocol_versions: [1],
    commands: ['capabilities', 'run'],
    formats: [{ id: 'sonal-srt' }, { id: 'txt' }],
  },
}

let processus: FauxProcessus
beforeEach(() => {
  processus = new FauxProcessus()
  systeme.lancer.mockReset().mockReturnValue(processus)
})

describe('capacités', () => {
  test('retient la racine, le moteur et la version', () => {
    expect(analyserCapacites(JSON.stringify(CAPACITES) + '\n')).toEqual({
      version: '0.5.0',
      racine: 'C:\\T\\_internal',
      moteur: 'C:\\T\\_internal\\build\\engine-build.json',
    })
  })

  test('refuse une version sans protocole 1 ou sans format SonalPi', () => {
    const sansProtocole = { ...CAPACITES, capabilities: { ...CAPACITES.capabilities, protocol_versions: [2] } }
    const sansFormat = { ...CAPACITES, capabilities: { ...CAPACITES.capabilities, formats: [{ id: 'txt' }] } }
    expect(analyserCapacites(JSON.stringify(sansProtocole))).toBeNull()
    expect(analyserCapacites(JSON.stringify(sansFormat))).toBeNull()
    expect(analyserCapacites('usage: transcrimoi [-h]')).toBeNull()
  })

  test('interroge l’exécutable par la commande api', async () => {
    const lecture = lireCapacites('C:\\T\\transcrimoi-cli.exe')
    processus.emettre(CAPACITES)
    await processus.terminer(0)
    expect((await lecture)?.version).toBe('0.5.0')
    expect(systeme.lancer).toHaveBeenCalledWith(
      'C:\\T\\transcrimoi-cli.exe',
      ['api', '--protocol-version', '1', 'capabilities'],
      expect.objectContaining({ windowsHide: true }),
    )
  })

  test('un exécutable qui ne démarre pas n’est pas utilisable', async () => {
    const lecture = lireCapacites('C:\\absent.exe')
    processus.emit('error', new Error('ENOENT'))
    expect(await lecture).toBeNull()
  })
})

describe('événements', () => {
  test('une étape commencée puis terminée', () => {
    const debut = interpreterEvenement({ event: 'phase', phase: 'asr', status: 'started', step: 4, steps: 7 }, null)
    expect(debut.avancement).toEqual({ phase: 'asr', etape: 4, etapes: 7, fraction: null })
    const fin = interpreterEvenement({ event: 'phase', phase: 'asr', status: 'completed', step: 4, steps: 7 }, debut.avancement!)
    expect(fin.avancement?.fraction).toBe(1)
  })

  test('l’encodage occupe l’essentiel de la transcription', () => {
    const courant = { phase: 'asr', etape: 4, etapes: 7, fraction: null }
    const encodage = interpreterEvenement(
      { event: 'progress', phase: 'asr', stage: 'encoding', completed: 1, total: 2, unit: 'segments' }, courant)
    const decodage = interpreterEvenement(
      { event: 'progress', phase: 'asr', stage: 'decoding', completed: 1, total: 2, unit: 'segments' }, courant)
    expect(encodage.avancement?.fraction).toBeCloseTo(0.45)
    expect(decodage.avancement?.fraction).toBeCloseTo(0.95)
  })

  test('ignore les activités non mesurables et les étapes passées', () => {
    const courant = { phase: 'diarization', etape: 5, etapes: 7, fraction: null }
    expect(interpreterEvenement({ event: 'progress', phase: 'diarization', stage: 'loading', completed: 0, total: 1, unit: 'activity' }, courant)).toEqual({})
    expect(interpreterEvenement({ event: 'progress', phase: 'asr', stage: 'encoding', completed: 1, total: 2 }, courant)).toEqual({})
  })

  test('lit le document produit et les erreurs', () => {
    expect(interpreterEvenement({ event: 'completed', output: { path: 'C:\\x.srt' } }, null)).toEqual({ sortie: 'C:\\x.srt' })
    expect(interpreterEvenement({ event: 'error', error: { message: 'Audio illisible' } }, null)).toEqual({ erreur: 'Audio illisible' })
  })
})

describe('transcription', () => {
  let dossier: string
  beforeEach(() => {
    dossier = mkdtempSync(join(tmpdir(), 'sonal-transcrimoi-'))
  })
  afterEach(() => rmSync(dossier, { recursive: true, force: true }))

  test('la requête vise un SRT pour SonalPi dans le dossier de travail', () => {
    const { requete, sortie } = ecrireRequete(dossier, 'C:\\audio\\entretien.mp3', analyserCapacites(JSON.stringify(CAPACITES))!)
    const contenu = JSON.parse(readFileSync(requete, 'utf8'))
    expect(contenu).toMatchObject({
      protocol_version: 1,
      source: 'C:\\audio\\entretien.mp3',
      output: sortie,
      work_dir: join(dossier, 'travail'),
      project_root: 'C:\\T\\_internal',
      format: 'sonal-srt',
    })
    expect(contenu.run_id).toMatch(/^[0-9a-f]{32}$/)
  })

  test('remonte l’avancement puis le document produit', async () => {
    const avancements: unknown[] = []
    const tache = executerTranscrimoi('C:\\T\\transcrimoi-cli.exe', 'C:\\req.json', (a) => avancements.push(a))
    expect(systeme.lancer.mock.calls[0][1]).toEqual(['api', '--protocol-version', '1', 'run', '--request', 'C:\\req.json'])
    processus.emettre({ event: 'started' })
    processus.emettre({ event: 'phase', phase: 'asr', status: 'started', step: 4, steps: 7 })
    processus.emettre({ event: 'progress', phase: 'asr', stage: 'encoding', completed: 2, total: 2, unit: 'segments' })
    processus.emettre({ event: 'completed', output: { path: 'C:\\sortie.srt' } })
    await processus.terminer(0)
    expect(await tache.fin).toEqual({ issue: 'reussie', sortie: 'C:\\sortie.srt' })
    expect(avancements).toEqual([
      { phase: 'asr', etape: 4, etapes: 7, fraction: null },
      { phase: 'asr', etape: 4, etapes: 7, fraction: 0.9 },
    ])
  })

  test('arrêter ferme l’entrée de Transcrimoi', async () => {
    const tache = executerTranscrimoi('C:\\T\\transcrimoi-cli.exe', 'C:\\req.json', () => undefined)
    const fermeture = vi.fn()
    processus.stdin.on('finish', fermeture)
    tache.annuler()
    await new Promise((r) => setImmediate(r))
    expect(fermeture).toHaveBeenCalled()
    await processus.terminer(130)
    expect(await tache.fin).toEqual({ issue: 'annulee' })
  })

  test('un échec rapporte le message de Transcrimoi', async () => {
    const tache = executerTranscrimoi('C:\\T\\transcrimoi-cli.exe', 'C:\\req.json', () => undefined)
    processus.stderr.write('trace technique\n')
    processus.emettre({ event: 'error', error: { code: 'processing_error', message: 'Aucune piste audio' } })
    await processus.terminer(1)
    expect(await tache.fin).toEqual({ issue: 'echec', message: 'Aucune piste audio' })
  })

  test('sans message, la dernière ligne du journal sert d’explication', async () => {
    const tache = executerTranscrimoi('C:\\T\\transcrimoi-cli.exe', 'C:\\req.json', () => undefined)
    processus.stderr.write('avant\nMémoire insuffisante\n')
    await processus.terminer(1)
    expect(await tache.fin).toEqual({ issue: 'echec', message: 'Mémoire insuffisante' })
  })
})
