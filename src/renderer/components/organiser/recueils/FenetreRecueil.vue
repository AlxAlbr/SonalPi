<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { useModificationsSuccessives } from '../../../composables/corpus/useModificationsSuccessives'
import { apercevoirPassage } from '../../../editor/passages'
import FenetrePassages from '../partages/FenetrePassages.vue'
import EditeurRecueil from './EditeurRecueil.vue'
import PassageAPlacer from './PassageAPlacer.vue'

/**
 *  Fenêtre des recueils ouverte depuis un entretien.
 *  Elle sert à modifier un recueil et à choisir où y ajouter le passage sélectionné.
 */
const {
  associationRecueil, modificationRecueil, ajoutPassageEnAttente, creationRecueilAssociation,
  listeRecueils, recueilOuvert, recueilOuvertId, messageRecueil, donneesSourceOuverte,
  choisirRecueilDansFenetre, confirmerAjoutRecueil, fermerAjoutRecueil,
  fermerRecueils, ouvrirOccurrenceRecueilAssociee,
  lectureSeule, entretienEditable,
} = utiliserSonal()
const { executer, attendreModifications } = useModificationsSuccessives()

const ajout = computed(() => !modificationRecueil.value)
const titre = computed(() => ajout.value ? 'Ajouter à un recueil' : lectureSeule.value ? 'Recueil' : 'Modifier un recueil')
/** Une première tentative a échoué : elle se termine dans le recueil déjà choisi. */
const reprise = computed(() => Boolean(ajoutPassageEnAttente.value || creationRecueilAssociation.value))
const editeur = ref<InstanceType<typeof EditeurRecueil> | null>(null)
const elementChoisiId = ref<string | null>(null)

// Destination : un recueil existant, ou un nouveau qui ne sera créé qu'avec le passage.
const nouveau = ref(ajout.value && !ajoutPassageEnAttente.value
  && (Boolean(creationRecueilAssociation.value) || !listeRecueils.value.length))
const nom = ref(creationRecueilAssociation.value?.nom ?? '')
const champNom = ref<HTMLInputElement | null>(null)
async function choisirNouveau() {
  nouveau.value = true
  await nextTick()
  champNom.value?.focus()
}
async function choisir(id: string) {
  await executer(() => choisirRecueilDansFenetre(id))
  nouveau.value = false
}
if (ajout.value && listeRecueils.value.length) {
  void executer(() => choisirRecueilDansFenetre(ajoutPassageEnAttente.value?.recueilId ?? listeRecueils.value[0].id))
}

