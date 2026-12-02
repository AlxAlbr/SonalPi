<script setup lang="ts">
import { computed } from 'vue'
import type { SectionSelectionAnalyse } from '../../../composables/corpus/useAnalysesCroisees'
import { basculerBrancheTheme, etatCocheTheme } from '../../../../shared/corpus/categories'
import { utiliserSonal } from '../../../composables/sonal'

// Colonne gauche des analyses croisées : une section repliable par critère,
// avec un résumé du choix visible même section fermée, comme dans Tri et synthèse et Lexico.
// La matrice et les passages sont dans AnalysesPanneau.vue.
const {
  themesAnalyseCroisee, entretiensAnalyseCroisee, sectionsOuvertesAnalyse, basculerSectionAnalyse,
  membership, codebook,
} = utiliserSonal()

const sections: SectionSelectionAnalyse[] = ['themes', 'entretiens']
const libelles: Record<SectionSelectionAnalyse, string> = { themes: 'Thèmes', entretiens: 'Entretiens' }

/** Thèmes dans l'ordre du codebook, avec leur niveau pour afficher l'arborescence. */
const themes = computed(() => codebook.value.map((theme) => ({ ...theme, profondeur: profondeur(theme.id) })))
const entretiens = computed(() => Object.entries(membership.value).map(([id, reference]) => ({ id, titre: reference.titre })))

function profondeur(idTheme: string): number {
  let niveau = 0
  let parent = codebook.value.find((item) => item.id === idTheme)?.parent ?? null
  const visites = new Set<string>()
  while (parent && !visites.has(parent)) {
    visites.add(parent)
    niveau++
    parent = codebook.value.find((item) => item.id === parent)?.parent ?? null
  }
  return niveau
}

/** Résumé affiché à droite du titre d'une section : badge mis en avant, ou texte discret. */
function resume(section: SectionSelectionAnalyse): { texte: string; ton: 'choisi' | 'neutre' } {
  const choisis = section === 'themes' ? themesAnalyseCroisee.value.length : entretiensAnalyseCroisee.value.length
  const total = section === 'themes' ? codebook.value.length : entretiens.value.length
  if (section === 'themes' && choisis === total) return { texte: 'tous', ton: 'neutre' }
  return { texte: `${choisis} / ${total}`, ton: choisis === total ? 'neutre' : 'choisi' }
}

function ouverte(section: SectionSelectionAnalyse): boolean {
  return sectionsOuvertesAnalyse.value.includes(section)
}
function etatTheme(id: string) {
  return etatCocheTheme(codebook.value, themesAnalyseCroisee.value, id)
}
/** Cocher un thème coche aussi ses sous-thèmes ; le décocher les décoche aussi. */
function basculerTheme(id: string): void {
  themesAnalyseCroisee.value = basculerBrancheTheme(codebook.value, themesAnalyseCroisee.value, id)
}
function basculerEntretien(id: string): void {
  const liste = entretiensAnalyseCroisee.value
  entretiensAnalyseCroisee.value = liste.includes(id) ? liste.filter((item) => item !== id) : [...liste, id]
}
function tous(section: SectionSelectionAnalyse, valeur: boolean): void {
  if (section === 'themes') themesAnalyseCroisee.value = valeur ? codebook.value.map((item) => item.id) : []
  else entretiensAnalyseCroisee.value = valeur ? entretiens.value.map((item) => item.id) : []
}
</script>

<template>
  <div class="criteres cote-analyses" aria-label="Sélection de l’analyse">
    <section v-for="section in sections" :key="section" class="section" :class="{ ouverte: ouverte(section) }">
      <button class="tete" :data-tour="`section-${section}-analyse`" :aria-expanded="ouverte(section)" @click="basculerSectionAnalyse(section)">
        <span class="chevron" aria-hidden="true"></span>
        <span class="titre">{{ libelles[section] }}</span>
        <span class="resume" :class="resume(section).ton">{{ resume(section).texte }}</span>
      </button>

      <div v-if="ouverte(section)" class="corps">
        <template v-if="section === 'themes'">
          <p v-if="!codebook.length" class="discret">Aucun thème dans ce corpus.</p>
          <label
            v-for="theme in themes"
            :key="theme.id"
            :data-tour="`theme-analyse-${theme.id}`"
            class="choix"
            :style="{ paddingLeft: `${theme.profondeur * 0.9}rem` }"
          >
            <input type="checkbox" :checked="etatTheme(theme.id) === 'coche'" :indeterminate="etatTheme(theme.id) === 'partiel'" @change="basculerTheme(theme.id)">
            <span class="pastille" :style="{ backgroundColor: theme.couleur || '#788596' }"></span>
            <span>{{ theme.nom }}</span>
          </label>
          <div v-if="codebook.length" class="liens">
            <button @click="tous('themes', true)">Tout cocher</button>
            <button data-tour="vider-themes-analyse" @click="tous('themes', false)">Tout décocher</button>
          </div>
        </template>
        <template v-else>
          <label v-for="entretien in entretiens" :key="entretien.id" class="choix">
            <input type="checkbox" :checked="entretiensAnalyseCroisee.includes(entretien.id)" @change="basculerEntretien(entretien.id)"> {{ entretien.titre }}
          </label>
          <div class="liens">
            <button data-tour="tous-entretiens-analyse" @click="tous('entretiens', true)">Tout cocher</button>
            <button @click="tous('entretiens', false)">Tout décocher</button>
          </div>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.criteres { min-width: 0; padding: 0.3rem 0.6rem; background: #f7f7f5; border-radius: 8px; }
.section + .section { border-top: 1px solid #e3e3df; }
.tete {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  width: 100%;
  padding: 0.6rem 0.15rem;
  border: 0;
  background: none;
  color: #222;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.tete:focus-visible { outline: 2px solid #2e73d8; outline-offset: 1px; border-radius: 4px; }
.chevron {
  width: 0.45rem;
  height: 0.45rem;
  flex: none;
  margin: 0 0.15rem;
  border-right: 1.5px solid #444;
  border-bottom: 1.5px solid #444;
  transform: rotate(-45deg);
  transition: transform 0.12s;
}
.ouverte .chevron { transform: rotate(45deg) translate(-2px, -1px); }
.titre { flex: 1; font-size: 0.88rem; font-weight: 600; }
.resume { font-size: 0.76rem; color: #6b6b66; white-space: nowrap; }
.resume.choisi { padding: 0.08rem 0.5rem; border-radius: 10px; background: #dbe8fb; color: #1d4f91; font-weight: 600; }
.corps { display: grid; gap: 0.1rem; padding: 0 0 0.65rem 0.2rem; }
.choix { display: flex; align-items: flex-start; gap: 0.4rem; padding: 0.18rem 0.2rem; border-radius: 4px; font-size: 0.84rem; cursor: pointer; }
.choix:hover { background: #ececea; }
.choix input { margin: 0.15rem 0 0; }
.pastille { width: 0.62rem; height: 0.62rem; flex: none; margin-top: 0.28rem; border-radius: 50%; }
.liens { display: flex; flex-wrap: wrap; gap: 0.7rem; margin-top: 0.3rem; padding-left: 0.2rem; }
.liens button { padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.76rem; cursor: pointer; }
.liens button:hover { text-decoration: underline; }
.discret { margin: 0; color: #6b6b66; font-size: 0.78rem; }
</style>
