<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { utiliserSonal } from '../../../../composables/sonal'
import { operationGlobaleEnCours } from '../../../../operationGlobaleCorpus'
import DialogueSuppression from '../DialogueSuppression.vue'
import FenetreEdition from '../FenetreEdition.vue'
import ListeSuppression from '../ListeSuppression.vue'
import { MODELES_MODALITES, type ModeleModalites } from './modelesModalites'

/**
 *  Fenêtre d'édition des variables : la Table de données sert à la saisie, ici on définit la structure.
 *   - portée (entretien ou locuteur), fixée à la création : en changer perdrait les valeurs déjà saisies ;
 *   - statut publique ou privée (privée = exclue des exports) ;
 *   - modalités, saisies à la main, collées, ou reprises d'un modèle.
 *  Cocher des variables propose de les modifier ou de les supprimer ensemble.
 *  Toute suppression demande une confirmation, qui signale les valeurs saisies.
 */
defineEmits<{ fermer: [] }>()

/** Portée ciblée par le panneau Données d'un entretien : la fenêtre ne montre alors que ces variables.
 *  Sans portée (table de données), tout est visible. */
const props = defineProps<{ portee?: Portee }>()
type Portee = 'entretien' | 'participation'

const {
  variables,
  messageVar,
  modelesUtilisateur,
  lireModelesUtilisateur,
  importerModeleUtilisateur,
  ajouterVariable,
  renommerVariable,
  basculerPriveeVariable,
  ajouterModalites,
  ajouterModalitesModele,
  renommerModalite,
  donneesASupprimer,
  demanderSuppressionVariables,
  demanderSuppressionModalite,
  confirmerSuppressionDonnees,
} = utiliserSonal()

// --- Liste et variable affichée ---
const recherche = ref('')
const variablesListees = computed(() =>
  props.portee ? variables.value.filter((v) => v.portee === props.portee) : variables.value,
)
const variablesAffichees = computed(() => {
  const texte = recherche.value.trim().toLocaleLowerCase('fr')
  return variablesListees.value.filter((v) => v.lib.toLocaleLowerCase('fr').includes(texte))
})
const groupes = computed(() => ([
  { portee: 'entretien', titre: 'Par entretien', ajouter: 'Ajouter une variable d’entretien' },
  { portee: 'participation', titre: 'Par locuteur', ajouter: 'Ajouter une variable de locuteur' },
] as const)
  .filter((g) => !props.portee || g.portee === props.portee)
  .map((g) => ({ ...g, variables: variablesAffichees.value.filter((v) => v.portee === g.portee) })))

const choisie = ref<string | null>(null)
const variable = computed(() =>
  variablesListees.value.find((v) => v.id === choisie.value) ?? variablesListees.value[0] ?? null,
)

function afficher(id: string) {
  choisie.value = id
  actionsVisibles.value = false
  menuModeles.value = false
  exportOuvert.value = false
  nouvelleModalite.value = ''
}

const champNom = ref<HTMLInputElement | null>(null)
/** La nouvelle variable s'ouvre avec son nom sélectionné, prêt à être remplacé. */
async function creerVariable(portee: Portee) {
  recherche.value = ''
  afficher(await ajouterVariable(portee))
  await nextTick()
  champNom.value?.focus()
}

function nombreModalites(n: number): string {
  return n === 0 ? 'texte libre' : `${n} modalité${n > 1 ? 's' : ''}`
}

// --- Cases à cocher et actions groupées ---
const coches = ref<string[]>([])
const actionsVisibles = ref(false)
const variablesCochees = computed(() => variablesListees.value.filter((v) => coches.value.includes(v.id)))
const libelleCoches = computed(() => {
  const n = variablesCochees.value.length
  return n === 0 ? '' : n === 1 ? '1 variable cochée' : `${n} variables cochées`
})
const actionsGroupees = computed(() => actionsVisibles.value && variablesCochees.value.length > 0)
const idsCoches = () => variablesCochees.value.map((v) => v.id)

function basculerCoche(id: string) {
  coches.value = coches.value.includes(id) ? coches.value.filter((x) => x !== id) : [...coches.value, id]
  actionsVisibles.value = true
}
/** Cocher ne vise que les variables affichées par la recherche ; décocher les vise toutes. */
function cocherTout(coche: boolean) {
  coches.value = coche ? [...new Set([...coches.value, ...variablesAffichees.value.map((v) => v.id)])] : []
  actionsVisibles.value = true
}

