<script setup lang="ts">
import { computed, ref } from 'vue'
import { brancheTheme } from '../../../../../shared/corpus/categories'
import { utiliserSonal } from '../../../../composables/sonal'

/**
 *  Bouton « Placé sous » : choisit le thème parent dans l'arbre des thèmes.
 *  Les thèmes déplacés et leurs sous-thèmes ne sont pas proposés :
 *  une branche ne peut pas se ranger sous elle-même.
 */
const props = defineProps<{ deplaces: string[]; libelle: string }>()
const emit = defineEmits<{ choisir: [parent: string | null] }>()
const { codebook, arbreThemes, couleurHex } = utiliserSonal()

const ouvert = ref(false)
const destinations = computed(() => {
  const exclus = new Set(props.deplaces.flatMap((id) => brancheTheme(codebook.value, id)))
  return arbreThemes().filter((n) => !exclus.has(n.cat.id))
})
function choisir(parent: string | null) {
  ouvert.value = false
  emit('choisir', parent)
}
</script>

<template>
  <div class="fe-menu-ancre choix-parent">
    <button class="fe-bouton" :aria-expanded="ouvert" @click="ouvert = !ouvert"><span>{{ libelle }}</span> ▾</button>
    <template v-if="ouvert">
      <div class="fe-menu-fond" @click="ouvert = false"></div>
      <div class="fe-menu">
        <button @click="choisir(null)">Aucun (premier niveau)</button>
        <button
          v-for="n in destinations"
          :key="n.cat.id"
          :style="{ paddingLeft: 0.6 + n.profondeur * 1.1 + 'rem' }"
          @click="choisir(n.cat.id)"
        ><span class="pastille" :style="{ background: couleurHex(n.cat) }"></span>{{ n.cat.nom }}</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.choix-parent > .fe-bouton {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
  height: 2.4rem;
}
.choix-parent > .fe-bouton span {
  overflow: hidden;
  text-overflow: ellipsis;
}
/* Le bouton est en bas de la fenêtre : le menu s'ouvre vers le haut. */
.fe-menu {
  right: 0;
  bottom: calc(100% + 0.3rem);
  left: 0;
  max-height: min(18rem, 40vh);
}
.pastille {
  flex: none;
  width: 0.75rem;
  height: 0.75rem;
  border: 1px solid rgba(0, 0, 0, 0.22);
  border-radius: 50%;
}
</style>
