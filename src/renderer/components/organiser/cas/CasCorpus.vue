<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import type { RattachementCas } from '../../../../shared/corpus/cas'
import type { PassageCasProjete } from '../../../editor/cas'
import AttributsFamilleFiche from './AttributsFamilleFiche.vue'
import CreationCas from './CreationCas.vue'
import DefinitionsAttributsCas from './DefinitionsAttributsCas.vue'
import FicheCas from './FicheCas.vue'
import ListeCas from './ListeCas.vue'
import { entretienDe, pluriel, resumeCas } from './texteCas'

// Trois colonnes : les cas à gauche (ListeCas.vue), les passages du cas ouvert au milieu,
// son mémo et ses attributs à droite (FicheCas.vue).
// La création prend la place des passages ; les attributs s'ouvrent dans une fenêtre, par-dessus le cas.
const {
  casOuvert, casOuvertId, projectionCas, vueMateriauxCas, modeTexteCas, modeMateriauxCas,
  chargementCas, messageCas, etatSauvegardeCas, creationCasEnAttente, creationFamilleEnAttente,
  ouvrirCas, actualiserCas, retirerRattachementCas, retraitCasAnnulable, retablirRattachementCas,
  changerModeTexteCas, voirPassageCas, lectureSeule, listeCas,
} = utiliserSonal()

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
watch(casOuvertId, (id) => { if (id) creation.value = null }, { flush: 'sync' })

/** Fenêtre des attributs, de tout le corpus ou d'une famille. */
const fenetre = ref<{ type: 'corpus'; attributId?: string; creation?: boolean } | { type: 'famille'; familleId: string } | null>(null)
function ouvrirDepuisFenetre(id: string) {
  fenetre.value = null
  return ouvrirCas(id)
}

/**
 *  Les modifications s'enregistrent l'une après l'autre :
 *  quitter un champ pour cliquer sur un bouton en lance deux presque en même temps.
 */
let derniereModification: Promise<unknown> = Promise.resolve()
async function executer(action: () => Promise<unknown>): Promise<boolean> {
  const tour = derniereModification.then(action)
  derniereModification = tour.catch(() => {})
  try {
    await tour
    return true
  } catch {
    // Le message à afficher est déjà préparé par l'enregistrement.
    return false
  }
}

/** Passages réunis par entretien, dans l'ordre du texte. */
const groupes = computed(() => {
  const parEntretien = new Map<string, PassageCasProjete[]>()
  for (const passage of vueMateriauxCas.value?.passages ?? []) {
    const id = entretienDe(passage)
    parEntretien.set(id, [...parEntretien.get(id) ?? [], passage])
  }
  return [...parEntretien].map(([id, passages]) => ({ id, titre: passages[0].titreEntretien, passages }))
})
const bilan = computed(() => {
  const mots = projectionCas.value?.metriques.motsSansDoubleCompte ?? 0
  return [resumeCas(projectionCas.value), mots ? pluriel(mots, 'mot') : ''].filter(Boolean).join(' · ')
})
const estManuel = (passage: PassageCasProjete) => passage.origine.type === 'manuel'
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
  await executer(async () => {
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
  if (await executer(() => retablirRattachementCas(annule.casId, annule.rattachement))) retrait.value = null
}

const feuille = ref<HTMLElement | null>(null)
watch([casOuvertId, modeMateriauxCas], async () => {
  await nextTick()
  feuille.value?.scrollTo({ top: 0 })
})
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
      <template v-else>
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
                :class="{ manuel: estManuel(passage), casse: passage.etat !== 'disponible' }"
              >
                <div v-if="passage.etat === 'disponible' || (estManuel(passage) && !lectureSeule)" class="outils">
                  <button v-if="passage.etat === 'disponible'" class="voir" @click="voirPassageCas(passage)">Voir dans l’entretien</button>
                  <button v-if="estManuel(passage) && !lectureSeule" class="voir retirer" @click="retirer(passage)">Retirer du cas</button>
                </div>
                <article>
                  <p class="provenance">{{ [passage.locuteurs.join(', '), estManuel(passage) ? 'ajouté à la main' : ''].filter(Boolean).join(' · ') }}</p>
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
      </template>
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

/* Les réglages passent à la ligne plutôt que de couper le bilan. */
.identite { flex-basis: 18rem; }

/* Passages : l'en-tête reste en place, seule la feuille défile. */
.document-cas { position: relative; display: flex; flex-direction: column; border: 1px solid #ddd; border-radius: 8px; background: #fff; overflow: hidden; }
.defilant, .feuille { flex: 1; min-height: 0; overflow-y: auto; }
.feuille { padding: 0 .3rem 2rem; }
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
.vide { color: #6b6b66; }
.grande { max-width: 30rem; margin: 4rem auto 0; padding: 0 1rem; line-height: 1.5; text-align: center; }

/* Fenêtre étroite : la fiche passe sous la liste, puis tout s'empile. */
@media (max-width: 1000px) {
  .cas-corpus { grid-template: minmax(0, 1fr) minmax(0, 1fr) / 240px minmax(0, 1fr); }
  .document-cas { grid-area: 1 / 2 / 3 / 3; }
}
@media (max-width: 780px) {
  .cas-corpus { display: flex; flex-direction: column; height: auto; }
  .document-cas, .defilant, .feuille { overflow: visible; }
  .groupe-entretien > h3 { position: static; }
}
</style>
