<script lang="ts">
// Une seule bulle reste ouverte lorsque l’on passe d’un locuteur à l’autre.
let fermerBulleCourante: (() => void) | undefined
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import type { LigneRepertoireLocuteurs, ParticipationRepertoireLocuteurs } from '../../../../shared/corpus/repertoireLocuteurs'
import type { Variable } from '../../../../shared/format'
import { libelleRole } from '../../../../shared/entretien/locuteurs'

const props = withDefaults(defineProps<{ locuteur: LigneRepertoireLocuteurs; variables?: Variable[]; actif?: boolean }>(), {
  variables: () => [], actif: true,
})
type Rubrique = 'sources' | 'interventions' | 'variables' | 'informations'
const racine = ref<HTMLElement | null>(null), bulle = ref<HTMLElement | null>(null)
const ouvert = ref<Rubrique | null>(null), epingle = ref(false)
const position = ref({ left: '12px', top: '12px' })
const id = useId()
const titres: Record<Rubrique, string> = { sources: 'Sources', interventions: 'Interventions', variables: 'Variables renseignées', informations: 'Rôle et pseudonyme' }
const titre = computed(() => ouvert.value ? `${titres[ouvert.value]} de ${props.locuteur.nom}` : '')
const sources = computed(() => [...new Map(props.locuteur.participations.map((p) => [p.entretienId, p.entretienTitre]))].map(([id, titre]) => ({ id, titre })))
const nombreVariables = computed(() => new Set(props.locuteur.participations.flatMap((p) =>
  Object.entries(p.informations?.valeursLoc ?? {}).filter(([, valeur]) => valeur.trim()).map(([id]) => id),
)).size)
function sansPseudoNiRole(informations: ParticipationRepertoireLocuteurs['informations']) {
  return !!informations && informations.interviewer === undefined && !informations.pseudo?.trim() && informations.pseudoEtat !== 'refuse'
}
const aucunPseudoNiRole = computed(() => props.locuteur.participations.length > 0 && props.locuteur.participations.every((p) => sansPseudoNiRole(p.informations)))
function valeurs(valeursLoc: Record<string, string>) {
  return Object.entries(valeursLoc).filter(([, valeur]) => valeur.trim()).map(([id, valeur]) => {
    const variable = props.variables.find((v) => v.id === id)
    return { id, nom: variable?.lib ?? 'Variable non décrite', valeur: variable?.modalites.find((m) => m.id === valeur)?.lib ?? 'Valeur non décrite' }
  })
}
let ancre: HTMLElement | null = null, fermeture: ReturnType<typeof setTimeout> | undefined, generation = 0
function garder() { clearTimeout(fermeture) }
function fermer(retour = false) {
  garder(); generation++; ouvert.value = null; epingle.value = false
  if (fermerBulleCourante === fermerIci) fermerBulleCourante = undefined
  if (retour && ancre?.isConnected) ancre.focus()
}
function fermerIci() { fermer() }
function quitter() { garder(); if (!epingle.value) fermeture = setTimeout(() => fermer(), 180) }
async function ouvrir(rubrique: Rubrique, event: MouseEvent) {
  garder()
  if (!props.actif || epingle.value) return
  if (fermerBulleCourante !== fermerIci) fermerBulleCourante?.()
  fermerBulleCourante = fermerIci
  const jeton = ++generation
  ancre = event.currentTarget as HTMLElement
  ouvert.value = rubrique
  await nextTick()
  if (jeton !== generation || !bulle.value || !ancre.isConnected) return
  const rectangle = ancre.getBoundingClientRect(), cadre = bulle.value.getBoundingClientRect()
  const gauche = Math.max(12, Math.min(rectangle.left, window.innerWidth - cadre.width - 12))
  const bas = rectangle.bottom + 6
  const haut = bas + cadre.height <= window.innerHeight - 12 ? bas : rectangle.top - cadre.height - 6
  position.value = { left: `${gauche}px`, top: `${Math.max(12, Math.min(haut, window.innerHeight - cadre.height - 12))}px` }
}
async function basculer(rubrique: Rubrique, event: MouseEvent) {
  if (epingle.value && ouvert.value === rubrique) { fermer(); return }
  epingle.value = false
  const attente = ouvrir(rubrique, event)
  epingle.value = true
  await attente
  if (ouvert.value === rubrique && epingle.value) bulle.value?.focus()
}
function dehors(event: Event) {
  const cible = event.target instanceof Node ? event.target : null
  if (!racine.value?.contains(cible) && !bulle.value?.contains(cible)) fermer()
}
function clavier(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.preventDefault(); event.stopPropagation()
  fermer(true)
}
function defiler(event: Event) { if (!(event.target instanceof Node) || !bulle.value?.contains(event.target)) fermer() }
watch(ouvert, (rubrique, _, nettoyer) => {
  if (!rubrique) return
  document.addEventListener('pointerdown', dehors, true)
  document.addEventListener('keydown', clavier, true)
  window.addEventListener('scroll', defiler, true)
  window.addEventListener('resize', dehors)
  nettoyer(() => {
    document.removeEventListener('pointerdown', dehors, true)
    document.removeEventListener('keydown', clavier, true)
    window.removeEventListener('scroll', defiler, true)
    window.removeEventListener('resize', dehors)
  })
})
// Une liste relue met la bulle à jour sans la fermer.
watch(() => props.locuteur.cle, () => fermer())
watch(() => props.actif, (actif) => { if (!actif) fermer() })
onBeforeUnmount(() => fermer())
</script>

