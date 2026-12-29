<script setup lang="ts">
import type { BlocageRetraitAnon } from '../../../../shared/corpus/lotAnon'

defineProps<{ blocage: BlocageRetraitAnon; suppression?: boolean }>()
defineEmits<{ verifier: [] }>()
</script>
<template>
  <p role="alert">{{ blocage.occupes.length ? 'Ces entretiens ne sont pas disponibles.' : 'L’opération n’a pas pu commencer.' }} {{ suppression ? 'Rien n’a été supprimé.' : 'Rien n’a été modifié.' }}</p>
  <p v-if="blocage.liberationIncertaine" role="alert">Certaines modifications peuvent rester temporairement indisponibles.</p>
  <ul v-if="blocage.occupes.length">
    <li v-for="(e, i) of blocage.occupes" :key="i">{{ e.titre }} — {{ e.utilisateur || 'utilisateur inconnu' }}</li>
  </ul>
  <button @click="$emit('verifier')">Vérifier à nouveau</button>
</template>
