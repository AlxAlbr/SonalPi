import { ref } from 'vue'
import { nettoyerMessage } from '../../erreurs'
import type {
  ApiTranscription,
  EtatTranscrimoi,
  FinTranscription,
  ProgressionInstallation,
  ProgressionTranscription,
  VersionProposee,
} from '../../../shared/transcription'

export type SuiviTranscription =
  | { etat: 'en-cours'; progression: ProgressionTranscription | null }
  /** Le texte a été modifié pendant la transcription : on demande avant de le remplacer. */
  | { etat: 'a-confirmer'; srt: { nom: string; contenu: string } }
  | { etat: 'echec'; message: string }

/**
 *  Transcription automatique des entretiens par Transcrimoi.
 *  Le texte obtenu entre dans l'entretien comme un SRT assigné à la main.
 */
export function useTranscriptionAuto(deps: {
  appliquerSrt: (id: string, fichier: { nom: string; contenu: string }) => Promise<string | null>
  texteEntretienPresent: (id: string) => Promise<boolean>
  api?: ApiTranscription
}) {
  const api = deps.api ?? window.sonal.transcription
  const etatTranscrimoi = ref<EtatTranscrimoi | null>(null)
  const versionsTranscrimoi = ref<VersionProposee[]>([])
  /** Installation en cours ; elle continue si l'utilisateur ferme la fenêtre d'ajout. */
  const installationTranscrimoi = ref<ProgressionInstallation | null>(null)
  const suivisTranscription = ref<Record<string, SuiviTranscription>>({})

  function poser(id: string, suivi: SuiviTranscription | null): void {
    const suivis = { ...suivisTranscription.value }
    if (suivi) suivis[id] = suivi
    else delete suivis[id]
    suivisTranscription.value = suivis
  }

  async function actualiserEtatTranscrimoi(): Promise<EtatTranscrimoi> {
    const [etat, versions] = await Promise.all([api.etat(), api.versions()])
    etatTranscrimoi.value = etat
    versionsTranscrimoi.value = versions
    return etat
  }

  async function localiserTranscrimoi(): Promise<EtatTranscrimoi | null> {
    return adopter(await api.localiser())
  }

  /** Un choix refusé ou annulé laisse en place le Transcrimoi qui fonctionnait. */
  async function adopter(choix: EtatTranscrimoi | null): Promise<EtatTranscrimoi | null> {
    const actuel = await actualiserEtatTranscrimoi()
    if (choix && (choix.etat === 'pret' || actuel.etat !== 'pret')) etatTranscrimoi.value = choix
    return choix
  }

  /** Utilise une version précise de Transcrimoi, en l'installant si besoin. */
  async function installerTranscrimoi(id: string): Promise<EtatTranscrimoi | null> {
    return adopter(await api.installer(id))
  }

  function annulerInstallationTranscrimoi(): void {
    void api.annulerInstallation()
  }

  function ouvrirPageTranscrimoi(): void {
    void api.ouvrirPageInstallation()
  }

  async function lancerTranscription(id: string, cheminAudio: string): Promise<void> {
    poser(id, { etat: 'en-cours', progression: null })
    try {
      await api.lancer(id, cheminAudio)
    } catch (erreur) {
      poser(id, { etat: 'echec', message: nettoyerMessage(erreur) })
    }
  }

  function arreterTranscription(id: string): void {
    void api.annuler(id)
  }

  function oublierTranscription(id: string): void {
    poser(id, null)
  }

  async function integrer(id: string, srt: { nom: string; contenu: string }): Promise<void> {
    const erreur = await deps.appliquerSrt(id, srt)
    poser(id, erreur ? { etat: 'echec', message: erreur } : null)
  }

  /** Remplace le texte modifié entre-temps, après accord de l'utilisateur. */
  async function confirmerTranscription(id: string): Promise<void> {
    const suivi = suivisTranscription.value[id]
    if (suivi?.etat === 'a-confirmer') await integrer(id, suivi.srt)
  }

  async function surFin(fin: FinTranscription): Promise<void> {
    const id = fin.entretienId
    if (fin.issue === 'annulee') poser(id, null)
    else if (fin.issue === 'echec') poser(id, { etat: 'echec', message: fin.message })
    else if (await deps.texteEntretienPresent(id)) poser(id, { etat: 'a-confirmer', srt: fin.srt })
    else await integrer(id, fin.srt)
  }

  api.surInstallation((progression) => {
    installationTranscrimoi.value = progression
  })
  api.surProgression((progression) => {
    poser(progression.entretienId, { etat: 'en-cours', progression })
  })
  api.surFin((fin) => {
    void surFin(fin)
  })

  return {
    etatTranscrimoi,
    versionsTranscrimoi,
    installationTranscrimoi,
    installerTranscrimoi,
    annulerInstallationTranscrimoi,
    suivisTranscription,
    actualiserEtatTranscrimoi,
    localiserTranscrimoi,
    ouvrirPageTranscrimoi,
    lancerTranscription,
    arreterTranscription,
    oublierTranscription,
    confirmerTranscription,
  }
}
