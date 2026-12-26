import { createHash } from 'node:crypto'
import { lireCopieBilan } from '../distant/copieBilan'
import type { DepotCommitsGitLab, FichierGitLab } from './bailGitLab'
import { TAILLE_MAX_DOCUMENT_GITLAB } from './client'

export const MAX_OCTETS_BILAN = 64 * 1024 * 1024

type ContexteBilan = { depot: DepotCommitsGitLab; store?: { readonly repertoire: string } }
type Texte = Pick<FichierGitLab, 'contenu' | 'blobId'>

// Les aperçus du même contexte partagent les textes publiés, jamais les accords ni les saisies locales.
const bilans = new WeakMap<ContexteBilan, {
  sha?: string; sourceCorpus: FichierGitLab; textes: Map<string, Texte>; octets: number
}>()

function empreinteBlob(contenu: string | Buffer) {
  return createHash('sha1').update(`blob ${Buffer.byteLength(contenu)}\0`).update(contenu).digest('hex')
}

/** Une publication confirmée remplace un texte, pas l’inventaire complet.
 *  Le prochain lecteur devra vérifier les versions, même si la branche revient au commit précédent. */
export function noterEntretienConfirmeGitLab(options: ContexteBilan, id: string, contenu: string): void {
  const bilan = bilans.get(options)
  const avant = bilan?.textes.get(id)
  if (!bilan || !avant || Buffer.byteLength(contenu) > TAILLE_MAX_DOCUMENT_GITLAB / 2) return
  const octets = bilan.octets - Buffer.byteLength(avant.contenu) + Buffer.byteLength(contenu)
  if (octets > MAX_OCTETS_BILAN) return
  const textes = new Map(bilan.textes)
  textes.set(id, { contenu, blobId: empreinteBlob(contenu) })
  bilans.set(options, { sourceCorpus: bilan.sourceCorpus, textes, octets })
}

/** Ces textes permettent d’écarter un envoi trop gros, jamais d’autoriser sa publication. */
export function sourcesEstimationGitLab(options: ContexteBilan) {
  const bilan = bilans.get(options)
  if (!bilan) return
  return { corpus: bilan.sourceCorpus.contenu, entretien: (id: string) => bilan.textes.get(id)?.contenu }
}

/** Le contrôle du contenu et la garde proviennent de la même réponse GitLab. */
export async function relireAvecGardeGitLab(options: ContexteBilan, id: string, chemin: string, sha: string): Promise<FichierGitLab | undefined> {
  const texte = bilans.get(options)?.textes.get(id)
  if (!texte || Buffer.byteLength(texte.contenu) > TAILLE_MAX_DOCUMENT_GITLAB / 2) return
  const garde = await options.depot.lireGardeFichier(chemin, sha)
  if (!garde?.sha256 || createHash('sha256').update(texte.contenu).digest('hex') !== garde.sha256) return
  return { chemin, contenu: texte.contenu, commitId: garde.commitId, executable: garde.executable }
}

/** Pour un contrôle de publication, vérifier les textes en mémoire sur le commit courant,
 *  sans prendre le catalogue ni les fichiers de travail comme sources. */
export async function ouvrirBilanGitLab(options: ContexteBilan, sha: string, dossier: string, mode: 'apercu' | 'controle' = 'apercu') {
  const precedent = bilans.get(options)
  const identique = mode === 'apercu' && precedent?.sha === sha
  const textes = new Map<string, Texte>()
  let versions: Map<string, string> | undefined
  const miroir = mode === 'apercu' && !precedent ? options.store?.repertoire : undefined
  if ((precedent || miroir) && !identique && options.depot.inventorierBlobs) {
    try { versions = await options.depot.inventorierBlobs(dossier, sha) }
    catch { /* Sans inventaire fiable, relire chaque fichier sur ce commit. */ }
  }
  return {
    sourceCorpus: identique ? { ...precedent.sourceCorpus } : undefined,
    retrouver(id: string) {
      const ancien = precedent?.textes.get(id)
      const blobId = versions?.get(`${id}.json`)
      if (ancien && identique) return ancien
      if (ancien && blobId && ancien.blobId === blobId && (mode === 'apercu' || empreinteBlob(ancien.contenu) === blobId)) return ancien
      if (!miroir || !blobId || !/^[a-f0-9]{40}$/.test(blobId)) return
      // Laisser au serveur les gros fichiers soumis à la limite du document GitLab en base64.
      const contenu = lireCopieBilan(miroir, id, TAILLE_MAX_DOCUMENT_GITLAB / 2, octets => empreinteBlob(octets) === blobId)
      if (contenu !== undefined) return { contenu, blobId }
    },
    noter(id: string, source: Texte) {
      textes.set(id, { contenu: source.contenu, blobId: source.blobId })
    },
    terminer(sourceCorpus: FichierGitLab, nombre: number, octets: number) {
      if (textes.size === nombre && octets <= MAX_OCTETS_BILAN) {
        bilans.set(options, { sha, sourceCorpus: { ...sourceCorpus }, textes, octets })
      } else bilans.delete(options)
    },
  }
}
