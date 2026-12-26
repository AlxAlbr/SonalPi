import { FORMAT_VERSION, type EntretienFichier } from '../../shared/format'
import { preparerRenommageAnon } from '../../shared/corpus/renommageAnon'
import { JournalAvecPlan } from '../distant/journalAvecPlan'
import { planRenommage, progressionRenommage, restaurerRenommage, verifierChoixRenommage,
  type CibleRenommage, type LotRenommage, type PlanRenommage, type ProgressionRenommage } from '../distant/planRenommageAnon'
import { empreinteCorrespondance } from '../tablesCorrespondance'

export type CibleRenommageGitLab = CibleRenommage<EntretienFichier>
export interface PublicationRenommageGitLab {
  operationId: string; phase: 'definition' | 'entretien'; id?: string; chemin: string; contenu: string
}
export type LotRenommageGitLab = Omit<LotRenommage<EntretienFichier, never>, 'envoi'> & { publication?: PublicationRenommageGitLab }
type Plan = PlanRenommage<EntretienFichier>
type Progression = ProgressionRenommage<PublicationRenommageGitLab>
const idSain = (s: unknown): s is string => typeof s === 'string' && /^[^/\\\0]+$/.test(s) && s !== '.' && s !== '..'
const operationSaine = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(s)

/** Une panne de suivi interrompt tout le lot, pas seulement la cible courante. */
export class ErreurSuiviRenommageGitLab extends Error {}

/** Conserve les seules copies consenties et l’intention de chaque publication. */
export class JournalRenommageAnonGitLab extends JournalAvecPlan<LotRenommageGitLab, Plan, Progression> {
  protected readonly fournisseur = 'GitLab'
  constructor(dir: string, destination: string, private readonly racine: string) {
    super(dir, destination, '.renommage-anon-gitlab', 'du renommage')
  }
  override ecrire(j: LotRenommageGitLab, nouvelAccord = false) {
    try { super.ecrire(j, nouvelAccord) }
    catch (cause) {
      throw new ErreurSuiviRenommageGitLab('Impossible de conserver le suivi du renommage. Vérifiez le lot avant de poursuivre.', { cause })
    }
  }
  protected termine(j: LotRenommageGitLab) { return j.termine }
  protected envoiEnAttente(j: LotRenommageGitLab) { return !!j.publication }
  protected creerPlan = planRenommage
  protected verifierChoix = verifierChoixRenommage
  protected progression(j: LotRenommageGitLab, plan: string) {
    return progressionRenommage({ ...j, envoi: j.publication }, plan)
  }
  protected restaurer(plan: Plan, etat: Progression): LotRenommageGitLab {
    const { envoi, ...lot } = restaurerRenommage(plan, etat)
    return { ...lot, publication: envoi }
  }
  protected verifierAncien(j: LotRenommageGitLab) {
    // L’ancien journal conservait aussi la date d’envoi dans la copie acceptée.
    const p = j.publication
    if (p?.phase === 'entretien' && JSON.parse(p.contenu).lastModified !== j.cibles.find(c => c.id === p.id)?.apres.lastModified) throw new Error()
  }
  protected valider(j: LotRenommageGitLab, verifierCopies: boolean): void {
    if (!j || j.version !== 1 || j.destination !== this.destination || !operationSaine(j.operationId)
      || j.corpusAvant?.formatVersion !== FORMAT_VERSION || !j.corpusAvant.membership
      || typeof j.definitionConfirmee !== 'boolean' || typeof j.termine !== 'boolean'
      || !Array.isArray(j.acquis) || !Array.isArray(j.retirees) || !j.retirees.every(idSain)
      || j.acquis.some((a) => !idSain(a?.id) || !Number.isSafeInteger(a.annotations) || a.annotations < 1
        || !Number.isSafeInteger(a.incluses) || a.incluses < 0 || a.incluses > a.annotations)
      || (j.acquis.length > 0 && !j.definitionConfirmee)
      || !Array.isArray(j.cibles) || !Array.isArray(j.nouvellesCibles) || !j.nouvellesCibles.every(idSain)
      || new Set(j.nouvellesCibles).size !== j.nouvellesCibles.length
      || new Set(j.cibles.map((c) => c?.id)).size !== j.cibles.length
      || (j.motif !== undefined && typeof j.motif !== 'string')) throw new Error()
    for (const c of j.cibles) {
      if (!idSain(c.id) || !Object.hasOwn(j.corpusAvant.membership, c.id) || !['a-faire', 'confirme'].includes(c.etat)
        || (c.motif !== undefined && typeof c.motif !== 'string') || (c.etat === 'confirme' && !j.definitionConfirmee)) throw new Error()
    }
    if (verifierCopies) this.validerCopies(j)
    if (j.termine && (!j.definitionConfirmee || j.cibles.some((c) => c.etat !== 'confirme') || j.nouvellesCibles.length || j.publication)) throw new Error()
    const p = j.publication
    if (!p) return
    if (j.termine || !operationSaine(p.operationId) || !['definition', 'entretien'].includes(p.phase)
      || typeof p.contenu !== 'string') throw new Error()
    const relatif = p.phase === 'definition' ? 'corpus.crp' : `entretiens/${p.id}.json`
    if (p.chemin !== (this.racine ? `${this.racine}/${relatif}` : relatif)) throw new Error()
    const data = JSON.parse(p.contenu)
    if (p.phase === 'definition') {
      if (p.id !== undefined || data.formatVersion !== FORMAT_VERSION || j.definitionConfirmee
        || empreinteCorrespondance(data.reglesAnon?.[j.demande.regleId]) !== empreinteCorrespondance(j.regleApres)) throw new Error()
    } else {
      const cible = j.cibles.find((c) => c.id === p.id)
      if (!j.definitionConfirmee || !cible || cible.etat !== 'a-faire' || typeof data.lastModified !== 'string'
        || empreinteCorrespondance(data) !== empreinteCorrespondance({ ...cible.apres, lastModified: data.lastModified })) throw new Error()
    }
  }
  private validerCopies(j: LotRenommageGitLab) {
    const corpus = structuredClone(j.corpusAvant)
    corpus.membership = Object.fromEntries(j.cibles.map((c) => [c.id, j.corpusAvant.membership[c.id]]))
    const plan = preparerRenommageAnon(corpus, j.cibles.map((c) => ({ id: c.id, titre: c.id, data: c.avant })), j.demande, [j.demande.nouveauPseudo])
    if (empreinteCorrespondance(plan.inventaire.apres) !== empreinteCorrespondance(j.regleApres)) throw new Error()
    for (const c of j.cibles) {
      const attendu = plan.entretiens.find((e) => e.id === c.id)?.apres
      const ligne = plan.inventaire.entretiens.find((e) => e.id === c.id)
      if (!attendu || !ligne || c.annotations !== ligne.renommages || c.incluses !== ligne.inclusesRenommees) throw new Error()
      attendu.lastModified = c.apres.lastModified
      if (empreinteCorrespondance(attendu) !== empreinteCorrespondance(c.apres)) throw new Error()
    }
  }
}
