<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { normaliserNomCas, type DefinitionAttributCas, type ModaliteAttributCas } from '../../../../shared/corpus/cas'
import type { ElementASupprimer } from '../../../composables/corpus/elementASupprimer'
import DialogueSuppression from '../../traiter/partages/DialogueSuppression.vue'
import FenetreEdition from '../../traiter/partages/FenetreEdition.vue'
import ListeSuppression from '../../traiter/partages/ListeSuppression.vue'
import StatutExport from '../../traiter/partages/StatutExport.vue'
import ListeModalites from '../../traiter/partages/donnees/ListeModalites.vue'
import { useCoches } from '../../../composables/corpus/useCoches'
import { pluriel } from './texteCas'

/**
 *  Fenêtre des attributs de cas, construite comme celle des variables :
 *  la liste à gauche, l'attribut choisi à droite, chaque changement enregistré aussitôt.
 *  On définit ici ce que les cas peuvent décrire ; la valeur se saisit dans la fiche de chaque cas.
 */
const props = defineProps<{
  executer: (action: () => Promise<unknown>) => Promise<boolean>
  /** Attribut à montrer à l'ouverture. */
  attributId?: string
  /** Vrai pour ouvrir la fenêtre sur un nouvel attribut. */
  creation?: boolean
}>()
const emit = defineEmits<{ fermer: []; ouvrirCas: [id: string] }>()

const {
  attributsCas, famillesCas, listeCas, variablesCas, lectureSeule, messageCas,
  creerDefinitionAttribut, modifierDefinitionAttribut, supprimerDefinitionAttribut,
} = utiliserSonal()

// --- Liste et attribut affiché ---
const recherche = ref('')
const definitions = computed(() => Object.values(attributsCas.value)
  .sort((a, b) => a.ordre - b.ordre || a.lib.localeCompare(b.lib, 'fr')))
const affichees = computed(() => {
  const texte = recherche.value.trim().toLocaleLowerCase('fr')
  return definitions.value.filter(({ lib }) => lib.toLocaleLowerCase('fr').includes(texte))
})
const choisi = ref(props.attributId ?? '')
const definition = computed(() => attributsCas.value[choisi.value] ?? definitions.value[0] ?? null)

function afficher(id: string) {
  choisi.value = id
  actionsVisibles.value = false
}
function resume({ type, modalites }: DefinitionAttributCas): string {
  if (type === 'texte') return 'texte libre'
  return modalites.length ? pluriel(modalites.length, 'modalité') : 'calculé'
}

// --- Création et réglages ---
const champNom = ref<HTMLInputElement | null>(null)
/** Premier nom disponible : deux attributs ne peuvent pas porter le même. */
function nomLibre(): string {
  const pris = new Set(definitions.value.map(({ lib }) => normaliserNomCas(lib)))
  let nom = 'Nouvel attribut'
  for (let rang = 2; pris.has(normaliserNomCas(nom)); rang++) nom = `Nouvel attribut ${rang}`
  return nom
}
/** Le nouvel attribut s'ouvre avec son nom sélectionné, prêt à être remplacé. */
async function creer() {
  let id = ''
  const cree = await props.executer(async () => {
    id = await creerDefinitionAttribut({ lib: nomLibre(), type: 'texte', priv: false, modalites: [] })
  })
  if (!cree) return
  recherche.value = ''
  afficher(id)
  await nextTick()
  champNom.value?.focus()
}

async function renommer(id: string, champ: HTMLInputElement) {
  const actuel = attributsCas.value[id]?.lib ?? ''
  const lib = champ.value.trim()
  if (lib === actuel) return
  // Un nom vide ou refusé laisse la place au nom enregistré.
  if (!lib || !await props.executer(() => modifierDefinitionAttribut(id, { lib }))) champ.value = actuel
}
function changerStatut(ids: string[], priv: boolean) {
  return props.executer(async () => {
    for (const id of ids) {
      if (attributsCas.value[id]?.priv !== priv) await modifierDefinitionAttribut(id, { priv })
    }
  })
}