// --- Modalités ---
const nouvelleModalite = ref('')
const champAjout = ref<HTMLInputElement | null>(null)
// Les ajouts s'enchaînent l'un après l'autre, même si la saisie va plus vite que l'enregistrement.
let ajoutsEnCours: Promise<void> = Promise.resolve()
function ajouterLibelles(libelles: string[]): Promise<void> {
  const idVar = variable.value?.id
  if (!idVar || !libelles.length) return Promise.resolve()
  const ajout = ajoutsEnCours.then(async () => {
    await ajouterModalites(idVar, libelles)
    await nextTick()
    champAjout.value?.scrollIntoView({ block: 'nearest' })
  })
  ajoutsEnCours = ajout.catch(() => undefined)
  return ajout
}
function validerModalite(): Promise<void> {
  const libelle = nouvelleModalite.value.trim()
  nouvelleModalite.value = ''
  return ajouterLibelles(libelle ? [libelle] : [])
}
/** Coller plusieurs lignes ajoute une modalité par ligne. */
function collerModalites(evt: ClipboardEvent): Promise<void> | undefined {
  const lignes = (evt.clipboardData?.getData('text/plain') ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lignes.length < 2) return undefined
  evt.preventDefault()
  return ajouterLibelles(lignes)
}

// --- Modèles de modalités ---
const menuModeles = ref(false)
const modelesPerso = computed<ModeleModalites[]>(() =>
  modelesUtilisateur.value.map((m) => ({ cle: `user:${m.nom}`, nom: m.nom, libs: m.modalites })),
)
const groupesModeles = computed(() => [
  { titre: 'Modèles fournis', modeles: MODELES_MODALITES },
  { titre: 'Mes modèles', modeles: modelesPerso.value },
].filter((g) => g.modeles.length))

function appliquerModele(modele: ModeleModalites) {
  menuModeles.value = false
  if (variable.value) return ajouterModalitesModele(variable.value.id, modele.nom, modele.libs)
}
async function importerModele() {
  menuModeles.value = false
  const message = await importerModeleUtilisateur()
  if (message) messageVar.value = message
}

const exportOuvert = ref(false)
const nomExport = ref('')
function commencerExport() {
  menuModeles.value = false
  nomExport.value = variable.value?.lib ?? ''
  exportOuvert.value = true
  void nextTick(() => document.getElementById('nom-export')?.focus())
}
async function confirmerExport() {
  const nom = nomExport.value.trim()
  if (!variable.value || !nom) return
  exportOuvert.value = false
  const contenu = JSON.stringify({ nom, modalites: variable.value.modalites.map((m) => m.lib) }, null, 2)
  await window.sonal.dialog.choisirExport(`${nom}.json`, contenu)
}

// --- Confirmation de suppression ---
const demande = computed(() => donneesASupprimer.value)
const seule = computed(() => (demande.value?.elements.length === 1 ? demande.value.elements[0] : null))
const supprimables = computed(() => demande.value?.elements.filter((e) => e.possible) ?? [])
const valeursPerdues = computed(() => supprimables.value.reduce((total, e) => total + e.n + e.autres, 0))
const valeursSeule = computed(() => (seule.value ? seule.value.n + seule.value.autres : 0))
const titreSuppression = computed(() => {
  if (!demande.value) return ''
  if (!seule.value) return `Supprimer ${demande.value.elements.length} variables ?`
  return `Supprimer ${demande.value.idMod === undefined ? 'la variable' : 'la modalité'} « ${seule.value.nom} » ?`
})
const libelleSuppression = computed(() => {
  if (seule.value) return valeursSeule.value > 0 ? 'Supprimer quand même' : 'Supprimer'
  return supprimables.value.length > 1 ? `Supprimer ces ${supprimables.value.length} variables` : 'Supprimer cette variable'
})

onMounted(() => {
  // Repartir sans le message d'un passage précédent.
  messageVar.value = null
  void lireModelesUtilisateur()
})
</script>

