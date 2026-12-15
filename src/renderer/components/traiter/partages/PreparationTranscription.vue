<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import ChoixTranscrimoi from '../corpus/ChoixTranscrimoi.vue'

/**
 *  Installation de Transcrimoi demandée avant la transcription d'un entretien existant.
 *  La fenêtre ne s'ouvre que si Transcrimoi n'est pas encore utilisable sur ce poste.
 */
const { membership, etatTranscrimoi, transcriptionAPreparer, demanderTranscription } = utiliserSonal()

const boite = ref<HTMLElement | null>(null)
const pret = computed(() => etatTranscrimoi.value?.etat === 'pret')
const titre = computed(() => membership.value[transcriptionAPreparer.value ?? '']?.titre ?? '')

watch(transcriptionAPreparer, async (id) => {
  if (!id) return
  await nextTick()
  boite.value?.focus()
})

function fermer() {
  transcriptionAPreparer.value = null
}

function transcrire() {
  const id = transcriptionAPreparer.value
  if (!id || !pret.value) return
  fermer()
  void demanderTranscription(id)
}
</script>

<template>
  <Teleport to="body">
    <div v-if="transcriptionAPreparer" class="voile-transcription" @click.self="fermer" @keydown.esc.prevent="fermer">
      <div ref="boite" class="modale-transcription" role="dialog" aria-modal="true" aria-labelledby="titre-transcription" tabindex="-1">
        <h3 id="titre-transcription">Transcrire « {{ titre }} »</h3>
        <p v-if="pret">
          Transcrimoi est prêt. Le texte apparaîtra dans l'entretien une fois la transcription terminée.
        </p>
        <ChoixTranscrimoi />
        <div class="actions">
          <button type="button" @click="fermer">Annuler</button>
          <button type="button" class="principal" :disabled="!pret" :title="pret ? undefined : 'Installez d’abord Transcrimoi.'" @click="transcrire">Transcrire</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.voile-transcription {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
}
.modale-transcription {
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
  width: min(480px, 92vw);
  max-height: calc(100vh - 4rem);
  overflow-y: auto;
  padding: 1.1rem 1.2rem;
  border-radius: 10px;
  outline: none;
  background: #fff;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
}
.modale-transcription h3 {
  margin: 0;
  overflow-wrap: anywhere;
}
.modale-transcription p {
  margin: 0;
  font-size: 0.85rem;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
.actions button {
  padding: 0.4rem 1rem;
  border: 1px solid #ccc;
  border-radius: 6px;
  background: #fff;
  font-size: 0.85rem;
  cursor: pointer;
}
.actions .principal {
  border-color: #1565c0;
  background: #2e73d8;
  color: #fff;
}
.actions .principal:disabled {
  border-color: #ccc;
  background: #e6e6e6;
  color: #999;
  cursor: not-allowed;
}
</style>
