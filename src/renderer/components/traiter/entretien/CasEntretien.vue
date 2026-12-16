<script setup lang="ts">
import { reactive } from 'vue'
import { useCasEntretien } from '../../../composables/entretien/useAssociationsEntretien'
import { entretiensDesCas } from '../../../editor/associationsEntretien'
import { utiliserSonal } from '../../../composables/sonal'
import AutresEntretiensCas from './AutresEntretiensCas.vue'
import SectionAssociation from './SectionAssociation.vue'

/** Cas qui contiennent tout ou partie de l'entretien ouvert. */
const { cas, membership, ouvertId, allerAuPassage, modifierCasDansFenetre } = utiliserSonal()
const associes = useCasEntretien()
/** Vrai si le cas peut réunir des passages hors de l'entretien ouvert. */
const depasse = (id: string) => Boolean(cas.value[id])
  && entretiensDesCas([cas.value[id]], membership.value).some((autre) => autre !== ouvertId.value)
/** Le reste du corpus n'est lu que pour les cas dépliés. */
const deplies = reactive(new Set<string>())
function basculer(id: string, event: Event) {
  if ((event.target as HTMLDetailsElement).open) deplies.add(id)
  else deplies.delete(id)
}
</script>

<template>
  <slot v-if="!associes.length" />
  <SectionAssociation
    v-for="associe in associes"
    :key="associe.id"
    :nom="associe.nom"
    :data-association="associe.id"
    @modifier="modifierCasDansFenetre(associe.id)"
  >
    <p v-if="associe.automatique" class="automatique">
      {{ associe.automatique }} <small>· réuni automatiquement</small>
    </p>
    <ul v-if="associe.passages.length" class="gabarit-liste">
      <li v-for="passage in associe.passages" :key="passage.id">
        <button
          type="button"
          class="gabarit-ligne"
          title="Retrouver ce passage dans le texte"
          @click="allerAuPassage(passage.repereId)"
        >
          <span class="gabarit-ligne-texte">
            <span class="gabarit-ligne-detail">{{ passage.locuteurs.join(', ') }}</span>
            <span class="extrait">{{ passage.texte }}</span>
          </span>
        </button>
      </li>
    </ul>
    <p v-if="associe.introuvables" class="introuvables">
      {{ associe.introuvables > 1
        ? `${associe.introuvables} passages n’existent plus dans le texte.`
        : 'Un passage n’existe plus dans le texte.' }}
    </p>
    <details v-if="depasse(associe.id)" :open="deplies.has(associe.id)" @toggle="basculer(associe.id, $event)">
      <summary>Dans les autres entretiens</summary>
      <AutresEntretiensCas v-if="deplies.has(associe.id)" :cas="cas[associe.id]" />
    </details>
  </SectionAssociation>
</template>

<style scoped>
.automatique, .introuvables { margin: 0 0 0.4rem; color: #4f5966; font-size: 0.8rem; }
.automatique small { color: #6b7480; }
.introuvables { margin: 0.4rem 0 0; color: #8a6116; }
.extrait { font-size: 0.82rem; line-height: 1.4; white-space: pre-wrap; overflow-wrap: anywhere; }
details { margin-top: 0.45rem; font-size: 0.8rem; }
summary { width: fit-content; color: #1565c0; cursor: pointer; }
summary:hover { text-decoration: underline; }
</style>
