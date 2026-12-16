<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { projeterNomsLocuteurs } from '../../../../shared/corpus/nomsLocuteurs'
import AttributsCasFiche from './AttributsCasFiche.vue'
import { decrireOrigine, pluriel, problemesCas } from './texteCas'

/** Colonne de droite : ce qu'on sait du cas ouvert, sans ses passages. */
const props = defineProps<{
  /** Vrai pendant la création d'un cas, dans la colonne du milieu. */
  creation?: boolean
  /** Vrai dans la fenêtre d'un entretien : créer un attribut demande l'écran des cas. */
  dansFenetre?: boolean
  executer: (action: () => Promise<unknown>) => Promise<boolean>
}>()
defineEmits<{ nouvelAttribut: []; attributsFamille: [familleId: string] }>()

const {
  casOuvert, casOuvertId, projectionCas, inventaireLocuteursCas, entretiensCas, variablesCas,
  modifierMemoCas, lectureSeule,
} = utiliserSonal()

const idMemo = useId()
/** Mémo en cours d'écriture ; il reste affiché si l'enregistrement échoue. */
const brouillon = ref<string | null>(null)
watch(casOuvertId, () => { brouillon.value = null }, { flush: 'sync' })
async function enregistrerMemo() {
  const id = casOuvertId.value
  const memo = brouillon.value
  if (!id || memo === null) return
  if (await props.executer(() => modifierMemoCas(memo, id)) && casOuvertId.value === id && brouillon.value === memo) {
    brouillon.value = null
  }
}
/** Enregistre ce qui est en cours d'écriture ; faux si le mémo n'a pas pu l'être. */
async function terminerSaisies(): Promise<boolean> {
  await enregistrerMemo()
  return brouillon.value === null
}
defineExpose({ terminerSaisies })

const titres = computed(() => new Map(entretiensCas.value.map(({ id, nom }) => [id, nom])))
const personnes = computed(() => new Map((inventaireLocuteursCas.value ? projeterNomsLocuteurs(inventaireLocuteursCas.value) : [])
  .map(({ id, nom }) => [id, nom])))
const problemes = computed(() => projectionCas.value
  ? problemesCas(projectionCas.value, (id) => titres.value.get(id) ?? 'Entretien retiré') : [])
const origines = computed(() => (casOuvert.value?.regles ?? []).flatMap((regle) => decrireOrigine(regle, {
  personne: (id) => personnes.value.get(id), entretien: (id) => titres.value.get(id), variables: variablesCas.value,
})))
const ajouts = computed(() => casOuvert.value?.rattachements.length ?? 0)
</script>

<template>
  <aside class="panneau fiche-cas" aria-label="Fiche du cas">
    <template v-if="creation">
      <h3>À quoi sert un cas ?</h3>
      <p>Un cas réunit les passages d’une personne, d’un lieu, d’un événement… Les passages restent dans leurs entretiens.</p>
      <p>Vous pourrez toujours en ajouter à la main ensuite, et écrire un mémo.</p>
    </template>
    <template v-else-if="!casOuvert">
      <h3>Fiche du cas</h3>
      <p>Ouvrez un cas pour voir son mémo et ses attributs.</p>
    </template>
    <template v-else>
      <section v-if="problemes.length" class="a-verifier" aria-label="À vérifier">
        <h3>À vérifier</h3>
        <p v-for="probleme in problemes" :key="probleme">{{ probleme }}</p>
      </section>

      <section aria-label="Mémo du cas">
        <h3><label :for="idMemo">Mémo</label></h3>
        <textarea
          :id="idMemo"
          class="champ memo"
          :value="brouillon ?? casOuvert.memo"
          :disabled="lectureSeule"
          placeholder="Vos notes sur ce cas"
          @input="brouillon = ($event.target as HTMLTextAreaElement).value"
          @change="enregistrerMemo"
        ></textarea>
      </section>

      <AttributsCasFiche
        :key="casOuvert.id"
        :executer="executer"
        :dans-fenetre="dansFenetre"
        @nouvel-attribut="$emit('nouvelAttribut')"
        @attributs-famille="$emit('attributsFamille', $event)"
      />

      <section aria-label="Origine des passages">
        <h3>D’où viennent les passages ?</h3>
        <template v-if="origines.length">
          <div v-for="(origine, index) in origines" :key="index">
            <p>{{ origine.phrase }}</p>
            <details v-if="origine.noms.length">
              <summary>Voir les {{ origine.noms.length }} noms</summary>
              <ul><li v-for="(nom, rang) in origine.noms" :key="rang">{{ nom }}</li></ul>
            </details>
          </div>
          <p class="aide">Se met à jour avec les entretiens.</p>
          <p v-if="ajouts">Plus {{ pluriel(ajouts, 'passage') }} ajouté{{ ajouts > 1 ? 's' : '' }} à la main.</p>
        </template>
        <p v-else>Uniquement des passages ajoutés à la main.</p>
        <details>
          <summary>Comment ajouter un passage ?</summary>
          <p>
            Dans un entretien, sélectionnez le texte voulu, faites un clic droit,
            puis choisissez « Associer à un cas… ».
          </p>
        </details>
      </section>
    </template>
  </aside>
</template>

<style scoped>
.fiche-cas { box-sizing: border-box; font-size: .82rem; }
.fiche-cas :deep(h3) { margin: 0; font-size: .95rem; }
.fiche-cas :deep(p) { margin: .4rem 0 0; line-height: 1.4; overflow-wrap: anywhere; }
.fiche-cas > :deep(section + section) { margin-top: 1.1rem; padding-top: 1rem; border-top: 1px solid #e5e5ef; }
.fiche-cas > :deep(.a-verifier + section) { border-top: 0; padding-top: 0; }
.fiche-cas :deep(.aide) { color: #6b6b66; font-size: .78rem; }
.fiche-cas :deep(summary) { width: fit-content; color: #1d5fae; cursor: pointer; }
.fiche-cas :deep(summary:hover) { text-decoration: underline; }
.a-verifier { padding: .6rem .75rem; border-radius: 8px; background: #fff2d9; color: #5c4300; }
.memo { display: block; min-height: 4.6rem; margin-top: .45rem; field-sizing: content; }
details { margin-top: .5rem; }
ul { margin: .3rem 0 0; padding-left: 1.1rem; }
</style>
