<script setup lang="ts">
import { computed } from 'vue'
import { effacerCritereLexico, lignesBandeauLexico, type CritereBandeauLexico } from '../../../../shared/lexico/bandeau'
import { filtresLexicoParDefaut } from '../../../../shared/lexico/types'
import { utiliserSonal } from '../../../composables/sonal'
import BandeauRequete from '../BandeauRequete.vue'

// Bandeau de requête de Lexico.
const {
  filtresLexico, sectionsLexico, sectionsOuvertesLexico, basculerSectionLexico, contexteResumeLexico,
} = utiliserSonal()

const lignes = computed(() => lignesBandeauLexico(filtresLexico.value, contexteResumeLexico.value, sectionsLexico.value))

function effacer(critere: string) {
  filtresLexico.value = effacerCritereLexico(filtresLexico.value, critere as CritereBandeauLexico)
}
</script>

<template>
  <BandeauRequete
    :lignes="lignes"
    :sections-ouvertes="sectionsOuvertesLexico"
    ancre="lexico"
    @basculer="basculerSectionLexico($event as CritereBandeauLexico)"
    @effacer="effacer"
    @reinitialiser="filtresLexico = filtresLexicoParDefaut()"
  />
</template>
