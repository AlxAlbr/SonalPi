<script setup lang="ts">
import type { ApercuSuppressionAnon } from '../../../../shared/corpus/suppressionAnon'
import type { ApercuDissociationAnon } from '../../../../shared/corpus/dissociationAnon'
import type { ApercuRetraitVarianteAnon } from '../../../../shared/corpus/retraitVarianteAnon'
import { indisponible, interruption, nombre, obstacles, passages, sansJournal } from '../../../messagesPseudonymisation'

defineProps<{ apercu: ApercuSuppressionAnon | ApercuDissociationAnon | ApercuRetraitVarianteAnon }>()
</script>

<template>
  <p v-if="apercu.ciblesRetirees?.length">{{ nombre(apercu.ciblesRetirees.length, 'entretien n’est plus concerné.', 'entretiens ne sont plus concernés.') }}</p>
  <p v-if="!apercu.applicationDisponible" role="alert">{{ apercu.limiteEntretiens ? `Cette action est limitée à ${apercu.limiteEntretiens} entretiens.` : indisponible }}</p>
  <ul v-if="apercu.obstacles.length" role="alert">
    <li v-for="(o, i) in apercu.obstacles" :key="i">{{ apercu.entretiens.find(e => e.id === o.entretienId)?.titre || 'Entretien sans titre' }} : {{ obstacles[o.code] }}</li>
  </ul>
  <p>{{ sansJournal }} <template v-if="apercu.lecture !== 'local' && apercu.bilan.entretiens">{{ interruption }}</template></p>
  <details v-if="apercu.bilan.annotations">
    <summary>Voir les passages concernés</summary>
    <slot />
    <details v-for="e in apercu.entretiens.filter(e => e.annotations)" :key="e.id">
      <summary>{{ e.titre }} — {{ passages(e.annotations) }}<template v-if="e.exceptions">, {{ nombre(e.exceptions, 'exception') }}</template></summary>
      <ul>
        <li v-for="u in e.usages" :key="u.annotationId">
          {{ u.extrait }} : {{ u.etat === 'exception' ? 'laissé en clair' : 'pseudonymisé' }}
          <template v-if="u.pseudo"> · {{ u.pseudo }}</template>
          <template v-if="'pseudoConserve' in apercu.demande"> → {{ apercu.demande.pseudoConserve }}</template>
          <template v-if="u.incluse"> (masqué par une expression plus longue)</template>
        </li>
        <template v-if="'decisionsRevelees' in e">
          <li v-for="u in e.decisionsRevelees" :key="u.annotationId">Choix conservé qui redevient visible : {{ u.extrait }} ; {{ u.etat === 'exception' ? 'laissé en clair' : 'pseudonymisé' }}<template v-if="u.pseudo"> → {{ u.pseudo }}</template>.</li>
        </template>
      </ul>
    </details>
  </details>
</template>

<style scoped>
details { margin: .7rem 0; }
details details { margin-left: 1rem; }
summary { cursor: pointer; }
</style>
