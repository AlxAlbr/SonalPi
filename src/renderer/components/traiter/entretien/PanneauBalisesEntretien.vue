<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import {
  BALISES_PAR_DEFAUT, ajouterBalise, balises, reinitialiserBalises, retirerBalise, texteBalise,
} from '../../../composables/entretien/balisesEntretien'

const props = defineProps<{ lectureSeule: boolean }>()

const { editor } = utiliserSonal()

const aideOuverte = ref(false)
const gestionOuverte = ref(false)
const boutonModifier = ref<HTMLButtonElement | null>(null)
const champBalise = ref<HTMLInputElement | null>(null)
const fenetreGestion = ref<HTMLElement | null>(null)
const saisie = ref('')
const refusee = ref(false)
const parDefaut = computed(() =>
  balises.value.length === BALISES_PAR_DEFAUT.length && balises.value.every((b, rang) => b === BALISES_PAR_DEFAUT[rang]))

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

async function ouvrirGestion() {
  gestionOuverte.value = true
  saisie.value = ''
  refusee.value = false
  await nextTick()
  champBalise.value?.focus()
}

function fermerGestion() {
  gestionOuverte.value = false
  void nextTick(() => boutonModifier.value?.focus())
}

// Retirer une balise supprime le bouton cliqué : le focus revient alors sur la fenêtre,
// pour que le clavier et Échap continuent d'y agir.
async function garderFocus() {
  await nextTick()
  if (fenetreGestion.value && !fenetreGestion.value.contains(document.activeElement)) fenetreGestion.value.focus()
}

function ajouter() {
  const balise = ajouterBalise(saisie.value)
  refusee.value = balise === null
  if (balise) saisie.value = ''
}
</script>

<template>
  <aside class="panneau balises" aria-label="Balises">
    <div class="gabarit-entete">
      <button
        type="button"
        class="gabarit-icone"
        :aria-expanded="aideOuverte"
        aria-label="Aide sur les balises"
        title="Aide"
        @click="aideOuverte = !aideOuverte"
      ><span class="ico-info" aria-hidden="true"></span></button>
      <div class="gabarit-actions">
        <button
          ref="boutonModifier"
          type="button"
          class="gabarit-action"
          title="Modifier la liste des balises"
          aria-label="Modifier la liste des balises"
          @click="ouvrirGestion"
        >Modifier</button>
      </div>
    </div>
    <div v-if="aideOuverte" class="gabarit-aide">
      <p>
        Placez le curseur dans le texte, puis cliquez sur une balise pour l’insérer.
        Si du texte est sélectionné, la balise s’ajoute juste après.
        Modifier permet d’ajouter vos propres balises ou de retirer celles qui ne vous servent pas.
      </p>
    </div>
    <p v-if="lectureSeule" class="gabarit-indication">Le texte est en lecture seule : les balises ne peuvent pas être insérées.</p>
    <p v-if="balises.length === 0" class="gabarit-vide">Aucune balise pour le moment. Cliquez sur « Modifier » pour en ajouter.</p>
    <ul v-else class="liste-balises" aria-label="Balises disponibles">
      <li v-for="balise in balises" :key="balise">
        <button type="button" :disabled="lectureSeule" @mousedown.prevent @click="inserer(balise)">{{ balise }}</button>
      </li>
    </ul>

    <Teleport to="body">
      <div
        v-if="gestionOuverte"
        class="voile-balises"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titre-gestion-balises"
        @mousedown.self="fermerGestion"
      >
        <section
          ref="fenetreGestion"
          class="modale-balises"
          tabindex="-1"
          @click="garderFocus"
          @keydown.escape.stop.prevent="fermerGestion"
        >
          <header>
            <h3 id="titre-gestion-balises">Modifier les balises</h3>
            <button type="button" class="fermer" @click="fermerGestion">Fermer ✕</button>
          </header>
          <p class="aide-thm">Retirer une balise de la liste ne la supprime pas des textes où elle a déjà été insérée.</p>
          <p v-if="balises.length === 0" class="gabarit-vide">La liste est vide.</p>
          <ul v-else class="gestion-balises" aria-label="Balises de la liste">
            <li v-for="balise in balises" :key="balise">
              <span>{{ balise }}</span>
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
            <label for="champ-balise">Ajouter une balise</label>
            <div class="ligne">
              <input
                id="champ-balise"
                ref="champBalise"
                v-model="saisie"
                placeholder="Par exemple : bruit de fond"
                maxlength="40"
                @input="refusee = false"
              />
              <button type="submit" :disabled="!saisie.trim()">Ajouter</button>
            </div>
            <p v-if="refusee" class="refus" role="alert">Cette balise n’est pas utilisable : évitez les crochets et les textes trop longs.</p>
          </form>
          <button type="button" class="defaut" :disabled="parDefaut" @click="reinitialiserBalises">Rétablir les balises par défaut</button>
        </section>
      </div>
    </Teleport>
  </aside>
</template>

<style scoped>
.liste-balises { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.35rem; }
.liste-balises button { padding: 0.3rem 0.6rem; border: 1px solid #d5d5e3; border-radius: 6px; background: #fff; font-size: 0.85rem; cursor: pointer; }
.liste-balises button:hover:not(:disabled) { background: #e8f0fb; }
.voile-balises { position: fixed; inset: 0; z-index: 1100; display: flex; justify-content: center; align-items: flex-start; overflow-y: auto; padding: 10vh 1rem; box-sizing: border-box; background: rgba(0, 0, 0, .45); }
.modale-balises { outline: none; box-sizing: border-box; width: min(520px, 94vw); padding: 1rem 1.25rem 1.25rem; border-radius: 10px; background: #fff; box-shadow: 0 8px 35px rgba(0, 0, 0, .3); font-size: 14px; display: grid; gap: 0.7rem; }
.modale-balises header { display: flex; align-items: center; justify-content: space-between; }
.modale-balises h3 { margin: 0; font-size: 1.05rem; }
.modale-balises .aide-thm { margin: 0; }
.fermer { border: 1px solid #bbb; border-radius: 5px; background: #fff; padding: .35rem .7rem; cursor: pointer; }
.gestion-balises { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.35rem; }
.gestion-balises li { display: flex; align-items: center; border: 1px solid #d5d5e3; border-radius: 6px; background: #fff; font-size: 0.85rem; }
.gestion-balises span { padding: 0.3rem 0.5rem 0.3rem 0.6rem; }
.gestion-balises .retirer { align-self: stretch; border: none; border-left: 1px solid #d5d5e3; border-radius: 0 6px 6px 0; background: #fafafe; color: #777; cursor: pointer; padding: 0 0.45rem; }
.gestion-balises .retirer:hover { color: #b71c1c; }
.ajout-balise { display: grid; gap: 0.3rem; font-size: 0.85rem; }
.ajout-balise .ligne { display: flex; gap: 0.4rem; }
.ajout-balise input { flex: 1; min-width: 0; }
.refus { margin: 0; color: #b71c1c; }
.defaut { justify-self: start; }
</style>
