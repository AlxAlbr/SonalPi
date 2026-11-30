import { computed, ref, watchEffect, type Ref } from 'vue'

/**
 *  Zoom des listes d'entretiens, du plus serré (0, à gauche) au plus aéré (2, à droite, par défaut).
 *  Le réglage est commun au Corpus et à l'analyse ;
 *  il est gardé dans le profil de l'utilisateur et repris au prochain démarrage.
 *  La disposition suit l'état le plus proche ;
 *  la hauteur des cartes et leur espacement glissent d'un état à l'autre.
 */
const DENSITES = ['tres-compact', 'compact', 'aere'] as const
export type DensiteEntretiens = typeof DENSITES[number]
export const LIBELLES_DENSITE = ['Très compact', 'Compact', 'Aéré']
const HAUTEURS_CARTE = [22, 40, 67]
const ECARTS_CARTES = [2, 5, 8]
export const ZOOM_MAX = DENSITES.length - 1

const zoom = ref(ZOOM_MAX)
/** Position donnée aux curseurs : le dernier réglage retenu, pas chaque pas du glissement. */
const zoomRetenu = ref(ZOOM_MAX)
let profilLu = false

function lireProfil(): void {
  if (profilLu) return
  profilLu = true
  try {
    window.sonal.profil.zoomEntretiens().then(
      (z) => { if (z !== null) zoom.value = zoomRetenu.value = z },
      () => { /* Réglage facultatif : on garde l'affichage aéré. */ },
    )
  } catch { /* Réglage facultatif. */ }
}

/** Valeur interpolée entre les états voisins du zoom courant. */
function interpoler(valeurs: number[]): number {
  const bas = Math.min(Math.floor(zoom.value), ZOOM_MAX - 1)
  const t = zoom.value - bas
  return valeurs[bas] + (valeurs[bas + 1] - valeurs[bas]) * t
}

/**
 *  Donne la densité courante ;
 *  avec une liste, sa hauteur de carte et son espacement suivent le curseur directement.
 */
export function useZoomEntretiens(liste?: Ref<HTMLElement | null>) {
  lireProfil()
  const indiceDensite = computed(() => Math.round(zoom.value))
  const densite = computed<DensiteEntretiens>(() => DENSITES[indiceDensite.value])
  if (liste) {
    watchEffect(() => {
      const element = liste.value
      if (!element) return
      element.style.setProperty('--h-carte', interpoler(HAUTEURS_CARTE) + 'px')
      element.style.setProperty('--ecart-cartes', interpoler(ECARTS_CARTES) + 'px')
    }, { flush: 'post' })
  }
  function glisser(valeur: number): void {
    zoom.value = valeur
  }
  /** Enregistré au relâchement du curseur, pas à chaque pas du glissement. */
  function memoriser(): void {
    zoomRetenu.value = zoom.value
    try {
      window.sonal.profil.memoriserZoomEntretiens(zoom.value).catch(() => { /* Réglage facultatif. */ })
    } catch { /* Réglage facultatif. */ }
  }
  return { zoomRetenu, indiceDensite, densite, glisser, memoriser }
}
