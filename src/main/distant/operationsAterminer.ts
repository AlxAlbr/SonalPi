import { operationsAterminer, type OperationAterminer, type TypeOperationAterminer } from '../../shared/corpus/operationsAterminer'

/** Recense les suivis sans reprendre une opération ni modifier les données. */
export function lireOperationsAterminer(lecteurs: Partial<Record<TypeOperationAterminer, () => unknown>>): OperationAterminer[] {
  const resultat: OperationAterminer[] = []
  for (const type of Object.keys(operationsAterminer) as TypeOperationAterminer[]) {
    const lire = lecteurs[type]
    if (!lire) continue
    try {
      if (lire()) resultat.push({ type, ...operationsAterminer[type] })
    } catch (e) {
      resultat.push({ type, ...operationsAterminer[type], verificationImpossible: true,
        detail: e instanceof Error ? e.message : String(e) })
    }
  }
  return resultat
}
