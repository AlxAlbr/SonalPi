import { JournalRenommageAnonWebDAV } from '../../src/main/distant/journalRenommageAnonWebDAV'

/** Mesure les temps exclusifs des appels synchrones sans conserver les arguments des écritures. */
export function profilerJournalRenommage() {
  const journal = JournalRenommageAnonWebDAV.prototype
  const mesures: Record<string, { appels: number; ms: number }> = {}
  const restaurations: (() => void)[] = []
  let parent: { enfants: number } | undefined
  for (const nom of ['lire', 'ecrire', 'valider', 'serialiser']) {
    const prototype = Object.hasOwn(journal, nom) ? journal : Object.getPrototypeOf(journal)
    const descripteur = Object.getOwnPropertyDescriptor(prototype, nom)
    if (!descripteur) throw new Error(`Méthode du journal absente : ${nom}`)
    const compteur = mesures[nom] = { appels: 0, ms: 0 }
    Object.defineProperty(prototype, nom, { ...descripteur, value(this: unknown, ...args: unknown[]) {
      const precedent = parent, appel = { enfants: 0 }
      parent = appel
      const debut = performance.now()
      try { return descripteur.value.apply(this, args) }
      finally {
        const duree = performance.now() - debut
        compteur.appels++; compteur.ms += duree - appel.enfants
        if (precedent) precedent.enfants += duree
        parent = precedent
      }
    } })
    restaurations.push(() => Object.defineProperty(prototype, nom, descripteur))
  }
  return { mesures, restaurer: () => restaurations.forEach(f => f()) }
}
