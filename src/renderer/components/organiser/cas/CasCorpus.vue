<script setup lang="ts">
import { ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { useModificationsSuccessives } from '../../../composables/corpus/useModificationsSuccessives'
import AttributsFamilleFiche from './AttributsFamilleFiche.vue'
import CreationCas from './CreationCas.vue'
import DefinitionsAttributsCas from './DefinitionsAttributsCas.vue'
import FicheCas from './FicheCas.vue'
import ListeCas from './ListeCas.vue'
import PassagesCas from './PassagesCas.vue'

// Trois colonnes : les cas à gauche (ListeCas.vue), les passages du cas ouvert au milieu (PassagesCas.vue),
// son mémo et ses attributs à droite (FicheCas.vue).
// La création prend la place des passages ; les attributs s'ouvrent dans une fenêtre, par-dessus le cas.
const {
  casOuvert, casOuvertId, casOuverts, messageCas, creationCasEnAttente, creationFamilleEnAttente, ouvrirCas, listeCas,
} = utiliserSonal()
const { executer } = useModificationsSuccessives()

/** Formulaire de création affiché à la place des passages, parfois pour compléter une famille. */
const creation = ref<{ familleId?: string } | null>(null)
let casPrecedent: string | null = null

function ouvrirCreation(familleId?: string) {
  if (!creation.value) casPrecedent = casOuvertId.value
  casOuvertId.value = null
  // Une création non confirmée se reprend avant d'en commencer une autre.
  const attente = creationFamilleEnAttente.value
  if (attente) creation.value = { familleId: attente.type === 'completer-famille' ? attente.famille.id : undefined }
  else creation.value = { familleId: creationCasEnAttente.value ? undefined : familleId }
}
/** Revient au cas qui était ouvert avant. */
async function annulerCreation() {
  creation.value = null
  if (casPrecedent && !casOuvertId.value) await ouvrirCas(casPrecedent)
}
// Ouvrir un cas, ici ou depuis un entretien, ramène toujours à ses passages.
// La fenêtre ouverte par-dessus un entretien ne touche pas à un formulaire commencé ici.
watch(casOuvertId, (id) => { if (id && !casOuverts.value) creation.value = null }, { flush: 'sync' })

/** Fenêtre des attributs, de tout le corpus ou d'une famille. */
const fenetre = ref<{ type: 'corpus'; attributId?: string; creation?: boolean } | { type: 'famille'; familleId: string } | null>(null)
function ouvrirDepuisFenetre(id: string) {
  fenetre.value = null
  return ouvrirCas(id)
}
</script>

<template>
  <section class="cas-corpus">
    <ListeCas
      :executer="executer"
      @ouvrir="ouvrirCas"
      @nouveau="ouvrirCreation()"
      @completer="ouvrirCreation"
      @attributs-famille="fenetre = { type: 'famille', familleId: $event }"
      @registre="fenetre = { type: 'corpus' }"
    />

    <main class="document-cas">
      <p v-if="messageCas && !creation && !fenetre" class="erreur" role="alert">{{ messageCas }}</p>
      <div v-if="creation" class="defilant">
        <CreationCas
          :key="creation.familleId ?? ''"
          :famille-id="creation.familleId"
          @cree="creation = null"
          @annuler="annulerCreation"
        />
      </div>
      <p v-else-if="!casOuvert" class="vide grande">{{ listeCas.length ? 'Ouvrez un cas, ou créez-en un.' : 'Créez un premier cas avec le bouton de gauche.' }}</p>
      <PassagesCas v-else :executer="executer" />
    </main>

    <FicheCas
      :creation="!!creation"
      :executer="executer"
      @nouvel-attribut="fenetre = { type: 'corpus', creation: true }"
      @attributs-famille="fenetre = { type: 'famille', familleId: $event }"
    />

    <Teleport to="body">
      <DefinitionsAttributsCas
        v-if="fenetre?.type === 'corpus'"
        :executer="executer"
        :attribut-id="fenetre.attributId"
        :creation="fenetre.creation"
        @fermer="fenetre = null"
        @ouvrir-cas="ouvrirDepuisFenetre"
      />
      <AttributsFamilleFiche
        v-else-if="fenetre"
        :famille-id="fenetre.familleId"
        :executer="executer"
        @fermer="fenetre = null"
        @ouvrir-cas="ouvrirDepuisFenetre"
        @modifier-attribut="fenetre = { type: 'corpus', attributId: $event }"
      />
    </Teleport>
  </section>
</template>

<style src="../partages/commandes.css"></style>
<style scoped>
.cas-corpus {
  display: grid;
  grid-template-columns:
    clamp(210px, 20vw, var(--largeur-organisation))
    minmax(0, 1fr)
    clamp(240px, 21vw, var(--largeur-organisation));
  gap: 1rem;
  height: 100%;
  min-height: 0;
}
.cas-corpus > * { min-width: 0; min-height: 0; }
.liste-cas, .fiche-cas { overflow-y: auto; scrollbar-width: thin; }
.fiche-cas { padding-right: .3rem; scrollbar-gutter: stable; }

.document-cas { position: relative; display: flex; flex-direction: column; border: 1px solid #ddd; border-radius: 8px; background: #fff; overflow: hidden; }
.defilant { flex: 1; min-height: 0; overflow-y: auto; }
.vide { color: #6b6b66; }
.grande { max-width: 30rem; margin: 4rem auto 0; padding: 0 1rem; line-height: 1.5; text-align: center; }

/* Fenêtre étroite : la fiche passe sous la liste, puis tout s'empile. */
@media (max-width: 1000px) {
  .cas-corpus { grid-template: minmax(0, 1fr) minmax(0, 1fr) / 240px minmax(0, 1fr); }
  .document-cas { grid-area: 1 / 2 / 3 / 3; }
}
@media (max-width: 780px) {
  .cas-corpus { display: flex; flex-direction: column; height: auto; }
  .document-cas, .defilant { overflow: visible; }
}
</style>
