import { readFileSync } from 'node:fs'

/** Archive de Transcrimoi pour un système donné. */
export interface PaquetTranscrimoi {
  url: string
  /** Taille de l'archive, en octets. */
  octets: number
  /** Empreinte de l'archive : un fichier différent est refusé. */
  sha256: string
  /** Chemin de la ligne de commande dans l'archive. */
  executable: string
}

export interface VersionTranscrimoi {
  /** Nom affiché et nom du dossier d'installation ; unique dans la liste. */
  id: string
  /** Archives par système, par exemple « win32-x64 », « linux-x64 » ou « darwin-arm64 ». */
  paquets: Record<string, PaquetTranscrimoi>
}

/**
 *  Versions de Transcrimoi que SonalPi propose d'installer ; la première est recommandée.
 *  Seules conviennent celles qui contiennent la ligne de commande avec sa commande `api`.
 *  Tant que la liste est vide, la fenêtre d'ajout renvoie vers la page de Transcrimoi.
 */
export const VERSIONS_TRANSCRIMOI: VersionTranscrimoi[] = []

function estPaquet(v: unknown): v is PaquetTranscrimoi {
  if (typeof v !== 'object' || v === null) return false
  const p = v as Record<string, unknown>
  return typeof p.url === 'string'
    && Number.isSafeInteger(p.octets) && (p.octets as number) > 0
    && typeof p.sha256 === 'string' && /^[0-9a-f]{64}$/.test(p.sha256)
    && typeof p.executable === 'string' && p.executable !== ''
}

function estVersion(v: unknown): v is VersionTranscrimoi {
  if (typeof v !== 'object' || v === null) return false
  const { id, paquets } = v as Record<string, unknown>
  return typeof id === 'string' && /^\w[\w.-]*$/.test(id)
    && typeof paquets === 'object' && paquets !== null
    && Object.values(paquets).every(estPaquet)
}

/** Lit une liste de versions dans un fichier JSON, pour essayer une version avant de la proposer. */
export function lireVersions(chemin: string): VersionTranscrimoi[] {
  const contenu: unknown = JSON.parse(readFileSync(chemin, 'utf8'))
  if (!Array.isArray(contenu) || !contenu.every(estVersion)) {
    throw new Error(`Liste de versions de Transcrimoi invalide : ${chemin}`)
  }
  return contenu
}
