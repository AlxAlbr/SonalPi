<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { brancheTheme, visiblesThemes } from '../../../../../shared/corpus/categories'
import { utiliserSonal } from '../../../../composables/sonal'
import { operationGlobaleEnCours } from '../../../../operationGlobaleCorpus'
import DialogueSuppression from '../DialogueSuppression.vue'
import FenetreEdition from '../FenetreEdition.vue'
import ListeSuppression from '../ListeSuppression.vue'
import ChoixParent from './ChoixParent.vue'

/**
 *  Fenêtre d'édition des thèmes, partagée par les écrans Corpus et Entretien.
 *  L'arbre est à gauche, le thème choisi se modifie à droite.
 *  Cocher des thèmes propose de les modifier ou de les supprimer ensemble.
 *  Supprimer demande toujours une confirmation. Si un thème est utilisé, elle le signale en évidence
 *  et la suppression reste possible : elle retire alors aussi les passages codés avec ce thème.
 */
const props = defineProps<{ contexte: 'corpus' | 'entretien' }>()
defineEmits<{ fermer: [] }>()

const {
  codebook,
  usages,
  messageTheme,
  hintCodage,
  couleurHex,
  nomTheme,
  arbreThemes,
  ajouterTheme,
  ajouterSousTheme,
  modifierTheme,
  deplacerTheme,
  migrerTheme,
  themesASupprimer,
  demanderSuppressionThemes,
  confirmerSuppressionThemes,
  rafraichirUsages,
} = utiliserSonal()

/** Taille du texte dans l'éditeur (px) : un thème sans taille propre la garde. */
const TAILLE_TEXTE = 16
/** Autres tailles proposées (px). */
const TAILLES = [12, 14, 18, 20, 22, 24, 28, 32]

// --- Arbre et thème affiché ---
const recherche = ref('')
const arbre = computed(() => arbreThemes())
// Le repli ne vaut que pour cette fenêtre : il n'est pas enregistré.
const replies = ref<Set<string>>(new Set())
/** Une recherche montre les thèmes trouvés à plat, même dans une branche repliée. */
const trouves = computed(() => {
  const texte = recherche.value.trim().toLocaleLowerCase('fr')
  return texte ? arbre.value.filter((n) => n.cat.nom.toLocaleLowerCase('fr').includes(texte)) : null
})
const lignes = computed(() => trouves.value ?? visiblesThemes(arbre.value, replies.value))

function basculerRepli(id: string) {
  const suivants = new Set(replies.value)
  if (!suivants.delete(id)) suivants.add(id)
  replies.value = suivants
}

const choisi = ref<string | null>(null)
const noeud = computed(() => arbre.value.find((n) => n.cat.id === choisi.value) ?? arbre.value[0] ?? null)
const theme = computed(() => noeud.value?.cat ?? null)

function afficher(id: string) {
  choisi.value = id
  actionsVisibles.value = false
}

const champNom = ref<HTMLInputElement | null>(null)
/** Le nouveau thème s'ouvre avec son nom sélectionné, prêt à être remplacé. */
async function creerTheme(parent?: string) {
  recherche.value = ''
  if (parent && replies.value.has(parent)) basculerRepli(parent)
  afficher(parent ? await ajouterSousTheme(parent) : await ajouterTheme())
  await nextTick()
  champNom.value?.focus()
}

function renommer(id: string, evt: Event) {
  const nom = (evt.target as HTMLInputElement).value.trim()
  if (nom) return modifierTheme(id, { nom })
}
function changerDescription(id: string, evt: Event) {
  const description = (evt.target as HTMLTextAreaElement).value.trim()
  return modifierTheme(id, { description: description || undefined })
}
/** Sans valeur, la taille propre au thème disparaît et ses passages reprennent celle du texte. */
function changerTaille(ids: string | string[], evt: Event) {
  const valeur = (evt.target as HTMLSelectElement).value
  return modifierTheme(ids, { taille: valeur ? Number(valeur) : undefined })
}
function changerCouleur(ids: string | string[], evt: Event) {
  return modifierTheme(ids, { couleur: (evt.target as HTMLInputElement).value })
}