// Place du passage : à la fin, sauf si un autre endroit a été choisi dans ce recueil.
const place = ref({ recueilId: ajoutPassageEnAttente.value?.recueilId, avantId: ajoutPassageEnAttente.value?.avantId ?? null })
const avantId = computed(() => {
  const { recueilId, avantId } = place.value
  return recueilId === recueilOuvertId.value && recueilOuvert.value?.items.some((item) => item.id === avantId) ? avantId : null
})
const dejaAjoute = computed(() => recueilOuvert.value?.items.some((item) => item.id === ajoutPassageEnAttente.value?.item.id) ?? false)
const commentaire = ref(ajoutPassageEnAttente.value?.item.commentaireEditorial ?? '')
const carte = ref<InstanceType<typeof PassageAPlacer> | null>(null)
watch(carte, (actuelle) => (actuelle?.$el as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' }), { flush: 'post' })
async function placer(id: string | null) {
  place.value = { recueilId: recueilOuvertId.value ?? undefined, avantId: id }
  await nextTick()
  ;(carte.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true })
}

const apercu = computed(() => {
  const selection = associationRecueil.value
  const mode = nouveau.value ? 'pseudonymise' : recueilOuvert.value?.modeTexte ?? 'pseudonymise'
  const passage = selection && apercevoirPassage(donneesSourceOuverte(), selection, mode)
  return {
    titreEntretien: selection?.titreEntretien ?? '',
    texte: passage?.texte ?? '',
    locuteurs: passage?.locuteurs ?? [],
    desactive: occupe.value || reprise.value,
  }
})

const occupe = ref(false)
const erreur = ref('')
const pret = computed(() => reprise.value || (nouveau.value ? Boolean(nom.value.trim()) : Boolean(recueilOuvert.value)))
/** Enregistre les corrections faites dans le recueil ; faux si l'une d'elles n'a pas pu l'être. */
async function terminerModifications(): Promise<boolean> {
  const terminees = await editeur.value?.terminerSaisies() ?? true
  await attendreModifications()
  return terminees
}
async function confirmer() {
  if (occupe.value || !pret.value || lectureSeule.value || !entretienEditable.value) return
  occupe.value = true
  erreur.value = ''
  try {
    if (!await terminerModifications()) return
    await confirmerAjoutRecueil(recueilOuvertId.value ?? '', avantId.value, nouveau.value ? nom.value.trim() : undefined, commentaire.value)
  } catch (e) {
    erreur.value = e instanceof Error ? e.message : String(e)
    messageRecueil.value = null
    // Le recueil a pu être créé avant l'échec : on montre où le passage ira.
    const creeId = ajoutPassageEnAttente.value?.recueilId
    if (nouveau.value && creeId) await choisir(creeId)
  } finally {
    occupe.value = false
  }
}
async function peutFermer(): Promise<boolean> {
  return await terminerModifications()
    || window.confirm('Une modification du recueil n’a pas pu être enregistrée. Fermer quand même ?')
}
async function fermer(abandonner = false) {
  if (!occupe.value && await peutFermer()) await fermerAjoutRecueil(abandonner)
}
async function ouvrirEnGrand() {
  const id = recueilOuvertId.value
  if (!id || !await peutFermer()) return
  fermerRecueils()
  await ouvrirOccurrenceRecueilAssociee(id, elementChoisiId.value ?? undefined)
}
</script>

<template>
  <FenetrePassages v-if="!ajout || associationRecueil" :titre="titre" :occupe="occupe" @fermer="fermer()">
    <template v-if="!ajout && recueilOuvert" #entete>
      <button class="lien" @click="ouvrirEnGrand">Ouvrir dans « Organiser et exporter »</button>
    </template>

    <aside class="colonne" aria-label="Recueils">
      <template v-if="ajout">
        <button v-if="!nouveau" class="bouton creer" :disabled="occupe || reprise" @click="choisirNouveau">＋ Nouveau recueil</button>
        <label v-else class="creation">
          Nom du nouveau recueil
          <input ref="champNom" v-model="nom" class="champ" :disabled="occupe || reprise" @keydown.enter="confirmer">
        </label>
      </template>
      <button
        v-for="recueil in listeRecueils"
        :key="recueil.id"
        class="carte"
        :aria-current="!nouveau && recueil.id === recueilOuvertId ? 'true' : undefined"
        :title="recueil.nom"
        :disabled="occupe || (ajout && reprise)"
        @click="choisir(recueil.id)"
      >
        <b>{{ recueil.nom }}</b>
        <span>{{ recueil.items.length }} élément{{ recueil.items.length > 1 ? 's' : '' }}</span>
      </button>
    </aside>

    <main v-if="nouveau" class="contenu nouveau">
      <h3>{{ nom.trim() || 'Nouveau recueil' }}</h3>
      <p>Le recueil sera créé avec ce passage.</p>
      <PassageAPlacer ref="carte" v-model:commentaire="commentaire" v-bind="apercu" />
    </main>
    <EditeurRecueil v-else ref="editeur" v-model:element="elementChoisiId" :executer="executer" :retour-source="!ajout">
      <template v-if="ajout" #place="{ avantId: ici, repere }">
        <PassageAPlacer v-if="ici === avantId && !dejaAjoute" ref="carte" v-model:commentaire="commentaire" v-bind="apercu" />
        <button
          v-else-if="!reprise"
          class="placer"
          :disabled="occupe"
          :aria-label="ici ? `Placer le passage avant ${repere}` : 'Placer le passage à la fin'"
          @click="placer(ici)"
        ><span>Placer ici</span></button>
      </template>
    </EditeurRecueil>

    <template v-if="ajout" #pied>
      <div v-if="erreur" class="echec" role="alert">
        <p>L’ajout n’a pas pu être terminé. Vous pouvez réessayer ou fermer cette fenêtre.</p>
        <details><summary>Détails de l’erreur</summary>{{ erreur }}</details>
      </div>
      <p v-else-if="reprise" class="consigne">L’ajout reste à terminer. Un recueil déjà créé restera disponible si vous l’abandonnez.</p>
      <p v-else-if="!nouveau && recueilOuvert?.items.length" class="consigne">Pour placer le passage ailleurs, cliquez entre deux éléments du recueil.</p>
      <div data-tour="ajout-recueil-guide" class="actions">
        <button class="bouton" :disabled="occupe" @click="fermer(true)">{{ reprise ? 'Abandonner la tentative' : 'Annuler' }}</button>
        <button class="bouton fort" :disabled="occupe || !pret || lectureSeule || !entretienEditable" @click="confirmer">{{ occupe ? 'Ajout en cours…' : reprise ? 'Réessayer l’ajout' : 'Ajouter le passage' }}</button>
      </div>
    </template>
  </FenetrePassages>
</template>

<style scoped>
.creer { width: 100%; margin-bottom: .7rem; }
.creation { display: grid; gap: .3rem; margin-bottom: .7rem; padding: .6rem; border: 1px solid #2e73d8; border-radius: 6px; background: #f0f6ff; }
.carte { display: grid; gap: .15rem; width: 100%; margin: 0 0 .4rem; padding: .5rem .6rem; border: 1px solid #ddd; border-radius: 6px; background: #fff; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.carte:hover:not(:disabled) { border-color: #9db8e0; }
.carte[aria-current] { border-color: #2e73d8; background: #f0f6ff; }
.carte:disabled { cursor: default; opacity: .6; }
.carte b, .carte span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.carte span { color: #6b6b66; font-size: .76rem; }

.nouveau { grid-column: 2 / -1; padding: 1.2rem; border: 1px solid #ddd; border-radius: 8px; background: #fff; overflow-y: auto; }
.nouveau h3 { margin: 0; font-size: 1.05rem; overflow-wrap: anywhere; }
.nouveau > p { margin: .2rem 0 .8rem; color: #6b6b66; font-size: .82rem; }

/* Entre deux éléments, un trait discret devient un bouton au survol. */
.placer { position: relative; display: block; width: 100%; height: 1.1rem; margin: 0; padding: 0; border: 0; background: none; font: inherit; font-size: .75rem; cursor: pointer; }
.placer::before { content: ''; position: absolute; top: 50%; right: .6rem; left: .6rem; border-top: 1px dashed #c3cfe0; }
.placer span { position: relative; padding: 0 .6rem; border-radius: 10px; background: #2e73d8; color: #fff; line-height: 1.1rem; opacity: 0; }
.placer:is(:hover, :focus-visible) { outline: none; }
.placer:is(:hover, :focus-visible)::before { border-top: 2px solid #2e73d8; }
.placer:is(:hover, :focus-visible) span { opacity: 1; }

.echec, .consigne { flex: 1 1 18rem; min-width: 0; margin: 0; font-size: .82rem; }
.echec { color: #a51e22; }
.echec p { margin: 0; }
.consigne { color: #5d6472; }
.actions { display: flex; gap: .5rem; }
</style>
