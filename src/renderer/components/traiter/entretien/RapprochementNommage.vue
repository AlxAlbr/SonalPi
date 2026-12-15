<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { VueParticipationLocuteur } from '../../../../shared/corpus/inventaireLocuteurs'
import type { ParticipationLocuteur } from '../../../../shared/format'
import { type ChoixRepriseParticipation, natureNomLocuteur } from "../../../../shared/corpus/rapprochementsLocuteurs"
import { PREFIXE_ERREUR_RAPPROCHEMENT } from '../../../composables/entretien/useLocuteursEntretien'

const props = defineProps<{ entretienId: string; nom: string; cible: ParticipationLocuteur; sources: VueParticipationLocuteur[]; candidats: VueParticipationLocuteur[]; occupe: boolean; message: string }>()
const emit = defineEmits<{
  reporter: []
  decider: [locuteurId: string, entretienId: string, decision: 'lier' | 'refuser' | 'refuserTous', reprise?: ChoixRepriseParticipation]
}>()
const dialogue = ref<HTMLDialogElement | null>(null)
const plusTard = ref<HTMLButtonElement | null>(null)
const cle = (l: VueParticipationLocuteur) => JSON.stringify([l.entretienId, l.participationId])
// Avec une seule proposition, la question porte directement sur elle.
const selection = ref(props.candidats.length === 1 ? cle(props.candidats[0]) : '')
const sourceCle = ref('')
const reprendreInformations = ref(true)
const unique = computed(() => props.candidats.length === 1)
const candidat = computed(() => props.candidats.find(l => cle(l) === selection.value))
const membresCandidat = (l: VueParticipationLocuteur) => l.locuteurRef
  ? props.sources.filter((source) => source.locuteurRef === l.locuteurRef)
  : [l]
function enumerer(elements: string[]) {
  return new Intl.ListFormat('fr', { style: 'long', type: 'conjunction' }).format(elements)
}
/** « Marie » de l'entretien « A », ou « Marie » des entretiens « A » et « B ». */
function decrire(l: VueParticipationLocuteur) {
  const titres = [...new Set(membresCandidat(l).map((membre) => `« ${membre.entretienTitre} »`))]
  return `« ${l.nom} » ${titres.length > 1 ? 'des entretiens' : 'de l’entretien'} ${enumerer(titres)}`
}
const sourcesDisponibles = computed(() => candidat.value ? props.sources.filter(l => l.entretienId !== props.entretienId && (candidat.value?.locuteurRef ? l.locuteurRef === candidat.value.locuteurRef : cle(l) === selection.value)) : [])
const signatureInformations = (l: VueParticipationLocuteur) => JSON.stringify([l.pseudo?.trim() ?? '', l.interviewer])
const informationsSourcesDifferentes = computed(() => new Set(sourcesDisponibles.value.map(signatureInformations)).size > 1)
const source = computed(() => sourcesDisponibles.value.find(l => cle(l) === sourceCle.value))
const pseudoAffiche = (l: VueParticipationLocuteur) => l.pseudo?.trim() || 'aucun pseudo'
const roleAffiche = (l: VueParticipationLocuteur) => l.interviewer === undefined ? 'rôle à préciser' : l.interviewer ? 'interviewer' : 'interviewé·e'
const erreur = computed(() => props.message.startsWith(PREFIXE_ERREUR_RAPPROCHEMENT) ? props.message : '')
watch(selection, () => {
  reprendreInformations.value = true
  sourceCle.value = sourcesDisponibles.value.length && !informationsSourcesDifferentes.value
    ? cle(sourcesDisponibles.value[0])
    : ''
}, { immediate: true })
function confirmer() {
  const l = source.value ?? candidat.value
  if (!l || (reprendreInformations.value && !source.value)) return
  const reprise: ChoixRepriseParticipation | undefined = reprendreInformations.value
    ? { pseudo: true, interviewer: true, variables: [], remplacer: false }
    : undefined
  emit('decider', l.participationId, l.entretienId, 'lier', reprise)
}
function refuserToutes() {
  const l = props.candidats[0]
  if (l) emit('decider', l.participationId, l.entretienId, 'refuserTous')
}
const retour = document.activeElement as HTMLElement | null
onMounted(async () => {
  dialogue.value?.showModal()
  await nextTick()
  plusTard.value?.focus()
})
onBeforeUnmount(() => { dialogue.value?.close(); retour?.focus() })
</script>

