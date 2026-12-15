import { onScopeDispose, ref, watch, type Ref } from 'vue'
import type { OperationAterminer } from '../../../shared/corpus/operationsAterminer'
import { messageAttente } from '../../attente'
import { operationGlobaleEnCours } from '../../operationGlobaleCorpus'
import { suspendreTirageAutomatique } from '../../tirageAutomatique'

/** Rend les opérations interrompues visibles, même hors de leur écran de suivi. */
export function useOperationsAterminer(deps: {
  revision: Readonly<Ref<number>>
  distant: Readonly<Ref<string | null>>
}) {
  const operations = ref<OperationAterminer[]>([])
  const erreur = ref(false)
  const lecture = ref(false)
  let generation = 0
  let vivant = true
  let attente = false
  let minuteur: ReturnType<typeof setTimeout> | undefined
  let reprendreTirage: (() => void) | null = null
  watch(() => erreur.value || operations.value.some((op) => op.destination !== 'actualiser'), (suspendre) => {
    if (suspendre && !reprendreTirage) reprendreTirage = suspendreTirageAutomatique()
    else if (!suspendre) { reprendreTirage?.(); reprendreTirage = null }
  }, { flush: 'sync' })

  async function actualiser() {
    clearTimeout(minuteur)
    if (!vivant || !deps.distant.value) return
    if (messageAttente.value || operationGlobaleEnCours.value) { attente = true; return }
    attente = false
    const jeton = ++generation, revision = deps.revision.value
    lecture.value = true
    try {
      const resultat = await window.sonal.corpus.operationsAterminer()
      if (vivant && jeton === generation && revision === deps.revision.value) {
        operations.value = resultat; erreur.value = false
      }
    } catch {
      if (vivant && jeton === generation && revision === deps.revision.value) erreur.value = true
    } finally { if (vivant && jeton === generation) lecture.value = false }
  }
  /** Relit le suivi sans délai, pour confirmer un blocage avant de refuser une action.
   *  En cas d'échec, le dernier suivi connu reste la référence. */
  async function relire(): Promise<OperationAterminer[]> {
    if (!vivant || !deps.distant.value) return operations.value
    clearTimeout(minuteur)
    const jeton = ++generation, revision = deps.revision.value
    lecture.value = true
    try {
      const resultat = await window.sonal.corpus.operationsAterminer()
      if (vivant && jeton === generation && revision === deps.revision.value) {
        operations.value = resultat; erreur.value = false
      }
      return resultat
    } catch {
      return operations.value
    } finally { if (vivant && jeton === generation) lecture.value = false }
  }
  function programmer() {
    clearTimeout(minuteur)
    minuteur = setTimeout(() => { void actualiser() }, 100)
  }
  const arreter = window.sonal.corpus.surFinOperation(programmer)
  watch([deps.revision, deps.distant], () => {
    generation++; operations.value = []; erreur.value = false; lecture.value = false; attente = false
    clearTimeout(minuteur)
    if (deps.distant.value) void actualiser()
  }, { immediate: true, flush: 'sync' })
  watch([messageAttente, operationGlobaleEnCours], () => {
    if (attente && !messageAttente.value && !operationGlobaleEnCours.value) programmer()
  })
  onScopeDispose(() => { vivant = false; generation++; clearTimeout(minuteur); arreter(); reprendreTirage?.(); reprendreTirage = null })
  return { operations, erreur, lecture, actualiser, relire }
}
