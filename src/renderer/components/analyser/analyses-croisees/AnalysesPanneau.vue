<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { exporterAnalyseCroisee } from '../../../../shared/analysesCroisees/export'
import type { Categorie } from '../../../../shared/format'
import type { CelluleAnalyseCroisee } from '../../../../shared/analysesCroisees/types'
import { utiliserSonal } from '../../../composables/sonal'
import DetailCelluleAnalyse from './DetailCelluleAnalyse.vue'
import MatriceThemesMateriaux, { type ColonneMatrice } from './MatriceThemesMateriaux.vue'
import { triSuivant, type TriColonne } from '../triColonnes'
import BoutonInfo from '../../app/BoutonInfo.vue'
import ProgressionCalcul from '../ProgressionCalcul.vue'

// Panneau principal des analyses croisées : la matrice au centre, les passages de la case choisie à droite.
// La sélection est dans AnalysesCote.vue ; la matrice se met à jour seule quand elle change.
const {
  vue, sousEspaceAnalyse,
  analysesCroiseesOuvertes, chargementAnalysesCroisees, progressionAnalysesCroisees,
  mesureAnalyseCroisee,
  afficherEntretiensSansResultatAnalyse, modeTexteAnalyseCroisee,
  resultatAnalyseCroisee, cellulesAnalyseCroisee, diagnosticsAnalyseCroisee, selectionAppliquee,
  resultatPerimeAnalyseCroisee, calculeLeAnalyseCroisee, celluleSelectionneeAnalyseCroisee,
  passagesCelluleAnalyseCroisee, cellulesNonVidesAnalyseCroisee,
  calculAnalyseCroiseePossible, exportAnalyseCroiseePossible,
  actualiserAnalyseCroisee, selectionnerCelluleAnalyseCroisee,
  ouvrirPassageAnalyseCroisee, envoyerCelluleVersSynthese,
  selectionCelluleAnalyseCroisee, membership, codebook,
} = utiliserSonal()

/** Le mode de lecture du tableau reste replié derrière l'icône info. */
const aideOuverte = ref(false)
const afficherThemesSansResultat = ref(true)
/** Tri choisi dans les en-têtes ; null pour l'ordre du corpus. */
const tri = ref<TriColonne<ColonneMatrice> | null>(null)
const rechercheThemes = ref('')
const menuOuvert = ref<'options' | 'export' | null>(null)
const messageExport = ref('')

