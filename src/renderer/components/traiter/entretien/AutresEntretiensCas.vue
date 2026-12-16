<script setup lang="ts">
import { ref, toRaw, watch } from 'vue'
import type { Cas } from '../../../../shared/corpus/cas'
import { casDansLesAutresEntretiens, entretiensDesCas, type AutreEntretienCas } from '../../../editor/associationsEntretien'
import { utiliserSonal } from '../../../composables/sonal'

/** Ce qu'un cas réunit dans le reste du corpus, entretien par entretien. */
const props = defineProps<{ cas: Cas }>()
const { membership, variables, ouvertId, lireSourcesPassages } = utiliserSonal()
const entretiens = ref<AutreEntretienCas[] | null>(null)
let generation = 0
watch([() => props.cas, membership, variables, ouvertId], async () => {
  const maGeneration = ++generation
  const entretienId = ouvertId.value
  if (!entretienId) return
  const cas = toRaw(props.cas)
  const ids = entretiensDesCas([cas], membership.value).filter((id) => id !== entretienId)
  const sources = await lireSourcesPassages(ids)
  if (maGeneration !== generation) return
  entretiens.value = casDansLesAutresEntretiens({
    entretienId, cas, variables: toRaw(variables.value), membership: toRaw(membership.value), sources,
  })
}, { immediate: true })
</script>

<template>
  <p v-if="!entretiens" role="status">Lecture…</p>
  <p v-else-if="!entretiens.length">Ce cas ne contient rien d’autre.</p>
  <details v-for="entretien in entretiens ?? []" :key="entretien.id">
    <summary>{{ entretien.titre }} <small>· {{ entretien.passages.length }} passage{{ entretien.passages.length > 1 ? 's' : '' }}</small></summary>
    <div v-for="passage in entretien.passages" :key="passage.cle" class="passage">
      <small v-if="passage.locuteurs.length">{{ passage.locuteurs.join(', ') }}</small>
      <p>{{ passage.texte }}</p>
    </div>
  </details>
</template>

<style scoped>
p { margin: 0.3rem 0 0; color: #4f5966; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.4; }
details { margin-top: 0.3rem; }
summary { color: #2b3d55; cursor: pointer; overflow-wrap: anywhere; }
small { color: #6b7480; }
.passage { margin: 0.35rem 0 0; padding-left: 0.6rem; border-left: 3px solid #dfe3ea; }
.passage p { margin: 0; }
</style>
