<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { useZoomEntretiens } from '../../../composables/useZoomEntretiens'
import ZoomEntretiens from '../../app/ZoomEntretiens.vue'
import { selectionnerLocuteurs, type SelectionListeLocuteurs } from '../../../composables/corpus/selectionListeLocuteurs'
import type { EntretienLocuteursCorpus, TourLocuteurCorpus, VueLocuteursCorpus } from '../../../../shared/corpus/repertoireLocuteurs'
import { couleurPourLocuteur } from '../../../../shared/entretien/locuteurs'
import BandeauRetourCorpus from './BandeauRetourCorpus.vue'
import BarreInterventionsLocuteurs from './BarreInterventionsLocuteurs.vue'
import InformationsLocuteurCorpus from './InformationsLocuteurCorpus.vue'
import SuiviCorrectionsLocuteursCorpus from './SuiviCorrectionsLocuteursCorpus.vue'
import CorrectionsLocuteursCorpus from './CorrectionsLocuteursCorpus.vue'
import IconeActionLocuteur from './IconeActionLocuteur.vue'
import StatistiquesSelectionLocuteurs from './StatistiquesSelectionLocuteurs.vue'
import type { ReferenceParticipation } from '../../../../shared/locuteurs'
import { cleParticipationCorrection } from '../../../../shared/corpus/apercusCorrectionsLocuteurs'

const props = defineProps<{ actif: boolean }>()
const { lireLocuteursCorpus, ouvrirAuSegment, dossierCourantDir, revisionLocuteursCorpus,
  dernierTirage, vue, idDistantCourant, gesteDisponible, actualiserDistant, urlWaveform, variables } = utiliserSonal()
