<script setup lang="ts">
import { nettoyerMessage } from '../../../erreurs'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import type { LigneRepertoireLocuteurs } from '../../../../shared/corpus/repertoireLocuteurs'
import type { ReferenceParticipation } from '../../../../shared/locuteurs'
import type { CommandeCorrectionLocuteurs } from '../../../../shared/corpus/contratsLocuteurs'
import { cleParticipationCorrection, preparerApercuCorrectionLocuteurs, type ApercuCorrectionLocuteurs } from '../../../../shared/corpus/apercusCorrectionsLocuteurs'
import { nomAfficheLocuteur } from '../../../../shared/corpus/nomsLocuteurs'
import BandeauRetourCorpus from './BandeauRetourCorpus.vue'
import IconeActionLocuteur from './IconeActionLocuteur.vue'

/** `actualisation` : la liste est en cours de relecture, aucune nouvelle correction ne démarre. */
const props = defineProps<{ selection: LigneRepertoireLocuteurs[]; indisponible: boolean; actualisation?: boolean }>()
const emit = defineEmits<{ termine: [participations: ReferenceParticipation[]]; ouvrir: [entretienId: string] }>()
const { lireDetailsLocuteurs, corrigerLocuteurs, lectureSeule, gesteDisponible, idDistantCourant,
  suiviLocuteurs, erreurSuiviLocuteurs, suiviLocuteursCharge } = utiliserSonal()
const apercu = ref<ApercuCorrectionLocuteurs | null>(null)
const dialogue = ref<HTMLDialogElement | null>(null)
const annuler = ref<HTMLButtonElement | null>(null)
const dialogueBilan = ref<HTMLDialogElement | null>(null)
const fermerBilanBouton = ref<HTMLButtonElement | null>(null)
const actionPrincipale = ref<HTMLButtonElement | null>(null)
// Le bilan reste visible quand la liste est actualisée après la réunion ou la dissociation.
const bilan = ref<{ titre: string; message: string; differences: ApercuCorrectionLocuteurs['differences'] } | null>(null)
const nom = ref('')
const remplacerNoms = ref(true)
const dissocies = ref<string[]>([])
const preparation = ref(false)
const enregistrement = ref(false)
const erreur = ref('')
const message = ref('')
// Modifications faites par une autre personne pendant la saisie.
const nomsConcurrents = ref<string[]>([])
const verificationDemandee = ref(false)
const garderNom = ref<HTMLButtonElement | null>(null)
/** Dernier état que l'utilisateur a vu et accepté avant d'enregistrer. */
let reference: ApercuCorrectionLocuteurs | null = null
let generation = 0
let retour: HTMLElement | null = null
let selectionInitiale: ReferenceParticipation[] = []
const sansAssociation = computed(() => props.selection.some((l) => !l.locuteurId))
const bloque = computed(() => props.indisponible || lectureSeule.value || !gesteDisponible('correctionsLocuteurs')
  || !!suiviLocuteurs.value || !!erreurSuiviLocuteurs.value || (!!idDistantCourant.value && !suiviLocuteursCharge.value))
const occupe = computed(() => preparation.value || enregistrement.value)
const titre = computed(() => apercu.value?.type === 'renommerGlobal' ? 'Renommer ce locuteur'
  : apercu.value?.type === 'regrouperSelection' ? 'Réunir les locuteurs sélectionnés'
    : 'Dissocier ce locuteur')
