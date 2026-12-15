import { describe, expect, test, vi } from 'vitest'
import { useTranscriptionAuto } from '../src/renderer/composables/corpus/useTranscriptionAuto'
import type { ApiTranscription, EtatTranscrimoi, FinTranscription, ProgressionInstallation, ProgressionTranscription, VersionProposee } from '../src/shared/transcription'

const PRET: EtatTranscrimoi = { etat: 'pret', chemin: 'C:\\T\\transcrimoi-cli.exe', version: '0.5.0' }

function fausseApi() {
  let progression!: (p: ProgressionTranscription) => void
  let fin!: (f: FinTranscription) => void
  let installation!: (p: ProgressionInstallation | null) => void
  const api = {
    etat: vi.fn(async (): Promise<EtatTranscrimoi> => ({ etat: 'absent' })),
    localiser: vi.fn(async (): Promise<EtatTranscrimoi | null> => PRET),
    ouvrirPageInstallation: vi.fn(async () => undefined),
    versions: vi.fn(async (): Promise<VersionProposee[]> => []),
    installer: vi.fn(async (): Promise<EtatTranscrimoi | null> => PRET),
    annulerInstallation: vi.fn(async () => undefined),
    surInstallation: vi.fn((cb) => { installation = cb; return () => undefined }),
    lancer: vi.fn(async () => undefined),
    annuler: vi.fn(async () => undefined),
    surProgression: vi.fn((cb) => { progression = cb; return () => undefined }),
    surFin: vi.fn((cb) => { fin = cb; return () => undefined }),
  } satisfies ApiTranscription
  return { api, installation: (p: ProgressionInstallation | null) => installation(p), progression: (p: ProgressionTranscription) => progression(p), fin: (f: FinTranscription) => fin(f) }
}

const SRT = { nom: 'transcription.srt', contenu: '1\n00:00:00,000 --> 00:00:01,000\nSpeaker 0: Bonjour.\n' }
const attendre = () => new Promise((r) => setTimeout(r, 0))

function creer(texteDeja = false) {
  const faux = fausseApi()
  const appliquerSrt = vi.fn(async () => null as string | null)
  const texteEntretienPresent = vi.fn(async () => texteDeja)
  const audioLocal = vi.fn((id: string) => (id === 'sans-audio' ? null : `C:\\${id}.mp3`))
  const t = useTranscriptionAuto({ appliquerSrt, texteEntretienPresent, audioLocal, api: faux.api })
  return { ...faux, ...t, appliquerSrt, texteEntretienPresent }
}

