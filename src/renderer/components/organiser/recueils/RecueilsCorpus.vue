<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { useModificationsSuccessives } from '../../../composables/corpus/useModificationsSuccessives'
import type { Recueil } from '../../../../shared/corpus/recueils'
import type { StyleNumerotation } from '../../../../shared/corpus/numerotation'
import EditeurRecueil from './EditeurRecueil.vue'
import ListeRecueils from './ListeRecueils.vue'

// Trois colonnes, une par type d'action : le recueil entier à gauche (ListeRecueils.vue),
// la lecture, la correction et l'ordre du document au milieu,
// l'ajout et les réglages de l'élément sélectionné à droite (EditeurRecueil.vue pour les deux).
const {
  enregistrerContextePanneau,
  recueilOuvert,
  chargement,
  messageRecueil,
  resoudreRecueil,
  changerModeRecueil,
  exporterRecueil,
  lectureSeule,
} = utiliserSonal()
const { executer, attendreModifications } = useModificationsSuccessives()

const exportCommentaires = ref(true)
const exportSources = ref(true)
const styleNumerotation = ref<StyleNumerotation>('decimal')
const elementChoisiId = ref<string | null>(null)
onBeforeUnmount(enregistrerContextePanneau('organiser-recueils', () => {
  const etat = {
    numerotation: styleNumerotation.value, commentaires: exportCommentaires.value,
    sources: exportSources.value, element: elementChoisiId.value,
  }
  return () => {
    styleNumerotation.value = etat.numerotation
    exportCommentaires.value = etat.commentaires
    exportSources.value = etat.sources
    elementChoisiId.value = etat.element
  }
}))
const modaleIncomplet = ref<null | {
  resoudre: (ok: boolean) => void
  nombre: number
  exemples: string[]
}>(null)

// Menu « Exporter » : un clic ailleurs ou Échap le referme.
const menuExport = ref(false)
const ancreExport = ref<HTMLElement | null>(null)
function fermerSiDehors(evenement: PointerEvent) {
  if (!ancreExport.value?.contains(evenement.target as Node)) menuExport.value = false
}
function fermerSurEchap(evenement: KeyboardEvent) {
  if (evenement.key === 'Escape') menuExport.value = false
}
onMounted(() => {
  document.addEventListener('pointerdown', fermerSiDehors)
  document.addEventListener('keydown', fermerSurEchap)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', fermerSiDehors)
  document.removeEventListener('keydown', fermerSurEchap)
})

async function demanderExport(format: 'md' | 'txt') {
  menuExport.value = false
  // L'export reprend aussi la dernière saisie.
  await attendreModifications()
  try {
    await exporterRecueil(format, {
      commentaires: exportCommentaires.value,
      sources: exportSources.value,
      numerotation: styleNumerotation.value,
    }, (infos) => new Promise((resoudre) => {
      modaleIncomplet.value = { resoudre, nombre: infos.nombre, exemples: infos.exemples }
    }))
  } catch (erreur) {
    messageRecueil.value = `Export non enregistré : ${erreur instanceof Error ? erreur.message : String(erreur)}`
  }
}
function fermerModaleIncomplet(ok: boolean) {
  modaleIncomplet.value?.resoudre(ok)
  modaleIncomplet.value = null
}
</script>

