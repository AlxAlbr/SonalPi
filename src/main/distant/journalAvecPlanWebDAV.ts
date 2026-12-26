import { JournalAvecPlan } from './journalAvecPlan'

export abstract class JournalAvecPlanWebDAV<Lot extends object, Plan extends object, Progression>
  extends JournalAvecPlan<Lot, Plan, Progression> {
  protected readonly fournisseur = 'WebDAV'
}

type LotPseudos = {
  cibles: { id: string; avant: string; apres: string }[]
  envoi?: { chemin: string; avant: string; apres: string }
}

export abstract class JournalPseudosAvecPlanWebDAV<Lot extends LotPseudos, Plan extends object, Progression>
  extends JournalAvecPlanWebDAV<Lot, Plan, Progression> {
  protected envoiEnAttente(j: Lot) { return !!j.envoi }
  protected verifierAncien(j: Lot) {
    // L’ancien suivi rangeait les octets exacts de l’envoi aussi dans la cible.
    if (j.envoi && j.envoi.chemin !== 'corpus.crp') {
      const c = j.cibles.find(c => `entretiens/${c.id}.json` === j.envoi!.chemin)
      if (!c || c.avant !== j.envoi.avant || c.apres !== j.envoi.apres) throw new Error()
    }
  }
}
