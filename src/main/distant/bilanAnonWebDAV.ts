import type { ClientWebDAV } from '../webdav/client'
import { lireCopieBilan, preuveWebDAV } from './copieBilan'
import { etagImportWebDAVFort } from './journalCorrespondancesWebDAV'
import type { MiroirWebDAV } from './miroirWebDAV'

export type SourceBilanWebDAV = { contenu: string; etag: string; dateStable?: string }
type Version = { etag: string; taille?: number; dernierModifie?: string }

// Une seule collection de textes publiés par connexion, sans copie supplémentaire sur disque.
const bilans = new WeakMap<ClientWebDAV, Map<string, SourceBilanWebDAV>>()
const miroirs = new WeakMap<ClientWebDAV, MiroirWebDAV>()

export function associerMiroirBilan(client: ClientWebDAV, miroir: MiroirWebDAV) {
  miroirs.set(client, miroir)
  bilans.delete(client)
}

/** Une entrée ambiguë, sans droit de lecture ou sans version forte impose de relire le fichier. */
async function versionsLisibles(client: ClientWebDAV) {
  const versions = new Map<string, Version>()
  const vus = new Set<string>()
  try {
    for (const fichier of await client.propfind('entretiens', true)) {
      const nom = fichier.chemin
      if (vus.has(nom)) {
        versions.delete(nom)
        continue
      }
      vus.add(nom)
      if (fichier.lectureAutorisee && !fichier.dossier && etagImportWebDAVFort(fichier.etag)) {
        versions.set(nom, { etag: fichier.etag, taille: fichier.taille, dernierModifie: fichier.dernierModifie })
      }
    }
  } catch { versions.clear() }
  return versions
}

function correspond(source: SourceBilanWebDAV, version: Version | undefined): boolean {
  return !!version && source.etag === version.etag && (version.taille === undefined || version.taille === Buffer.byteLength(source.contenu))
}

/** Vérifie les textes publiés en mémoire avant une correction, sans relire le miroir de travail. */
export async function verifierVersionsPublieesWebDAV(client: ClientWebDAV) {
  const precedent = bilans.get(client)
  if (!precedent?.size) return
  const versions = await versionsLisibles(client)
  return (id: string, source = precedent.get(`${id}.json`)) => {
    const version = versions.get(`${id}.json`)
    if (source?.dateStable && source.dateStable === version?.dernierModifie && correspond(source, version)) return { ...source }
  }
}

/** Compare les versions du dossier, sans se fier à la seule version de corpus.crp. */
export async function ouvrirBilanWebDAV(client: ClientWebDAV) {
  const precedent = bilans.get(client)
  const miroir = precedent?.size ? undefined : miroirs.get(client)
  let versions: ReturnType<MiroirWebDAV['versionsPourBilan']> | undefined
  try { versions = miroir?.versionsPourBilan() }
  catch { /* Sans manifeste fiable, seuls les téléchargements sont utilisables. */ }
  const textes = new Map<string, SourceBilanWebDAV>()
  const aCompleter = new Map<string, SourceBilanWebDAV>()
  const verifiees = precedent?.size || (versions && Object.values(versions).some(v => v.type === 'webdav-etag' && v.preuve))
    ? await versionsLisibles(client) : undefined
  return {
    retrouver(id: string): SourceBilanWebDAV | undefined {
      const nom = `${id}.json`, distante = verifiees?.get(nom)
      if (!distante) return
      const { etag, taille } = distante
      const source = precedent?.get(nom)
      if (source && correspond(source, distante)) return { ...source }
      const chemin = `entretiens/${nom}`, locale = versions?.[chemin]
      if (!miroir || locale?.type !== 'webdav-etag' || locale.valeur !== etag || !locale.preuve) return
      const contenu = lireCopieBilan(miroir.dirLocal, id, 64 * 1024 * 1024, octets =>
        (taille === undefined || taille === octets.length) && preuveWebDAV(chemin, etag, octets, locale.dateStable) === locale.preuve)
      if (contenu !== undefined) return { contenu, etag, ...(locale.dateStable && { dateStable: locale.dateStable }) }
    },
    noter(id: string, source: SourceBilanWebDAV) {
      textes.set(`${id}.json`, { ...source })
      const chemin = `entretiens/${id}.json`, locale = versions?.[chemin]
      if (locale?.type === 'webdav-etag' && !locale.preuve && locale.valeur === source.etag && etagImportWebDAVFort(source.etag)) {
        aCompleter.set(chemin, source)
      }
    },
    terminer(nombre: number) {
      if (textes.size !== nombre) { bilans.delete(client); return }
      bilans.set(client, textes)
      if (aCompleter.size) {
        try { miroir?.completerPreuvesBilan(aCompleter) }
        catch { /* L’absence de preuve imposera une relecture lors de la prochaine ouverture. */ }
      }
    },
  }
}
