import type { ClientWebDAV } from '../webdav/client'
import { preuveWebDAV } from './copieBilan'
import { etagImportWebDAVFort } from './journalCorrespondancesWebDAV'
import type {
  EntreeLectureDistante,
  LectureDistante,
} from './lecture'

/** Adapte les lectures WebDAV au contrat consommé par le miroir. */
export class LecteurWebDAV implements LectureDistante {
  constructor(private readonly client: ClientWebDAV) {}

  async inventorier(dossierRelatif: string): Promise<EntreeLectureDistante[]> {
    return (await this.client.propfind(dossierRelatif)).map((entree) => ({
      chemin: entree.chemin,
      dossier: entree.dossier,
      empreinte: entree.etag
        ? { type: 'webdav-etag', valeur: entree.etag }
        : null,
      taille: entree.taille,
    }))
  }

  async lireTexteAvecEmpreinte(chemin: string, signal?: AbortSignal) {
    const { contenu, etag, dateStable } = await this.client.getTexteAvecEtag(chemin, true, signal)
    const empreinte = etagImportWebDAVFort(etag)
      ? { type: 'webdav-etag' as const, valeur: etag, preuve: preuveWebDAV(chemin, etag, contenu, dateStable), dateStable }
      : null
    return { contenu, empreinte }
  }

  lireTexte(cheminRelatif: string): Promise<string> {
    return this.client.getTexte(cheminRelatif)
  }
}
