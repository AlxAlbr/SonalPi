<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { CONTEXTE_MOTS, type OccurenceRecherche, type ResultatRecherche } from '../../../editor/rechercheCorpus'

/**
 *  Passages trouvés par la recherche, à la suite, tous entretiens confondus.
 *  Même présentation que les extraits de Tri et synthèse.
 */
const props = defineProps<{
  resultats: ResultatRecherche[]
  /** Occurrence choisie, commune au panneau de recherche et aux marqueurs des cartes. */
  selection: { id: string; pos: number } | null
}>()
const emit = defineEmits<{ selectionner: [id: string, pos: number]; ouvrir: [id: string, pos: number] }>()

/** Un mot courant peut donner des milliers de passages : ils s'affichent par tranches. */
const PAS = 100
const limite = ref(PAS)
const liste = ref<HTMLElement | null>(null)

const extraits = computed(() => props.resultats.flatMap((resultat) =>
  resultat.occurrences.map((occurrence) => ({ id: resultat.id, titre: resultat.titre, occurrence }))))
const rangChoisi = computed(() => extraits.value.findIndex((extrait) =>
  extrait.id === props.selection?.id && extrait.occurrence.pos === props.selection.pos))
const tronque = (contexte: string) => contexte.split(' ').length >= CONTEXTE_MOTS

watch(() => props.resultats, () => { limite.value = PAS })
// L'occurrence choisie dans le panneau de recherche est amenée à l'écran.
watch(rangChoisi, async (rang) => {
  if (rang < 0) return
  if (rang >= limite.value) limite.value = rang + PAS
  await nextTick()
  liste.value?.querySelector('.selection')?.scrollIntoView({ block: 'nearest' })
}, { immediate: true })

async function copier({ pre, match, post }: OccurenceRecherche) {
  await navigator.clipboard.writeText([pre, match, post].filter(Boolean).join(' '))
}
</script>

<template>
  <section ref="liste" class="extraits-recherche" aria-label="Extraits de la recherche">
    <article
      v-for="(extrait, rang) in extraits.slice(0, limite)"
      :key="`${extrait.id}:${extrait.occurrence.pos}`"
      class="extrait"
      :class="{ selection: rang === rangChoisi }"
      @click="emit('selectionner', extrait.id, extrait.occurrence.pos)"
    >
      <p class="source">{{ extrait.titre }}</p>
      <p class="texte">{{ tronque(extrait.occurrence.pre) ? '… ' : '' }}{{ extrait.occurrence.pre }} <mark>{{ extrait.occurrence.match }}</mark> {{ extrait.occurrence.post }}{{ tronque(extrait.occurrence.post) ? ' …' : '' }}</p>
      <footer>
        <button @click.stop="copier(extrait.occurrence)">Copier</button>
        <button @click.stop="emit('ouvrir', extrait.id, extrait.occurrence.pos)">Ouvrir dans l’entretien</button>
      </footer>
    </article>
    <button v-if="extraits.length > limite" class="plus" @click="limite += PAS">
      Afficher plus d’extraits ({{ extraits.length - limite }} restants)
    </button>
  </section>
</template>

<style scoped>
.extraits-recherche { display: grid; gap: 0.6rem; }
.extrait { padding: 0.65rem 0.8rem; border: 1px solid #e0e0dc; border-radius: 8px; background: #fff; cursor: pointer; scroll-margin: calc(var(--entete-h) + 0.6rem) 0 1rem; }
.extrait.selection { border-color: #3456a4; box-shadow: 0 0 0 2px #cbd8f5; }
.source { margin: 0; color: #6b6b66; font-size: 0.78rem; }
.texte { margin: 0.4rem 0 0; font-size: 0.88rem; line-height: 1.45; }
mark { background: #fff0a8; }
footer { display: flex; gap: 0.9rem; margin-top: 0.35rem; }
footer button, .plus { padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.76rem; cursor: pointer; }
footer button:hover, .plus:hover { text-decoration: underline; }
.plus { justify-self: center; margin: 0.3rem 0; }
</style>
