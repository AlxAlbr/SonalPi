import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { ONGLETS_PAR_DEFAUT, type OngletEntretien } from './ongletsEntretien'

export type { OngletEntretien }
type Zone = 'haut' | 'bas'

/** Organisation des outils en une ou deux zones, sans recréer leurs contenus.
 *  Un outil masqué n'apparaît jamais : une demande qui le vise est ignorée.
 *  Sans aucun onglet affiché, aucun outil n'est actif. */
export function usePanneauxEntretien(
  ongletDemande: Ref<OngletEntretien>,
  affiches: Ref<readonly OngletEntretien[]> = ref(ONGLETS_PAR_DEFAUT),
) {
  const ongletsBas = ref<OngletEntretien[]>([])
  const actifHaut = ref<OngletEntretien | null>(affiches.value.includes(ongletDemande.value) ? ongletDemande.value : affiches.value[0] ?? null)
  const actifBas = ref<OngletEntretien | null>(null)
  const ongletsHaut = computed(() => affiches.value.filter((id) => !ongletsBas.value.includes(id)))
  const partage = computed(() => ongletsBas.value.length > 0)
  const proportionHaut = ref(50)
  const colonne = ref<HTMLElement | null>(null)
  const cibleHaut = ref<HTMLElement | null>(null)
  const cibleBas = ref<HTMLElement | null>(null)
  const ongletGlisse = ref<OngletEntretien | null>(null)
  const destination = ref<Zone | null>(null)
  const position = ref({ x: 0, y: 0 })
  let depart: { id: number; onglet: OngletEntretien; x: number; y: number } | null = null
  let redimensionnement: number | null = null
  let ignorerClic = false
  let attenteClic: ReturnType<typeof setTimeout> | undefined

  function visible(id: OngletEntretien) {
    return actifHaut.value === id || actifBas.value === id
  }

  function selectionner(id: OngletEntretien) {
    if (!affiches.value.includes(id)) return
    if (ongletsBas.value.includes(id)) actifBas.value = id
    else actifHaut.value = id
  }
  watch(ongletDemande, selectionner, { immediate: true })

  // Après un changement d'onglets, l'outil retiré laisse place au premier outil restant.
  watch(affiches, (onglets) => {
    ongletsBas.value = ongletsBas.value.filter((id) => onglets.includes(id))
    if (ongletsBas.value.length === onglets.length) ongletsBas.value = []
    if (actifBas.value && !ongletsBas.value.includes(actifBas.value)) actifBas.value = ongletsBas.value[0] ?? null
    if (!actifHaut.value || !onglets.includes(actifHaut.value)) {
      actifHaut.value = onglets.find((id) => !ongletsBas.value.includes(id)) ?? null
    }
    if (actifHaut.value && !onglets.includes(ongletDemande.value)) ongletDemande.value = actifHaut.value
  })

  function cliquer(id: OngletEntretien) {
    if (ignorerClic) return
    selectionner(id)
    ongletDemande.value = id
  }

  function deplacer(id: OngletEntretien, zone: Zone) {
    const enBas = ongletsBas.value.includes(id)
    if (zone === 'bas' && !enBas) {
      // Une zone vide en haut rendrait le retour aux autres outils ambigu.
      if (ongletsHaut.value.length === 1) return
      ongletsBas.value.push(id)
      if (actifHaut.value === id) actifHaut.value = ongletsHaut.value.find((onglet) => onglet !== id)!
      actifBas.value = id
      ongletDemande.value = id
    } else if (zone === 'haut' && enBas) {
      ongletsBas.value = ongletsBas.value.filter((onglet) => onglet !== id)
      actifHaut.value = id
      if (actifBas.value === id) actifBas.value = ongletsBas.value[0] ?? null
      ongletDemande.value = id
    }
  }

  async function rendreFocus(id: OngletEntretien) {
    await nextTick()
    colonne.value?.querySelector<HTMLButtonElement>(`[data-onglet="${id}"]`)?.focus()
  }

  function deplacerAuClavier(id: OngletEntretien, zone: Zone) {
    deplacer(id, zone)
    void rendreFocus(id)
  }

  function regrouper() {
    ongletsBas.value = []
    actifBas.value = null
    selectionner(ongletDemande.value)
    if (actifHaut.value) void rendreFocus(actifHaut.value)
  }

  function commencerGlissement(event: PointerEvent, id: OngletEntretien) {
    if (event.button !== 0 || depart || redimensionnement !== null) return
    depart = { id: event.pointerId, onglet: id, x: event.clientX, y: event.clientY }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  function contient(element: HTMLElement | null, x: number, y: number) {
    if (!element) return false
    const rect = element.getBoundingClientRect()
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
  }

  function zoneAuPoint(x: number, y: number): Zone | null {
    if (contient(cibleBas.value, x, y)) return 'bas'
    return contient(cibleHaut.value, x, y) ? 'haut' : null
  }

  function glisser(event: PointerEvent) {
    if (depart?.id !== event.pointerId) return
    if (!ongletGlisse.value && Math.hypot(event.clientX - depart.x, event.clientY - depart.y) < 6) return
    ongletGlisse.value = depart.onglet
    position.value = { x: event.clientX, y: event.clientY }
    destination.value = zoneAuPoint(event.clientX, event.clientY)
  }

  function ignorerClicApresGlissement() {
    ignorerClic = true
    clearTimeout(attenteClic)
    attenteClic = setTimeout(() => { ignorerClic = false }, 0)
  }

  function terminerGlissement(event: PointerEvent) {
    if (depart?.id !== event.pointerId) return
    if (ongletGlisse.value) {
      const zone = zoneAuPoint(event.clientX, event.clientY)
      if (event.type === 'pointerup' && zone) deplacer(depart.onglet, zone)
      // Le clic émis après le relâchement ne doit pas changer l'outil resté en haut.
      ignorerClicApresGlissement()
    }
    depart = null
    ongletGlisse.value = null
    destination.value = null
  }

  function annulerGlissement(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !depart) return
    ignorerClicApresGlissement()
    depart = null
    ongletGlisse.value = null
    destination.value = null
    event.preventDefault()
  }

  function commencerRedimensionnement(event: PointerEvent) {
    if (event.button !== 0 || redimensionnement !== null || depart) return
    event.preventDefault()
    redimensionnement = event.pointerId
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  function reglerProportion(valeur: number) {
    proportionHaut.value = Math.max(20, Math.min(80, valeur))
  }

  function redimensionner(event: PointerEvent) {
    if (redimensionnement !== event.pointerId || !colonne.value) return
    const rect = colonne.value.getBoundingClientRect()
    if (rect.height > 0) reglerProportion(100 * (event.clientY - rect.top) / rect.height)
  }

  function terminerRedimensionnement() {
    redimensionnement = null
  }

  function redimensionnerAuClavier(event: KeyboardEvent) {
    const valeurs: Record<string, number> = {
      ArrowUp: proportionHaut.value - 5, ArrowDown: proportionHaut.value + 5, Home: 20, End: 80,
    }
    if (!(event.key in valeurs)) return
    event.preventDefault()
    reglerProportion(valeurs[event.key])
  }

  // L'éditeur peut garder le focus pendant le glissement d'un onglet.
  onMounted(() => document.addEventListener('keydown', annulerGlissement))
  onBeforeUnmount(() => {
    clearTimeout(attenteClic)
    document.removeEventListener('keydown', annulerGlissement)
  })

  return {
    ongletsHaut, ongletsBas, actifHaut, actifBas, partage, proportionHaut,
    colonne, cibleHaut, cibleBas, ongletGlisse, destination, position,
    visible, cliquer, deplacer, deplacerAuClavier, regrouper, commencerGlissement, glisser, terminerGlissement,
    commencerRedimensionnement, redimensionner, terminerRedimensionnement, redimensionnerAuClavier,
  }
}
