<script setup lang="ts">
import CurseurZoomListe from '../traiter/corpus/CurseurZoomListe.vue'
import { LIBELLES_DENSITE, ZOOM_MAX, useZoomEntretiens } from '../../composables/useZoomEntretiens'

/** Curseur « Zoom » des listes d'entretiens, partagé par le Corpus et l'analyse. */
withDefaults(defineProps<{ libelle?: string }>(), { libelle: 'Densité de la liste des entretiens' })
const { zoomRetenu, indiceDensite, glisser, memoriser } = useZoomEntretiens()
</script>

<template>
  <label class="densite-liste" :title="'Densité de la liste : ' + LIBELLES_DENSITE[indiceDensite]">
    <span class="densite-libelle">Zoom</span>
    <CurseurZoomListe
      :valeur="zoomRetenu"
      :max="ZOOM_MAX"
      :aria-label="libelle"
      :aria-valuetext="LIBELLES_DENSITE[indiceDensite]"
      @glisser="glisser"
      @relacher="memoriser"
    />
  </label>
</template>

<style scoped>
.densite-liste {
  display: inline-flex;
  align-items: center;
  align-self: stretch;
  gap: 0.35rem;
  padding: 0 0.65rem;
  font-size: 0.88rem;
  color: #666;
}
.densite-libelle {
  white-space: nowrap;
}
.densite-liste :deep(input) {
  appearance: none;
  width: 7.5rem;
  height: 16px;
  margin: 0;
  background: transparent;
  cursor: pointer;
}
.densite-liste :deep(input::-webkit-slider-runnable-track) {
  height: 3px;
  border-radius: 2px;
  background: #d6d6d6;
}
.densite-liste :deep(input::-webkit-slider-thumb) {
  appearance: none;
  width: 14px;
  height: 14px;
  margin-top: -5.5px;
  border-radius: 50%;
  background: #111;
}
.densite-liste :deep(input:focus-visible) {
  outline: 2px solid #2e73d8;
  outline-offset: 2px;
}
</style>
