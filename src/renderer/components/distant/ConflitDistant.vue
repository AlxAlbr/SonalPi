<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { utiliserSonal } from '../../composables/sonal'
import { afficherErreurGlobale } from '../../erreurs'
import { avecAttente } from '../../attente'
import { comparerParagraphes, paragraphesDuTexte, type ParagrapheCompare } from '../../../shared/entretien/comparaisonVersions'
import type { EntretienFichier } from '../../../shared/format'

/**
 *  Bandeau affiché quand l'entretien ouvert a été modifié ailleurs, par exemple sur le site Nextcloud.
 *  L'entretien reste tel que l'utilisateur l'a ouvert et il peut continuer à travailler ;
 *  rien n'est envoyé ni remplacé tant qu'il n'a pas choisi quelle version garder.
 */
const {
  statutSession, editor, lireVersionServeurConflit, garderMaVersionConflit, prendreVersionServeurConflit,
  fusionPossible, absorberFusion,
} = utiliserSonal()

const depuis = computed(() => {
  const statut = statutSession.value
  return statut.etat === 'a-nous' && statut.conflitDistant
    ? new Date(statut.conflitDistant).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null
})

/** Choix qui efface quelque chose, en attente d'un second clic. */
const confirmation = ref<'garder' | 'prendre' | null>(null)
const enCours = ref(false)
const comparaisonOuverte = ref(false)
const seulementDifferences = ref(true)
const comparaison = ref<ParagrapheCompare[]>([])
const texteServeur = ref<string[]>([])
const nbDifferences = computed(() => comparaison.value.filter((p) => p.different).length)

/** Version du serveur, lue dès que le conflit est signalé.
 *  Quand le texte est le même des deux côtés, les deux versions peuvent être réunies sans rien perdre. */
const versionServeur = ref<EntretienFichier | null>(null)
const reunissable = computed(() => !!versionServeur.value && fusionPossible(versionServeur.value))
watch(depuis, async (valeur) => {
  versionServeur.value = null
  if (!valeur) return
  try { versionServeur.value = await lireVersionServeurConflit() } catch { /* le bouton de réunion reste masqué */ }
}, { immediate: true })
const paragraphesAffiches = computed(() =>
  seulementDifferences.value ? comparaison.value.filter((p) => p.different) : comparaison.value,
)

async function voirDifferences() {
  try {
    const version = await lireVersionServeurConflit()
    if (!version) return
    comparaison.value = comparerParagraphes(version.corpsTexte, editor.value?.getJSON() ?? null)
    texteServeur.value = paragraphesDuTexte(version.corpsTexte)
    comparaisonOuverte.value = true
  } catch (e) {
    afficherErreurGlobale(e, 'La version du serveur n’a pas pu être lue')
  }
}

async function copierTexteServeur() {
  try {
    await navigator.clipboard.writeText(texteServeur.value.join('\n\n'))
  } catch (e) {
    afficherErreurGlobale(e, 'Le texte n’a pas pu être copié')
  }
}

async function executer(action: () => Promise<void>, message: string, titreErreur: string) {
  enCours.value = true
  try {
    await avecAttente(message, action)
    comparaisonOuverte.value = false
  } catch (e) {
    afficherErreurGlobale(e, titreErreur)
  } finally {
    enCours.value = false
    confirmation.value = null
  }
}

function confirmer() {
  if (confirmation.value === 'garder') {
    void executer(garderMaVersionConflit, 'Envoi de votre version…', 'Votre version n’a pas pu être envoyée')
  } else if (confirmation.value === 'prendre') {
    void executer(prendreVersionServeurConflit, 'Chargement de la version du serveur…', 'La version du serveur n’a pas pu être chargée')
  }
}
function reunir() {
  const version = versionServeur.value
  if (!version) return
  void executer(async () => {
    await absorberFusion(version)
    await garderMaVersionConflit()
  }, 'Réunion des deux versions…', 'Les deux versions n’ont pas pu être réunies')
}
</script>

