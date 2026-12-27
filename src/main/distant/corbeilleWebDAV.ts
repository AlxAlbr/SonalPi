import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { basename, join } from 'node:path'
import { ErreurHttp, type ClientWebDAV } from '../webdav/client'

type Archivage = { etat: 'deplace' | 'absent' | 'incertain'; destination: string }

/** Déplace un entretien déjà retiré du catalogue, sous les réservations de la transaction. */
export class CorbeilleWebDAV {
  constructor(
    private readonly client: ClientWebDAV,
    private readonly dirLocal: string,
    private readonly etagServeurDe: (chemin: string) => Promise<string | null>,
  ) {}

  async deplacer(id: string): Promise<Archivage> {
    const source = `entretiens/${id}.json`
    let destination = `corbeille/${id}.json`
    if (await this.etagServeurDe(destination) !== null) {
      destination = `corbeille/${id}.copie-${Math.random().toString(36).slice(2, 10)}.json`
    }
    try {
      await this.client.deplacer(source, destination)
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 404) return { etat: 'absent', destination }
      if (!await this.deplacementConfirme(source, destination)) return { etat: 'incertain', destination }
    }
    return { etat: 'deplace', destination }
  }

  /** Après une réponse perdue, vérifier les deux emplacements sans rejouer le déplacement. */
  private async deplacementConfirme(source: string, destination: string): Promise<boolean> {
    try {
      const [etagSource, etagDestination] = await Promise.all([
        this.etagServeurDe(source),
        this.etagServeurDe(destination),
      ])
      return etagSource === null && etagDestination !== null
    } catch {
      return false
    }
  }

  archiverOrphelinLocal(id: string, destinationDistante: string): void {
    const source = join(this.dirLocal, 'entretiens', `${id}.json`)
    if (!existsSync(source)) return
    const dossier = join(this.dirLocal, 'corbeille-miroir', 'entretiens')
    mkdirSync(dossier, { recursive: true })
    let destination = join(dossier, basename(destinationDistante))
    if (existsSync(destination)) destination += `.copie-${Math.random().toString(36).slice(2, 10)}`
    renameSync(source, destination)
  }
}