<template>
  <FenetreEdition
    v-model:recherche="recherche"
    class="modale-vars"
    titre="Variables"
    libelle-recherche="Rechercher une variable"
    :nb-affiches="variablesAffichees.length"
    :nb-affiches-coches="variablesAffichees.filter((v) => coches.includes(v.id)).length"
    :libelle-coches="libelleCoches"
    :actions-visibles="actionsGroupees"
    @cocher-tout="cocherTout"
    @voir-actions="actionsVisibles = true"
    @fermer="$emit('fermer')"
  >
    <template #liste>
      <section v-for="g in groupes" :key="g.portee" class="fe-section">
        <div class="fe-section-tete">
          <h3>{{ g.titre }}</h3>
          <button class="fe-lien ajouter-var" :aria-label="g.ajouter" :title="g.ajouter" @click="creerVariable(g.portee)">+ Ajouter</button>
        </div>
        <ul class="liste-var">
          <li
            v-for="v in g.variables"
            :key="v.id"
            class="fe-ligne"
            :class="{ choisie: !actionsGroupees && v.id === variable?.id }"
            :data-nom="v.lib"
          >
            <input
              type="checkbox"
              class="fe-case"
              :aria-label="`Cocher ${v.lib}`"
              :checked="coches.includes(v.id)"
              @change="basculerCoche(v.id)"
            />
            <button class="fe-choix" :aria-current="!actionsGroupees && v.id === variable?.id" :title="v.lib" @click="afficher(v.id)">
              <span class="fe-choix-nom">{{ v.lib }}</span>
              <span class="fe-choix-note">{{ v.priv ? 'privée · ' : '' }}{{ nombreModalites(v.modalites.length) }}</span>
            </button>
          </li>
        </ul>
        <p v-if="!g.variables.length" class="fe-vide">{{ recherche.trim() ? 'Aucun résultat.' : 'Aucune variable.' }}</p>
      </section>
    </template>

    <!-- Actions sur les variables cochées. -->
    <template v-if="actionsGroupees">
      <div class="fe-contenu actions-groupees">
        <p v-if="messageVar" class="msg-thm">{{ messageVar }}</p>
        <div class="fe-section-tete">
          <h3>{{ libelleCoches }}</h3>
          <button class="fe-lien" @click="cocherTout(false)">Tout décocher</button>
        </div>
        <p class="fe-aide noms-coches">{{ variablesCochees.map((v) => v.lib).join(', ') }}</p>
        <div class="fe-groupe">
          <span class="fe-intitule">Dans les exports</span>
          <div class="fe-bascule statut">
            <button :class="{ actif: variablesCochees.every((v) => !v.priv) }" @click="basculerPriveeVariable(idsCoches(), false)">Publiques</button>
            <button :class="{ actif: variablesCochees.every((v) => v.priv) }" @click="basculerPriveeVariable(idsCoches(), true)">Privées</button>
          </div>
          <span class="fe-aide">Les variables privées sont exclues des exports.</span>
        </div>
      </div>
      <footer class="fe-pied">
        <button class="fe-supprimer" :disabled="operationGlobaleEnCours" @click="demanderSuppressionVariables(idsCoches())">
          {{ variablesCochees.length > 1 ? `Supprimer ces ${variablesCochees.length} variables…` : 'Supprimer cette variable…' }}
        </button>
      </footer>
    </template>

    <template v-else-if="variable">
      <div :key="variable.id" class="fe-contenu detail-var">
        <p v-if="messageVar" class="msg-thm">{{ messageVar }}</p>
        <div class="fe-rang">
          <label class="fe-groupe large">
            <span class="fe-intitule">Nom</span>
            <input
              ref="champNom"
              class="fe-champ fe-nom nom-var"
              :value="variable.lib"
              @focus="($event.target as HTMLInputElement).select()"
              @keyup.enter="($event.target as HTMLInputElement).blur()"
              @change="renommerVariable(variable.id, $event)"
            />
            <span class="fe-aide portee" :class="variable.portee">
              {{ variable.portee === 'entretien' ? 'Une valeur par entretien' : 'Une valeur par locuteur' }}
            </span>
          </label>
          <div class="fe-groupe">
            <span class="fe-intitule">Dans les exports</span>
            <div class="fe-bascule statut">
              <button :class="{ actif: !variable.priv }" :aria-pressed="!variable.priv" @click="basculerPriveeVariable(variable.id, false)">Publique</button>
              <button :class="{ actif: variable.priv }" :aria-pressed="variable.priv" @click="basculerPriveeVariable(variable.id, true)">Privée</button>
            </div>
            <span class="fe-aide">{{ variable.priv ? 'Exclue des exports' : 'Visible dans les exports' }}</span>
          </div>
        </div>

        <div class="fe-groupe modalites">
          <div class="modalites-tete">
            <h3>Modalités <small v-if="variable.modalites.length">{{ variable.modalites.length }}</small></h3>
            <div class="fe-menu-ancre">
              <button class="fe-bouton bouton-modeles" :aria-expanded="menuModeles" @click="menuModeles = !menuModeles">Modèles ▾</button>
              <template v-if="menuModeles">
                <div class="fe-menu-fond" @click="menuModeles = false"></div>
                <div class="fe-menu menu-modeles">
                  <template v-for="g in groupesModeles" :key="g.titre">
                    <span class="fe-intitule titre-menu">{{ g.titre }}</span>
                    <button v-for="m in g.modeles" :key="m.cle" class="modele" :data-modele="m.cle" @click="appliquerModele(m)">
                      <span>{{ m.nom }}</span>
                      <small>{{ m.libs.join(', ') }}</small>
                    </button>
                  </template>
                  <hr />
                  <button class="importer-modele" @click="importerModele">Importer un modèle…</button>
                  <button class="export" :disabled="!variable.modalites.length" @click="commencerExport">Exporter ces modalités comme modèle…</button>
                </div>
              </template>
            </div>
          </div>

          <div v-if="exportOuvert" class="export-form">
            <label for="nom-export">Nom du modèle</label>
            <input
              id="nom-export"
              v-model="nomExport"
              class="fe-champ"
              placeholder="ex. Niveau d'études"
              @keyup.enter="confirmerExport"
              @keyup.esc="exportOuvert = false"
            />
            <button class="fe-bouton" @click="confirmerExport">Exporter</button>
            <button class="fe-bouton" @click="exportOuvert = false">Annuler</button>
          </div>

          <p v-if="!variable.modalites.length" class="note-libre">
            Sans modalité, cette variable se remplit en texte libre. Ajoutez des modalités pour proposer une liste de choix.
          </p>
          <ul class="liste-mod">
            <li v-for="m in variable.modalites" :key="m.id" class="lig-mod">
              <span class="code-mod" title="Code d'export de la modalité">{{ m.mExport }}</span>
              <input
                class="fe-champ lib-mod"
                :aria-label="`Modalité ${m.mExport}`"
                :value="m.lib"
                @keyup.enter="($event.target as HTMLInputElement).blur()"
                @change="renommerModalite(variable.id, m.id, $event)"
              />
              <button
                class="x-mod"
                title="Supprimer la modalité"
                :aria-label="`Supprimer la modalité ${m.lib}`"
                :disabled="operationGlobaleEnCours"
                @click="demanderSuppressionModalite(variable.id, m.id)"
              >✕</button>
            </li>
            <li class="lig-ajout">
              <span class="code-mod" aria-hidden="true">+</span>
              <input
                ref="champAjout"
                v-model="nouvelleModalite"
                class="fe-champ ajout-mod"
                aria-label="Ajouter une modalité"
                placeholder="Ajouter une modalité, puis Entrée"
                @keydown.enter="validerModalite"
                @blur="validerModalite"
                @paste="collerModalites"
              />
            </li>
          </ul>
        </div>
      </div>
      <footer class="fe-pied">
        <button class="fe-supprimer supprimer-var" :disabled="operationGlobaleEnCours" @click="demanderSuppressionVariables([variable.id])">
          Supprimer cette variable…
        </button>
      </footer>
    </template>
    <p v-else class="fe-invite">Aucune variable pour le moment. Utilisez « + Ajouter » dans la liste pour en créer une.</p>
  </FenetreEdition>

  <!-- La suppression attend la fermeture des entretiens concernés. -->
  <DialogueSuppression
    :ouvert="!!demande"
    :titre="titreSuppression"
    :peut-supprimer="supprimables.length > 0"
    :libelle-supprimer="libelleSuppression"
    :occupe="operationGlobaleEnCours"
    @confirmer="confirmerSuppressionDonnees"
    @annuler="donneesASupprimer = null"
  >
    <template v-if="demande && seule">
      <p v-if="valeursSeule > 0" class="alerte-usage">
        <span aria-hidden="true">⚠</span>
        <span>
          {{ demande.idMod === undefined ? 'Cette variable a' : 'Cette modalité est choisie dans' }}
          <b>{{ valeursSeule }} valeur(s) saisie(s)</b><template v-if="seule.n > 0 && seule.autres > 0">
            ({{ seule.n }} dans cet entretien, {{ seule.autres }} dans d’autres entretiens)</template><template v-else-if="seule.autres > 0">
            dans le corpus</template>.
          La supprimer efface aussi ces valeurs, qui redeviennent vides — <b>irréversible</b>.
        </span>
      </p>
      <p v-else-if="seule.cas === 0" class="usage-nul">Aucune valeur n’est saisie.</p>
      <p v-if="seule.cas > 0" class="alerte-usage">
        <span aria-hidden="true">⚠</span>
        <span>
          Elle sert aussi à <b>{{ seule.cas }} cas ou famille(s) de cas</b> (règles ou dérivations).
          Retirez d’abord ces usages dans « Organiser & Exporter », onglet Cas : elle ne peut pas être supprimée d’ici.
        </span>
      </p>
      <p v-if="seule.blocage" class="usage-partage">{{ seule.blocage }}</p>
      <p v-if="seule.cas === 0 && valeursSeule > 0 && demande.partage" class="usage-partage">
        Sur un corpus partagé, les valeurs saisies ne peuvent pas être effacées d’ici.
        Videz d’abord ces valeurs dans la table de données.
      </p>
    </template>
    <template v-else-if="demande">
      <p v-if="valeursPerdues > 0" class="alerte-usage">
        <span aria-hidden="true">⚠</span>
        <span>
          <b>{{ valeursPerdues }} valeur(s) saisie(s)</b> seront aussi effacées et redeviendront vides — <b>irréversible</b>.
        </span>
      </p>
      <ListeSuppression :elements="demande.elements" :usage="['valeur saisie', 'valeurs saisies']" />
    </template>
  </DialogueSuppression>
