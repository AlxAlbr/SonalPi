<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { exporterSyntheseTxt } from '../../../../shared/synthese/export'
import type { ExtraitSynthese } from '../../../../shared/synthese/types'
import { utiliserSonal } from '../../../composables/sonal'
import ZoomEntretiens from '../../app/ZoomEntretiens.vue'
import ListeExtraitsSynthese from './ListeExtraitsSynthese.vue'
import VueEnsembleSynthese, { type LigneEnsembleSynthese } from './VueEnsembleSynthese.vue'
import ProgressionCalcul from '../ProgressionCalcul.vue'

// Panneau droit de la synthèse : bilan, double vue et export.
// Les critères sont dans SyntheseCote.vue ; le résultat se met à jour seul quand ils changent.
const {
  vue, sousEspaceAnalyse,
  chargementSynthese, progressionSynthese, enregistrerContextePanneau,
  modeTexteSynthese, representationSynthese, selectionExtraitSynthese,
  extraitsSynthese, diagnosticsSynthese, resultatPerimeSynthese,
  calculeLeSynthese, entretiensAvecExtraitsSynthese,
  lignesResumeSynthese, calculSynthesePossible, exportSynthesePossible,
  actualiserSynthese, ouvrirExtraitSynthese,
  casDisponiblesSynthese, filtreCasIndisponibleSynthese, retirerFiltreCasSynthese, filtresSynthese,
  codebook, couleurTrait, listeEntretiens, urlWaveform, ouvrirEntretien,
} = utiliserSonal()

const masquerNonCorrespondants = ref(false)
const messageExport = ref('')
onBeforeUnmount(enregistrerContextePanneau('analyser-synthese', () => {
  const masquer = masquerNonCorrespondants.value
  return () => { masquerNonCorrespondants.value = masquer }
}))

