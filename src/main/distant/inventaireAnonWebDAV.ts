import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier } from '../../shared/format'
import { exigerAbsenceDissociationWebDAV } from '../../shared/corpus/barriereDissociationWebDAV'
import type { ClientWebDAV } from '../webdav/client'
import { ouvrirBilanWebDAV, verifierVersionsPublieesWebDAV, type SourceBilanWebDAV } from './bilanAnonWebDAV'
import { etagImportWebDAVFort, idImportWebDAVSain } from './journalCorrespondancesWebDAV'

export type ModeInventaire = 'apercu' | 'reprise' | { cibles: ReadonlySet<string> }
type Retrait = 'dissociation' | 'suppression' | 'retrait'
type Operation = Retrait | 'renommage'
export interface InstantaneAnonWebDAV {
  corpus: CorpusFichier
  sourceCorpus: SourceBilanWebDAV
  entretiens: Array<{ id: string; titre: string; data?: EntretienFichier; source?: SourceBilanWebDAV }>
}

class InventaireTropGrand extends Error {}

export function decoderCorpusAnon(contenu: string): CorpusFichier {
  try {
    const data = JSON.parse(contenu) as CorpusFichier
    if (data?.formatVersion !== FORMAT_VERSION || !data.membership || typeof data.membership !== 'object' || Array.isArray(data.membership) || !data.reglesAnon) throw new Error()
    return data
  } catch { throw new Error('Le corpus publié n’est pas pris en charge.') }
}

export function decoderEntretienAnon(contenu: string): EntretienFichier {
  try {
    const data = JSON.parse(contenu) as EntretienFichier
    if (data?.formatVersion !== FORMAT_VERSION || !Array.isArray(data.annotations)) throw new Error()
    return data
  } catch { throw new Error('L’entretien publié n’est pas pris en charge.') }
}

export async function lireSourceAnonWebDAV(client: ClientWebDAV, chemin: string, operation: Operation): Promise<SourceBilanWebDAV> {
  const source = await client.getTexteAvecEtag(chemin, chemin.startsWith('entretiens/'))
  if (!etagImportWebDAVFort(source.etag)) {
    const accord = operation === 'dissociation' || operation === 'suppression' ? 'refusée' : 'refusé'
    throw new Error(`Le serveur ne fournit pas d’ETag fort : ${operation} ${accord}.`)
  }
  return { contenu: source.contenu, etag: source.etag, dateStable: source.dateStable }
}

/** Chaque geste garde sa décision métier. Une source inaccessible reste visible dans l’inventaire. */
export async function lireInventaireAnonWebDAV<T extends { id: string }>(client: ClientWebDAV, operation: Operation,
  mode: ModeInventaire, maintenir: (() => Promise<void>) | undefined,
  ligne: (id: string, titre: string, source?: SourceBilanWebDAV) => T) {
  await maintenir?.()
  const premier = await lireSourceAnonWebDAV(client, 'corpus.crp', operation)
  const corpus = decoderCorpusAnon(premier.contenu)
  if (operation === 'renommage') exigerAbsenceDissociationWebDAV(corpus)
  const bilan = mode === 'apercu' ? await ouvrirBilanWebDAV(client) : undefined
  const publie = typeof mode === 'object' ? await verifierVersionsPublieesWebDAV(client) : undefined
  const reutilises = new Map<number, SourceBilanWebDAV>()
  const entretiens: T[] = []
  let octets = 0
  const compter = (source: SourceBilanWebDAV) => {
    octets += Buffer.byteLength(source.contenu)
    if (octets > 64 * 1024 * 1024) throw new InventaireTropGrand(`L’inventaire ${operation === 'renommage' ? 'du' : 'de'} ${operation} dépasse 64 Mio.`)
  }
  compter(premier)
  const charger = async (index: number, id: string, copie?: SourceBilanWebDAV) => {
    // Une perte de droit doit arrêter l’opération, pas simplement rendre une ligne indisponible.
    if (!copie) await maintenir?.()
    const titre = corpus.membership[id].titre ?? id
    try {
      if (!idImportWebDAVSain(id)) throw new Error()
      const source = copie ?? bilan?.retrouver(id) ?? await lireSourceAnonWebDAV(client, `entretiens/${id}.json`, operation)
      compter(source)
      entretiens[index] = ligne(id, titre, source)
      if (copie) reutilises.set(index, copie)
      bilan?.noter(id, source)
    } catch (e) {
      if (e instanceof InventaireTropGrand) throw e
      entretiens[index] = ligne(id, titre)
    }
  }
  for (const id of Object.keys(corpus.membership)) {
    // Pendant une correction, les cibles sont toujours téléchargées. Une reprise relit tous les membres.
    const copie = typeof mode === 'object' && !mode.cibles.has(id) ? publie?.(id) : undefined
    await charger(entretiens.length, id, copie)
  }
  if (reutilises.size) {
    // Un nouvel usage peut apparaître pendant les téléchargements. Recontrôler les non-cibles réutilisées.
    await maintenir?.()
    const verifier = await verifierVersionsPublieesWebDAV(client)
    for (const [index, copie] of reutilises) {
      const { id } = entretiens[index]
      if (verifier?.(id, copie)) continue
      octets -= Buffer.byteLength(copie.contenu)
      await charger(index, id)
    }
  }
  await maintenir?.()
  const dernier = await lireSourceAnonWebDAV(client, 'corpus.crp', operation)
  if (premier.etag !== dernier.etag || premier.contenu !== dernier.contenu) {
    const article = operation === 'suppression' || operation === 'dissociation' ? 'la' : 'le'
    throw new Error(`Le corpus a changé pendant l’inventaire. Recalculez ${article} ${operation}.`)
  }
  bilan?.terminer(entretiens.length)
  return { corpus, sourceCorpus: dernier, entretiens }
}

export function lireInventaireRetraitWebDAV(client: ClientWebDAV, operation: Retrait, mode: ModeInventaire,
  maintenir?: () => Promise<void>): Promise<InstantaneAnonWebDAV> {
  return lireInventaireAnonWebDAV(client, operation, mode, maintenir, (id, titre, source) => source
    ? { id, titre, data: decoderEntretienAnon(source.contenu), source } : { id, titre })
}
