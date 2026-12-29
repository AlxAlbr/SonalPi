import { createHash } from 'node:crypto'
import type { DepotCommitsGitLab } from '../../src/main/gitlab/bailGitLab'

/** Sonde limitée à une session et à une seule branche. Le commit garde sa condition de version. */
export function sonderCatalogueGitLab(depot: DepotCommitsGitLab, chemin: string, branche: string, actif: () => boolean) {
  const lire = depot.lireFichier.bind(depot)
  let copie: string | undefined
  depot.lireFichier = async (cible, ref) => {
    if (cible !== chemin || ref !== branche || !actif()) return lire(cible, ref)
    if (copie !== undefined) {
      const garde = await depot.lireGardeFichier(cible, ref)
      if (garde?.sha256 && garde.sha256 === createHash('sha256').update(copie).digest('hex')) {
        return { chemin, contenu: copie, commitId: garde.commitId, executable: garde.executable }
      }
    }
    const source = await lire(cible, ref)
    copie = source?.contenu
    return source
  }
}

/** Essai sur la première lecture seulement. La garde compare ensuite le texte à un GET complet. */
export function sonderCatalogueWebDAV(requete: typeof fetch, url: string) {
  let copie: { etag: string; texte: string } | undefined
  let premiere = false
  const lire: typeof fetch = async (entree, init) => {
    if (String(entree) !== url || init?.method !== 'GET' || !premiere) return requete(entree, init)
    premiere = false
    const entetes = new Headers(init.headers)
    const precedente = copie
    if (precedente) entetes.set('If-None-Match', precedente.etag)
    const reponse = await requete(entree, { ...init, headers: entetes })
    const etag = reponse.headers.get('etag')
    if (reponse.status === 304 && precedente) {
      if (etag && etag !== precedente.etag) return requete(entree, init)
      return new Response(precedente.texte, { headers: { ETag: precedente.etag } })
    }
    const modification = Date.parse(reponse.headers.get('last-modified') ?? '')
    const date = Date.parse(reponse.headers.get('date') ?? '')
    copie = reponse.status === 200 && etag && /^"[^"\r\n]+"$/.test(etag) && modification < date
      ? { etag, texte: await reponse.clone().text() } : undefined
    return reponse
  }
  return { lire, commencer: (actif: boolean) => { premiere = actif } }
}
