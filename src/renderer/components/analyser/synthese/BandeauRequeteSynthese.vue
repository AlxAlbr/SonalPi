<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  effacerCritereSynthese,
  lignesBandeauSynthese,
  pastillesVisibles,
  type CritereBandeauSynthese,
  type LigneBandeauSynthese,
} from '../../../../shared/synthese/bandeau'
import { filtresSyntheseParDefaut } from '../../../../shared/synthese/types'
import { utiliserSonal } from '../../../composables/sonal'

// Bandeau de requête de « Tri et synthèse » : rappelle d'un coup d'œil tous les critères,
// même quand leurs sections sont repliées ou hors de vue.
// Chaque ligne tient sur une seule ligne, pour que le menu en dessous ne bouge pas.
const {
  filtresSynthese, sectionsSynthese, sectionsOuvertesSynthese, basculerSectionSynthese, contexteResumeSynthese,
} = utiliserSonal()

const lignes = computed(() => lignesBandeauSynthese(filtresSynthese.value, contexteResumeSynthese.value, sectionsSynthese.value))
const toutParDefaut = computed(() => lignes.value.every((ligne) => ligne.parDefaut))

/** Largeur des pastilles : mesurée avec la police réelle, estimée si la mesure est impossible. */
const LARGEUR_MAX_PASTILLE = 150
const MARGES_PASTILLE = 12
const ESPACE_PASTILLES = 3
const racine = ref<HTMLElement | null>(null)
const largeurValeurs = ref(0)
let contexteMesure: CanvasRenderingContext2D | null = null
let observateur: ResizeObserver | undefined

function largeurTexte(texte: string): number {
  return contexteMesure ? contexteMesure.measureText(texte).width : texte.length * 5.8
}

function largeurPastille(texte: string): number {
  return Math.min(LARGEUR_MAX_PASTILLE, largeurTexte(texte) + MARGES_PASTILLE) + ESPACE_PASTILLES
}

/** Pastilles affichées sur la ligne ; les autres sont comptées dans « +k ». */
function visibles(ligne: LigneBandeauSynthese): { montrees: string[]; autres: number } {
  const nombre = pastillesVisibles(
    ligne.pastilles.map(largeurPastille),
    largeurValeurs.value,
    largeurPastille(`+${ligne.pastilles.length}`),
  )
  return { montrees: ligne.pastilles.slice(0, nombre), autres: ligne.pastilles.length - nombre }
}

const affichage = computed(() => lignes.value.map((ligne) => ({ ...ligne, ...visibles(ligne) })))

function mesurer() {
  const zone = racine.value?.querySelector<HTMLElement>('.valeurs')
  largeurValeurs.value = zone?.clientWidth ?? 0
}

onMounted(() => {
  if (racine.value) {
    const style = getComputedStyle(racine.value)
    try {
      contexteMesure = document.createElement('canvas').getContext('2d')
    } catch {
      contexteMesure = null
    }
    if (contexteMesure) contexteMesure.font = `11px ${style.fontFamily}`
  }
  mesurer()
  // Le bandeau est masqué dans les autres onglets : la largeur n'est connue qu'à son retour.
  if (typeof ResizeObserver !== 'undefined' && racine.value) {
    observateur = new ResizeObserver(mesurer)
    observateur.observe(racine.value)
  }
})
onBeforeUnmount(() => observateur?.disconnect())

/** Déplie la section du critère dans la colonne et l'amène à l'écran. */
async function ouvrirSection(critere: CritereBandeauSynthese) {
  if (!sectionsOuvertesSynthese.value.includes(critere)) basculerSectionSynthese(critere)
  await nextTick()
  const tete = document.querySelector<HTMLElement>(`[data-tour="section-${critere}-synthese"]`)
  tete?.focus({ preventScroll: true })
  tete?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}

function effacer(critere: CritereBandeauSynthese) {
  filtresSynthese.value = effacerCritereSynthese(filtresSynthese.value, critere)
}

function reinitialiser() {
  filtresSynthese.value = filtresSyntheseParDefaut()
}

function libelleEffacer(ligne: LigneBandeauSynthese): string {
  return ligne.critere === 'locuteurs' ? 'Revenir aux enquêtés seulement' : `Effacer : ${ligne.libelle.toLowerCase()}`
}

function descriptionLigne(ligne: LigneBandeauSynthese): string {
  const valeur = ligne.pastilles.length ? ligne.pastilles.join(', ') : ligne.texte
  return `${ligne.libelle} : ${valeur}. Afficher la section.`
}
</script>

