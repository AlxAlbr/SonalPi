<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import type { RattachementCas } from '../../../../shared/corpus/cas'
import type { PassageCasProjete } from '../../../editor/cas'
import { entretienDe, pluriel, resumeCas } from './texteCas'

/**
 *  Passages du cas ouvert, réunis par entretien.
 *  Ils servent à l'écran des cas et à la fenêtre ouverte depuis un entretien.
 */
const props = withDefaults(defineProps<{
  /** Enregistre une modification à son tour ; vrai si elle a réussi. */
  executer: (action: () => Promise<unknown>) => Promise<boolean>
  /** Passage montré à sa future place, avant d'être ajouté. */
  aAjouter?: PassageCasProjete | null
  /** Faux pendant un ajout : quitter le cas ferait perdre le passage à ajouter. */
  retourSource?: boolean
}>(), { aAjouter: null, retourSource: true })

const {
  casOuvert, casOuvertId, projectionCas, vueMateriauxCas, modeTexteCas, modeMateriauxCas,
  chargementCas, etatSauvegardeCas, lectureSeule,
  actualiserCas, retirerRattachementCas, retraitCasAnnulable, retablirRattachementCas,
  changerModeTexteCas, voirPassageCas,
} = utiliserSonal()

/** Passages réunis par entretien, dans l'ordre du texte. */
const groupes = computed(() => {
  const parEntretien = new Map<string, PassageCasProjete[]>()
  const passages = vueMateriauxCas.value?.passages ?? []
  for (const passage of props.aAjouter && vueMateriauxCas.value ? [...passages, props.aAjouter] : passages) {
    const id = entretienDe(passage)
    parEntretien.set(id, [...parEntretien.get(id) ?? [], passage])
  }
  if (props.aAjouter) {
    // Un passage introuvable n'a plus de place dans le texte : il reste en dernier.
    parEntretien.get(entretienDe(props.aAjouter))?.sort((a, b) => (a.from ?? Infinity) - (b.from ?? Infinity) || 0)
  }
  return [...parEntretien].map(([id, passages]) => ({ id, titre: passages[0].titreEntretien, passages }))
})
const bilan = computed(() => {
  const mots = projectionCas.value?.metriques.motsSansDoubleCompte ?? 0
  return [resumeCas(projectionCas.value), mots ? pluriel(mots, 'mot') : ''].filter(Boolean).join(' · ')
})
const estManuel = (passage: PassageCasProjete) => passage.origine.type === 'manuel'
const enAttente = (passage: PassageCasProjete) => passage === props.aAjouter
const clePassage = (passage: PassageCasProjete, rang: number) =>
  passage.origine.type === 'manuel' ? passage.origine.rattachementId : `auto-${rang}`
const messageVide = computed(() => {
  if (projectionCas.value?.problemes && modeMateriauxCas.value !== 'manuels') return 'Aucun passage n’a pu être lu. Voyez « À vérifier » à droite.'
  if (modeMateriauxCas.value === 'regles') return 'Aucun passage réuni automatiquement pour l’instant.'
  const debut = modeMateriauxCas.value === 'manuels' ? 'Aucun passage ajouté à la main.' : 'Aucun passage dans ce cas.'
  return `${debut} Dans un entretien, sélectionnez un texte, faites un clic droit, puis « Associer à un cas… ».`
})

// Retrait immédiat, avec la possibilité de revenir en arrière pendant quelques secondes.
const retrait = shallowRef<{ casId: string; rattachement: RattachementCas } | null>(null)
let finRetrait: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(finRetrait))
watch(casOuvertId, () => { retrait.value = null })
async function retirer(passage: PassageCasProjete) {
  const { origine } = passage
  if (origine.type !== 'manuel') return
  await props.executer(async () => {
    const cas = casOuvert.value
    const rattachement = cas?.rattachements.find(({ id }) => id === origine.rattachementId)
    if (!cas || !rattachement) return
    const annulable = retraitCasAnnulable()
    if (!annulable && !window.confirm('Ce retrait ne pourra pas être annulé. Continuer ?')) return
    await retirerRattachementCas(rattachement)
    if (!annulable) return
    retrait.value = { casId: cas.id, rattachement }
    clearTimeout(finRetrait)
    finRetrait = setTimeout(() => { retrait.value = null }, 10_000)
  })
}
async function annulerRetrait() {
  const annule = retrait.value
  if (!annule) return
  clearTimeout(finRetrait)
  if (await props.executer(() => retablirRattachementCas(annule.casId, annule.rattachement))) retrait.value = null
}

const feuille = ref<HTMLElement | null>(null)
watch([casOuvertId, modeMateriauxCas], async () => {
  await nextTick()
  feuille.value?.scrollTo({ top: 0 })
})
/** Amène à l'écran le passage qui va être ajouté. */
watch([() => props.aAjouter, vueMateriauxCas], async ([ajout]) => {
  if (!ajout) return
  await nextTick()
  feuille.value?.querySelector('.a-ajouter')?.scrollIntoView({ block: 'center' })
}, { immediate: true })
</script>

