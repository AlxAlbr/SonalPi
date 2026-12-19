import { computed, ref, watch, type Ref } from 'vue'
import { outilsVoletAffiches, type OutilVolet } from './ongletsEntretien'

/** Le dernier choix reste sur le poste, sans titre ni chemin du corpus. */
export function useOngletDroit(
  corpus: Ref<string | null>, entretien: Ref<string | null>,
  rechercheOuverte: Ref<boolean>, fermerRecherche: () => void,
) {
  const cle = computed(() => corpus.value && entretien.value
    ? `sonalpi.entretien.ongletDroit.${corpus.value}.${entretien.value}` : null)
  const selection = ref<OutilVolet | null>(null)
  const temporaire = ref<OutilVolet | null>(null)
  const ongletDroit = computed(() => temporaire.value ?? selection.value)
  const outilDroitVisible = computed(() => rechercheOuverte.value ? null : ongletDroit.value)

  function repli(): OutilVolet | null {
    const ids = outilsVoletAffiches.value
    return ids.includes('notes') ? 'notes' : ids[0] ?? null
  }

  // La reprise précède toute demande explicite, même si les deux arrivent dans le même rendu.
  watch(cle, (identifiant) => {
    temporaire.value = null
    let dernier: string | null = null
    try {
      if (identifiant) dernier = localStorage.getItem(identifiant)
    } catch { /* Stockage facultatif. */ }
    selection.value = outilsVoletAffiches.value.find(id => id === dernier) ?? repli()
  }, { immediate: true, flush: 'sync' })

  watch(outilsVoletAffiches, (ids) => {
    if (temporaire.value && ids.includes(temporaire.value)) {
      selection.value = temporaire.value
      temporaire.value = null
    }
    if (!selection.value || !ids.includes(selection.value)) selection.value = repli()
  }, { flush: 'sync' })

  function choisirOngletDroit(id: OutilVolet) {
    if (rechercheOuverte.value) fermerRecherche()
    if (!outilsVoletAffiches.value.includes(id)) {
      temporaire.value = id
      return
    }
    temporaire.value = null
    selection.value = id
    try {
      if (cle.value) localStorage.setItem(cle.value, id)
    } catch { /* Stockage facultatif. */ }
  }

  function quitterOutilTemporaire() {
    temporaire.value = null
  }

  return { ongletDroit, outilDroitVisible, choisirOngletDroit, quitterOutilTemporaire }
}
