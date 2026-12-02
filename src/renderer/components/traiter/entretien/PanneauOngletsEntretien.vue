<script setup lang="ts">
import { computed } from 'vue'
import {
  CATALOGUE_ONGLETS, MAX_ONGLETS, MIN_ONGLETS, ONGLETS_PAR_DEFAUT, ORDRE_ONGLETS,
  afficherBarreTour, barreTourAffichee, basculerOnglet, deplacerOngletAffiche, ongletsAffiches, reinitialiserOnglets,
  type OngletEntretien,
} from '../../../composables/entretien/ongletsEntretien'

/** Réglage des onglets affichés à gauche du texte : les choix s'appliquent tout de suite. */
const masques = computed(() => ORDRE_ONGLETS.filter((id) => !ongletsAffiches.value.includes(id)))
const parDefaut = computed(() =>
  ongletsAffiches.value.length === ONGLETS_PAR_DEFAUT.length
  && ongletsAffiches.value.every((id, rang) => id === ONGLETS_PAR_DEFAUT[rang]))
const complet = computed(() => ongletsAffiches.value.length >= MAX_ONGLETS)
const indication = computed(() => {
  if (ongletsAffiches.value.length <= MIN_ONGLETS) return `Gardez au moins ${MIN_ONGLETS} onglets.`
  if (complet.value && masques.value.length) return `${MAX_ONGLETS} onglets au maximum : masquez-en un pour en afficher un autre.`
  return ''
})
const titre = (id: OngletEntretien) => CATALOGUE_ONGLETS[id].libelleLong
</script>

<template>
  <aside class="panneau onglets-entretien">
    <div class="corpus-tete">
      <h3>Onglets de l’entretien</h3>
    </div>
    <p class="aide-thm">
      Choisissez les outils affichés à gauche du texte, de {{ MIN_ONGLETS }} à {{ MAX_ONGLETS }}, et leur ordre.
      Masquer un onglet ne supprime rien : le travail déjà fait est conservé.
    </p>
    <ol class="liste-onglets" aria-label="Onglets affichés">
      <li v-for="(id, rang) in ongletsAffiches" :key="id">
        <label>
          <input
            type="checkbox"
            checked
            :disabled="ongletsAffiches.length <= MIN_ONGLETS"
            :data-onglet="id"
            @change="basculerOnglet(id)"
          />
          <img :src="CATALOGUE_ONGLETS[id].icone" alt="" />
          <span><b>{{ titre(id) }}</b><small>{{ CATALOGUE_ONGLETS[id].description }}</small></span>
        </label>
        <span class="ordre">
          <button
            type="button"
            :disabled="rang === 0"
            :aria-label="`Monter ${titre(id)}`"
            :title="`Monter ${titre(id)}`"
            @click="deplacerOngletAffiche(id, -1)"
          >↑</button>
          <button
            type="button"
            :disabled="rang === ongletsAffiches.length - 1"
            :aria-label="`Descendre ${titre(id)}`"
            :title="`Descendre ${titre(id)}`"
            @click="deplacerOngletAffiche(id, 1)"
          >↓</button>
        </span>
      </li>
    </ol>
    <template v-if="masques.length">
      <h4>Masqués</h4>
      <ul class="liste-onglets masques" aria-label="Onglets masqués">
        <li v-for="id in masques" :key="id">
          <label>
            <input type="checkbox" :disabled="complet" :data-onglet="id" @change="basculerOnglet(id)" />
            <img :src="CATALOGUE_ONGLETS[id].icone" alt="" />
            <span><b>{{ titre(id) }}</b><small>{{ CATALOGUE_ONGLETS[id].description }}</small></span>
          </label>
        </li>
      </ul>
    </template>
    <p class="indication" aria-live="polite">{{ indication }}</p>
    <button type="button" class="defaut" :disabled="parDefaut" @click="reinitialiserOnglets">Onglets par défaut</button>
    <h4>Au-dessus des onglets</h4>
    <label class="option-barre">
      <input
        type="checkbox"
        data-option="barre-tour"
        :checked="barreTourAffichee"
        @change="afficherBarreTour(($event.target as HTMLInputElement).checked)"
      />
      <span><b>Tour de parole en cours</b><small>Le locuteur du passage où se trouve le curseur, avec ses temps de début et de fin.</small></span>
    </label>
  </aside>
</template>

<style scoped>
.liste-onglets { list-style: none; margin: 0.3rem 0 0; padding: 0; display: grid; gap: 0.3rem; }
.liste-onglets li { display: flex; align-items: center; gap: 0.4rem; border: 1px solid #e5e5ef; border-radius: 6px; padding: 0.3rem 0.45rem; background: #fff; font-size: 0.8rem; }
.liste-onglets label { flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.5rem; cursor: pointer; }
.liste-onglets img { width: 20px; height: 20px; object-fit: contain; flex: none; }
.liste-onglets label span { display: grid; min-width: 0; }
.liste-onglets small { color: #666; }
.liste-onglets.masques li { background: #f7f7fa; }
.ordre { display: flex; gap: 0.2rem; flex: none; }
h4 { margin: 0.8rem 0 0; font-size: 0.8rem; color: #555; }
.indication { min-height: 1.2em; font-size: 0.8rem; color: #555; }
.defaut { margin-top: 0.3rem; }
.option-barre { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.3rem; padding: 0.3rem 0.45rem; border: 1px solid #e5e5ef; border-radius: 6px; background: #fff; font-size: 0.8rem; cursor: pointer; }
.option-barre span { display: grid; min-width: 0; }
.option-barre small { color: #666; }
</style>