</template>

<style scoped>
.actions-groupees .fe-section-tete {
  padding: 0;
}
.noms-coches {
  margin: -0.8rem 0 0;
  line-height: 1.45;
}
.actions-groupees .fe-bascule {
  width: 16rem;
}
.detail-var .fe-bascule {
  width: 15rem;
}
.modalites {
  gap: 0.65rem;
}
.modalites-tete {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.modalites-tete small {
  margin-left: 0.2rem;
  color: #5f6875;
  font-size: 0.85rem;
  font-weight: 400;
}
.menu-modeles {
  top: calc(100% + 0.3rem);
  right: 0;
  width: 25rem;
  max-height: min(28rem, 58vh);
}
.titre-menu {
  padding: 0.4rem 0.6rem 0.2rem;
}
.menu-modeles .modele {
  flex-direction: column;
  align-items: stretch;
  gap: 0.05rem;
}
.modele small {
  margin: 0;
  overflow: hidden;
  color: #5f6875;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.menu-modeles hr {
  width: 100%;
  margin: 0.35rem 0;
  border: none;
  border-top: 1px solid #e5e5ef;
}
.export-form {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.6rem 0.75rem;
  border-radius: 6px;
  background: #f5f7fb;
}
.export-form label {
  white-space: nowrap;
}
.note-libre {
  margin: 0;
  padding: 0.7rem 0.85rem;
  border-radius: 6px;
  background: #f5f7fb;
  color: #40495a;
  line-height: 1.45;
}
.liste-mod {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.lig-mod,
.lig-ajout {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.lig-ajout {
  /* Même largeur de champ que les lignes au-dessus, qui finissent par une croix. */
  padding-right: 2.6rem;
}
.code-mod {
  flex: none;
  width: 1.5rem;
  color: #5f6875;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.lig-ajout .code-mod {
  color: #1565c0;
  font-size: 1rem;
}
.ajout-mod {
  border-style: dashed;
  border-color: #9fb4d3;
}
.x-mod {
  flex: none;
  width: 2.1rem;
  height: 2.1rem;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: none;
  color: #6b7480;
  cursor: pointer;
}
.x-mod:hover:not(:disabled) {
  background: #fdecea;
  color: #b3261e;
}
</style>
