<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import type { LigneLexico, OccurrenceLexico } from '../../../../shared/lexico/types'

// Volet droit de Lexico : les occurrences de la forme choisie, dans leur contexte.
// Un clic sur une occurrence ouvre l'entretien à cet endroit.
const props = defineProps<{ ligne: LigneLexico | null }>()
const emit = defineEmits<{ fermer: [] }>()
const { reglagesLexico, voirOccurrenceLexico, contexteOriginalLexico, resultatsPerimesLexico } = utiliserSonal()

const PAS = 100
const limite = ref(PAS)
watch(() => props.ligne?.forme, () => { limite.value = PAS })

const original = computed(() => reglagesLexico.value.modeTexte === 'original')
const occurrences = computed(() => (props.ligne?.details.slice(0, limite.value) ?? [])
  .map((occurrence) => ({ occurrence, contexte: contexte(occurrence) })))

/**
 *  Quelques mots de chaque côté suffisent à situer l'occurrence dans une colonne étroite.
 *  Le texte original n'est lu dans la source qu'à l'affichage, jamais copié dans l'index.
 */
function contexte(occurrence: OccurrenceLexico) {
  const source = (original.value ? contexteOriginalLexico(occurrence) : null)
    ?? { avant: occurrence.avant, texte: occurrence.texte, apres: occurrence.apres }
  const avant = source.avant.split(/\s+/).filter(Boolean)
  const apres = source.apres.split(/\s+/).filter(Boolean)
  return {
    avant: avant.length ? `${avant.length > 5 ? '…' : ''}${avant.slice(-5).join(' ')} ` : '',
    texte: source.texte,
    apres: apres.length ? ` ${apres.slice(0, 5).join(' ')}${apres.length > 5 ? '…' : ''}` : '',
  }
}
</script>

<template>
  <aside class="occurrences concordances" aria-label="Occurrences">
    <template v-if="!ligne">
      <h3>Occurrences</h3>
      <div class="invitation">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 4 12 7-5.2 1.3L10 18z" /></svg>
        <p>Cliquez sur une forme pour voir ses occurrences dans les passages.</p>
      </div>
    </template>
    <template v-else>
      <header>
        <h3>{{ ligne.forme }} <small>{{ ligne.occurrences.toLocaleString('fr-FR') }} occ.</small></h3>
        <button class="fermer" aria-label="Fermer les occurrences" title="Fermer" @click="emit('fermer')">×</button>
      </header>
      <ul>
        <li v-for="{ occurrence, contexte: extrait } in occurrences" :key="occurrence.id">
          <button
            class="concordance"
            :disabled="resultatsPerimesLexico"
            :title="`Ouvrir « ${occurrence.titreEntretien} » à cet endroit`"
            @click="voirOccurrenceLexico(occurrence)"
          >
            <span class="source">{{ occurrence.titreEntretien }}</span>
            <span>{{ extrait.avant }}<mark>{{ extrait.texte }}</mark>{{ extrait.apres }}</span>
          </button>
        </li>
      </ul>
      <button v-if="ligne.details.length > limite" class="plus" @click="limite += PAS">
        Afficher plus ({{ (ligne.details.length - limite).toLocaleString('fr-FR') }} restantes)
      </button>
      <p class="aide">Clic sur une occurrence : ouvrir l’entretien</p>
    </template>
  </aside>
</template>

<style scoped>
.occurrences { overflow: auto; }
h3 { margin: 0; font-size: 0.86rem; font-weight: 600; }
h3 small { margin-left: 0.3rem; color: #6b6b66; font-size: 0.76rem; font-weight: 400; }
.invitation { display: grid; justify-items: center; gap: 0.5rem; margin: auto 0; padding: 1rem 0.5rem; text-align: center; }
.invitation svg { width: 1.5rem; height: 1.5rem; fill: none; stroke: #555; stroke-width: 1.5; stroke-linejoin: round; }
.invitation p { margin: 0; color: #555; font-size: 0.82rem; line-height: 1.4; }
header { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding-bottom: 0.4rem; }
.fermer {
  width: 1.8rem;
  height: 1.6rem;
  flex: none;
  padding: 0;
  border: 1px solid #cfd3da;
  border-radius: 6px;
  background: #fff;
  color: #333;
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
}
ul { margin: 0; padding: 0; list-style: none; }
li { border-top: 1px solid #e3e3df; }
.concordance {
  display: grid;
  gap: 0.1rem;
  width: 100%;
  padding: 0.45rem 0.1rem;
  border: 0;
  background: none;
  color: #222;
  font: inherit;
  font-size: 0.82rem;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}
.concordance:hover:not(:disabled) { background: #f1f4f9; }
.concordance:disabled { cursor: default; opacity: 0.7; }
.source { color: #6b6b66; font-size: 0.72rem; }
mark { padding: 0 0.15rem; border-radius: 3px; background: #fbe3b8; color: inherit; }
.plus { margin: 0.4rem 0; padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.76rem; cursor: pointer; text-align: left; }
.aide { margin: 0; padding-top: 0.45rem; border-top: 1px solid #e3e3df; color: #6b6b66; font-size: 0.74rem; }
</style>
