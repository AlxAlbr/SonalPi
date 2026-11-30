<script setup lang="ts">
import { computed } from 'vue'
import type { SelectionSynthese } from '../../../../shared/synthese/types'
import type { SectionCriteresSynthese } from '../../../composables/corpus/useSyntheseCorpus'
import { utiliserSonal } from '../../../composables/sonal'

// Panneau gauche de la synthèse : une section repliable par critère,
// avec un résumé du choix visible même section fermée.
// Les résultats et l'export sont dans SynthesePanneau.vue.
const {
  filtresSynthese, sectionsOuvertesSynthese, sectionsSynthese, basculerSectionSynthese,
  locuteursSynthese, membership, variables, codebook, cas,
} = utiliserSonal()

const libelles: Record<SectionCriteresSynthese, string> = {
  themes: 'Thèmes',
  cas: 'Cas',
  entretiens: 'Entretiens',
  locuteurs: 'Locuteurs',
  variables: 'Variables',
}

/** Thèmes dans l'ordre du codebook, avec leur niveau pour afficher l'arborescence. */
const themes = computed(() => codebook.value.map((theme) => ({
  ...theme,
  profondeur: profondeurTheme(theme.id),
})))

function profondeurTheme(id: string): number {
  let profondeur = 0
  let parent = codebook.value.find((theme) => theme.id === id)?.parent ?? null
  const vus = new Set<string>()
  while (parent && !vus.has(parent)) {
    vus.add(parent)
    profondeur++
    parent = codebook.value.find((theme) => theme.id === parent)?.parent ?? null
  }
  return profondeur
}

const nombreEntretiens = computed(() => Object.keys(membership.value).length)
const nombreThemes = computed(() => choisis(filtresSynthese.value.themes))
const nombreCas = computed(() => choisis(filtresSynthese.value.cas))
const nombreLocuteurs = computed(() => {
  const filtre = filtresSynthese.value.locuteurs
  return choisis(filtre.selection) + Number(filtre.sansIdentiteCommune) + Number(filtre.sansParticipation)
})
const nombreVariables = computed(() => Object.keys(filtresSynthese.value.variables).length)

function choisis(selection: SelectionSynthese): number {
  return selection.mode === 'choix' ? selection.ids.length : 0
}

/** Résumé affiché à droite du titre d'une section : badge mis en avant, ou texte discret. */
function resume(section: SectionCriteresSynthese): { texte: string; ton: 'requis' | 'choisi' | 'neutre' } {
  if (section === 'themes') {
    if (nombreThemes.value) return { texte: `${nombreThemes.value} choisi${nombreThemes.value > 1 ? 's' : ''}`, ton: 'choisi' }
    return nombreCas.value ? { texte: 'aucun', ton: 'neutre' } : { texte: 'requis', ton: 'requis' }
  }
  if (section === 'cas') {
    return nombreCas.value ? { texte: `${nombreCas.value} choisi${nombreCas.value > 1 ? 's' : ''}`, ton: 'choisi' } : { texte: 'aucun', ton: 'neutre' }
  }
  if (section === 'entretiens') {
    const selection = filtresSynthese.value.entretiens
    const retenus = selection.mode === 'choix' ? selection.ids.length : nombreEntretiens.value
    return retenus === nombreEntretiens.value
      ? { texte: `tous (${nombreEntretiens.value})`, ton: 'neutre' }
      : { texte: `${retenus} sur ${nombreEntretiens.value}`, ton: 'choisi' }
  }
  if (section === 'locuteurs') {
    if (nombreLocuteurs.value) return { texte: `${nombreLocuteurs.value} choisi${nombreLocuteurs.value > 1 ? 's' : ''}`, ton: 'choisi' }
    return { texte: filtresSynthese.value.inclureEnqueteurs ? 'tous' : 'enquêtés', ton: 'neutre' }
  }
  return nombreVariables.value ? { texte: `${nombreVariables.value} filtre${nombreVariables.value > 1 ? 's' : ''}`, ton: 'choisi' } : { texte: 'aucune', ton: 'neutre' }
}

function ouverte(section: SectionCriteresSynthese): boolean {
  return sectionsOuvertesSynthese.value.includes(section)
}

function idsDimension(cle: 'entretiens' | 'themes' | 'cas'): string[] {
  if (cle === 'entretiens') return Object.keys(membership.value)
  if (cle === 'themes') return codebook.value.map((item) => item.id)
  return Object.keys(cas.value)
}

