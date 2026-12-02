<script setup lang="ts">
import type { CelluleAnalyseCroisee } from '../../../../shared/analysesCroisees/types'
import type { PassageDetailAnalyseCroisee } from '../../../editor/analysesCroisees'

const props = defineProps<{
  cellule: CelluleAnalyseCroisee
  theme: string
  entretien: string
  passages: PassageDetailAnalyseCroisee[]
  perime: boolean
}>()
const emit = defineEmits<{
  fermer: []
  ouvrir: [entretienId: string, from: number]
  synthese: []
}>()
</script>

<template>
  <aside class="detail" aria-label="Justificatifs de la cellule">
    <header>
      <div><h3>{{ theme }}</h3><span class="entretien">{{ entretien }}</span></div>
      <button class="fermer" aria-label="Fermer le détail" title="Fermer" @click="emit('fermer')">×</button>
    </header>
    <p class="mesures"><strong>{{ cellule.passages }}</strong> passage(s) · <strong>{{ cellule.volume.toLocaleString('fr-FR') }}</strong> caractères · <strong>{{ cellule.couverture === null ? 'couverture indisponible' : `${cellule.couverture.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %` }}</strong></p>
    <p v-if="!passages.length" class="vide">Aucun passage ne contribue à cette cellule.</p>
    <ol v-else>
      <li v-for="passage in passages" :key="passage.id">
        <small>{{ passage.locuteurs.join(', ') || 'Sans locuteur' }}</small>
        <p>{{ passage.texte }}</p>
        <details v-if="passage.avant || passage.apres"><summary>Afficher le contexte</summary><p class="contexte"><span>{{ passage.avant }}</span> <mark>{{ passage.texte }}</mark> <span>{{ passage.apres }}</span></p></details>
        <button class="lien" :disabled="perime" @click="emit('ouvrir', cellule.entretienId, passage.from)">Ouvrir dans l’entretien</button>
      </li>
    </ol>
    <div class="actions"><button data-tour="cellule-vers-synthese" :disabled="perime" @click="emit('synthese')">Afficher dans Tri et synthèse</button></div>
  </aside>
</template>

<style scoped>
.detail { overflow: auto; font-size: 0.82rem; }
header { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.5rem; }
h3 { margin: 0; font-size: 0.86rem; font-weight: 600; }
.entretien { color: #6b6b66; font-size: 0.78rem; }
.fermer { width: 1.8rem; height: 1.6rem; flex: none; padding: 0; border: 1px solid #cfd3da; border-radius: 6px; background: #fff; color: #333; font-size: 1rem; line-height: 1; cursor: pointer; }
.mesures { margin: 0.5rem 0; padding: 0.4rem 0.5rem; border-radius: 6px; background: #edf3fb; font-size: 0.78rem; }
ol { margin: 0; padding: 0; list-style: none; }
li { padding: 0.5rem 0.1rem; border-top: 1px solid #e3e3df; }
li small { color: #6b6b66; font-size: 0.72rem; }
li p { margin: 0.2rem 0; line-height: 1.4; white-space: pre-wrap; }
details { color: #555; font-size: 0.76rem; }
summary { cursor: pointer; }
.contexte { color: #5e6978; }
.contexte mark { padding: 0 0.15rem; border-radius: 3px; background: #fbe3b8; color: inherit; }
.lien { padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.76rem; cursor: pointer; }
.lien:hover:not(:disabled) { text-decoration: underline; }
.lien:disabled { color: #999; cursor: default; }
.vide { color: #6b6b66; }
.actions { position: sticky; bottom: 0; padding-top: 0.5rem; border-top: 1px solid #e3e3df; background: #fbfbfa; }
.actions button { width: 100%; padding: 0.35rem 0.6rem; border: 1px solid #cfd3da; border-radius: 6px; background: #fff; font: inherit; cursor: pointer; }
.actions button:disabled { color: #999; cursor: default; }
</style>
