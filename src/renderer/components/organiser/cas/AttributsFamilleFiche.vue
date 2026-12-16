<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { nettoyerMessage } from '../../../erreurs'
import { operationGlobaleEnCours } from '../../../operationGlobaleCorpus'
import { normaliserNomCas } from '../../../../shared/corpus/cas'
import type { DiagnosticAttributCas } from '../../../../shared/corpus/observationsAttributs'
import DialogueSuppression from '../../traiter/partages/DialogueSuppression.vue'
import FenetreEdition from '../../traiter/partages/FenetreEdition.vue'
import StatutExport from '../../traiter/partages/StatutExport.vue'

/**
 *  Attributs calculés d'une famille de cas, dans le même cadre que les attributs et les variables :
 *  à gauche ceux de la famille et les variables à reprendre, à droite la valeur dans chaque cas.
 */
const props = defineProps<{
  familleId: string
  executer: (action: () => Promise<unknown>) => Promise<boolean>
}>()
const emit = defineEmits<{ fermer: []; ouvrirCas: [id: string]; modifierAttribut: [id: string] }>()

const {
  famillesCas, listeCas, variablesCas, attributsCas, attributsProjeteCas, lectureSeule, messageCas,
  apercuVariablesFamille, apercuDerivationFamille, ajouterDerivationFamille, retirerDerivationFamille,
} = utiliserSonal()

const ETATS: Record<DiagnosticAttributCas['statut'], string> = {
  absent: 'aucune valeur',
  coherent: '',
  'coherent-incomplet': 'manque à certains endroits',
  incoherent: 'plusieurs valeurs différentes',
  'non-verifiable': 'impossible à vérifier',
}
const enCause = ({ statut }: DiagnosticAttributCas) => statut === 'incoherent' || statut === 'non-verifiable'

const famille = computed(() => famillesCas.value[props.familleId] ?? null)
watch(famille, (courante) => { if (!courante) emit('fermer') })
const membres = computed(() => listeCas.value.filter((cas) => cas.familleId === props.familleId))
const variableDe = (id: string) => variablesCas.value.find((variable) => variable.id === id)

// --- Liste ---
const recherche = ref('')
const correspond = (lib: string) =>
  lib.toLocaleLowerCase('fr').includes(recherche.value.trim().toLocaleLowerCase('fr'))
const attributs = computed(() => (famille.value?.derivationsAttributs ?? []).map((derivation) => ({
  id: derivation.attributId,
  lib: attributsCas.value[derivation.attributId]?.lib ?? 'Attribut supprimé',
  priv: attributsCas.value[derivation.attributId]?.priv ?? false,
  variableId: derivation.variableSourceId,
})))
const candidates = ref<Awaited<ReturnType<typeof apercuVariablesFamille>>>([])
const aReprendre = computed(() => candidates.value.filter(({ variable }) =>
  attributs.value.every(({ variableId }) => variableId !== variable.id)))
const lecture = ref(true)
const erreur = ref('')

const choix = ref<{ type: 'attribut' | 'variable'; id: string } | null>(null)
const attribut = computed(() => choix.value?.type === 'variable' ? null
  : attributs.value.find(({ id }) => id === choix.value?.id) ?? attributs.value[0] ?? null)
const variable = computed(() => choix.value?.type === 'variable'
  ? aReprendre.value.find(({ variable: { id } }) => id === choix.value!.id)?.variable ?? null : null)

// --- Variable à reprendre ---
const apercu = ref<Awaited<ReturnType<typeof apercuDerivationFamille>>['evaluation'] | null>(null)
const nom = ref('')
const prive = ref(false)
/** Un attribut du même nom est réutilisé : il garde ses réglages. */
const existant = computed(() => Object.values(attributsCas.value)
  .find(({ lib }) => normaliserNomCas(lib) === normaliserNomCas(nom.value)) ?? null)
const dejaCalcule = computed(() => attributs.value.some(({ id }) => id === existant.value?.id))
const seraPrive = computed(() => existant.value?.priv ?? prive.value)

async function choisirVariable(id: string) {
  choix.value = { type: 'variable', id }
  apercu.value = null
  erreur.value = ''
  messageCas.value = null
  nom.value = variableDe(id)?.lib ?? ''
  prive.value = variableDe(id)?.priv ?? false
  try {
    const { evaluation } = await apercuDerivationFamille(props.familleId, id)
    if (choix.value?.id === id) apercu.value = evaluation
  } catch (e) {
    if (choix.value?.id === id) erreur.value = nettoyerMessage(e)
  }
}

