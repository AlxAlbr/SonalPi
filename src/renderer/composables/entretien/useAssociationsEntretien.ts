import { onBeforeUnmount, ref, toRaw, watch } from 'vue'
import { casDeLEntretien, recueilsDeLEntretien, type AssociationEntretien } from '../../editor/associationsEntretien'
import { utiliserSonal } from '../sonal'

/** Délai avant de recalculer la liste pendant la frappe. */
const ATTENTE = 250

/** Cas ou recueils qui reprennent l'entretien ouvert, tenus à jour pendant le travail sur le texte. */
export function useAssociationsEntretien(type: 'cas' | 'recueils') {
  const { cas, recueils, variables, locuteurs, meta, membership, entretien, ouvertId, editor, donneesSourceOuverte } = utiliserSonal()
  const associations = ref<AssociationEntretien[]>([])
  let minuteur: ReturnType<typeof setTimeout> | undefined

  function calculer(): void {
    clearTimeout(minuteur)
    const entretienId = ouvertId.value
    const source = donneesSourceOuverte()
    if (!entretienId || !source) {
      associations.value = []
      return
    }
    const commun = { entretienId, titre: membership.value[entretienId]?.titre ?? entretienId, source }
    associations.value = type === 'cas'
      ? casDeLEntretien({ ...commun, cas: toRaw(cas.value), variables: toRaw(variables.value) })
      : recueilsDeLEntretien({ ...commun, recueils: toRaw(recueils.value) })
  }
  function planifier(): void {
    clearTimeout(minuteur)
    minuteur = setTimeout(calculer, ATTENTE)
  }

  watch([ouvertId, type === 'cas' ? cas : recueils, variables], calculer, { immediate: true, flush: 'post' })
  // Corriger le texte, réattribuer un tour ou saisir une donnée peut changer le contenu des cas.
  watch([locuteurs, () => meta.valeursGen, () => entretien.reperesPassages], planifier, { deep: true })
  watch(editor, (actuel, _ancien, nettoyer) => {
    actuel?.on('update', planifier)
    nettoyer(() => actuel?.off('update', planifier))
  }, { immediate: true })
  onBeforeUnmount(() => clearTimeout(minuteur))

  return associations
}
