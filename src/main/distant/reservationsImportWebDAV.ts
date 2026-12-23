import { ProviderFilesLock } from '../verrous/providerFilesLock'
import { ProviderPutConditionnel } from '../verrous/providerPutConditionnel'
import { MARGE_DERIVE_S, PERIODE_BATTEMENT_MS, type VerrouProvider } from '../verrous/types'
import type { ClientWebDAV, EntreePropfind } from '../webdav/client'

export type ReservationImport = {
  provider: VerrouProvider
  chemin: string
  cible: string
  echeance: number
  preuve?: Awaited<ReturnType<ProviderPutConditionnel['preuveStable']>>
}

/** En cas de doute, le renouvellement individuel reste obligatoire. */
async function observer(client: ClientWebDAV, dossier: string) {
  const entrees = new Map<string, EntreePropfind | undefined>()
  try {
    for (const e of await client.propfind(dossier, true, true)) {
      const chemin = `${dossier}/${e.chemin}`
      const utilisable = !entrees.has(chemin) && !e.dossier && e.lectureAutorisee && e.ecritureAutorisee
      entrees.set(chemin, utilisable ? e : undefined)
    }
  } catch { entrees.clear() }
  return entrees
}

/** La consultation du dossier ne prolonge jamais un droit. */
async function toujoursDetenue(client: ClientWebDAV, v: ReservationImport, entree: EntreePropfind, debut: number) {
  if (v.provider instanceof ProviderFilesLock) {
    const reservation = entree.reservationNative
    if (!reservation || reservation.detenteur !== client.config.identifiants.utilisateur) return false
    v.echeance = Math.min(v.echeance, debut + reservation.resteMs)
    return true
  }
  if (!(v.provider instanceof ProviderPutConditionnel) || !entree.dernierModifie || entree.taille === undefined || !entree.etag) return false
  // Après chaque écriture du verrou, relire la signature avant de se fier à sa version.
  v.preuve ??= await v.provider.preuveStable(v.chemin)
  return !!v.preuve && v.preuve.etag === entree.etag && v.preuve.date === entree.dernierModifie && v.preuve.taille === entree.taille
}

/** Le premier envoi contrôle tous les droits individuellement.
 *  Ensuite, toujours renouveler le corpus, la cible et les droits proches de leur échéance. */
export async function maintenirReservationsImport(client: ClientWebDAV, verrous: ReservationImport[],
  cible: string, premier: boolean, maintenant: () => number) {
  // Anticiper le renouvellement sans attendre la marge de dérive des horloges.
  const marge = MARGE_DERIVE_S * 1000 + PERIODE_BATTEMENT_MS
  const proche = (v: ReservationImport) => maintenant() + marge >= v.echeance
  const renouveler = (v: ReservationImport) => v.cible === 'corpus.crp' || v.cible === cible || proche(v)
  const groupables = premier ? [] : verrous.filter(v => !renouveler(v))
  const dossier = groupables[0]?.chemin.split('/')[0]
  const avantListe = maintenant()
  const liste = groupables.length >= 3 ? await observer(client, dossier) : undefined
  for (const v of verrous) {
    const entree = liste?.get(v.chemin)
    if (entree && !renouveler(v) && await toujoursDetenue(client, v, entree, avantListe) && !proche(v)) continue
    const debut = maintenant(), battement = await v.provider.battre(v.chemin)
    if (!battement.ok) throw new Error('Le verrou n’est plus garanti.')
    v.echeance = debut + battement.dureeGarantieMs
    v.preuve = undefined
  }
}
