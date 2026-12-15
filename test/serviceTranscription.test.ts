import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ServiceTranscription, versionLigneDeCommande } from '../src/main/transcription/service'
import type { AvancementTranscrimoi, IssueTranscrimoi } from '../src/main/transcription/transcrimoi'
import type { FinTranscription, ProgressionTranscription } from '../src/shared/transcription'

const CAPACITES = { version: '0.5.0', racine: 'C:\\T\\_internal', moteur: 'C:\\T\\_internal\\build\\engine-build.json' }

let racine: string
let executable: string
let audio: string
beforeEach(() => {
  racine = mkdtempSync(join(tmpdir(), 'sonal-service-transcription-'))
  executable = join(racine, 'transcrimoi-cli.exe')
  audio = join(racine, 'entretien.mp3')
  writeFileSync(executable, '')
  writeFileSync(audio, '')
})
afterEach(() => rmSync(racine, { recursive: true, force: true }))

/** Tâche simulée : le test décide de l'avancement et de l'issue. */
function fausseExecution() {
  let terminer!: (issue: IssueTranscrimoi) => void
  let avancer!: (a: AvancementTranscrimoi) => void
  const annuler = vi.fn(() => terminer({ issue: 'annulee' }))
  const executer = vi.fn((_exe: string, _requete: string, surAvancement: (a: AvancementTranscrimoi) => void) => {
    avancer = surAvancement
    return { fin: new Promise<IssueTranscrimoi>((r) => { terminer = r }), annuler }
  })
  return { executer, annuler, terminer: (i: IssueTranscrimoi) => terminer(i), avancer: (a: AvancementTranscrimoi) => avancer(a) }
}

function creerService(chemin: string | undefined, execution = fausseExecution()) {
  const memoire = { chemin }
  const lireCapacites = vi.fn(async () => CAPACITES)
  const service = new ServiceTranscription({
    lireChemin: () => memoire.chemin,
    memoriserChemin: (c) => { memoire.chemin = c },
    dossierTravail: join(racine, 'transcriptions'),
    lireCapacites,
    executer: execution.executer,
  })
  return { service, memoire, lireCapacites, execution }
}

function emetteur() {
  const progressions: ProgressionTranscription[] = []
  let resoudre!: (f: FinTranscription) => void
  const fin = new Promise<FinTranscription>((r) => { resoudre = r })
  return { progressions, fin, emettre: { progression: (p: ProgressionTranscription) => progressions.push(p), fin: (f: FinTranscription) => resoudre(f) } }
}

describe('emplacement de Transcrimoi', () => {
  test('absent tant que rien n’est indiqué', async () => {
    expect(await creerService(undefined).service.etat()).toEqual({ etat: 'absent' })
  })

  test('introuvable si le fichier a disparu', async () => {
    const chemin = join(racine, 'parti.exe')
    expect(await creerService(chemin).service.etat()).toEqual({ etat: 'introuvable', chemin })
  })

  test('incompatible si le fichier ne répond pas comme Transcrimoi', async () => {
    const { service, memoire, lireCapacites } = creerService(undefined)
    lireCapacites.mockResolvedValueOnce(null as never)
    expect(await service.adopter(executable)).toEqual({ etat: 'incompatible', chemin: executable })
    expect(memoire.chemin).toBeUndefined()
  })

  test('mémorise un Transcrimoi vérifié, une seule vérification suffit', async () => {
    const { service, memoire, lireCapacites } = creerService(undefined)
    expect(await service.adopter(executable)).toEqual({ etat: 'pret', chemin: executable, version: '0.5.0' })
    expect(memoire.chemin).toBe(executable)
    await service.etat()
    expect(lireCapacites).toHaveBeenCalledTimes(1)
  })

  test('l’application graphique désignée renvoie vers sa ligne de commande voisine', () => {
    const graphique = join(racine, 'Transcrimoi.exe')
    expect(versionLigneDeCommande(graphique, 'win32')).toBe(executable)
    expect(versionLigneDeCommande(join(racine, 'autre.exe'), 'win32')).toBe(join(racine, 'autre.exe'))
  })
})

describe('transcription d’un entretien', () => {
  test('remonte l’avancement en langage courant puis le texte produit', async () => {
    const { service, execution } = creerService(executable)
    const suivi = emetteur()
    await service.lancer('e1', audio, suivi.emettre)
    expect(service.enCours('e1')).toBe(true)

    execution.avancer({ phase: 'diarization', etape: 5, etapes: 7, fraction: 0.5 })
    expect(suivi.progressions).toEqual([
      { entretienId: 'e1', etape: 5, etapes: 7, libelle: 'Repérage des locuteurs', fraction: 0.5 },
    ])

    const requete = execution.executer.mock.calls[0][1]
    const sortie = join(requete, '..', 'transcription.srt')
    writeFileSync(sortie, '1\n00:00:00,000 --> 00:00:01,000\nSpeaker 0: Bonjour.\n')
    execution.terminer({ issue: 'reussie', sortie })
    expect(await suivi.fin).toEqual({
      entretienId: 'e1',
      issue: 'reussie',
      srt: { nom: 'transcription.srt', contenu: '1\n00:00:00,000 --> 00:00:01,000\nSpeaker 0: Bonjour.\n' },
    })
    expect(service.enCours('e1')).toBe(false)
    // La copie de travail de l'audio ne reste pas sur le poste.
    expect(readdirSync(join(racine, 'transcriptions'))).toEqual([])
  })

  test('une seule transcription à la fois pour un entretien', async () => {
    const { service } = creerService(executable)
    await service.lancer('e1', audio, emetteur().emettre)
    await expect(service.lancer('e1', audio, emetteur().emettre)).rejects.toThrow('déjà en cours')
  })

  test('refuse sans Transcrimoi ou sans audio', async () => {
    await expect(creerService(undefined).service.lancer('e1', audio, emetteur().emettre)).rejects.toThrow('n’est pas disponible')
    await expect(creerService(executable).service.lancer('e1', join(racine, 'absent.mp3'), emetteur().emettre))
      .rejects.toThrow('audio est introuvable')
  })

  test('l’arrêt est rapporté comme une annulation', async () => {
    const { service, execution } = creerService(executable)
    const suivi = emetteur()
    await service.lancer('e1', audio, suivi.emettre)
    service.annuler('e1')
    expect(execution.annuler).toHaveBeenCalled()
    expect(await suivi.fin).toEqual({ entretienId: 'e1', issue: 'annulee' })
  })

  test('la fermeture de l’application arrête les transcriptions en cours', async () => {
    const { service, execution } = creerService(executable)
    await service.lancer('e1', audio, emetteur().emettre)
    await service.toutAnnuler()
    expect(execution.annuler).toHaveBeenCalled()
  })

  test('un document produit illisible devient un échec', async () => {
    const { service, execution } = creerService(executable)
    const suivi = emetteur()
    await service.lancer('e1', audio, suivi.emettre)
    execution.terminer({ issue: 'reussie', sortie: join(racine, 'nulle-part.srt') })
    expect((await suivi.fin).issue).toBe('echec')
  })

  test('repart d’un dossier de travail propre', async () => {
    const { service, execution } = creerService(executable)
    await service.lancer('e1', audio, emetteur().emettre)
    const dossier = join(execution.executer.mock.calls[0][1], '..')
    mkdirSync(join(dossier, 'reste'), { recursive: true })
    execution.terminer({ issue: 'annulee' })
    await new Promise((r) => setImmediate(r))
    await service.lancer('e1', audio, emetteur().emettre)
    expect(existsSync(join(dossier, 'reste'))).toBe(false)
  })
})
