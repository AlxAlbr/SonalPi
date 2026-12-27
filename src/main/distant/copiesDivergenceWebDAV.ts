import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { EntretienFichier } from '../../shared/format'
import { ecrireFichierDurable } from '../synchronisationDossier'

// Les anciennes copies ne portaient pas d’identifiant après la session.
const NOM_COPIE = /^sessions\/([^/]+)\.divergence-([^/]+?)(?:\.copie-([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}))?\.json$/i

/** Copies privées de ce poste, hors des fichiers publiables du miroir. */
export class CopiesDivergenceWebDAV {
  constructor(private readonly dirLocal: string) {}

  proteger(id: string, sessionId: string, brut: string): boolean {
    try {
      const dossier = join(this.dirLocal, 'sessions')
      const fichier = join(dossier, `${id}.divergence-${sessionId}.copie-${randomUUID()}.json`)
      mkdirSync(dossier, { recursive: true })
      ecrireFichierDurable(fichier, brut)
      return readFileSync(fichier, 'utf8') === brut
    } catch { return false }
  }

  /** Un arrêt après la copie peut laisser le même contenu dans le miroir. */
  contient(id: string, brut: string): boolean {
    return this.lister().some(copie => {
      if (copie.id !== id) return false
      try { return readFileSync(join(this.dirLocal, copie.chemin), 'utf8') === brut }
      catch { return false }
    })
  }

  lister(): { chemin: string; id: string; sessionId: string; date: string }[] {
    try {
      return readdirSync(join(this.dirLocal, 'sessions'))
        .map(nom => NOM_COPIE.exec(`sessions/${nom}`))
        .filter((m): m is RegExpExecArray => !!m)
        .map(m => ({
          chemin: m[0],
          id: m[1],
          sessionId: m[2],
          date: statSync(join(this.dirLocal, m[0])).mtime.toISOString(),
        }))
        .sort((a, b) => (a.date < b.date ? -1 : 1))
    } catch { return [] }
  }

  lire(chemin: string): EntretienFichier | null {
    if (!NOM_COPIE.test(chemin)) return null
    try {
      return JSON.parse(readFileSync(join(this.dirLocal, chemin), 'utf8')) as EntretienFichier
    } catch { return null }
  }

  /** La suppression nécessite un choix explicite de l’utilisateur. */
  supprimer(chemin: string): void {
    if (!NOM_COPIE.test(chemin)) return
    try {
      unlinkSync(join(this.dirLocal, chemin))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }
}
