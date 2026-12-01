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
        <span v-if="ligne.compte" class="compte">{{ ligne.compte }}</span>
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
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  height: var(--h-carte, auto);
  padding: 0.3rem 0.5rem;
  border: 1px solid #e0e0ea;
  border-radius: 6px;
  background: #fff;
  content-visibility: auto;
  contain-intrinsic-size: auto 4.5rem;
}
.carte.hors { opacity: 0.45; }
.carte-entete { display: flex; align-items: center; gap: 0.5rem; flex: none; }
.ent-titre {
  flex: 1;
  min-width: 0;
  font-size: 0.85rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.compte { flex: none; color: #6b6b66; font-size: 0.74rem; white-space: nowrap; }
.carte .spectro-cadre { flex: 1 1 0; min-height: 0; height: auto; }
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

/* Compact : titre dans une colonne fixe, onde au milieu, compte à droite. */
.densite-compact .carte,
.densite-tres-compact .carte { flex-direction: row; align-items: center; }
.densite-compact .carte-entete,
.densite-tres-compact .carte-entete { display: contents; }
.densite-compact .spectro-cadre,
.densite-tres-compact .spectro-cadre { order: 1; align-self: stretch; }
.densite-compact .compte { order: 2; flex-basis: 5.5rem; text-align: right; }
.densite-compact .carte { gap: 0.5rem; padding: 3px 0.5rem 3px 0.6rem; border-radius: 8px; }
.densite-compact .ent-titre { flex: 0 0 10rem; }

/* Très compact : une fine bande par entretien, titre posé sur l'onde. */
.densite-tres-compact .carte { position: relative; padding: 1px; border-radius: 8px; }
.densite-tres-compact .spectro-cadre { border-radius: 7px; }
.densite-tres-compact :deep(.spectro) { border-radius: 7px; }
.densite-tres-compact .ent-titre {
  position: absolute;
  left: 0.6rem;
  top: 50%;
  transform: translateY(-50%);
  z-index: 5;
  max-width: 40%;
  padding: 0 0.3rem;
  font-size: 0.72rem;
  font-weight: 500;
  line-height: 1.2;
  background: rgba(255, 255, 255, 0.92);
  pointer-events: none;
}
.densite-tres-compact .compte { display: none; }
.vide { padding: 1rem; color: #6b6b66; text-align: center; font-size: 0.85rem; }
</style>