<template>
  <section class="recueils-corpus">
    <ListeRecueils :executer="executer" />

    <EditeurRecueil v-model:element="elementChoisiId" :executer="executer" :numerotation="styleNumerotation">
      <template v-if="recueilOuvert" #reglages>
        <div class="affichage">
          <select
            class="champ"
            :value="recueilOuvert.modeTexte"
            :disabled="lectureSeule"
            aria-label="Mode du texte"
            @change="executer(() => changerModeRecueil(($event.target as HTMLSelectElement).value as Recueil['modeTexte']))"
          >
            <option value="pseudonymise">Texte pseudonymisé</option>
            <option value="original">Texte original</option>
          </select>
          <select v-model="styleNumerotation" class="champ" aria-label="Numérotation des titres">
            <option value="decimal">Titres 1.2.3</option>
            <option value="plan">Titres I. A. 1. a.</option>
            <option value="aucune">Titres sans numéro</option>
          </select>
          <button class="bouton" :aria-busy="chargement" title="Relire les passages dans les entretiens" @click="resoudreRecueil()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5M20 4v4.5h-4.5" /></svg>
            Actualiser
          </button>
          <div ref="ancreExport" class="export">
            <button class="bouton" :class="{ actif: menuExport }" :aria-expanded="menuExport" @click="menuExport = !menuExport">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg>
              Exporter
            </button>
            <div v-if="menuExport" class="menu-export" role="dialog" aria-label="Exporter le recueil">
              <label><input v-model="exportCommentaires" type="checkbox" /> Avec les commentaires</label>
              <label><input v-model="exportSources" type="checkbox" /> Avec les sources des passages</label>
              <div class="formats">
                <button class="bouton" @click="demanderExport('md')">Markdown</button>
                <button class="bouton" @click="demanderExport('txt')">Texte</button>
              </div>
            </div>
          </div>
        </div>
      </template>
    </EditeurRecueil>

    <Teleport to="body">
      <div v-if="modaleIncomplet" class="fond-incomplet" role="dialog" aria-modal="true" aria-label="Export incomplet">
        <section class="modale-incomplet">
          <h3>Passages indisponibles</h3>
          <p>
            {{ modaleIncomplet.nombre }} passage(s) de ce recueil ne peuvent pas être lus
            (source indisponible ou passage introuvable). Sans autorisation, l'export est bloqué.
          </p>
          <ul v-if="modaleIncomplet.exemples.length" class="exemples">
            <li v-for="(exemple, index) in modaleIncomplet.exemples" :key="index">⚠ {{ exemple }}</li>
          </ul>
          <p>Si vous autorisez cet export, chaque passage concerné y sera remplacé par un signal explicite, jamais omis silencieusement.</p>
          <footer>
            <button @click="fermerModaleIncomplet(false)">Annuler</button>
            <button class="confirmer" @click="fermerModaleIncomplet(true)">Autoriser cet export incomplet</button>
          </footer>
        </section>
      </div>
    </Teleport>
  </section>
</template>

<style src="../partages/commandes.css"></style>
<style scoped>
.recueils-corpus {
  display: grid;
  grid-template-columns:
    clamp(210px, 20vw, var(--largeur-organisation))
    minmax(0, 1fr)
    clamp(240px, 21vw, var(--largeur-organisation));
  gap: 1rem;
  height: 100%;
  min-height: 0;
}
.recueils-corpus > * { min-width: 0; min-height: 0; }
.liste-recueils { overflow-y: auto; scrollbar-width: thin; }

.export { position: relative; }
.export .bouton.actif { border-color: #9db8e0; background: #dbe8fb; color: #1d4f91; }
.menu-export {
  position: absolute;
  top: calc(100% + .3rem);
  right: 0;
  z-index: 5;
  display: grid;
  gap: .45rem;
  width: 15rem;
  box-sizing: border-box;
  padding: .7rem .8rem;
  border: 1px solid #d8dbe1;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, .12);
  font-size: .82rem;
}
.menu-export label { display: flex; align-items: center; gap: .4rem; cursor: pointer; }
.menu-export input { margin: 0; }
.formats { display: grid; grid-template-columns: 1fr 1fr; gap: .4rem; margin-top: .2rem; }
.fond-incomplet { position: fixed; inset: 0; z-index: 950; background: rgba(0, 0, 0, .45); display: flex; align-items: center; justify-content: center; }
.modale-incomplet { width: min(32rem, 90vw); background: #fff; border-radius: 8px; padding: 1rem 1.2rem; box-shadow: 0 8px 35px rgba(0, 0, 0, .3); }
.modale-incomplet h3 { margin: 0 0 .6rem; font-size: 1.05rem; }
.modale-incomplet p { font-size: .88rem; }
.exemples { margin: .4rem 0; padding-left: 1rem; font-size: .8rem; color: #b3261e; }
.modale-incomplet footer { display: flex; justify-content: flex-end; gap: .4rem; margin-top: .8rem; }
.confirmer { color: #b00020; font-weight: 700; }

/* Fenêtre étroite : les actions passent sous la liste, puis tout s'empile. */
@media (max-width: 1000px) {
  .recueils-corpus { grid-template: auto minmax(0, 1fr) / 240px minmax(0, 1fr); }
  .recueils-corpus :deep(.document-recueil) { grid-area: 1 / 2 / 3 / 3; }
  .liste-recueils { max-height: 14rem; }
}
@media (max-width: 780px) {
  .recueils-corpus { display: flex; flex-direction: column; height: auto; }
  .recueils-corpus :deep(:is(.document-recueil, .feuille)) { overflow: visible; }
}
</style>
