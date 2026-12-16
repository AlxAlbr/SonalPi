<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAssociationsEntretien } from '../../../composables/entretien/useAssociationsEntretien'
import type { AssociationEntretien } from '../../../editor/associationsEntretien'
import { utiliserSonal } from '../../../composables/sonal'

/** Cas ou recueils qui reprennent l'entretien ouvert, affichés dans le volet de droite. */
const props = defineProps<{ type: 'cas' | 'recueils'; lectureSeule: boolean }>()

const {
  passageATraiter, allerAuPassage, gesteDisponible,
  afficherCasPourAssociation, afficherRecueilsPourAssociation,
  ouvrirCasAssocie, ouvrirOccurrenceRecueilAssociee,
} = utiliserSonal()

const associations = useAssociationsEntretien(props.type)

const textes = {
  cas: {
    titre: 'Cas', un: 'un cas', ouvrir: 'Ouvrir ce cas dans « Organiser et exporter »',
    aide: 'Les cas qui contiennent une partie de cet entretien. Cliquez sur un passage pour le retrouver dans le texte, ou sur le nom du cas pour l’ouvrir.',
    vide: 'Aucun cas ne contient cet entretien pour le moment.',
  },
  recueils: {
    titre: 'Recueils', un: 'un recueil', ouvrir: 'Ouvrir ce recueil dans « Organiser et exporter »',
    aide: 'Les recueils qui citent cet entretien. Cliquez sur un passage pour le retrouver dans le texte, ou sur le nom du recueil pour l’ouvrir.',
    vide: 'Aucun recueil ne cite cet entretien pour le moment.',
  },
}[props.type]

const ajoutPossible = computed(() => !props.lectureSeule && gesteDisponible('definitionsAvecSources'))
const CONSIGNE = 'Sélectionnez du texte, puis cliquez sur « + Passage ».'

const aideOuverte = ref(false)
// Sans sélection, le bouton rappelle le geste à faire.
const indication = ref('')

function ajouterPassage() {
  indication.value = passageATraiter() ? '' : CONSIGNE
  if (indication.value) return
  if (props.type === 'cas') void afficherCasPourAssociation()
  else afficherRecueilsPourAssociation()
}

function ouvrir({ id, passages, introuvables }: AssociationEntretien) {
  if (props.type === 'cas') void ouvrirCasAssocie(id)
  else void ouvrirOccurrenceRecueilAssociee(id, passages[0]?.id ?? introuvables[0])
}
</script>

<template>
  <aside class="panneau associations" :aria-label="textes.titre">
    <div class="corpus-tete">
      <h3>{{ textes.titre }}</h3>
    </div>
    <div class="gabarit-entete">
      <button
        type="button"
        class="gabarit-icone"
        :aria-expanded="aideOuverte"
        :aria-label="`Aide sur les ${type}`"
        title="Aide"
        @click="aideOuverte = !aideOuverte"
      ><span class="ico-info" aria-hidden="true"></span></button>
      <div v-if="ajoutPossible" class="gabarit-actions">
        <button
          type="button"
          class="gabarit-action"
          :title="`Ajouter le passage sélectionné à ${textes.un}`"
          @mousedown.prevent
          @click="ajouterPassage"
        >+ Passage</button>
      </div>
    </div>
    <div v-if="aideOuverte" class="gabarit-aide"><p>{{ textes.aide }}</p></div>
    <p v-if="indication" class="gabarit-indication" role="status">{{ indication }}</p>

    <p v-if="!associations.length" class="gabarit-vide">{{ textes.vide }}{{ ajoutPossible && !indication ? ` ${CONSIGNE}` : '' }}</p>
    <section v-for="association in associations" :key="association.id" class="association" :data-association="association.id">
      <h4>
        <button type="button" :title="textes.ouvrir" @click="ouvrir(association)">
          <span class="nom">{{ association.nom }}</span>
          <span class="ouvrir" aria-hidden="true">Ouvrir</span>
        </button>
      </h4>
      <p v-if="association.automatique" class="automatique">
        {{ association.automatique }} <small>· réuni automatiquement</small>
      </p>
      <ul v-if="association.passages.length" class="gabarit-liste">
        <li v-for="passage in association.passages" :key="passage.id">
          <button
            type="button"
            class="gabarit-ligne"
            title="Retrouver ce passage dans le texte"
            @click="allerAuPassage(passage.repereId)"
          >
            <span class="gabarit-ligne-texte">
              <span class="extrait">{{ passage.texte }}</span>
              <span v-if="passage.locuteurs.length" class="gabarit-ligne-detail">{{ passage.locuteurs.join(', ') }}</span>
              <span v-if="passage.commentaire" class="gabarit-ligne-detail commentaire">{{ passage.commentaire }}</span>
            </span>
          </button>
        </li>
      </ul>
      <p v-if="association.introuvables.length" class="introuvables">
        {{ association.introuvables.length > 1
          ? `${association.introuvables.length} passages n’existent plus dans le texte.`
          : 'Un passage n’existe plus dans le texte.' }}
      </p>
    </section>
  </aside>
</template>

<style scoped>
.association + .association {
  margin-top: 0.9rem;
  padding-top: 0.7rem;
  border-top: 1px solid #eef1f5;
}
.association h4 {
  margin: 0 0 0.35rem;
  font-size: 0.85rem;
}
.association h4 button {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  width: 100%;
  padding: 0.1rem 0;
  border: 0;
  background: none;
  color: #2b3d55;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.nom {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.ouvrir {
  color: #1565c0;
  font-size: 0.78rem;
  font-weight: 400;
  opacity: 0;
}
.association h4 button:hover .ouvrir,
.association h4 button:focus-visible .ouvrir {
  opacity: 1;
}
.association h4 button:hover .nom {
  color: #1565c0;
}
.automatique,
.introuvables {
  margin: 0 0 0.4rem;
  color: #4f5966;
  font-size: 0.8rem;
}
.automatique small {
  color: #8a8f98;
}
.introuvables {
  margin: 0.4rem 0 0;
  color: #b06e0f;
}
.extrait {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  font-size: 0.82rem;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.gabarit-ligne-detail {
  margin-top: 0.15rem;
}
.commentaire {
  font-style: italic;
}
</style>
