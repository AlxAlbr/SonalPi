<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { CONFIGURATION_PREDETECTION_INITIALE, ErreurPredetection, type CodeErreurPredetection } from '../../../../shared/predetection/types'
import type { BilanPredetection, ElementBilanPredetection, EvenementPredetection, PreparationPredetection } from '../../../../shared/predetection/api'
import { nettoyerMessage } from '../../../erreurs'

const props = defineProps<{ contexte: number; disponible: boolean }>()
const emit = defineEmits<{ fermer: []; activite: [valeur: boolean]; termine: [bilan: BilanPredetection] }>()
const configuration = ref({ ...CONFIGURATION_PREDETECTION_INITIALE })
const cle = ref('')
const clePresente = ref(false)
const revisionReglages = ref('')
const urlCle = ref('')
const stockageSecurise = ref(false)
const preparation = ref<PreparationPredetection | null>(null)
const selection = ref<string[]>([])
const confirme = ref(false)
const occupe = ref(false)
const analyseEnCours = ref(false)
const annulationDemandee = ref(false)
const progression = ref<EvenementPredetection | null>(null)
const bilan = ref<BilanPredetection | null>(null)
const erreur = ref<string | null>(null)
const information = ref('')
const boite = ref<HTMLElement | null>(null)
const ouverts = ref<Record<string, boolean>>({})
let vivant = true
let focusAvant: HTMLElement | null = null
let desabonner: (() => void) | undefined
const urlNormalisee = computed(() => configuration.value.urlApi.trim().replace(/\/$/u, ''))
const cleDisponible = computed(() => !!cle.value || (clePresente.value && urlCle.value === urlNormalisee.value))
const disponibles = computed(() => preparation.value?.entretiens.filter((e) => e.disponible) ?? [])
const peutLancer = computed(() => !occupe.value && props.disponible && !!preparation.value && !!selection.value.length &&
  !!configuration.value.modele.trim() && cleDisponible.value && confirme.value && (!httpDistant.value || configuration.value.autoriserHttp))
const rubriques = computed(() => [
  { id: 'a-remplacer', titre: 'À remplacer' },
  { id: 'a-examiner', titre: 'À examiner' },
  { id: 'non-retenu', titre: 'Examiné mais non retenu' },
].map((r) => ({ ...r, elements: bilan.value?.elements.filter((e) => e.classement === r.id && e.statut !== 'obstacle') ?? [] })))
const obstacles = computed(() => bilan.value?.elements.filter((e) => e.statut === 'obstacle') ?? [])
const titres = computed(() => new Map(preparation.value?.entretiens.map((e) => [e.id, e.titre]) ?? []))
const resume = computed(() => {
  const b = bilan.value
  if (!b) return ''
  const regles = `${b.reglesCreees} ${b.reglesCreees > 1 ? 'règles créées' : 'règle créée'}`
  const entretiens = b.entretiensAnalyses === b.entretiensSelectionnes
    ? `${b.entretiensAnalyses} entretien${b.entretiensAnalyses > 1 ? 's' : ''} analysé${b.entretiensAnalyses > 1 ? 's' : ''}`
    : `${b.entretiensAnalyses} / ${b.entretiensSelectionnes} entretiens analysés`
  return `${b.enregistrementNonConfirme ? 'Création des règles non confirmée' : regles} · ${entretiens}`
})
const resumeApplications = computed(() => {
  const b = bilan.value
  if (!b) return ''
  if (b.applications.some((a) => a.etat === 'non-confirmee')) {
    return `${b.occurrencesAppliquees} occurrence(s) confirmée(s) · D’autres modifications restent à vérifier`
  }
  return `${b.occurrencesAppliquees} occurrence${b.occurrencesAppliquees > 1 ? 's' : ''} pseudonymisée${b.occurrencesAppliquees > 1 ? 's' : ''}` +
    (b.occurrencesAVerifier === null ? ' · Vérification restante à consulter' : ` · ${b.occurrencesAVerifier} à vérifier`)
})
const applicationsAVerifier = computed(() => bilan.value?.applications.filter((a) => a.etat !== 'appliquee') ?? [])
const httpDistant = computed(() => {
  try { const u = new URL(configuration.value.urlApi); return u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) }
  catch { return false }
})
const avancement = computed(() => progression.value?.phase === 'application' ? 'Pseudonymisation des cas clairs…'
  : progression.value?.phase === 'enregistrement' ? 'Enregistrement des règles…'
  : progression.value?.phase === 'analyse' ? `${progression.value.traites ?? 0} / ${progression.value.total ?? 0} fragments analysés`
    : 'Préparation des textes…')