// Calcul automatique, seulement quand l'onglet est à l'écran :
// un court délai regroupe plusieurs cases cochées à la suite.
const actif = computed(() => vue.value === 'analyser' && sousEspaceAnalyse.value === 'analyses-croisees')
let minuterie: ReturnType<typeof setTimeout> | undefined
watch([actif, calculAnalyseCroiseePossible, resultatPerimeAnalyseCroisee, calculeLeAnalyseCroisee], () => {
  clearTimeout(minuterie)
  if (!actif.value || !calculAnalyseCroiseePossible.value) return
  if (calculeLeAnalyseCroisee.value && !resultatPerimeAnalyseCroisee.value) return
  minuterie = setTimeout(() => { void actualiserAnalyseCroisee() }, 250)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(minuterie))

const normaliser = (texte: string) => texte.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr')
const rechercheThemesNormalisee = computed(() => normaliser(rechercheThemes.value.trim()))
const idsThemesAppliques = computed(() => selectionAppliquee.value?.themes ?? [])
const idsEntretiensAppliques = computed(() => selectionAppliquee.value?.entretiens ?? [])
/** Tri appliqué : si l'entretien qui servait au tri n'est plus affiché, les thèmes reprennent l'ordre du corpus. */
const triApplique = computed(() => {
  const colonne = tri.value?.colonne
  if (!colonne?.startsWith('entretien:')) return tri.value
  return entretiensAffiches.value.some(({ id }) => colonne === `entretien:${id}`) ? tri.value : null
})
/** Valeur d'un thème dans la colonne triée ; null si elle est indisponible. */
function valeurTriee(themeId: string, colonne: ColonneMatrice): number | null {
  const mesure = mesureAnalyseCroisee.value
  if (colonne === 'total') return resultatAnalyseCroisee.value?.totaux.lignes[themeId]?.[mesure] ?? null
  const cellule = cellulesAnalyseCroisee.value.find((item) => item.themeId === themeId && colonne === `entretien:${item.entretienId}`)
  return cellule?.[mesure] ?? null
}
const themesAffiches = computed(() => idsThemesAppliques.value
  .map((id) => codebook.value.find((item) => item.id === id))
  .filter((item): item is Categorie => Boolean(item))
  .filter((item) => afficherThemesSansResultat.value
    || cellulesAnalyseCroisee.value.some((cellule) => cellule.themeId === item.id && cellule.passages > 0))
  .filter((item) => !rechercheThemesNormalisee.value || normaliser(item.nom).includes(rechercheThemesNormalisee.value))
  .sort((a, b) => {
    // Sans tri, la liste est déjà dans l'ordre du corpus.
    if (!triApplique.value) return 0
    const { colonne, sens } = triApplique.value
    const parNom = a.nom.localeCompare(b.nom, 'fr')
    if (colonne === 'theme') return parNom * sens
    const valeurA = valeurTriee(a.id, colonne)
    const valeurB = valeurTriee(b.id, colonne)
    // Comme dans un tableur, les cases sans valeur restent en bas dans les deux sens.
    if (valeurA === null || valeurB === null) return Number(valeurA === null) - Number(valeurB === null) || parNom
    return (valeurA - valeurB) * sens || parNom
  }))
const entretiensAffiches = computed(() => idsEntretiensAppliques.value
  .filter((id) => afficherEntretiensSansResultatAnalyse.value
    || resultatAnalyseCroisee.value?.sourcesIndisponibles.includes(id)
    || cellulesAnalyseCroisee.value.some((item) => item.entretienId === id && item.passages > 0))
  .map((id) => ({ id, titre: membership.value[id]?.titre ?? id })))
const themeDetail = computed(() => codebook.value.find((item) => item.id === celluleSelectionneeAnalyseCroisee.value?.themeId)?.nom ?? '')
const entretienDetail = computed(() => {
  const id = celluleSelectionneeAnalyseCroisee.value?.entretienId
  return id ? membership.value[id]?.titre ?? id : ''
})
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

function selectionnerCellule(cellule: CelluleAnalyseCroisee): void {
  selectionnerCelluleAnalyseCroisee(cellule)
}
function fermerDetail(): void {
  selectionCelluleAnalyseCroisee.value = null
}

// Menus « Options » et « Exporter » : un clic ailleurs ou Échap les referme.
const ancreMenus = ref<HTMLElement | null>(null)
function fermerSiDehors(evenement: PointerEvent) {
  if (menuOuvert.value && !ancreMenus.value?.contains(evenement.target as Node)) menuOuvert.value = null
}
/** Échap ferme d'abord un menu ouvert, puis les passages affichés, sans quitter l'espace. */
function touche(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !analysesCroiseesOuvertes.value) return
  if (menuOuvert.value) menuOuvert.value = null
  else if (selectionCelluleAnalyseCroisee.value) fermerDetail()
}
onMounted(() => {
  document.addEventListener('pointerdown', fermerSiDehors)
  window.addEventListener('keydown', touche)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', fermerSiDehors)
  window.removeEventListener('keydown', touche)
})
function basculerMenu(menu: 'options' | 'export') {
  menuOuvert.value = menuOuvert.value === menu ? null : menu
}
function retablirOptions() {
  afficherThemesSansResultat.value = true
  afficherEntretiensSansResultatAnalyse.value = true
  tri.value = null
  modeTexteAnalyseCroisee.value = 'pseudonymise'
}

