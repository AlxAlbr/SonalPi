<script setup lang="ts">
import { utiliserSonal } from '../../../composables/sonal'
import type { ItemRecueilProjete } from '../../../editor/recueils'

/**
 *  Colonne de droite : ajouter un élément, régler ou retirer celui qui est sélectionné.
 *  La sélection et l'enregistrement restent dans EditeurRecueil.vue.
 */
defineProps<{
  element: ItemRecueilProjete | null
  /** Début du texte de l'élément sélectionné, vide tant que rien n'est écrit. */
  extrait: string
  /** Nombre d'éléments placés sous le titre sélectionné. */
  tailleSection: number
}>()
defineEmits<{
  ajouter: [type: 'titre' | 'texte']
  /** Vrai tant que la souris est sur un bouton d'ajout : le document montre l'emplacement. */
  viser: [actif: boolean]
  changerNiveau: [niveau: 1 | 2 | 3 | 4]
  retirer: [avecSection: boolean]
}>()

const { recueilOuvert, lectureSeule } = utiliserSonal()
const NIVEAUX = [1, 2, 3, 4] as const
const NOMS = { titre: 'Titre', texte: 'Texte', passage: 'Passage' } as const
</script>

<template>
  <aside class="panneau actions-recueil colonne" aria-label="Modifier le contenu du recueil">
    <p v-if="!recueilOuvert" class="aide libre">Ouvrez un recueil pour modifier son contenu.</p>
    <template v-else>
      <section aria-label="Ajouter">
        <h3>Ajouter</h3>
        <p class="aide">{{ element ? `Après ${extrait || 'l’élément sélectionné'}` : 'À la fin du recueil' }}</p>
        <div class="ajouts" @mouseleave="$emit('viser', false)">
          <button class="bouton" data-tour="ajouter-titre-recueil" aria-label="Ajouter un titre" :disabled="lectureSeule" @mouseenter="$emit('viser', true)" @click="$emit('ajouter', 'titre')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5v14M18 5v14M6 12h12" /></svg>Titre
          </button>
          <button class="bouton" data-tour="ajouter-texte-recueil" aria-label="Ajouter un texte" :disabled="lectureSeule" @mouseenter="$emit('viser', true)" @click="$emit('ajouter', 'texte')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 11h16M4 16h10" /></svg>Texte
          </button>
        </div>
        <details>
          <summary>Comment ajouter un passage ?</summary>
          <p>
            Dans un entretien, sélectionnez le texte voulu, faites un clic droit,
            puis choisissez « Ajouter au recueil… ».
          </p>
        </details>
      </section>

      <section v-if="!element" aria-label="Sélection">
        <h3>Rien de sélectionné</h3>
        <p class="aide libre">Cliquez sur un élément du document pour le régler ou le retirer.</p>
      </section>
      <section v-else aria-label="Sélection">
        <h3>{{ NOMS[element.type] }} sélectionné</h3>
        <p class="aide">{{ extrait || 'Pas encore de texte' }}</p>
        <template v-if="element.type === 'titre'">
          <span class="etiquette">Niveau du titre</span>
          <div class="niveaux" role="group" aria-label="Niveau du titre">
            <button
              v-for="niveau in NIVEAUX"
              :key="niveau"
              class="bouton"
              :class="{ actif: element.niveau === niveau }"
              :aria-pressed="element.niveau === niveau"
              :aria-label="`Niveau ${niveau}`"
              :disabled="lectureSeule"
              @click="$emit('changerNiveau', niveau)"
            >{{ niveau }}</button>
          </div>
        </template>
        <div class="retraits">
          <button class="bouton" :disabled="lectureSeule" @click="$emit('retirer', false)">
            Retirer ce {{ NOMS[element.type].toLowerCase() }}{{ tailleSection ? ' seulement' : '' }}
          </button>
          <button v-if="tailleSection" class="bouton" :disabled="lectureSeule" @click="$emit('retirer', true)">
            Retirer ce titre et sa section ({{ tailleSection }}&nbsp;élément{{ tailleSection > 1 ? 's' : '' }})
          </button>
        </div>
      </section>
    </template>
  </aside>
</template>

<style scoped>
.actions-recueil { box-sizing: border-box; font-size: .82rem; }
h3 { margin: 0; font-size: .95rem; }
section + section { margin-top: 1.1rem; padding-top: 1rem; border-top: 1px solid #e5e5ef; }
.aide { margin: .15rem 0 .6rem; overflow: hidden; color: #6b6b66; font-size: .78rem; text-overflow: ellipsis; white-space: nowrap; }
.aide.libre { line-height: 1.4; white-space: normal; }
.ajouts { display: grid; grid-template-columns: 1fr 1fr; gap: .4rem; }
.ajouts .bouton { flex-direction: column; gap: .25rem; height: 3.9rem; border-radius: 8px; }
.ajouts .bouton svg { width: 1.3rem; height: 1.3rem; }
.ajouts .bouton:hover:not(:disabled) { border-color: #2e73d8; color: #1d4f91; }
details { margin-top: .55rem; color: #444b5a; font-size: .78rem; }
summary { width: fit-content; color: #1d5fae; cursor: pointer; }
summary:hover { text-decoration: underline; }
details p { margin: .35rem 0 0; line-height: 1.4; }
.etiquette { display: block; margin-bottom: .3rem; color: #6b6b66; font-size: .78rem; }
.niveaux { display: grid; grid-template-columns: repeat(4, 1fr); }
.niveaux .bouton { border-radius: 0; }
.niveaux .bouton + .bouton { margin-left: -1px; }
.niveaux .bouton:first-child { border-radius: 6px 0 0 6px; }
.niveaux .bouton:last-child { border-radius: 0 6px 6px 0; }
.niveaux .bouton.actif { position: relative; border-color: #9db8e0; background: #dbe8fb; color: #1d4f91; font-weight: 600; }
.retraits { display: grid; gap: .4rem; margin-top: .8rem; }
.retraits .bouton { height: auto; min-height: 2rem; padding-block: .3rem; color: #b3261e; line-height: 1.3; white-space: normal; }
.retraits .bouton:hover:not(:disabled) { border-color: #e0aaa5; background: #fdf3f2; }
</style>
