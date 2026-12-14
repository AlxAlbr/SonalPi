import type { DestinationWebDAVPublic } from './webdav'
import type { OuvertureDistante } from './distant'
import type { DemandeOuvertureGitLab } from './gitlab'

/** Ce que la copie a repris du corpus d'origine. */
export interface BilanConversion {
  entretiens: number
  audios: number
  /** Titres des entretiens dont l'audio n'a pas pu être copié. */
  audiosNonCopies: string[]
  documents: number
  /** Documents du projet laissés de côté, faute d'emplacement dans la destination. */
  documentsNonCopies: number
}

/** Refus commun aux deux sens : rien n'a été créé. */
export type RefusConversion =
  | { ok: false; raison: 'dossier-existant'; dossier: string }
  | { ok: false; raison: 'projet-non-vierge'; note: string }
  | { ok: false; raison: 'refus'; note: string }

export type ResultatConversionNextcloud =
  | { ok: true; compte: DestinationWebDAVPublic; bilan: BilanConversion }
  | RefusConversion

/** La copie GitLab est déjà ouverte : le contexte change dans le même appel. */
export type ResultatConversionGitLab =
  | { ok: true; ouverture: OuvertureDistante; bilan: BilanConversion }
  | RefusConversion

/** Dossier Nextcloud choisi pour recevoir les audios d'un corpus GitLab. */
export interface DossierMediasNextcloud {
  sessionId: string
  chemin: string
}

export type ResultatConversionLocale =
  | { ok: true; dir: string; bilan: BilanConversion }
  | RefusConversion

/** Avancement affiché pendant la copie. */
export interface ProgressionConversion {
  message: string
}

export interface ApiConversionCorpus {
  /** Copie le corpus local ouvert dans un nouveau dossier Nextcloud, sans l'ouvrir. */
  versNextcloud(sessionId: string, cheminParent: string, nomCorpus: string): Promise<ResultatConversionNextcloud>
  /** Copie le corpus local ouvert dans un projet GitLab vierge, puis ouvre la copie. */
  versGitLab(
    demande: DemandeOuvertureGitLab,
    nomCorpus: string,
    dossierMedias: DossierMediasNextcloud | null,
  ): Promise<ResultatConversionGitLab>
  /** Copie le corpus distant ouvert dans un nouveau dossier du poste, sans l'ouvrir. */
  versLocal(dossierParent: string, nomCorpus: string): Promise<ResultatConversionLocale>
  surProgression(cb: (progression: ProgressionConversion) => void): () => void
}
