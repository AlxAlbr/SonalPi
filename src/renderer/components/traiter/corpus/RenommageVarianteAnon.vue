<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { RegleAnon } from '../../../../shared/format'
import type { ApercuRenommageAnon, BilanRenommageAnon, SuiviRenommageAnon } from '../../../../shared/corpus/renommageAnon'
import { avancement, bilanImpossible, entretiens, indisponible, interruption, lectureImpossible, nombre, obstacles, passages, portee, sansJournal, suiviAbsent } from '../../../messagesPseudonymisation'
import EntretiensDifferesAnon from './EntretiensDifferesAnon.vue'
import { activiteDialogueAnon, vDialogueAnon } from '../dialoguesAnon'

const props = defineProps<{ titres?: Record<string, { titre?: string }>; regle: RegleAnon; ancienPseudo: string; nouveauPseudo?: string; disponible: boolean; fournisseur?: 'local' | 'gitlab' | 'webdav' }>()
const emit = defineEmits<{ fermer: []; termine: [bilan: BilanRenommageAnon]; activite: [occupe: boolean] }>()
const { boite, enCours, activite } = activiteDialogueAnon(v => emit('activite', v))
const nouveau = ref(props.nouveauPseudo ?? props.ancienPseudo)
const apercu = ref<ApercuRenommageAnon | null>(null), confirme = ref(false)
const suivi = ref<SuiviRenommageAnon | null>(null), suiviLu = ref(false), envoiInterrompu = ref(false)
const progression = ref<SuiviRenommageAnon | null>(null)
const erreur = ref(''), perime = ref(false), enregistrement = ref(false)
const autorise = computed(() => !perime.value && suiviLu.value && !enCours.value && props.disponible && apercu.value?.faisable && apercu.value.applicationDisponible && apercu.value.definitionModifiee)
const indisponibles = computed(() => apercu.value?.disponibilites?.filter(d => d.etat !== 'libre-observe'))
const titre = (id: string) => apercu.value?.entretiens.find(e => e.id === id)?.titre || 'Entretien sans titre'
let minuterie: ReturnType<typeof setInterval> | undefined
let generation = 0
function invalider() { generation++; apercu.value = null; confirme.value = false; erreur.value = '' }
watch(nouveau, invalider, { flush: 'sync' })
watch(() => [props.disponible, props.ancienPseudo, props.nouveauPseudo, props.fournisseur, JSON.stringify(props.regle)], () => {
  invalider(); perime.value = true
}, { flush: 'sync' })
function fermer() { if (!enCours.value) emit('fermer') }
async function chargerSuivi() {
  if (enCours.value || perime.value) return
  invalider()
  const g = generation
  activite(true); suiviLu.value = false
  try {
    const resultat = await window.sonal.corpus.suiviRenommageAnon()
    if (g !== generation) return
    if ((!resultat && (suivi.value || envoiInterrompu.value)) || (resultat && (resultat.demande.regleId !== props.regle.id || (suivi.value && resultat.operationId !== suivi.value.operationId)))) {
      erreur.value = suiviAbsent
      return
    }
    suivi.value = resultat; suiviLu.value = true
    if (resultat) nouveau.value = resultat.demande.nouveauPseudo
  } catch { if (g === generation) erreur.value = lectureImpossible }
  finally { if (boite.value) activite(false) }
}
async function analyser() {
  if (suivi.value?.bilan.miroirIncomplet || !suiviLu.value || perime.value || enCours.value || !props.disponible || !nouveau.value.trim()) return
  invalider()
  if (!suivi.value && nouveau.value.includes('/')) {
    erreur.value = 'Pour ajouter une variante avec /, annulez ce bilan puis modifiez le champ Pseudonymes.'
    return
  }
  const g = generation
  activite(true)
  try {
    const resultat = suivi.value
      ? await window.sonal.corpus.apercuRepriseRenommageAnon(suivi.value.operationId)
      : await window.sonal.corpus.apercuRenommageAnon({ regleId: props.regle.id, ancienPseudo: props.ancienPseudo, nouveauPseudo: nouveau.value })
    if (g === generation) apercu.value = resultat
  } catch { if (g === generation) erreur.value = suivi.value?.indeterminee ? lectureImpossible : bilanImpossible }
  finally { if (boite.value) activite(false) }
}
async function appliquer() {
  if (!autorise.value || !confirme.value || !apercu.value) return
  const token = apercu.value.token
  invalider()
  const g = generation
  enregistrement.value = true; activite(true)
  let lectureEnCours = false
  minuterie = setInterval(async () => {
    if (lectureEnCours || g !== generation) return
    lectureEnCours = true
    try {
      const etat = await window.sonal.corpus.suiviRenommageAnon()
      if (g === generation && enregistrement.value) progression.value = etat
    } catch { /* Le résultat de l’enregistrement reste prioritaire. */ }
    finally { lectureEnCours = false }
  }, 1000)
  try {
    const bilan = await window.sonal.corpus.renommerVarianteAnon(token, true)
    if (g !== generation) return
    if ('refus' in bilan) { erreur.value = 'Le corpus a changé. Vérifiez le nouveau bilan.'; return }
    if (!bilan.statut || bilan.statut === 'termine') { emit('termine', bilan); return }
  } catch { if (g !== generation) return }
  finally {
    clearInterval(minuterie); progression.value = null; enregistrement.value = false
    if (boite.value) activite(false)
  }
  envoiInterrompu.value = true
  await chargerSuivi()
}
onMounted(async () => {
  await chargerSuivi()
  if (boite.value && !suivi.value && props.nouveauPseudo && props.nouveauPseudo !== props.ancienPseudo) void analyser()
})
onUnmounted(() => { generation++; clearInterval(minuterie) })
</script>
<template>
  <div class="voile">
    <div ref="boite" v-dialogue-anon class="dialogue" role="dialog" aria-modal="true" aria-labelledby="renommage-titre" :aria-busy="enCours" @keydown.esc.stop.prevent="fermer">
      <header><h2 id="renommage-titre">
        <template v-if="apercu">Remplacer « {{ apercu.demande.ancienPseudo }} » par « {{ apercu.demande.nouveauPseudo }} »</template>
        <template v-else-if="suivi || envoiInterrompu">Renommage à terminer</template>
        <template v-else>Renommer « {{ ancienPseudo }} » pour « {{ regle.entite.join(' / ') }} »</template>
      </h2><button :disabled="enCours" @click="fermer">{{ suivi || envoiInterrompu ? 'Fermer' : 'Annuler' }}</button></header>
      <p v-if="perime" role="alert">Le corpus a changé. Fermez cette fenêtre et vérifiez le nouveau bilan.</p>
      <p v-else-if="!disponible" role="alert">{{ indisponible }}</p>
      <template v-if="suivi && !apercu && !enCours">
        <p>{{ suivi.demande.ancienPseudo }} → {{ suivi.demande.nouveauPseudo }}</p>
        <p role="status">{{ avancement({ ...suivi.bilan, statut: suivi.indeterminee ? 'indetermine' : 'partiel' }, !suiviLu) }}</p>
        <EntretiensDifferesAnon :titres="titres" :differes="suivi.cibles.filter(c => c.etat !== 'confirme')" />
        <p v-if="suivi.bilan.miroirIncomplet">Rouvrez le corpus sans refaire le renommage.</p>
        <details v-if="suivi.indeterminee"><summary>Informations pour l’assistance</summary>
          <p v-if="fournisseur === 'webdav'">La vérification recherche la version enregistrée sans répéter l’envoi. Relire l’original ne prouve pas un refus. Les verrous ne sont jamais repris de force.</p>
          <p v-else>La vérification ne répète pas l’envoi.</p>
        </details>
      </template>
      <label v-if="!suivi && !envoiInterrompu">Nouveau pseudonyme<textarea v-model="nouveau" rows="2" :disabled="perime || enCours || !disponible || !suiviLu" @keydown.enter.exact.prevent="analyser" /></label>
      <button v-if="!suiviLu && !enCours && !perime" @click="chargerSuivi">Vérifier l’état</button>
      <button v-if="!apercu && suiviLu && !enregistrement && !suivi?.bilan.miroirIncomplet" :disabled="perime || enCours || !nouveau.trim() || !disponible" @click="analyser">{{ suivi?.indeterminee ? 'Vérifier l’état' : suivi ? 'Voir la suite' : 'Voir les changements' }}</button>
      <template v-if="apercu">
        <p v-if="!apercu.definitionModifiee">Le pseudonyme est inchangé.</p>
        <p v-else-if="apercu.renommages || apercu.faisable" role="status"><strong>{{ portee(apercu.renommages, apercu.entretiensModifies) }}</strong>
          <template v-if="apercu.inclusesRenommees"> Dont {{ nombre(apercu.inclusesRenommees, 'passage masqué', 'passages masqués') }}.</template>
        </p>
        <p v-if="apercu.entretiens.some(e => e.exceptions)">Les exceptions restent en clair et gardent leur pseudonyme mémorisé.</p>
        <p v-if="apercu.collisions.length">Une autre règle utilise déjà « {{ apercu.demande.nouveauPseudo }} ». Les règles resteront distinctes.</p>
        <p v-if="!apercu.applicationDisponible" role="alert">{{ indisponible }}</p>
        <ul v-if="indisponibles?.length"><li v-for="d in indisponibles" :key="d.id">{{ titre(d.id) }} : {{ d.etat === 'session-locale' ? 'fermez cet entretien sur ce poste.' : d.etat === 'tenu-autrui' ? 'en cours de modification sur un autre poste.' : 'disponibilité inconnue.' }}</li></ul>
        <ul v-if="apercu.obstacles.length" role="alert"><li v-for="(o, i) in apercu.obstacles" :key="i">{{ titre(o.entretienId) }} : {{ obstacles[o.code] }}</li></ul>
        <p>{{ sansJournal }} <template v-if="apercu.lecture !== 'local'">{{ interruption }}</template></p>
        <details v-if="apercu.entretiens.some(e => e.usages.length)"><summary>Voir les passages concernés</summary>
          <details v-for="e in apercu.entretiens.filter(e => e.usages.length)" :key="e.id"><summary>{{ e.titre }} — {{ passages(e.renommages) }} à renommer</summary>
            <p v-for="u in e.usages" :key="u.annotationId">{{ u.extrait || 'Texte indisponible' }} : {{ u.etat === 'exception' ? 'laissé en clair' : u.pseudo }}<template v-if="u.renomme"> → {{ apercu.demande.nouveauPseudo }}</template>{{ u.incluse ? ' (masqué)' : '' }}</p>
          </details>
        </details>
        <details v-if="apercu.lecture !== 'local'"><summary>Informations pour l’assistance</summary>
          <p v-if="apercu.lecture === 'gitlab'">Lecture : un commit publié, jamais le miroir ; seuls ceux à modifier reçoivent des baux courts. La règle est publiée avant les entretiens ; le lot n’est pas atomique.</p>
          <p v-else>Lecture : fichiers publiés sur le serveur, jamais le miroir. Chaque écriture protège le corpus et sa seule cible ; chaque PUT reste conditionnel.</p>
        </details>
        <label><input v-model="confirme" type="checkbox" :disabled="!autorise" /> Je confirme ce changement pour cette règle du corpus.</label>
        <button :disabled="!autorise || !confirme" @click="appliquer">Renommer</button>
      </template>
      <p v-if="enCours" role="status">{{ progression ? `${entretiens(progression.bilan.entretiens)} mis à jour…` : enregistrement ? 'Enregistrement en cours…' : 'Vérification en cours…' }}</p>
      <p v-if="erreur" role="alert">{{ erreur }}</p>
    </div>
  </div>
</template>
<style scoped src="./bilanRegleAnon.css"></style>
<style scoped>
textarea { display: block; width: 100%; box-sizing: border-box; font: inherit; resize: vertical; }
details { margin: .6rem 0; }
</style>
