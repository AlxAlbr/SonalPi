<script lang="ts">
/** Nombre de lignes ajoutées à chaque « Afficher plus » ; un très long tableau ralentirait l'écran. */
const PAS_AFFICHAGE = 200
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { exporterTableauLexico, type FormatExportLexico } from '../../../../shared/lexico/export'
import {
  celluleMarquanteLexico, cellulesLexico, formaterCelluleLexico, formaterEntierLexico, valeurCelluleLexico, type CelluleLexico,
} from '../../../../shared/lexico/comparaison'
import type { LigneLexico } from '../../../../shared/lexico/types'
import LexicoOptions from './LexicoOptions.vue'
import LexicoOccurrences from './LexicoOccurrences.vue'
import ProgressionCalcul from '../ProgressionCalcul.vue'
import LexicoActions from './LexicoActions.vue'
import EnteteTri from '../EnteteTri.vue'
import { ordreColonne, triSuivant, type TriColonne } from '../triColonnes'

// Panneau principal de Lexico : le tableau des formes et ses actions de traitement au centre,
// les occurrences de la forme choisie à droite.
// Les critères sont dans LexicoCote.vue ; le tableau se met à jour seul quand ils changent.
const {
  vue, sousEspaceAnalyse,
  chargementLexico, progressionLexico, lignesLexico, enregistrerContextePanneau,
  formeSelectionneeLexico: formeSelectionnee, diagnosticsLexico,
  filtresLexico, resultatsPerimesLexico, miseAJourFiltresLexico, preparerLexico,
  filtreCasIndisponibleLexico, retirerFiltreCasLexico,
  lignesResumeLexico, exportLexicoPossible,
  comparaisonLexico, optionsComparaisonLexico, comparaisonEffectiveLexico, repartitionLexico,
  reglagesLexico, traitementsLexico,
  membership, variables,
} = utiliserSonal()

type ColonneTri = 'forme' | 'occurrences' | 'entretiens' | `groupe:${string}`
const recherche = ref('')
/** Les formes les plus fréquentes d'abord. */
const TRI_INITIAL: TriColonne<ColonneTri> = { colonne: 'occurrences', sens: -1 }
const tri = ref<TriColonne<ColonneTri>>({ ...TRI_INITIAL })
/** Formes cochées pour un traitement, dans l'ordre des clics : il sert aux concaténations. */
const formesCochees = ref<string[]>([])
const limite = ref(PAS_AFFICHAGE)
const menuOuvert = ref<'options' | 'export' | null>(null)
const messageExport = ref('')
onBeforeUnmount(enregistrerContextePanneau('analyser-lexico', () => {
  const etat = { recherche: recherche.value, tri: { ...tri.value }, forme: formeSelectionnee.value,
    formes: [...formesCochees.value], limite: limite.value }
  return () => {
    recherche.value = etat.recherche; tri.value = etat.tri; formeSelectionnee.value = etat.forme
    formesCochees.value = [...etat.formes]; limite.value = etat.limite
  }
}))

