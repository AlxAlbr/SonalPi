<script setup lang="ts">
import { computed, ref } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import CasEntretien from './CasEntretien.vue'
import RecueilsEntretien from './RecueilsEntretien.vue'

/** Cas ou recueils qui reprennent l'entretien ouvert, affichés dans le volet de droite. */
const props = defineProps<{ type: 'cas' | 'recueils'; lectureSeule: boolean }>()

const {
  passageATraiter, gesteDisponible, afficherCasPourAssociation, afficherRecueilsPourAssociation,
} = utiliserSonal()

const textes = {
  cas: {
    titre: 'Cas', un: 'un cas',
    aide: 'Les cas qui contiennent une partie de cet entretien. Cliquez sur un passage pour le retrouver dans le texte, ou sur « Modifier » pour travailler sur le cas sans quitter l’entretien.',
    vide: 'Aucun cas ne contient cet entretien pour le moment.',
  },
  recueils: {
    titre: 'Recueils', un: 'un recueil',
    aide: 'Les recueils qui citent cet entretien, avec tout leur contenu. Les passages encadrés viennent de cet entretien : cliquez dessus pour les retrouver dans le texte. « Modifier » ouvre le recueil sans quitter l’entretien.',
    vide: 'Aucun recueil ne cite cet entretien pour le moment.',
  },
}[props.type]

const ajoutPossible = computed(() => !props.lectureSeule && gesteDisponible('definitionsAvecSources'))
const CONSIGNE = 'Sélectionnez du texte, puis cliquez sur « + Passage ».'

const aideOuverte = ref(false)
// Sans sélection, le bouton rappelle le geste à faire.
const indication = ref('')

function ajouterPassage() {
  indication.value = passageATraiter() ? '' : CONSIGNE
  if (indication.value) return
  if (props.type === 'cas') void afficherCasPourAssociation()
  else afficherRecueilsPourAssociation()
}
</script>

<template>
  <aside class="panneau associations" :aria-label="textes.titre">
    <div class="corpus-tete">
      <h3>{{ textes.titre }}</h3>
    </div>
    <div class="gabarit-entete">
      <button
        type="button"
        class="gabarit-icone"
        :aria-expanded="aideOuverte"
        :aria-label="`Aide sur les ${type}`"
        title="Aide"
        @click="aideOuverte = !aideOuverte"
      ><span class="ico-info" aria-hidden="true"></span></button>
      <div v-if="ajoutPossible" class="gabarit-actions">
        <button
          type="button"
          class="gabarit-action"
          :title="`Ajouter le passage sélectionné à ${textes.un}`"
          @mousedown.prevent
          @click="ajouterPassage"
        >+ Passage</button>
      </div>
    </div>
    <div v-if="aideOuverte" class="gabarit-aide"><p>{{ textes.aide }}</p></div>
    <p v-if="indication" class="gabarit-indication" role="status">{{ indication }}</p>

    <component :is="type === 'cas' ? CasEntretien : RecueilsEntretien">
      <p class="gabarit-vide">{{ textes.vide }}{{ ajoutPossible && !indication ? ` ${CONSIGNE}` : '' }}</p>
    </component>
  </aside>
</template>
