<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  CATALOGUE_ONGLETS, CATALOGUE_OUTILS_VOLET, ONGLETS_PAR_DEFAUT, ORDRE_ONGLETS, ORDRE_OUTILS_VOLET,
  afficherBarreTour, afficherOutilVolet, barreTourAffichee, basculerOnglet, deplacerOngletAffiche, ongletsAffiches,
  outilsVoletAffiches, outilsVoletComplets, reinitialiserOnglets,
  type OngletEntretien,
} from '../../../composables/entretien/ongletsEntretien'

const props = defineProps<{ ouverte: boolean }>()
const emit = defineEmits<{ fermer: [] }>()

/** Réglage de l'affichage de l'écran d'entretien : les choix s'appliquent tout de suite. */
const fenetre = ref<HTMLElement | null>(null)

watch(() => props.ouverte, async (ouverte) => {
  if (!ouverte) return
  await nextTick()
  fenetre.value?.focus()
})

// Un choix peut déplacer ou désactiver le bouton ou la case cliqués : le focus revient alors sur la fenêtre,
// pour que le clavier et Échap continuent d'y agir. Une case change après le clic, d'où les deux écoutes.
async function garderFocus() {
  await nextTick()
  if (fenetre.value && !fenetre.value.contains(document.activeElement)) fenetre.value.focus()
}

const masques = computed(() => ORDRE_ONGLETS.filter((id) => !ongletsAffiches.value.includes(id)))
const parDefaut = computed(() =>
  ongletsAffiches.value.length === ONGLETS_PAR_DEFAUT.length
  && ongletsAffiches.value.every((id, rang) => id === ONGLETS_PAR_DEFAUT[rang]))
const indication = computed(() => {
  if (ongletsAffiches.value.length > 0) return ''
  return barreTourAffichee.value
    ? 'Masquez aussi le tour de parole en cours pour rendre toute la place au texte.'
    : 'Sans onglet ni tour de parole, le texte prend toute la place à gauche.'
})
const titre = (id: OngletEntretien) => CATALOGUE_ONGLETS[id].libelleLong
</script>

<template>
  <Teleport to="body">
    <div v-if="ouverte" class="fond-reglages" @mousedown.self="emit('fermer')">
      <section
        id="panneau-onglets-entretien"
        ref="fenetre"
        class="modale-reglages"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titre-reglages-entretien"
        tabindex="-1"
        @click="garderFocus"
        @change="garderFocus"
        @keydown.escape.stop.prevent="emit('fermer')"
      >
        <header>
          <h2 id="titre-reglages-entretien">Réglages de l’affichage</h2>
          <button type="button" class="fermer" @click="emit('fermer')">Fermer ✕</button>
        </header>
        <p class="aide-thm intro">
          Choisissez ce qui s’affiche autour du texte. Masquer un élément ne supprime rien : le travail déjà fait est conservé.
        </p>
        <div class="colonnes">
          <div class="colonne">
            <h3>Onglets à gauche du texte</h3>
            <p class="aide-thm">Les onglets cochés s’affichent dans l’ordre de votre choix.</p>
            <ol class="liste-onglets" aria-label="Onglets affichés">
              <li v-for="(id, rang) in ongletsAffiches" :key="id">
                <label>
                  <input
                    type="checkbox"
                    checked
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
                    <input type="checkbox" :data-onglet="id" @change="basculerOnglet(id)" />
                    <img :src="CATALOGUE_ONGLETS[id].icone" alt="" />
                    <span><b>{{ titre(id) }}</b><small>{{ CATALOGUE_ONGLETS[id].description }}</small></span>
                  </label>
                </li>
              </ul>
            </template>
            <p class="indication" aria-live="polite">{{ indication }}</p>
            <button type="button" class="defaut" :disabled="parDefaut" @click="reinitialiserOnglets">Onglets par défaut</button>
          </div>

          <div class="colonne">
            <h3>Boutons au-dessus du texte</h3>
            <p class="aide-thm">Trois boutons au plus. La recherche reste toujours disponible (Ctrl+F).</p>
            <label
              v-for="id in ORDRE_OUTILS_VOLET"
              :key="id"
              class="option"
              :class="{ indisponible: outilsVoletComplets && !outilsVoletAffiches.includes(id) }"
            >
              <input
                type="checkbox"
                :data-outil="id"
                :checked="outilsVoletAffiches.includes(id)"
                :disabled="outilsVoletComplets && !outilsVoletAffiches.includes(id)"
                @change="afficherOutilVolet(id, ($event.target as HTMLInputElement).checked)"
              />
              <img :src="CATALOGUE_OUTILS_VOLET[id].icone" alt="" />
              <span><b>{{ CATALOGUE_OUTILS_VOLET[id].libelle }}</b><small>{{ CATALOGUE_OUTILS_VOLET[id].description }}</small></span>
            </label>
            <p class="indication" aria-live="polite">{{ outilsVoletComplets ? 'Décochez un bouton pour en ajouter un autre.' : '' }}</p>
          </div>

          <div class="colonne">
            <h3>Au-dessus des onglets</h3>
            <label class="option">
              <input
                type="checkbox"
                data-option="barre-tour"
                :checked="barreTourAffichee"
                @change="afficherBarreTour(($event.target as HTMLInputElement).checked)"
              />
              <span><b>Tour de parole en cours</b><small>Le locuteur du passage où se trouve le curseur, avec ses temps de début et de fin.</small></span>
            </label>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.fond-reglages { position: fixed; inset: 0; z-index: 900; background: rgba(0, 0, 0, .45); display: flex; align-items: flex-start; justify-content: center; padding: 10vh 1rem 1rem; box-sizing: border-box; overflow: auto; }