/** Même marquage que dans l'éditeur : trait de couleur, et gras dès qu'une taille est choisie. */
const styleApercu = computed(() => {
  if (!theme.value?.actif) return {}
  const { taille } = theme.value
  return {
    boxShadow: `inset 0 -2px 0 ${couleurHex(theme.value)}`,
    ...(taille ? { fontSize: `${taille}px`, fontWeight: 'bold' } : {}),
  }
})

// --- Cases à cocher et actions groupées ---
const coches = ref<string[]>([])
const actionsVisibles = ref(false)
const themesCoches = computed(() => arbre.value.map((n) => n.cat).filter((c) => coches.value.includes(c.id)))
const libelleCoches = computed(() => {
  const n = themesCoches.value.length
  return n === 0 ? '' : n === 1 ? '1 thème coché' : `${n} thèmes cochés`
})
const actionsGroupees = computed(() => actionsVisibles.value && themesCoches.value.length > 0)
const idsCoches = () => themesCoches.value.map((c) => c.id)
/** Thèmes visés par « Tout cocher » : ceux de la recherche, sinon tous, branches repliées comprises. */
const cochables = computed(() => (trouves.value ?? arbre.value).map((n) => n.cat.id))

/**
 *  Cocher ou décocher un thème entraîne ses sous-thèmes, que l'on peut ensuite reprendre un par un :
 *  seuls les thèmes dont la case est cochée sont concernés par les actions.
 *  Pendant une recherche, la liste est à plat et chaque case ne vaut que pour elle-même.
 */
function basculerCoche(id: string) {
  const ids = trouves.value ? [id] : brancheTheme(codebook.value, id)
  coches.value = coches.value.includes(id)
    ? coches.value.filter((x) => !ids.includes(x))
    : [...new Set([...coches.value, ...ids])]
  actionsVisibles.value = true
}
/** Cocher ne vise que les thèmes trouvés par la recherche ; décocher les vise tous. */
function cocherTout(coche: boolean) {
  coches.value = coche ? [...new Set([...coches.value, ...cochables.value])] : []
  actionsVisibles.value = true
}

/** Taille commune aux thèmes cochés, ou `mixte` si elle varie. */
const tailleCommune = computed(() => {
  const tailles = new Set(themesCoches.value.map((c) => c.taille ?? ''))
  return tailles.size === 1 ? [...tailles][0] : 'mixte'
})
/** Couleurs des thèmes cochés, proposées telles quelles si elles diffèrent. */
const couleursCochees = computed(() => {
  const couleurs = [...new Set(themesCoches.value.map((c) => couleurHex(c)))]
  return couleurs.length > 1 ? couleurs.slice(0, 8) : []
})

// --- Confirmation de suppression ---
const demande = computed(() => themesASupprimer.value)
const seul = computed(() => (demande.value?.elements.length === 1 ? demande.value.elements[0] : null))
const usagesSeul = computed(() => (seul.value ? seul.value.n + seul.value.autres : 0))
const supprimables = computed(() => demande.value?.elements.filter((e) => e.possible) ?? [])
const codagesPerdus = computed(() => supprimables.value.reduce((total, e) => total + e.n + e.autres, 0))
const titreSuppression = computed(() => {
  if (!demande.value) return ''
  return seul.value ? `Supprimer le thème « ${seul.value.nom} » ?` : `Supprimer ${demande.value.elements.length} thèmes ?`
})
const libelleSuppression = computed(() => {
  if (seul.value) return usagesSeul.value > 0 ? 'Supprimer quand même' : 'Supprimer'
  return supprimables.value.length > 1 ? `Supprimer ces ${supprimables.value.length} thèmes` : 'Supprimer ce thème'
})

onMounted(() => {
  // Repartir sans le message d'un passage précédent, avec des compteurs à jour.
  messageTheme.value = null
  if (props.contexte === 'entretien') hintCodage.value = null
  void rafraichirUsages()
})
</script>