const occupe = ref(false)
async function ajouter() {
  const source = variable.value
  if (!source || occupe.value) return
  occupe.value = true
  const ajoute = await props.executer(async () => {
    const confirme = await ajouterDerivationFamille(props.familleId, {
      variableSourceId: source.id,
      ...(existant.value ? { attributExistantId: existant.value.id } : { nouvelleDefinition: { lib: nom.value, priv: prive.value } }),
    })
    // Une confirmation refusée laisse la saisie en place.
    if (!confirme) throw new Error('Ajout annulé.')
  })
  occupe.value = false
  if (!ajoute) return
  const nouveau = attributs.value.find(({ variableId }) => variableId === source.id)
  choix.value = nouveau ? { type: 'attribut', id: nouveau.id } : null
}

// --- Valeur dans chaque cas ---
const lignes = computed(() => {
  const diagnostics: Array<{ id: string; nom: string; diagnostic: DiagnosticAttributCas | null }> = variable.value
    ? (apercu.value?.parCas ?? []).map(({ casId, nomCas, diagnostic }) => ({ id: casId, nom: nomCas, diagnostic }))
    : membres.value.map((cas) => ({
      id: cas.id, nom: cas.nom,
      diagnostic: attributsProjeteCas.value[cas.id]?.find(({ attributId }) => attributId === attribut.value?.id)?.diagnostic ?? null,
    }))
  return diagnostics.map(({ id, nom: nomCas, diagnostic }) => ({
    id, nom: nomCas,
    valeur: diagnostic?.valeurLibelle ?? '—',
    probleme: diagnostic ? enCause(diagnostic) : false,
    // Un cas sans problème attend que les autres cas de sa famille soient corrigés.
    etat: !diagnostic ? '' : diagnostic.suspensionFamille && !enCause(diagnostic) ? 'en attente' : ETATS[diagnostic.statut],
  }))
})
const suspendu = computed(() => lignes.value.some(({ probleme }) => probleme))

// --- Retrait ---
const retrait = ref(false)
async function retirer() {
  const retire = attribut.value
  if (!retire || occupe.value) return
  occupe.value = true
  await props.executer(() => retirerDerivationFamille(props.familleId, retire.id))
  occupe.value = false
  retrait.value = false
  choix.value = null
}

onMounted(async () => {
  messageCas.value = null
  try {
    candidates.value = await apercuVariablesFamille(props.familleId)
  } catch (e) {
    erreur.value = nettoyerMessage(e)
  }
  lecture.value = false
})
onBeforeUnmount(() => { messageCas.value = null })
</script>