const reunionImpossible = computed(() => apercu.value?.type === 'regrouperSelection' && apercu.value.conflits.length > 0)
const reunionSansRenommage = computed(() => {
  const courant = apercu.value
  return courant?.type === 'regrouperSelection' && courant.locuteurs.length > 1
    && courant.locuteurs.every((l) => l.nom.trim() === courant.locuteurs[0].nom.trim())
})
// Avec deux entretiens, il n'y a rien à choisir : chacun redevient un locuteur distinct.
const dissociationDirecte = computed(() => apercu.value?.type === 'dissocierSelection' && apercu.value.participations.length === 2)
// Fixé à l'ouverture : une mise à jour de l'aperçu ne doit pas faire disparaître la fenêtre.
const actionDirecte = ref(false)
function enumerer(elements: string[]) {
  return new Intl.ListFormat('fr', { style: 'long', type: 'conjunction' }).format(elements)
}
function decrireParticipants(participations: ApercuCorrectionLocuteurs['participations']) {
  return enumerer(participations.map((p) => `« ${p.nom} » de l’entretien « ${p.entretienTitre} »`))
}
const participantsReunion = computed(() => apercu.value ? decrireParticipants(apercu.value.participations) : '')
const nombreEntretiens = computed(() => new Set(apercu.value?.participations.map((p) => p.entretienId)).size)
const selectionDissociee = computed(() => apercu.value?.participations.filter((p) => dissocies.value.includes(cleParticipationCorrection(p))) ?? [])
const tousDissocies = computed(() => !!apercu.value && dissocies.value.length === apercu.value.participations.length)
const raisonBlocage = computed(() => !bloque.value ? '' : props.indisponible
  ? 'Actualisez la liste et rétablissez l’accès aux entretiens indisponibles avant toute correction.'
  : 'Les corrections ne sont pas disponibles dans ce corpus ou dans son état actuel.')
