import { figerCopie, JournalAvecPlan } from '../distant/journalAvecPlan'
import { empreinteCorrespondance } from '../tablesCorrespondance'
import type { LotDissociationGitLab } from './journalDissociationAnon'
import type { LotSuppressionGitLab } from './journalSuppressionAnon'
import type { LotRetraitVarianteGitLab } from './journalRetraitVarianteAnon'

type Lot = LotDissociationGitLab | LotSuppressionGitLab | LotRetraitVarianteGitLab
type Cible = Lot['cibles'][number]
type Plan = Pick<Lot, 'destination' | 'operationId' | 'demande' | 'corpusAvant'> & {
  cibles: Pick<Cible, 'id' | 'avant' | 'apres' | 'bilan'>[]
}
type Progression = Omit<Lot, 'version' | 'demande' | 'corpusAvant' | 'cibles' | 'publication'> & {
  version: 2; plan: string; termine: boolean; envoi?: Lot['publication']
  cibles: Pick<Cible, 'id' | 'etat' | 'motif'>[]
}

function choix({ destination, operationId, demande, corpusAvant }: Lot | Plan) {
  return { destination, operationId, demande, corpusAvant }
}

/** La date est fixée à la publication, sans modifier la copie acceptée. */
export function verifierEnvoiRetrait(cible: Cible, contenu: unknown) {
  if (!contenu || typeof contenu !== 'object' || !('lastModified' in contenu)) throw new Error()
  const date = contenu.lastModified
  if (typeof date !== 'string' || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString() !== date
    || empreinteCorrespondance(contenu) !== empreinteCorrespondance({ ...cible.apres, lastModified: date })) throw new Error()
}

export class ErreurSuiviRetraitGitLab extends Error {}

/** Chaque retrait valide ses propres transformations et sa protection du catalogue. */
export abstract class JournalRetraitGitLab<J extends Lot> extends JournalAvecPlan<J, Plan, Progression> {
  protected readonly fournisseur = 'GitLab'
  protected envoiEnAttente(j: J) { return !!j.publication }
  protected verifierAncien(j: J) {
    // Le premier format reportait aussi la date d’envoi dans la cible.
    const p = j.publication
    if (p?.phase === 'entretien' && JSON.parse(p.contenu).lastModified !== j.cibles.find(c => c.id === p.id)?.apres.lastModified) throw new Error()
  }
  override ecrire(j: J, nouvelAccord = false) {
    try { super.ecrire(j, nouvelAccord) }
    catch (cause) {
      throw new ErreurSuiviRetraitGitLab('Impossible de conserver le suivi du retrait. Vérifiez le lot avant de poursuivre.', { cause })
    }
  }
  protected creerPlan(j: J): Plan {
    const plan = { ...structuredClone(choix(j)), cibles: j.cibles.map(({ id, avant, apres, bilan }) => ({ id, avant, apres, bilan })) }
    figerCopie(plan.cibles)
    return plan
  }
  protected verifierChoix(j: J, plan: Plan) {
    if (JSON.stringify(choix(j)) !== JSON.stringify(choix(plan)) || j.cibles.length !== plan.cibles.length || j.cibles.some((c, i) => {
      const p = plan.cibles[i]
      return c.id !== p.id || c.avant !== p.avant || c.apres !== p.apres || c.bilan !== p.bilan
    })) throw new Error('Les choix du retrait ont changé. Recalculez la reprise.')
  }
  protected progression(j: J, plan: string): Progression {
    const { demande, corpusAvant, cibles, publication, ...etat } = j
    return { ...etat, version: 2, plan, termine: this.termine(j), envoi: publication,
      cibles: cibles.map(({ id, etat, motif }) => ({ id, etat, motif })) }
  }
  protected restaurer(plan: Plan, progression: Progression): J {
    const { plan: reference, termine, cibles, envoi, ...etat } = progression
    if (!reference || termine !== false || plan.destination !== etat.destination || plan.operationId !== etat.operationId
      || !Array.isArray(plan.cibles) || !Array.isArray(cibles) || plan.cibles.length !== cibles.length) throw new Error()
    figerCopie(plan.cibles)
    const copies = plan.cibles.map((copie, i) => {
      const ligne = cibles[i]
      if (copie.id !== ligne.id) throw new Error()
      return { ...copie, etat: ligne.etat, motif: ligne.motif }
    })
    // Le journal spécialisé vérifie le lot complet avant de le rendre au service.
    return { ...etat, ...structuredClone(choix(plan)), version: 1, cibles: copies, publication: envoi } as J
  }
}
