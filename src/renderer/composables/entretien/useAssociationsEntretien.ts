import { computed, onBeforeUnmount, shallowRef, toRaw, watch, type Ref } from 'vue'
import type { EntretienFichier } from '../../../shared/format'
import { casDeLEntretien, recueilsDeLEntretien, type CasAssocie, type RecueilAssocie } from '../../editor/associationsEntretien'
import type { SourcePassagePreparee } from '../../editor/passages'
import { utiliserSonal } from '../sonal'

/** Délai avant de recalculer la liste pendant la frappe. */
const ATTENTE = 250

/** Recalcule une liste quand l'entretien ouvert, son texte ou les sources indiquées changent. */
function suivreEntretien<T>(
  sources: Ref<unknown>[],
  lire: (ouvert: { entretienId: string; titre: string; source: EntretienFichier }) => T[],
): Ref<T[]> {
  const { locuteurs, meta, membership, entretien, ouvertId, editor, donneesSourceOuverte } = utiliserSonal()
  const liste = shallowRef<T[]>([])
  let minuteur: ReturnType<typeof setTimeout> | undefined

  function calculer(): void {
    clearTimeout(minuteur)
    const entretienId = ouvertId.value
    const source = donneesSourceOuverte()
    liste.value = entretienId && source
      ? lire({ entretienId, titre: membership.value[entretienId]?.titre ?? entretienId, source })
      : []
  }
  function planifier(): void {
    clearTimeout(minuteur)
    minuteur = setTimeout(calculer, ATTENTE)
  }

  watch([ouvertId, ...sources], calculer, { immediate: true, flush: 'post' })
  // Corriger le texte, réattribuer un tour ou saisir une donnée peut changer le contenu des cas.
  watch([locuteurs, () => meta.valeursGen, () => entretien.reperesPassages], planifier, { deep: true })
  watch(editor, (actuel, _ancien, nettoyer) => {
    actuel?.on('update', planifier)
    nettoyer(() => actuel?.off('update', planifier))
  }, { immediate: true })
  onBeforeUnmount(() => clearTimeout(minuteur))

  return liste
}

/** Cas qui reprennent l'entretien ouvert, tenus à jour pendant le travail sur le texte. */
export function useCasEntretien(): Ref<CasAssocie[]> {
  const { cas, variables } = utiliserSonal()
  return suivreEntretien([cas, variables], (ouvert) =>
    casDeLEntretien({ ...ouvert, cas: toRaw(cas.value), variables: toRaw(variables.value) }))
}

/** Recueils qui citent l'entretien ouvert, avec les passages qu'ils prennent ailleurs. */
export function useRecueilsEntretien(): Ref<RecueilAssocie[]> {
  const { recueils, membership, ouvertId, lireSourcesPassages } = utiliserSonal()
  const autres = shallowRef<Map<string, SourcePassagePreparee> | null>(null)
  const cites = computed(() => Object.values(recueils.value)
    .map(({ items }) => items.flatMap((item) => item.type === 'passage' ? [item.source.entretienId] : []))
    .filter((ids) => ouvertId.value && ids.includes(ouvertId.value))
    .flat()
    .filter((id) => id !== ouvertId.value))

  let generation = 0
  watch([cites, membership], async () => {
    const maGeneration = ++generation
    const lues = await lireSourcesPassages(cites.value)
    if (maGeneration === generation) autres.value = lues
  }, { immediate: true })

  return suivreEntretien([recueils, membership, autres], (ouvert) => recueilsDeLEntretien({
    ...ouvert, recueils: toRaw(recueils.value), membership: toRaw(membership.value), autres: autres.value,
  }))
}