<template>
  <span ref="racine" class="informations-locuteur" @click.stop @keydown.stop @mouseleave="quitter">
    <span v-if="sources.length === 1" class="sources-locuteur">{{ sources[0].titre }}</span>
    <button v-else type="button" class="sources-locuteur" :aria-label="`Sources de ${locuteur.nom}`" aria-haspopup="dialog" :aria-expanded="ouvert === 'sources'" :aria-controls="ouvert === 'sources' ? id : undefined"
      @mouseenter="ouvrir('sources', $event)" @click="basculer('sources', $event)">{{ sources.length }} sources</button>
    <button type="button" class="interventions-locuteur" :aria-label="`Interventions de ${locuteur.nom}`" aria-haspopup="dialog" :aria-expanded="ouvert === 'interventions'" :aria-controls="ouvert === 'interventions' ? id : undefined"
      @mouseenter="ouvrir('interventions', $event)" @click="basculer('interventions', $event)">({{ locuteur.interventions }})</button>
    <span aria-hidden="true">·</span>
    <button type="button" class="variables-locuteur" :aria-label="`Variables de ${locuteur.nom}`" aria-haspopup="dialog" :aria-expanded="ouvert === 'variables'" :aria-controls="ouvert === 'variables' ? id : undefined"
      @mouseenter="ouvrir('variables', $event)" @click="basculer('variables', $event)">{{ nombreVariables }} var</button>
    <button type="button" class="role-locuteur" :aria-label="`Informations de ${locuteur.nom}`" aria-haspopup="dialog" :aria-expanded="ouvert === 'informations'" :aria-controls="ouvert === 'informations' ? id : undefined"
      @mouseenter="ouvrir('informations', $event)" @click="basculer('informations', $event)">i</button>
  </span>
  <Teleport to="body">
    <section v-if="ouvert" :id="id" ref="bulle" class="bulle-locuteur" role="dialog" :aria-label="titre" tabindex="-1" :style="position"
      @mouseenter="garder" @mouseleave="quitter">
      <header><h3>{{ titre }}</h3><button v-if="epingle" type="button" aria-label="Fermer les informations" @click="fermer(true)">×</button></header>
      <ul v-if="ouvert === 'sources'" class="sources"><li v-for="source in sources" :key="source.id">{{ source.titre }}</li></ul>
      <p v-else-if="ouvert === 'interventions'">{{ locuteur.interventions }} intervention{{ locuteur.interventions !== 1 ? 's' : '' }}</p>
      <p v-else-if="ouvert === 'variables' && nombreVariables === 0">Pas de variable</p>
      <p v-else-if="ouvert === 'informations' && aucunPseudoNiRole">ni pseudo, ni rôle déclaré</p>
      <template v-else>
        <article v-for="p in locuteur.participations" :key="JSON.stringify([p.entretienId, p.participationId])">
          <h4>{{ p.entretienTitre }}<template v-if="p.nom !== locuteur.nom"> · {{ p.nom }}</template></h4>
          <p v-if="!p.informations">Informations indisponibles pour cette source.</p>
          <template v-else-if="ouvert === 'variables'">
            <dl v-if="valeurs(p.informations.valeursLoc).length"><template v-for="valeur in valeurs(p.informations.valeursLoc)" :key="valeur.id"><dt>{{ valeur.nom }}</dt><dd>{{ valeur.valeur }}</dd></template></dl>
            <p v-else>Pas de variable</p>
          </template>
          <p v-else-if="sansPseudoNiRole(p.informations)">ni pseudo, ni rôle déclaré</p>
          <template v-else>
            <p>{{ libelleRole(p.informations) }}</p>
            <p>Pseudonyme : {{ p.informations.pseudoEtat === 'refuse' ? 'non souhaité' : p.informations.pseudo?.trim() || 'non renseigné' }}</p>
          </template>
        </article>
      </template>
    </section>
  </Teleport>
