import type { CorpusFichier, RegleAnon } from '../../shared/format'
import type { DemandeRenommageAnon } from '../../shared/corpus/renommageAnon'
import { figerCopie } from './journalAvecPlan'

export interface CibleRenommage<Texte> {
  id: string; avant: Texte; apres: Texte; annotations: number; incluses: number
  etat: 'a-faire' | 'confirme'; motif?: string
}
export interface LotRenommage<Texte, Envoi> {
  version: 1; destination: string; operationId: string; demande: DemandeRenommageAnon
  corpusAvant: CorpusFichier; regleApres: RegleAnon; definitionConfirmee: boolean
  cibles: CibleRenommage<Texte>[]; nouvellesCibles: string[]; retirees: string[]
  acquis: Array<{ id: string; annotations: number; incluses: number }>
  termine: boolean; motif?: string; envoi?: Envoi
}

type Choix = Pick<LotRenommage<unknown, unknown>, 'destination' | 'operationId' | 'demande' | 'corpusAvant' | 'regleApres'>
export type PlanRenommage<Texte> = Choix & { cibles: Omit<CibleRenommage<Texte>, 'etat' | 'motif'>[] }
export type ProgressionRenommage<Envoi> = Omit<LotRenommage<unknown, Envoi>, 'version' | 'demande' | 'corpusAvant' | 'regleApres' | 'cibles'> & {
  version: 2; plan: string; cibles: Pick<CibleRenommage<unknown>, 'id' | 'etat' | 'motif'>[]
}

function choix({ destination, operationId, demande, corpusAvant, regleApres }: Choix): Choix {
  return { destination, operationId, demande, corpusAvant, regleApres }
}

export function planRenommage<Texte>(j: LotRenommage<Texte, unknown>): PlanRenommage<Texte> {
  return { ...structuredClone(choix(j)), cibles: j.cibles.map(({ id, avant, apres, annotations, incluses }) => {
    figerCopie(avant); figerCopie(apres)
    return { id, avant, apres, annotations, incluses }
  }) }
}

export function verifierChoixRenommage<Texte>(j: LotRenommage<Texte, unknown>, plan: PlanRenommage<Texte>) {
  if (JSON.stringify(choix(j)) !== JSON.stringify(choix(plan)) || j.cibles.length !== plan.cibles.length || j.cibles.some((c, i) => {
    const p = plan.cibles[i]
    return c.id !== p.id || c.avant !== p.avant || c.apres !== p.apres || c.annotations !== p.annotations || c.incluses !== p.incluses
  })) throw new Error('Les choix du renommage ont changé. Recalculez la reprise.')
}

/** Seul l’envoi à vérifier doit garder ses octets exacts, date et mise en forme comprises. */
export function progressionRenommage<Envoi>(j: LotRenommage<unknown, Envoi>, plan: string): ProgressionRenommage<Envoi> {
  const { destination, operationId, definitionConfirmee, nouvellesCibles, retirees, acquis, termine, motif, envoi } = j
  return { version: 2, destination, operationId, plan, definitionConfirmee, nouvellesCibles, retirees, acquis, termine, motif, envoi,
    cibles: j.cibles.map(({ id, etat, motif }) => ({ id, etat, motif })) }
}

export function restaurerRenommage<Texte, Envoi>(plan: PlanRenommage<Texte>, etat: ProgressionRenommage<Envoi>): LotRenommage<Texte, Envoi> {
  if (plan.destination !== etat.destination || plan.operationId !== etat.operationId || !Array.isArray(plan.cibles)
    || !Array.isArray(etat.cibles) || plan.cibles.length !== etat.cibles.length) throw new Error('Plan de renommage incompatible.')
  const { definitionConfirmee, nouvellesCibles, retirees, acquis, termine, motif, envoi } = etat
  const cibles = plan.cibles.map((copie, i) => {
    const ligne = etat.cibles[i]
    if (copie.id !== ligne.id) throw new Error('Cible de renommage incompatible.')
    figerCopie(copie.avant); figerCopie(copie.apres)
    return { ...copie, etat: ligne.etat, motif: ligne.motif }
  })
  return { version: 1, ...structuredClone(choix(plan)), cibles, definitionConfirmee, nouvellesCibles, retirees, acquis, termine, motif, envoi }
}