/** Le thème et tous ses sous-thèmes, à toute profondeur. */
function branche(id: string): string[] {
  const ids = [id]
  for (let i = 0; i < ids.length; i++) {
    for (const theme of codebook.value) {
      if (theme.parent === ids[i] && !ids.includes(theme.id)) ids.push(theme.id)
    }
  }
  return ids
}

/** État de la case d'un thème : une branche cochée en partie s'affiche avec un tiret. */
function etatTheme(id: string): 'coche' | 'partiel' | 'vide' {
  const selection = filtresSynthese.value.themes
  const ids = branche(id)
  const cochees = selection.mode === 'choix' ? ids.filter((item) => selection.ids.includes(item)).length : 0
  return cochees === 0 ? 'vide' : cochees === ids.length ? 'coche' : 'partiel'
}

/** Cocher un thème coche aussi ses sous-thèmes ; le décocher les décoche aussi. */
function choixTheme(id: string) {
  const selection = filtresSynthese.value.themes
  const actuels = selection.mode === 'choix' ? selection.ids : []
  const ids = branche(id)
  const nouveauxIds = etatTheme(id) === 'coche'
    ? actuels.filter((item) => !ids.includes(item))
    : [...actuels, ...ids.filter((item) => !actuels.includes(item))]
  filtresSynthese.value = {
    ...filtresSynthese.value,
    themes: nouveauxIds.length ? { mode: 'choix', ids: nouveauxIds } : { mode: 'sans-restriction' },
  }
}

function choix(cle: 'entretiens' | 'themes' | 'cas', id: string) {
  const courant = filtresSynthese.value[cle]
  const ids = courant.mode === 'choix' ? courant.ids : cle === 'entretiens' ? idsDimension(cle) : []
  const nouveauxIds = ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
  filtresSynthese.value = {
    ...filtresSynthese.value,
    [cle]: cle === 'entretiens' || nouveauxIds.length
      ? { mode: 'choix', ids: nouveauxIds }
      : { mode: 'sans-restriction' },
  }
}

function toutCocher(cle: 'entretiens' | 'themes' | 'cas') {
  filtresSynthese.value = { ...filtresSynthese.value, [cle]: { mode: 'choix', ids: idsDimension(cle) } }
}

function toutDecocher(cle: 'entretiens' | 'themes' | 'cas') {
  filtresSynthese.value = {
    ...filtresSynthese.value,
    [cle]: cle === 'entretiens' ? { mode: 'choix', ids: [] } : { mode: 'sans-restriction' },
  }
}

function coche(selection: SelectionSynthese, id: string) {
  return selection.mode === 'choix' && selection.ids.includes(id)
}

function entretienCoche(id: string) {
  const selection = filtresSynthese.value.entretiens
  return selection.mode === 'sans-restriction' || selection.ids.includes(id)
}

function locuteur(id: string) {
  const actuel = filtresSynthese.value.locuteurs
  const ids = actuel.selection.mode === 'choix' ? actuel.selection.ids : []
  const nouveauxIds = ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
  const sansChoixSpecial = !actuel.sansIdentiteCommune && !actuel.sansParticipation
  filtresSynthese.value = {
    ...filtresSynthese.value,
    locuteurs: {
      ...actuel,
      selection: nouveauxIds.length || !sansChoixSpecial
        ? { mode: 'choix', ids: nouveauxIds }
        : { mode: 'sans-restriction' },
    },
  }
}

function selectionSpeciale(cle: 'sansIdentiteCommune' | 'sansParticipation') {
  const actuel = filtresSynthese.value.locuteurs
  const nouvelleValeur = !actuel[cle]
  const autreCle = cle === 'sansIdentiteCommune' ? 'sansParticipation' : 'sansIdentiteCommune'
  const ids = actuel.selection.mode === 'choix' ? actuel.selection.ids : []
  filtresSynthese.value = { ...filtresSynthese.value, locuteurs: {
    ...actuel,
    selection: ids.length || nouvelleValeur || actuel[autreCle]
      ? { mode: 'choix', ids }
      : { mode: 'sans-restriction' },
    [cle]: nouvelleValeur,
  } }
}