</template>

<style scoped>
.informations-locuteur { display: inline-flex; align-items: center; gap: .35rem; min-width: 0; color: #5d6878; font-size: .75rem; white-space: nowrap; }
.informations-locuteur button { flex: none; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.informations-locuteur .sources-locuteur { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.informations-locuteur button:hover, .informations-locuteur button[aria-expanded=true] { color: #245caa; text-decoration: underline; }
.informations-locuteur button:focus-visible { outline: 2px solid #356ac3; outline-offset: 2px; border-radius: 2px; }
.informations-locuteur .role-locuteur { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; width: 14px; height: 14px; margin-left: .1rem; border: 1px solid currentColor; border-radius: 50%; font-family: serif; font-weight: 700; font-size: 11px; }
.bulle-locuteur { position: fixed; z-index: 2000; box-sizing: border-box; width: 22rem; max-width: calc(100vw - 24px); max-height: min(24rem, calc(100vh - 24px)); overflow: auto; padding: .75rem; border: 1px solid #c9d5e5; border-radius: 8px; background: #fff; color: #263344; box-shadow: 0 4px 18px #26334426; font-size: .8rem; user-select: text; }
.bulle-locuteur:focus-visible { outline: 2px solid #356ac3; outline-offset: 2px; }
.bulle-locuteur header { display: flex; align-items: flex-start; gap: .5rem; }
.bulle-locuteur h3 { flex: 1; margin: 0; font-size: .85rem; overflow-wrap: anywhere; }
.bulle-locuteur header button { flex: none; padding: 0 .2rem; border: 0; background: transparent; font-size: 1rem; cursor: pointer; }
.bulle-locuteur article { margin-top: .6rem; padding-top: .5rem; border-top: 1px solid #e1e7f0; overflow-wrap: anywhere; }
.bulle-locuteur h4 { margin: 0 0 .3rem; font-size: .8rem; }
.bulle-locuteur p { margin: .25rem 0 0; }
.bulle-locuteur dl { margin: 0; }
.bulle-locuteur dt { margin-top: .25rem; font-weight: 600; }
.bulle-locuteur dd { margin: .1rem 0 0 .6rem; }
.sources { margin: .5rem 0 0; padding-left: 1rem; }
.sources li { margin: .3rem 0; overflow-wrap: anywhere; }
</style>
