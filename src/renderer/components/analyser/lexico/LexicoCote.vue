<script setup lang="ts">
import { computed } from 'vue'
import type { SelectionLexico } from '../../../../shared/lexico/types'
import type { SectionCriteresLexico } from '../../../composables/corpus/useLexicoCorpus'
import { basculerBrancheTheme, etatCocheTheme } from '../../../../shared/corpus/categories'
import { utiliserSonal } from '../../../composables/sonal'

// Colonne gauche de Lexico : une section repliable par critère,
// avec un résumé du choix visible même section fermée, comme dans Tri et synthèse.
// Le tableau et les occurrences sont dans LexicoPanneau.vue.
const {
  filtresLexico, sectionsOuvertesLexico, sectionsLexico, basculerSectionLexico,
  locuteursLexico, membership, variables, codebook, cas, famillesCas,
} = utiliserSonal()

const libelles: Record<SectionCriteresLexico, string> = {
  entretiens: 'Entretiens',
  themes: 'Thèmes',
  locuteurs: 'Locuteurs',
  variables: 'Variables',
  cas: 'Cas',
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

const entretiens = computed(() => Object.entries(membership.value)
  .map(([id, reference]) => ({ id, nom: reference.titre }))
  .sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id)))
const listeCas = computed(() => Object.values(cas.value)
  .sort((a, b) => (famillesCas.value[a.familleId ?? '']?.nom ?? '').localeCompare(famillesCas.value[b.familleId ?? '']?.nom ?? '', 'fr')
    || a.nom.localeCompare(b.nom, 'fr')))

const nombreCas = computed(() => choisis(filtresLexico.value.cas))
const nombreLocuteurs = computed(() => {
  const filtre = filtresLexico.value.locuteurs
  return choisis(filtre.selection) + Number(filtre.sansIdentiteCommune) + Number(filtre.sansParticipation)
})
const nombreVariables = computed(() => Object.keys(filtresLexico.value.variables).length)

function choisis(selection: SelectionLexico): number {
  return selection.mode === 'choix' ? selection.ids.length : 0
}
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

/** Résumé affiché à droite du titre d'une section : badge mis en avant, ou texte discret. */
function resume(section: SectionCriteresLexico): { texte: string; ton: 'choisi' | 'neutre' } {
  if (section === 'entretiens') {
    const selection = filtresLexico.value.entretiens
    const total = entretiens.value.length
    const retenus = selection.mode === 'choix' ? selection.ids.length : total
    return { texte: `${retenus} / ${total}`, ton: retenus === total ? 'neutre' : 'choisi' }
  }
  if (section === 'themes') {
    const total = codebook.value.length
    const coches = themesChoisis.value.length
    const sansTheme = filtresLexico.value.passagesSansTheme
    if (coches === total) return sansTheme ? { texte: 'tous', ton: 'neutre' } : { texte: 'codés seulement', ton: 'choisi' }
    return { texte: `${coches} / ${total}`, ton: 'choisi' }
  }
  if (section === 'cas') {
    return nombreCas.value ? { texte: pluriel(nombreCas.value, 'choisi'), ton: 'choisi' } : { texte: 'tous', ton: 'neutre' }
  }
  if (section === 'locuteurs') {
    if (filtresLexico.value.locuteurs.selection.mode === 'choix') return { texte: pluriel(nombreLocuteurs.value, 'choisi'), ton: 'choisi' }
    return { texte: filtresLexico.value.inclureEnqueteurs ? 'tous' : 'enquêtés', ton: 'neutre' }
  }
  return nombreVariables.value ? { texte: pluriel(nombreVariables.value, 'filtre'), ton: 'choisi' } : { texte: 'aucune', ton: 'neutre' }
}

function ouverte(section: SectionCriteresLexico): boolean {
  return sectionsOuvertesLexico.value.includes(section)
}

function idsDimension(cle: 'entretiens' | 'themes' | 'cas'): string[] {
  if (cle === 'entretiens') return entretiens.value.map((item) => item.id)
  if (cle === 'themes') return codebook.value.map((item) => item.id)
  return listeCas.value.map((item) => item.id)
}

