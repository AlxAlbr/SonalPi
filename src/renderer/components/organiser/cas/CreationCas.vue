<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { nettoyerMessage } from '../../../erreurs'
import { membresPersonnesRegle, normaliserNomCas, type Cas } from '../../../../shared/corpus/cas'
import { projeterNomsLocuteurs } from '../../../../shared/corpus/nomsLocuteurs'
import { cleRegles, type ApercuFamilleCas, type ApercuLotCas } from '../../../composables/corpus/useCasCorpus'
import { pluriel } from './texteCas'

/**
 *  Création d'un ou de plusieurs cas : on choisit quoi réunir,
 *  les cas à venir s'affichent aussitôt avec leur nom et leur nombre de passages.
 */
const props = defineProps<{
  /** Famille à laquelle ajouter les cas manquants ; absente pour une création. */
  familleId?: string
}>()
const emit = defineEmits<{ cree: []; annuler: [] }>()

const {
  listeCas, famillesCas, variablesCas, entretiensCas, inventaireLocuteursCas, lectureSeule,
  preparerLotCas, creerLotCas, creationCasEnAttente, abandonnerCreationCas,
  preparerFamilleCas, creerOuCompleterFamilleCas, creationFamilleEnAttente, abandonnerCreationFamilleCas,
  creerCasVide,
} = utiliserSonal()

