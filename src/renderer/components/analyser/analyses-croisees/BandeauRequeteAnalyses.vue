<script setup lang="ts">
import { computed } from 'vue'
import { lignesBandeauAnalyse, type CritereBandeauAnalyse } from '../../../../shared/analysesCroisees/bandeau'
import { utiliserSonal } from '../../../composables/sonal'
import BandeauRequete from '../BandeauRequete.vue'

// Bandeau de requête des analyses croisées : la sélection part de tous les thèmes et de tous les entretiens.
const {
  themesAnalyseCroisee, entretiensAnalyseCroisee, sectionsOuvertesAnalyse, basculerSectionAnalyse,
  membership, codebook,
} = utiliserSonal()

const CRITERES: CritereBandeauAnalyse[] = ['themes', 'entretiens']
const contexte = computed(() => ({
  themes: codebook.value.map((theme) => ({ id: theme.id, nom: theme.nom })),
  entretiens: Object.entries(membership.value).map(([id, reference]) => ({ id, nom: reference.titre })),
}))
const lignes = computed(() => lignesBandeauAnalyse(
  { themes: themesAnalyseCroisee.value, entretiens: entretiensAnalyseCroisee.value },
  contexte.value,
  CRITERES,
))

/** Effacer un critère reprend tous ses éléments, comme à l'ouverture de l'outil. */
function effacer(critere: string) {
  if (critere === 'themes') themesAnalyseCroisee.value = contexte.value.themes.map((theme) => theme.id)
  else entretiensAnalyseCroisee.value = contexte.value.entretiens.map((entretien) => entretien.id)
}

function reinitialiser() {
  effacer('themes')
  effacer('entretiens')
}
</script>

<template>
  <BandeauRequete
    :lignes="lignes"
    :sections-ouvertes="sectionsOuvertesAnalyse"
    ancre="analyse"
    @basculer="basculerSectionAnalyse($event as CritereBandeauAnalyse)"
    @effacer="effacer"
    @reinitialiser="reinitialiser"
  />
</template>
