<script setup lang="ts">
import { computed } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'

/**
 *  Avancement et issue d'une transcription automatique.
 *  Dans une carte du corpus, il se pose sur la forme d'onde ;
 *  dans un entretien, il se place au-dessus du texte ou occupe l'espace encore vide.
 */
const props = defineProps<{
  entretienId: string
  titre: string
  emplacement: 'carte' | 'entretien'
  /** Vrai si l'entretien ouvert n'a pas encore de texte. */
  sansTexte?: boolean
}>()
const { suivisTranscription, arreterTranscription, confirmerTranscription, oublierTranscription } = utiliserSonal()

const suivi = computed(() => suivisTranscription.value[props.entretienId])
const progression = computed(() => (suivi.value?.etat === 'en-cours' ? suivi.value.progression : null))
const arretDemande = computed(() => suivi.value?.etat === 'en-cours' && Boolean(suivi.value.arretDemande))
/** Pourcentage de l'étape en cours ; null s'il n'est pas mesurable. */
const pourcentage = computed(() => {
  const fraction = progression.value?.fraction ?? null
  return fraction === null ? null : Math.round(Math.min(Math.max(fraction, 0), 1) * 100)
})

const etape = computed(() => {
  const p = progression.value
  if (!p) return 'Démarrage…'
  const avancement = pourcentage.value === null ? '' : ` — ${pourcentage.value} %`
  return `${p.libelle} (étape ${p.etape} sur ${p.etapes})${avancement}`
})

const messageCarte = computed(() => {
  if (suivi.value?.etat === 'echec') return 'La transcription automatique n’a pas abouti'
  if (suivi.value?.etat === 'a-confirmer') return 'Transcription prête, mais l’entretien contient déjà du texte'
  return etape.value
})
</script>

<template>
  <div
    v-if="suivi"
    class="suivi-transcription"
    :class="[emplacement, 'suivi-' + suivi.etat, { 'sans-texte': sansTexte }]"
    role="group"
    :aria-label="`Transcription automatique de ${titre}`"
  >
    <div
      v-if="suivi.etat === 'en-cours'"
      class="suivi-jauge"
      :class="{ indeterminee: pourcentage === null }"
      role="progressbar"
      aria-label="Avancement de l’étape en cours"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="pourcentage ?? undefined"
      :aria-valuetext="etape"
    >
      <span :style="pourcentage === null ? undefined : { width: pourcentage + '%' }"></span>
    </div>

    <!-- L'issue est annoncée aux lecteurs d'écran, pas chaque pas de l'avancement. -->
    <div class="suivi-contenu" :aria-live="suivi.etat === 'en-cours' ? 'off' : 'polite'">
      <span v-if="emplacement === 'carte'" class="suivi-texte" :title="messageCarte">{{ messageCarte }}</span>
      <div v-else class="suivi-texte">
        <template v-if="suivi.etat === 'en-cours'">
          <b>Transcription automatique en cours</b>
          <span>{{ etape }}</span>
          <span class="suivi-aide">{{ sansTexte
            ? 'Le texte apparaîtra ici à la fin. Vous pouvez travailler sur un autre entretien en attendant.'
            : 'Le texte actuel ne peut pas être modifié pendant la transcription.' }}</span>
        </template>
        <template v-else-if="suivi.etat === 'a-confirmer'">
          <b>La transcription automatique est prête</b>
          <span>L’entretien contient déjà du texte : la transcription le remplacera entièrement.</span>
        </template>
        <template v-else>
          <b>La transcription automatique n’a pas abouti</b>
          <details>
            <summary>Détails</summary>
            {{ suivi.message }}
          </details>
        </template>
      </div>

      <!-- Les boutons ne sélectionnent pas la carte et n'ouvrent pas l'entretien. -->
      <div class="suivi-actions" @click.stop @dblclick.stop>
        <button v-if="suivi.etat === 'en-cours'" class="mini" :disabled="arretDemande" @click="arreterTranscription(entretienId)">
          {{ arretDemande ? 'Arrêt…' : 'Arrêter' }}
        </button>
        <template v-else-if="suivi.etat === 'a-confirmer'">
          <button class="mini danger" @click="confirmerTranscription(entretienId)">Remplacer le texte</button>
          <button class="mini" title="La transcription automatique sera abandonnée" @click="oublierTranscription(entretienId)">Garder le texte actuel</button>
        </template>
        <button v-else class="mini" @click="oublierTranscription(entretienId)">Fermer</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.suivi-transcription {
  --teinte: #2b4a75;
  color: var(--teinte);
}
.suivi-transcription.suivi-a-confirmer {
  --teinte: #6d4c00;
}
.suivi-transcription.suivi-echec {
  --teinte: #b3261e;
}
.suivi-jauge {
  overflow: hidden;
}
.suivi-jauge span {
  display: block;
  height: 100%;
  transition: width 0.3s ease;
}
/* Sans mesure possible, un reflet parcourt la jauge. */
.suivi-jauge.indeterminee span {
  width: 30%;
  animation: parcourir 1.8s ease-in-out infinite alternate;
}
@keyframes parcourir {
  from { transform: translateX(0); }
  to { transform: translateX(233%); }
}
@media (prefers-reduced-motion: reduce) {
  .suivi-jauge span { transition: none; }
  .suivi-jauge.indeterminee span { width: 100%; opacity: 0.4; animation: none; }
}
.suivi-actions {
  display: flex;
  flex: none;
  gap: 0.3rem;
  cursor: default;
}
.suivi-actions .danger {
  border-color: #b3261e;
  color: #b3261e;
}