async function exporter(format: 'csv' | 'tsv', disposition: 'large' | 'long'): Promise<void> {
  menuOuvert.value = null
  if (!exportAnalyseCroiseePossible.value || !resultatAnalyseCroisee.value || !calculeLeAnalyseCroisee.value) return
  messageExport.value = ''
  const contenu = exporterAnalyseCroisee({
    format,
    disposition,
    mesure: mesureAnalyseCroisee.value,
    date: calculeLeAnalyseCroisee.value,
    themes: idsThemesAppliques.value.map((id) => ({ id, nom: codebook.value.find((item) => item.id === id)?.nom ?? id })),
    entretiens: idsEntretiensAppliques.value.map((id) => ({ id, nom: membership.value[id]?.titre ?? id })),
    cellules: cellulesAnalyseCroisee.value,
    sourcesIndisponibles: resultatAnalyseCroisee.value.sourcesIndisponibles,
    diagnostics: diagnosticsAnalyseCroisee.value,
    totaux: resultatAnalyseCroisee.value.totaux,
  })
  try {
    const resultat = await window.sonal.corpus.analysesCroiseesExporter({
      nom: `analyses-croisees-${new Date().toISOString().slice(0, 10)}-${disposition}.${format}`,
      contenu,
      format,
    })
    if (!resultat.annule) messageExport.value = `Analyse exportée : ${resultat.chemin ?? 'destination choisie'}`
  } catch (erreur) {
    messageExport.value = erreur instanceof Error ? erreur.message : String(erreur)
  }
}
</script>

