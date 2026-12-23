import { JournalPseudosAvecPlanWebDAV } from './journalAvecPlanWebDAV'
import type { LotDissociationWebDAV } from './journalDissociationAnonWebDAV'
import type { LotSuppressionWebDAV } from './journalSuppressionAnonWebDAV'
import type { LotRetraitVarianteWebDAV } from './journalRetraitVarianteAnonWebDAV'
import { empreinteCorrespondance } from '../tablesCorrespondance'

type Lot = LotDissociationWebDAV | LotSuppressionWebDAV | LotRetraitVarianteWebDAV
type Cible = Lot['cibles'][number]
type Plan = Pick<Lot, 'destination' | 'operationId' | 'demande' | 'corpusAvant'> & {
  cibles: Pick<Cible, 'id' | 'avant' | 'apres' | 'bilan'>[]
}
type Progression = Omit<Lot, 'version' | 'demande' | 'corpusAvant' | 'cibles'> & {
  version: 2; plan: string; termine: boolean; cibles: Pick<Cible, 'id' | 'etat' | 'motif'>[]
}

function choix({ destination, operationId, demande, corpusAvant }: Lot | Plan) {
  return { destination, operationId, demande, corpusAvant }
}

/** La mise en forme et la date sont fixées sous réservation, après l’accord. */
export function verifierEnvoiRetrait(c: Cible, e: NonNullable<Lot['envoi']>) {
  const attendu = JSON.parse(c.apres), apres = JSON.parse(e.apres)
  if (typeof apres.lastModified !== 'string' || !Number.isFinite(Date.parse(apres.lastModified))
    || new Date(apres.lastModified).toISOString() !== apres.lastModified) throw new Error('Date d’envoi invalide.')
  attendu.lastModified = apres.lastModified
  if (empreinteCorrespondance(JSON.parse(c.avant)) !== empreinteCorrespondance(JSON.parse(e.avant))
    || empreinteCorrespondance(attendu) !== empreinteCorrespondance(apres)) throw new Error('Intention cible invalide.')
}

/** Les trois retraits conservent les mêmes copies, mais vérifient chacun leur transformation et leur barrière. */
export abstract class JournalRetraitWebDAV<J extends Lot> extends JournalPseudosAvecPlanWebDAV<J, Plan, Progression> {
  protected creerPlan(j: J): Plan {
    return { ...structuredClone(choix(j)), cibles: j.cibles.map(({ id, avant, apres, bilan }) =>
      ({ id, avant, apres, bilan: structuredClone(bilan) })) }
  }
  protected verifierChoix(j: J, plan: Plan) {
    if (JSON.stringify(choix(j)) !== JSON.stringify(choix(plan)) || j.cibles.length !== plan.cibles.length || j.cibles.some((c, i) => {
      const p = plan.cibles[i]
      return c.id !== p.id || c.avant !== p.avant || c.apres !== p.apres || JSON.stringify(c.bilan) !== JSON.stringify(p.bilan)
    })) throw new Error('Les choix du retrait ont changé. Recalculez la reprise.')
  }
  protected progression(j: J, plan: string): Progression {
    const { demande, corpusAvant, cibles, ...etat } = j
    return { ...etat, version: 2, plan, termine: this.termine(j), cibles: cibles.map(({ id, etat, motif }) => ({ id, etat, motif })) }
  }
  protected restaurer(plan: Plan, progression: Progression): J {
    const { plan: reference, termine, cibles, ...etat } = progression
    if (!reference || termine !== false || plan.destination !== etat.destination || plan.operationId !== etat.operationId
      || !Array.isArray(plan.cibles) || !Array.isArray(cibles) || plan.cibles.length !== cibles.length) throw new Error('Plan de retrait incompatible.')
    const copies = plan.cibles.map((copie, i) => {
      const ligne = cibles[i]
      if (copie.id !== ligne.id) throw new Error('Cible de retrait incompatible.')
      return { ...copie, bilan: structuredClone(copie.bilan), etat: ligne.etat, motif: ligne.motif }
    })
    // Le journal spécialisé revalide le lot complet avant de le rendre au service.
    return { ...etat, ...structuredClone(choix(plan)), version: 1, cibles: copies } as J
  }
}