<template>
  <FenetreEdition
    v-model:recherche="recherche"
    class="modale-themes"
    titre="Thèmes"
    libelle-recherche="Rechercher un thème"
    :nb-affiches="cochables.length"
    :nb-affiches-coches="cochables.filter((id) => coches.includes(id)).length"
    :libelle-coches="libelleCoches"
    :actions-visibles="actionsGroupees"
    @cocher-tout="cocherTout"
    @voir-actions="actionsVisibles = true"
    @fermer="$emit('fermer')"
  >
    <template #liste>
      <section class="fe-section">
        <div class="fe-section-tete">
          <h3>Codebook</h3>
          <button class="fe-lien ajouter-thm" title="Ajouter un thème de premier niveau" @click="creerTheme()">+ Ajouter</button>
        </div>
        <ul class="liste-thm">
          <li
            v-for="n in lignes"
            :key="n.cat.id"
            class="fe-ligne"
            :class="{ choisie: !actionsGroupees && n.cat.id === theme?.id, inactif: !n.cat.actif }"
            :style="{ paddingLeft: (trouves ? 0 : n.profondeur * 1.1) + 'rem' }"
            :data-nom="n.cat.nom"
          >
            <input
              type="checkbox"
              class="fe-case"
              :aria-label="`Cocher ${n.cat.nom}`"
              :checked="coches.includes(n.cat.id)"
              @change="basculerCoche(n.cat.id)"
            />
            <button
              v-if="n.aEnfants && !trouves"
              class="depliant"
              :title="replies.has(n.cat.id) ? 'Déplier les sous-thèmes' : 'Replier les sous-thèmes'"
              :aria-expanded="!replies.has(n.cat.id)"
              @click="basculerRepli(n.cat.id)"
            >{{ replies.has(n.cat.id) ? '▸' : '▾' }}</button>
            <span v-else class="depliant"></span>
            <button class="fe-choix" :aria-current="!actionsGroupees && n.cat.id === theme?.id" :title="n.cat.nom" @click="afficher(n.cat.id)">
              <span class="pastille" :style="{ background: couleurHex(n.cat) }"></span>
              <span class="fe-choix-nom">{{ n.cat.nom }}</span>
              <span v-if="!n.cat.actif" class="fe-choix-note">désactivé</span>
              <span class="fe-choix-note usage" :title="`${usages[n.cat.id] ?? 0} codage(s)`">{{ usages[n.cat.id] ?? 0 }}</span>
            </button>
          </li>
        </ul>
        <p v-if="!lignes.length" class="fe-vide">{{ trouves ? 'Aucun résultat.' : 'Aucun thème.' }}</p>
      </section>
    </template>

    <!-- Actions sur les thèmes cochés. -->
    <template v-if="actionsGroupees">
      <div class="fe-contenu actions-groupees">
        <p v-if="messageTheme" class="msg-thm">{{ messageTheme }}</p>
        <div class="fe-section-tete">
          <h3>{{ libelleCoches }}</h3>
          <button class="fe-lien" @click="cocherTout(false)">Tout décocher</button>
        </div>
        <p class="fe-aide noms-coches">{{ themesCoches.map((c) => c.nom).join(', ') }}</p>
        <div class="fe-rang">
          <label class="fe-groupe taille">
            <span class="fe-intitule">Taille des passages</span>
            <select class="fe-champ taille-thm" :value="tailleCommune" @change="changerTaille(idsCoches(), $event)">
              <option v-if="tailleCommune === 'mixte'" value="mixte" disabled>Tailles différentes</option>
              <option value="">Celle du texte</option>
              <option v-for="t in TAILLES" :key="t" :value="t">{{ t }}</option>
            </select>
          </label>
          <div class="fe-groupe">
            <span class="fe-intitule">Même couleur</span>
            <div class="couleurs-cochees">
              <button
                v-for="c in couleursCochees"
                :key="c"
                :style="{ background: c }"
                title="Donner cette couleur à tous les thèmes cochés"
                aria-label="Donner cette couleur à tous les thèmes cochés"
                @click="modifierTheme(idsCoches(), { couleur: c })"
              ></button>
              <label class="autre-couleur">
                <input type="color" class="fe-couleur swatch" :value="couleurHex(themesCoches[0])" @change="changerCouleur(idsCoches(), $event)" />
                <span v-if="couleursCochees.length" class="fe-aide">Autre…</span>
              </label>
            </div>
          </div>
        </div>
        <div class="fe-groupe">
          <span class="fe-intitule">Utilisation</span>
          <div class="fe-bascule actif-thm">
            <button :class="{ actif: themesCoches.every((c) => c.actif) }" @click="modifierTheme(idsCoches(), { actif: true })">Actifs</button>
            <button :class="{ actif: themesCoches.every((c) => !c.actif) }" @click="modifierTheme(idsCoches(), { actif: false })">Désactivés</button>
          </div>
          <span class="fe-aide">Les passages d’un thème désactivé ne sont plus marqués dans les textes. Les codages sont conservés.</span>
        </div>
        <div class="fe-groupe place">
          <span class="fe-intitule">Placer sous</span>
          <ChoixParent :deplaces="idsCoches()" libelle="Choisir un thème" @choisir="migrerTheme(idsCoches(), $event)" />
        </div>
      </div>
      <footer class="fe-pied">
        <button class="fe-supprimer" :disabled="operationGlobaleEnCours" @click="demanderSuppressionThemes(idsCoches())">
          {{ themesCoches.length > 1 ? `Supprimer ces ${themesCoches.length} thèmes…` : 'Supprimer ce thème…' }}
        </button>
      </footer>
    </template>

    <template v-else-if="theme && noeud">
      <div :key="theme.id" class="fe-contenu detail-thm">
        <p v-if="messageTheme" class="msg-thm">{{ messageTheme }}</p>
        <p v-if="contexte === 'entretien' && hintCodage" class="msg-thm">{{ hintCodage }}</p>
        <div class="fe-rang couleur-nom">
          <label class="fe-groupe">
            <span class="fe-intitule">Couleur</span>
            <input type="color" class="fe-couleur swatch" :value="couleurHex(theme)" @change="changerCouleur(theme.id, $event)" />
          </label>
          <label class="fe-groupe large">
            <span class="fe-intitule">Nom</span>
            <input
              ref="champNom"
              class="fe-champ fe-nom nom-thm"
              :value="theme.nom"
              @focus="($event.target as HTMLInputElement).select()"
              @keyup.enter="($event.target as HTMLInputElement).blur()"
              @change="renommer(theme.id, $event)"
            />
          </label>
        </div>
        <label class="fe-groupe">
          <span class="fe-intitule">Description</span>
          <textarea
            class="fe-champ description-thm"
            rows="3"
            :value="theme.description ?? ''"
            placeholder="Précisez ce qui doit être classé dans ce thème."
            @change="changerDescription(theme.id, $event)"
          ></textarea>
        </label>
        <div class="fe-rang">
          <label class="fe-groupe taille">
            <span class="fe-intitule">Taille des passages</span>
            <select class="fe-champ taille-thm" :value="theme.taille ?? ''" @change="changerTaille(theme.id, $event)">
              <option value="">Celle du texte</option>
              <option v-for="t in TAILLES" :key="t" :value="t">{{ t }}</option>
            </select>
          </label>
          <div class="fe-groupe large">
            <span class="fe-intitule">Aperçu dans un entretien</span>
            <p class="apercu" :style="{ fontSize: `${TAILLE_TEXTE}px` }">Un texte avec <span :style="styleApercu">un passage codé</span> dans ce thème.</p>
          </div>
        </div>
        <div class="fe-rang placement">
          <div class="fe-groupe large">
            <span class="fe-intitule">Placé sous</span>
            <ChoixParent
              :deplaces="[theme.id]"
              :libelle="noeud.profondeur > 0 ? nomTheme(theme.parent!) : 'Aucun (premier niveau)'"
              @choisir="migrerTheme(theme.id, $event)"
            />
          </div>
          <button class="fe-bouton monter" :disabled="noeud.premier" @click="deplacerTheme(theme.id, -1)">Monter</button>
          <button class="fe-bouton descendre" :disabled="noeud.dernier" @click="deplacerTheme(theme.id, 1)">Descendre</button>
        </div>
        <label class="actif-thm">
          <input
            type="checkbox"
            class="fe-case"
            :checked="theme.actif"
            @change="modifierTheme(theme.id, { actif: ($event.target as HTMLInputElement).checked })"
          />
          <span>
            <b>Thème actif</b>
            <span class="fe-aide">Décoché, ses passages ne sont plus marqués dans les textes. Les codages sont conservés.</span>
          </span>
        </label>
      </div>
      <footer class="fe-pied">
        <button class="fe-supprimer supprimer-thm" :disabled="operationGlobaleEnCours" @click="demanderSuppressionThemes([theme.id])">
          Supprimer ce thème…
        </button>
        <button class="fe-bouton ajouter-sous" @click="creerTheme(theme.id)">Ajouter un sous-thème</button>
      </footer>
    </template>
    <p v-else class="fe-invite">Aucun thème pour le moment. Utilisez « + Ajouter » dans la liste pour en créer un.</p>
  </FenetreEdition>

  <!-- La confirmation explique les conséquences et les éventuels blocages. -->
  <DialogueSuppression
    :ouvert="!!demande"
    :titre="titreSuppression"
    :peut-supprimer="supprimables.length > 0"
    :libelle-supprimer="libelleSuppression"
    :occupe="operationGlobaleEnCours"
    @confirmer="confirmerSuppressionThemes"
    @annuler="themesASupprimer = null"
  >
    <template v-if="demande && seul">
      <p v-if="usagesSeul > 0" class="alerte-usage">
        <span aria-hidden="true">⚠</span>
        <span>
          Ce thème est utilisé par <b>{{ usagesSeul }} passage(s) codé(s)</b><template v-if="seul.n > 0 && seul.autres > 0">
            ({{ seul.n }} dans cet entretien, {{ seul.autres }} dans d’autres entretiens)</template><template v-else-if="seul.autres > 0">
            dans le corpus</template>.
          Le supprimer retire aussi ces codages des textes — <b>irréversible</b>.
        </span>
      </p>
      <p v-else class="usage-nul">Ce thème n’est utilisé nulle part.</p>
      <p v-if="seul.blocage" class="usage-partage">{{ seul.blocage }}</p>
      <p v-if="usagesSeul > 0 && demande.partage" class="usage-partage">
        Sur un corpus partagé, un thème utilisé ne peut pas être supprimé d’ici.
        Utilisez plutôt « Fusionner » ou « Transférer » (onglet Thèmes du corpus).
      </p>
    </template>
    <template v-else-if="demande">
      <p v-if="codagesPerdus > 0" class="alerte-usage">
        <span aria-hidden="true">⚠</span>
        <span>
          <b>{{ codagesPerdus }} passage(s) codé(s)</b> perdront aussi ces codages dans les textes — <b>irréversible</b>.
        </span>
      </p>
      <ListeSuppression :elements="demande.elements" :usage="['passage codé', 'passages codés']" />
    </template>
  </DialogueSuppression>