<template>
  <div class="panneau-analyses" aria-label="Analyses croisées">
    <section class="matrice-analyse" aria-label="Matrice" data-tour="resultats-analyse">
      <label class="mesure">
        <span>Valeur affichée</span>
        <select v-model="mesureAnalyseCroisee" data-tour="mesure-analyse">
          <option value="passages">Passages</option>
          <option value="volume">Volume</option>
          <option value="couverture">Couverture</option>
        </select>
      </label>
      <input v-model="rechercheThemes" class="recherche" type="search" placeholder="Rechercher un thème" aria-label="Rechercher un thème">

      <div ref="ancreMenus" class="bilan">
        <p role="status">
          <strong>{{ pluriel(themesAffiches.length, 'thème') }}</strong>
          · {{ pluriel(entretiensAffiches.length, 'entretien') }}
          <template v-if="calculeLeAnalyseCroisee"> · {{ cellulesNonVidesAnalyseCroisee }} case{{ cellulesNonVidesAnalyseCroisee > 1 ? 's' : '' }} non vide{{ cellulesNonVidesAnalyseCroisee > 1 ? 's' : '' }}</template>
          <span v-if="chargementAnalysesCroisees || resultatPerimeAnalyseCroisee" class="calcul">Mise à jour…</span>
        </p>
        <button class="icone" :class="{ actif: menuOuvert === 'options' }" :aria-expanded="menuOuvert === 'options'" @click="basculerMenu('options')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9m4 0h3M4 17h3m4 0h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
          Options
        </button>
        <button class="icone" :class="{ actif: menuOuvert === 'export' }" :aria-expanded="menuOuvert === 'export'" @click="basculerMenu('export')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg>
          Exporter
        </button>
        <div v-if="menuOuvert === 'options'" class="menu options" role="dialog" aria-label="Options d’affichage">
          <fieldset>
            <legend>Lignes et colonnes</legend>
            <label class="choix"><input v-model="afficherThemesSansResultat" type="checkbox"> Afficher les thèmes sans résultat</label>
            <label class="choix"><input v-model="afficherEntretiensSansResultatAnalyse" type="checkbox"> Afficher les entretiens sans résultat</label>
            <button class="lien" :disabled="!triApplique" @click="tri = null">Remettre les thèmes dans l’ordre du corpus</button>
          </fieldset>
          <fieldset>
            <legend>Texte des passages</legend>
            <label class="choix"><input v-model="modeTexteAnalyseCroisee" type="radio" value="pseudonymise"> Pseudonymisé</label>
            <label class="choix"><input v-model="modeTexteAnalyseCroisee" type="radio" value="original"> Original, peut contenir des identités</label>
          </fieldset>
          <button class="lien" @click="retablirOptions">Rétablir les réglages par défaut</button>
        </div>
        <div v-else-if="menuOuvert === 'export'" class="menu menu-export" role="menu">
          <p v-if="!exportAnalyseCroiseePossible" class="discret">L’export sera possible une fois la matrice à jour.</p>
          <button role="menuitem" :disabled="!exportAnalyseCroiseePossible" @click="exporter('csv', 'large')">Matrice CSV (tableur)</button>
          <button role="menuitem" :disabled="!exportAnalyseCroiseePossible" @click="exporter('tsv', 'large')">Matrice TSV (texte tabulé)</button>
          <button role="menuitem" :disabled="!exportAnalyseCroiseePossible" @click="exporter('csv', 'long')">Une ligne par case, CSV</button>
          <button role="menuitem" :disabled="!exportAnalyseCroiseePossible" @click="exporter('tsv', 'long')">Une ligne par case, TSV</button>
        </div>
      </div>

      <div v-if="messageExport" class="etat" role="status">{{ messageExport }}</div>
      <details v-if="diagnosticsAnalyseCroisee.length" class="etat avertissement">
        <summary>Résultat incomplet ({{ diagnosticsAnalyseCroisee.length }})</summary>
        <ul><li v-for="(item, index) in diagnosticsAnalyseCroisee" :key="index"><strong>{{ item.titre }}</strong> : {{ item.message }}</li></ul>
      </details>
      <ProgressionCalcul
        v-if="chargementAnalysesCroisees"
        class="progression"
        libelle="Lecture des entretiens"
        :faits="progressionAnalysesCroisees.faits"
        :total="progressionAnalysesCroisees.faits < progressionAnalysesCroisees.total ? progressionAnalysesCroisees.total : 0"
      />

      <main class="resultats" :class="{ attente: chargementAnalysesCroisees || resultatPerimeAnalyseCroisee }">
        <p v-if="!calculAnalyseCroiseePossible" class="vide">Cochez au moins un thème et un entretien pour construire la matrice.</p>
        <p v-else-if="!calculeLeAnalyseCroisee" class="vide">Construction de la matrice…</p>
        <MatriceThemesMateriaux
          v-else-if="resultatAnalyseCroisee"
          :themes="themesAffiches"
          :entretiens="entretiensAffiches"
          :cellules="cellulesAnalyseCroisee"
          :mesure="mesureAnalyseCroisee"
          :indisponibles="resultatAnalyseCroisee.sourcesIndisponibles"
          :totaux="resultatAnalyseCroisee.totaux"
          :selection="selectionCelluleAnalyseCroisee"
          :tri="triApplique"
          @trier="tri = triSuivant(triApplique, $event)"
          @selectionner="selectionnerCellule"
        />
      </main>
      <div class="pied">
        <BoutonInfo v-model="aideOuverte" libelle="Comment lire ce tableau" />
        <span>Comment lire ce tableau</span>
      </div>
      <div v-if="aideOuverte" class="gabarit-aide aide-analyse">
        <p>Le tableau croise les thèmes choisis (en lignes) avec les entretiens choisis (en colonnes). Cliquez sur une case pour lire les passages qui y contribuent, ou sur un en-tête pour trier les thèmes.</p>
        <p><strong>Passages</strong> : nombre de passages codés avec le thème. <strong>Volume</strong> : nombre de caractères de ces passages. <strong>Couverture</strong> : part du texte de l’entretien couverte par le thème.</p>
        <p>Un passage portant plusieurs thèmes compte dans chacune de leurs lignes. Les valeurs des thèmes ne sont donc pas toujours additionnables.</p>
      </div>
    </section>

    <DetailCelluleAnalyse
      v-if="celluleSelectionneeAnalyseCroisee"
      class="volet"
      :cellule="celluleSelectionneeAnalyseCroisee"
      :theme="themeDetail"
      :entretien="entretienDetail"
      :passages="passagesCelluleAnalyseCroisee"
      :perime="resultatPerimeAnalyseCroisee"
      @fermer="fermerDetail"
      @ouvrir="ouvrirPassageAnalyseCroisee"
      @synthese="envoyerCelluleVersSynthese"
    />
    <aside v-else class="volet invitation" aria-label="Passages">
      <h3>Passages</h3>
      <div>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 4 12 7-5.2 1.3L10 18z" /></svg>
        <p>Cliquez sur une case du tableau pour lire les passages qui y contribuent.</p>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.panneau-analyses {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(210px, 30%);
  gap: 0.75rem;
  min-height: 0;
  height: 100%;
}
.matrice-analyse, .volet {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  padding: 0.75rem 0.9rem 0.5rem;
  box-sizing: border-box;
  background: #fbfbfa;
  border: 1px solid #ececea;
  border-radius: 8px;
  overflow: hidden;
}
.mesure { display: grid; gap: 0.3rem; color: #555; font-size: 0.8rem; }
select, .recherche {
  box-sizing: border-box;
  padding: 0.35rem 0.5rem;
  border: 1px solid #cfd3da;
  border-radius: 6px;
  background: #fff;
  font: inherit;
  font-size: 0.84rem;
}
.mesure select, .recherche { width: 100%; }
.recherche { margin-top: 0.5rem; }
.bilan { position: relative; display: flex; align-items: center; gap: 0.4rem; margin-top: 0.55rem; }
.bilan p { flex: 1; margin: 0; font-size: 0.84rem; }
.bilan .calcul { margin-left: 0.3rem; color: #6b6b66; font-size: 0.76rem; font-style: italic; }
.icone {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  height: 1.8rem;
  padding: 0 0.65rem;
  border: 1px solid #cfd3da;
  border-radius: 6px;
  background: #fff;
  color: #333;
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}
.icone.actif { background: #dbe8fb; border-color: #9db8e0; color: #1d4f91; }
.icone svg { width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.menu {
  position: absolute;
  top: calc(100% + 0.3rem);
  right: 0;
  z-index: 5;
  width: min(19rem, 90vw);
  padding: 0.7rem 0.8rem;
  border: 1px solid #d8dbe1;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
  font-size: 0.82rem;
}
.options { display: grid; gap: 0.55rem; }
.options fieldset { display: grid; gap: 0.25rem; margin: 0; padding: 0 0 0.55rem; border: 0; border-bottom: 1px solid #ececea; }
.options legend { margin-bottom: 0.25rem; padding: 0; color: #333; font-weight: 600; }
.options .choix { display: flex; align-items: flex-start; gap: 0.4rem; cursor: pointer; }
.options .choix input { margin: 0.15rem 0 0; }
.menu-export { display: grid; gap: 0.35rem; width: 16rem; }
.menu-export button { padding: 0.35rem 0.5rem; border: 0; border-radius: 5px; background: none; font: inherit; text-align: left; cursor: pointer; }
.menu-export button:hover:not(:disabled) { background: #f0f3f8; }
.menu-export button:disabled { color: #999; cursor: default; }
.lien { justify-self: start; padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.76rem; cursor: pointer; }
.lien:hover:not(:disabled) { text-decoration: underline; }
.lien:disabled { color: #999; cursor: default; }
.discret { margin: 0 0 0.2rem; color: #6b6b66; font-size: 0.78rem; }
.etat { margin: 0.55rem 0 0; padding: 0.4rem 0.65rem; border-radius: 6px; background: #edf5ff; font-size: 0.8rem; overflow-wrap: anywhere; }
.avertissement { background: #fff2d9; }
.etat ul { margin: 0.3rem 0 0; padding-left: 1.1rem; max-height: 7rem; overflow: auto; }
.progression { margin-top: 0.6rem; }
.resultats { flex: 1; min-height: 0; display: flex; flex-direction: column; margin-top: 0.6rem; overflow: hidden; }
.resultats.attente { opacity: 0.55; transition: opacity 0.1s; }
.vide { color: #6b6b66; text-align: center; }
.pied { display: flex; align-items: center; gap: 0.4rem; padding-top: 0.45rem; border-top: 1px solid #ececea; color: #6b6b66; font-size: 0.76rem; }
.aide-analyse { margin-top: 0.4rem; font-size: 0.78rem; }
.aide-analyse p + p { margin-top: 0.3rem; }
.invitation h3 { margin: 0; font-size: 0.86rem; font-weight: 600; }
.invitation > div { display: grid; justify-items: center; gap: 0.5rem; margin: auto 0; padding: 1rem 0.5rem; text-align: center; }
.invitation svg { width: 1.5rem; height: 1.5rem; fill: none; stroke: #555; stroke-width: 1.5; stroke-linejoin: round; }
.invitation p { margin: 0; color: #555; font-size: 0.82rem; line-height: 1.4; }
@media (max-width: 780px) {
  .panneau-analyses { grid-template-columns: minmax(0, 1fr); height: auto; }
}
</style>
