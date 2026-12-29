<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { RegleAnon } from '../../../../shared/format'
import type { ApercuDissociationAnon, BilanDissociationAnon, BilanDissociationDistant, SuiviDissociationAnon } from '../../../../shared/corpus/dissociationAnon'
import { avancement, bilanImpossible, diagnosticAnon, incertitude, indisponible, lectureImpossible, portee, suiviAbsent } from '../../../messagesPseudonymisation'
import EntretiensDifferesAnon from './EntretiensDifferesAnon.vue'
import { activiteDialogueAnon, vDialogueAnon } from '../dialoguesAnon'
import BlocageRetrait from './BlocageRetraitAnon.vue'
import type { BlocageRetraitAnon } from '../../../../shared/corpus/lotAnon'
import BilanRegleAnon from './BilanRegleAnon.vue'

const props = defineProps<{ titres?: Record<string, { titre?: string }>; regle: RegleAnon; disponible: boolean; fournisseur?: string | null; suivi?: SuiviDissociationAnon | null }>()
const emit = defineEmits<{ fermer: []; termine: [bilan: BilanDissociationAnon]; partiel: [suivi: SuiviDissociationAnon]; activite: [occupe: boolean] }>()
const { boite, enCours, activite } = activiteDialogueAnon(v => emit('activite', v))
const apercu = ref<ApercuDissociationAnon | null>(null), confirme = ref(false)
const suivi = ref(props.suivi ?? null), incertain = ref(props.suivi?.statut === 'indetermine')
const erreur = ref(''), etape = ref(''), perime = ref(false)
const distant = computed(() => props.fournisseur === 'gitlab' || props.fournisseur === 'webdav')
const bloquee = computed(() => perime.value || !props.disponible || enCours.value || incertain.value || suivi.value?.regleRetiree || suivi.value?.miroirIncomplet)
const blocage = ref<BlocageRetraitAnon | null>(null)
const autorisee = computed(() => !bloquee.value && !blocage.value && apercu.value?.faisable && apercu.value.applicationDisponible)
let generation = 0
watch(() => [props.disponible, props.fournisseur, JSON.stringify(props.regle)], () => {
  generation++; perime.value = true; apercu.value = null; confirme.value = false
}, { flush: 'sync' })
onUnmounted(() => { generation++ })
function fermer() { if (!enCours.value) emit('fermer') }
function commencer(action: string) {
  apercu.value = null; blocage.value = null; confirme.value = false; erreur.value = ''; etape.value = action; activite(true)
  return ++generation
}
async function preparer() {
  if (bloquee.value) return
  const g = commencer('Recherche des passages concernés')
  try {
    const a = suivi.value
      ? await window.sonal.corpus.apercuRepriseDissociationAnon(suivi.value.operationId)
      : await window.sonal.corpus.apercuDissociationAnon({ regleId: props.regle.id })
    if (g === generation) {
      apercu.value = a
      blocage.value = a.blocage ?? null
    }
  } catch { if (g === generation) erreur.value = bilanImpossible }
  finally { if (boite.value) activite(false) }
}
function resultat(bilan: BilanDissociationAnon | BilanDissociationDistant) {
  if ('statut' in bilan && bilan.statut !== 'termine') {
    suivi.value = { ...bilan, demande: { regleId: props.regle.id } }
    incertain.value = bilan.statut === 'indetermine'
    emit('partiel', suivi.value)
  } else emit('termine', bilan)
}
async function appliquer() {
  if (!autorisee.value || !apercu.value || !confirme.value) return
  const token = apercu.value.token
  const g = commencer('Dissociation en cours')
  try {
    const bilan = await window.sonal.corpus.dissocierRegleAnon(token, true)
    if (g !== generation) return
    if ('statut' in bilan && bilan.statut === 'bloque') blocage.value = bilan
    else resultat(bilan)
  } catch {
    if (g !== generation) return
    incertain.value = true
    erreur.value = distant.value ? incertitude : 'Dissociation interrompue : rouvrez le corpus pour vérifier ce qui a été enregistré.'
  } finally { if (boite.value) activite(false) }
}
async function relireSuivi() {
  if (enCours.value || perime.value || !distant.value) return
  const g = commencer('Vérification de la dissociation')
  incertain.value = true
  try {
    const actuel = suivi.value ?? await window.sonal.corpus.suiviDissociationAnon()
    if (g !== generation) return
    if (!actuel || actuel.demande.regleId !== props.regle.id) { erreur.value = suiviAbsent; return }
    const bilan = await window.sonal.corpus.relireSuiviDissociationAnon(actuel.operationId)
    if (g === generation) resultat(bilan)
  } catch { if (g === generation) erreur.value = lectureImpossible }
  finally { if (boite.value) activite(false) }
}
onMounted(() => { if (!suivi.value) void preparer() })
</script>
<template>
  <div class="voile" @click.self="fermer">
    <div ref="boite" v-dialogue-anon class="dialogue" role="dialog" aria-modal="true" aria-labelledby="titre-dissociation" :aria-busy="enCours" @keydown.esc.stop.prevent="fermer">
      <header><h2 id="titre-dissociation">{{ blocage ? 'Dissociation impossible' : suivi && !apercu ? 'Dissociation à terminer' : `Gérer « ${regle.entite.join(' / ')} » séparément dans chaque entretien ?` }}</h2>
        <button :disabled="enCours" @click="fermer">{{ blocage || suivi || incertain ? 'Fermer' : 'Annuler' }}</button></header>
      <p v-if="perime" role="alert">Le corpus a changé. Fermez cette fenêtre et vérifiez le nouveau bilan.</p>
      <p v-else-if="enCours" role="status">{{ etape }}…</p>
      <BlocageRetrait v-else-if="blocage" :blocage="blocage" @verifier="preparer" />
      <template v-else-if="apercu">
        <template v-if="apercu.bilan.annotations">
          <p><strong>{{ portee(apercu.bilan.annotations, apercu.bilan.entretiens, apercu.bilan.exceptions) }}</strong></p>
          <p>Chaque entretien garde ses pseudonymes et ses exceptions. Les prochaines modifications ne seront plus partagées.</p>
        </template>
        <p v-else-if="apercu.faisable">{{ suivi ? 'Aucun autre entretien ne sera modifié.' : 'Cette règle n’est utilisée dans aucun entretien.' }} Seule la règle sera retirée.</p>
        <BilanRegleAnon :apercu="apercu">
          <p>{{ apercu.definitionLocale.entite.join(' / ') }} → {{ apercu.definitionLocale.pseudos.join(' / ') }}<template v-if="apercu.definitionLocale.categorie"> ; catégorie {{ apercu.definitionLocale.categorie }}</template>.</p>
        </BilanRegleAnon>
        <label><input v-model="confirme" type="checkbox" :disabled="!autorisee" /> Je retire cette règle du corpus.</label>
        <button :disabled="!autorisee || !confirme" @click="appliquer">Dissocier</button>
      </template>
      <template v-else>
        <p v-if="suivi" role="status">{{ avancement(suivi, !!erreur) }}</p>
        <EntretiensDifferesAnon v-if="suivi" :titres="titres" :differes="suivi.differes" />
        <p v-if="!disponible" role="alert">{{ indisponible }}</p>
        <p v-if="suivi?.miroirIncomplet && fournisseur === 'gitlab'">Rouvrez le corpus sans refaire la dissociation.</p>
        <button v-else-if="distant && (suivi || incertain)" @click="relireSuivi">{{ erreur && suivi ? 'Vérifier à nouveau' : suivi?.regleRetiree || suivi?.miroirIncomplet ? 'Actualiser' : 'Vérifier l’état' }}</button>
        <button v-if="(!incertain || !distant) && !suivi?.miroirIncomplet && !suivi?.regleRetiree" :disabled="bloquee" @click="preparer">{{ suivi ? 'Voir la suite' : 'Actualiser le bilan' }}</button>
      </template>
      <p v-if="erreur" role="alert">{{ erreur }}</p>
      <details v-if="erreur"><summary>Informations pour l’assistance</summary>{{ diagnosticAnon(etape, fournisseur) }}</details>
    </div>
  </div>
</template>
<style scoped src="./bilanRegleAnon.css"></style>