// Mise à jour automatique, seulement quand l'onglet est à l'écran.
const actif = computed(() => vue.value === 'analyser' && sousEspaceAnalyse.value === 'lexico')
let minuterie: ReturnType<typeof setTimeout> | undefined
watch([actif, resultatsPerimesLexico], () => {
  clearTimeout(minuterie)
  if (!actif.value || !resultatsPerimesLexico.value) return
  minuterie = setTimeout(() => { void preparerLexico() }, 250)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(minuterie))

watch(recherche, () => { limite.value = PAS_AFFICHAGE })

const normaliser = (texte: string) => texte.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr')
const estNombre = (forme: string) => /^\p{N}+(?:[.,]\p{N}+)?$/u.test(forme)

/** Formes retenues par les réglages et la recherche, avec leurs valeurs par groupe. */
const lignesFiltrees = computed(() => {
  const terme = normaliser(recherche.value.trim())
  const { frequenceMin, afficherNombres } = reglagesLexico.value
  const repartition = repartitionLexico.value
  return lignesLexico.value
    .filter((ligne) => ligne.occurrences >= Math.max(1, frequenceMin || 1)
      && (afficherNombres || !estNombre(ligne.forme))
      && (!terme || normaliser(ligne.forme).includes(terme)))
    .map((ligne) => ({ ligne, cellules: repartition ? cellulesLexico(repartition, ligne.forme, ligne.occurrences) : [] }))
})
const groupes = computed(() => repartitionLexico.value?.groupes ?? [])
const colonneGroupe = (id: string): ColonneTri => `groupe:${id}`
/** Tri appliqué : si sa colonne a disparu avec la comparaison, le tableau revient au tri par total. */
const triApplique = computed(() => {
  const { colonne } = tri.value
  const presente = colonne === 'forme' || colonne === 'occurrences'
    || (colonne === 'entretiens' ? !groupes.value.length : groupes.value.some((groupe) => colonneGroupe(groupe.id) === colonne))
  return presente ? tri.value : TRI_INITIAL
})
const lignesTriees = computed(() => {
  const { colonne, sens } = triApplique.value
  const rangGroupe = groupes.value.findIndex((groupe) => colonneGroupe(groupe.id) === colonne)
  const valeur = reglagesLexico.value.valeur
  const cle = (item: { ligne: LigneLexico; cellules: CelluleLexico[] }) => rangGroupe >= 0
    ? valeurCelluleLexico(item.cellules[rangGroupe] ?? { effectif: 0, pourcentage: 0, specificite: 0 }, valeur)
    : colonne === 'entretiens' ? item.ligne.entretiens : item.ligne.occurrences
  return [...lignesFiltrees.value].sort((a, b) => {
    const resultat = colonne === 'forme' ? a.ligne.forme.localeCompare(b.ligne.forme, 'fr') : cle(a) - cle(b)
    return resultat * sens || a.ligne.forme.localeCompare(b.ligne.forme, 'fr')
  })
})
const lignesVisibles = computed(() => lignesTriees.value.slice(0, limite.value))
const totalOccurrences = computed(() => lignesFiltrees.value.reduce((somme, item) => somme + item.ligne.occurrences, 0))
const ligneSelectionnee = computed(() => lignesLexico.value.find((ligne) => ligne.forme === formeSelectionnee.value) ?? null)

const marquante = (cellule: CelluleLexico) => celluleMarquanteLexico(cellule, reglagesLexico.value.seuil)
const texteCellule = (cellule: CelluleLexico) => formaterCelluleLexico(cellule, reglagesLexico.value.valeur)

/** Légende sous le tableau, illustrée par une vraie case mise en évidence quand il y en a une. */
const legende = computed(() => {
  const comparaison = comparaisonEffectiveLexico.value
  if (comparaison === 'aucune' || !repartitionLexico.value) return null
  if (!groupes.value.length) {
    const quoi = comparaison === 'themes' ? 'à un thème' : comparaison === 'cas' ? 'à un cas' : 'à une modalité de cette variable'
    return { exemple: null, texte: `Aucune occurrence retenue n’appartient ${quoi} : rien à comparer pour l’instant.` }
  }
  const ou = comparaison === 'themes' ? 'dans ce thème' : comparaison === 'cas' ? 'dans ce cas' : 'pour cette modalité'
  for (const item of lignesVisibles.value) {
    const cellule = item.cellules.find(marquante)
    if (cellule) return { exemple: texteCellule(cellule), texte: `nettement plus fréquent ${ou}` }
  }
  return { exemple: null, texte: `en bleu : nettement plus fréquent ${ou}` }
})

const libelleGroupe = (index: number) => {
  const groupe = groupes.value[index]
  return groupe ? `${groupe.libelle} · ${formaterEntierLexico(groupe.taille)} occurrences` : ''
}

/** Colonnes triables, dans l'ordre du tableau. */
const colonnes = computed<Array<{ id: ColonneTri; nom: string; abrege?: string; detail?: string }>>(() => [
  { id: 'forme', nom: 'Forme' },
  { id: 'occurrences', nom: 'Total' },
  ...groupes.value.map((groupe, index) => ({ id: colonneGroupe(groupe.id), nom: groupe.libelle, abrege: groupe.court, detail: libelleGroupe(index) })),
  ...(groupes.value.length ? [] : [{ id: 'entretiens' as const, nom: 'Entretiens' }]),
])

function formeCochee(forme: string): boolean {
  return formesCochees.value.includes(forme)
}
function basculerForme(forme: string) {
  formesCochees.value = formeCochee(forme)
    ? formesCochees.value.filter((candidate) => candidate !== forme)
    : [...formesCochees.value, forme]
}

// Menus « Options » et « Exporter » : un clic ailleurs ou Échap les referme.
const ancreMenus = ref<HTMLElement | null>(null)
function fermerSiDehors(evenement: PointerEvent) {
  if (menuOuvert.value && !ancreMenus.value?.contains(evenement.target as Node)) menuOuvert.value = null
}
function fermerSurEchap(evenement: KeyboardEvent) {
  if (evenement.key === 'Escape') menuOuvert.value = null
}
onMounted(() => {
  document.addEventListener('pointerdown', fermerSiDehors)
  document.addEventListener('keydown', fermerSurEchap)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', fermerSiDehors)
  document.removeEventListener('keydown', fermerSurEchap)
})
function basculerMenu(menu: 'options' | 'export') {
  menuOuvert.value = menuOuvert.value === menu ? null : menu
}

const LIBELLES_VALEUR = { effectifs: 'effectifs', pourcentage: 'pourcentage du groupe', specificite: 'indice de spécificité' } as const

function criteresExport(): string[] {
  const privees = variables.value.filter((variable) => variable.priv).map((variable) => variable.lib)
  const criteres = lignesResumeLexico.value.map((ligne) => {
    if (ligne.startsWith('Locuteurs :')) return 'Filtre de locuteurs appliqué (identités non exportées)'
    if (privees.some((nom) => ligne.includes(nom))) return 'Filtre sur une variable privée appliqué (détail non exporté)'
    return ligne
  })
  const selection = filtresLexico.value.entretiens
  const ids = selection.mode === 'sans-restriction' ? Object.keys(membership.value) : selection.ids
  const titres = ids.map((id) => membership.value[id]?.titre ?? `Source introuvable (${id})`)
  criteres.push(`Sources demandées (${titres.length}) : ${titres.join(' | ') || 'aucune'}`)
  criteres.push(`Traitement lexical : ${traitementsLexico.value.motsOutils.length} mot(s) outil(s), ${traitementsLexico.value.regroupements.length} regroupement(s), ${traitementsLexico.value.concatenations.length} concaténation(s)`)
  const { frequenceMin, afficherNombres, valeur } = reglagesLexico.value
  criteres.push(`Affichage : fréquence minimale ${Math.max(1, frequenceMin || 1)} ; nombres ${afficherNombres ? 'affichés' : 'masqués'}`)
  if (groupes.value.length) {
    const libelle = optionsComparaisonLexico.value.find((option) => option.valeur === comparaisonEffectiveLexico.value)?.libelle
    const privee = comparaisonEffectiveLexico.value.startsWith('variable:') && privees.includes(libelle ?? '')
    criteres.push(`Comparaison selon : ${privee ? 'une variable privée' : libelle} ; colonnes en ${LIBELLES_VALEUR[valeur]}`)
  }
  if (recherche.value.trim()) criteres.push(`Recherche dans le tableau : ${recherche.value.trim()}`)
  return criteres
}
async function exporter(format: FormatExportLexico) {
  menuOuvert.value = null
  if (!exportLexicoPossible.value) return
  messageExport.value = ''
  try {
    const valeur = reglagesLexico.value.valeur
    const colonnes = groupes.value.length ? {
      titres: groupes.value.map((groupe) => groupe.libelle),
      valeurs: (ligne: LigneLexico) => cellulesLexico(repartitionLexico.value!, ligne.forme, ligne.occurrences)
        .map((cellule) => Math.round(valeurCelluleLexico(cellule, valeur) * 100) / 100),
    } : undefined
    const contenu = exporterTableauLexico(lignesTriees.value.map((item) => item.ligne), criteresExport(), format, new Date(), colonnes)
    const resultat = await window.sonal.corpus.lexicoExporterTableau({
      nom: `lexico-${new Date().toISOString().slice(0, 10)}.${format}`,
      contenu,
      format,
    })
    if (!resultat.annule) messageExport.value = `Tableau exporté : ${resultat.chemin ?? 'destination choisie'}`
  } catch (erreur) {
    messageExport.value = erreur instanceof Error ? erreur.message : String(erreur)
  }
}
</script>

<template>
  <div class="panneau-lexico" aria-label="Lexico">
    <section class="tableau-lexico" aria-label="Formes">
      <label class="comparer">
        <span>Comparer selon</span>
        <select v-model="comparaisonLexico">
          <option v-for="option in optionsComparaisonLexico" :key="option.valeur" :value="option.valeur">{{ option.libelle }}</option>
        </select>
      </label>
      <input
        v-model="recherche"
        class="recherche"
        data-tour="rechercher-forme-lexico"
        type="search"
        placeholder="Rechercher une forme"
        aria-label="Rechercher une forme"
      >

      <div ref="ancreMenus" class="bilan">
        <p role="status">
          <strong>{{ formaterEntierLexico(lignesFiltrees.length) }} forme{{ lignesFiltrees.length > 1 ? 's' : '' }}</strong>
          · {{ formaterEntierLexico(totalOccurrences) }} occ.
          <span v-if="chargementLexico || miseAJourFiltresLexico" class="calcul">Mise à jour…</span>
        </p>
        <button class="icone" :class="{ actif: menuOuvert === 'options' }" :aria-expanded="menuOuvert === 'options'" @click="basculerMenu('options')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9m4 0h3M4 17h3m4 0h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
          Options
        </button>
        <button class="icone" :class="{ actif: menuOuvert === 'export' }" :aria-expanded="menuOuvert === 'export'" @click="basculerMenu('export')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg>
          Exporter
        </button>
        <LexicoOptions v-if="menuOuvert === 'options'" class="menu" :comparaison="groupes.length > 0" />
        <div v-else-if="menuOuvert === 'export'" class="menu menu-export" role="menu">
          <p v-if="!exportLexicoPossible" class="discret">L’export sera possible une fois le tableau à jour et complet.</p>
          <button role="menuitem" :disabled="!exportLexicoPossible" @click="exporter('csv')">Tableau CSV (tableur)</button>
          <button role="menuitem" :disabled="!exportLexicoPossible" @click="exporter('tsv')">Tableau TSV (texte tabulé)</button>
        </div>
      </div>

      <LexicoActions :formes="formesCochees" :lignes="lignesLexico" @vider="formesCochees = []" />

      <div v-if="filtreCasIndisponibleLexico" class="etat avertissement" role="status">
        Un cas choisi n’existe plus.
        <button class="lien" @click="retirerFiltreCasLexico">Retirer le filtre Cas</button>
      </div>
      <details v-if="diagnosticsLexico.length" class="etat avertissement">
        <summary>Certains entretiens n’ont pas pu être lus ({{ diagnosticsLexico.length }})</summary>
        <ul><li v-for="(diagnostic, index) in diagnosticsLexico" :key="index"><strong>{{ diagnostic.titre }}</strong> : {{ diagnostic.message }}</li></ul>
      </details>
      <div v-if="messageExport" class="etat" role="status">{{ messageExport }}</div>

      <ProgressionCalcul
        v-if="chargementLexico"
        class="progression"
        :libelle="progressionLexico.etape === 'lecture' ? 'Lecture des entretiens' : 'Préparation de l’index des formes'"
        :faits="progressionLexico.faits"
        :total="progressionLexico.total"
      />
      <div class="resultats" :class="{ attente: chargementLexico || resultatsPerimesLexico || miseAJourFiltresLexico }">
        <p v-if="chargementLexico && !lignesLexico.length" class="vide">Préparation de l’index des formes…</p>
        <p v-else-if="!chargementLexico && !lignesFiltrees.length" class="vide">Aucune forme ne correspond à ces critères.</p>
        <table v-else>
          <thead><tr>
            <th class="col-coche"><span class="sr-only">Cocher pour un traitement</span></th>
            <th v-for="colonne in colonnes" :key="colonne.id" :class="{ 'col-forme': colonne.id === 'forme' }" :aria-sort="ordreColonne(triApplique, colonne.id)">
              <EnteteTri
                :nom="colonne.nom"
                :abrege="colonne.abrege"
                :detail="colonne.detail"
                :ordre="ordreColonne(triApplique, colonne.id)"
                @trier="tri = triSuivant(triApplique, colonne.id)"
              />
            </th>
            <th class="col-chevron"><span class="sr-only">Occurrences</span></th>
          </tr></thead>
          <tbody>
            <tr
              v-for="{ ligne, cellules } in lignesVisibles"
              :key="ligne.forme"
              :class="{ selectionnee: formeSelectionnee === ligne.forme, cochee: formeCochee(ligne.forme) }"
              @click="formeSelectionnee = ligne.forme"
            >
              <td class="col-coche" @click.stop="basculerForme(ligne.forme)">
                <input type="checkbox" :checked="formeCochee(ligne.forme)" :aria-label="`Cocher ${ligne.forme}`" @click.stop @change="basculerForme(ligne.forme)">
              </td>
              <td class="col-forme" :data-tour="`forme-lexico-${ligne.forme}`">{{ ligne.forme }}</td>
              <td>{{ formaterEntierLexico(ligne.occurrences) }}</td>
              <td v-for="(cellule, index) in cellules" :key="index" :class="{ marquante: marquante(cellule) }">{{ texteCellule(cellule) }}</td>
              <td v-if="!groupes.length">{{ ligne.entretiens }}</td>
              <td class="col-chevron" aria-hidden="true">›</td>
            </tr>
          </tbody>
        </table>
        <button v-if="lignesTriees.length > limite" class="plus" @click="limite += PAS_AFFICHAGE">
          Afficher plus de formes ({{ formaterEntierLexico(lignesTriees.length - limite) }} restantes)
        </button>
      </div>
      <p v-if="legende" class="legende">
        <template v-if="legende.exemple"><span class="exemple">{{ legende.exemple }}</span> : </template>{{ legende.texte }}
      </p>
    </section>

    <LexicoOccurrences
      class="volet"
      :ligne="ligneSelectionnee"
      @fermer="formeSelectionnee = ''"
    />
  </div>
</template>

<style scoped>
.panneau-lexico {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(210px, 32%);
  gap: 0.75rem;
  min-height: 0;
  height: 100%;
}
.tableau-lexico, .volet {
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
.comparer { display: grid; gap: 0.3rem; color: #555; font-size: 0.8rem; }
select, .recherche {
  width: 100%;
  box-sizing: border-box;
  padding: 0.35rem 0.5rem;
  border: 1px solid #cfd3da;
  border-radius: 6px;
  background: #fff;
  font: inherit;
  font-size: 0.84rem;
}
.recherche { margin-top: 0.5rem; }
.bilan { position: relative; display: flex; align-items: center; gap: 0.4rem; margin-top: 0.55rem; }
.bilan p { flex: 1; margin: 0; font-size: 0.84rem; }
.bilan .calcul { margin-left: 0.3rem; color: #6b6b66; font-size: 0.76rem; font-style: italic; }
.icone {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  padding: 0 0.65rem;
  height: 1.8rem;
  border: 1px solid #cfd3da;
  border-radius: 6px;
  background: #fff;
  color: #333;
  cursor: pointer;
}
.icone.actif { background: #dbe8fb; border-color: #9db8e0; color: #1d4f91; }
.icone { font: inherit; font-size: 0.8rem; }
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
}
.menu-export { display: grid; gap: 0.35rem; width: 15rem; }
.menu-export button { padding: 0.35rem 0.5rem; border: 0; border-radius: 5px; background: none; font: inherit; font-size: 0.82rem; text-align: left; cursor: pointer; }
.menu-export button:hover:not(:disabled) { background: #f0f3f8; }
.menu-export button:disabled { color: #999; cursor: default; }
.etat { margin: 0.55rem 0 0; padding: 0.4rem 0.65rem; border-radius: 6px; background: #edf5ff; font-size: 0.8rem; overflow-wrap: anywhere; }
.avertissement { background: #fff2d9; }
.etat ul { margin: 0.3rem 0 0; padding-left: 1.1rem; max-height: 7rem; overflow: auto; }
.lien { padding: 0; border: 0; background: none; color: #1d5fae; font-size: inherit; cursor: pointer; }
.lien:hover { text-decoration: underline; }
.discret { margin: 0 0 0.2rem; color: #6b6b66; font-size: 0.78rem; }
.progression { margin-top: 0.6rem; }
.resultats { flex: 1; min-height: 0; overflow: auto; margin-top: 0.6rem; }
.resultats.attente { opacity: 0.55; transition: opacity 0.1s; }
table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 0;
  background: #fbfbfa;
  border-bottom: 1px solid #e3e3df;
  color: #555;
  font-size: 0.76rem;
  font-weight: 400;
  text-align: right;
  white-space: nowrap;
}
td { width: 1%; padding: 0.38rem 0.45rem; border-bottom: 1px solid #ecece8; color: #222; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
th.col-forme, td.col-forme { text-align: left; }
/* La forme reste visible quand on fait défiler les colonnes de groupes. */
.col-forme, .col-coche { position: sticky; z-index: 1; background: #fbfbfa; }
.col-coche { left: 0; }
.col-forme { left: 1.6rem; }
th.col-forme, th.col-coche { z-index: 2; }
td.col-forme { width: auto; min-width: 6rem; max-width: 12rem; white-space: normal; overflow-wrap: break-word; }
.col-coche { width: 1.6rem; min-width: 1.6rem; box-sizing: border-box; padding: 0; text-align: center; }
.col-coche input { margin: 0; }
.col-chevron { width: 0.8rem; padding-left: 0; color: #9a9a95; }
td.marquante { color: #1d5fae; font-weight: 600; }
tbody tr { cursor: pointer; }
tbody tr:hover, tbody tr:hover td { background: #f1f4f9; }
tbody tr.cochee, tbody tr.cochee td { background: #f3f6fb; }
tbody tr.selectionnee, tbody tr.selectionnee td { background: #dbe8fb; }
.plus { display: block; margin: 0.5rem auto; padding: 0; border: 0; background: none; color: #1d5fae; font-size: 0.78rem; cursor: pointer; }
.legende { margin: 0; padding-top: 0.45rem; border-top: 1px solid #ececea; color: #6b6b66; font-size: 0.76rem; }
.legende .exemple { color: #1d5fae; font-weight: 600; }
.vide { color: #6b6b66; text-align: center; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
@media (max-width: 780px) {
  .panneau-lexico { grid-template-columns: minmax(0, 1fr); height: auto; }
  .resultats { overflow: visible; }
}
</style>