const vide = (): VueLocuteursCorpus => ({ locuteurs: [], entretiens: [], aVerifier: [], indisponibles: [] })
const donnees = ref<VueLocuteursCorpus>(vide())
const selection = ref<SelectionListeLocuteurs>({ cles: [], ancre: null })
const recherche = ref('')
const tags = ref<string[]>([])
const champRecherche = ref<HTMLInputElement | null>(null)
const liste = ref<HTMLElement | null>(null)
const masquerNonCorrespondants = ref(true)
const statistiques = ref(false)
const raccourcisOuverts = ref(false)
const occupe = ref(false)
const charge = ref(false)
const erreur = ref('')
const limiteLocuteurs = ref(200)
const limiteEntretiens = ref(20)
let generation = 0
const visible = computed(() => props.actif && vue.value === 'corpus')
const normaliser = (texte: string) => texte.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr')
const filtres = computed(() => {
  const textes = [...tags.value, recherche.value].map((t) => normaliser(t.trim())).filter(Boolean)
  return donnees.value.locuteurs.filter((locuteur) => {
    if (!textes.length) return true
    const libelles = normaliser([locuteur.nom, ...locuteur.participations.flatMap((p) => [p.nom, p.entretienTitre])].join(' '))
    return textes.some((texte) => libelles.includes(texte))
  })
})
const ordre = computed(() => filtres.value.map((locuteur) => locuteur.cle))
const affiches = computed(() => filtres.value.slice(0, limiteLocuteurs.value))
const selectionnes = computed(() => {
  const cles = new Set(selection.value.cles)
  return donnees.value.locuteurs.filter((locuteur) => cles.has(locuteur.cle))
})
const clesSelection = computed(() => new Set(selection.value.cles))
const couleurs = computed(() => Object.fromEntries(selectionnes.value.map((locuteur) => {
  let hash = 0
  for (const caractere of locuteur.cle) hash = (hash * 31 + caractere.charCodeAt(0)) >>> 0
  return [locuteur.cle, couleurPourLocuteur(hash)]
})))
const entretiens = computed(() => {
  if (!selectionnes.value.length || !masquerNonCorrespondants.value) return donnees.value.entretiens
  const ids = new Set(selectionnes.value.flatMap((locuteur) => locuteur.participations.map((p) => p.entretienId)))
  return donnees.value.entretiens.filter((entretien) => ids.has(entretien.id))
})
const entretiensAffiches = computed(() => entretiens.value.slice(0, limiteEntretiens.value))
const nombreMasques = computed(() => {
  const visibles = new Set(ordre.value)
  return selectionnes.value.filter((l) => !visibles.has(l.cle)).length
})
const entretiensAVerifier = computed(() => [...new Map(donnees.value.aVerifier.map((p) => [p.entretienId, p])).values()])
const panneau = ref<HTMLElement | null>(null)
const { densite } = useZoomEntretiens(panneau)
const cleLargeur = 'sonalpi.locuteursCorpus.largeurGauche'
const largeur = ref(300)
try { const memorisee = Number(localStorage.getItem(cleLargeur)); if (memorisee >= 240) largeur.value = Math.min(600, memorisee) } catch { /* Stockage facultatif. */ }
let observateur: ResizeObserver | undefined
function borner(valeur: number) { return Math.max(240, Math.min(valeur, 600, (panneau.value?.clientWidth ?? 800) - 380)) }
function memoriser() { try { localStorage.setItem(cleLargeur, String(largeur.value)) } catch { /* Stockage facultatif. */ } }
function redimensionner(event: PointerEvent) {
  if ((event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId) && panneau.value) {
    largeur.value = borner(event.clientX - panneau.value.getBoundingClientRect().left)
  }
}
function terminer(event: PointerEvent) {
  const element = event.currentTarget as HTMLElement
  if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId)
  memoriser()
}
function ajuster(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  largeur.value = borner(event.key === 'Home' ? 240 : event.key === 'End' ? 600 : largeur.value + (event.key === 'ArrowLeft' ? -20 : 20))
  memoriser()
}
function ajouterTag(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  const texte = recherche.value.trim()
  if (texte && !tags.value.some((tag) => normaliser(tag) === normaliser(texte))) tags.value.push(texte)
  recherche.value = ''
}
function effacerRecherche() { recherche.value = ''; tags.value = [] }
async function retirerTag(tag: string) {
  tags.value = tags.value.filter((t) => t !== tag)
  await nextTick()
  champRecherche.value?.focus()
}
async function actualiser(depuisServeur = false) {
  const jeton = ++generation
  occupe.value = true
  try {
    if (depuisServeur && idDistantCourant.value) {
      await actualiserDistant()
      if (jeton !== generation) return
    }
    const resultat = await lireLocuteursCorpus()
    if (jeton !== generation) return
    donnees.value = resultat
    charge.value = true
    erreur.value = ''
    return true
  } catch (e) {
    if (jeton === generation) erreur.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (jeton === generation) occupe.value = false
  }
}
async function apresCorrection(participations: ReferenceParticipation[]) {
  const dossier = dossierCourantDir.value
  if (!await actualiser() || dossier !== dossierCourantDir.value || !visible.value) return
  const references = new Set(participations.map(cleParticipationCorrection))
  const cles = donnees.value.locuteurs.filter((l) => l.participations.some((p) => references.has(cleParticipationCorrection(p))))
    .map((l) => l.cle)
  selection.value = { cles, ancre: cles[0] ?? null }
  if (cles[0]) await focaliser(cles[0])
}
async function ouvrirConflit(entretienId: string) {
  const tour = donnees.value.entretiens.find((e) => e.id === entretienId)?.tours[0]
  try { await ouvrirAuSegment(entretienId, tour?.pos ?? 1) }
  catch (e) { erreur.value = e instanceof Error ? e.message : String(e) }
}
function choisir(cle: string, event: Pick<MouseEvent | KeyboardEvent, 'shiftKey'>) {
  selection.value = selectionnerLocuteurs(selection.value, ordre.value, cle, {
    etendre: event.shiftKey, basculer: true,
  })
}
function choisirAuClic(cle: string, event: MouseEvent) {
  // Le nom et le fond de la ligne basculent la même case que le clic direct.
  if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
  choisir(cle, event)
  const ligne = event.currentTarget as HTMLElement
  const caseACocher = ligne.querySelector('input')
  if (caseACocher) {
    // Avec Maj, une case déjà cochée doit le rester malgré le clic natif.
    caseACocher.checked = selection.value.cles.includes(cle)
    caseACocher.focus()
  }
}
async function focaliser(cle: string) {
  const index = ordre.value.indexOf(cle)
  if (index < 0) return
  limiteLocuteurs.value = Math.max(limiteLocuteurs.value, index + 1)
  await nextTick()
  const caseACocher = [...(liste.value?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])]
    .find((element) => element.dataset.cle === cle)
  caseACocher?.focus()
}
function clavier(event: KeyboardEvent, cle: string) {
  const touches = ['ArrowUp', 'ArrowDown', 'Home', 'End', ' ', 'Escape']
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
    event.preventDefault()
    selection.value = { cles: [...ordre.value], ancre: cle }
    return
  }
  if (!touches.includes(event.key)) return
  event.preventDefault()
  if (event.key === 'Escape') {
    selection.value = { cles: [], ancre: null }
    return
  }
  if (event.key === ' ') { choisir(cle, event); return }
  const visibles = affiches.value.map((locuteur) => locuteur.cle)
  const index = visibles.indexOf(cle)
  const suivant = event.key === 'Home' ? 0 : event.key === 'End' ? visibles.length - 1
    : Math.max(0, Math.min(visibles.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))
  const cible = visibles[suivant]
  if (!cible) return
  if (event.shiftKey) choisir(cible, event)
  void focaliser(cible)
}
function toursSelectionnes(entretien: EntretienLocuteursCorpus) {
  return entretien.tours.filter((tour) => tour.cle && clesSelection.value.has(tour.cle))
}
async function ouvrir(entretienId: string, tour: Pick<TourLocuteurCorpus, 'pos'>) {
  try { await ouvrirAuSegment(entretienId, tour.pos) }
  catch (e) { erreur.value = e instanceof Error ? e.message : String(e) }
}
watch(() => donnees.value.locuteurs, (locuteurs) => {
  const presentes = new Set(locuteurs.map((l) => l.cle))
  selection.value = {
    cles: selection.value.cles.filter((cle) => presentes.has(cle)),
    ancre: selection.value.ancre && presentes.has(selection.value.ancre) ? selection.value.ancre : null,
  }
})
watch([recherche, () => tags.value.join('\n')], () => { limiteLocuteurs.value = 200 })
watch(panneau, (element) => {
  observateur?.disconnect()
  if (!element) return
  observateur = new ResizeObserver(() => { if (element.clientWidth > 720) largeur.value = borner(largeur.value) })
  observateur.observe(element)
})
watch(() => selection.value.cles.join('\n'), () => { limiteEntretiens.value = 20 })
watch(masquerNonCorrespondants, () => { limiteEntretiens.value = 20 })
watch([dossierCourantDir, idDistantCourant], () => {
  generation++
  donnees.value = vide()
  selection.value = { cles: [], ancre: null }
  effacerRecherche(); raccourcisOuverts.value = false
  masquerNonCorrespondants.value = true; statistiques.value = false; charge.value = false; erreur.value = ''
  limiteLocuteurs.value = 200; limiteEntretiens.value = 20
})
watch([visible, dossierCourantDir, idDistantCourant, revisionLocuteursCorpus, dernierTirage], () => {
  if (visible.value) void actualiser()
  else { generation++; occupe.value = false }
}, { immediate: true })
onBeforeUnmount(() => { generation++; observateur?.disconnect() })
</script>

