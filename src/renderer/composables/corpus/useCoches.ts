import { computed, ref } from 'vue'

/**
 *  Cases à cocher des fenêtres d'édition (thèmes, variables, attributs de cas) :
 *  cocher un élément remplace son détail par les actions groupées.
 */
export function useCoches<T extends { id: string }>(options: {
  /** Tous les éléments, dans l'ordre de la liste. */
  elements: () => T[]
  /** Éléments trouvés par la recherche. */
  affiches: () => T[]
  /** « thème coché », « thèmes cochés ». */
  libelles: [string, string]
}) {
  const coches = ref<string[]>([])
  const actionsVisibles = ref(false)
  const elementsCoches = computed(() => options.elements().filter(({ id }) => coches.value.includes(id)))
  const libelleCoches = computed(() => {
    const n = elementsCoches.value.length
    return n === 0 ? '' : `${n} ${options.libelles[n > 1 ? 1 : 0]}`
  })
  const actionsGroupees = computed(() => actionsVisibles.value && elementsCoches.value.length > 0)
  const idsCoches = () => elementsCoches.value.map(({ id }) => id)

  /** Coche ou décoche un élément, et avec lui ceux qu'il entraîne. */
  function basculerCoche(id: string, entraines: string[] = [id]) {
    coches.value = coches.value.includes(id)
      ? coches.value.filter((autre) => !entraines.includes(autre))
      : [...new Set([...coches.value, ...entraines])]
    actionsVisibles.value = true
  }
  /** Cocher ne vise que les éléments trouvés par la recherche ; décocher les vise tous. */
  function cocherTout(coche: boolean) {
    coches.value = coche ? [...new Set([...coches.value, ...options.affiches().map(({ id }) => id)])] : []
    actionsVisibles.value = true
  }

  return { coches, actionsVisibles, elementsCoches, libelleCoches, actionsGroupees, idsCoches, basculerCoche, cocherTout }
}
