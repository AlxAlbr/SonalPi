<script setup lang="ts">
import { computed } from 'vue'
import type { OrdreTri } from './triColonnes'

/** Bouton d'en-tête d'une colonne triable, commun aux tableaux de l'analyse. */
const props = defineProps<{
  /** Nom complet de la colonne. */
  nom: string
  /** Nom abrégé affiché à la place du nom complet. */
  abrege?: string
  ordre: OrdreTri
  /** Précision ajoutée au début de l'infobulle. */
  detail?: string
}>()
const emit = defineEmits<{ trier: [] }>()

const infobulle = computed(() => {
  const geste = `Trier par ordre ${props.ordre === 'ascending' ? 'décroissant' : 'croissant'}`
  return props.detail ? `${props.detail}\n${geste}` : geste
})
</script>

<template>
  <button class="entete-tri" :class="ordre" :aria-label="nom" :title="infobulle" @click="emit('trier')">
    {{ abrege ?? nom }}<svg class="fleches" viewBox="0 0 8 12" aria-hidden="true"><path class="haut" d="M4 1 7 5H1z" /><path class="bas" d="M4 11 1 7h6z" /></svg>
  </button>
</template>

<style scoped>
.entete-tri {
  width: 100%;
  box-sizing: border-box;
  padding: 0.35rem 0.45rem;
  border: 0;
  border-radius: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: inherit;
  cursor: pointer;
}
.entete-tri:hover { background: #eef2f8; color: #1d4f91; }
.entete-tri:focus-visible { outline: 2px solid #2e73d8; outline-offset: -2px; }
.entete-tri.ascending, .entete-tri.descending { color: #1d4f91; font-weight: 600; }
/* Deux flèches discrètes signalent une colonne triable ; la colonne triée n'en garde qu'une, bien visible. */
.fleches { flex: none; width: 0.5rem; height: 0.75rem; margin-left: 0.3rem; vertical-align: -0.1rem; fill: #b9bec7; }
.ascending .haut, .descending .bas { fill: #1d4f91; }
.ascending .bas, .descending .haut { visibility: hidden; }
</style>
