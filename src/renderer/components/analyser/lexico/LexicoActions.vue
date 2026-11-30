<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import type { LigneLexico } from '../../../../shared/lexico/types'
import { compterConcatenationsLexico, normaliserFormeLexico } from '../../../../shared/lexico/traitements'
import LexicoTraitementsAppliques from './LexicoTraitementsAppliques.vue'

// Barre de traitement lexical au-dessus du tableau : les actions restent visibles,
// grisées tant que les formes cochées ne permettent pas de les utiliser.
// Chaque action est enregistrée dans le corpus et peut être annulée.
const props = defineProps<{
  /** Formes cochées, dans l'ordre des clics. */
  formes: string[]
  lignes: LigneLexico[]
}>()
const emit = defineEmits<{ vider: [] }>()
const {
  traitementsLexico, historiqueTraitementsLexico, enregistrementTraitementsLexico, occurrencesLexico, lectureSeule,
  ajouterMotsOutilsLexico, regrouperFormesLexico, ajouterConcatenationLexico, annulerTraitementLexico,
} = utiliserSonal()

const edition = ref<'regroupement' | 'concatenation' | null>(null)
const nomRegroupement = ref('')
const nomConcatenation = ref('')
const message = ref<{ texte: string; annulable: boolean } | null>(null)
const fenetreOuverte = ref(false)
const occupe = computed(() => lectureSeule.value || enregistrementTraitementsLexico.value)

watch(() => props.formes.join('\0'), () => { edition.value = null })

/** La forme la plus fréquente parmi les cochées sert de nom de regroupement proposé. */
const formePrincipale = computed(() => {
  const frequences = new Map(props.lignes.map((ligne) => [ligne.forme, ligne.occurrences]))
  return [...props.formes].sort((a, b) => (frequences.get(b) ?? 0) - (frequences.get(a) ?? 0))[0] ?? ''
})
const sequence = computed(() => props.formes.map(normaliserFormeLexico).filter(Boolean))
const suitesTrouvees = computed(() => compterConcatenationsLexico(occurrencesLexico.value, sequence.value))
const nombreTraitements = computed(() => traitementsLexico.value.motsOutils.length
  + traitementsLexico.value.regroupements.length
  + traitementsLexico.value.concatenations.length)
const raisonGrisee = computed(() => lectureSeule.value ? 'Ce corpus est en lecture seule.' : '')

async function executer(action: () => Promise<void>, succes: string, annulable = true): Promise<boolean> {
  message.value = null
  try {
    await action()
    message.value = { texte: succes, annulable }
    return true
  } catch (erreur) {
    message.value = { texte: erreur instanceof Error ? erreur.message : String(erreur), annulable: false }
    return false
  }
}

function ouvrirRegroupement() {
  nomRegroupement.value = formePrincipale.value
  edition.value = edition.value === 'regroupement' ? null : 'regroupement'
}
async function regrouper() {
  const nom = nomRegroupement.value
  if (await executer(() => regrouperFormesLexico(props.formes, nom), `Formes regroupées sous « ${normaliserFormeLexico(nom)} ».`)) {
    edition.value = null
    emit('vider')
  }
}
async function marquerMotsOutils() {
  const total = props.formes.length
  const succes = await executer(() => ajouterMotsOutilsLexico(props.formes),
    total > 1 ? `${total} formes retirées du tableau comme mots outils.` : 'Forme retirée du tableau comme mot outil.')
  if (succes) emit('vider')
}
function ouvrirConcatenation() {
  nomConcatenation.value = sequence.value.join(' ')
  edition.value = edition.value === 'concatenation' ? null : 'concatenation'
}
async function concatener() {
  const suite = sequence.value.join(' ')
  if (await executer(() => ajouterConcatenationLexico(sequence.value, nomConcatenation.value), `« ${suite} » est désormais compté comme une seule forme.`)) {
    edition.value = null
    emit('vider')
  }
}
async function annuler() {
  await executer(annulerTraitementLexico, 'Dernière modification annulée.', false)
}
</script>

