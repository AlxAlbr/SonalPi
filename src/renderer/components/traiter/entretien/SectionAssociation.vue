<script setup lang="ts">
import { ref } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'

/** Un cas ou un recueil dans le volet de l'entretien : son nom, puis son contenu à déplier. */
defineProps<{ nom: string }>()
defineEmits<{ modifier: [] }>()
const { lectureSeule } = utiliserSonal()
const ouverte = ref(true)
</script>

<template>
  <section class="association">
    <header>
      <h4>
        <button type="button" :aria-expanded="ouverte" @click="ouverte = !ouverte">
          <span class="fleche" aria-hidden="true">▸</span><span class="nom">{{ nom }}</span>
        </button>
      </h4>
      <button type="button" class="modifier" :aria-label="`${lectureSeule ? 'Voir' : 'Modifier'} « ${nom} »`" @click="$emit('modifier')">{{ lectureSeule ? 'Voir' : 'Modifier' }}</button>
    </header>
    <div v-if="ouverte" class="contenu-association"><slot /></div>
  </section>
</template>

<style scoped>
.association + .association { margin-top: 0.8rem; padding-top: 0.6rem; border-top: 1px solid #e0e3ea; }
header { display: flex; align-items: baseline; gap: 0.4rem; margin-bottom: 0.35rem; }
h4 { flex: 1; min-width: 0; margin: 0; font-size: 0.88rem; }
h4 button { display: flex; align-items: baseline; gap: 0.35rem; width: 100%; margin: 0; padding: 0.1rem 0; border: 0; background: none; color: #2b3d55; font: inherit; text-align: left; cursor: pointer; }
h4 button:hover { color: #1565c0; }
.fleche { flex: none; font-size: 0.7rem; transition: transform 0.12s; }
[aria-expanded='true'] .fleche { transform: rotate(90deg); }
.nom { min-width: 0; overflow-wrap: anywhere; }
.modifier { flex: none; margin: 0; padding: 0.1rem 0.2rem; border: 0; background: none; color: #1565c0; font: inherit; font-size: 0.78rem; cursor: pointer; }
.modifier:hover { text-decoration: underline; }
</style>
