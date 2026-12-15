<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// Progression d'un calcul long : on voit où il en est plutôt qu'un écran figé.
// Elle n'apparaît qu'après un délai, pour ne pas clignoter lors des calculs rapides.
const props = withDefaults(defineProps<{
  libelle: string
  faits: number
  /** Zéro quand le nombre d'étapes n'est pas connu : la barre défile sans fin. */
  total: number
  /** Attente en millisecondes avant de s'afficher. */
  delai?: number
}>(), { delai: 1000 })

const visible = ref(props.delai <= 0)
let minuterie: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  if (!visible.value) minuterie = setTimeout(() => { visible.value = true }, props.delai)
})
onBeforeUnmount(() => clearTimeout(minuterie))
</script>

<template>
  <div v-if="visible" class="progression" role="status" aria-live="polite">
    <span class="libelle">{{ libelle }}<template v-if="total"> · {{ faits }} / {{ total }}</template></span>
    <div class="piste" :class="{ indeterminee: !total }">
      <div class="rempli" :style="total ? { width: `${Math.min(100, (100 * faits) / total)}%` } : {}"></div>
    </div>
  </div>
</template>

<style scoped>
.progression { display: grid; gap: 0.3rem; padding: 0.55rem 0.7rem; border: 1px solid #d6e2f3; border-radius: 6px; background: #f3f7fd; }
.libelle { color: #34506f; font-size: 0.8rem; }
.piste { position: relative; height: 0.3rem; overflow: hidden; border-radius: 3px; background: #dde6f2; }
.rempli { height: 100%; border-radius: 3px; background: #3976b8; transition: width 0.2s; }
.indeterminee .rempli { position: absolute; width: 35%; animation: defiler 1.2s ease-in-out infinite; }
@keyframes defiler { from { left: -35%; } to { left: 100%; } }
@media (prefers-reduced-motion: reduce) { .indeterminee .rempli { animation: none; left: 0; width: 100%; opacity: 0.5; } }
</style>
