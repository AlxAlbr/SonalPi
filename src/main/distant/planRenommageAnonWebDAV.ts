import type { CibleRenommageWebDAV, LotRenommageWebDAV } from './journalRenommageAnonWebDAV'

type Copie = Omit<CibleRenommageWebDAV, 'etat' | 'motif'>
type Choix = Pick<LotRenommageWebDAV, 'destination' | 'operationId' | 'demande' | 'corpusAvant' | 'regleApres'>
export type PlanRenommage = Choix & { cibles: Copie[] }
export type ProgressionRenommage = Omit<LotRenommageWebDAV, 'version' | 'demande' | 'corpusAvant' | 'regleApres' | 'cibles'> & {
  version: 2; plan: string; cibles: Pick<CibleRenommageWebDAV, 'id' | 'etat' | 'motif'>[]
}

function choix({ destination, operationId, demande, corpusAvant, regleApres }: Choix): Choix {
  return { destination, operationId, demande, corpusAvant, regleApres }
}

/** Les chaînes des entretiens sont immuables. Seuls les choix du catalogue nécessitent une copie. */
export function planRenommage(j: LotRenommageWebDAV): PlanRenommage {
  return { ...structuredClone(choix(j)), cibles: j.cibles.map(({ id, avant, apres, annotations, incluses }) =>
    ({ id, avant, apres, annotations, incluses })) }
}

export function verifierChoixRenommage(j: LotRenommageWebDAV, plan: PlanRenommage) {
  if (JSON.stringify(choix(j)) !== JSON.stringify(choix(plan)) || j.cibles.length !== plan.cibles.length || j.cibles.some((c, i) => {
    const p = plan.cibles[i]
    return c.id !== p.id || c.avant !== p.avant || c.apres !== p.apres || c.annotations !== p.annotations || c.incluses !== p.incluses
  })) throw new Error('Les choix du renommage ont changé. Recalculez la reprise.')
}

/** Seul l’envoi à vérifier doit garder ses octets exacts, date et mise en forme comprises. */
export function progressionRenommage(j: LotRenommageWebDAV, plan: string): ProgressionRenommage {
  const { destination, operationId, definitionConfirmee, nouvellesCibles, retirees, acquis, termine, motif, envoi } = j
  return { version: 2, destination, operationId, plan, definitionConfirmee, nouvellesCibles, retirees, acquis, termine, motif, envoi,
    cibles: j.cibles.map(({ id, etat, motif }) => ({ id, etat, motif })) }
}

export function restaurerRenommage(plan: PlanRenommage, etat: ProgressionRenommage): LotRenommageWebDAV {
  if (plan.destination !== etat.destination || plan.operationId !== etat.operationId || !Array.isArray(plan.cibles)
    || !Array.isArray(etat.cibles) || plan.cibles.length !== etat.cibles.length) throw new Error('Plan de renommage incompatible.')
  const { definitionConfirmee, nouvellesCibles, retirees, acquis, termine, motif, envoi } = etat
  const cibles = plan.cibles.map((copie, i) => {
    const ligne = etat.cibles[i]
    if (copie.id !== ligne.id) throw new Error('Cible de renommage incompatible.')
    return { ...copie, etat: ligne.etat, motif: ligne.motif }
  })
  return { version: 1, ...structuredClone(choix(plan)), cibles, definitionConfirmee, nouvellesCibles, retirees, acquis, termine, motif, envoi }
}