describe('transcription automatique côté interface', () => {
  test('suit l’avancement puis remplit l’entretien vide', async () => {
    const t = creer()
    await t.lancerTranscription('e1', 'C:\\a.mp3')
    expect(t.api.lancer).toHaveBeenCalledWith('e1', 'C:\\a.mp3')
    expect(t.suivisTranscription.value.e1).toEqual({ etat: 'en-cours', progression: null })

    const p = { entretienId: 'e1', etape: 4, etapes: 7, libelle: 'Transcription', fraction: 0.4 }
    t.progression(p)
    expect(t.suivisTranscription.value.e1).toEqual({ etat: 'en-cours', progression: p })

    t.fin({ entretienId: 'e1', issue: 'reussie', srt: SRT })
    await attendre()
    expect(t.appliquerSrt).toHaveBeenCalledWith('e1', SRT)
    expect(t.suivisTranscription.value.e1).toBeUndefined()
  })

  test('demande avant de remplacer un texte saisi entre-temps', async () => {
    const t = creer(true)
    await t.lancerTranscription('e1', 'C:\\a.mp3')
    t.fin({ entretienId: 'e1', issue: 'reussie', srt: SRT })
    await attendre()
    expect(t.appliquerSrt).not.toHaveBeenCalled()
    expect(t.suivisTranscription.value.e1).toEqual({ etat: 'a-confirmer', srt: SRT })

    await t.confirmerTranscription('e1')
    expect(t.appliquerSrt).toHaveBeenCalledWith('e1', SRT)
    expect(t.suivisTranscription.value.e1).toBeUndefined()
  })

  test('un refus au lancement ou un échec reste affiché jusqu’à fermeture', async () => {
    const t = creer()
    t.api.lancer.mockRejectedValueOnce(new Error("Error invoking remote method 'transcription:lancer': Error: Le fichier audio est introuvable."))
    await t.lancerTranscription('e1', 'C:\\a.mp3')
    expect(t.suivisTranscription.value.e1).toEqual({ etat: 'echec', message: 'Le fichier audio est introuvable.' })
    t.oublierTranscription('e1')
    expect(t.suivisTranscription.value.e1).toBeUndefined()

    await t.lancerTranscription('e2', 'C:\\b.mp3')
    t.fin({ entretienId: 'e2', issue: 'echec', message: 'Aucune piste audio' })
    await attendre()
    expect(t.suivisTranscription.value.e2).toEqual({ etat: 'echec', message: 'Aucune piste audio' })
  })

  test('un import impossible du texte produit devient un échec', async () => {
    const t = creer()
    t.appliquerSrt.mockResolvedValueOnce('SRT vide ou illisible')
    await t.lancerTranscription('e1', 'C:\\a.mp3')
    t.fin({ entretienId: 'e1', issue: 'reussie', srt: SRT })
    await attendre()
    expect(t.suivisTranscription.value.e1).toEqual({ etat: 'echec', message: 'SRT vide ou illisible' })
  })

  test('l’arrêt retire le suivi sans message', async () => {
    const t = creer()
    await t.lancerTranscription('e1', 'C:\\a.mp3')
    t.arreterTranscription('e1')
    expect(t.api.annuler).toHaveBeenCalledWith('e1')
    // Un dernier avancement reçu pendant l'arrêt n'autorise pas une seconde demande.
    const p = { entretienId: 'e1', etape: 4, etapes: 7, libelle: 'Transcription', fraction: 0.4 }
    t.progression(p)
    t.arreterTranscription('e1')
    expect(t.api.annuler).toHaveBeenCalledTimes(1)
    expect(t.suivisTranscription.value.e1).toEqual({ etat: 'en-cours', progression: p, arretDemande: true })
    t.fin({ entretienId: 'e1', issue: 'annulee' })
    await attendre()
    expect(t.suivisTranscription.value.e1).toBeUndefined()
  })

  test('un entretien existant se transcrit depuis son audio', async () => {
    const t = creer()
    t.api.etat.mockResolvedValue(PRET)
    expect(t.transcriptionPossible('sans-audio')).toBe(false)
    await t.demanderTranscription('sans-audio')
    expect(t.api.lancer).not.toHaveBeenCalled()

    expect(t.transcriptionPossible('e1')).toBe(true)
    const demande = t.demanderTranscription('e1')
    expect(t.transcriptionEnCours('e1')).toBe(true)
    expect(t.transcriptionPossible('e1')).toBe(false)
    await demande
    expect(t.api.lancer).toHaveBeenCalledExactlyOnceWith('e1', 'C:\\e1.mp3')
    expect(t.transcriptionAPreparer.value).toBeNull()
  })

  test('sans Transcrimoi, la demande ouvre son installation', async () => {
    const t = creer()
    await t.demanderTranscription('e1')
    expect(t.api.lancer).not.toHaveBeenCalled()
    expect(t.transcriptionEnCours('e1')).toBe(false)
    expect(t.transcriptionAPreparer.value).toBe('e1')
  })

  test('un arrêt demandé avant le départ est respecté, un texte présent aussi', async () => {
    const t = creer()
    t.api.etat.mockResolvedValue(PRET)
    const demande = t.demanderTranscription('e1')
    t.arreterTranscription('e1')
    await demande
    expect(t.api.lancer).not.toHaveBeenCalled()
    expect(t.suivisTranscription.value.e1).toBeUndefined()

    const avecTexte = creer(true)
    avecTexte.api.etat.mockResolvedValue(PRET)
    await avecTexte.demanderTranscription('e1')
    expect(avecTexte.api.lancer).not.toHaveBeenCalled()
    expect(avecTexte.suivisTranscription.value.e1?.etat).toBe('echec')
  })

  test('indiquer l’emplacement met à jour l’état', async () => {
    const t = creer()
    expect(await t.actualiserEtatTranscrimoi()).toEqual({ etat: 'absent' })
    await t.localiserTranscrimoi()
    expect(t.etatTranscrimoi.value?.etat).toBe('pret')
  })

  test('installer une version précise actualise la liste et l’état', async () => {
    const t = creer()
    t.api.versions.mockResolvedValue([{ id: '0.5.1', octets: 10, installee: true, active: true }])
    const installation = t.installerTranscrimoi('0.5.1')
    const p = { id: '0.5.1', etape: 'telechargement' as const, fraction: 0.2 }
    t.installation(p)
    expect(t.installationTranscrimoi.value).toEqual(p)
    t.installation(null)
    await installation
    expect(t.api.installer).toHaveBeenCalledWith('0.5.1')
    expect(t.installationTranscrimoi.value).toBeNull()
    expect(t.etatTranscrimoi.value?.etat).toBe('pret')
    expect(t.versionsTranscrimoi.value[0].active).toBe(true)
  })

  test('une version refusée ou une annulation garde celle qui fonctionnait', async () => {
    const t = creer()
    t.api.etat.mockResolvedValue(PRET)
    t.api.localiser.mockResolvedValueOnce({ etat: 'incompatible', chemin: 'C:\\autre.exe' })
    expect((await t.localiserTranscrimoi())?.etat).toBe('incompatible')
    expect(t.etatTranscrimoi.value).toEqual(PRET)
    t.api.installer.mockResolvedValueOnce(null)
    await t.installerTranscrimoi('0.6.0')
    expect(t.etatTranscrimoi.value).toEqual(PRET)
  })
})
