<script setup lang="ts">
import { nextTick, watch } from 'vue'
import type { ExtraitSynthese } from '../../../../shared/synthese/types'

const props = defineProps<{
  extraits: ExtraitSynthese[]
  selection: string | null
  nomTheme: (id: string) => string
  couleurTheme: (id: string) => string
  navigationPossible: boolean
}>()
const emit = defineEmits<{
  selectionner: [extrait: ExtraitSynthese]
  ouvrir: [extrait: ExtraitSynthese]
}>()
async function copier(extrait: ExtraitSynthese) {
  await navigator.clipboard.writeText(extrait.texte)
}
watch(() => props.selection, async (id) => {
  if (!id) return
  await nextTick()
  document.getElementById(`synthese-${CSS.escape(id)}`)?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <section class="liste" aria-label="Extraits de la synthèse">
    <article
      v-for="extrait in extraits"
      :id="`synthese-${extrait.id}`"
      :key="extrait.id"
      class="extrait"
      :class="{ selection: extrait.id === selection }"
      @click="emit('selectionner', extrait)"
    >
      <header>
        <span class="source">{{ extrait.titreEntretien }} · {{ extrait.locuteurs.join(', ') || 'sans locuteur' }}</span>
        <span v-for="theme in extrait.themeIds" :key="theme" class="theme" :style="{ '--couleur-theme': couleurTheme(theme) }">{{ nomTheme(theme) }}</span>
      </header>
      <p class="texte">{{ extrait.texte }}</p>
      <details @click.stop><summary>Voir le contexte</summary><p class="contexte">{{ extrait.avant }} <mark>{{ extrait.texte }}</mark> {{ extrait.apres }}</p></details>
      <footer>
        <button @click.stop="copier(extrait)">Copier</button>
        <button :disabled="!navigationPossible" @click.stop="emit('ouvrir', extrait)">Ouvrir dans l’entretien</button>
      </footer>
    </article>
    <p v-if="!extraits.length" class="vide">Aucun extrait ne correspond aux critères.</p>
  </section>
</template>

<style scoped>
.liste { display: grid; gap: 0.6rem; }
.extrait { padding: 0.65rem 0.8rem; border: 1px solid #e0e0dc; border-radius: 8px; background: #fff; }
.extrait.selection { border-color: #3456a4; box-shadow: 0 0 0 2px #cbd8f5; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
.source { color: #6b6b66; font-size: 0.78rem; }
.theme {
  padding: 0.08rem 0.5rem;
  border-radius: 10px;
  background: color-mix(in srgb, var(--couleur-theme) 30%, white);
  color: color-mix(in srgb, var(--couleur-theme) 45%, black);
  font-size: 0.75rem;
  font-weight: 600;
}
.texte { margin: 0.4rem 0 0; font-size: 0.88rem; line-height: 1.45; }
details { margin-top: 0.3rem; font-size: 0.78rem; color: #555; }
summary { cursor: pointer; }
.contexte { color: #525b69; }
mark { background: #fff0a8; }
footer { display: flex; gap: 0.9rem; margin-top: 0.35rem; }
footer button { padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.76rem; cursor: pointer; }
footer button:hover:not(:disabled) { text-decoration: underline; }
footer button:disabled { color: #999; cursor: default; }
.vide { color: #6b6b66; text-align: center; }
</style>