const validationPossible = computed(() => {
  if (bloque.value || occupe.value || !apercu.value || apercu.value.conflits.length) return false
  if (apercu.value.type === 'dissocierSelection') return dissocies.value.length > 0 && !tousDissocies.value
  return !!nom.value.trim()
})
function fermer() {
  if (enregistrement.value) return
  generation++
  preparation.value = false
  dialogue.value?.close()
  apercu.value = null
  oublierConcurrence()
  retour?.focus()
}
function oublierConcurrence() { nomsConcurrents.value = []; verificationDemandee.value = false }
/** Remplace le contenu affiché par un état plus récent, sans toucher au nom saisi ni aux cases encore valables. */
function mettreAJourApercu(details: Awaited<ReturnType<typeof lireDetailsLocuteurs>>) {
  const courant = apercu.value!
  const selection = courant.locuteurs.map(({ id, nom }) => {
    const participations = details.inventaire.participations.filter((p) => p.locuteurRef === id)
    const locuteur = details.inventaire.locuteurs.find((l) => l.id === id)
    return { cle: id, locuteurId: id, nom: locuteur ? nomAfficheLocuteur(locuteur.nom, participations) : nom, participations, mots: 0, interventions: 0 }
  })
  const frais = preparerApercuCorrectionLocuteurs(courant.type, selection, details.inventaire, details.variables)
  apercu.value = frais
  const presentes = new Set(frais.participations.map(cleParticipationCorrection))
  dissocies.value = dissocies.value.filter((cle) => presentes.has(cle))
  return frais
}
/** Vrai si une autre personne a fait un changement que l'utilisateur doit examiner avant d'enregistrer. */
function concurrenceASignaler(frais: ApercuCorrectionLocuteurs) {
  const connu = reference!
  if (frais.type !== 'renommerGlobal') {
    const contenu = (a: ApercuCorrectionLocuteurs) => JSON.stringify([a.locuteurs.map((l) => [l.id, l.nom]),
      a.participations.map((p) => [cleParticipationCorrection(p), p.nom]).sort()])
    verificationDemandee.value = contenu(frais) !== contenu(connu)
    reference = frais
    return verificationDemandee.value
  }
  // Un nom identique à celui saisi n'est pas un désaccord.
  const anciens = new Map(connu.participations.map((p) => [cleParticipationCorrection(p), p.nom]))
  const changes = [
    ...(frais.locuteurs[0].nom !== connu.locuteurs[0].nom ? [frais.locuteurs[0].nom] : []),
    ...frais.participations.filter((p) => {
      const ancien = anciens.get(cleParticipationCorrection(p))
      return ancien !== undefined && ancien !== p.nom
    }).map((p) => p.nom),
  ]
  nomsConcurrents.value = [...new Set(changes.map((n) => n.trim()))].filter((n) => n && n !== nom.value.trim())
  return nomsConcurrents.value.length > 0
}
async function remplacerNomConcurrent() {
  reference = apercu.value
  nomsConcurrents.value = []
  await confirmer()
}
async function fermerBilan(retablirFocus = true) {
  dialogueBilan.value?.close()
  bilan.value = null
  if (retablirFocus) {
    await nextTick()
    if (retour?.isConnected) retour.focus()
    else actionPrincipale.value?.focus()
  }
}
async function preparer(type: Exclude<ApercuCorrectionLocuteurs['type'], 'individualiserSelection'>) {
  if (bloque.value || props.actualisation || occupe.value || sansAssociation.value || bilan.value) return
  const jeton = ++generation
  retour = document.activeElement as HTMLElement | null
  const selection = props.selection.map((l) => ({ ...l, participations: l.participations.map((p) => ({ ...p })) }))
  preparation.value = true
  erreur.value = ''; message.value = ''
  try {
    const details = await lireDetailsLocuteurs(true)
    if (jeton !== generation) return
    apercu.value = preparerApercuCorrectionLocuteurs(type, selection, details.inventaire, details.variables)
    selectionInitiale = selection.flatMap((l) => l.participations.map((p) => ({ entretienId: p.entretienId, participationId: p.participationId })))
    nom.value = apercu.value.locuteurs[0]?.nom ?? ''
    remplacerNoms.value = !reunionSansRenommage.value
    dissocies.value = dissociationDirecte.value ? [cleParticipationCorrection(apercu.value.participations[1])] : []
    actionDirecte.value = (reunionSansRenommage.value && !reunionImpossible.value) || dissociationDirecte.value
    reference = apercu.value
    oublierConcurrence()
    if (actionDirecte.value) {
      preparation.value = false
      await confirmer()
      return
    }
    await nextTick()
    if (jeton !== generation) return
    dialogue.value?.showModal()
    annuler.value?.focus()
  } catch (e) {
    if (jeton === generation) erreur.value = nettoyerMessage(e)
  } finally {
    if (jeton === generation) preparation.value = false
  }
}
/** Relit l'état du corpus partagé ; faux si l'utilisateur doit d'abord examiner un changement. */
async function relireAvantEnregistrement() {
  const jeton = generation
  enregistrement.value = true
  erreur.value = ''; oublierConcurrence()
  let pret = false
  try {
    const details = await lireDetailsLocuteurs(true)
    if (jeton !== generation || !apercu.value) return false
    pret = !concurrenceASignaler(mettreAJourApercu(details))
  } catch (e) {
    if (jeton === generation) erreur.value = nettoyerMessage(e)
  } finally {
    if (jeton === generation) enregistrement.value = false
  }
  if (nomsConcurrents.value.length) { await nextTick(); garderNom.value?.focus() }
  return pret && validationPossible.value
}
async function confirmer() {
  if (!validationPossible.value || !apercu.value) return
  const directe = actionDirecte.value
  if (!directe && !await relireAvantEnregistrement()) return
  const courant = apercu.value
  const avecBilan = courant.type !== 'renommerGlobal'
  const dissociees = selectionDissociee.value
  const commun = { attendu: courant.attendu, locuteurId: courant.locuteurs[0]?.id ?? '' }
  const commande: CommandeCorrectionLocuteurs = courant.type === 'renommerGlobal'
    ? { ...commun, type: 'renommerGlobal', nom: nom.value.trim() }
    : courant.type === 'regrouperSelection'
      ? { type: 'regrouperSelection', attendu: courant.attendu, locuteurIds: courant.locuteurs.map((l) => l.id),
        conserverId: commun.locuteurId, nom: nom.value.trim(), uniformiserNoms: remplacerNoms.value }
      : { ...commun, type: 'dissocierSelection', participations: selectionDissociee.value.map((p) => ({ entretienId: p.entretienId, participationId: p.participationId })) }
  const jeton = generation
  enregistrement.value = true
  erreur.value = ''
  try {
    await corrigerLocuteurs(commande)
    if (jeton !== generation) return
    if (courant.type === 'regrouperSelection') {
      bilan.value = { titre: 'Locuteurs réunis', message: `${decrireParticipants(courant.participations)} sont maintenant bien définis comme étant le même locuteur.`, differences: courant.differences }
    } else if (courant.type === 'dissocierSelection') {
      bilan.value = { titre: 'Locuteurs dissociés', differences: { pseudos: [], variables: [] }, message: dissociationDirecte.value
        ? `${decrireParticipants(courant.participations)} sont maintenant des locuteurs distincts.`
        : `${decrireParticipants(dissociees)} ${dissociees.length > 1 ? 'ne sont plus associés' : 'n’est plus associé'} à « ${courant.locuteurs[0]?.nom} ».` }
    } else {
      message.value = 'Le nom a été modifié dans tous les entretiens associés.'
    }
    dialogue.value?.close()
    apercu.value = null
    if (!avecBilan) retour?.focus()
    emit('termine', selectionInitiale)
    if (avecBilan) {
      await nextTick()
      dialogueBilan.value?.showModal()
      fermerBilanBouton.value?.focus()
    }
  } catch (e) {
    if (jeton === generation) {
      if (directe) apercu.value = null
      erreur.value = nettoyerMessage(e)
    }
  } finally {
    if (jeton === generation) enregistrement.value = false
  }
}
/** Ce que la fenêtre montre de la sélection : locuteurs, noms et entretiens. */
const contenuSelection = computed(() => JSON.stringify(props.selection.map((l) => [l.locuteurId, l.nom,
  l.participations.map((p) => [cleParticipationCorrection(p), p.nom, p.entretienTitre])])))
