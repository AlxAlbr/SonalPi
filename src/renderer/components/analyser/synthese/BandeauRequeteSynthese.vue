<script setup lang="ts">
import { computed } from 'vue'
import { effacerCritereSynthese, lignesBandeauSynthese, type CritereBandeauSynthese } from '../../../../shared/synthese/bandeau'
import { filtresSyntheseParDefaut } from '../../../../shared/synthese/types'
import { utiliserSonal } from '../../../composables/sonal'
import BandeauRequete from '../BandeauRequete.vue'

// Bandeau de requête de « Tri et synthèse ».
const {
  filtresSynthese, sectionsSynthese, sectionsOuvertesSynthese, basculerSectionSynthese, contexteResumeSynthese,
} = utiliserSonal()

const lignes = computed(() => lignesBandeauSynthese(filtresSynthese.value, contexteResumeSynthese.value, sectionsSynthese.value))

function effacer(critere: string) {
  filtresSynthese.value = effacerCritereSynthese(filtresSynthese.value, critere as CritereBandeauSynthese)
}
</script>

<template>
  <BandeauRequete
    :lignes="lignes"
    :sections-ouvertes="sectionsOuvertesSynthese"
    ancre="synthese"
    @basculer="basculerSectionSynthese($event as CritereBandeauSynthese)"
    @effacer="effacer"
    @reinitialiser="filtresSynthese = filtresSyntheseParDefaut()"
  />
</template>
