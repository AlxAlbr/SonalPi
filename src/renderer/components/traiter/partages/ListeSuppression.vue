<script setup lang="ts">
import { computed } from 'vue'
import type { ElementASupprimer } from '../../../composables/corpus/elementASupprimer'

/** Détail d'une suppression groupée : ce qui part, ce qui est conservé et pourquoi. */
const props = defineProps<{
  elements: ElementASupprimer[]
  /** Nom de l'usage compté, au singulier et au pluriel. */
  usage: [string, string]
}>()

const supprimes = computed(() => props.elements.filter((e) => e.possible))
const conserves = computed(() => props.elements.filter((e) => !e.possible))

function compterUsages(e: ElementASupprimer): string {
  const total = e.n + e.autres
  return total === 0 ? 'non utilisé' : `${total} ${props.usage[total > 1 ? 1 : 0]}`
}
function raison(e: ElementASupprimer): string {
  if (e.cas > 0) return `sert à ${e.cas} cas ou famille(s) de cas`
  if (e.blocage) return 'utilisé dans l’entretien ouvert, à fermer d’abord'
  return `${compterUsages(e)} dans ce corpus partagé`
}
</script>

<template>
  <div class="liste-suppression">
    <ul v-if="supprimes.length" class="supprimes">
      <li v-for="e in supprimes" :key="e.id"><span>{{ e.nom }}</span><small>{{ compterUsages(e) }}</small></li>
    </ul>
    <template v-if="conserves.length">
      <p>{{ supprimes.length ? 'Ne seront pas supprimés :' : 'Aucun ne peut être supprimé :' }}</p>
      <ul class="conserves">
        <li v-for="e in conserves" :key="e.id"><span>{{ e.nom }}</span><small>{{ raison(e) }}</small></li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.liste-suppression {
  margin-top: 0.6rem;
  color: #1a1a1a;
}
p {
  margin: 0.7rem 0 0.3rem;
  font-size: 0.82rem;
  font-weight: 600;
}
ul {
  max-height: 11rem;
  margin: 0;
  padding: 0.2rem 0.6rem;
  overflow-y: auto;
  border: 1px solid #e0e0ea;
  border-radius: 6px;
  list-style: none;
}
li {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.25rem 0;
}
li + li {
  border-top: 1px solid #f0f0f4;
}
small {
  color: #5f6875;
  text-align: right;
}
</style>