const fenetreOuverte = () => !!apercu.value && !actionDirecte.value
// Une fenêtre ouverte n'est jamais fermée par la synchronisation : son contenu est mis à jour autour de la saisie.
watch(contenuSelection, async () => {
  if (!fenetreOuverte()) { fermer(); erreur.value = ''; return }
  const jeton = generation
  try {
    const details = await lireDetailsLocuteurs()
    if (jeton !== generation || enregistrement.value || !apercu.value) return
    mettreAJourApercu(details)
    erreur.value = ''
  } catch { /* L'état est relu et expliqué au moment d'enregistrer. */ }
})
watch([bloque, enregistrement], ([valeur, enCours]) => { if (valeur && !enCours && !fenetreOuverte()) fermer() })
// Une correction interrompue se poursuit depuis son suivi, pas depuis cette fenêtre.
watch([suiviLocuteurs, erreurSuiviLocuteurs, enregistrement], () => {
  if ((suiviLocuteurs.value || erreurSuiviLocuteurs.value) && !enregistrement.value) fermer()
})
watch(nom, () => { nomsConcurrents.value = [] })
watch(idDistantCourant, () => {
  generation++; preparation.value = false; enregistrement.value = false
  dialogue.value?.close(); apercu.value = null
  void fermerBilan(false)
  erreur.value = ''; message.value = ''
})
onBeforeUnmount(() => { generation++; dialogue.value?.close(); dialogueBilan.value?.close() })
</script>