function effacerLocuteurs() {
  filtresSynthese.value = {
    ...filtresSynthese.value,
    locuteurs: { selection: { mode: 'sans-restriction' }, sansIdentiteCommune: false, sansParticipation: false },
  }
}

function variableCochee(variableId: string, modaliteId: string) {
  return filtresSynthese.value.variables[variableId]?.modaliteIds.includes(modaliteId) === true
}

function filtreVariable(variableId: string) {
  const variable = variables.value.find((item) => item.id === variableId)
  if (!variable) return null
  return filtresSynthese.value.variables[variableId]
    ?? { portee: variable.portee === 'participation' ? 'participation' as const : variable.portee, modaliteIds: [], nonRenseigne: false }
}

function modalite(variableId: string, modaliteId: string) {
  const actuel = filtreVariable(variableId)
  if (!actuel) return
  const filtres = { ...filtresSynthese.value.variables }
  const modaliteIds = actuel.modaliteIds.includes(modaliteId)
    ? actuel.modaliteIds.filter((item) => item !== modaliteId)
    : [...actuel.modaliteIds, modaliteId]
  if (!modaliteIds.length && !actuel.nonRenseigne) delete filtres[variableId]
  else filtres[variableId] = { ...actuel, modaliteIds }
  filtresSynthese.value = { ...filtresSynthese.value, variables: filtres }
}

function nonRenseigne(variableId: string) {
  const actuel = filtreVariable(variableId)
  if (!actuel) return
  const filtres = { ...filtresSynthese.value.variables }
  if (actuel.nonRenseigne && !actuel.modaliteIds.length) delete filtres[variableId]
  else filtres[variableId] = { ...actuel, nonRenseigne: !actuel.nonRenseigne }
  filtresSynthese.value = { ...filtresSynthese.value, variables: filtres }
}
</script>

