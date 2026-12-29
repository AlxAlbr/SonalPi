<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { ApercuRetraitVarianteAnon, BilanRetraitVarianteAnon, BilanRetraitVarianteDistant, DemandeRetraitVarianteAnon, SuiviRetraitVarianteAnon } from '../../../../shared/corpus/retraitVarianteAnon'
import { avancement, bilanImpossible, diagnosticAnon, incertitude, indisponible, lectureImpossible, nombre, portee, suiviAbsent } from '../../../messagesPseudonymisation'
import EntretiensDifferesAnon from './EntretiensDifferesAnon.vue'
import { activiteDialogueAnon, vDialogueAnon } from '../dialoguesAnon'
import BlocageRetrait from './BlocageRetraitAnon.vue'
import type { BlocageRetraitAnon } from '../../../../shared/corpus/lotAnon'
import BilanRegleAnon from './BilanRegleAnon.vue'

const props = defineProps<{ titres?: Record<string, { titre?: string }>; demande: DemandeRetraitVarianteAnon; disponible: boolean; contexte: number; fournisseur?: string | null; suivi?: SuiviRetraitVarianteAnon | null }>()
const emit = defineEmits<{ fermer: []; termine: [bilan: BilanRetraitVarianteAnon]; partiel: [suivi: SuiviRetraitVarianteAnon]; activite: [occupe: boolean] }>()
const { boite, enCours, activite } = activiteDialogueAnon(v => emit('activite', v))
const demande = JSON.parse(JSON.stringify(props.demande)) as DemandeRetraitVarianteAnon
const apercu = ref<ApercuRetraitVarianteAnon | null>(null), confirme = ref(false)
const suivi = ref(props.suivi ?? null), incertain = ref(props.suivi?.statut === 'indetermine')
const erreur = ref(''), etape = ref(''), perime = ref(false)
const distant = computed(() => props.fournisseur === 'gitlab' || props.fournisseur === 'webdav')
const bloque = computed(() => perime.value || !props.disponible || enCours.value || incertain.value || suivi.value?.varianteRetiree || suivi.value?.miroirIncomplet)
const blocage = ref<BlocageRetraitAnon | null>(null)
const autorise = computed(() => !bloque.value && !blocage.value && apercu.value?.faisable && apercu.value.applicationDisponible)
let generation = 0
watch(() => [props.contexte, props.disponible, props.fournisseur, JSON.stringify(props.demande)], () => {
  generation++; perime.value = true; apercu.value = null; confirme.value = false
}, { flush: 'sync' })
onUnmounted(() => { generation++ })
function fermer() { if (!enCours.value) emit('fermer') }
function commencer(action: string) {
  apercu.value = null; blocage.value = null; confirme.value = false; erreur.value = ''; etape.value = action; activite(true)
  return ++generation
}
async function preparer() {
  if (bloque.value) return
  const g = commencer('Recherche des passages concernés')
  try {
    const a = suivi.value
      ? await window.sonal.corpus.apercuRepriseRetraitVarianteAnon(suivi.value.operationId)
      : await window.sonal.corpus.apercuRetraitVarianteAnon(structuredClone(demande))
    if (g === generation) {
      apercu.value = a
      blocage.value = a.blocage ?? null
    }
  } catch { if (g === generation) erreur.value = bilanImpossible }
  finally { if (boite.value) activite(false) }
}
function resultat(bilan: BilanRetraitVarianteAnon | BilanRetraitVarianteDistant) {
  if ('statut' in bilan && bilan.statut !== 'termine') {
    suivi.value = { ...bilan, demande: structuredClone(demande) }
    incertain.value = bilan.statut === 'indetermine'
    emit('partiel', suivi.value)
  } else emit('termine', bilan)
}
async function appliquer() {
  if (!autorise.value || !apercu.value || !confirme.value) return
  const token = apercu.value.token
  const g = commencer('Retrait en cours')
  try {
    const bilan = await window.sonal.corpus.retirerVarianteAnon(token, true)
    if (g !== generation) return
    if ('statut' in bilan && bilan.statut === 'bloque') blocage.value = bilan
    else resultat(bilan)
  } catch {
    if (g !== generation) return
    incertain.value = true
    erreur.value = distant.value ? incertitude : 'Retrait interrompu : rouvrez le corpus pour vérifier ce qui a été enregistré.'
  } finally { if (boite.value) activite(false) }
}
async function relireSuivi() {
  if (enCours.value || perime.value || !distant.value) return
  const g = commencer('Vérification du retrait')
  incertain.value = true
  try {
    const actuel = suivi.value ?? await window.sonal.corpus.suiviRetraitVarianteAnon()
    if (g !== generation) return
    if (!actuel || JSON.stringify(actuel.demande) !== JSON.stringify(demande)) { erreur.value = suiviAbsent; return }
    const bilan = await window.sonal.corpus.relireSuiviRetraitVarianteAnon(actuel.operationId)
    if (g === generation) resultat(bilan)
  } catch { if (g === generation) erreur.value = lectureImpossible }
  finally { if (boite.value) activite(false) }
}
onMounted(() => { if (!suivi.value) void preparer() })
</script>
<template>
  <div class="voile" @click.self="fermer">
    <div ref="boite" v-dialogue-anon class="dialogue" role="dialog" aria-modal="true" aria-labelledby="titre-retrait-variante" :aria-busy="enCours" @keydown.esc.stop.prevent="fermer">
      <header><h2 id="titre-retrait-variante">{{ blocage ? 'Retrait impossible' : suivi && !apercu ? 'Retrait de variante à terminer' : `Retirer « ${demande.pseudoRetire} » pour « ${demande.regleAvant.entite.join(' / ')} » ?` }}</h2>
        <button :disabled="enCours" @click="fermer">{{ blocage || suivi || incertain ? 'Fermer' : 'Annuler' }}</button></header>
      <p v-if="perime" role="alert">La règle ou le corpus a changé. Fermez cette fenêtre et vérifiez le nouveau bilan.</p>
      <p v-else-if="enCours" role="status">{{ etape }}…</p>
      <BlocageRetrait v-else-if="blocage" :blocage="blocage" @verifier="preparer" />
      <template v-else-if="apercu">
        <p>« {{ demande.pseudoConserve }} » deviendra le seul pseudonyme de cette règle.</p>
        <template v-if="apercu.bilan.annotations">
          <p><strong>{{ portee(apercu.bilan.annotations, apercu.bilan.entretiens, apercu.bilan.exceptions) }}</strong></p>
          <p v-if="apercu.bilan.exceptions">Les exceptions restent en clair. Seul leur pseudonyme mémorisé change.</p>
          <p v-if="apercu.bilan.incluses">{{ nombre(apercu.bilan.incluses, 'choix masqué sera aussi modifié.', 'choix masqués seront aussi modifiés.') }}</p>
          <p v-if="distant">Les deux variantes restent proposées jusqu’à la fin du retrait.</p>
        </template>
        <p v-else-if="apercu.faisable">{{ suivi ? 'Aucun autre entretien ne sera modifié.' : 'Cette variante n’est utilisée dans aucun entretien.' }}</p>
        <BilanRegleAnon :apercu="apercu" />
        <label><input v-model="confirme" type="checkbox" :disabled="!autorise" /> Je confirme le retrait de « {{ demande.pseudoRetire }} »{{ apercu.bilan.annotations ? ` et son remplacement par « ${demande.pseudoConserve} »` : '' }}.</label>
        <button :disabled="!autorise || !confirme" @click="appliquer">{{ apercu.bilan.annotations ? 'Remplacer et retirer' : 'Retirer la variante' }}</button>
      </template>
      <template v-else>
        <p v-if="suivi" role="status">{{ avancement(suivi, !!erreur) }}</p>
        <EntretiensDifferesAnon v-if="suivi" :titres="titres" :differes="suivi.differes" />
        <p v-if="!disponible" role="alert">{{ indisponible }}</p>
        <button v-if="distant && (suivi || incertain)" @click="relireSuivi">{{ erreur && suivi ? 'Vérifier à nouveau' : suivi?.varianteRetiree || suivi?.miroirIncomplet ? 'Actualiser' : 'Vérifier l’état' }}</button>
        <button v-if="(!incertain || !distant) && !suivi?.miroirIncomplet && !suivi?.varianteRetiree" :disabled="bloque" @click="preparer">{{ suivi ? 'Voir la suite' : 'Actualiser le bilan' }}</button>
      </template>
      <p v-if="erreur" role="alert">{{ erreur }}</p>
      <details v-if="erreur"><summary>Informations pour l’assistance</summary>{{ diagnosticAnon(etape, fournisseur) }}</details>
    </div>
  </div>
</template>
<style scoped src="./bilanRegleAnon.css"></style>