<template>
  <div class="corrections-locuteurs">
    <div v-if="selection.length" class="actions-correction" aria-label="Corriger la sélection">
      <button v-if="selection.length === 1" ref="actionPrincipale" type="button" title="Renommer…" :disabled="bloque || actualisation || occupe || sansAssociation" @click="preparer('renommerGlobal')"><IconeActionLocuteur action="renommer" /><span class="sr-only">Renommer…</span></button>
      <button v-if="selection.length > 1" ref="actionPrincipale" type="button" title="C’est le même locuteur…" :disabled="bloque || actualisation || occupe || sansAssociation" @click="preparer('regrouperSelection')"><IconeActionLocuteur action="reunir" /><span class="sr-only">C’est le même locuteur…</span></button>
      <button v-if="selection.length === 1 && selection[0].participations.length > 1" type="button" title="Dissocier…" :disabled="bloque || actualisation || occupe || sansAssociation" @click="preparer('dissocierSelection')"><IconeActionLocuteur action="dissocier" /><span class="sr-only">Dissocier…</span></button>
      <button v-if="sansAssociation && selection.length === 1 && selection[0].participations[0]" type="button" @click="emit('ouvrir', selection[0].participations[0].entretienId)">Ouvrir l’entretien</button>
      <p v-if="lectureSeule || !gesteDisponible('correctionsLocuteurs')">Les corrections ne sont pas disponibles dans ce corpus ou dans son état actuel.</p>
      <p v-else-if="indisponible">Actualisez la liste et rétablissez l’accès aux entretiens indisponibles avant toute correction.</p>
      <p v-else-if="sansAssociation">Vérifiez ce locuteur dans son entretien avant de modifier ses associations.</p>
    </div>
    <p v-if="preparation" role="status">Préparation de l’aperçu… <button type="button" @click="fermer">Annuler la préparation</button></p>
    <BandeauRetourCorpus v-if="erreur && !apercu" type="erreur" @fermer="erreur = ''">{{ erreur }}</BandeauRetourCorpus>
    <BandeauRetourCorpus v-if="message" type="succes" @fermer="message = ''">{{ message }}</BandeauRetourCorpus>
    <dialog v-if="bilan" ref="dialogueBilan" class="dialogue-correction bilan-reunion" aria-labelledby="titre-bilan-reunion" aria-describedby="message-bilan-reunion" @cancel.prevent="fermerBilan()">
      <h2 id="titre-bilan-reunion" class="sr-only">{{ bilan.titre }}</h2>
      <button ref="fermerBilanBouton" type="button" class="fermer-dialogue" aria-label="Fermer" @click="fermerBilan()">×</button>
      <div id="message-bilan-reunion">
        <p>{{ bilan.message }}</p>
        <p v-if="bilan.differences.pseudos.length">Pour ce locuteur, il existe actuellement {{ bilan.differences.pseudos.length }} pseudos différents : {{ enumerer(bilan.differences.pseudos) }}.</p>
        <p v-if="bilan.differences.variables.length">{{ bilan.differences.variables.length }} variable{{ bilan.differences.variables.length > 1 ? 's diffèrent' : ' diffère' }} : {{ enumerer(bilan.differences.variables) }}.</p>
      </div>
    </dialog>
    <dialog v-if="apercu && !actionDirecte" ref="dialogue" class="dialogue-correction" :class="{ 'reunion-impossible': reunionImpossible }" aria-labelledby="titre-correction-locuteurs" :aria-describedby="reunionImpossible ? 'message-reunion-impossible' : undefined" :aria-busy="enregistrement" @cancel.prevent="fermer">
      <h2 id="titre-correction-locuteurs" :class="{ 'sr-only': reunionImpossible }">{{ titre }}</h2>
      <template v-if="reunionImpossible">
        <button ref="annuler" type="button" class="fermer-dialogue" aria-label="Fermer" @click="fermer">×</button>
        <p id="message-reunion-impossible" role="alert">Ces locuteurs ne peuvent pas être réunis : plusieurs interviennent dans le même entretien</p>
      </template>
      <form v-else @submit.prevent="confirmer">
        <p v-if="apercu.type === 'renommerGlobal'">Le nom sera modifié dans les {{ nombreEntretiens }} entretien{{ nombreEntretiens > 1 ? 's' : '' }} associés, même ceux masqués par la recherche.</p>
        <p v-else-if="apercu.type === 'regrouperSelection'">Vous essayez de déclarer que {{ participantsReunion }} sont le même locuteur. Comme ils ont des noms différents, il leur faut un nom commun.</p>
        <p v-else>« {{ apercu.locuteurs[0]?.nom }} » est associé à {{ nombreEntretiens }} entretiens. Cochez ceux où il s’agit en fait d’une autre personne.</p>
        <fieldset v-if="apercu.type === 'renommerGlobal'" :disabled="enregistrement">
          <legend>Entretiens concernés</legend>
          <ul class="entretiens-correction">
            <li v-for="p in apercu.participations" :key="cleParticipationCorrection(p)">{{ p.entretienTitre }} · {{ p.nom }}</li>
          </ul>
          <label class="nom-correction">Nouveau nom<input v-model="nom" type="text" required /></label>
        </fieldset>
        <fieldset v-else-if="apercu.type === 'dissocierSelection'" :disabled="enregistrement" class="parametres-reunion">
          <legend class="sr-only">Entretiens à dissocier</legend>
          <ul class="entretiens-dissociation">
            <li v-for="p in apercu.participations" :key="cleParticipationCorrection(p)">
              <label><input v-model="dissocies" type="checkbox" :value="cleParticipationCorrection(p)" /> « {{ p.nom }} » de l’entretien « {{ p.entretienTitre }} »</label>
            </li>
          </ul>
          <p v-if="tousDissocies" role="alert">Laissez au moins un entretien non coché.</p>
        </fieldset>
        <fieldset v-else :disabled="enregistrement" class="parametres-reunion">
          <legend class="sr-only">Nom commun et noms dans les entretiens</legend>
          <label class="nom-correction">Nom commun<input v-model="nom" type="text" required /></label>
          <label class="remplacer-noms"><span>Souhaitez-vous remplacer les noms actuels par ce nom commun dans les entretiens ?</span><input v-model="remplacerNoms" type="checkbox" /></label>
        </fieldset>
        <p v-if="apercu.type === 'renommerGlobal'">Les paroles, notes, pseudonymes, rôles, couleurs et données restent inchangés.</p>
        <p v-if="erreur" role="alert">{{ erreur }} Votre saisie est conservée, vous pouvez réessayer.</p>
        <p v-else-if="raisonBlocage && !enregistrement" role="alert">{{ raisonBlocage }}</p>
        <p v-else-if="verificationDemandee" role="alert">Ces locuteurs ont été modifiés pendant votre saisie. Vérifiez les informations ci-dessus, puis validez à nouveau.</p>
        <p v-else-if="nomsConcurrents.length" role="alert">Pendant votre saisie, ce locuteur a été renommé {{ enumerer(nomsConcurrents.map((n) => `« ${n} »`)) }}. Voulez-vous remplacer ce nom par « {{ nom.trim() }} » ?</p>
        <div v-if="nomsConcurrents.length" class="actions-dialogue">
          <button ref="garderNom" type="button" @click="fermer">{{ nomsConcurrents.length === 1 ? `Garder « ${nomsConcurrents[0]} »` : 'Garder ces noms' }}</button>
          <button type="button" :disabled="!validationPossible" @click="remplacerNomConcurrent">Remplacer par « {{ nom.trim() }} »</button>
        </div>
        <div v-else class="actions-dialogue">
          <button ref="annuler" type="button" :disabled="enregistrement" @click="fermer">Annuler</button>
          <button type="submit" :disabled="!validationPossible">{{ enregistrement ? 'Enregistrement…' : apercu.type === 'renommerGlobal' ? 'Renommer dans tous les entretiens' : 'Valider' }}</button>
        </div>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.corrections-locuteurs { display: contents; }