<template>
  <section class="locuteurs-corpus" aria-label="Locuteurs du corpus" :aria-busy="occupe">
      <h2 class="sr-only">Locuteurs</h2>
      <BandeauRetourCorpus v-if="erreur" type="erreur" @fermer="erreur = ''">
        {{ erreur }}<template v-if="charge"> La liste affichée est le dernier état lisible.</template>
        <template #actions><button type="button" :disabled="occupe" @click="actualiser(true)">Réessayer</button></template>
      </BandeauRetourCorpus>
      <p v-if="idDistantCourant" role="status" class="consultation-distante">Les informations affichées proviennent de la copie présente sur cet ordinateur.<template v-if="!gesteDisponible('correctionsLocuteurs')"> Les corrections depuis le corpus ne sont pas disponibles dans son état actuel.</template><template v-if="dernierTirage"> Dernière synchronisation : <time :datetime="dernierTirage">{{ new Date(dernierTirage).toLocaleString('fr-FR') }}</time>.</template><template v-else> La date de synchronisation n’est pas connue.</template></p>
      <SuiviCorrectionsLocuteursCorpus v-if="idDistantCourant" :actif="visible" @actualiser="actualiser($event)" />
      <p v-if="occupe && !charge" role="status">Chargement des locuteurs…</p>
      <details v-if="donnees.indisponibles.length" class="sources-indisponibles">
        <summary>{{ donnees.indisponibles.length }} entretien{{ donnees.indisponibles.length > 1 ? 's' : '' }} indisponible{{ donnees.indisponibles.length > 1 ? 's' : '' }} — vue incomplète</summary>
        <ul><li v-for="source in donnees.indisponibles" :key="source.id">{{ source.titre }} : {{ source.raison }}</li></ul>
      </details>
      <div v-if="charge" ref="panneau" class="vue-locuteurs" :class="'densite-' + densite" :style="{ '--largeur-locuteurs': largeur + 'px' }">
        <aside class="repertoire-locuteurs" aria-label="Liste des locuteurs">
          <div class="actions-selection" role="group" aria-label="Actions des locuteurs">
            <CorrectionsLocuteursCorpus v-if="visible" :key="dossierCourantDir ?? ''" :selection="selectionnes" :indisponible="occupe || !!erreur || !!donnees.indisponibles.length"
              @termine="apresCorrection" @ouvrir="ouvrirConflit" />
            <button v-if="selectionnes.length" type="button" title="Statistiques" :aria-expanded="statistiques" @click="statistiques = !statistiques"><IconeActionLocuteur action="statistiques" /><span class="sr-only">Statistiques</span></button>
            <button type="button" title="Raccourcis clavier" aria-label="Raccourcis clavier de la sélection" :aria-expanded="raccourcisOuverts" @click="raccourcisOuverts = !raccourcisOuverts"><IconeActionLocuteur action="clavier" /></button>
            <button type="button" title="Actualiser" :disabled="occupe" @click="actualiser(true)"><IconeActionLocuteur action="actualiser" /><span class="sr-only">Actualiser</span></button>
          </div>
          <div v-if="raccourcisOuverts" class="aide-selection">
            <p>C’est ici possible de déclarer qu’un même locuteur est dans plusieurs entretiens.</p>
            <p>Cochez les cases concernées. Une fois que deux cases sont cochées, un bouton flèche en haut vous permet d’indiquer que c’est le même locuteur.</p>
            <p>Après une association, il reste possible de dissocier avec le bouton flèche correspondant.</p>
            <p>Au niveau des raccourcis clavier, Maj-clic coche une plage.</p>
            <p>Échap décoche tout.</p>
          </div>
          <label class="recherche-locuteurs">Rechercher un nom ou un entretien<input ref="champRecherche" v-model="recherche" type="search" placeholder="Entrée pour ajouter un tag" @keydown.enter="ajouterTag" /></label>
          <ul v-if="tags.length" class="tags-recherche" aria-label="Recherches combinées avec OU"><li v-for="tag in tags" :key="tag">{{ tag }}<button type="button" :aria-label="`Retirer le tag ${tag}`" @click="retirerTag(tag)">×</button></li></ul>
          <p v-if="tags.length > 1" class="aide-selection">Résultats correspondant à au moins un tag.</p>
          <button v-if="tags.length || recherche" class="effacer-recherche" type="button" @click="effacerRecherche">Effacer la recherche</button>
          <p class="compteur-selection" role="status">{{ filtres.length }} résultat{{ filtres.length > 1 ? 's' : '' }} · {{ selectionnes.length }} sélectionné{{ selectionnes.length > 1 ? 's' : '' }}<template v-if="nombreMasques">, dont {{ nombreMasques }} masqué{{ nombreMasques > 1 ? 's' : '' }} par la recherche</template></p>
          <details v-if="entretiensAVerifier.length" class="verification-locuteurs">
            <summary>Certains locuteurs nécessitent une vérification dans leur entretien.</summary>
            <p>Entretiens concernés :</p>
            <ul><li v-for="p in entretiensAVerifier" :key="p.entretienId">{{ p.entretienTitre }}</li></ul>
          </details>
          <div ref="liste" class="liste-locuteurs" role="group" aria-label="Locuteurs">
            <div v-for="locuteur in affiches" :key="locuteur.cle" class="ligne-locuteur"
              :class="{ selectionne: clesSelection.has(locuteur.cle) }"
              @click="choisirAuClic(locuteur.cle, $event)" @keydown="clavier($event, locuteur.cle)">
              <input type="checkbox" :data-cle="locuteur.cle" :checked="clesSelection.has(locuteur.cle)" :aria-label="locuteur.nom" />
              <span class="libelle-locuteur">
                <strong :title="locuteur.nom"><span v-if="clesSelection.has(locuteur.cle)" class="pastille" :style="{ background: couleurs[locuteur.cle] }"></span>{{ locuteur.nom }}</strong>
                <InformationsLocuteurCorpus :locuteur="locuteur" :variables="variables" :actif="visible" />
              </span>
            </div>
          </div>
          <p v-if="!affiches.length">{{ recherche || tags.length ? 'Aucun locuteur ne correspond à la recherche.' : donnees.indisponibles.length ? 'Aucun locuteur disponible dans les entretiens lisibles.' : 'Aucun locuteur dans les entretiens du corpus.' }}</p>
          <button v-if="affiches.length < filtres.length" type="button" @click="limiteLocuteurs += 200">Afficher les locuteurs suivants ({{ filtres.length - affiches.length }})</button>
        </aside>
        <div class="separateur-locuteurs" role="separator" tabindex="0" aria-label="Largeur de la liste des locuteurs" aria-orientation="vertical" :aria-valuenow="Math.round(largeur)" :aria-valuemin="240" :aria-valuemax="600"
          @pointerdown="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)" @pointermove="redimensionner" @pointerup="terminer" @pointercancel="terminer" @keydown="ajuster"></div>
        <section class="interventions-locuteurs" aria-label="Interventions dans les entretiens">
          <div class="outils-interventions">
            <label class="masquer-entretiens"><input v-model="masquerNonCorrespondants" type="checkbox" /> Masquer les entretiens qui ne correspondent pas</label>
            <ZoomEntretiens class="zoom-locuteurs" libelle="Densité des entretiens et des locuteurs" />
          </div>
          <div class="contenu-interventions">
            <ul class="legende-locuteurs" aria-label="Locuteurs sélectionnés" :aria-hidden="!selectionnes.length">
              <li v-for="locuteur in selectionnes.slice(0, 20)" :key="locuteur.cle"><span class="pastille" :style="{ background: couleurs[locuteur.cle] }" aria-hidden="true"></span>{{ locuteur.nom }}</li>
              <li v-if="selectionnes.length > 20">Et {{ selectionnes.length - 20 }} autres locuteurs.</li>
            </ul>
            <StatistiquesSelectionLocuteurs v-if="statistiques && selectionnes.length" :selection="selectionnes" :entretiens="donnees.entretiens" :couleurs="couleurs" :incomplet="!!donnees.indisponibles.length" @ouvrir="ouvrirConflit" />
            <div class="cartes-interventions">
              <article v-for="entretien in entretiensAffiches" :key="entretien.id" class="entretien-interventions" :data-entretien-id="entretien.id">
                <h3><span class="titre-entretien" :title="entretien.titre">{{ entretien.titre }}</span><span v-if="selectionnes.length" class="compte-interventions"> ({{ toursSelectionnes(entretien).length }}<template v-if="densite !== 'tres-compact'"> intervention{{ toursSelectionnes(entretien).length !== 1 ? 's' : '' }}</template>)</span></h3>
                <BarreInterventionsLocuteurs :titre="entretien.titre" :tours="entretien.tours" :couleurs="couleurs" :source="urlWaveform(entretien.id)" @ouvrir="ouvrir(entretien.id, $event)" />
                <p v-if="!entretien.tours.length">Aucune prise de parole à afficher.</p>
              </article>
            </div>
            <p v-if="!entretiens.length">{{ donnees.indisponibles.length ? 'Aucun entretien lisible à afficher.' : 'Aucun entretien à afficher.' }}</p>
            <button v-if="entretiensAffiches.length < entretiens.length" type="button" @click="limiteEntretiens += 20">Afficher les entretiens suivants ({{ entretiens.length - entretiensAffiches.length }})</button>
          </div>
        </section>
      </div>
  </section>