/** Tous les thèmes sont cochés par défaut : « sans restriction » les coche tous. */
const themesChoisis = computed(() => {
  const selection = filtresLexico.value.themes
  return selection.mode === 'choix' ? selection.ids : codebook.value.map((theme) => theme.id)
})

function etatTheme(id: string) {
  return etatCocheTheme(codebook.value, themesChoisis.value, id)
}

/** Une liste complète redevient « tous les thèmes », pour inclure aussi les thèmes créés ensuite. */
function choixTheme(id: string) {
  const nouveauxIds = basculerBrancheTheme(codebook.value, themesChoisis.value, id)
  const tous = codebook.value.every((theme) => nouveauxIds.includes(theme.id))
  filtresLexico.value = {
    ...filtresLexico.value,
    themes: tous ? { mode: 'sans-restriction' } : { mode: 'choix', ids: nouveauxIds },
  }
}

function choix(cle: 'entretiens' | 'cas', id: string) {
  const courant = filtresLexico.value[cle]
  const ids = courant.mode === 'choix' ? courant.ids : cle === 'entretiens' ? idsDimension(cle) : []
  const nouveauxIds = ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
  filtresLexico.value = {
    ...filtresLexico.value,
    [cle]: cle === 'entretiens' || nouveauxIds.length
      ? { mode: 'choix', ids: nouveauxIds }
      : { mode: 'sans-restriction' },
  }
}

function toutCocher(cle: 'entretiens' | 'themes' | 'cas') {
  if (cle === 'themes') {
    filtresLexico.value = { ...filtresLexico.value, themes: { mode: 'sans-restriction' }, passagesSansTheme: true }
    return
  }
  filtresLexico.value = {
    ...filtresLexico.value,
    [cle]: cle === 'entretiens' ? { mode: 'sans-restriction' } : { mode: 'choix', ids: idsDimension(cle) },
  }
}

function toutDecocher(cle: 'entretiens' | 'themes' | 'cas') {
  if (cle === 'themes') {
    filtresLexico.value = { ...filtresLexico.value, themes: { mode: 'choix', ids: [] }, passagesSansTheme: false }
    return
  }
  filtresLexico.value = {
    ...filtresLexico.value,
    [cle]: cle === 'entretiens' ? { mode: 'choix', ids: [] } : { mode: 'sans-restriction' },
  }
}

function coche(selection: SelectionLexico, id: string) {
  return selection.mode === 'choix' && selection.ids.includes(id)
}

function entretienCoche(id: string) {
  const selection = filtresLexico.value.entretiens
  return selection.mode === 'sans-restriction' || selection.ids.includes(id)
}

function locuteur(id: string) {
  const actuel = filtresLexico.value.locuteurs
  const ids = actuel.selection.mode === 'choix' ? actuel.selection.ids : []
  const nouveauxIds = ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
  const sansChoixSpecial = !actuel.sansIdentiteCommune && !actuel.sansParticipation
  filtresLexico.value = {
    ...filtresLexico.value,
    locuteurs: {
      ...actuel,
      selection: nouveauxIds.length || !sansChoixSpecial
        ? { mode: 'choix', ids: nouveauxIds }
        : { mode: 'sans-restriction' },
    },
  }
}

/** Tout décocher revient à « sans restriction », plutôt qu'à n'analyser aucune parole. */
function selectionSpeciale(cle: 'sansIdentiteCommune' | 'sansParticipation') {
  const actuel = filtresLexico.value.locuteurs
  const nouvelleValeur = !actuel[cle]
  const autreCle = cle === 'sansIdentiteCommune' ? 'sansParticipation' : 'sansIdentiteCommune'
  const ids = actuel.selection.mode === 'choix' ? actuel.selection.ids : []
  filtresLexico.value = { ...filtresLexico.value, locuteurs: {
    ...actuel,
    selection: ids.length || nouvelleValeur || actuel[autreCle]
      ? { mode: 'choix', ids }
      : { mode: 'sans-restriction' },
    [cle]: nouvelleValeur,
  } }
}

