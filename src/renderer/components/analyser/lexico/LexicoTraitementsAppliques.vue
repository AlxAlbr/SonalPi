<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { compterConcatenationsLexico, LISTES_MOTS_OUTILS, normaliserFormeLexico } from '../../../../shared/lexico/traitements'

// Fenêtre « Traitements appliqués » de Lexico : mots outils, listes proposées,
// regroupements et concaténations, avec leur retrait et l'annulation.
const emit = defineEmits<{ fermer: [] }>()
const {
  traitementsLexico, historiqueTraitementsLexico, enregistrementTraitementsLexico, occurrencesLexico, lectureSeule,
  ajouterMotsOutilsLexico, retirerMotOutilLexico,
  personnaliserListeMotsOutilsLexico, restaurerListeMotsOutilsLexico,
  retirerRegroupementLexico, ajouterConcatenationLexico, retirerConcatenationLexico,
  annulerTraitementLexico, reinitialiserTraitementsLexico,
} = utiliserSonal()

const dialogue = ref<HTMLDialogElement | null>(null)
onMounted(() => dialogue.value?.showModal())
onBeforeUnmount(() => dialogue.value?.close())

const message = ref('')
const occupe = computed(() => lectureSeule.value || enregistrementTraitementsLexico.value)
const nombreTraitements = computed(() => traitementsLexico.value.motsOutils.length
  + traitementsLexico.value.regroupements.length
  + traitementsLexico.value.concatenations.length)

const motOutil = ref('')
const listeOuverte = ref<string | null>(null)
const brouillonListe = ref<string[]>([])
const nouveauMotListe = ref('')
const suiteManuelle = ref('')
const formeSuiteManuelle = ref('')
const tokensSuiteManuelle = computed(() => suiteManuelle.value.split(/\s*\+\s*/).map(normaliserFormeLexico).filter(Boolean))
const suitesManuelles = computed(() => compterConcatenationsLexico(occurrencesLexico.value, tokensSuiteManuelle.value))

async function executer(action: () => Promise<void>, succes: string): Promise<boolean> {
  message.value = ''
  try {
    await action()
    message.value = succes
    return true
  } catch (erreur) {
    message.value = erreur instanceof Error ? erreur.message : String(erreur)
    return false
  }
}
async function ajouterMotOutil() {
  if (!motOutil.value.trim()) return
  if (await executer(() => ajouterMotsOutilsLexico([motOutil.value]), 'Mot outil ajouté.')) motOutil.value = ''
}
function contenuListe(nom: string): string[] {
  return traitementsLexico.value.listesMotsOutils?.[nom] ?? LISTES_MOTS_OUTILS[nom] ?? []
}
function ouvrirListe(nom: string) {
  if (listeOuverte.value === nom) {
    listeOuverte.value = null
    return
  }
  listeOuverte.value = nom
  brouillonListe.value = [...contenuListe(nom)]
  nouveauMotListe.value = ''
}
function ajouterAuBrouillon() {
  const forme = normaliserFormeLexico(nouveauMotListe.value)
  if (!forme || brouillonListe.value.includes(forme)) return
  brouillonListe.value.push(forme)
  nouveauMotListe.value = ''
}
async function enregistrerListe() {
  const nom = listeOuverte.value
  if (!nom) return
  if (await executer(() => personnaliserListeMotsOutilsLexico(nom, brouillonListe.value), `Liste « ${nom} » personnalisée pour ce corpus.`)) {
    brouillonListe.value = [...contenuListe(nom)]
  }
}
async function restaurerListe() {
  const nom = listeOuverte.value
  if (!nom) return
  if (await executer(() => restaurerListeMotsOutilsLexico(nom), `Liste « ${nom} » restaurée.`)) {
    brouillonListe.value = [...(LISTES_MOTS_OUTILS[nom] ?? [])]
  }
}
async function ajouterConcatenationManuelle() {
  if (suitesManuelles.value < 1) {
    message.value = 'Cette suite de formes n’apparaît pas dans les entretiens.'
    return
  }
  if (await executer(() => ajouterConcatenationLexico(tokensSuiteManuelle.value, formeSuiteManuelle.value), 'Concaténation ajoutée.')) {
    suiteManuelle.value = ''
    formeSuiteManuelle.value = ''
  }
}
</script>