<template>
  <div v-if="depuis" class="conflit-distant" role="alert">
    <p>
      ⚠️ <b>Cet entretien a été modifié ailleurs</b> (par exemple sur le site Nextcloud), vu à {{ depuis }}.
      Vous pouvez continuer à travailler : vos modifications restent sur ce poste,
      mais rien n’est envoyé tant que vous n’avez pas choisi quelle version garder.
    </p>
    <div class="actions">
      <button :disabled="enCours" @click="voirDifferences">Voir les différences</button>
      <button
        v-if="reunissable"
        :disabled="enCours"
        title="Le texte est le même des deux côtés : les annotations, valeurs et locuteurs ajoutés sur le serveur rejoignent votre version."
        @click="reunir"
      >Réunir les deux versions</button>
      <button class="primaire" :disabled="enCours" @click="confirmation = 'garder'">Garder ma version</button>
      <button class="danger" :disabled="enCours" @click="confirmation = 'prendre'">Prendre la version du serveur</button>
    </div>
    <div v-if="confirmation" class="confirmation">
      <p v-if="confirmation === 'garder'">Votre version va remplacer celle du serveur : les modifications faites ailleurs seront perdues. Continuer ?</p>
      <p v-else>La version du serveur va remplacer la vôtre : vos modifications faites sur ce poste depuis l’ouverture seront perdues. Continuer ?</p>
      <div class="actions">
        <button class="danger" :disabled="enCours" @click="confirmer">
          {{ confirmation === 'garder' ? 'Oui, remplacer la version du serveur' : 'Oui, abandonner mes modifications' }}
        </button>
        <button :disabled="enCours" @click="confirmation = null">Non</button>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="comparaisonOuverte" class="voile-conflit" @click.self="comparaisonOuverte = false">
        <section class="modale-conflit" role="dialog" aria-label="Différences avec la version du serveur">
          <div class="entete">
            <h3>Version du serveur</h3>
            <button class="fermer" aria-label="Fermer" @click="comparaisonOuverte = false">✕</button>
          </div>
          <p class="bilan">
            <template v-if="nbDifferences > 0">
              {{ nbDifferences }} passage{{ nbDifferences > 1 ? 's' : '' }} de la version du serveur
              diffère{{ nbDifferences > 1 ? 'nt' : '' }} de la vôtre ; ils sont surlignés.
            </template>
            <template v-else>Le texte est identique ; les différences portent sur les thèmes, commentaires, locuteurs ou valeurs.</template>
          </p>
          <div class="options">
            <label><input v-model="seulementDifferences" type="checkbox"> Seulement les passages différents</label>
            <button @click="copierTexteServeur">Copier tout le texte du serveur</button>
          </div>
          <div class="texte-version">
            <p v-for="(p, i) in paragraphesAffiches" :key="i" :class="{ different: p.different }">{{ p.texte || ' ' }}</p>
            <p v-if="paragraphesAffiches.length === 0" class="vide">Aucun passage différent.</p>
          </div>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.conflit-distant {
  margin: 0.4rem 0;
  padding: 0.6rem 0.8rem;
  border: 1px solid #e0a800;
  border-radius: 8px;
  background: #fff8e1;
  color: #5c4500;
  font-size: 0.85rem;
}
.conflit-distant p {
  margin: 0 0 0.5rem;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.confirmation {
  margin-top: 0.5rem;
  padding: 0.5rem 0.7rem;
  border: 1px solid #e3b3af;
  border-radius: 6px;
  background: #fdecea;
  color: #5c1d18;
}
button {
  border-radius: 6px;
  padding: 0.35rem 0.8rem;
  font-size: 0.85rem;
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
.voile-conflit {
  position: fixed;
  inset: 0;
  background: rgb(0 0 0 / 35%);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}
.modale-conflit {
  background: #fff;
  border-radius: 10px;
  padding: 1rem 1.3rem;
  width: min(60rem, 95vw);
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 8px 40px rgb(0 0 0 / 25%);
}
.entete {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.entete h3 {
  margin: 0;
  font-size: 1.05rem;
}
.fermer {
  border: none;
  background: none;
  font-size: 1rem;
}
.bilan {
  font-size: 0.85rem;
  color: #555;
}
.options {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  font-size: 0.85rem;
  margin-bottom: 0.5rem;
}
.texte-version {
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
