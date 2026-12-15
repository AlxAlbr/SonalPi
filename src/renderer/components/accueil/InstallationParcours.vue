<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { utiliserSonal } from '../../composables/sonal'
import { nettoyerMessage } from '../../erreurs'
import { EXEMPLES_PAR_PARCOURS, TITRES_PAQUETS, TITRES_PARCOURS } from '../../../shared/exemples'
const { demandeInstallation, installerDemo, operationExemple } = utiliserSonal()
const demande = demandeInstallation.value!
const parcours = demande.lancement.parcoursId
const exemple = TITRES_PAQUETS[EXEMPLES_PAR_PARCOURS[parcours]]
const annote = EXEMPLES_PAR_PARCOURS[parcours] === 'synth-annote'
const dialogue = ref<HTMLDialogElement | null>(null)
const emplacement = ref(demande.emplacement)
const erreur = ref<string | null>(null)
onMounted(() => dialogue.value?.showModal())
function fermer() { if (!operationExemple.value) demandeInstallation.value = null }
async function choisir() {
  const dir = await window.sonal.dialog.choisirDossier('corpus', emplacement.value)
  if (dir) emplacement.value = dir
}
async function valider() {
  erreur.value = null
  try { await installerDemo(emplacement.value) } catch (e) { erreur.value = nettoyerMessage(e) }
}
</script>
<template>
  <Teleport to="body">
    <dialog ref="dialogue" class="installation-parcours" aria-labelledby="titre-installation-parcours" @cancel.prevent="fermer">
      <form @submit.prevent="valider">
        <h2 id="titre-installation-parcours">Préparer la démo « {{ TITRES_PARCOURS[parcours] }} »</h2>
        <p v-if="parcours === 'preparation'">Un corpus vierge sera créé à l’emplacement choisi, avec un guide d’entretien à ajouter au projet. Vous commencerez par organiser le suivi du projet.</p>
        <p v-else-if="parcours === 'traitement'">Un corpus vide sera créé à l’emplacement choisi. Vous y importerez vous-même les entretiens de l’exemple « {{ exemple }} ».</p>
        <p v-else-if="parcours === 'analyse'">Une copie de l’exemple « {{ exemple }} » sera créée à l’emplacement choisi : quatre entretiens, leurs thèmes et leurs variables, prêts à explorer.</p>
        <p v-else>Une copie de l’exemple « {{ exemple }} » sera créée à l’emplacement choisi, avec quatre entretiens prêts à utiliser.</p>
        <p v-if="annote">Votre copie d’exploration n’est pas modifiée.</p>
        <label for="emplacement-parcours">Emplacement de la démo</label>
        <div class="champ"><input id="emplacement-parcours" :value="emplacement" readonly><button type="button" :disabled="operationExemple" @click="choisir">Modifier…</button></div>
        <details v-if="demande.source"><summary>Exemple utilisé</summary><p>« {{ exemple }} », téléchargé dans :</p><p class="chemin">{{ demande.source.dir }}</p></details>
        <p v-if="demande.remplacement">Votre démo actuelle et sa progression restent sur votre ordinateur. La nouvelle démo prendra sa place dans les parcours.</p>
        <p v-if="erreur" class="erreur" role="alert">{{ erreur }}</p>
        <div class="actions"><button type="button" :disabled="operationExemple" @click="fermer">Retour aux parcours</button><button class="principal" :disabled="operationExemple">{{ operationExemple ? 'Préparation…' : 'Préparer et commencer' }}</button></div>
      </form>
    </dialog>
  </Teleport>
</template>
<style scoped>
dialog { width: min(560px, 92vw); max-height: 90vh; overflow: auto; border: 1px solid #bdcde0; border-radius: 12px; padding: 1.3rem; }
dialog::backdrop { background: #10263e80; }
h2 { font-size: 1.05rem; color: #1565c0; } p, label, summary, input, button { font-size: .85rem; }
label { display: block; margin-bottom: .4rem; } .champ, .actions { display: flex; gap: .5rem; flex-wrap: wrap; }
.actions { justify-content: flex-end; margin-top: 1rem; }
input { flex: 1; min-width: 0; padding: .5rem; } button { cursor: pointer; padding: .5rem .7rem; border: 1px solid #bdcde0; border-radius: 6px; background: white; }
.principal { color: white; background: #2368ae; } details { margin: 1rem 0; } summary { cursor: pointer; }
.chemin { overflow-wrap: anywhere; }.erreur { background: #ffebe8; color: #8c231b; padding: .6rem; }
</style>
