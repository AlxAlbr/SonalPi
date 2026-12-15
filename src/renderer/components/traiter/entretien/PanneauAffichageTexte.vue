<script setup lang="ts">
/**
 *  Contenu du volet de droite quand aucun outil n'y est ouvert :
 *  taille et interligne du texte de l'entretien.
 */
import { INTERLIGNES, TAILLE_MAX, TAILLE_MIN } from '../../../../shared/affichageTexte'
import {
  affichageParDefaut, changerTailleTexte, choisirInterligne, interligne, reinitialiserAffichageTexte, tailleTexte,
} from '../../../composables/entretien/affichageTexte'
</script>

<template>
  <section class="panneau affichage-texte" aria-label="Affichage du texte">
    <h3>Affichage du texte</h3>
    <div class="reglage" role="group" aria-label="Taille du texte">
      <span>Taille</span>
      <span class="choix">
        <button
          type="button"
          class="petit-a"
          aria-label="Réduire le texte"
          title="Réduire le texte"
          :disabled="tailleTexte <= TAILLE_MIN"
          @click="changerTailleTexte(-1)"
        ><span>A</span></button>
        <output class="taille" aria-live="polite">{{ tailleTexte }} %</output>
        <button
          type="button"
          class="grand-a"
          aria-label="Agrandir le texte"
          title="Agrandir le texte"
          :disabled="tailleTexte >= TAILLE_MAX"
          @click="changerTailleTexte(1)"
        ><span>A</span></button>
      </span>
    </div>
    <div class="reglage" role="group" aria-label="Interligne">
      <span>Interligne</span>
      <span class="choix">
        <button
          v-for="choix in INTERLIGNES"
          :key="choix.id"
          type="button"
          :aria-pressed="interligne === choix.id"
          @click="choisirInterligne(choix.id)"
        >{{ choix.libelle }}</button>
      </span>
    </div>
    <button v-if="!affichageParDefaut" type="button" class="defaut" @click="reinitialiserAffichageTexte">
      Revenir à l’affichage normal
    </button>
  </section>
</template>

<style scoped>
h3 {
  margin: 0 0 0.8rem;
  font-size: 0.95rem;
}
.reglage {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  margin-bottom: 0.7rem;
  font-size: 0.85rem;
}
.choix {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
}
.choix button {
  height: 2rem;
  min-width: 2rem;
  font-size: 0.8rem;
}
.choix button[aria-pressed='true'] {
  border-color: #1565c0;
  background: #e8f0fb;
  color: #1565c0;
  font-weight: 600;
}
/* Les deux A sont centrés sur la lettre elle-même, quelle que soit leur taille. */
.petit-a,
.grand-a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}
.petit-a span,
.grand-a span {
  text-box: trim-both cap alphabetic;
}
.choix .petit-a {
  font-size: 0.75rem;
}
.choix .grand-a {
  font-size: 1.15rem;
}
.taille {
  min-width: 3.2rem;
  text-align: center;
}
.defaut {
  font-size: 0.8rem;
}
</style>
