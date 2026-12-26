import { createHash } from 'node:crypto'
import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier } from '../../shared/format'
import { preparerRetraitVarianteAnon, type BilanRetraitVarianteAnon, type DemandeRetraitVarianteAnon } from '../../shared/corpus/retraitVarianteAnon'
import { empreinteCorrespondance } from '../tablesCorrespondance'
import { JournalRetraitGitLab, verifierEnvoiRetrait } from './journalRetraitAnon'

export interface CibleRetraitVarianteGitLab {
  id: string; avant: EntretienFichier; apres: EntretienFichier; bilan: BilanRetraitVarianteAnon
  etat: 'a-faire' | 'confirme' | 'retire'; motif?: string
}
export interface PublicationRetraitVarianteGitLab {
  operationId: string; phase: 'barriere' | 'entretien' | 'retrait'; chemin: string; contenu: string
  id?: string; corpusAvant?: CorpusFichier
}
export interface LotRetraitVarianteGitLab {
  version: 1; destination: string; operationId: string; demande: DemandeRetraitVarianteAnon
  corpusAvant: CorpusFichier; barriereConfirmee: boolean; varianteRetiree: boolean; miroirComplet: boolean
  cibles: CibleRetraitVarianteGitLab[]; nouvellesCibles: string[]; motif?: string
  publication?: PublicationRetraitVarianteGitLab
}
export const empreinteDestinationRetraitVarianteGitLab = (id: string, branche: string, racine: string) =>
  createHash('sha256').update(`${id}\0${branche}\0${racine}`).digest('hex')
const idSain = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && !/[/\\\0]/.test(s) && s !== '.' && s !== '..'
const operationSaine = (s: unknown): s is string => typeof s === 'string' && /^retrait-variante-[a-zA-Z0-9_-]{1,160}$/.test(s)
const egaux = (a: unknown, b: unknown) => a === undefined || b === undefined ? a === b : empreinteCorrespondance(a) === empreinteCorrespondance(b)
export const barriereRetraitGitLab = (j: LotRetraitVarianteGitLab) => ({ operationId: j.operationId, regleId: j.demande.regleAvant.id,
  pseudoRetire: j.demande.pseudoRetire, pseudoConserve: j.demande.pseudoConserve })

/** Conserve le seul remplacement consenti et ses preuves, sans restaurer les choix anciens. */
export class JournalRetraitVarianteAnonGitLab extends JournalRetraitGitLab<LotRetraitVarianteGitLab> {
  constructor(dir: string, destination: string, private readonly racine: string) {
    super(dir, destination, '.retrait-variante-anon-gitlab', 'de retrait de variante')
  }
  protected termine(j: LotRetraitVarianteGitLab) { return j.varianteRetiree && j.miroirComplet }
  protected valider(j: LotRetraitVarianteGitLab, verifierCopies: boolean): void {
    if (!j || j.version !== 1 || j.destination !== this.destination || !operationSaine(j.operationId)
      || !idSain(j.demande?.regleAvant?.id) || j.corpusAvant?.formatVersion !== FORMAT_VERSION
      || j.corpusAvant.suppressionAnon !== undefined || j.corpusAvant.dissociationAnon !== undefined || j.corpusAvant.retraitVarianteAnon !== undefined
      || !j.corpusAvant.membership || !Object.hasOwn(j.corpusAvant.reglesAnon ?? {}, j.demande.regleAvant.id)
      || typeof j.barriereConfirmee !== 'boolean' || typeof j.varianteRetiree !== 'boolean' || typeof j.miroirComplet !== 'boolean'
      || !Array.isArray(j.cibles) || new Set(j.cibles.map((c) => c?.id)).size !== j.cibles.length
      || !Array.isArray(j.nouvellesCibles) || !j.nouvellesCibles.every(idSain) || new Set(j.nouvellesCibles).size !== j.nouvellesCibles.length
      || (j.motif !== undefined && typeof j.motif !== 'string')) throw new Error()
    if (!Object.keys(j.corpusAvant.membership).every(idSain)) throw new Error()
    const final = verifierCopies || j.publication?.phase === 'retrait'
      ? preparerRetraitVarianteAnon({ ...structuredClone(j.corpusAvant), membership: {} }, [], j.demande).corpusApres : undefined
    for (const c of j.cibles) {
      if (!idSain(c.id) || !Object.hasOwn(j.corpusAvant.membership, c.id) || !['a-faire', 'confirme', 'retire'].includes(c.etat)
        || (c.etat === 'confirme' && !j.barriereConfirmee) || (c.motif !== undefined && typeof c.motif !== 'string')) throw new Error()
      if (!verifierCopies) continue
      const corpus = { ...structuredClone(j.corpusAvant), membership: { [c.id]: j.corpusAvant.membership[c.id] } }
      const plan = preparerRetraitVarianteAnon(corpus, [{ id: c.id, titre: c.id, data: c.avant }], j.demande), attendu = plan.entretiens[0]?.apres
      if (!attendu || typeof c.apres?.lastModified !== 'string' || !Number.isFinite(Date.parse(c.apres.lastModified))
        || new Date(c.apres.lastModified).toISOString() !== c.apres.lastModified) throw new Error()
      attendu.lastModified = c.apres.lastModified
      if (!egaux(attendu, c.apres) || !egaux(plan.bilan, c.bilan)) throw new Error()
    }
    if (j.varianteRetiree && (!j.barriereConfirmee || j.publication || j.nouvellesCibles.length || j.cibles.some((c) => c.etat === 'a-faire'))) throw new Error()
    const p = j.publication
    if (!p) return
    if (j.varianteRetiree || !operationSaine(p.operationId) || !['barriere', 'entretien', 'retrait'].includes(p.phase) || typeof p.contenu !== 'string') throw new Error()
    const relatif = p.phase === 'entretien' ? `entretiens/${p.id}.json` : 'corpus.crp'
    if (p.chemin !== (this.racine ? `${this.racine}/${relatif}` : relatif)) throw new Error()
    const data = JSON.parse(p.contenu)
    if (p.phase === 'entretien') {
      const c = j.cibles.find((c) => c.id === p.id)
      if (!j.barriereConfirmee || !c || c.etat !== 'a-faire' || p.corpusAvant !== undefined) throw new Error()
      verifierEnvoiRetrait(c, data)
      return
    }
    if (p.id !== undefined || p.corpusAvant?.formatVersion !== FORMAT_VERSION || p.corpusAvant.dissociationAnon !== undefined || p.corpusAvant.suppressionAnon !== undefined
      || !egaux(p.corpusAvant.reglesAnon[j.demande.regleAvant.id], j.demande.regleAvant)) throw new Error()
    const attendu = structuredClone(p.corpusAvant)
    if (p.phase === 'barriere') {
      if (j.barriereConfirmee || attendu.retraitVarianteAnon !== undefined) throw new Error()
      attendu.retraitVarianteAnon = barriereRetraitGitLab(j)
    } else {
      if (!final || !j.barriereConfirmee || j.cibles.some((c) => c.etat === 'a-faire') || j.nouvellesCibles.length || !egaux(attendu.retraitVarianteAnon, barriereRetraitGitLab(j))) throw new Error()
      attendu.reglesAnon[j.demande.regleAvant.id] = structuredClone(final.reglesAnon[j.demande.regleAvant.id])
      delete attendu.retraitVarianteAnon
    }
    if (!egaux(data, attendu)) throw new Error()
  }
}
