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

function versionStable(source: SourceBilanWebDAV | undefined, version: Version | undefined) {
  if (source?.dateStable && source.dateStable === version?.dernierModifie && correspond(source, version)) return { ...source }
}

/** Contrôle les lectures de la réservation en cours, indépendamment du cache des aperçus. */
export async function verifierLecturesReserveesWebDAV(client: ClientWebDAV) {
  const versions = await versionsLisibles(client)
  return (nom: string, source: SourceBilanWebDAV | undefined) => {
    const version = versions.get(nom)
    if (version?.taille !== undefined) return versionStable(source, version)
  }
}

/** Vérifie les textes publiés en mémoire avant une correction, sans relire le miroir de travail. */
export async function verifierVersionsPublieesWebDAV(client: ClientWebDAV) {
  const precedent = bilans.get(client)
  if (!precedent?.size) return
  const versions = await versionsLisibles(client)
  return (id: string, source = precedent.get(`${id}.json`)) => versionStable(source, versions.get(`${id}.json`))
}

/** Compare les versions du dossier, sans se fier à la seule version de corpus.crp. */
export async function ouvrirBilanWebDAV(client: ClientWebDAV, lecture: 'ordinaire' | 'directe' | 'stable' = 'ordinaire') {
  const precedent = lecture === 'directe' ? undefined : bilans.get(client)
  const miroir = lecture === 'ordinaire' && !precedent?.size ? miroirs.get(client) : undefined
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
      if (lecture === 'stable') return versionStable(source, distante)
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