// Calcul automatique, seulement quand l'onglet est à l'écran :
// un court délai regroupe plusieurs cases cochées à la suite.
const actif = computed(() => vue.value === 'analyser' && sousEspaceAnalyse.value === 'synthese')
let minuterie: ReturnType<typeof setTimeout> | undefined
watch([actif, calculSynthesePossible, resultatPerimeSynthese, calculeLeSynthese], () => {
  clearTimeout(minuterie)
  if (!actif.value || !calculSynthesePossible.value) return
  if (calculeLeSynthese.value && !resultatPerimeSynthese.value) return
  minuterie = setTimeout(() => { void actualiserSynthese() }, 250)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(minuterie))

/** Sans thème choisi, seule la liste des entretiens a un sens. */
const vueEnsemble = computed(() => !calculSynthesePossible.value || representationSynthese.value === 'ensemble')
const nomTheme = (id: string) => codebook.value.find((item) => item.id === id)?.nom ?? id
const selectionne = computed(() => extraitsSynthese.value.find((item) => item.id === selectionExtraitSynthese.value) ?? null)
const nombreEntretiens = computed(() => listeEntretiens().length)
const entretiensRetenus = computed(() => {
  const selection = filtresSynthese.value.entretiens
  return selection.mode === 'choix' ? selection.ids.length : nombreEntretiens.value
})
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

/** Tous les entretiens du corpus ; ceux qui ne correspondent pas peuvent être masqués. */
const lignes = computed<LigneEnsembleSynthese[]>(() => {
  const selection = filtresSynthese.value.entretiens
  const avecResultat = calculSynthesePossible.value && Boolean(calculeLeSynthese.value)
  const parEntretien = new Map<string, ExtraitSynthese[]>()
  if (avecResultat) {
    for (const extrait of extraitsSynthese.value) {
      parEntretien.set(extrait.entretienId, [...(parEntretien.get(extrait.entretienId) ?? []), extrait])
    }
  }
  return listeEntretiens().flatMap((entretien) => {
    const exclu = selection.mode === 'choix' && !selection.ids.includes(entretien.id)
    const extraits = exclu ? [] : parEntretien.get(entretien.id) ?? []
    const correspond = !exclu && (!avecResultat || extraits.length > 0)
    if (masquerNonCorrespondants.value && !correspond) return []
    const compte = exclu ? 'non retenu'
      : !avecResultat ? ''
        : extraits.length ? pluriel(extraits.length, 'extrait') : 'aucun extrait'
    return [{ id: entretien.id, titre: entretien.titre, extraits, correspond, compte }]
  })
})

async function exporterTxt() {
  if (!exportSynthesePossible.value || !calculeLeSynthese.value) return
  messageExport.value = ''
  try {
    const contenu = exporterSyntheseTxt({
      titre: 'Tri et synthèse',
      date: calculeLeSynthese.value,
      criteres: [...lignesResumeSynthese.value, `Texte ${modeTexteSynthese.value === 'original' ? 'original' : 'pseudonymisé'}`],
      extraits: extraitsSynthese.value,
      diagnostics: diagnosticsSynthese.value,
      nomTheme,
    })
    const resultat = await window.sonal.corpus.syntheseExporterTxt({ nom: `synthese-${new Date().toISOString().slice(0, 10)}.txt`, contenu })
    if (!resultat.annule) messageExport.value = `Extraits enregistrés : ${resultat.chemin ?? 'destination choisie'}`
  } catch (erreur) {
    messageExport.value = erreur instanceof Error ? erreur.message : String(erreur)
  }
}

function selectionner(extrait: ExtraitSynthese) {
  selectionExtraitSynthese.value = extrait.id
}
function basculerModeTexte() {
  modeTexteSynthese.value = modeTexteSynthese.value === 'original' ? 'pseudonymise' : 'original'
}
</script>

<template>
  <div class="panneau-synthese" aria-label="Tri et synthèse" data-tour="resultats-synthese">
    <header v-if="calculSynthesePossible" class="entete">
      <p class="bilan" role="status">
        <template v-if="calculeLeSynthese">
          <strong>{{ pluriel(extraitsSynthese.length, 'extrait') }}</strong>
          <span>dans {{ pluriel(entretiensAvecExtraitsSynthese, 'entretien') }}</span>
        </template>
        <span v-if="chargementSynthese" class="calcul">Mise à jour…</span>
      </p>
      <div class="segments" role="group" aria-label="Présentation des résultats">
        <button :class="{ actif: representationSynthese === 'ensemble' }" :aria-pressed="representationSynthese === 'ensemble'" @click="representationSynthese = 'ensemble'">Vue d’ensemble</button>
        <button :class="{ actif: representationSynthese === 'extraits' }" :aria-pressed="representationSynthese === 'extraits'" @click="representationSynthese = 'extraits'">Extraits</button>
      </div>
    </header>

    <div v-else class="invitation">
      <svg class="entonnoir" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7.5V19l-4-2v-4.5z" /></svg>
      <strong>Choisissez un ou plusieurs thèmes{{ casDisponiblesSynthese ? ' ou cas' : '' }}</strong>
      <span>Les extraits codés avec ces thèmes s’afficheront ici, pour {{ entretiensRetenus === nombreEntretiens ? (nombreEntretiens === 1 ? 'l’entretien du corpus' : `les ${nombreEntretiens} entretiens`) : `${entretiensRetenus} entretien(s) sur ${nombreEntretiens}` }}.</span>
    </div>

    <div v-if="filtreCasIndisponibleSynthese" class="etat avertissement" role="status">
      Un cas choisi n’existe plus.
      <button v-if="filtresSynthese.cas.mode === 'choix'" class="lien" @click="retirerFiltreCasSynthese">Retirer ce critère</button>
    </div>
    <details v-if="diagnosticsSynthese.length" class="etat avertissement">
      <summary>Certains entretiens n’ont pas pu être lus ({{ diagnosticsSynthese.length }})</summary>
      <ul><li v-for="(item, index) in diagnosticsSynthese" :key="index"><strong>{{ item.titre }}</strong> : {{ item.message }}</li></ul>
    </details>
    <div v-if="messageExport" class="etat" role="status">{{ messageExport }}</div>

    <div class="outils">
      <button v-if="calculSynthesePossible" class="exporter" :disabled="!exportSynthesePossible" @click="exporterTxt">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg>
        Exporter
      </button>
      <template v-if="vueEnsemble">
        <label class="masquer">
          <input v-model="masquerNonCorrespondants" type="checkbox">
          Masquer les entretiens qui ne correspondent pas
        </label>
        <ZoomEntretiens class="zoom" />
      </template>
    </div>

    <ProgressionCalcul
      v-if="chargementSynthese"
      class="progression"
      :libelle="progressionSynthese.faits < progressionSynthese.total ? 'Lecture des entretiens' : 'Calcul des extraits'"
      :faits="progressionSynthese.faits"
      :total="progressionSynthese.faits < progressionSynthese.total ? progressionSynthese.total : 0"
    />
    <main class="resultats" :class="{ attente: chargementSynthese || resultatPerimeSynthese }">
      <ListeExtraitsSynthese
        v-if="!vueEnsemble"
        :extraits="extraitsSynthese"
        :selection="selectionExtraitSynthese"
        :nom-theme="nomTheme"
        :couleur-theme="couleurTrait"
        :navigation-possible="!resultatPerimeSynthese"
        @selectionner="selectionner"
        @ouvrir="ouvrirExtraitSynthese"
      />
      <template v-else>
        <VueEnsembleSynthese
          :lignes="lignes"
          :selection="selectionExtraitSynthese"
          :url-onde="urlWaveform"
          :nom-theme="nomTheme"
          :couleur-theme="couleurTrait"
          @selectionner="selectionner"
          @ouvrir="ouvrirEntretien"
        />
        <aside v-if="calculSynthesePossible && selectionne" class="detail">
          <header>
            <span class="source">{{ selectionne.titreEntretien }} · {{ selectionne.locuteurs.join(', ') || 'sans locuteur' }}</span>
            <span v-for="theme in selectionne.themeIds" :key="theme" class="theme" :style="{ '--couleur-theme': couleurTrait(theme) }">{{ nomTheme(theme) }}</span>
            <button class="fermer" aria-label="Fermer l’extrait" title="Fermer" @click="selectionExtraitSynthese = null">×</button>
          </header>
          <p>{{ selectionne.texte }}</p>
          <div class="liens">
            <button @click="representationSynthese = 'extraits'">Voir dans la liste des extraits</button>
            <button :disabled="resultatPerimeSynthese" @click="ouvrirExtraitSynthese(selectionne)">Ouvrir dans l’entretien</button>
          </div>
        </aside>
      </template>
    </main>

    <footer class="pied">
      {{ modeTexteSynthese === 'original' ? 'Texte original, peut contenir des identités' : 'Texte pseudonymisé' }}
      · <button class="lien" @click="basculerModeTexte">changer</button>
    </footer>
  </div>
</template>

<style scoped>
.panneau-synthese {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  padding: 0.75rem 0.9rem 0.5rem;
  box-sizing: border-box;
  background: #fbfbfa;
  border: 1px solid #ececea;
  border-radius: 8px;
  overflow: hidden;
}
.entete { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.bilan { display: flex; align-items: baseline; gap: 0.45rem; margin: 0; font-size: 0.86rem; }
.bilan span { color: #6b6b66; font-size: 0.8rem; }
.bilan .calcul { font-style: italic; }
.segments { display: flex; border: 1px solid #cfd3da; border-radius: 6px; overflow: hidden; }
.segments button { padding: 0.3rem 0.7rem; border: 0; border-radius: 0; background: #fff; color: #333; font-size: 0.8rem; cursor: pointer; }
.segments button + button { border-left: 1px solid #cfd3da; }
.segments button.actif { background: #dbe8fb; color: #1d4f91; font-weight: 600; }
.invitation {
  display: grid;
  justify-items: center;
  gap: 0.35rem;
  padding: 1.6rem 1rem;
  border-radius: 8px;
  background: #f4f4f2;
  text-align: center;
}
.invitation strong { font-size: 0.95rem; font-weight: 600; }
.invitation span { color: #6b6b66; font-size: 0.82rem; }
.entonnoir { width: 1.5rem; height: 1.5rem; fill: none; stroke: #555; stroke-width: 1.6; stroke-linejoin: round; }
.outils { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem 1rem; margin: 0.65rem 0 0.55rem; }
.exporter { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.3rem 0.8rem; border: 1px solid #cfd3da; border-radius: 6px; background: #fff; font-size: 0.82rem; cursor: pointer; }
.exporter svg { width: 0.95rem; height: 0.95rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.exporter:disabled { color: #999; cursor: default; }
.masquer { display: inline-flex; align-items: center; gap: 0.35rem; margin-left: auto; color: #555; font-size: 0.8rem; }
.masquer input { margin: 0; }
.zoom { padding-right: 0; font-size: 0.8rem; }
.etat { margin: 0.55rem 0 0; padding: 0.4rem 0.65rem; border-radius: 6px; background: #edf5ff; font-size: 0.8rem; }
.avertissement { background: #fff2d9; }
.etat ul { margin: 0.3rem 0 0; padding-left: 1.1rem; }
.progression { margin-bottom: 0.55rem; }
.resultats { flex: 1; min-height: 0; overflow: auto; padding-top: 0.15rem; border-top: 1px solid #ececea; }
.resultats > :first-child { margin-top: 0.55rem; }
.resultats.attente { opacity: 0.6; transition: opacity 0.2s 0.15s; }
.detail { position: sticky; bottom: 0; margin-top: 0.8rem; padding: 0.6rem 0.75rem; border: 1px solid #cdd6e6; border-radius: 8px; background: #f7f9fd; box-shadow: 0 -2px 8px rgba(0, 0, 0, 0.06); }
.detail header { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
.detail .source { color: #6b6b66; font-size: 0.78rem; }
.detail .theme { padding: 0.08rem 0.5rem; border-radius: 10px; background: color-mix(in srgb, var(--couleur-theme) 30%, white); color: color-mix(in srgb, var(--couleur-theme) 45%, black); font-size: 0.75rem; font-weight: 600; }
.detail .fermer { margin-left: auto; padding: 0 0.3rem; border: 0; background: none; color: #555; font-size: 1.1rem; line-height: 1; cursor: pointer; }
.detail p { margin: 0.4rem 0; font-size: 0.86rem; line-height: 1.45; }
.liens { display: flex; gap: 0.9rem; }
.liens button, .lien { padding: 0; border: 0; background: none; color: #1d5fae; font-size: inherit; cursor: pointer; }
.liens button { font-size: 0.78rem; }
.liens button:hover:not(:disabled), .lien:hover { text-decoration: underline; }
.liens button:disabled { color: #999; cursor: default; }
.pied { padding-top: 0.45rem; color: #6b6b66; font-size: 0.76rem; }
@media (max-width: 780px) {
  .entete { flex-wrap: wrap; }
  .masquer { margin-left: 0; }
  .resultats { overflow: visible; }
}
</style>
