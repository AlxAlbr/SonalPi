<script setup lang="ts">
import { useRecueilsEntretien } from '../../../composables/entretien/useAssociationsEntretien'
import { utiliserSonal } from '../../../composables/sonal'
import SectionAssociation from './SectionAssociation.vue'

/** Recueils qui citent l'entretien ouvert, à lire en entier à côté du texte. */
const { allerAuPassage, modifierRecueilDansFenetre } = utiliserSonal()
const recueils = useRecueilsEntretien()
</script>

<template>
  <slot v-if="!recueils.length" />
  <SectionAssociation
    v-for="recueil in recueils"
    :key="recueil.id"
    :nom="recueil.nom"
    :data-association="recueil.id"
    @modifier="modifierRecueilDansFenetre(recueil.id)"
  >
    <ol class="elements">
      <li v-for="element in recueil.elements" :key="element.id" :class="element.type">
        <p v-if="element.type === 'titre'" :class="`niveau-${element.niveau}`">{{ element.libelle }}</p>
        <p v-else-if="element.type === 'texte'">{{ element.texte }}</p>
        <component
          :is="element.ici && !element.probleme ? 'button' : 'div'"
          v-else
          :class="element.ici ? 'gabarit-ligne' : 'ailleurs'"
          :type="element.ici && !element.probleme ? 'button' : undefined"
          :title="element.ici && !element.probleme ? 'Retrouver ce passage dans le texte' : undefined"
          @click="element.ici && !element.probleme && allerAuPassage(element.repereId)"
        >
          <span class="gabarit-ligne-texte">
            <span class="gabarit-ligne-detail">{{ [element.ici ? '' : element.titreEntretien, element.locuteurs.join(', ')].filter(Boolean).join(' — ') }}</span>
            <span v-if="element.probleme" class="probleme">{{ element.probleme }}</span>
            <span v-else class="extrait">{{ element.texte }}</span>
            <span v-if="element.commentaire" class="gabarit-ligne-detail commentaire">{{ element.commentaire }}</span>
          </span>
        </component>
      </li>
    </ol>
  </SectionAssociation>
</template>

<style scoped>
.elements { display: grid; gap: 0.45rem; margin: 0; padding: 0; list-style: none; font-size: 0.82rem; line-height: 1.4; }
.elements li { min-width: 0; overflow-wrap: anywhere; }
p { margin: 0; white-space: pre-wrap; }
.titre { color: #1e3f7a; font-weight: 700; }
.titre:not(:first-child) { margin-top: 0.4rem; }
.niveau-1 { font-size: 0.95rem; }
.niveau-2 { font-size: 0.88rem; }
.niveau-4 { font-weight: 600; }
.ailleurs { display: flex; padding: 0 0.6rem; border-left: 3px solid #dfe3ea; color: #4f5966; }
.extrait { white-space: pre-wrap; }
.commentaire { margin-top: 0.2rem; font-style: italic; }
.probleme { color: #8a6116; }
</style>
