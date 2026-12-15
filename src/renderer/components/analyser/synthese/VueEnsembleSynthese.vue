<script setup lang="ts">
import { ref } from 'vue'
import type { ExtraitSynthese } from '../../../../shared/synthese/types'
import { useZoomEntretiens } from '../../../composables/useZoomEntretiens'
import CadreOndeCorpus from '../../traiter/corpus/CadreOndeCorpus.vue'

/**
 *  Tous les entretiens du corpus, présentés comme dans le Corpus :
 *  l'onde de chaque entretien porte ses extraits, placés en % du texte.
 *  Un entretien qui ne correspond pas aux critères reste visible, en retrait.
 */
export interface LigneEnsembleSynthese {
  id: string
  titre: string
  extraits: ExtraitSynthese[]
  /** Faux si l'entretien est exclu par les critères ou n'a aucun extrait. */
  correspond: boolean
  /** Texte court affiché à droite du titre. */
  compte: string
}

defineProps<{
  lignes: LigneEnsembleSynthese[]
  selection: string | null
  urlOnde: (entretienId: string) => string | null
  nomTheme: (id: string) => string
  couleurTheme: (id: string) => string
}>()
const emit = defineEmits<{ selectionner: [extrait: ExtraitSynthese]; ouvrir: [entretienId: string] }>()

const liste = ref<HTMLElement | null>(null)
const { densite } = useZoomEntretiens(liste)

/** Un extrait à plusieurs thèmes est rayé de leurs couleurs. */
function fond(extrait: ExtraitSynthese, couleurTheme: (id: string) => string) {
  const couleurs = extrait.themeIds.map(couleurTheme)
  if (couleurs.length < 2) return couleurs[0] ?? '#65758b'
  return `linear-gradient(180deg, ${couleurs.map((item, index) => `${item} ${index * 100 / couleurs.length}% ${(index + 1) * 100 / couleurs.length}%`).join(',')})`
}
</script>

<template>
  <ul ref="liste" class="cartes" :class="'densite-' + densite" aria-label="Entretiens et extraits">
    <li
      v-for="ligne in lignes"
      :key="ligne.id"
      class="carte"
      :class="{ hors: !ligne.correspond }"
      title="Double-clic : ouvrir l’entretien"
      @dblclick="emit('ouvrir', ligne.id)"
    >
      <div class="carte-entete">
        <span class="ent-titre" :title="ligne.titre">{{ ligne.titre }}</span>
        <span v-if="ligne.compte" class="compte">({{ ligne.compte }})</span>
      </div>
      <CadreOndeCorpus :source="urlOnde(ligne.id)">
        <button
          v-for="(extrait, rang) in ligne.extraits"
          :key="extrait.id"
          class="zone"
          :class="{ selection: extrait.id === selection }"
          :style="{
            left: `${100 * extrait.from / Math.max(1, extrait.longueurSource)}%`,
            width: `${100 * (extrait.to - extrait.from) / Math.max(1, extrait.longueurSource)}%`,
            background: fond(extrait, couleurTheme),
          }"
          :aria-label="`${ligne.titre}, extrait ${rang + 1} : ${extrait.themeIds.map(nomTheme).join(', ') || 'sans thème'}`"
          :title="extrait.themeIds.map(nomTheme).join(' + ')"
          @click.stop="emit('selectionner', extrait)"
          @dblclick.stop
        />
      </CadreOndeCorpus>
    </li>
    <li v-if="!lignes.length" class="vide">Aucun entretien ne correspond aux critères.</li>
  </ul>
</template>

<style scoped>
/* Même présentation que les cartes de l'onglet Locuteurs du corpus : */
/* titre au-dessus de l'onde, dont la hauteur suit le zoom. */
.cartes {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--ecart-cartes, 0.5rem);
}
.carte {
  box-sizing: border-box;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  padding: 0.3rem 0.5rem;
  border: 1px solid #e0e0ea;
  border-radius: 6px;
  background: #fff;
  content-visibility: auto;
  contain-intrinsic-size: auto 4.5rem;
}
.carte.hors { opacity: 0.45; }
.carte-entete { display: flex; flex: none; gap: 0.3rem; min-width: 0; font-size: 0.85rem; font-weight: 600; }
.ent-titre { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.compte { flex: none; white-space: nowrap; font-weight: 400; }
.carte .spectro-cadre { box-sizing: border-box; flex: none; height: calc(18px + (var(--h-carte, 67px) - 22px) * 0.4); }
.zone {
  position: absolute;
  top: 1px;
  bottom: 1px;
  min-width: 4px;
  padding: 0;
  border: 0;
  border-radius: 2px;
  opacity: 0.7;
  cursor: pointer;
}
.zone:hover { opacity: 0.95; outline: 1px solid #111; }
.zone:focus-visible, .zone.selection { opacity: 1; outline: 2px solid #172554; outline-offset: 1px; z-index: 2; }

/* Compact : marges et texte resserrés. */
.densite-compact .carte { gap: 0.15rem; padding: 1px 0.4rem; }
.densite-compact .carte-entete { font-size: 0.78rem; line-height: 1.1; }
.densite-compact .compte,
.densite-tres-compact .compte { font-size: 0.68rem; }

/* Très compact : une fine bande par entretien, titre posé sur l'onde. */
/* Il s'efface au survol ou au clavier pour laisser voir les extraits. */
.densite-tres-compact .carte { position: relative; padding: 1px; gap: 0; contain-intrinsic-size: auto 1.5rem; }
.densite-tres-compact .carte-entete {
  position: absolute;
  left: 0.5rem;
  top: 50%;
  transform: translateY(-50%);
  z-index: 5;
  max-width: 65%;
  padding: 0 0.2rem;
  color: #263344;
  font-size: 0.72rem;
  font-weight: 700;
  text-shadow: 0 0 2px #fff, 0 1px 3px #ffffffbf;
  pointer-events: none;
  transition: opacity 0.12s;
}
.densite-tres-compact .carte:hover .carte-entete,
.densite-tres-compact .carte:focus-within .carte-entete { opacity: 0; }
.vide { padding: 1rem; color: #6b6b66; text-align: center; font-size: 0.85rem; }
@media (prefers-reduced-motion: reduce) { .densite-tres-compact .carte-entete { transition: none; } }
</style>
