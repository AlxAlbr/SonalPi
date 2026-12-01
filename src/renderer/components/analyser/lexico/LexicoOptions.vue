<script setup lang="ts">
import { utiliserSonal } from '../../../composables/sonal'
import { SEUILS_LEXICO, reglagesLexicoParDefaut } from '../../../composables/corpus/useLexicoCorpus'

// Menu « Options » de Lexico : des réglages qu'on choisit une fois, puis qu'on oublie.
defineProps<{
  /** Vrai quand le tableau compare des groupes ; sinon les réglages de colonnes n'ont pas d'effet. */
  comparaison: boolean
}>()
const { reglagesLexico } = utiliserSonal()

function modifier<Cle extends keyof typeof reglagesLexico.value>(cle: Cle, valeur: (typeof reglagesLexico.value)[Cle]) {
  reglagesLexico.value = { ...reglagesLexico.value, [cle]: valeur }
}
function frequence(evenement: Event) {
  const valeur = Number((evenement.target as HTMLInputElement).value)
  modifier('frequenceMin', Number.isFinite(valeur) && valeur >= 1 ? Math.floor(valeur) : 1)
}
</script>

<template>
  <div class="options" role="dialog" aria-label="Options d’affichage">
    <fieldset>
      <legend>Formes affichées</legend>
      <label class="ligne">
        Fréquence minimale
        <input type="number" min="1" :value="reglagesLexico.frequenceMin" @change="frequence">
      </label>
      <label class="choix">
        <input type="checkbox" :checked="reglagesLexico.afficherNombres" @change="modifier('afficherNombres', !reglagesLexico.afficherNombres)">
        Afficher les nombres
      </label>
    </fieldset>

    <fieldset :disabled="!comparaison">
      <legend>Valeur affichée dans les colonnes</legend>
      <label class="choix"><input type="radio" name="valeur-lexico" :checked="reglagesLexico.valeur === 'effectifs'" @change="modifier('valeur', 'effectifs')"> Effectifs bruts</label>
      <label class="choix"><input type="radio" name="valeur-lexico" :checked="reglagesLexico.valeur === 'pourcentage'" @change="modifier('valeur', 'pourcentage')"> Pourcentage du groupe</label>
      <label class="choix"><input type="radio" name="valeur-lexico" :checked="reglagesLexico.valeur === 'specificite'" @change="modifier('valeur', 'specificite')"> Indice de spécificité</label>
      <p class="aide">
        Les groupes n’ont pas la même taille : 71 occurrences dans un gros thème peuvent peser moins que 30 dans un petit.
        Le pourcentage et l’indice en tiennent compte.
      </p>
      <label class="ligne">
        Mise en évidence
        <select :value="reglagesLexico.seuil" @change="modifier('seuil', Number(($event.target as HTMLSelectElement).value))">
          <option v-for="seuil in SEUILS_LEXICO" :key="seuil.valeur" :value="seuil.valeur">{{ seuil.libelle }}</option>
        </select>
      </label>
      <p v-if="!comparaison" class="aide">Choisissez des groupes dans « Comparer selon » pour utiliser ces réglages.</p>
    </fieldset>

    <fieldset>
      <legend>Texte des concordances</legend>
      <label class="choix"><input type="radio" name="texte-lexico" :checked="reglagesLexico.modeTexte === 'pseudonymise'" @change="modifier('modeTexte', 'pseudonymise')"> Pseudonymisé</label>
      <label class="choix"><input type="radio" name="texte-lexico" :checked="reglagesLexico.modeTexte === 'original'" @change="modifier('modeTexte', 'original')"> Original, peut contenir des identités</label>
      <p class="aide">Les formes sont toujours comptées sur le texte pseudonymisé.</p>
    </fieldset>

    <button class="lien" @click="reglagesLexico = reglagesLexicoParDefaut()">Rétablir les réglages par défaut</button>
  </div>
</template>

<style scoped>
.options { display: grid; gap: 0.55rem; font-size: 0.82rem; }
fieldset { display: grid; gap: 0.2rem; margin: 0; padding: 0 0 0.55rem; border: 0; border-bottom: 1px solid #ececea; }
fieldset:disabled { color: #9a9a95; }
legend { margin-bottom: 0.25rem; padding: 0; color: #333; font-weight: 600; }
.ligne { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; }
.ligne input { width: 4.5rem; }
.ligne input, .ligne select { padding: 0.2rem 0.35rem; border: 1px solid #cfd3da; border-radius: 5px; background: #fff; font: inherit; }
.choix { display: flex; align-items: flex-start; gap: 0.4rem; cursor: pointer; }
.choix input { margin: 0.15rem 0 0; }
.aide { margin: 0.15rem 0 0.2rem; color: #6b6b66; font-size: 0.74rem; line-height: 1.35; }
.lien { justify-self: start; padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.76rem; cursor: pointer; }
.lien:hover { text-decoration: underline; }
</style>