// --- Modalités ---
/** Part toujours de la liste enregistrée, même si plusieurs changements s'enchaînent. */
function changerModalites(
  id: string, changer: (actuelles: ModaliteAttributCas[]) => Array<{ id?: string; lib: string }>,
): Promise<boolean> {
  return props.executer(() => modifierDefinitionAttribut(id, { modalites: changer(attributsCas.value[id]?.modalites ?? []) }))
}
/** Un libellé déjà présent n'est pas ajouté une seconde fois. */
const ajoutPour = (id: string) => (libelles: string[]) => changerModalites(id, (actuelles) => {
  const connues = new Set(actuelles.map(({ lib }) => normaliserNomCas(lib)))
  const nouvelles = libelles.filter((lib) => {
    const cle = normaliserNomCas(lib)
    return !connues.has(cle) && connues.add(cle)
  })
  return [...actuelles, ...nouvelles.map((lib) => ({ lib }))]
})
const renommagePour = (id: string) => (modalite: ModaliteAttributCas, lib: string) => changerModalites(id, (actuelles) =>
  actuelles.map((autre) => autre.id === modalite.id ? { ...autre, lib } : autre))

// --- Usages ---
function casRemplis(attributId: string, modaliteId?: string) {
  return listeCas.value.filter(({ valeursAttributsSaisis }) => {
    const valeur = valeursAttributsSaisis?.[attributId]
    return modaliteId === undefined ? valeur !== undefined : valeur === modaliteId
  })
}
function casCalcules(attributId: string) {
  return listeCas.value.filter(({ derivationsPropres }) => derivationsPropres?.some((d) => d.attributId === attributId))
}
function famillesCalculees(attributId: string) {
  return Object.values(famillesCas.value).flatMap((famille) => {
    const derivation = famille.derivationsAttributs?.find((d) => d.attributId === attributId)
    if (!derivation) return []
    const variable = variablesCas.value.find(({ id }) => id === derivation.variableSourceId)?.lib
    return [{ id: famille.id, nom: famille.nom, variable }]
  })
}
const remplis = computed(() => definition.value ? casRemplis(definition.value.id) : [])
const calcules = computed(() => definition.value ? casCalcules(definition.value.id) : [])
const familles = computed(() => definition.value ? famillesCalculees(definition.value.id) : [])
const groupesUsages = computed(() => [
  { titre: 'Rempli à la main dans', cas: remplis.value },
  { titre: 'Calculé pour', cas: calcules.value },
].filter(({ cas }) => cas.length))

/** Des valeurs déjà écrites librement empêchent de passer à une liste de choix. */
const texteRempli = computed(() => definition.value?.type === 'texte' && remplis.value.length > 0)
const note = computed(() => {
  if (!definition.value || definition.value.modalites.length) return ''
  if (texteRempli.value) {
    return 'Cet attribut se remplit en texte libre. Pour proposer une liste de choix, videz d’abord les valeurs déjà écrites dans les cas.'
  }
  if (definition.value.type === 'texte') {
    return 'Sans modalité, cet attribut se remplit en texte libre. Ajoutez des modalités pour proposer une liste de choix.'
  }
  return familles.value.length || calcules.value.length
    ? 'La valeur de cet attribut est reprise des entretiens. Ajoutez des modalités pour pouvoir aussi la choisir à la main dans d’autres cas.'
    : 'Ajoutez des modalités pour pouvoir choisir une valeur dans les cas.'
})

// --- Cases à cocher et actions groupées ---
const {
  coches, actionsVisibles, elementsCoches: cochees, libelleCoches, actionsGroupees,
  idsCoches, basculerCoche, cocherTout,
} = useCoches({
  elements: () => definitions.value,
  affiches: () => affichees.value,
  libelles: ['attribut coché', 'attributs cochés'],
})
const statutCoche = computed(() => {
  const statuts = new Set(cochees.value.map(({ priv }) => priv))
  return statuts.size === 1 ? [...statuts][0] : null
})

// --- Suppression : un attribut ou une modalité encore utilisé est conservé ---
const aSupprimer = ref<{ attributId: string; modalite: ModaliteAttributCas } | { ids: string[] } | null>(null)
const elements = computed<ElementASupprimer[]>(() => {
  const demande = aSupprimer.value
  if (!demande) return []
  const lignes = 'ids' in demande
    ? demande.ids.map((id) => ({
      id, nom: attributsCas.value[id]?.lib ?? '',
      cas: casRemplis(id).length + casCalcules(id).length + famillesCalculees(id).length,
    }))
    : [{ id: demande.modalite.id, nom: demande.modalite.lib, cas: casRemplis(demande.attributId, demande.modalite.id).length }]
  return lignes.map((ligne) => ({ ...ligne, n: 0, autres: 0, blocage: null, possible: ligne.cas === 0 }))
})
const supprimables = computed(() => elements.value.filter(({ possible }) => possible))
const seul = computed(() => elements.value.length === 1 ? elements.value[0] : null)
const modaliteVisee = computed(() => Boolean(aSupprimer.value && 'modalite' in aSupprimer.value))
const titreSuppression = computed(() => seul.value
  ? `Supprimer ${modaliteVisee.value ? 'la modalité' : 'l’attribut'} « ${seul.value.nom} » ?`
  : `Supprimer ${elements.value.length} attributs ?`)
