import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Le bilan utilise les octets contrôlés, jamais une seconde lecture du fichier de travail. */
export function lireCopieBilan(dir: string, id: string, maximum: number, conforme: (octets: Buffer) => boolean): string | undefined {
  if (!id || id === '.' || id === '..' || /[/\\:\0]/.test(id)) return
  try {
    const fichier = join(dir, 'entretiens', `${id}.json`)
    const info = lstatSync(fichier)
    if (!info.isFile() || !info.size || info.size > maximum) return
    const octets = readFileSync(fichier)
    if (octets.length === info.size && conforme(octets)) return octets.toString('utf8')
  } catch { /* Une copie absente ou inaccessible impose de consulter le serveur. */ }
}

/** Lie le texte publié à son chemin et à la version reçue avec ce texte. */
export function preuveWebDAV(chemin: string, etag: string, contenu: string | Buffer, dateStable?: string): string {
  const version = dateStable ? [chemin, etag, dateStable] : [chemin, etag]
  return createHash('sha256').update(JSON.stringify(version)).update(contenu).digest('hex')
}
