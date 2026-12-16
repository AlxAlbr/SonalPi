<script setup lang="ts">
import { nombre, passages } from '../../../messagesPseudonymisation'
const pseudonymises = (n: number) => nombre(n, 'passage pseudonymisé', 'passages pseudonymisés')
import type { StatutScan } from '../../../../shared/corpus/scanAnon'
defineProps<{ compteurs?: StatutScan; variantes?: Record<string, number>; frais?: boolean }>()
</script>

<template>
  <span class="badges-anon">
    <span v-if="!compteurs" role="status">En attente…</span>
    <template v-else>
      <template v-if="variantes && Object.keys(variantes).length">
        <span v-for="(nb, pseudo) in variantes" :key="pseudo" class="badge anon" :title="`${pseudonymises(nb)} avec ${pseudo}`" :aria-label="`${pseudonymises(nb)} avec ${pseudo}`">{{ nb }}</span>
      </template>
      <span v-else-if="compteurs.anon" class="badge anon" :title="pseudonymises(compteurs.anon)" :aria-label="pseudonymises(compteurs.anon)">{{ compteurs.anon }}</span>
      <span v-if="compteurs.exc" class="badge exc" :title="nombre(compteurs.exc, 'exception laissée en clair', 'exceptions laissées en clair')" :aria-label="nombre(compteurs.exc, 'exception laissée en clair', 'exceptions laissées en clair')">{{ compteurs.exc }}</span>
      <span v-if="compteurs.non" class="badge non" :title="`${passages(compteurs.non)} à traiter`" :aria-label="`${passages(compteurs.non)} à traiter`">{{ compteurs.non }}</span>
      <span v-if="compteurs.incl" class="incl" :title="nombre(compteurs.incl, 'passage déjà masqué', 'passages déjà masqués')" :aria-label="nombre(compteurs.incl, 'passage déjà masqué', 'passages déjà masqués')">*{{ compteurs.incl }}</span>
      <span v-if="!compteurs.anon && !compteurs.exc && !compteurs.non && !compteurs.incl" title="Aucun passage">—</span>
      <span v-if="frais === false" title="Compteurs à actualiser" aria-label="Compteurs à actualiser">⟳</span>
    </template>
  </span>
</template>

<style scoped>
.badges-anon { display: inline-flex; flex-wrap: wrap; gap: .25rem; align-items: center; }
.badge { display: inline-flex; justify-content: center; align-items: center; min-width: 1.3rem; padding: .15rem .25rem; box-sizing: border-box; border-radius: 999px; font-weight: 700; font-size: .75rem; color: white; font-variant-numeric: tabular-nums; }
.anon { background: #087f65; }
.exc { background: #555; }
.non { background: #a95100; }
.incl { color: #666; font-size: .75rem; }
</style>
