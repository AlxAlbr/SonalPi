import { randomUUID } from 'node:crypto'
import type { CorpusStore } from './corpusStore'
import { empreinteCorrespondance } from './tablesCorrespondance'
import type { InstantaneOperationTheme } from './operationsThemes'
import { inventorierRetraitAliasAnon, preparerRetraitAliasAnon, type ApercuRetraitAliasAnon, type DemandeRetraitAliasAnon } from '../shared/corpus/retraitAliasAnon'

const sources = (s: InstantaneOperationTheme) => s.entretiens.map((e) => ({ id: e.id, titre: e.titre, ...(e.ok ? { data: e.avant } : {}) }))
const empreintes = (s: InstantaneOperationTheme) => new Map(s.entretiens.map((e) => [e.id, e.ok ? empreinteCorrespondance(e.avant) : 'indisponible']))
interface Preparation {
  store: CorpusStore; expire: number; demande: DemandeRetraitAliasAnon; corpus: string
  entretiens: Map<string, string>; apercu: ApercuRetraitAliasAnon
}

/** Retrait d'un alias d'une règle, pour un corpus local.
 *  Le bilan est calculé sur les fichiers ; l'application refuse tout changement survenu depuis. */
export class RetraitsAliasAnon {
  private readonly cache = new Map<string, Preparation>()
  constructor(private readonly deps: { store: () => CorpusStore; local: () => boolean; maintenant?: () => number }) {}
  private maintenant() { return (this.deps.maintenant ?? Date.now)() }
  private exigerLocal() {
    if (!this.deps.local()) throw new Error('Le retrait d’un alias n’est pas encore disponible pour un corpus distant.')
  }
  preparer(demande: DemandeRetraitAliasAnon): ApercuRetraitAliasAnon {
    this.exigerLocal()
    const store = this.deps.store(), s = store.instantaneCorrespondances(true, 64 * 1024 * 1024)
    const inventaire = inventorierRetraitAliasAnon(s.corpus, sources(s), demande)
    const apercu: ApercuRetraitAliasAnon = { ...inventaire, token: randomUUID(), applicationDisponible: store.renommageAnonGlobalPossible() }
    for (const [id, p] of this.cache) if (p.store !== store || p.expire <= this.maintenant()) this.cache.delete(id)
    while (this.cache.size >= 3) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(apercu.token, { store, expire: this.maintenant() + 300_000, demande: structuredClone(inventaire.demande),
      corpus: empreinteCorrespondance(s.corpus), entretiens: empreintes(s), apercu: structuredClone(apercu) })
    return structuredClone(apercu)
  }
  appliquer(token: string, confirmee: boolean) {
    const p = this.cache.get(token); this.cache.delete(token)
    if (!p || p.store !== this.deps.store() || p.expire <= this.maintenant()) throw new Error('Le bilan a expiré ou le corpus a changé. Recalculez-le.')
    this.exigerLocal()
    if (confirmee !== true) throw new Error('Confirmez explicitement le retrait de l’alias.')
    p.store.exigerRenommageAnonGlobal()
    if (!p.apercu.applicationDisponible) throw new Error('Le bilan ne permettait pas l’écriture. Fermez les entretiens puis recalculez-le.')
    if (!p.apercu.faisable) throw new Error('Résolvez les obstacles du bilan avant de retirer l’alias.')
    const s = p.store.instantaneCorrespondances(true, 64 * 1024 * 1024), hashes = empreintes(s)
    if (empreinteCorrespondance(s.corpus) !== p.corpus || hashes.size !== p.entretiens.size
      || [...p.entretiens].some(([id, hash]) => hashes.get(id) !== hash)) throw new Error('Le corpus ou un entretien a changé depuis le bilan. Recalculez le retrait.')
    const r = preparerRetraitAliasAnon(s.corpus, sources(s), p.demande)
    const date = new Date(this.maintenant()).toISOString()
    for (const e of r.entretiens) { e.apres.lastModified = date; r.corpusApres.membership[e.id].lastModified = date }
    p.store.appliquerTransactionFichiers({ operation: 'remplacement', id: `retrait-alias-${randomUUID()}`,
      corpusAvant: s.corpus, corpusApres: r.corpusApres, entretiens: r.entretiens, ordre: 'entretiens-puis-corpus' })
    return r.bilan
  }
}