<template>
  <section ref="racine" class="bandeau-requete" aria-label="Requête en cours">
    <header class="entete">
      <span class="titre">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18l-7 8.5V19l-4 2v-8.5z" /></svg>
        Requête
      </span>
      <button class="reinitialiser" :disabled="toutParDefaut" @click="reinitialiser">Réinitialiser</button>
    </header>

    <div class="lignes">
      <div v-for="ligne in affichage" :key="ligne.critere" class="ligne" :data-critere="ligne.critere">
        <button class="modifier" :aria-label="descriptionLigne(ligne)" @click="ouvrirSection(ligne.critere)">
          <span class="libelle">{{ ligne.libelle }}</span>
          <span class="valeurs">
            <template v-if="ligne.pastilles.length">
              <span v-for="(pastille, i) in ligne.montrees" :key="i" class="pastille">{{ pastille }}</span>
              <span v-if="ligne.autres" class="pastille autres">+{{ ligne.autres }}</span>
            </template>
            <span v-else class="texte" :class="{ fort: ligne.critere === 'locuteurs' && ligne.parDefaut }">{{ ligne.texte }}</span>
          </span>
        </button>
        <button
          class="effacer"
          :class="{ cache: ligne.parDefaut }"
          :aria-label="libelleEffacer(ligne)"
          :title="libelleEffacer(ligne)"
          :tabindex="ligne.parDefaut ? -1 : undefined"
          :aria-hidden="ligne.parDefaut || undefined"
          @click="effacer(ligne.critere)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
        </button>
        <div v-if="ligne.pastilles.length" class="bulle" aria-hidden="true">
          <div class="bulle-corps">
            <p class="bulle-titre">{{ ligne.libelle }} · {{ ligne.bilan }}</p>
            <div class="bulle-pastilles">
              <span v-for="(pastille, i) in ligne.pastilles" :key="i" class="pastille">{{ pastille }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.bandeau-requete {
  position: relative;
  z-index: 6;
  flex: none;
  border: 1px solid #c9d8f5;
  border-radius: 8px;
  background: #f2f6fe;
}
.entete {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 25px;
  box-sizing: border-box;
  padding: 0 6px 0 10px;
  border-bottom: 1px solid #dbe5f8;
}
.titre {
  display: flex;
  align-items: center;
  gap: 6px;
  color: #1a459d;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.titre svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
.reinitialiser {
  padding: 2px 4px;
  border: 0;
  background: none;
  color: #1f4fb8;
  font-size: 11.5px;
  text-decoration: underline;
}
.reinitialiser:hover:not(:disabled) { background: none; color: #163a87; }
.reinitialiser:disabled { color: #8d9bbb; text-decoration: none; }
.lignes { display: flex; flex-direction: column; padding: 4px 6px; }
.ligne {
  position: relative;
  display: flex;
  align-items: center;
  height: 21px;
  border-radius: 5px;
}
.ligne:hover { background: #e4ecfb; }
.modifier {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 21px;
  padding: 0 0 0 8px;
  border: 0;
  border-radius: 5px;
  background: none;
  text-align: left;
}
.modifier:hover:not(:disabled) { background: none; }
.modifier:focus-visible, .effacer:focus-visible, .reinitialiser:focus-visible {
  outline: 2px solid #2a5bd7;
  outline-offset: 1px;
}
.libelle { flex: none; width: 62px; color: #46506c; font-size: 11px; font-weight: 600; }
.valeurs {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 3px;
  overflow: hidden;
  white-space: nowrap;
}
.pastille {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 150px;
  height: 17px;
  padding: 0 6px;
  overflow: hidden;
  border-radius: 9px;
  background: #d9e5fb;
  color: #1a459d;
  font-size: 11px;
  line-height: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pastille.autres { flex: none; background: #1b2150; color: #fff; font-weight: 600; }
.texte { color: #5f6878; font-size: 12px; }
.texte.fort { color: #1a1f36; }
.effacer {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-right: 3px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: none;
  color: #5f6878;
}
.effacer:hover:not(:disabled) { border: 0; background: #cfdcf5; color: #1b2150; }
.effacer.cache { visibility: hidden; }
.effacer svg { width: 9px; height: 9px; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; }
/* La liste complète s'ouvre au survol, ou au clavier quand la ligne a le focus. */
.bulle {
  display: none;
  position: absolute;
  top: 21px;
  left: -1px;
  right: -1px;
  z-index: 40;
  padding-top: 4px;
}
.ligne:hover .bulle, .modifier:focus-visible ~ .bulle { display: block; }
.bulle-corps {
  padding: 8px 10px;
  border: 1px solid #c9d8f5;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 8px 24px rgba(27, 33, 80, 0.18);
}
.bulle-titre { margin: 0 0 6px; color: #1b2150; font-size: 11.5px; font-weight: 600; }
.bulle-pastilles { display: flex; flex-wrap: wrap; gap: 4px; }
.bulle-pastilles .pastille { flex: none; max-width: 100%; }
</style>
