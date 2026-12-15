<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { utiliserSonal } from '../../composables/sonal'
import { afficherErreurGlobale } from '../../erreurs'
import { comparerParagraphes, paragraphesDuTexte, type ParagrapheCompare } from '../../../shared/entretien/comparaisonVersions'
import type { EntretienFichier } from '../../../shared/format'

/**
 *  Dialogue proposé à l'ouverture d'un entretien quand des modifications faites sur ce poste
 *  n'ont pas pu être envoyées, parce que l'entretien avait été modifié en ligne entre-temps.
 *  L'entretien ouvert montre la version en ligne ; celle de l'utilisateur est gardée à part.
 *  Il doit choisir avant de continuer : rien n'est jamais écrasé sans son choix.
 *  Quand l'entretien est en lecture seule, il peut seulement fermer le dialogue ;
 *  la question revient à la prochaine ouverture.
 */
const {
  divergenceProposee,
  confirmerFusion,
  jeterDivergence,
  garderMaVersion,
  fermerDivergence,
  entretienEditable,
  editor,
} = utiliserSonal()

const quand = (iso: string) => new Date(iso).toLocaleString()

/** Choix destructif en attente de confirmation. */
const confirmation = ref<'garder' | 'jeter' | null>(null)
const enCours = ref(false)
const versionVisible = ref(false)
const seulementDifferences = ref(true)
const comparaison = ref<ParagrapheCompare[]>([])

const copie = computed(() => divergenceProposee.value?.contenu as EntretienFichier | undefined)
const nbDifferences = computed(() => comparaison.value.filter((p) => p.different).length)
const paragraphesAffiches = computed(() =>
  seulementDifferences.value ? comparaison.value.filter((p) => p.different) : comparaison.value,
)

watch(divergenceProposee, () => {
  confirmation.value = null
  versionVisible.value = false
  comparaison.value = []
})

function basculerVersion() {
  versionVisible.value = !versionVisible.value
  if (versionVisible.value && copie.value) {
    comparaison.value = comparerParagraphes(copie.value.corpsTexte, editor.value?.getJSON() ?? null)
  }
}

async function copierTexte() {
  if (!copie.value) return
  try {
    await navigator.clipboard.writeText(paragraphesDuTexte(copie.value.corpsTexte).join('\n\n'))
  } catch (e) {
    afficherErreurGlobale(e, 'Le texte n’a pas pu être copié')
  }
}

async function executer(action: () => Promise<void>, titreErreur: string) {
  enCours.value = true
  try {
    await action()
  } catch (e) {
    afficherErreurGlobale(e, titreErreur)
  } finally {
    enCours.value = false
    confirmation.value = null
  }
}