<template>
  <dialog ref="dialogue" class="traitements-appliques" aria-label="Traitements appliqués" @cancel.prevent="emit('fermer')">
    <header>
      <h2>Traitements appliqués</h2>
      <button autofocus @click="emit('fermer')">Fermer</button>
    </header>
    <p v-if="lectureSeule" class="message avertissement">Ce corpus est en lecture seule : les traitements sont consultables, pas modifiables.</p>
    <p v-if="message" class="message" role="status">{{ message }}</p>
    <div class="boutons">
      <button :disabled="occupe || !historiqueTraitementsLexico.length" @click="executer(annulerTraitementLexico, 'Dernière modification annulée.')">Annuler la dernière modification</button>
      <button :disabled="occupe || !nombreTraitements" @click="executer(reinitialiserTraitementsLexico, 'Tous les traitements ont été retirés.')">Tout retirer</button>
    </div>

    <fieldset class="colonnes" :disabled="occupe">
      <section>
        <h3>Mots outils</h3>
        <p class="aide">Ces formes sont retirées du tableau et des concordances.</p>
        <div class="saisie"><input v-model="motOutil" type="text" placeholder="Ajouter une forme" aria-label="Ajouter un mot outil" @keyup.enter="ajouterMotOutil"><button @click="ajouterMotOutil">Ajouter</button></div>
        <div class="listes">
          <span v-for="(_, nom) in LISTES_MOTS_OUTILS" :key="nom" class="liste">
            <button @click="executer(() => ajouterMotsOutilsLexico(contenuListe(nom)), `Liste « ${nom} » ajoutée.`)">+ {{ nom }}<template v-if="traitementsLexico.listesMotsOutils?.[nom] !== undefined"> · modifiée</template></button>
            <button class="voir" :aria-label="`Voir et modifier la liste ${nom}`" :aria-expanded="listeOuverte === nom" @click="ouvrirListe(nom)">…</button>
          </span>
        </div>
        <div v-if="listeOuverte" class="edition">
          <p><strong>{{ listeOuverte }}</strong> : contenu ajouté par « + {{ listeOuverte }} » dans ce corpus.</p>
          <ul class="pastilles"><li v-for="mot in brouillonListe" :key="mot">{{ mot }}<button :aria-label="`Retirer ${mot} de la liste`" @click="brouillonListe = brouillonListe.filter((item) => item !== mot)">×</button></li></ul>
          <p v-if="!brouillonListe.length" class="aide">Cette liste est vide.</p>
          <div class="saisie"><input v-model="nouveauMotListe" type="text" placeholder="Ajouter à cette liste" @keyup.enter.prevent="ajouterAuBrouillon"><button @click="ajouterAuBrouillon">Ajouter</button></div>
          <div class="boutons">
            <button class="principal" @click="enregistrerListe">Enregistrer cette liste</button>
            <button v-if="traitementsLexico.listesMotsOutils?.[listeOuverte] !== undefined" @click="restaurerListe">Restaurer la liste d’origine</button>
            <button @click="listeOuverte = null">Fermer la liste</button>
          </div>
        </div>
        <ul class="pastilles"><li v-for="mot in traitementsLexico.motsOutils" :key="mot">{{ mot }}<button :aria-label="`Réafficher ${mot}`" :title="`Réafficher ${mot}`" @click="executer(() => retirerMotOutilLexico(mot), `« ${mot} » est de nouveau compté.`)">×</button></li></ul>
        <p v-if="!traitementsLexico.motsOutils.length" class="aide">Aucun mot outil.</p>
      </section>

      <section>
        <h3>Regroupements</h3>
        <p class="aide">Pour en créer, cochez des formes dans le tableau puis choisissez « Regrouper ».</p>
        <ul class="regles"><li v-for="regroupement in traitementsLexico.regroupements" :key="regroupement.id"><span><strong>{{ regroupement.forme }}</strong> ← {{ regroupement.membres.join(', ') }}</span><button @click="executer(() => retirerRegroupementLexico(regroupement.id), 'Regroupement retiré.')">Retirer</button></li></ul>
        <p v-if="!traitementsLexico.regroupements.length" class="aide">Aucun regroupement.</p>
      </section>

      <section>
        <h3>Concaténations</h3>
        <ul class="regles"><li v-for="regle in traitementsLexico.concatenations" :key="regle.id"><span><strong>{{ regle.forme }}</strong> ← {{ regle.sequence.join(' + ') }}</span><button @click="executer(() => retirerConcatenationLexico(regle.id), 'Concaténation retirée.')">Retirer</button></li></ul>
        <p v-if="!traitementsLexico.concatenations.length" class="aide">Aucune concaténation.</p>
        <label>Ajouter une suite de formes, séparées par + <input v-model="suiteManuelle" type="text" placeholder="prise + en + charge"></label>
        <template v-if="tokensSuiteManuelle.length >= 2">
          <label>Forme obtenue <input v-model="formeSuiteManuelle" type="text" :placeholder="tokensSuiteManuelle.join(' ')"></label>
          <small>{{ suitesManuelles }} suite(s) trouvée(s).</small>
          <button :disabled="suitesManuelles < 1" @click="ajouterConcatenationManuelle">Ajouter la concaténation</button>
        </template>
      </section>
    </fieldset>
  </dialog>