<template>
  <FenetreEdition
    v-if="famille"
    v-model:recherche="recherche"
    class="modale-famille"
    :titre="`Attributs de la famille « ${famille.nom} »`"
    libelle-recherche="Rechercher"
    :nb-affiches="0"
    :nb-affiches-coches="0"
    libelle-coches=""
    :actions-visibles="false"
    @fermer="emit('fermer')"
  >
    <template #liste>
      <section class="fe-section">
        <div class="fe-section-tete"><h3>Dans cette famille</h3></div>
        <ul class="liste-calcules">
          <li v-for="a in attributs.filter(({ lib }) => correspond(lib))" :key="a.id" class="fe-ligne" :class="{ choisie: a.id === attribut?.id }">
            <button class="fe-choix" :aria-current="a.id === attribut?.id" :title="a.lib" @click="choix = { type: 'attribut', id: a.id }">
              <span class="fe-choix-nom">{{ a.lib }}</span>
              <span class="fe-choix-note">{{ a.priv ? 'privé · ' : '' }}calculé</span>
            </button>
          </li>
        </ul>
        <p v-if="!attributs.length" class="fe-vide">Aucun attribut calculé.</p>
      </section>
      <section class="fe-section">
        <div class="fe-section-tete"><h3>À reprendre des entretiens</h3></div>
        <p v-if="lecture" class="fe-vide" role="status">Lecture des entretiens…</p>
        <p v-else-if="!aReprendre.length" class="fe-vide">Aucune autre variable.</p>
        <ul class="liste-candidates">
          <li v-for="{ variable: v, disponible } in aReprendre.filter((c) => correspond(c.variable.lib))" :key="v.id" class="fe-ligne" :class="{ choisie: v.id === variable?.id }">
            <button class="fe-choix" :aria-current="v.id === variable?.id" :title="v.lib" @click="choisirVariable(v.id)">
              <span class="fe-choix-nom">{{ v.lib }}</span>
              <span class="fe-choix-note">{{ [v.priv ? 'privée' : '', disponible ? '' : 'à vérifier'].filter(Boolean).join(' · ') }}</span>
            </button>
          </li>
        </ul>
      </section>
    </template>

    <template v-if="attribut || variable">
      <div :key="attribut?.id ?? variable?.id" class="fe-contenu">
        <p v-if="erreur || messageCas" class="msg-thm" role="alert">{{ erreur || messageCas }}</p>

        <div v-if="attribut" class="fe-groupe">
          <div class="tete-attribut">
            <h3 class="nom-calcule">{{ attribut.lib }}</h3>
            <button v-if="attributsCas[attribut.id]" class="fe-lien" @click="emit('modifierAttribut', attribut.id)">Nom et statut…</button>
          </div>
          <span class="fe-aide">
            Repris de la variable « {{ variableDe(attribut.variableId)?.lib ?? 'supprimée' }} ».
            Se met à jour avec les entretiens.
          </span>
        </div>

        <template v-else-if="variable">
          <div class="fe-rang">
            <label class="fe-groupe large">
              <span class="fe-intitule">Nom de l’attribut</span>
              <input v-model="nom" class="fe-champ fe-nom" :disabled="lectureSeule" />
              <span class="fe-aide">
                {{ dejaCalcule ? 'La famille a déjà un attribut de ce nom.' : existant ? 'Cet attribut existe déjà : il sera utilisé.' : `Repris de la variable « ${variable.lib} »` }}
              </span>
            </label>
            <StatutExport
              :prive="seraPrive"
              :libelles="['Public', 'Privé']"
              :aide="seraPrive ? 'Exclu, sauf choix contraire' : 'Visible dans les exports'"
              :desactive="!!existant || lectureSeule"
              @changer="prive = $event"
            />
          </div>
          <p v-if="variable.priv && !seraPrive" class="attention">
            La variable « {{ variable.lib }} » est privée : cet attribut montrerait ses valeurs.
          </p>
        </template>

        <div class="fe-groupe valeurs">
          <h3>Valeur dans chaque cas</h3>
          <p v-if="suspendu" class="attention">
            {{ variable ? 'Cette variable ne peut pas encore être reprise' : 'L’attribut reste vide dans toute la famille' }} :
            corrigez d’abord les entretiens des cas signalés.
          </p>
          <p v-if="variable && !apercu && !erreur" class="fe-aide" role="status">Lecture des entretiens…</p>
          <table v-else-if="lignes.length" class="table-valeurs">
            <tbody>
              <tr v-for="ligne in lignes" :key="ligne.id" :class="{ probleme: ligne.probleme }">
                <th scope="row"><button class="fe-lien" title="Ouvrir ce cas" @click="emit('ouvrirCas', ligne.id)">{{ ligne.nom }}</button></th>
                <td>{{ ligne.valeur }} <small v-if="ligne.etat">{{ ligne.etat }}</small></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <footer class="fe-pied">
        <button v-if="attribut" class="fe-supprimer" :disabled="lectureSeule" @click="retrait = true">Retirer de la famille…</button>
        <button
          v-else
          class="fe-bouton ajouter-famille"
          :disabled="lectureSeule || occupe || operationGlobaleEnCours || !apercu?.disponible || !nom.trim() || dejaCalcule"
          @click="ajouter"
        >Ajouter à la famille</button>
      </footer>
    </template>
    <div v-else class="fe-invite">
      <p v-if="erreur || messageCas" class="msg-thm" role="alert">{{ erreur || messageCas }}</p>
      Choisissez à gauche une variable des entretiens : sa valeur sera reprise dans chaque cas de la famille.
    </div>
  </FenetreEdition>

  <DialogueSuppression
    :ouvert="retrait && !!attribut"
    :titre="`Retirer « ${attribut?.lib} » de la famille ?`"
    peut-supprimer
    libelle-supprimer="Retirer"
    :occupe="occupe"
    @confirmer="retirer"
    @annuler="retrait = false"
  >
    <p class="usage-nul">Sa valeur ne s’affichera plus dans les {{ membres.length }} cas. Les entretiens ne changent pas.</p>
  </DialogueSuppression>
</template>

<style scoped>
.tete-attribut { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
.fe-contenu .nom-calcule { font-size: 1.1rem; overflow-wrap: anywhere; }
.attention { margin: 0; padding: .6rem .85rem; border-radius: 6px; background: #fff2d9; color: #5c4300; line-height: 1.45; }
.table-valeurs { width: 100%; border-collapse: collapse; }
.table-valeurs th, .table-valeurs td { padding: .25rem 0; border-bottom: 1px solid #f0f0f4; font-weight: 400; text-align: left; }
.table-valeurs th { width: 40%; }
.table-valeurs th button { height: auto; min-height: 1.75rem; margin-left: -.5rem; text-align: left; }
.table-valeurs small { margin-left: .4rem; color: #5f6875; font-size: .78rem; }
.table-valeurs .probleme small { color: #b3261e; }
.ajouter-famille { margin-left: auto; border-color: #1565c0; background: #2e73d8; color: #fff; }
.ajouter-famille:hover:not(:disabled) { border-color: #1565c0; background: #2563b8; }
.ajouter-famille:disabled { opacity: .5; cursor: default; }
</style>