<template>
  <dialog ref="dialogue" aria-labelledby="titre-rapprochement-nommage" aria-describedby="question-rapprochement-nommage" :aria-busy="occupe" @keydown.esc.stop @cancel.prevent="!occupe && emit('reporter')">
    <h2 id="titre-rapprochement-nommage">Est-ce le même locuteur ?</h2>
    <p v-if="unique" id="question-rapprochement-nommage">« {{ nom }} » de cet entretien est-il le même locuteur que {{ decrire(candidats[0]) }} ?</p>
    <p v-else id="question-rapprochement-nommage">« {{ nom }} » ressemble à plusieurs locuteurs du corpus. S’il s’agit de l’un d’eux, choisissez-le.</p>
    <p v-if="natureNomLocuteur(nom) === 'role'">Un même rôle ne désigne pas forcément la même personne.</p>
    <fieldset v-if="!unique" :disabled="occupe">
      <legend class="sr-only">Locuteurs proposés</legend>
      <label v-for="l in candidats" :key="cle(l)" class="proposition-personne">
        <input v-model="selection" type="radio" name="candidat-personne" :value="cle(l)" />
        <span>{{ decrire(l) }}</span>
      </label>
    </fieldset>
    <section v-if="candidat" aria-label="Informations à reprendre">
      <label>
        <input v-model="reprendreInformations" type="checkbox" :disabled="occupe" />
        Reprendre aussi son pseudo et son rôle
        <template v-if="sourcesDisponibles.length && !informationsSourcesDifferentes">({{ pseudoAffiche(sourcesDisponibles[0]) }}, {{ roleAffiche(sourcesDisponibles[0]) }})</template>
      </label>
      <fieldset v-if="reprendreInformations && informationsSourcesDifferentes" class="choix-source" :disabled="occupe">
        <legend>Ils diffèrent selon l’entretien : lesquels reprendre ?</legend>
        <label v-for="l in sourcesDisponibles" :key="cle(l)">
          <input v-model="sourceCle" type="radio" name="source-informations" :value="cle(l)" />
          <span>« {{ l.entretienTitre }} » : {{ pseudoAffiche(l) }}, {{ roleAffiche(l) }}</span>
        </label>
      </fieldset>
    </section>
    <p v-if="erreur" role="alert">{{ erreur }}</p>
    <div class="actions">
      <button ref="plusTard" :disabled="occupe" @click="emit('reporter')">Plus tard</button>
      <button :disabled="occupe" @click="refuserToutes">{{ unique ? 'Non' : 'Aucun' }}</button>
      <button :disabled="occupe || !candidat || (reprendreInformations && !source)" @click="confirmer">{{ unique ? 'Oui, c’est le même' : 'Valider' }}</button>
    </div>
  </dialog>
</template>

<style scoped>
dialog { max-width: 620px; max-height: 85vh; overflow: auto; border: 1px solid #888; border-radius: 8px; padding: 24px; }
dialog::backdrop { background: #0006; }
label { display: block; margin: 10px 0; }
.proposition-personne { display: flex; align-items: flex-start; gap: 8px; }
.proposition-personne input { margin-top: 3px; }
.choix-source { margin-top: 12px; }
.choix-source label { display: flex; align-items: flex-start; gap: 8px; }
.choix-source input { margin-top: 3px; }
button { margin: 6px; }
.actions { display: flex; justify-content: flex-end; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
[role=alert] { color: #9b2626; }
</style>
