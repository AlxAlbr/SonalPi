import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { ONGLETS_PAR_DEFAUT, ONGLETS_PAR_ZONE, type OngletEntretien } from './ongletsEntretien'

export type { OngletEntretien }
type Zone = 'haut' | 'bas'

/** Organisation des outils en une ou deux zones, sans recréer leurs contenus.
 *  Un outil masqué n'apparaît jamais : une demande qui le vise est ignorée.
 *  Sans aucun onglet affiché, aucun outil n'est actif.
 *  La zone du haut garde au plus quatre onglets : les suivants passent dans celle du bas. */
export function usePanneauxEntretien(
  ongletDemande: Ref<OngletEntretien>,
  affiches: Ref<readonly OngletEntretien[]> = ref(ONGLETS_PAR_DEFAUT),
) {
  const ongletsBas = ref<OngletEntretien[]>([])
  const actifHaut = ref<OngletEntretien | null>(affiches.value.includes(ongletDemande.value) ? ongletDemande.value : affiches.value[0] ?? null)
  const actifBas = ref<OngletEntretien | null>(null)
  const ongletsHaut = computed(() => affiches.value.filter((id) => !ongletsBas.value.includes(id)))
  const partage = computed(() => ongletsBas.value.length > 0)
  const colonne = ref<HTMLElement | null>(null)
  const cibleHaut = ref<HTMLElement | null>(null)
  const cibleBas = ref<HTMLElement | null>(null)
  const ongletGlisse = ref<OngletEntretien | null>(null)
  const destination = ref<Zone | null>(null)
  const position = ref({ x: 0, y: 0 })
  let depart: { id: number; onglet: OngletEntretien; x: number; y: number } | null = null
  let ignorerClic = false
  let attenteClic: ReturnType<typeof setTimeout> | undefined
  // Pointeur d'un glissement annulé par Échap : son relâchement ne doit pas compter comme un clic.
  let pointeurAnnule: number | null = null
  /** Part du haut (en %) réglée à la main ; `null` : chaque zone suit la hauteur de son contenu. */
  const proportionHaut = ref<number | null>(null)
  let redimensionnement: number | null = null

  /** Fait descendre les onglets du haut en trop, en gardant `garder` en haut.
   *  L'outil affiché en haut qui descend reste affiché, dans la zone du bas. */
  function limiterHaut(garder?: OngletEntretien) {
    const autres = ongletsHaut.value.filter((id) => id !== garder)
    const places = ONGLETS_PAR_ZONE - (autres.length < ongletsHaut.value.length ? 1 : 0)
    const surplus = autres.slice(places)
    if (!surplus.length) return
    ongletsBas.value = [...ongletsBas.value, ...surplus]
    if (actifHaut.value && surplus.includes(actifHaut.value)) {
      actifBas.value = actifHaut.value
      actifHaut.value = ongletsHaut.value[0] ?? null
    } else if (!actifBas.value) {
      actifBas.value = surplus[0]
    }
  }
  limiterHaut()

  // Il n'y a rien à regrouper quand le haut est déjà plein.
  const peutRegrouper = computed(() => partage.value && ongletsHaut.value.length < ONGLETS_PAR_ZONE)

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
    if (actifHaut.value && !onglets.includes(actifHaut.value)) actifHaut.value = null
    limiterHaut()
    if (actifBas.value && !ongletsBas.value.includes(actifBas.value)) actifBas.value = ongletsBas.value[0] ?? null
    if (!actifHaut.value || !ongletsHaut.value.includes(actifHaut.value)) actifHaut.value = ongletsHaut.value[0] ?? null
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
      // Un haut déjà plein cède son dernier onglet au bas.
      limiterHaut(id)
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
    proportionHaut.value = null
    limiterHaut()
    selectionner(ongletDemande.value)
    if (actifHaut.value) void rendreFocus(actifHaut.value)
  }

  function commencerGlissement(event: PointerEvent, id: OngletEntretien) {
    if (event.button !== 0 || depart || redimensionnement !== null) return
    pointeurAnnule = null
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
    if (pointeurAnnule === event.pointerId) {
      pointeurAnnule = null
      ignorerClicApresGlissement()
      return
    }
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
    pointeurAnnule = depart.id
    depart = null
    ongletGlisse.value = null
    destination.value = null
    event.preventDefault()
  }

  // Hauteur des deux zones, réglée à la main entre 20 % et 80 % ;
  // sans deuxième zone, le réglage automatique revient.
  watch(partage, (partagee) => { if (!partagee) proportionHaut.value = null })

  function reglerProportion(valeur: number) {
    proportionHaut.value = Math.max(20, Math.min(80, valeur))
  }

  /** Part actuelle du haut, mesurée à l'écran, pour partir de la disposition automatique. */
  function proportionAffichee(): number {
    const haut = cibleHaut.value?.getBoundingClientRect().height ?? 0
    const bas = cibleBas.value?.getBoundingClientRect().height ?? 0
    return haut + bas > 0 ? (100 * haut) / (haut + bas) : 50
  }

  function commencerRedimensionnement(event: PointerEvent) {
    if (event.button !== 0 || redimensionnement !== null || depart) return
    event.preventDefault()
    redimensionnement = event.pointerId
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  function redimensionner(event: PointerEvent) {
    if (redimensionnement !== event.pointerId || !cibleHaut.value || !cibleBas.value) return
    const haut = cibleHaut.value.getBoundingClientRect()
    const bas = cibleBas.value.getBoundingClientRect()
    const hauteur = bas.bottom - haut.top
    if (hauteur > 0) reglerProportion((100 * (event.clientY - haut.top)) / hauteur)
  }

  function terminerRedimensionnement() {
    redimensionnement = null
  }

  function redimensionnerAuClavier(event: KeyboardEvent) {
    const actuelle = proportionHaut.value ?? proportionAffichee()
    const valeurs: Record<string, number> = { ArrowUp: actuelle - 5, ArrowDown: actuelle + 5, Home: 20, End: 80 }
    if (!(event.key in valeurs)) return
    event.preventDefault()
    reglerProportion(valeurs[event.key])
  }

  function revenirAuReglageAutomatique() {
    proportionHaut.value = null
  }

  // L'éditeur peut garder le focus pendant le glissement d'un onglet.
  onMounted(() => document.addEventListener('keydown', annulerGlissement))
  onBeforeUnmount(() => {
    clearTimeout(attenteClic)
    document.removeEventListener('keydown', annulerGlissement)
  })

  return {
    ongletsHaut, ongletsBas, actifHaut, actifBas, partage, peutRegrouper, proportionHaut,
    colonne, cibleHaut, cibleBas, ongletGlisse, destination, position,
    visible, cliquer, deplacer, deplacerAuClavier, regrouper, commencerGlissement, glisser, terminerGlissement,
    commencerRedimensionnement, redimensionner, terminerRedimensionnement, redimensionnerAuClavier,
    revenirAuReglageAutomatique,
  }
}