</template>

<style scoped>
/* Même largeur avec ou sans flèche : les noms d'un même niveau restent alignés. */
.depliant {
  flex: none;
  width: 1.3rem;
  height: 2.2rem;
  padding: 0;
  border: none;
  background: none;
  color: #5f6875;
  text-align: center;
}
button.depliant {
  cursor: pointer;
}
.pastille {
  flex: none;
  width: 0.85rem;
  height: 0.85rem;
  border: 1px solid rgba(0, 0, 0, 0.22);
  border-radius: 50%;
}
.inactif .pastille {
  opacity: 0.35;
}
.inactif .fe-choix-nom {
  color: #6b7280;
}
.usage {
  min-width: 1.2rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.actions-groupees .fe-section-tete {
  padding: 0;
}
.noms-coches {
  margin: -0.8rem 0 0;
  line-height: 1.45;
}
.couleurs-cochees,
.autre-couleur {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}
.couleurs-cochees > button {
  width: 1.6rem;
  height: 1.6rem;
  padding: 0;
  border: 1px solid rgba(0, 0, 0, 0.22);
  border-radius: 50%;
  cursor: pointer;
}
.couleurs-cochees > button:hover {
  box-shadow: 0 0 0 3px #dfeafb;
}
.autre-couleur {
  margin-left: 0.2rem;
  cursor: pointer;
}
.couleur-nom {
  gap: 0.75rem;
}
.taille {
  flex: none;
  width: 11rem;
}
.taille-thm {
  height: 2.4rem;
}
.apercu {
  min-height: 4rem;
  margin: 0;
  padding: 0.6rem 0.75rem;
  border-radius: 6px;
  background: #f5f7fb;
  line-height: 1.4;
}
.apercu span {
  padding-bottom: 4px;
}
.placement {
  align-items: flex-end;
  gap: 0.5rem;
}
.placement > .fe-bouton {
  height: 2.4rem;
}
.place {
  max-width: 24rem;
}
.fe-bascule.actif-thm {
  width: 16rem;
}
label.actif-thm {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  cursor: pointer;
}
label.actif-thm > span {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}
</style>
