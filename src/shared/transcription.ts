/**
 *  Transcription automatique d'un audio par Transcrimoi,
 *  un logiciel installé à part sur le poste et appelé par SonalPi.
 */

/** Page de téléchargement proposée quand Transcrimoi n'est pas encore installé. */
export const PAGE_TRANSCRIMOI = 'https://github.com/PUD-GA/transcrimoi/releases'

export type EtatTranscrimoi =
  /** Prêt à transcrire. */
  | { etat: 'pret'; chemin: string; version: string }
  /** Jamais indiqué sur ce poste. */
  | { etat: 'absent' }
  /** Indiqué, mais le fichier n'est plus à cet endroit. */
  | { etat: 'introuvable'; chemin: string }
  /** Le fichier existe, mais ne répond pas comme Transcrimoi. */
  | { etat: 'incompatible'; chemin: string }

/** Version de Transcrimoi que SonalPi sait installer sur ce poste. */
export interface VersionProposee {
  id: string
  /** Taille du téléchargement. */
  octets: number
  installee: boolean
  /** Vrai pour la version utilisée par les transcriptions. */
  active: boolean
}

export interface ProgressionInstallation {
  /** Version en cours d'installation. */
  id: string
  etape: 'telechargement' | 'verification' | 'decompression'
  fraction: number | null
}

export interface ProgressionTranscription {
  entretienId: string
  /** Rang de l'étape en cours, à partir de 1. */
  etape: number
  etapes: number
  libelle: string
  /** Avancement de l'étape en cours, entre 0 et 1 ; null s'il n'est pas mesurable. */
  fraction: number | null
}

export type FinTranscription =
  | { entretienId: string; issue: 'reussie'; srt: { nom: string; contenu: string } }
  | { entretienId: string; issue: 'annulee' }
  | { entretienId: string; issue: 'echec'; message: string }

export interface ApiTranscription {
  etat: () => Promise<EtatTranscrimoi>
  /** Demande où se trouve Transcrimoi ; null si l'utilisateur renonce. */
  localiser: () => Promise<EtatTranscrimoi | null>
  ouvrirPageInstallation: () => Promise<void>
  /** Versions proposées pour ce système, la version recommandée en tête. */
  versions: () => Promise<VersionProposee[]>
  /** Utilise cette version, en l'installant si besoin ; null si l'utilisateur annule. */
  installer: (id: string) => Promise<EtatTranscrimoi | null>
  annulerInstallation: () => Promise<void>
  /** Avancement de l'installation ; null quand elle se termine. */
  surInstallation: (cb: (p: ProgressionInstallation | null) => void) => () => void
  lancer: (entretienId: string, cheminAudio: string) => Promise<void>
  annuler: (entretienId: string) => Promise<void>
  surProgression: (cb: (p: ProgressionTranscription) => void) => () => void
  surFin: (cb: (f: FinTranscription) => void) => () => void
}

/** Libellés des étapes annoncées par Transcrimoi, en langage courant. */
export const LIBELLES_ETAPES: Record<string, string> = {
  backend_verification: 'Préparation',
  verification: 'Vérification de l’audio',
  audio: 'Lecture de l’audio',
  asr: 'Transcription',
  diarization: 'Repérage des locuteurs',
  assignment: 'Attribution des paroles',
  export: 'Finalisation',
}
