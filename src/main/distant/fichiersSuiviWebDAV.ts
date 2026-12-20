import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { synchroniserDossier } from '../synchronisationDossier'

export const MAX_OCTETS_JOURNAL = 128 * 1024 * 1024

export function empreinte(contenu: string): string {
  return createHash('sha256').update(contenu).digest('hex')
}

export function lirePrive(fichier: string): string {
  if (statSync(fichier).size > MAX_OCTETS_JOURNAL) throw new Error('Suivi trop volumineux')
  return readFileSync(fichier, 'utf8')
}

/** Le fichier précédent reste disponible tant que son remplaçant n’est pas écrit en entier. */
export function ecrirePrive(fichier: string, contenu: string): void {
  if (Buffer.byteLength(contenu) > MAX_OCTETS_JOURNAL) throw new Error('Cette correction est trop volumineuse pour être conservée et reprise en sécurité.')
  const temporaire = `${fichier}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporaire, contenu, { encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true })
    renameSync(temporaire, fichier)
    synchroniserDossier(dirname(fichier))
  } catch (e) {
    rmSync(temporaire, { force: true })
    throw e
  }
}

export function versionFichier(fichier: string): string {
  const s = statSync(fichier, { bigint: true })
  return `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`
}