.actions-correction { display: contents; }
.actions-correction button { display: inline-flex; align-items: center; justify-content: center; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.actions-correction p { flex-basis: 100%; margin: 0; font-size: .85rem; }
button { padding: .4rem .6rem; cursor: pointer; }
button:disabled { opacity: .6; cursor: default; }
.dialogue-correction { width: min(620px, calc(100vw - 4rem)); max-height: 85vh; overflow: auto; border: 1px solid #aebbd0; border-radius: 8px; padding: 1.3rem; }
.dialogue-correction::backdrop { background: #0006; }
.reunion-impossible { width: min(480px, calc(100vw - 4rem)); padding-right: 2.5rem; }
.reunion-impossible p, .bilan-reunion p { margin: 0; }
.bilan-reunion { padding-right: 2.5rem; overflow-wrap: anywhere; }
.bilan-reunion p + p { margin-top: .65rem; }
.fermer-dialogue { position: absolute; top: .35rem; right: .4rem; border: 0; background: transparent; color: #5d6878; font-size: 1.4rem; line-height: 1; }
h2 { margin-top: 0; font-size: 1.2rem; }
fieldset { min-width: 0; margin: .8rem 0; border: 1px solid #dce2ec; border-radius: 5px; }
.entretiens-correction { max-height: 30vh; overflow: auto; padding-left: 1.4rem; }
.entretiens-correction li { padding: .3rem 0; overflow-wrap: anywhere; }
.entretiens-dissociation { max-height: 40vh; overflow: auto; margin: 0; padding: 0; list-style: none; overflow-wrap: anywhere; }
label { display: block; margin: .5rem 0; }
.nom-correction input { display: block; box-sizing: border-box; width: 100%; margin-top: .3rem; padding: .5rem; }
.parametres-reunion { margin: .8rem 0; padding: 0; border: 0; }
.remplacer-noms { display: flex; align-items: center; justify-content: space-between; gap: .75rem; }
.remplacer-noms input { flex: none; margin: 0; }
.actions-dialogue { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: .6rem; margin-top: 1rem; }
[role=alert] { color: #9b2626; }
button:focus-visible, input:focus-visible { outline: 2px solid #356ac3; outline-offset: 2px; }
</style>