const occupe = ref(false)
async function confirmerSuppression() {
  const demande = aSupprimer.value
  if (!demande || occupe.value) return
  const ids = supprimables.value.map(({ id }) => id)
  occupe.value = true
  if ('modalite' in demande) {
    await changerModalites(demande.attributId, (actuelles) => actuelles.filter(({ id }) => id !== demande.modalite.id))
  } else {
    await props.executer(async () => { for (const id of ids) await supprimerDefinitionAttribut(id) })
  }
  occupe.value = false
  aSupprimer.value = null
}

onMounted(() => {
  // Repartir sans le message d'un passage précédent.
  messageCas.value = null
  if (props.creation && !lectureSeule.value) void creer()
})
onBeforeUnmount(() => { messageCas.value = null })
</script>

<template>
  <FenetreEdition
    v-model:recherche="recherche"
    class="modale-attributs"
    titre="Attributs des cas"
    libelle-recherche="Rechercher un attribut"
    :nb-affiches="affichees.length"
    :nb-affiches-coches="affichees.filter(({ id }) => coches.includes(id)).length"
    :libelle-coches="libelleCoches"
    :actions-visibles="actionsGroupees"
    @cocher-tout="cocherTout"
    @voir-actions="actionsVisibles = true"
    @fermer="emit('fermer')"
  >
    <template #liste>
      <section class="fe-section">
        <div class="fe-section-tete">
          <h3>Par cas</h3>
          <button class="fe-lien ajouter-attribut" aria-label="Ajouter un attribut de cas" :disabled="lectureSeule" @click="creer">+ Ajouter</button>
        </div>
        <ul class="liste-attributs">
          <li
            v-for="d in affichees"
            :key="d.id"
            class="fe-ligne"
            :class="{ choisie: !actionsGroupees && d.id === definition?.id }"
            :data-nom="d.lib"
          >
            <input type="checkbox" class="fe-case" :aria-label="`Cocher ${d.lib}`" :checked="coches.includes(d.id)" @change="basculerCoche(d.id)" />
            <button class="fe-choix" :aria-current="!actionsGroupees && d.id === definition?.id" :title="d.lib" @click="afficher(d.id)">
              <span class="fe-choix-nom">{{ d.lib }}</span>
              <span class="fe-choix-note">{{ d.priv ? 'privé · ' : '' }}{{ resume(d) }}</span>
            </button>
          </li>
        </ul>
        <p v-if="!affichees.length" class="fe-vide">{{ recherche.trim() ? 'Aucun résultat.' : 'Aucun attribut.' }}</p>
      </section>
    </template>

    <!-- Actions sur les attributs cochés. -->
    <template v-if="actionsGroupees">
      <div class="fe-contenu">
        <p v-if="messageCas" class="msg-thm" role="alert">{{ messageCas }}</p>
        <div class="fe-tete-coches">
          <h3>{{ libelleCoches }}</h3>
          <button class="fe-lien" @click="cocherTout(false)">Tout décocher</button>
        </div>
        <p class="fe-aide fe-noms-coches">{{ cochees.map(({ lib }) => lib).join(', ') }}</p>
        <StatutExport
          :prive="statutCoche"
          :libelles="['Publics', 'Privés']"
          aide="Les attributs privés sont exclus des exports, sauf si vous choisissez de les inclure."
          :desactive="lectureSeule"
          @changer="changerStatut(idsCoches(), $event)"
        />
      </div>
      <footer class="fe-pied">
        <button class="fe-supprimer" :disabled="lectureSeule" @click="aSupprimer = { ids: idsCoches() }">
          {{ cochees.length > 1 ? `Supprimer ces ${cochees.length} attributs…` : 'Supprimer cet attribut…' }}
        </button>
      </footer>
    </template>

    <template v-else-if="definition">
      <div :key="definition.id" class="fe-contenu detail-attribut">
        <p v-if="messageCas" class="msg-thm" role="alert">{{ messageCas }}</p>
        <div class="fe-rang">
          <!-- v-memo : la fin d'un enregistrement ne remplace pas le texte en cours de frappe. -->
          <label v-memo="[definition.lib, lectureSeule]" class="fe-groupe large">
            <span class="fe-intitule">Nom</span>
            <input
              ref="champNom"
              class="fe-champ fe-nom nom-attribut"
              :value="definition.lib"
              :disabled="lectureSeule"
              @focus="($event.target as HTMLInputElement).select()"
              @keyup.enter="($event.target as HTMLInputElement).blur()"
              @change="renommer(definition.id, $event.target as HTMLInputElement)"
            />
            <span class="fe-aide">Une valeur par cas</span>
          </label>
          <StatutExport
            :prive="definition.priv"
            :libelles="['Public', 'Privé']"
            :aide="definition.priv ? 'Exclu, sauf choix contraire' : 'Visible dans les exports'"
            :desactive="lectureSeule"
            @changer="changerStatut([definition.id], $event)"
          />
        </div>

        <ListeModalites
          :modalites="definition.modalites"
          :note="note"
          :ajouter="ajoutPour(definition.id)"
          :renommer="renommagePour(definition.id)"
          :desactive="lectureSeule"
          :sans-ajout="texteRempli"
          @supprimer="aSupprimer = { attributId: definition.id, modalite: $event }"
        />

        <div class="fe-groupe usages">
          <h3>Où est-il utilisé ?</h3>
          <p v-if="!groupesUsages.length && !familles.length" class="fe-aide">Dans aucun cas pour l’instant. Sa valeur se remplit dans la fiche de chaque cas.</p>
          <p v-for="famille in familles" :key="famille.id" class="fe-aide">
            Calculé pour la famille « {{ famille.nom }} »<template v-if="famille.variable">, d’après la variable « {{ famille.variable }} »</template>.
          </p>
          <component :is="groupe.cas.length > 8 ? 'details' : 'div'" v-for="groupe in groupesUsages" :key="groupe.titre" class="usage">
            <component :is="groupe.cas.length > 8 ? 'summary' : 'span'" class="fe-aide">{{ groupe.titre }} {{ groupe.cas.length }} cas</component>
            <div class="noms-cas">
              <button v-for="cas in groupe.cas" :key="cas.id" class="fe-lien" title="Ouvrir ce cas" @click="emit('ouvrirCas', cas.id)">{{ cas.nom }}</button>
            </div>
          </component>
        </div>
      </div>
      <footer class="fe-pied">
        <button class="fe-supprimer supprimer-attribut" :disabled="lectureSeule" @click="aSupprimer = { ids: [definition.id] }">
          Supprimer cet attribut…
        </button>
      </footer>
    </template>
    <p v-else class="fe-invite">Aucun attribut pour le moment. Utilisez « + Ajouter » dans la liste pour en créer un.</p>
  </FenetreEdition>

  <DialogueSuppression
    :ouvert="!!aSupprimer"
    :titre="titreSuppression"
    :peut-supprimer="supprimables.length > 0"
    :libelle-supprimer="!seul && supprimables.length > 1 ? `Supprimer ces ${supprimables.length} attributs` : 'Supprimer'"
    :occupe="occupe"
    @confirmer="confirmerSuppression"
    @annuler="aSupprimer = null"
  >
    <template v-if="seul">
      <p v-if="seul.possible" class="usage-nul">Aucun cas ne l’utilise.</p>
      <p v-else class="alerte-usage">
        <span aria-hidden="true">⚠</span>
        <span v-if="modaliteVisee">Elle est choisie dans <b>{{ seul.cas }} cas</b>. Changez d’abord leur valeur.</span>
        <span v-else>Il est encore utilisé. Retirez-le d’abord des cas et des familles indiqués sous « Où est-il utilisé ? ».</span>
      </p>
    </template>
    <ListeSuppression v-else :elements="elements" :usage="['cas', 'cas']" />
  </DialogueSuppression>
</template>

<style scoped>
.usages p { margin: 0; line-height: 1.45; }
.usage summary { cursor: pointer; }
.noms-cas { display: flex; flex-wrap: wrap; margin-left: -.5rem; }
</style>
