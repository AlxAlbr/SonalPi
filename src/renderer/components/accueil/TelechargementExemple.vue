<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { utiliserSonal } from '../../composables/sonal'
import { nettoyerMessage } from '../../erreurs'
import { EXEMPLES, FICHIERS_PAQUETS, TITRES_PAQUETS, TITRES_PARCOURS } from '../../../shared/exemples'
const { demandeTelechargement, telechargerExemple, ouvrirExempleTelecharge, operationExemple } = utiliserSonal()
const demande = demandeTelechargement.value!
const dialogue = ref<HTMLDialogElement | null>(null)
const erreur = ref<string | null>(null)
const titre = `Obtenir « ${TITRES_PAQUETS[demande.paquet]} »`
const description = EXEMPLES.find((e) => e.id === demande.paquet)?.resume
onMounted(() => dialogue.value?.showModal())
function fermer() { if (!operationExemple.value) demandeTelechargement.value = null }
async function telecharger() {
  erreur.value = null
  try { await telechargerExemple() } catch (e) { erreur.value = nettoyerMessage(e) }
}
async function ouvrir() {
  erreur.value = null
  try { await ouvrirExempleTelecharge() } catch (e) { erreur.value = nettoyerMessage(e) }
}
</script>
<template>
  <Teleport to="body">
    <dialog ref="dialogue" class="telechargement-exemple" aria-labelledby="titre-telechargement-exemple" @cancel.prevent="fermer">
      <h2 id="titre-telechargement-exemple">{{ titre }}</h2>
      <p v-if="demande.lancement">Le parcours « {{ TITRES_PARCOURS[demande.lancement.parcoursId] }} » s’appuie sur cet exemple. Téléchargez-le une fois : sa démo sera ensuite préparée à partir de lui.</p>
      <p>{{ description }}</p>
      <ol class="etapes">
        <li>
          <span>Téléchargez l’archive <strong>{{ FICHIERS_PAQUETS[demande.paquet] }}</strong>.</span>
          <button type="button" :disabled="operationExemple" @click="telecharger">Télécharger…</button>
        </li>
        <li><span>Décompressez-la dans le dossier de votre choix, par exemple vos Documents.</span></li>
        <li>
          <span>Ouvrez le fichier <strong>corpus.crp</strong> qu’elle contient.</span>
          <button type="button" class="principal" :disabled="operationExemple" @click="ouvrir">{{ operationExemple ? 'Ouverture…' : 'Ouvrir le corpus téléchargé…' }}</button>
        </li>
      </ol>
      <p>Ce corpus devient votre copie de travail, modifiable. Vous pourrez aussi le rouvrir plus tard avec « Ouvrir un corpus local ».</p>
      <p v-if="demande.remplacement && !demande.lancement">Votre copie actuelle reste sur votre ordinateur. Vous la retrouverez dans « Mes copies ».</p>
      <p v-if="erreur" class="erreur" role="alert">{{ erreur }}</p>
      <div class="actions"><button type="button" :disabled="operationExemple" @click="fermer">{{ demande.lancement ? 'Retour aux parcours' : 'Retour aux exemples' }}</button></div>
    </dialog>
  </Teleport>
</template>
<style scoped>
dialog { width: min(560px, 92vw); max-height: 90vh; overflow: auto; border: 1px solid #bdcde0; border-radius: 12px; padding: 1.3rem; }
dialog::backdrop { background: #10263e80; }
h2 { font-size: 1.05rem; color: #1565c0; } p, li, button { font-size: .85rem; } p { line-height: 1.5; }
.etapes { padding-left: 1.2rem; } .etapes li { margin-bottom: .8rem; line-height: 1.5; }
.etapes li span { display: block; } .etapes li button { margin-top: .4rem; }
.actions { display: flex; gap: .5rem; flex-wrap: wrap; justify-content: flex-end; }
button { cursor: pointer; padding: .5rem .7rem; border: 1px solid #bdcde0; border-radius: 6px; background: white; }
button:focus-visible { outline: 3px solid #ae5b00; outline-offset: 3px; }
.principal { color: white; background: #2368ae; }
.erreur { background: #ffebe8; color: #8c231b; padding: .6rem; overflow-wrap: anywhere; }
</style>