function definirLocuteurs(action: 'retirer' | 'tout') {
  filtresLexico.value = {
    ...filtresLexico.value,
    locuteurs: {
      selection: action === 'retirer' ? { mode: 'sans-restriction' } : { mode: 'choix', ids: locuteursLexico.value.map((item) => item.id) },
      sansIdentiteCommune: false,
      sansParticipation: false,
    },
  }
}

function filtreVariable(variableId: string) {
  const variable = variables.value.find((item) => item.id === variableId)
  if (!variable) return null
  return filtresLexico.value.variables[variableId]
    ?? { portee: variable.portee === 'participation' ? 'participation' as const : variable.portee, modaliteIds: [], nonRenseigne: false }
}

function variableCochee(variableId: string, modaliteId: string) {
  return filtresLexico.value.variables[variableId]?.modaliteIds.includes(modaliteId) === true
}

function modalite(variableId: string, modaliteId: string) {
  const actuel = filtreVariable(variableId)
  if (!actuel) return
  const filtres = { ...filtresLexico.value.variables }
  const modaliteIds = actuel.modaliteIds.includes(modaliteId)
    ? actuel.modaliteIds.filter((item) => item !== modaliteId)
    : [...actuel.modaliteIds, modaliteId]
  if (!modaliteIds.length && !actuel.nonRenseigne) delete filtres[variableId]
  else filtres[variableId] = { ...actuel, modaliteIds }
  filtresLexico.value = { ...filtresLexico.value, variables: filtres }
}

function nonRenseigne(variableId: string) {
  const actuel = filtreVariable(variableId)
  if (!actuel) return
  const filtres = { ...filtresLexico.value.variables }
  if (actuel.nonRenseigne && !actuel.modaliteIds.length) delete filtres[variableId]
  else filtres[variableId] = { ...actuel, nonRenseigne: !actuel.nonRenseigne }
  filtresLexico.value = { ...filtresLexico.value, variables: filtres }
}
</script>