watch(occupe, (valeur) => emit('activite', valeur), { flush: 'sync' })
function message(e: unknown) { return e instanceof Error ? nettoyerMessage(e) : 'L’analyse n’a pas pu être terminée.' }
async function sauvegarder() {
  const resultat = await window.sonal.predetection.enregistrer({ ...configuration.value }, cle.value || undefined)
  if (!vivant) return
  configuration.value = resultat.configuration
  revisionReglages.value = resultat.revision
  cle.value = ''
  clePresente.value = resultat.clePresente
  urlCle.value = resultat.configuration.urlApi
  stockageSecurise.value = resultat.stockageSecurise
}
async function tester() {
  if (occupe.value || !cleDisponible.value) return
  occupe.value = true; erreur.value = null; information.value = ''
  try { await sauvegarder(); if (vivant) await window.sonal.predetection.tester(); if (vivant) information.value = 'Connexion réussie. Aucun texte du corpus n’a été envoyé.' }
  catch (e) { if (vivant) erreur.value = message(e) }
  finally { if (vivant) occupe.value = false }
}
async function lancer() {
  if (!peutLancer.value || !preparation.value) return
  occupe.value = true; analyseEnCours.value = true; erreur.value = null; information.value = ''; annulationDemandee.value = false
  try {
    await sauvegarder()
    if (!vivant) return
    const resultat = await window.sonal.predetection.lancer({ preparationId: preparation.value.id, revisionReglages: revisionReglages.value, entretiens: [...selection.value], confirme: true })
    if (vivant) { bilan.value = resultat; emit('termine', resultat) }
  } catch (e) { if (vivant) erreur.value = message(e) }
  finally { if (vivant) { occupe.value = false; analyseEnCours.value = false } }
}
async function annuler() {
  if (!preparation.value || annulationDemandee.value) return
  annulationDemandee.value = true
  try { await window.sonal.predetection.annuler(preparation.value.id) }
  catch { if (vivant) { annulationDemandee.value = false; erreur.value = 'L’arrêt n’a pas été confirmé. Réessayez.' } }
}
function toutSelectionner() { selection.value = selection.value.length === disponibles.value.length ? [] : disponibles.value.map((e) => e.id) }
function statut(element: ElementBilanPredetection) {
  return element.statut === 'cree' ? 'Règle créée' : element.statut === 'existante' ? 'Règle déjà présente'
    : element.statut === 'signalement' ? 'Signalement, sans règle' : ''
}
function ouvrirRubrique(e: Event, id: string) { ouverts.value[id] = (e.currentTarget as HTMLDetailsElement).open }
function clavier(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!occupe.value) emit('fermer'); return }
  if (e.key !== 'Tab') return
  const controles = [...(boite.value?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary, a[href]') ?? [])]
    .filter((e) => !e.closest('details:not([open])') || e.tagName === 'SUMMARY' && e.parentElement === e.closest('details:not([open])'))
  const premier = controles[0], dernier = controles.at(-1)
  if (!premier) { e.preventDefault(); boite.value?.focus() }
  else if (e.shiftKey && (document.activeElement === premier || document.activeElement === boite.value)) { e.preventDefault(); dernier?.focus() }
  else if (!e.shiftKey && (document.activeElement === dernier || document.activeElement === boite.value)) { e.preventDefault(); premier.focus() }
}
watch(() => props.contexte, () => { void annuler(); emit('fermer') })
onMounted(async () => {
  focusAvant = document.activeElement as HTMLElement
  boite.value?.focus()
  occupe.value = true
  desabonner = window.sonal.predetection.surProgression((etat) => {
    if (vivant && etat.operationId === preparation.value?.id) progression.value = etat
  })
  try {
    const [reglages, perimetre] = await Promise.all([window.sonal.predetection.reglages(), window.sonal.predetection.preparer()])
    if (!vivant) { void window.sonal.predetection.annuler(perimetre.id); return }
    configuration.value = reglages.configuration; clePresente.value = reglages.clePresente
    revisionReglages.value = reglages.revision
    urlCle.value = reglages.configuration.urlApi; stockageSecurise.value = reglages.stockageSecurise
    preparation.value = perimetre; selection.value = perimetre.entretiens.filter((e) => e.disponible).map((e) => e.id)
  } catch (e) { if (vivant) erreur.value = message(e) }
  finally { if (vivant) { occupe.value = false; await nextTick(); boite.value?.focus() } }
})
onUnmounted(() => {
  vivant = false; cle.value = ''; desabonner?.(); emit('activite', false)
  if (preparation.value) void window.sonal.predetection.annuler(preparation.value.id).catch(() => undefined)
  if (focusAvant?.isConnected) focusAvant.focus()
})
</script>

<template>
  <div class="ia-fond" role="dialog" aria-modal="true" aria-labelledby="ia-titre" @keydown="clavier">
    <section ref="boite" class="ia-boite" tabindex="-1" :aria-busy="occupe">
      <header><h3 id="ia-titre">Prédétecter avec l’IA</h3><button :disabled="occupe" @click="emit('fermer')">Fermer</button></header>
      <p v-if="erreur" class="ia-erreur" role="alert">{{ erreur }}</p>
      <template v-if="bilan">
        <p class="ia-resume"><strong>{{ resumeApplications }}</strong></p>
        <p>{{ resume }}</p>
        <p class="ia-secondaire">Les compteurs concernent les nouvelles règles et les versions analysées, pas tous les éléments identifiants du corpus.</p>
        <p v-if="bilan.etat !== 'complete'" role="status" class="ia-attention">{{ bilan.etat === 'annulee' ? 'Analyse arrêtée.' : 'Analyse partielle.' }} {{ bilan.enregistrementNonConfirme ? 'Des règles ont peut-être été enregistrées. Actualisez le corpus avant de relancer.' : 'Les règles et occurrences déjà enregistrées sont conservées.' }}</p>
        <details v-for="rubrique in rubriques" :key="rubrique.id" class="ia-rubrique" @toggle="ouvrirRubrique($event, rubrique.id)">
          <summary>{{ rubrique.titre }} <strong>{{ rubrique.elements.length }}</strong></summary>
          <template v-if="ouverts[rubrique.id]">
            <p v-if="rubrique.id === 'non-retenu'" class="ia-secondaire">Éléments écartés par l’IA, sans création de règle.</p>
            <p v-if="!rubrique.elements.length">Aucun élément.</p>
            <ul><li v-for="element in rubrique.elements" :key="element.id">
              <div><strong>{{ element.extraits.join(' + ') }}</strong><template v-if="element.remplacement"> → {{ element.remplacement }}</template> <span class="ia-secondaire">{{ statut(element) }}</span></div>
              <p v-if="element.collisionsPseudos" class="ia-secondaire">Ce pseudonyme est aussi utilisé pour un autre élément. Vérifiez qu’il convient.</p>
              <details><summary>Pourquoi ?</summary><p>{{ element.raison }}</p>
                <div v-for="(origine, i) in element.origines" :key="i"><small>{{ titres.get(origine.entretienId) ?? origine.entretienId }}</small>
                  <blockquote v-for="(preuve, j) in origine.preuves" :key="j">{{ preuve.avant }}<mark>{{ preuve.texte }}</mark>{{ preuve.apres }}</blockquote>
                </div>
              </details>
            </li></ul>
          </template>
        </details>
        <details v-if="obstacles.length || bilan.echecsAnalyse || bilan.entretiensVides" class="ia-attention">
          <summary>{{ obstacles.length }} élément(s) non intégré(s)<template v-if="bilan.echecsAnalyse"> · {{ bilan.echecsAnalyse }} fragment(s) en échec</template><template v-if="bilan.entretiensVides"> · {{ bilan.entretiensVides }} entretien(s) vide(s)</template></summary>
          <ul><li v-for="element in obstacles" :key="element.id">{{ element.extraits.join(' + ') }} : {{ element.motif }}</li>
            <li v-for="code in bilan.erreursAnalyse" :key="code">{{ new ErreurPredetection(code as CodeErreurPredetection).message }}</li>
          </ul>
        </details>
        <details v-if="applicationsAVerifier.length" class="ia-attention">
          <summary>{{ applicationsAVerifier.length }} entretien(s) avec des applications à vérifier</summary>
          <ul><li v-for="application in applicationsAVerifier" :key="application.entretienId">{{ titres.get(application.entretienId) ?? application.entretienId }} : {{ application.motif }}</li></ul>
        </details>
        <p>Les cas incertains et les autres correspondances sans décision restent <strong>À anonymiser</strong> dans le panneau habituel. Le texte original et vos choix précédents sont conservés.</p>
        <p class="ia-secondaire">L’IA peut oublier des éléments ou se tromper. Ce bilan n’est pas une garantie d’anonymat.</p>
      </template>
      <template v-else-if="analyseEnCours">
        <p role="status">{{ annulationDemandee ? 'Arrêt demandé…' : avancement }}</p>
        <progress v-if="progression?.total" :value="progression.traites ?? 0" :max="progression.total" aria-label="Progression de l’analyse" />
        <p>Les cas clairs sont pseudonymisés dans les entretiens analysés. Les cas incertains restent à vérifier.</p>
        <button :disabled="annulationDemandee" @click="annuler">Arrêter</button>
      </template>
      <template v-else>
        <p>Repérer les éléments identifiants, créer leurs règles et pseudonymiser les cas clairs. Les cas incertains resteront à vérifier.</p>
        <fieldset :disabled="occupe"><legend>Service Open WebUI</legend>
          <label>URL de l’API <input v-model="configuration.urlApi" type="url" placeholder="https://mon-service/api" autocomplete="off" /></label>
          <label v-if="httpDistant" class="ia-consentement ia-attention"><input v-model="configuration.autoriserHttp" type="checkbox" /> J’accepte cette connexion non chiffrée : la clé et les textes peuvent être lus pendant leur transmission. Préférez HTTPS.</label>
          <label>Clé d’accès <input v-model="cle" type="password" :placeholder="cleDisponible && !cle ? 'Clé déjà enregistrée' : 'Saisir une clé'" autocomplete="off" /></label>
          <p v-if="!stockageSecurise" class="ia-secondaire">La clé restera uniquement en mémoire pendant cette session.</p>
          <label>Modèle <input v-model="configuration.modele" autocomplete="off" /></label>
          <label>Fenêtre contextuelle (tokens) <input v-model.number="configuration.contexteTokens" type="number" min="2048" max="2000000" step="1" /></label>
          <details><summary>Réglages avancés</summary>
            <label>Réserve de réponse (tokens) <input v-model.number="configuration.sortieTokens" type="number" min="256" max="32768" /></label>
            <label>Délai maximum par fragment (ms) <input v-model.number="configuration.delaiMs" type="number" min="1000" max="600000" /></label>
            <p class="ia-secondaire">Le découpage utilise une estimation conservatrice, pas le tokenizer du modèle. Utilisez de préférence HTTPS.</p>
          </details>
          <button :disabled="!cleDisponible || !configuration.modele.trim() || (httpDistant && !configuration.autoriserHttp)" @click="tester">Tester la connexion sans envoyer le corpus</button>
          <p v-if="information" role="status">{{ information }}</p>
        </fieldset>
        <fieldset :disabled="occupe || !preparation"><legend>Entretiens à analyser</legend>
          <button type="button" @click="toutSelectionner">{{ selection.length === disponibles.length ? 'Tout désélectionner' : 'Tout sélectionner' }}</button>
          <div class="ia-selection"><label v-for="entretien in preparation?.entretiens" :key="entretien.id">
            <input v-model="selection" type="checkbox" :value="entretien.id" :disabled="!entretien.disponible" />{{ entretien.titre }}<small v-if="!entretien.disponible"> — indisponible</small>
          </label></div>
          <p v-if="preparation && !disponibles.length">Aucun entretien disponible. Vérifiez le contenu du corpus, puis rouvrez cette fenêtre.</p>
        </fieldset>
        <p class="ia-secondaire">L’analyse utilise la version enregistrée ou publiée des entretiens, même s’ils sont ouverts. Enregistrez d’abord vos changements si vous souhaitez les inclure. Un entretien en cours d’édition pourra rester à vérifier plutôt qu’être modifié automatiquement.</p>
        <p>Les transcriptions sélectionnées seront envoyées à <strong>{{ configuration.urlApi }}</strong> et au fournisseur du modèle configuré sur cette instance. Vérifiez leurs conditions de confidentialité.</p>
        <label class="ia-consentement"><input v-model="confirme" type="checkbox" :disabled="occupe" /> J’autorise cet envoi, la création des nouvelles règles et la pseudonymisation des cas clairs dans les entretiens sélectionnés. Les autres correspondances, y compris dans le reste du corpus, resteront à vérifier.</label>
        <footer><button :disabled="!peutLancer" @click="lancer">Analyser et pseudonymiser les cas clairs</button></footer>
      </template>
    </section>
  </div>
</template>

<style scoped>
.ia-fond { position: fixed; inset: 0; z-index: 220; background: #0006; display: grid; place-items: center; padding: 1rem; }
.ia-boite { background: var(--fond-panneau, white); color: var(--texte, #222); width: min(760px, 95vw); max-height: 90vh; overflow: auto; padding: 1.25rem; border-radius: 8px; box-shadow: 0 8px 32px #0004; }
header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
h3 { margin: 0; }
fieldset { margin: 1rem 0; padding: .8rem; border: 1px solid #9996; border-radius: 5px; }
fieldset > label, details > label { display: grid; grid-template-columns: minmax(160px, 1fr) 2fr; align-items: center; gap: .75rem; margin: .5rem 0; }
input:not([type=checkbox]) { min-width: 0; padding: .35rem; }
.ia-selection { max-height: 180px; overflow: auto; margin-top: .5rem; }
.ia-selection label, .ia-consentement { display: flex; align-items: baseline; gap: .5rem; margin: .35rem 0; }
.ia-consentement, fieldset > .ia-consentement { display: flex; margin: 1rem 0; }
.ia-rubrique { border-bottom: 1px solid #9995; padding: .6rem 0; }
summary { cursor: pointer; }
.ia-rubrique > summary strong { float: right; }
.ia-secondaire { font-size: .9em; opacity: .8; }
.ia-erreur { color: #a02222; }
.ia-attention { background: #b9851520; padding: .65rem; margin: .75rem 0; }
.ia-resume { font-size: 1.1em; }
li { margin: .6rem 0; }
blockquote { margin: .4rem 0 .8rem 1rem; border-left: 2px solid #9996; padding-left: .5rem; }
progress { width: 100%; }
footer { display: flex; justify-content: flex-end; margin-top: 1rem; }
button { cursor: pointer; padding: .4rem .7rem; }
button:disabled { cursor: default; }
@media (max-width: 600px) { fieldset > label, details > label { grid-template-columns: 1fr; gap: .2rem; } }
</style>
