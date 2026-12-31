import { randomUUID } from 'node:crypto'
import { analyserContenu, operationDuVerrou } from '../verrous/providerPutConditionnel'
import { estVerrouLibre } from '../verrous/types'
import { ErreurHttp, type ClientWebDAV } from '../webdav/client'
import { etagWebDAVFort, idWebDAVSain } from '../webdav/validation'

const catalogue = 'verrous/corpus.lock.json'
const prefixe = 'usage-regle-'
const indisponible = 'Impossible de vérifier les décisions de pseudonymisation en cours. Réessayez dans un instant.'

export interface UsagesReglesWebDAV { regles: string[]; etag: string }

async function lireSiPresent(client: ClientWebDAV, chemin: string) {
  try { return await client.getTexteAvecEtag(chemin) }
  catch (e) {
    if (e instanceof ErreurHttp && e.statut === 404) return null
    throw e
  }
}

/** Chaque envoi annonce ses propres règles avant de vérifier si un retrait a commencé.
 *  Deux entretiens peuvent annoncer la même règle sans se réserver mutuellement. */
export async function annoncerUsages(client: ClientWebDAV, chemin: string, usages: UsagesReglesWebDAV) {
  const id = /^entretiens\/([^/]+)\.json$/.exec(chemin)?.[1]
  if (!id || !idWebDAVSain(id) || !etagWebDAVFort(usages.etag)) throw new Error(indisponible)
  const nom = `verrous/${prefixe}${randomUUID()}.json`
  const contenu = JSON.stringify({ id, ...usages })
  // En cas de réponse perdue, reconnaître notre annonce sans la créer une seconde fois.
  let version = await client.putTexte(nom, contenu, { ifNoneMatch: '*' }).catch(e => {
    if (e instanceof ErreurHttp && e.statut === 412) throw new Error(indisponible)
    return null
  })
  if (!etagWebDAVFort(version)) {
    const relue = await lireSiPresent(client, nom)
    if (relue?.contenu !== contenu || !etagWebDAVFort(relue.etag)) throw new Error(indisponible)
    version = relue.etag
  }
  return {
    async verifier() {
      const prise = await lireSiPresent(client, catalogue)
      if (!prise || estVerrouLibre(prise.contenu)) return
      const titulaire = analyserContenu(prise.contenu)
      const regle = titulaire?.regleProtegee
      if (regle === null || (regle !== undefined && !usages.regles.includes(regle))) return
      const operation = titulaire && operationDuVerrou(titulaire.sessionId)
      if (regle === undefined && (operation === 'garde' || operation === 'theme' || operation === 'import')) return
      throw new Error('Une modification du corpus est en cours. Votre saisie est conservée. Réessayez de publier dans un instant.')
    },
    async terminer() {
      // Une annonce non effacée sera vérifiée avec la version de l’entretien lors du prochain retrait.
      await client.supprimer(nom, version).catch(() => {})
    },
  }
}

/** Sous réservation du catalogue, contrôler les envois déjà engagés avant de relire les entretiens.
 *  Une annonce n’expire pas avec le temps : un envoi retardé peut encore être accepté. */
export async function verifierUsagesEnCours(client: ClientWebDAV, regle: string) {
  const fichiers = await client.propfind('verrous', true)
  if (!fichiers.some(f => f.chemin === 'corpus.lock.json' && !f.dossier)) throw new Error(indisponible)
  for (const f of fichiers) {
    if (!f.chemin.startsWith(prefixe) || !f.chemin.endsWith('.json') || f.chemin.endsWith('.lock.json')) continue
    if (f.dossier || !idWebDAVSain(f.chemin)) throw new Error(indisponible)
    const nom = `verrous/${f.chemin}`
    const lu = await lireSiPresent(client, nom)
    if (!lu) continue
    let a
    try { a = JSON.parse(lu.contenu) } catch { throw new Error(indisponible) }
    if (typeof a?.id !== 'string' || !idWebDAVSain(a.id) || !etagWebDAVFort(a.etag)
      || !Array.isArray(a.regles) || !a.regles.length || !a.regles.every((r: unknown) => typeof r === 'string' && r.trim())) throw new Error(indisponible)
    if (!a.regles.includes(regle)) continue
    const source = await client.getTexteAvecEtag(`entretiens/${a.id}.json`)
    if (!etagWebDAVFort(source.etag) || source.etag === a.etag) {
      throw new Error('Un entretien est en train d’utiliser cette règle. Actualisez le bilan après sa publication.')
    }
    // La condition de l’ancien envoi n’est plus satisfaite. Ne retirer que cette annonce précise.
    if (etagWebDAVFort(lu.etag)) await client.supprimer(nom, lu.etag).catch(() => {})
  }
}