</template>

<style scoped>
.locuteurs-corpus { min-width: 0; }
.vue-locuteurs { display: grid; grid-template-columns: var(--largeur-locuteurs) 6px minmax(0, 1fr); gap: 12px; margin-top: 1rem; height: calc(100vh - 270px); min-height: 360px; }
.repertoire-locuteurs { display: flex; flex-direction: column; min-height: 0; overflow: auto; border: 1px solid #dce2ec; border-radius: 8px; padding: .8rem; }
.repertoire-locuteurs > :not(.liste-locuteurs) { flex-shrink: 0; }
.separateur-locuteurs { background: #e8edf5; cursor: col-resize; touch-action: none; border-radius: 5px; }
.separateur-locuteurs:focus-visible { outline: 2px solid #356ac3; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.tags-recherche { display: flex; gap: .3rem; flex-wrap: wrap; padding: 0; margin: .5rem 0; list-style: none; }
.tags-recherche li { display: flex; align-items: center; gap: .2rem; border-radius: 12px; background: #e8effb; padding: .1rem .4rem; font-size: .8rem; overflow-wrap: anywhere; }
.tags-recherche button { border: 0; background: transparent; }
.compteur-selection { font-size: .8rem; font-weight: 600; }
.verification-locuteurs { font-size: .8rem; margin-bottom: .7rem; }
.verification-locuteurs ul { padding-left: 1rem; }
.effacer-recherche { align-self: flex-start; font-size: .75rem; }
.recherche-locuteurs { display: flex; flex-direction: column; gap: .35rem; font-size: .85rem; }
.recherche-locuteurs input { width: 100%; box-sizing: border-box; padding: .5rem; border: 1px solid #aebbd0; border-radius: 5px; }
.aide-selection { color: #5d6878; font-size: .8rem; }
.aide-selection p { margin: .35rem 0; }
.liste-locuteurs { min-height: 100px; overflow-y: auto; display: flex; flex-direction: column; gap: var(--ecart-cartes, .25rem); flex: 1; }
.liste-locuteurs .pastille { margin-right: .3rem; }
.ligne-locuteur { box-sizing: border-box; height: var(--h-carte, 67px); flex-shrink: 0; display: flex; align-items: center; gap: .5rem; border: 1px solid transparent; padding: .4rem .6rem; border-radius: 5px; cursor: pointer; user-select: none; }
.ligne-locuteur input { flex-shrink: 0; margin: 0; accent-color: #356ac3; cursor: pointer; }
.libelle-locuteur { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: .2rem; }
.ligne-locuteur.selectionne { background: #e8effb; border-color: #7197cf; }
.ligne-locuteur:hover { background: #f1f5fb; }
.liste-locuteurs strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.interventions-locuteurs { min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 3px; }
.outils-interventions { flex: none; display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: .5rem 1rem; margin-bottom: .6rem; }
.masquer-entretiens { display: inline-flex; align-items: center; gap: .35rem; color: #555; font-size: .8rem; cursor: pointer; }
.masquer-entretiens input { margin: 0; }
.zoom-locuteurs { padding-right: 0; font-size: .8rem; }
.contenu-interventions { flex: 1; min-height: 0; overflow-y: auto; padding: 3px; }
.densite-compact .ligne-locuteur { padding: 0 .5rem; font-size: .85rem; line-height: 1.1; }
.densite-compact .libelle-locuteur { gap: 0; }
.densite-tres-compact .ligne-locuteur { padding: 0 .4rem; gap: .35rem; font-size: .75rem; }
.densite-tres-compact .libelle-locuteur { flex-direction: row; align-items: center; gap: .4rem; }
.densite-tres-compact .libelle-locuteur strong { flex: 0 1 auto; max-width: 50%; min-width: 0; }
.densite-tres-compact :deep(.informations-locuteur) { flex: 1; min-width: 0; font-size: .68rem; gap: .25rem; }
.densite-tres-compact .ligne-locuteur .pastille { width: .55rem; height: .55rem; }
.actions-selection { margin-bottom: .7rem; min-height: 36px; }
.actions-selection :deep(.bandeau-retour) { flex-basis: 100%; flex-shrink: 0; margin-bottom: 0; }
.actions-selection > button[type=button], .actions-selection :deep(.actions-correction > button) { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; padding: .3rem; border: 1px solid #bfcbdc; border-radius: 5px; background: #fff; }
.actions-selection > button:hover, .actions-selection :deep(.actions-correction > button:hover) { background: #f0f5fc; }
.actions-selection button[aria-expanded=true] { background: #e8effb; border-color: #7197cf; }
.actions-selection { display: flex; flex-wrap: wrap; gap: .3rem; align-items: center; font-size: .8rem; }
.legende-locuteurs { box-sizing: border-box; min-height: calc(1.25em + 4px); padding: 2px 0; margin: 0 0 .7rem; max-height: 4.5rem; overflow-y: auto; list-style: none; display: flex; flex-wrap: wrap; align-items: center; gap: .7rem; font-size: .85rem; line-height: 1.25; }
.legende-locuteurs li { display: flex; align-items: center; gap: .3rem; max-width: 100%; overflow-wrap: anywhere; }
.legende-locuteurs .pastille { flex: none; }
.pastille { display: inline-block; width: .75rem; height: .75rem; border-radius: 50%; }
.cartes-interventions { display: flex; flex-direction: column; gap: var(--ecart-cartes, .5rem); }
.entretien-interventions { box-sizing: border-box; flex-shrink: 0; display: flex; flex-direction: column; gap: .3rem; padding: .3rem .5rem; border: 1px solid #e0e0ea; border-radius: 6px; background: #fff; }
.entretien-interventions h3 { display: flex; flex: none; gap: .3rem; margin: 0; font-size: .85rem; min-width: 0; }
/* Le titre garde sa propre place sans réduire la hauteur de l’onde. */
.entretien-interventions .spectro-cadre { box-sizing: border-box; flex: none; height: calc(18px + (var(--h-carte, 67px) - 22px) * .4); }
.entretien-interventions > p { margin: 0; font-size: .7rem; }
.densite-compact .entretien-interventions { gap: .15rem; padding: 1px .4rem; }
.densite-compact .entretien-interventions h3 { font-size: .78rem; line-height: 1.1; }
.densite-compact .compte-interventions, .densite-tres-compact .compte-interventions { font-size: .68rem; }
.densite-tres-compact .entretien-interventions { position: relative; padding: 1px; gap: 0; }
.densite-tres-compact .entretien-interventions h3 { position: absolute; left: .5rem; top: 50%; transform: translateY(-50%); z-index: 2; max-width: 65%; padding: 0 .2rem; color: #263344; font-size: .72rem; font-weight: 700; text-shadow: 0 0 2px #fff, 0 1px 3px #ffffffbf; pointer-events: none; transition: opacity .12s; }
.densite-tres-compact .entretien-interventions:hover h3, .densite-tres-compact .entretien-interventions:focus-within h3 { opacity: 0; }
.densite-tres-compact .entretien-interventions > p { display: none; }
.titre-entretien { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.compte-interventions { flex: none; white-space: nowrap; font-weight: 400; }
.sources-indisponibles { margin-top: .7rem; }
button { padding: .4rem .6rem; cursor: pointer; }
button:focus-visible, input:focus-visible { outline: 2px solid #356ac3; outline-offset: 2px; }
button:disabled { cursor: default; opacity: .6; }
@media (prefers-reduced-motion: reduce) { .densite-tres-compact .entretien-interventions h3 { transition: none; } }
@media (max-width: 720px) { .vue-locuteurs { grid-template-columns: minmax(0, 1fr); height: auto; } .separateur-locuteurs { display: none; } .liste-locuteurs { max-height: 35vh; } .interventions-locuteurs, .contenu-interventions { overflow: visible; } }
</style>