<template>
  <div class="criteres" aria-label="Critères de synthèse">
    <section v-for="section in sectionsSynthese" :key="section" class="section" :class="{ ouverte: ouverte(section) }">
      <button
        class="tete"
        :data-tour="`section-${section}-synthese`"
        :aria-expanded="ouverte(section)"
        @click="basculerSectionSynthese(section)"
      >
        <span class="chevron" aria-hidden="true"></span>
        <span class="titre">{{ libelles[section] }}</span>
        <span class="resume" :class="resume(section).ton">{{ resume(section).texte }}</span>
      </button>

      <div v-if="ouverte(section)" class="corps">
        <template v-if="section === 'themes'">
          <p v-if="!codebook.length" class="discret">Aucun thème dans ce corpus.</p>
          <label v-for="item in themes" :key="item.id" class="choix" :data-tour="`theme-synthese-${item.id}`" :style="{ paddingLeft: `${item.profondeur * 0.9}rem` }">
            <input
              type="checkbox"
              :checked="etatTheme(item.id) === 'coche'"
              :indeterminate="etatTheme(item.id) === 'partiel'"
              @change="choixTheme(item.id)"
            >
            <span class="pastille" :style="{ backgroundColor: item.couleur || '#788596' }"></span>
            <span>{{ item.nom }}</span>
          </label>
          <fieldset v-if="nombreThemes > 1" class="correspondance">
            <legend>Garder les passages</legend>
            <label class="choix"><input v-model="filtresSynthese.correspondanceThemes" type="radio" value="au-moins-un"> avec au moins un de ces thèmes</label>
            <label class="choix"><input v-model="filtresSynthese.correspondanceThemes" type="radio" value="tous-au-meme-endroit"> où tous ces thèmes se croisent</label>
          </fieldset>
          <div v-if="codebook.length" class="liens">
            <button @click="toutCocher('themes')">Tout cocher</button>
            <button data-tour="vider-themes-synthese" @click="toutDecocher('themes')">Tout décocher</button>
          </div>
        </template>

        <template v-else-if="section === 'cas'">
          <label v-for="item in Object.values(cas)" :key="item.id" class="choix">
            <input type="checkbox" :checked="coche(filtresSynthese.cas, item.id)" @change="choix('cas', item.id)"> {{ item.nom }}
          </label>
          <div class="liens">
            <button @click="toutCocher('cas')">Tout cocher</button>
            <button @click="toutDecocher('cas')">Tout décocher</button>
          </div>
        </template>

        <template v-else-if="section === 'entretiens'">
          <label v-for="(item, id) in membership" :key="id" class="choix">
            <input type="checkbox" :checked="entretienCoche(id)" @change="choix('entretiens', id)"> {{ item.titre }}
          </label>
          <div class="liens">
            <button data-tour="tous-entretiens-synthese" @click="toutCocher('entretiens')">Tout cocher</button>
            <button @click="toutDecocher('entretiens')">Tout décocher</button>
          </div>
        </template>

        <template v-else-if="section === 'locuteurs'">
          <label class="choix">
            <input
              type="checkbox"
              :checked="filtresSynthese.inclureEnqueteurs"
              @change="filtresSynthese = { ...filtresSynthese, inclureEnqueteurs: !filtresSynthese.inclureEnqueteurs }"
            > Inclure les enquêteurs
          </label>
          <template v-if="locuteursSynthese.length">
            <p class="sous-titre">Seulement certains locuteurs</p>
            <label v-for="item in locuteursSynthese" :key="item.id" class="choix">
              <input type="checkbox" :checked="coche(filtresSynthese.locuteurs.selection, item.id)" @change="locuteur(item.id)"> {{ item.nom }}
            </label>
          </template>
          <label class="choix"><input type="checkbox" :checked="filtresSynthese.locuteurs.sansIdentiteCommune" @change="selectionSpeciale('sansIdentiteCommune')"> Locuteurs non associés</label>
          <label class="choix"><input type="checkbox" :checked="filtresSynthese.locuteurs.sansParticipation" @change="selectionSpeciale('sansParticipation')"> Passages sans locuteur</label>
          <div v-if="nombreLocuteurs" class="liens"><button @click="effacerLocuteurs">Effacer la sélection</button></div>
        </template>

        <template v-else>
          <p v-if="!variables.length" class="discret">Aucune variable dans ce corpus.</p>
          <div v-for="variable in variables" :key="variable.id" class="variable">
            <p class="sous-titre">{{ variable.lib }} <small>· {{ variable.portee === 'entretien' ? 'entretien' : 'locuteur' }}</small></p>
            <label v-for="item in variable.modalites" :key="item.id" class="choix">
              <input type="checkbox" :checked="variableCochee(variable.id, item.id)" @change="modalite(variable.id, item.id)"> {{ item.lib }}
            </label>
            <label class="choix"><input type="checkbox" :checked="filtresSynthese.variables[variable.id]?.nonRenseigne === true" @change="nonRenseigne(variable.id)"> Non renseigné</label>
          </div>
          <div v-if="nombreVariables" class="liens"><button @click="filtresSynthese = { ...filtresSynthese, variables: {} }">Effacer la sélection</button></div>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.criteres {
  min-width: 0;
  padding: 0.3rem 0.6rem;
  background: #f7f7f5;
  border-radius: 8px;
}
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
.resume.requis, .resume.choisi { padding: 0.08rem 0.5rem; border-radius: 10px; font-weight: 600; }
.resume.requis { background: #fbe7b4; color: #7a5200; }
.resume.choisi { background: #dbe8fb; color: #1d4f91; }
.corps { display: grid; gap: 0.1rem; padding: 0 0 0.65rem 0.2rem; }
.choix {
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
  padding: 0.18rem 0.2rem;
  border-radius: 4px;
  font-size: 0.84rem;
  cursor: pointer;
}
.choix:hover { background: #ececea; }
.choix input { margin: 0.15rem 0 0; }
.pastille { width: 0.62rem; height: 0.62rem; flex: none; margin-top: 0.28rem; border-radius: 50%; }
.correspondance { margin: 0.4rem 0 0; padding: 0.3rem 0.4rem; border: 1px solid #deded9; border-radius: 6px; }
.correspondance legend { padding: 0 0.2rem; color: #555; font-size: 0.76rem; }
.liens { display: flex; flex-wrap: wrap; gap: 0.7rem; margin-top: 0.3rem; padding-left: 0.2rem; }
.liens button { padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.76rem; cursor: pointer; }
.liens button:hover { text-decoration: underline; }
.sous-titre { margin: 0.45rem 0 0.1rem; color: #444; font-size: 0.78rem; font-weight: 600; }
.sous-titre small { color: #777; font-weight: 400; }
.variable + .variable { margin-top: 0.2rem; }
.discret { margin: 0; color: #6b6b66; font-size: 0.8rem; }
</style>
