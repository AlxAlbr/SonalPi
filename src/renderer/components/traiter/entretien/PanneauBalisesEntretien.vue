<script setup lang="ts">
import { ref } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import {
  BALISES_PAR_DEFAUT, ajouterBalise, balisesPersonnalisees, retirerBalise, texteBalise,
} from '../../../composables/entretien/balisesEntretien'

const props = defineProps<{ lectureSeule: boolean }>()

const { editor } = utiliserSonal()

const saisie = ref('')
const refusee = ref(false)

/** Insère la balise après la sélection (ou au curseur), sans effacer le texte sélectionné. */
function inserer(balise: string) {
  const ed = editor.value
  if (!ed || props.lectureSeule) return
  const { doc, selection } = ed.state
  const fin = selection.to
  const avant = doc.textBetween(Math.max(0, fin - 1), fin, '\n')
  const apres = doc.textBetween(fin, Math.min(doc.content.size, fin + 1), '\n')
  ed.chain().focus().insertContentAt(fin, texteBalise(balise, avant, apres)).run()
}

function ajouter() {
  const balise = ajouterBalise(saisie.value)
  refusee.value = balise === null
  if (balise) saisie.value = ''
}
</script>

<template>
  <aside class="panneau balises">
    <div class="corpus-tete">
      <h3>Balises</h3>
    </div>
    <p class="aide-thm">
      Placez le curseur dans le texte, puis cliquez sur une balise pour l’insérer.
      Si du texte est sélectionné, la balise s’ajoute juste après.
    </p>
    <p v-if="lectureSeule" class="vide">Le texte est en lecture seule : les balises ne peuvent pas être insérées.</p>
    <ul class="liste-balises" aria-label="Balises disponibles">
      <li v-for="balise in BALISES_PAR_DEFAUT" :key="balise">
        <button type="button" :disabled="lectureSeule" @mousedown.prevent @click="inserer(balise)">{{ balise }}</button>
      </li>
      <li v-for="balise in balisesPersonnalisees" :key="balise" class="perso">
        <button type="button" :disabled="lectureSeule" @mousedown.prevent @click="inserer(balise)">{{ balise }}</button>
        <button
          type="button"
          class="retirer"
          :aria-label="`Retirer la balise ${balise} de la liste`"
          :title="`Retirer ${balise} de la liste`"
          @click="retirerBalise(balise)"
        >✕</button>
      </li>
    </ul>
    <form class="ajout-balise" @submit.prevent="ajouter">
      <label for="champ-balise">Ajouter votre propre balise</label>
      <div class="ligne">
        <input id="champ-balise" v-model="saisie" placeholder="Par exemple : bruit de fond" maxlength="40" @input="refusee = false" />
        <button type="submit" :disabled="!saisie.trim()">Ajouter</button>
      </div>
      <p v-if="refusee" class="indication" role="alert">Cette balise n’est pas utilisable : évitez les crochets et les textes trop longs.</p>
    </form>
  </aside>
</template>

<style scoped>
.liste-balises { list-style: none; margin: 0.3rem 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.35rem; }
.liste-balises li { display: flex; }
.liste-balises li > button:first-child { padding: 0.3rem 0.6rem; border: 1px solid #d5d5e3; border-radius: 6px; background: #fff; font-size: 0.85rem; cursor: pointer; }
.liste-balises li > button:first-child:hover:not(:disabled) { background: #e8f0fb; }
.liste-balises li.perso > button:first-child { border-radius: 6px 0 0 6px; }
.liste-balises .retirer { border: 1px solid #d5d5e3; border-left: none; border-radius: 0 6px 6px 0; background: #fafafe; color: #777; cursor: pointer; padding: 0 0.4rem; }
.liste-balises .retirer:hover { color: #b71c1c; }
.ajout-balise { margin-top: 1rem; display: grid; gap: 0.3rem; font-size: 0.8rem; }
.ajout-balise .ligne { display: flex; gap: 0.4rem; }
.ajout-balise input { flex: 1; min-width: 0; }
.indication { margin: 0; color: #b71c1c; }
</style>