.modale-reglages { width: min(1040px, 100%); background: #fff; border-radius: 10px; box-shadow: 0 8px 35px rgba(0, 0, 0, .3); outline: none; }
.modale-reglages > header { display: flex; align-items: center; justify-content: space-between; height: 52px; padding: 0 1rem; border-bottom: 1px solid #ccc; }
.modale-reglages > header h2 { margin: 0; font-size: 1.1rem; }
.fermer { border: 1px solid #bbb; border-radius: 5px; background: #fff; padding: .4rem .8rem; cursor: pointer; }
.intro { margin: .8rem 1rem 0; }
.colonnes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1.2rem; padding: .8rem 1rem 1.2rem; }
@media (max-width: 800px) { .colonnes { grid-template-columns: 1fr; } }
.colonne { display: flex; flex-direction: column; gap: .3rem; min-width: 0; }
.colonne h3 { margin: 0; font-size: .95rem; }
.colonne .aide-thm { margin: 0 0 .2rem; }
.liste-onglets { list-style: none; margin: 0.3rem 0 0; padding: 0; display: grid; gap: 0.3rem; }
.liste-onglets li { display: flex; align-items: center; gap: 0.4rem; border: 1px solid #e5e5ef; border-radius: 6px; padding: 0.3rem 0.45rem; background: #fff; font-size: 0.8rem; }
.liste-onglets label { flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.5rem; cursor: pointer; }
.liste-onglets img, .option img { width: 20px; height: 20px; object-fit: contain; flex: none; }
.liste-onglets label span { display: grid; min-width: 0; }
.liste-onglets small, .option small { color: #666; }
.liste-onglets.masques li { background: #f7f7fa; }
.ordre { display: flex; gap: 0.2rem; flex: none; }
h4 { margin: 0.5rem 0 0; font-size: 0.8rem; color: #555; }
.indication { min-height: 1.2em; margin: 0; font-size: 0.8rem; color: #555; }
.defaut { align-self: flex-start; }
.option { display: flex; align-items: center; gap: 0.5rem; padding: 0.3rem 0.45rem; border: 1px solid #e5e5ef; border-radius: 6px; background: #fff; font-size: 0.8rem; cursor: pointer; }
.option span { display: grid; min-width: 0; }
.option.indisponible { background: #f7f7fa; cursor: default; }
.option.indisponible > :not(input) { opacity: .55; }
</style>
