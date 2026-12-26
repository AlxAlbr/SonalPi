import { randomUUID } from 'node:crypto'
import { inventorierRetraitAliasAnon, preparerRetraitAliasAnon, type DemandeRetraitAliasAnon } from '../shared/corpus/retraitAliasAnon'
import { validerCorpusNatif, validerEntretienNatif } from '../shared/natif/validation'
import { empreinteCorrespondance } from './tablesCorrespondance'
import type { InstantaneOperationTheme } from './operationsThemes'

/** Le serveur reste la source du bilan et des écritures. */
export interface CommandeRetraitAliasDistant {
  type: 'retirerAlias'; demande: DemandeRetraitAliasAnon; empreinte: string; date: string
  tailleBilan?: { membres: number; cibles: number }
}
const empreinte = (corpus: unknown, sources: { id: string; data?: unknown }[]) => empreinteCorrespondance([
  corpus, sources.map(({ id, data }) => [id, empreinteCorrespondance(data ?? null)]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
])

export class ApercusRetraitAliasDistants<C> {
  private readonly cache = new Map<string, { contexte: C; expire: number; commande: CommandeRetraitAliasDistant; bilan: ReturnType<typeof inventorierRetraitAliasAnon>['bilan'] }>()
  preparer(contexte: C, s: InstantaneOperationTheme, demande: DemandeRetraitAliasAnon) {
    const sources = s.entretiens.map((e) => ({ id: e.id, titre: e.titre, data: e.ok ? e.avant : undefined }))
    const inventaire = inventorierRetraitAliasAnon(s.corpus, sources, demande), token = randomUUID()
    if (inventaire.faisable) {
      while (this.cache.size >= 3) this.cache.delete(this.cache.keys().next().value!)
      this.cache.set(token, { contexte, expire: Date.now() + 300_000, bilan: structuredClone(inventaire.bilan), commande: {
        type: 'retirerAlias', demande: structuredClone(inventaire.demande), empreinte: empreinte(s.corpus, sources), date: new Date().toISOString(),
        tailleBilan: { membres: sources.length, cibles: inventaire.entretiens.length },
      } })
    }
    return { ...inventaire, token, applicationDisponible: inventaire.faisable }
  }
  consommer(contexte: C, token: string, confirmation: boolean) {
    const p = this.cache.get(token); this.cache.delete(token)
    if (confirmation !== true || !p || p.contexte !== contexte || p.expire <= Date.now()) throw new Error('Actualisez le bilan puis confirmez le retrait de l’alias.')
    return p
  }
}

/** Recalcule le retrait sur les fichiers publiés et refuse toute modification depuis le bilan. */
export function planRetraitAliasDistant(contenu: string, sources: { id: string; contenu: string }[], commande: CommandeRetraitAliasDistant) {
  const corpusAvant: unknown = JSON.parse(contenu); validerCorpusNatif(corpusAvant)
  const ids = new Set(sources.map((s) => s.id))
  if (ids.size !== sources.length || ids.size !== Object.keys(corpusAvant.membership).length || [...ids].some((id) => !Object.hasOwn(corpusAvant.membership, id))) throw new Error('Tous les entretiens doivent être disponibles pour retirer un alias.')
  const fichiers = sources.map((s) => {
    const data: unknown = JSON.parse(s.contenu); validerEntretienNatif(data)
    return { id: s.id, titre: corpusAvant.membership[s.id].titre, data }
  })
  if (empreinte(corpusAvant, fichiers) !== commande.empreinte) throw new Error('Le corpus ou un entretien a changé depuis le bilan. Actualisez-le avant de retirer cet alias.')
  const r = preparerRetraitAliasAnon(corpusAvant, fichiers, commande.demande)
  for (const e of r.entretiens) { e.apres.lastModified = commande.date; r.corpusApres.membership[e.id].lastModified = commande.date }
  return { corpusAvant, corpusApres: r.corpusApres, entretiens: r.entretiens }
}