<template>
  <div v-if="casOuvert" class="passages-cas">
    <header class="entete-document">
      <div class="identite">
        <h2 class="nom-cas" :title="casOuvert.nom">{{ casOuvert.nom }}</h2>
        <p>
          <span class="bilan">{{ bilan }}</span> ·
          <span class="etat-enregistrement" :class="etatSauvegardeCas" role="status">{{ etatSauvegardeCas === 'conflit' ? 'non enregistré' : etatSauvegardeCas }}</span>
        </p>
      </div>
      <div class="affichage">
        <select v-if="casOuvert.regles.length" v-model="modeMateriauxCas" class="champ" aria-label="Passages affichés">
          <option value="tous">Tous les passages</option>
          <option value="regles">Réunis automatiquement</option>
          <option value="manuels">Ajoutés à la main</option>
        </select>
        <select
          class="champ"
          :value="modeTexteCas"
          aria-label="Mode du texte des cas"
          @change="changerModeTexteCas(($event.target as HTMLSelectElement).value as 'pseudonymise' | 'original')"
        >
          <option value="pseudonymise">Texte pseudonymisé</option>
          <option value="original">Texte original</option>
        </select>
        <button class="bouton" :aria-busy="chargementCas" title="Relire les passages dans les entretiens" @click="actualiserCas()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5M20 4v4.5h-4.5" /></svg>
          Actualiser
        </button>
      </div>
    </header>
    <p v-if="modeTexteCas === 'original'" class="avertissement original">
      Les transcriptions et les noms originaux sont affichés. Le nom du cas et sa fiche peuvent aussi contenir des informations identifiantes.
    </p>
    <p v-else class="avertissement">
      Les passages et les locuteurs sont pseudonymisés. Le nom du cas et sa fiche ne le sont pas automatiquement.
    </p>

    <div ref="feuille" class="feuille">
      <p v-if="!vueMateriauxCas" class="vide grande">Lecture des passages…</p>
      <p v-else-if="!groupes.length" class="vide grande">{{ messageVide }}</p>
      <section v-for="groupe in groupes" :key="groupe.id" class="groupe-entretien">
        <h3>{{ groupe.titre }} <small>{{ pluriel(groupe.passages.length, 'passage') }}</small></h3>
        <ul>
          <li
            v-for="(passage, rang) in groupe.passages"
            :key="clePassage(passage, rang)"
            class="passage-cas"
            :class="{ manuel: estManuel(passage), 'a-ajouter': enAttente(passage), casse: passage.etat !== 'disponible' }"
          >
            <div v-if="!enAttente(passage) && ((retourSource && passage.etat === 'disponible') || (estManuel(passage) && !lectureSeule))" class="outils">
              <button v-if="retourSource && passage.etat === 'disponible'" class="voir" @click="voirPassageCas(passage)">Voir dans l’entretien</button>
              <button v-if="estManuel(passage) && !lectureSeule" class="voir retirer" @click="retirer(passage)">Retirer du cas</button>
            </div>
            <article>
              <p class="provenance">{{ [passage.locuteurs.join(', '), enAttente(passage) ? 'passage à ajouter' : estManuel(passage) ? 'ajouté à la main' : ''].filter(Boolean).join(' · ') }}</p>
              <blockquote v-if="passage.etat === 'disponible'">{{ passage.texte || 'Cet entretien ne contient pas encore de texte.' }}</blockquote>
              <p v-else class="diagnostic">⚠ {{ passage.diagnostic }}</p>
            </article>
          </li>
        </ul>
      </section>
    </div>
    <div v-if="retrait" class="annulation" role="status">
      Passage retiré du cas
      <button @click="annulerRetrait">Annuler</button>
    </div>
  </div>
</template>

<style src="../partages/commandes.css"></style>
<style scoped>
/* L'en-tête reste en place, seule la feuille défile. */
.passages-cas { position: relative; flex: 1; display: flex; flex-direction: column; min-height: 0; }
/* Les réglages passent à la ligne plutôt que de couper le bilan. */
.identite { flex-basis: 18rem; }
.feuille { flex: 1; min-height: 0; overflow-y: auto; padding: 0 .3rem 2rem; }
.groupe-entretien > h3 { position: sticky; top: 0; z-index: 3; margin: 0; padding: .9rem .6rem .35rem; background: #fff; color: #1e3f7a; font-size: 1rem; }
.groupe-entretien > h3 small { margin-left: .4rem; color: #6b6b66; font-size: .78rem; font-weight: 400; }
.groupe-entretien ul { display: grid; gap: .2rem; max-width: 60rem; margin: 0; padding: 0; list-style: none; }
.passage-cas { position: relative; min-width: 0; padding: .4rem .6rem; border-radius: 6px; }
.passage-cas:hover { background: #f6f7fa; }
/* Trait bleu : réuni automatiquement ; trait jaune : ajouté à la main. */
article { padding-left: .75rem; border-left: 3px solid #b9cbe6; }
.manuel article { border-color: #e0b85c; }
.casse article { border-color: #e0a09b; }
.provenance { margin: 0; color: #6b6b66; font-size: .78rem; }
blockquote { margin: .1rem 0 0; font-size: .95rem; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.diagnostic { margin: .1rem 0 0; color: #b3261e; font-size: .88rem; }
/* Au-dessus du titre de l'entretien, qui reste collé en haut de la feuille. */
.passage-cas .outils { z-index: 4; }
.outils button + button { border-left: 1px solid #e5e5ef; border-radius: 0 5px 5px 0; }
.outils .retirer { color: #b3261e; }
/* Passage pas encore enregistré. */
.passage-cas.a-ajouter { background: #f0f6ff; outline: 1px dashed #2e73d8; outline-offset: -1px; }
.a-ajouter article { border-color: #2e73d8; }
.a-ajouter .provenance { color: #1d4f91; }
.vide { color: #6b6b66; }
.grande { max-width: 30rem; margin: 4rem auto 0; padding: 0 1rem; line-height: 1.5; text-align: center; }

@media (max-width: 780px) {
  .feuille { overflow: visible; }
  .groupe-entretien > h3 { position: static; }
}
</style>
