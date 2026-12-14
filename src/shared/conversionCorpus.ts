import type { DestinationWebDAVPublic } from './webdav'

/** Ce que la copie a repris du corpus d'origine. */
export interface BilanConversion {
  entretiens: number
  audios: number
  /** Titres des entretiens dont l'audio n'a pas pu être copié. */
  audiosNonCopies: string[]
  documents: number
}

/** Refus commun aux deux sens : rien n'a été créé. */
export type RefusConversion =
  | { ok: false; raison: 'dossier-existant'; dossier: string }
  | { ok: false; raison: 'refus'; note: string }

export type ResultatConversionNextcloud =
  | { ok: true; compte: DestinationWebDAVPublic; bilan: BilanConversion }
  | RefusConversion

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
  /** Copie le corpus Nextcloud ouvert dans un nouveau dossier du poste, sans l'ouvrir. */
  versLocal(dossierParent: string, nomCorpus: string): Promise<ResultatConversionLocale>
  surProgression(cb: (progression: ProgressionConversion) => void): () => void
}