function confirmer() {
  if (confirmation.value === 'garder') void executer(garderMaVersion, 'Votre version n’a pas pu être reprise')
  else if (confirmation.value === 'jeter') void executer(jeterDivergence, 'Votre version n’a pas pu être effacée')
}
function combiner() {
  void executer(confirmerFusion, 'Les deux versions n’ont pas pu être combinées')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="divergenceProposee" class="voile-divergence">
      <div class="modale-divergence" :class="{ large: versionVisible }" role="dialog" aria-label="Entretien modifié en ligne">
        <h3>⚠️ Cet entretien a été modifié en ligne</h3>
        <p class="intro">
          Vos dernières modifications n’ont pas été envoyées, car l’entretien a été modifié en ligne entre-temps.
          Vous voyez la version en ligne ;
          <b>votre version du {{ quand(divergenceProposee.date) }} est gardée sur ce poste</b>.
        </p>
        <p v-if="!entretienEditable" class="note verrou">
          🔒 Quelqu’un d’autre travaille sur cet entretien.
          Vous pouvez consulter votre version ; vous pourrez choisir quand l’entretien sera libre.
        </p>

        <ul class="choix">
          <li>
            <button :disabled="enCours" @click="basculerVersion">
              {{ versionVisible ? 'Masquer la comparaison' : 'Comparer' }}
            </button>
            <span>Affiche votre version et surligne les passages qui diffèrent de la version en ligne.</span>
          </li>
          <li v-if="divergenceProposee.fusionnable">
            <button :disabled="enCours || !entretienEditable" @click="combiner">Combiner les deux</button>
            <span>Même texte des deux côtés : vos thèmes, commentaires et valeurs rejoignent la version en ligne.</span>
          </li>
          <li>
            <button class="primaire" :disabled="enCours || !entretienEditable" @click="confirmation = 'garder'">Garder ma version</button>
            <span>Les modifications faites en ligne sont effacées.</span>
          </li>
          <li>
            <button class="danger" :disabled="enCours" @click="confirmation = 'jeter'">Garder la version en ligne</button>
            <span>Votre version est effacée de ce poste.</span>
          </li>
          <li v-if="!entretienEditable">
            <button class="lien" :disabled="enCours" @click="fermerDivergence">Fermer</button>
            <span>Votre version reste gardée sur ce poste ; la question reviendra à la prochaine ouverture.</span>
          </li>
        </ul>

        <div v-if="confirmation" class="confirmation" role="alert">
          <p v-if="confirmation === 'garder'">Les modifications faites en ligne seront effacées.</p>
          <p v-else>Votre version sera effacée de ce poste.</p>
          <div class="boutons-confirmation">
            <button class="danger" :disabled="enCours" @click="confirmer">
              {{ confirmation === 'garder' ? 'Effacer la version en ligne' : 'Effacer ma version' }}
            </button>
            <button :disabled="enCours" @click="confirmation = null">Annuler</button>
          </div>
        </div>

        <section v-if="versionVisible && copie" class="ma-version">
          <div class="entete-version">
            <b>Votre version du {{ quand(divergenceProposee.date) }}</b>
            <label><input v-model="seulementDifferences" type="checkbox"> Seulement les passages différents</label>
            <button @click="copierTexte">Copier mon texte</button>
          </div>
          <p class="bilan">
            <template v-if="nbDifferences > 0">
              {{ nbDifferences }} passage{{ nbDifferences > 1 ? 's' : '' }} diffère{{ nbDifferences > 1 ? 'nt' : '' }}
              de la version en ligne.
            </template>
            <template v-else>Même texte que la version en ligne.</template>
            Votre version compte {{ copie.annotations.length }} annotation{{ copie.annotations.length > 1 ? 's' : '' }}
            (thèmes, commentaires, pseudonymisation), non affichées ici.
          </p>
          <div class="texte-version">
            <p v-for="(p, i) in paragraphesAffiches" :key="i" :class="{ different: p.different }">{{ p.texte || ' ' }}</p>
            <p v-if="paragraphesAffiches.length === 0" class="vide">Aucun passage différent.</p>
          </div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.voile-divergence {
  position: fixed;
  inset: 0;
  background: rgb(0 0 0 / 35%);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}
.modale-divergence {
  background: #fff;
  border-radius: 10px;
  padding: 1.2rem 1.4rem;
  max-width: 38rem;
  max-height: 92vh;
  overflow-y: auto;
  box-shadow: 0 8px 40px rgb(0 0 0 / 25%);
}
.modale-divergence.large {
  max-width: min(60rem, 95vw);
}
h3 {
  margin: 0 0 0.6rem;
  font-size: 1.05rem;
}
.intro {
  font-size: 0.9rem;
  line-height: 1.45;
  margin: 0 0 0.6rem;
}
.note {
  font-size: 0.85rem;
  margin: 0 0 0.6rem;
  padding: 0.45rem 0.6rem;
  border-radius: 6px;
}
.note.verrou {
  background: #eef3fb;
  color: #2a4d7f;
}
.choix {
  list-style: none;
  margin: 0.8rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.5rem;
}
.choix li {
  display: grid;
  grid-template-columns: 13rem 1fr;
  gap: 0.7rem;
  align-items: center;
  font-size: 0.85rem;
  color: #555;
}
button {
  border-radius: 6px;
  padding: 0.4rem 0.8rem;
  font-size: 0.88rem;
  cursor: pointer;
  border: 1px solid #ccc;
  background: #fff;
}
button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
button.primaire {
  background: #1565c0;
  border-color: #1565c0;
  color: #fff;
}
button.danger {
  color: #b3261e;
  border-color: #e3b3af;
}
button.lien {
  border: none;
  background: none;
  color: #666;
  text-align: left;
}
.confirmation {
  margin-top: 0.8rem;
  padding: 0.6rem 0.8rem;
  border: 1px solid #e3b3af;
  border-radius: 8px;
  background: #fdecea;
  font-size: 0.88rem;
}
.confirmation p {
  margin: 0 0 0.5rem;
}
.boutons-confirmation {
  display: flex;
  gap: 0.5rem;
}
.ma-version {
  margin-top: 1rem;
  border-top: 1px solid #eee;
  padding-top: 0.8rem;
}
.entete-version {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
  font-size: 0.88rem;
}
.entete-version button {
  margin-left: auto;
}
.bilan {
  font-size: 0.82rem;
  color: #666;
  margin: 0.5rem 0;
}
.texte-version {
  max-height: 45vh;
  overflow-y: auto;
  border: 1px solid #eee;
  border-radius: 6px;
  padding: 0.5rem 0.8rem;
  font-size: 0.88rem;
  line-height: 1.5;
}
.texte-version p {
  margin: 0 0 0.5rem;
  white-space: pre-wrap;
}
.texte-version p.different {
  background: #fff3cd;
  border-left: 3px solid #e0a800;
  padding-left: 0.4rem;
}
.texte-version p.vide {
  color: #888;
}
</style>