<template>
  <section class="actions-lexico" aria-label="Traitement lexical">
    <div class="barre">
      <span class="compte" role="status">
        <template v-if="formes.length">{{ formes.length }} cochée{{ formes.length > 1 ? 's' : '' }} · <button class="lien" @click="emit('vider')">décocher</button></template>
        <template v-else>Cochez des formes pour les traiter</template>
      </span>
      <div class="paire">
      <button :disabled="occupe || !formes.length" :title="raisonGrisee || (formes.length ? '' : 'Cochez au moins une forme')" :aria-expanded="edition === 'regroupement'" @click="ouvrirRegroupement">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h5l4 6-4 6H4m9-6h7m-3-3 3 3-3 3" /></svg>
        <span>Regrouper…</span>
      </button>
      <button :disabled="occupe || !formes.length" :title="raisonGrisee || (formes.length ? '' : 'Cochez au moins une forme')" @click="marquerMotsOutils">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z" /><circle cx="12" cy="12" r="2.5" /><path d="M4 20 20 4" /></svg>
        <span>Marquer mots outils</span>
      </button>
      </div>
      <div class="paire">
      <button :disabled="occupe || formes.length < 2" :title="raisonGrisee || (formes.length < 2 ? 'Cochez au moins deux formes qui se suivent dans le texte' : '')" :aria-expanded="edition === 'concatenation'" @click="ouvrirConcatenation">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>
        <span>Concaténer</span>
      </button>
      <button @click="fenetreOuverte = true">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg>
        <span>Traitements appliqués<template v-if="nombreTraitements"> ({{ nombreTraitements }})</template></span>
      </button>
      </div>
    </div>

    <div v-if="edition === 'regroupement'" class="edition">
      <label>Réunir {{ formes.map((forme) => `« ${forme} »`).join(', ') }} sous la forme
        <input v-model="nomRegroupement" type="text" @keyup.enter="regrouper">
      </label>
      <button class="principal" :disabled="occupe || !nomRegroupement.trim()" @click="regrouper">Appliquer</button>
      <button @click="edition = null">Annuler</button>
    </div>
    <div v-else-if="edition === 'concatenation'" class="edition">
      <p>
        « {{ sequence.join(' ') }} », dans l’ordre où les formes ont été cochées :
        <strong>{{ suitesTrouvees }} suite{{ suitesTrouvees > 1 ? 's' : '' }} trouvée{{ suitesTrouvees > 1 ? 's' : '' }}</strong>.
        <template v-if="!suitesTrouvees">Ces formes ne se suivent jamais dans cet ordre : décochez-les puis cochez-les dans l’ordre du texte.</template>
      </p>
      <template v-if="suitesTrouvees">
        <label>Forme obtenue <input v-model="nomConcatenation" type="text" @keyup.enter="concatener"></label>
        <button class="principal" :disabled="occupe" @click="concatener">Appliquer</button>
      </template>
      <button @click="edition = null">Annuler</button>
    </div>

    <p v-if="message" class="message" role="status">
      {{ message.texte }}
      <button v-if="message.annulable && historiqueTraitementsLexico.length" class="lien" :disabled="occupe" @click="annuler">Annuler</button>
    </p>

    <LexicoTraitementsAppliques v-if="fenetreOuverte" @fermer="fenetreOuverte = false" />
  </section>
</template>

<style scoped>
.actions-lexico { display: grid; gap: 0.4rem; margin-top: 0.55rem; font-size: 0.8rem; }
/* Boutons par paires inséparables : une ligne s’il y a la place, sinon deux rangées de deux. */
.barre { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.compte { flex-basis: 100%; color: #6b6b66; font-size: 0.76rem; }
.paire { display: flex; flex: 1 1 auto; gap: 0.35rem; min-width: 0; }
.paire > button { flex: 1 1 auto; justify-content: center; min-width: 0; }
.paire > button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.paire > button, .edition button {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.25rem 0.55rem;
  border: 1px solid #cfd3da;
  border-radius: 6px;
  background: #fff;
  color: #222;
  font: inherit;
  cursor: pointer;
}
.paire > button:disabled, .edition button:disabled { color: #a3a39e; background: #f6f6f4; cursor: default; }
.barre svg { width: 0.95rem; height: 0.95rem; flex: none; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
button.principal { border-color: #3976b8; background: #e7f0fc; color: #1d4f91; }
.edition { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.4rem; padding: 0.5rem; border: 1px solid #d8dee8; border-radius: 6px; background: #fff; }
.edition p { flex-basis: 100%; margin: 0; }
.edition label { display: grid; flex: 1 1 14rem; gap: 0.15rem; color: #555; }
.edition input { min-width: 0; padding: 0.25rem 0.4rem; border: 1px solid #cfd3da; border-radius: 5px; font: inherit; }
.message { margin: 0; padding: 0.3rem 0.5rem; border-radius: 5px; background: #edf6e9; color: #305b28; }
.lien { padding: 0; border: 0; background: none; color: #1d5fae; font: inherit; cursor: pointer; }
.lien:hover { text-decoration: underline; }
</style>
