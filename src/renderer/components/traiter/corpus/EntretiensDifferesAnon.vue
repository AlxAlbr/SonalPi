<script setup lang="ts">
import { motifDiffere } from '../../../messagesPseudonymisation'

defineProps<{
  differes: { id: string; motif?: string }[]
  titres?: Record<string, { titre?: string }>
}>()
</script>
<template>
  <details v-if="differes.length">
    <summary>Voir les entretiens à vérifier</summary>
    <ul><li v-for="(e, i) in differes" :key="e.id">{{ titres?.[e.id]?.titre || `Entretien ${i + 1}` }} : {{ motifDiffere(e.motif) }}</li></ul>
  </details>
</template>
