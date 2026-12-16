/**
 *  Enregistre les modifications l'une après l'autre :
 *  quitter un champ pour cliquer sur un bouton en lance deux presque en même temps.
 */
export function useModificationsSuccessives() {
  let derniere: Promise<unknown> = Promise.resolve()

  /** Lance la modification à son tour ; vrai si elle a réussi. */
  async function executer(action: () => Promise<unknown>): Promise<boolean> {
    const tour = derniere.then(action)
    derniere = tour.catch(() => {})
    try {
      await tour
      return true
    } catch {
      // Le message à afficher est déjà préparé par l'enregistrement.
      return false
    }
  }

  return { executer, attendreModifications: () => derniere }
}