/* Dans une carte : la jauge remplit la forme d'onde, le texte et le bouton se posent à droite.
   Les thèmes et les occurrences placés dessous restent cliquables. */
.carte {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 0 0.25rem;
  pointer-events: none;
}
.carte .suivi-jauge {
  position: absolute;
  inset: 0;
  border-radius: 3px;
}
.carte .suivi-jauge span {
  background: rgba(46, 115, 216, 0.32);
  border-right: 2px solid #2e73d8;
  box-sizing: border-box;
}
.carte .suivi-contenu {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
  padding: 0 0.45rem;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.94);
  font-size: 0.7rem;
  line-height: 1.1rem;
  pointer-events: auto;
}
.carte .suivi-texte {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.carte .suivi-actions {
  gap: 0.6rem;
}
/* La place manque pour de vrais boutons : ils prennent l'allure de liens. */
.carte .suivi-actions button {
  padding: 0;
  border: none;
  background: none;
  color: #1565c0;
  font-size: inherit;
  line-height: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  white-space: nowrap;
}
.carte .suivi-actions button.danger {
  color: #b3261e;
}
.carte .suivi-actions button:hover:not(:disabled) {
  text-decoration-thickness: 2px;
}
.carte .suivi-actions button:disabled {
  color: #666675;
  text-decoration: none;
}

/* Dans l'entretien : le bloc prolonge le cadre du texte. */
.entretien {
  padding: 0.7rem 1rem;
  border: 1px solid #ddd;
  border-width: 0 1px;
  background: #fff;
  font-size: 0.85rem;
}
.entretien .suivi-jauge {
  height: 6px;
  margin-bottom: 0.5rem;
  border-radius: 3px;
  background: #dde7f6;
}
.entretien .suivi-jauge span {
  border-radius: 3px;
  background: #2e73d8;
}
.entretien .suivi-contenu {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
}
.entretien .suivi-texte {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 14rem;
}
.entretien .suivi-aide {
  color: #666675;
}
.entretien details {
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.entretien summary {
  cursor: pointer;
}
/* Sans texte, le suivi prend la place du cadre où la transcription arrivera. */
.entretien.sans-texte.suivi-en-cours {
  min-height: 300px;
  padding: 3.5rem 1rem 1.5rem;
  border-bottom-width: 1px;
  border-radius: 0 0 8px 8px;
  text-align: center;
}
.entretien.sans-texte .suivi-jauge {
  max-width: 26rem;
  margin: 0 auto 0.9rem;
}
.entretien.sans-texte .suivi-contenu {
  flex-direction: column;
  gap: 0.9rem;
}
</style>
