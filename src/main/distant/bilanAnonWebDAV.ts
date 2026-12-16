import type { ClientWebDAV } from '../webdav/client'
import { etagImportWebDAVFort } from './journalCorrespondancesWebDAV'

type Source = { contenu: string; etag: string }

// Une seule collection de textes publiés par connexion, sans copie sur disque.
const bilans = new WeakMap<ClientWebDAV, Map<string, Source>>()

/** Compare les versions du dossier, sans se fier à la seule version de corpus.crp. */
export async function ouvrirBilanWebDAV(client: ClientWebDAV) {
  const precedent = bilans.get(client)
  const reutilisables = new Map<string, Source>()
  const textes = new Map<string, Source>()
  if (precedent?.size) {
    try {
      const vus = new Set<string>()
      for (const fichier of await client.propfind('entretiens', true)) {
        const nom = fichier.chemin
        if (vus.has(nom)) {
          reutilisables.delete(nom)
          continue
        }
        vus.add(nom)
        const source = precedent.get(nom)
        if (source && fichier.lectureAutorisee && !fichier.dossier
          && etagImportWebDAVFort(fichier.etag) && fichier.etag === source.etag
          && (fichier.taille === undefined || fichier.taille === Buffer.byteLength(source.contenu))) {
          reutilisables.set(nom, source)
        }
      }
    } catch { reutilisables.clear() }
  }
  return {
    retrouver(id: string) {
      const source = reutilisables.get(`${id}.json`)
      return source && { ...source }
    },
    noter(id: string, source: Source) { textes.set(`${id}.json`, { ...source }) },
    terminer(nombre: number) {
      if (textes.size === nombre) bilans.set(client, textes)
      else bilans.delete(client)
    },
  }
}