<template>
  <div class="criteres cote-lexico" aria-label="Critères Lexico">
    <section v-for="section in sectionsLexico" :key="section" class="section" :class="{ ouverte: ouverte(section) }">
      <button
        class="tete"
        :data-tour="`section-${section}-lexico`"
        :aria-expanded="ouverte(section)"
        @click="basculerSectionLexico(section)"
      >
        <span class="chevron" aria-hidden="true"></span>
        <span class="titre">{{ libelles[section] }}</span>
        <span class="resume" :class="resume(section).ton">{{ resume(section).texte }}</span>
      </button>

      <div v-if="ouverte(section)" class="corps">
        <template v-if="section === 'entretiens'">
          <label v-for="item in entretiens" :key="item.id" class="choix">
            <input type="checkbox" :checked="entretienCoche(item.id)" @change="choix('entretiens', item.id)"> {{ item.nom }}
          </label>
          <div class="liens">
            <button @click="toutCocher('entretiens')">Tout cocher</button>
            <button @click="toutDecocher('entretiens')">Tout décocher</button>
          </div>
        </template>

        <template v-else-if="section === 'themes'">
          <p v-if="!codebook.length" class="discret">Aucun thème dans ce corpus.</p>
          <label v-for="item in themes" :key="item.id" class="choix" :style="{ paddingLeft: `${item.profondeur * 0.9}rem` }">
            <input
              type="checkbox"
              :checked="etatTheme(item.id) === 'coche'"
              :indeterminate="etatTheme(item.id) === 'partiel'"
              @change="choixTheme(item.id)"
            >
            <span class="pastille" :style="{ backgroundColor: item.couleur || '#788596' }"></span>
            <span>{{ item.nom }}</span>
          </label>
          <label v-if="codebook.length" class="choix sans-theme">
            <input
              type="checkbox"
              :checked="filtresLexico.passagesSansTheme"
              @change="filtresLexico = { ...filtresLexico, passagesSansTheme: !filtresLexico.passagesSansTheme }"
            >
            <span>Passages sans thème</span>
          </label>
          <div v-if="codebook.length" class="liens">
            <button @click="toutCocher('themes')">Tout cocher</button>
            <button @click="toutDecocher('themes')">Tout décocher</button>
          </div>
        </template>

        <template v-else-if="section === 'locuteurs'">
          <label class="choix">
            <input
              type="checkbox"
              :checked="filtresLexico.inclureEnqueteurs"
              @change="filtresLexico = { ...filtresLexico, inclureEnqueteurs: !filtresLexico.inclureEnqueteurs }"
            > Inclure les enquêteurs
          </label>
          <template v-if="locuteursLexico.length">
            <p class="sous-titre">Seulement certains locuteurs</p>
            <label v-for="item in locuteursLexico" :key="item.id" class="choix">
              <input type="checkbox" :checked="coche(filtresLexico.locuteurs.selection, item.id)" @change="locuteur(item.id)"> {{ item.nom }}
            </label>
          </template>
          <label class="choix"><input type="checkbox" :checked="filtresLexico.locuteurs.sansIdentiteCommune" @change="selectionSpeciale('sansIdentiteCommune')"> Locuteurs non associés</label>
          <label class="choix"><input type="checkbox" :checked="filtresLexico.locuteurs.sansParticipation" @change="selectionSpeciale('sansParticipation')"> Passages sans locuteur</label>
          <div class="liens">
            <button v-if="locuteursLexico.length" @click="definirLocuteurs('tout')">Tout cocher</button>
            <button v-if="filtresLexico.locuteurs.selection.mode === 'choix'" @click="definirLocuteurs('retirer')">Effacer la sélection</button>
          </div>
        </template>

        <template v-else-if="section === 'variables'">
          <p v-if="!variables.length" class="discret">Aucune variable dans ce corpus.</p>
          <div v-for="variable in variables" :key="variable.id" class="variable">
            <p class="sous-titre">{{ variable.lib }} <small>· {{ variable.portee === 'entretien' ? 'entretien' : 'locuteur' }}</small></p>
            <label v-for="item in variable.modalites" :key="item.id" class="choix">
              <input type="checkbox" :checked="variableCochee(variable.id, item.id)" @change="modalite(variable.id, item.id)"> {{ item.lib }}
            </label>
            <label class="choix"><input type="checkbox" :checked="filtresLexico.variables[variable.id]?.nonRenseigne === true" @change="nonRenseigne(variable.id)"> Non renseigné</label>
          </div>
          <div v-if="nombreVariables" class="liens"><button @click="filtresLexico = { ...filtresLexico, variables: {} }">Effacer la sélection</button></div>
        </template>

        <template v-else>
          <label v-for="item in listeCas" :key="item.id" class="choix">
            <input type="checkbox" :checked="coche(filtresLexico.cas, item.id)" @change="choix('cas', item.id)">
            <span><small v-if="item.familleId" class="famille">{{ famillesCas[item.familleId]?.nom }} · </small>{{ item.nom }}</span>
          </label>
          <div class="liens">
            <button @click="toutCocher('cas')">Tout cocher</button>
            <button @click="toutDecocher('cas')">Tout décocher</button>
          </div>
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
.resume.choisi { padding: 0.08rem 0.5rem; border-radius: 10px; background: #dbe8fb; color: #1d4f91; font-weight: 600; }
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
.famille { color: #6b6b66; }
.liens { display: flex; flex-wrap: wrap; gap: 0.7rem; margin-top: 0.3rem; padding-left: 0.2rem; }
.liens button { padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.76rem; cursor: pointer; }
.liens button:hover { text-decoration: underline; }
.sous-titre { margin: 0.45rem 0 0.1rem; color: #444; font-size: 0.78rem; font-weight: 600; }
.sous-titre small { color: #777; font-weight: 400; }
.variable + .variable { margin-top: 0.2rem; }
.discret { margin: 0 0 0.2rem; color: #6b6b66; font-size: 0.78rem; }
.sans-theme { margin-top: 0.2rem; padding-top: 0.35rem; border-top: 1px solid #e3e3df; border-radius: 0; font-style: italic; }
</style>
