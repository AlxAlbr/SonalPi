<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { utiliserSonal } from '../../../../composables/sonal'
import { operationGlobaleEnCours } from '../../../../operationGlobaleCorpus'
import {
  apercuImportThemes,
  exporterThemes,
  lireFichierThemes,
  type BilanImportThemes,
  type ThemeEchange,
} from '../../../../../shared/corpus/echangeThemes'

/**
 *  Boutons d'import et d'export des thèmes, partagés par les écrans Corpus et Entretien.
 *  L'import ajoute les thèmes au codebook du corpus après un aperçu ;
 *  l'export enregistre le codebook dans un fichier JSON.
 */
const props = defineProps<{ compact?: boolean; classeBouton?: string }>()

const { codebook, majCodebook, lectureSeule } = utiliserSonal()

type Etat =
  | { etape: 'apercu'; fichier: string; themes: ThemeEchange[]; total: number; bilan: BilanImportThemes }
  | { etape: 'termine'; bilan: BilanImportThemes }
  | { etape: 'erreur'; message: string }

const etat = ref<Etat | null>(null)
const enCours = ref(false)
const boite = ref<HTMLElement | null>(null)
let focusAvant: HTMLElement | null = null

const codebookCourant = () => Object.fromEntries(codebook.value.map((c) => [c.id, c]))
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

function compter(themes: ThemeEchange[]): number {
  return themes.reduce((n, t) => n + 1 + compter(t.sousThemes ?? []), 0)
}

async function ouvrir(nouvelEtat: Etat) {
  focusAvant ??= document.activeElement as HTMLElement | null
  etat.value = nouvelEtat
  await nextTick()
  boite.value?.querySelector<HTMLElement>('.principal, button')?.focus()
}

function fermer() {
  if (enCours.value) return
  etat.value = null
  if (focusAvant?.isConnected) focusAvant.focus()
  focusAvant = null
}

async function exporter() {
  try {
    const fichier = exporterThemes(codebookCourant())
    await window.sonal.dialog.choisirExport('Thèmes.json', JSON.stringify(fichier, null, 2))
  } catch (e) {
    await ouvrir({ etape: 'erreur', message: e instanceof Error ? e.message : 'L’export des thèmes a échoué.' })
  }
}

async function choisirFichier() {
  try {
    const choix = await window.sonal.dialog.choisirJson(undefined, 'Thèmes Sonal')
    if (!choix) return
    const themes = lireFichierThemes(choix.contenu)
    await ouvrir({
      etape: 'apercu',
      fichier: choix.nom,
      themes,
      total: compter(themes),
      bilan: apercuImportThemes(codebookCourant(), themes),
    })
  } catch (e) {
    await ouvrir({ etape: 'erreur', message: e instanceof Error ? e.message : 'Ce fichier ne peut pas être lu.' })
  }
}

async function importer() {
  if (etat.value?.etape !== 'apercu' || enCours.value) return
  enCours.value = true
  try {
    const resultat = await window.sonal.corpus.importerThemes(etat.value.themes)
    majCodebook(resultat.corpus.codebook)
    enCours.value = false
    await ouvrir({ etape: 'termine', bilan: resultat })
  } catch (e) {
    enCours.value = false
    await ouvrir({ etape: 'erreur', message: e instanceof Error ? e.message : 'L’import des thèmes a échoué.' })
  }
}

function clavier(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    fermer()
  }
}
</script>

<template>
  <button
    v-if="!lectureSeule"
    type="button"
    :class="props.classeBouton"
    aria-label="Importer des thèmes"
    title="Importer des thèmes depuis un fichier"
    :disabled="operationGlobaleEnCours || enCours"
    @click="choisirFichier"
  ><template v-if="!props.compact">Import thèmes </template><span aria-hidden="true">📥</span></button>
  <button
    type="button"
    :class="props.classeBouton"
    aria-label="Exporter les thèmes"
    title="Exporter les thèmes dans un fichier"
    :disabled="!codebook.length"
    @click="exporter"
  ><template v-if="!props.compact">Export thèmes </template><span aria-hidden="true">📤</span></button>

  <Teleport to="body">
    <div v-if="etat" class="voile-echange-themes" @click.self="fermer">
      <section
        ref="boite"
        class="boite-echange-themes"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titre-echange-themes"
        :aria-busy="enCours"
        @keydown="clavier"
      >
        <template v-if="etat.etape === 'apercu'">
          <h3 id="titre-echange-themes">Importer des thèmes</h3>
          <p>« {{ etat.fichier }} » contient {{ pluriel(etat.total, 'thème') }}.</p>
          <ul>
            <li v-if="etat.bilan.ajoutes"><b>{{ etat.bilan.ajoutes }}</b> {{ etat.bilan.ajoutes > 1 ? 'seront ajoutés' : 'sera ajouté' }} au codebook.</li>
            <li v-if="etat.bilan.existants">
              <b>{{ etat.bilan.existants }}</b> {{ etat.bilan.existants > 1 ? 'existent' : 'existe' }} déjà sous le même nom
              et {{ etat.bilan.existants > 1 ? 'restent inchangés' : 'reste inchangé' }}.
            </li>
          </ul>
          <p v-if="!etat.bilan.ajoutes">Tous les thèmes du fichier sont déjà présents : il n’y a rien à ajouter.</p>
          <p class="note">Les thèmes sont ajoutés au corpus : ils seront disponibles dans tous les entretiens. Aucun passage n’est codé.</p>
          <footer>
            <button type="button" :disabled="enCours" @click="fermer">Annuler</button>
            <button v-if="etat.bilan.ajoutes" type="button" class="principal" :disabled="enCours" @click="importer">
              {{ enCours ? 'Import…' : `Importer ${pluriel(etat.bilan.ajoutes, 'thème')}` }}
            </button>
          </footer>
        </template>
        <template v-else-if="etat.etape === 'termine'">
          <h3 id="titre-echange-themes">Thèmes importés</h3>
          <p role="status">{{ pluriel(etat.bilan.ajoutes, 'thème') }} {{ etat.bilan.ajoutes > 1 ? 'ajoutés' : 'ajouté' }} au codebook.</p>
          <footer><button type="button" class="principal" @click="fermer">Fermer</button></footer>
        </template>
        <template v-else>
          <h3 id="titre-echange-themes">Thèmes non importés</h3>
          <p role="alert">{{ etat.message }}</p>
          <footer><button type="button" class="principal" @click="fermer">Fermer</button></footer>
        </template>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.voile-echange-themes {
  position: fixed;
  inset: 0;
  z-index: 210;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: #101d354f;
}
.boite-echange-themes {
  width: min(480px, 100%);
  padding: 1.2rem;
  border-radius: 10px;
  background: white;
  box-shadow: 0 12px 50px #182a4952;
  font-size: 0.9rem;
  line-height: 1.5;
}
h3 {
  margin: 0 0 0.8rem;
  font-size: 1rem;
}
ul {
  margin: 0.4rem 0;
  padding-left: 1.2rem;
}
.note {
  color: #687184;
  font-size: 0.82rem;
}
footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.6rem;
  margin-top: 1rem;
}
footer button {
  font: inherit;
  font-size: 0.85rem;
  padding: 0.45rem 0.8rem;
  border: 1px solid #b9c7d8;
  border-radius: 6px;
  background: white;
  cursor: pointer;
}
footer button.principal {
  color: white;
  background: #356ac3;
  border-color: #356ac3;
}
footer button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