type Quoi = 'personnes' | 'entretiens' | 'groupes' | 'vide'
const CHOIX: Array<{ id: Quoi; titre: string; aide: string; trace: string }> = [
  { id: 'personnes', titre: 'Les paroles de personnes', aide: 'Une ou plusieurs', trace: 'M16 20v-2a4 4 0 0 0-8 0v2M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7' },
  { id: 'entretiens', titre: 'Des entretiens entiers', aide: 'Questions et réponses', trace: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7' },
  { id: 'groupes', titre: 'Des groupes à comparer', aide: 'Un cas par établissement, par âge…', trace: 'M4 5h6v6H4zM14 5h6v6h-6zM9 15h6v6H9z' },
  { id: 'vide', titre: 'Rien pour l’instant', aide: 'Vous ajouterez les passages à la main', trace: 'M12 5v14M5 12h14' },
]
const QUESTIONS = { personnes: 'Quelles personnes ?', entretiens: 'Quels entretiens ?' } as const

const quoi = ref<Quoi>(props.familleId ? 'groupes' : 'personnes')
const avecQuestions = ref(false)
const erreur = ref('')
const occupe = ref(false)
const enAttente = computed(() => Boolean(creationCasEnAttente.value || creationFamilleEnAttente.value))
const bloque = computed(() => occupe.value || lectureSeule.value || enAttente.value)

// Personnes et entretiens : le contenu de chacun est lu une fois, la sélection se contente de le réunir.
const recherche = ref('')
const selection = ref<string[]>([])
const ensemble = ref(false)
const apercus = shallowRef(new Map<string, ApercuLotCas>())
const lecture = ref(false)
const candidats = computed(() => {
  if (quoi.value === 'entretiens') return entretiensCas.value.map(({ id, nom }) => ({ id, nom, precision: '' }))
  if (quoi.value !== 'personnes' || !inventaireLocuteursCas.value) return []
  const inventaire = inventaireLocuteursCas.value
  const personnes = projeterNomsLocuteurs(inventaire)
  return personnes.map(({ id, nom }) => ({
    id, nom,
    // Deux personnes du même nom se distinguent par leurs entretiens.
    precision: personnes.some((autre) => autre.id !== id && autre.nom === nom)
      ? [...new Set(inventaire.participations.filter((p) => p.locuteurRef === id).map((p) => p.entretienTitre))].join(', ') : '',
  }))
})
const visibles = computed(() => {
  const cle = recherche.value.trim().toLocaleLowerCase('fr')
  return candidats.value.filter(({ nom }) => nom.toLocaleLowerCase('fr').includes(cle))
})
const toutVisible = computed(() => visibles.value.length > 0 && visibles.value.every(({ id }) => selection.value.includes(id)))
function basculerTout() {
  const ids = visibles.value.map(({ id }) => id)
  selection.value = toutVisible.value
    ? selection.value.filter((id) => !ids.includes(id))
    : [...new Set([...selection.value, ...ids])]
}
function compte(id: string): string {
  const apercu = apercus.value.get(id)
  if (!apercu) return ''
  if (quoi.value === 'entretiens') return apercu.passages ? '' : 'sans texte'
  return apercu.passages ? pluriel(apercu.passages, 'passage') : 'aucun passage'
}

// Groupes : un cas pour chaque valeur d'une variable.
const variableId = ref('')
const nomFamille = ref('')
const groupes = ref<ApercuFamilleCas | null>(null)
const famille = computed(() => props.familleId ? famillesCas.value[props.familleId] : null)
const variable = computed(() => variablesCas.value.find(({ id }) => id === (famille.value?.origine.variableId ?? variableId.value)))
const variables = computed(() => variablesCas.value.filter((v) => v.modalites.length)
  .sort((a, b) => a.lib.localeCompare(b.lib, 'fr')))
const observations = computed(() => groupes.value?.cas[0]?.projection.observationsModalite)
const avecOptionQuestions = computed(() => !props.familleId
  && (quoi.value === 'personnes' ? candidats.value.length > 0 : quoi.value === 'groupes' && variable.value?.portee === 'participation'))

let generation = 0
async function lire() {
  if (occupe.value || enAttente.value) return
  const tour = ++generation
  erreur.value = ''
  lecture.value = false
  const type = quoi.value
  if (type === 'vide' || (type === 'groupes' ? !variable.value : !candidats.value.length)) return
  lecture.value = true
  try {
    if (type === 'groupes') {
      const resultat = await preparerFamilleCas({
        variableId: variable.value!.id, nom: nomFamilleLibre.value, inclureEnqueteurs: avecQuestions.value, familleId: props.familleId,
      })
      if (tour !== generation) return
      nomFamille.value = resultat.famille.nom
      groupes.value = resultat
    } else {
      const ids = candidats.value.map(({ id }) => id)
      const resultat = await preparerLotCas(type === 'personnes'
        ? { type: 'locuteurs', ids, inclureEnqueteurs: avecQuestions.value }
        : { type: 'entretiens', ids }, 'individuel')
      if (tour === generation) apercus.value = new Map(ids.map((id, rang) => [id, resultat[rang]]))
    }
  } catch (e) {
    if (tour === generation) erreur.value = nettoyerMessage(e)
  } finally {
    if (tour === generation) lecture.value = false
  }
}
// Cas à venir, avec un nom libre proposé et modifiable.
interface CasPrevu { cle: string; nom: string; passages: number; cas: Cas | null; aussi: string[] }
const noms = ref<Record<string, string>>({})
const nomsPris = computed(() => new Set(listeCas.value.map((cas) => normaliserNomCas(cas.nom))))
function nomLibre(base: string, pris: Set<string>): string {
  let nom = base
  for (let suffixe = 2; pris.has(normaliserNomCas(nom)); suffixe++) nom = `${base} (${suffixe})`
  return nom
}
const nomFamilleLibre = computed(() => variable.value
  ? nomLibre(variable.value.lib, new Set(Object.values(famillesCas.value).map((f) => normaliserNomCas(f.nom)))) : '')
const memeVariable = computed(() => props.familleId ? [] : Object.values(famillesCas.value)
  .filter((autre) => autre.origine.variableId === variableId.value))
const nomFamilleInvalide = computed(() => !normaliserNomCas(nomFamille.value) || Object.values(famillesCas.value)
  .some((autre) => normaliserNomCas(autre.nom) === normaliserNomCas(nomFamille.value)))

const prevus = computed<CasPrevu[]>(() => {
  if (quoi.value === 'vide') return [{ cle: 'vide', nom: '', passages: 0, cas: null, aussi: [] }]
  if (quoi.value === 'groupes') {
    return (groupes.value?.cas ?? []).filter((item) => item.selectionne && !item.dejaPresent).map((item) => ({
      cle: item.cas.id, nom: item.cas.nom, passages: item.projection.metriques.passagesDisponibles, cas: item.cas, aussi: [],
    }))
  }
  const choisis = candidats.value.filter(({ id }) => selection.value.includes(id))
    .flatMap(({ id, nom }) => apercus.value.has(id) ? [{ id, nom, apercu: apercus.value.get(id)! }] : [])
  if (!choisis.length) return []
  const pris = new Set(nomsPris.value)
  if (ensemble.value && choisis.length > 1) {
    const regles = choisis.flatMap(({ apercu }) => apercu.cas.regles)
    const cas: Cas = {
      ...choisis[0].apercu.cas,
      regles: [quoi.value === 'personnes'
        ? { type: 'locuteurs', membres: regles.flatMap(membresPersonnesRegle) }
        : { type: 'entretiens', entretienIds: choisis.map(({ id }) => id) }],
    }
    return [{
      cle: 'ensemble', cas,
      nom: nomLibre(choisis.length <= 3 ? choisis.map(({ nom }) => nom).join(', ')
        : quoi.value === 'personnes' ? 'Groupe de personnes' : 'Groupe d’entretiens', pris),
      passages: choisis.reduce((total, { apercu }) => total + apercu.passages, 0),
      aussi: listeCas.value.filter((autre) => cleRegles(autre.regles) === cleRegles(cas.regles)).map((autre) => autre.nom),
    }]
  }
  return choisis.map(({ id, nom, apercu }) => {
    const propose = nomLibre(nom, pris)
    pris.add(normaliserNomCas(propose))
    return { cle: id, nom: propose, passages: apercu.passages, cas: apercu.cas, aussi: apercu.casExistants }
  })
})
const nomDe = (prevu: CasPrevu) => noms.value[prevu.cle] ?? prevu.nom
const doublons = computed(() => {
  const vus = new Set(nomsPris.value)
  return new Set(prevus.value.filter((prevu) => {
    const nom = normaliserNomCas(nomDe(prevu))
    if (nom && vus.has(nom)) return true
    vus.add(nom)
    return false
  }).map(({ cle }) => cle))
})
const incomplet = computed(() => quoi.value === 'groupes'
  ? Boolean(observations.value?.sourcesIllisibles)
  : prevus.value.length > 0 && [...apercus.value.values()].some((apercu) => apercu.problemes))
const complet = computed(() => props.familleId && groupes.value && groupes.value.cas.every((item) => item.dejaPresent))
const pret = computed(() => enAttente.value || (prevus.value.length > 0 && !doublons.value.size && !lecture.value
  && prevus.value.every((prevu) => nomDe(prevu).trim())
  && (quoi.value !== 'groupes' || Boolean(props.familleId) || !nomFamilleInvalide.value)))

async function creer() {
  if (occupe.value || lectureSeule.value || !pret.value) return
  occupe.value = true
  erreur.value = ''
  try {
    if (creationFamilleEnAttente.value) await creerOuCompleterFamilleCas()
    else if (creationCasEnAttente.value) await creerLotCas()
    else if (quoi.value === 'vide') await creerCasVide({ nom: nomDe(prevus.value[0]).trim(), memo: '' })
    else if (groupes.value) {
      for (const prevu of prevus.value) prevu.cas!.nom = nomDe(prevu).trim()
      if (!groupes.value.completion) groupes.value.famille.nom = nomFamille.value.trim()
      await creerOuCompleterFamilleCas(groupes.value)
    } else await creerLotCas(prevus.value.map((prevu) => ({ ...prevu.cas!, nom: nomDe(prevu).trim() })))
    emit('cree')
  } catch (e) {
    erreur.value = nettoyerMessage(e)
  } finally {
    occupe.value = false
  }
}
watch(quoi, () => {
  recherche.value = ''
  selection.value = []
  ensemble.value = false
  avecQuestions.value = false
  variableId.value = ''
  noms.value = {}
  apercus.value = new Map()
  groupes.value = null
}, { flush: 'sync' })
// Les données du corpus peuvent arriver ou changer pendant que le formulaire est ouvert.
watch(() => [quoi.value, avecQuestions.value, variable.value?.id, enAttente.value, candidats.value.map(({ id }) => id).join('\n')].join('\0'),
  () => { void lire() }, { immediate: true })

function abandonner() {
  abandonnerCreationCas()
  abandonnerCreationFamilleCas()
  erreur.value = ''
}
</script>

<template>
  <form class="creation-cas" :data-quoi="quoi" @submit.prevent="creer">
    <h2>{{ familleId ? `Ajouter les cas manquants – ${famille?.nom ?? ''}` : 'Nouveau cas' }}</h2>

    <template v-if="!familleId">
      <h3 id="titre-quoi">Que voulez-vous réunir ?</h3>
      <div class="quoi" role="group" aria-labelledby="titre-quoi">
        <button
          v-for="{ id, titre, aide, trace } in CHOIX"
          :key="id"
          type="button"
          :data-tour="`reunir-${id}`"
          :aria-pressed="quoi === id"
          :disabled="bloque"
          @click="quoi = id"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="trace" /></svg>
          <b>{{ titre }}</b>
          <small>{{ aide }}</small>
        </button>
      </div>
    </template>

    <template v-if="quoi === 'personnes' || quoi === 'entretiens'">
      <h3 id="titre-sources">{{ QUESTIONS[quoi] }}</h3>
      <p v-if="!candidats.length" class="aide">
        {{ quoi === 'entretiens' ? 'Aucun entretien dans ce corpus.'
          : inventaireLocuteursCas ? 'Aucune personne dans ce corpus. Vous pouvez réunir des entretiens entiers.' : 'Lecture des entretiens…' }}
      </p>
      <template v-else>
        <div class="barre-sources">
          <input v-if="candidats.length > 8" v-model="recherche" class="champ" type="search" aria-label="Rechercher dans la liste" placeholder="Rechercher" :disabled="bloque" />
          <button v-if="candidats.length > 1" type="button" class="lien" :disabled="bloque || !visibles.length" @click="basculerTout">
            {{ toutVisible ? 'Tout désélectionner' : 'Tout sélectionner' }}
          </button>
          <span v-if="selection.length" class="aide">{{ selection.length }} sur {{ candidats.length }}</span>
        </div>
        <div class="sources" role="group" aria-labelledby="titre-sources">
          <label v-for="{ id, nom, precision } in visibles" :key="id">
            <input v-model="selection" type="checkbox" :value="id" :data-tour="`source-cas-${id}`" :aria-label="nom" :disabled="bloque" />
            <span>{{ nom }} <small v-if="precision">{{ precision }}</small></span>
            <small>{{ compte(id) }}</small>
          </label>
          <p v-if="!visibles.length" class="aide">Aucun résultat.</p>
        </div>
        <div v-if="selection.length > 1" class="options" role="radiogroup" aria-label="Nombre de cas">
          <label><input v-model="ensemble" type="radio" :value="false" :disabled="bloque" /> Un cas chacun</label>
          <label><input v-model="ensemble" type="radio" :value="true" :disabled="bloque" /> Un seul cas pour tous</label>
        </div>
      </template>
    </template>

    <template v-else-if="quoi === 'groupes' && !familleId">
      <h3 id="titre-variable">Selon quelle variable ?</h3>
      <p v-if="!variables.length" class="aide">Aucune variable dans ce corpus. Créez-en une dans l’onglet Variables pour former des groupes.</p>
      <div v-else class="sources" role="radiogroup" aria-labelledby="titre-variable">
        <label v-for="v in variables" :key="v.id">
          <input v-model="variableId" type="radio" :value="v.id" :aria-label="v.lib" :disabled="bloque" />
          <span>{{ v.lib }} <small v-if="v.priv">privée</small></span>
          <small class="valeurs">{{ v.modalites.map((m) => m.lib).join(', ') }}</small>
        </label>
      </div>
    </template>

    <div v-if="avecOptionQuestions" class="options">
      <label><input v-model="avecQuestions" type="checkbox" :disabled="bloque" /> Garder aussi leurs paroles quand elles posent les questions</label>
    </div>

    <template v-if="quoi === 'groupes' && groupes">
      <h3>Quels cas créer ?</h3>
      <p v-if="complet" class="aide">Chaque valeur de « {{ variable?.lib }} » a déjà son cas.</p>
      <div v-else class="prevus">
        <template v-for="item in groupes.cas" :key="item.cas.id">
          <div v-if="!item.dejaPresent" class="prevu groupe">
            <input v-model="item.selectionne" type="checkbox" :aria-label="`Créer le cas ${item.cas.nom}`" :disabled="bloque" />
            <input
              class="champ"
              :value="noms[item.cas.id] ?? item.cas.nom"
              aria-label="Nom du cas"
              :disabled="bloque || !item.selectionne"
              @input="noms[item.cas.id] = ($event.target as HTMLInputElement).value"
            />
            <small>{{ item.projection.metriques.passagesDisponibles ? pluriel(item.projection.metriques.passagesDisponibles, 'passage') : 'aucun passage' }}</small>
            <p v-if="doublons.has(item.cas.id)" class="probleme">Ce nom est déjà pris.</p>
          </div>
        </template>
      </div>
      <p v-if="observations?.valeursAbsentes && !complet" class="aide">
        {{ pluriel(observations.valeursAbsentes, variable?.portee === 'entretien' ? 'entretien' : 'personne') }} sans valeur
        pour « {{ variable?.lib }} », hors de ces cas.
      </p>
      <template v-if="memeVariable.length">
        <h3><label for="nom-famille">Nom du groupe de cas</label></h3>
        <input id="nom-famille" v-model="nomFamille" class="champ" :disabled="bloque" />
        <p :class="nomFamilleInvalide ? 'probleme' : 'aide'">
          Un groupe de cas existe déjà pour cette variable : {{ memeVariable.map((f) => `« ${f.nom} »`).join(', ') }}. Donnez un autre nom à celui-ci.
        </p>
      </template>
    </template>
    <template v-else-if="quoi !== 'groupes' && prevus.length">
      <h3>{{ prevus.length > 1 ? `${prevus.length} cas seront créés` : 'Nom du cas' }}</h3>
      <div class="prevus">
        <div v-for="prevu in prevus" :key="prevu.cle" class="prevu">
          <input
            class="champ"
            :value="nomDe(prevu)"
            aria-label="Nom du cas"
            placeholder="Nom du cas"
            :disabled="bloque"
            @input="noms[prevu.cle] = ($event.target as HTMLInputElement).value"
          />
          <small>{{ quoi === 'vide' ? 'vide' : prevu.passages ? pluriel(prevu.passages, 'passage') : 'aucun passage' }}</small>
          <p v-if="doublons.has(prevu.cle)" class="probleme">Ce nom est déjà pris.</p>
          <p v-else-if="prevu.aussi.length" class="aide">Ce contenu est déjà réuni dans {{ prevu.aussi.map((nom) => `« ${nom} »`).join(', ') }}.</p>
        </div>
      </div>
    </template>

    <p v-if="lecture && (selection.length || quoi === 'groupes')" class="aide" role="status">Lecture des entretiens…</p>
    <p v-if="incomplet" class="attention">Des entretiens n’ont pas pu être lus : les nombres de passages sont peut-être incomplets.</p>
    <footer>
      <p v-if="erreur" class="probleme" role="alert">{{ erreur }}</p>
      <p v-if="enAttente && !occupe" class="attention">
        La création n’a pas été confirmée. Vous pouvez réessayer sans risque de doublon, ou revenir au formulaire.
      </p>
      <div class="boutons">
        <button v-if="enAttente" type="button" class="bouton" :disabled="occupe" @click="abandonner">Revenir au formulaire</button>
        <button v-else type="button" class="bouton" :disabled="occupe" @click="emit('annuler')">{{ complet ? 'Fermer' : 'Annuler' }}</button>
        <button v-if="!complet" class="bouton fort" data-tour="confirmer-lot-cas" :disabled="occupe || lectureSeule || !pret">
          {{ occupe ? 'Création…' : enAttente ? 'Réessayer' : prevus.length > 1 ? `Créer les ${prevus.length} cas` : 'Créer le cas' }}
        </button>
      </div>
    </footer>
  </form>
</template>

<style scoped>
.creation-cas { box-sizing: border-box; max-width: 44rem; padding: 1.2rem 1.4rem 0; font-size: .88rem; }
h2 { margin: 0; font-size: 1.05rem; }
h3 { margin: 1.3rem 0 .5rem; font-size: .95rem; }
p { margin: .4rem 0 0; line-height: 1.4; }
small, .aide { color: #6b6b66; font-size: .78rem; }
.quoi { display: grid; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); gap: .5rem; }
.quoi button { display: grid; grid-template-columns: auto 1fr; gap: .1rem .65rem; margin: 0; padding: .7rem .75rem; border: 1px solid #cfd3da; border-radius: 8px; background: #fff; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.quoi button:hover:not(:disabled) { border-color: #9db8e0; background: #f0f6ff; }
.quoi button[aria-pressed='true'] { border-color: #2e73d8; background: #f0f6ff; }
.quoi button:disabled { opacity: .6; cursor: default; }
.quoi button:focus-visible { outline: 2px solid #2e73d8; outline-offset: 1px; }
.quoi svg { grid-row: 1 / 3; align-self: center; width: 1.4rem; height: 1.4rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.barre-sources { display: flex; align-items: center; gap: .8rem; margin-bottom: .4rem; }
.barre-sources .champ { flex: 0 1 16rem; }
.barre-sources > span { margin-left: auto; }
.sources { max-height: 15rem; overflow-y: auto; border: 1px solid #ddd; border-radius: 8px; }
.sources > label { display: flex; align-items: center; gap: .6rem; padding: .45rem .75rem; cursor: pointer; }
.sources > label:hover { background: #f6f7fa; }
.sources > label + label { border-top: 1px solid #eceef3; }
.sources > label > small { flex: none; max-width: 50%; margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sources > p { margin: 0; padding: .6rem .75rem; }
.sources input, .options input { flex: none; margin: 0; }
.options { display: flex; flex-wrap: wrap; gap: .4rem 1.2rem; margin-top: .7rem; }
.options label { display: flex; align-items: center; gap: .45rem; cursor: pointer; }
.prevus { display: grid; gap: .4rem; }
/* Le nombre de passages garde la même largeur : les noms restent alignés. */
.prevu { display: grid; grid-template-columns: minmax(0, 1fr) 6.5rem; align-items: center; gap: .15rem .7rem; }
.prevu.groupe { grid-template-columns: auto minmax(0, 1fr) 6.5rem; }
.prevu > p { grid-column: 1 / -1; margin: 0; }
.prevu input[type='checkbox'] { margin: 0; }
.prevu .champ:disabled { background: #f6f7fa; color: #6b6b66; }
.probleme { color: #b3261e; font-size: .78rem; }
.attention { padding: .5rem .7rem; border-radius: 6px; background: #fff2d9; color: #5c4300; font-size: .82rem; }
/* Les boutons et les messages restent visibles, même quand la liste est longue. */
footer { position: sticky; bottom: 0; margin-top: 1.2rem; padding: .7rem 0 .9rem; border-top: 1px solid #e5e5ef; background: #fff; }
.boutons { display: flex; justify-content: flex-end; gap: .4rem; }
footer p { margin: 0 0 .6rem; }
</style>
