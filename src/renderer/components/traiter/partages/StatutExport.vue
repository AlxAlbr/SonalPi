<script setup lang="ts">
/** Choix « publique ou privée » d'une variable ou d'un attribut de cas. */
defineProps<{
  /** `null` si les éléments cochés n'ont pas tous le même statut. */
  prive: boolean | null
  /** Libellés des deux choix, accordés avec ce qu'ils décrivent : « Publique », « Privée ». */
  libelles: [string, string]
  aide: string
  desactive?: boolean
}>()
const emit = defineEmits<{ changer: [prive: boolean] }>()
</script>

<template>
  <div class="fe-groupe">
    <span class="fe-intitule">Dans les exports</span>
    <div class="fe-bascule statut">
      <button
        v-for="(libelle, rang) in libelles"
        :key="libelle"
        :class="{ actif: prive === (rang === 1) }"
        :aria-pressed="prive === (rang === 1)"
        :disabled="desactive"
        @click="emit('changer', rang === 1)"
      >{{ libelle }}</button>
    </div>
    <span class="fe-aide">{{ aide }}</span>
  </div>
</template>

<style scoped>
.statut {
  width: 15rem;
}
.statut button:disabled {
  opacity: 0.6;
  cursor: default;
}
</style>