</template>

<style scoped>
.traitements-appliques { width: min(860px, 94vw); max-height: 85vh; box-sizing: border-box; overflow: auto; padding: 1rem 1.1rem; border: 1px solid #b8c4d0; border-radius: 8px; font-size: 0.84rem; }
.traitements-appliques::backdrop { background: rgb(0 0 0 / 45%); }
header { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.6rem; }
h2 { margin: 0; font-size: 1.1rem; }
h3 { margin: 0; font-size: 0.9rem; }
button { padding: 0.3rem 0.6rem; border: 1px solid #cfd3da; border-radius: 6px; background: #fff; color: #222; font: inherit; cursor: pointer; }
button:disabled { color: #a3a39e; cursor: default; }
button.principal { border-color: #3976b8; background: #e7f0fc; color: #1d4f91; }
.boutons { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.message { margin: 0 0 0.5rem; padding: 0.3rem 0.5rem; border-radius: 5px; background: #edf6e9; color: #305b28; }
.message.avertissement { background: #fff2d9; color: #6a4b08; }
.colonnes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.9rem; min-width: 0; margin: 0.8rem 0 0; padding: 0; border: 0; }
section { display: grid; align-content: start; gap: 0.4rem; min-width: 0; padding: 0.6rem; border: 1px solid #e0e3e8; border-radius: 6px; }
.aide { margin: 0; color: #6b6b66; font-size: 0.78rem; }
label { display: grid; gap: 0.15rem; color: #555; font-size: 0.78rem; }
input[type="text"] { min-width: 0; padding: 0.25rem 0.4rem; border: 1px solid #cfd3da; border-radius: 5px; font: inherit; }
.saisie { display: flex; gap: 0.3rem; }
.saisie input { flex: 1; }
.listes { display: flex; flex-wrap: wrap; gap: 0.3rem; }
.liste { display: inline-flex; }
.liste button { padding: 0.15rem 0.35rem; font-size: 0.74rem; }
.liste button:first-child { border-radius: 6px 0 0 6px; }
.liste .voir { border-left: 0; border-radius: 0 6px 6px 0; }
.edition { display: grid; gap: 0.35rem; padding: 0.5rem; border: 1px solid #d8dee8; border-radius: 6px; background: #f7f9fc; }
.edition p { margin: 0; }
.pastilles { display: flex; flex-wrap: wrap; gap: 0.25rem; max-height: 12rem; overflow: auto; margin: 0; padding: 0; list-style: none; }
.pastilles li { display: inline-flex; align-items: center; gap: 0.15rem; padding: 0.1rem 0.2rem 0.1rem 0.45rem; border: 1px solid #d8dee8; border-radius: 10px; background: #fff; font-size: 0.76rem; }
.pastilles button { padding: 0 0.2rem; border: 0; background: none; color: #666; }
.regles { max-height: 14rem; overflow: auto; margin: 0; padding: 0; list-style: none; }
.regles li { display: flex; justify-content: space-between; align-items: center; gap: 0.35rem; padding: 0.25rem 0; border-top: 1px solid #edf0f4; font-size: 0.78rem; }
.regles button { flex: none; padding: 0.1rem 0.35rem; font-size: 0.72rem; }
@media (max-width: 780px) { .colonnes { grid-template-columns: minmax(0, 1fr); } }
</style>
