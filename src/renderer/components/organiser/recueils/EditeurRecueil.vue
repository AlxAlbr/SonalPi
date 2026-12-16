<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import { blocDeplace, bornesSection, destinationDeplacement, type ItemRecueil } from '../../../../shared/corpus/recueils'
import { numeroterTitres, type StyleNumerotation } from '../../../../shared/corpus/numerotation'
import type { ItemRecueilProjete } from '../../../editor/recueils'
import ActionsRecueil from './ActionsRecueil.vue'

/**
 *  Document du recueil ouvert et actions sur ses éléments.
 *  Il sert à l'écran des recueils et à la fenêtre ouverte depuis un entretien.
 */
const props = withDefaults(defineProps<{
  /** Enregistre une modification à son tour ; vrai si elle a réussi. */
  executer: (action: () => Promise<unknown>) => Promise<boolean>
  numerotation?: StyleNumerotation
  /** Faux pendant un ajout : quitter le recueil ferait perdre le passage à placer. */
  retourSource?: boolean
}>(), { numerotation: 'decimal', retourSource: true })
defineSlots<{
  /** Réglages placés à droite du nom. */
  reglages?: () => unknown
  /** Contenu à insérer avant un élément, ou à la fin quand `avantId` est `null`. */
  place?: (place: { avantId: string | null; repere: string }) => unknown
}>()
const elementChoisiId = defineModel<string | null>('element', { default: null })

const {
  recueilOuvert, recueilOuvertId, projection, messageRecueil, etatSauvegardeRecueil,
  ajouterItem, modifierItem, deplacerElement, supprimerItem, supprimerSection,
  retraitAnnulable, retablirItems, voirPassage, lectureSeule,
} = utiliserSonal()

/** Élément ouvert par un bouton d'ajout : il rejoint le recueil dès qu'il contient du texte. */
const nouveau = ref<{ item: Extract<ItemRecueil, { type: 'titre' | 'texte' }>; apresId: string | null } | null>(null)

/** Document affiché : il reste à l'écran pendant une relecture, sauf s'il vient d'un autre recueil. */
const elements = computed<ItemRecueilProjete[] | null>(() => {
  const lus = projection.value?.recueilId === recueilOuvertId.value ? projection.value?.items : null
  const ajout = nouveau.value
  if (!lus || !ajout || lus.some((item) => item.id === ajout.item.id)) return lus ?? null
  const rang = lus.findIndex((item) => item.id === ajout.apresId)
  return lus.toSpliced(rang < 0 ? lus.length : rang + 1, 0, ajout.item)
})
const elementChoisi = computed(() => elements.value?.find((item) => item.id === elementChoisiId.value) ?? null)
/** Début du texte d'un élément, pour le désigner dans une phrase. */
function citer(item: ItemRecueilProjete): string {
  const texte = (item.type === 'passage' ? item.texte ?? item.titreEntretien : valeur(item)).trim()
  return texte ? `« ${texte.slice(0, 80)} »` : ''
}
const extrait = computed(() => elementChoisi.value ? citer(elementChoisi.value) : '')
const tailleSection = computed(() => {
  const items = recueilOuvert.value?.items ?? []
  if (!items.some((item) => item.id === elementChoisiId.value && item.type === 'titre')) return 0
  const { debut, fin } = bornesSection(items, elementChoisiId.value!)
  return fin - debut - 1
})
const numeros = computed(() => numeroterTitres(elements.value ?? [], props.numerotation))
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const bilan = computed(() => {
  const items = recueilOuvert.value?.items ?? []
  return `${pluriel(items.length, 'élément')} · ${pluriel(items.filter((item) => item.type === 'passage').length, 'passage')}`
})

const feuille = ref<HTMLElement | null>(null)
const ligne = (id: string) => feuille.value?.querySelector<HTMLElement>(`[data-recueil-item="${CSS.escape(id)}"]`)
/** Sélectionne l'élément et l'amène à l'écran. */
async function montrer(id: string) {
  elementChoisiId.value = id
  await nextTick()
  ligne(id)?.scrollIntoView({ block: 'nearest' })
}

// Déplacements, proposés au survol de l'élément.
const SENS = [
  { sens: -1, libelle: 'Monter', trace: 'M12 19V5m-6 6 6-6 6 6' },
  { sens: 1, libelle: 'Descendre', trace: 'M12 5v14m-6-6 6 6 6-6' },
] as const
const deplacable = (id: string, sens: 1 | -1) => destinationDeplacement(recueilOuvert.value?.items ?? [], id, sens) !== null
/** Élément dont on survole une flèche : tout ce qui va bouger avec lui se colore. */
const survoleId = ref<string | null>(null)
const bloc = computed(() => {
  const items = recueilOuvert.value?.items ?? []
  if (!survoleId.value || !items.some((item) => item.id === survoleId.value)) return new Set<string>()
  const { debut, fin } = blocDeplace(items, survoleId.value)
  return new Set(items.slice(debut, fin).map((item) => item.id))
})
function survoler(event: MouseEvent) {
  const fleche = (event.target as HTMLElement).closest('[data-fleche]:not(:disabled)')
  survoleId.value = fleche?.closest<HTMLElement>('[data-recueil-item]')?.dataset.recueilItem ?? null
}
async function deplacer(id: string, sens: 1 | -1, event: Event) {
  const bouton = event.currentTarget as HTMLButtonElement
  const avant = bouton.getBoundingClientRect().top
  if (!await props.executer(() => deplacerElement(id, sens))) return
  await nextTick()
  // Le bouton reste sous la souris : on peut cliquer plusieurs fois de suite.
  feuille.value?.scrollBy({ top: bouton.getBoundingClientRect().top - avant })
  bouton.focus({ preventScroll: true })
}

// Ajout : l'élément s'ouvre à sa place dans le document, prêt à être écrit.
const emplacementVise = ref(false)
const emplacementId = computed(() => emplacementVise.value
  ? elementChoisi.value?.id ?? elements.value?.at(-1)?.id ?? null
  : null)
const nouveauVide = () => !!nouveau.value && !itemPersistant(nouveau.value.item.id)
  && !(brouillons.value[nouveau.value.item.id] ?? '').trim()
function abandonnerNouveau() {
  if (!nouveau.value) return
  const { item, apresId } = nouveau.value
  delete brouillons.value[item.id]
  nouveau.value = null
  if (elementChoisiId.value === item.id) elementChoisiId.value = apresId
}
async function ajouter(type: 'titre' | 'texte') {
  if (nouveauVide()) abandonnerNouveau()
  else if (nouveau.value) {
    await enregistrerSaisie(nouveau.value.item.id)
    // Un ajout qui n'a pas pu être enregistré garde sa place et son texte.
    if (nouveau.value) return
  }
  const apresId = elementChoisi.value?.id ?? null
  const avant = elements.value ?? []
  const precedents = apresId ? avant.slice(0, avant.findIndex((item) => item.id === apresId) + 1) : avant
  const titre = precedents.findLast((item) => item.type === 'titre')
  const id = `item-${crypto.randomUUID()}`
  nouveau.value = {
    apresId,
    item: type === 'titre'
      ? { id, type, niveau: titre?.type === 'titre' ? titre.niveau : 1, libelle: '' }
      : { id, type, texte: '' },
  }
  emplacementVise.value = false
  await montrer(id)
  ligne(id)?.querySelector<HTMLElement>('.saisie')?.focus()
}
watch(elementChoisiId, (id) => {
  if (id !== nouveau.value?.item.id && nouveauVide()) abandonnerNouveau()
})

async function changerNiveau(niveau: 1 | 2 | 3 | 4) {
  const id = elementChoisiId.value
  if (!id) return
  await props.executer(async () => {
    // Relu au moment d'agir : une saisie en cours a pu être enregistrée entre-temps.
    const item = itemPersistant(id)
    if (item?.type === 'titre' && item.niveau !== niveau) await modifierItem(item, { ...item, niveau })
    else if (!item && nouveau.value?.item.type === 'titre') nouveau.value.item.niveau = niveau
  })
  if (nouveau.value?.item.id === id) ligne(id)?.querySelector<HTMLElement>('.saisie')?.focus()
}

// Retrait immédiat, avec la possibilité de revenir en arrière pendant quelques secondes.
const retrait = shallowRef<{ items: ItemRecueil[]; suivantId: string | null } | null>(null)
let finRetrait: ReturnType<typeof setTimeout> | undefined
function proposerAnnulation(items: ItemRecueil[], suivantId: string | null) {
  retrait.value = { items, suivantId }
  clearTimeout(finRetrait)
  finRetrait = setTimeout(() => { retrait.value = null }, 10_000)
}
onBeforeUnmount(() => clearTimeout(finRetrait))
async function retirer(avecSection: boolean) {
  const id = elementChoisiId.value
  if (!id) return
  if (nouveauVide()) return abandonnerNouveau()
  await props.executer(async () => {
    const items = recueilOuvert.value?.items ?? []
    const item = itemPersistant(id)
    if (!item) return
    const { debut, fin } = avecSection ? blocDeplace(items, id) : { debut: items.indexOf(item), fin: items.indexOf(item) + 1 }
    const retires = items.slice(debut, fin)
    const suivantId = items[fin]?.id ?? null
    const annulable = retraitAnnulable(retires)
    if (!annulable && !window.confirm('Ce retrait ne pourra pas être annulé. Continuer ?')) return
    await (avecSection ? supprimerSection(id) : supprimerItem(item))
    if (annulable) proposerAnnulation(retires, suivantId)
  })
}
async function annulerRetrait() {
  const annule = retrait.value
  if (!annule) return
  clearTimeout(finRetrait)
  if (!await props.executer(() => retablirItems(annule.items, annule.suivantId))) return
  retrait.value = null
  await montrer(annule.items[0].id)
}
watch(recueilOuvertId, () => {
  retrait.value = null
  nouveau.value = null
})

// Corrections faites dans le document : gardées ici jusqu'à leur enregistrement,
// qui part après une courte pause ou en quittant le champ.
const brouillons = ref<Record<string, string>>({})
const sauvegardesDifferees = new Map<string, ReturnType<typeof setTimeout>>()
onBeforeUnmount(() => sauvegardesDifferees.forEach(clearTimeout))

/** Enregistre ce qui est en cours d'écriture ; faux si une saisie n'a pas pu l'être. */
async function terminerSaisies(): Promise<boolean> {
  for (const id of Object.keys(brouillons.value)) await enregistrerSaisie(id)
  return !Object.values(brouillons.value).some((texte) => texte.trim())
}
/** Une correction refusée retient le départ : son message reste visible. */
async function quitterVers(item: Extract<ItemRecueilProjete, { type: 'passage' }>) {
  if (await terminerSaisies()) voirPassage(item)
}
defineExpose({ terminerSaisies, montrer })

function itemPersistant(id: string): ItemRecueil | null {
  return recueilOuvert.value?.items.find((item) => item.id === id) ?? null
}
function texteItem(item: ItemRecueil | ItemRecueilProjete): string {
  if (item.type === 'titre') return item.libelle
  return item.type === 'texte' ? item.texte : item.commentaireEditorial
}
function avecTexte(item: ItemRecueil, texte: string): ItemRecueil {
  if (item.type === 'titre') return { ...item, libelle: texte }
  return item.type === 'texte' ? { ...item, texte } : { ...item, commentaireEditorial: texte }
}
function valeur(item: ItemRecueilProjete): string {
  return brouillons.value[item.id] ?? texteItem(itemPersistant(item.id) ?? item)
}
function saisir(id: string, event: Event) {
  brouillons.value[id] = (event.target as HTMLInputElement | HTMLTextAreaElement).value
  clearTimeout(sauvegardesDifferees.get(id))
  sauvegardesDifferees.set(id, setTimeout(() => { void enregistrerSaisie(id) }, 700))
}
/** En cas d'échec, la saisie reste visible pour pouvoir être reprise. */
async function enregistrerSaisie(id: string) {
  clearTimeout(sauvegardesDifferees.get(id))
  sauvegardesDifferees.delete(id)
  await props.executer(async () => {
    const texte = brouillons.value[id]
    if (texte === undefined) return
    const item = itemPersistant(id)
    const ajout = nouveau.value?.item.id === id ? nouveau.value : null
    // Un titre ou un ajout sans texte attend la suite de la saisie.
    if (!texte.trim() && (item?.type === 'titre' || !item)) return
    if (item) {
      if (texte !== texteItem(item)) await modifierItem(item, avecTexte(item, texte))
    } else if (ajout) {
      await ajouterItem(avecTexte(ajout.item, texte), ajout.apresId)
    }
    if (ajout) nouveau.value = null
    if (brouillons.value[id] === texte) delete brouillons.value[id]
  })
}
function quitter(item: ItemRecueilProjete, event: FocusEvent) {
  if (nouveau.value?.item.id === item.id && nouveauVide()) {
    // Changer de fenêtre ou régler le niveau n'abandonne pas l'ajout en cours.
    const versActions = (event.relatedTarget as HTMLElement | null)?.closest('.actions-recueil')
    if (document.hasFocus() && !versActions) abandonnerNouveau()
    return
  }
  // Un titre laissé vide reprend le texte enregistré.
  if (item.type === 'titre' && !valeur(item).trim()) delete brouillons.value[item.id]
  else void enregistrerSaisie(item.id)
}
</script>

<template>
  <div class="editeur-recueil">
    <main class="document-recueil contenu">
      <p v-if="messageRecueil" class="erreur" role="alert">{{ messageRecueil }}</p>
      <p v-if="!recueilOuvert" class="vide grande">Créez ou ouvrez un recueil.</p>
      <template v-else>
        <header class="entete-document">
          <div class="identite">
            <h2 class="nom-recueil" :title="recueilOuvert.nom">{{ recueilOuvert.nom }}</h2>
            <p>
              {{ bilan }} ·
              <span class="etat-enregistrement" :class="etatSauvegardeRecueil" role="status">{{ etatSauvegardeRecueil === 'conflit' ? 'non enregistré' : etatSauvegardeRecueil }}</span>
            </p>
          </div>
          <slot name="reglages" />
        </header>
        <p v-if="recueilOuvert.modeTexte === 'original'" class="avertissement original">
          Le recueil affiche les transcriptions originales. Les textes éditoriaux et les titres peuvent aussi contenir des informations identifiantes.
        </p>
        <p v-else class="avertissement">
          Les passages et locuteurs sont pseudonymisés. Cela concerne les verbatims où une pseudonymisation a été produite. Vérifiez séparément les titres, textes libres et commentaires éditoriaux.
        </p>

        <div ref="feuille" class="feuille" @click.self="elementChoisiId = null">
          <p v-if="!elements" class="vide">Lecture des passages…</p>
          <p v-else-if="!elements.length && !$slots.place" class="vide grande">Ce recueil est vide. Ajoutez un titre ou un texte avec les boutons de droite.</p>
          <ol v-else class="items-recueil" @click.self="elementChoisiId = null" @mouseover="survoler" @mouseleave="survoleId = null">
            <template v-for="item in elements" :key="item.id">
              <li v-if="$slots.place && item.id !== nouveau?.item.id" class="place">
                <slot name="place" :avant-id="item.id" :repere="citer(item)" />
              </li>
              <li
                :class="[item.type, { choisi: item.id === elementChoisiId, bouge: bloc.has(item.id), 'ajout-apres': item.id === emplacementId }]"
                :data-recueil-item="item.id"
                tabindex="-1"
                @focusin="elementChoisiId = item.id"
                @click="elementChoisiId = item.id"
              >
                <div v-if="item.id !== nouveau?.item.id" class="outils">
                  <button v-if="retourSource && item.type === 'passage' && item.etat === 'disponible'" class="voir" @click="quitterVers(item)">Voir dans l’entretien</button>
                  <template v-if="!lectureSeule">
                    <button
                      v-for="{ sens, libelle, trace } in SENS"
                      :key="libelle"
                      data-fleche
                      :aria-label="libelle"
                      :title="item.type === 'titre' ? `${libelle} le titre et sa section` : libelle"
                      :disabled="!deplacable(item.id, sens)"
                      @click="deplacer(item.id, sens, $event)"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="trace" /></svg>
                    </button>
                  </template>
                </div>
                <div v-if="item.type === 'titre'" class="ligne-titre" :class="`niveau-${item.niveau}`">
                  <span v-if="numeros[item.id]" class="numero">{{ numeros[item.id] }}</span>
                  <input
                    class="saisie"
                    :value="valeur(item)"
                    :disabled="lectureSeule"
                    aria-label="Titre"
                    placeholder="Écrivez le titre"
                    @input="saisir(item.id, $event)"
                    @keydown.enter="enregistrerSaisie(item.id)"
                    @blur="quitter(item, $event)"
                  />
                </div>
                <textarea
                  v-else-if="item.type === 'texte'"
                  class="saisie"
                  :value="valeur(item)"
                  :disabled="lectureSeule"
                  aria-label="Texte libre"
                  placeholder="Écrivez le texte"
                  rows="1"
                  @input="saisir(item.id, $event)"
                  @blur="quitter(item, $event)"
                ></textarea>
                <article v-else :class="{ casse: item.etat !== 'disponible' }">
                  <p class="provenance">{{ [item.titreEntretien, item.locuteurs.join(', ')].filter(Boolean).join(' — ') }}</p>
                  <blockquote v-if="item.etat === 'disponible'">{{ item.texte }}</blockquote>
                  <p v-else class="diagnostic">⚠ {{ item.diagnostic }}</p>
                  <!-- Sans commentaire, le champ n'apparaît que sur le passage sélectionné. -->
                  <textarea
                    v-if="valeur(item) || item.id === elementChoisiId"
                    class="saisie commentaire"
                    rows="1"
                    :value="valeur(item)"
                    :disabled="lectureSeule"
                    aria-label="Commentaire du recueil"
                    placeholder="Ajouter un commentaire"
                    @input="saisir(item.id, $event)"
                    @blur="quitter(item, $event)"
                  ></textarea>
                </article>
              </li>
            </template>
            <li v-if="$slots.place" class="place"><slot name="place" :avant-id="null" repere="" /></li>
          </ol>
        </div>
        <div v-if="retrait" class="annulation" role="status">
          {{ retrait.items.length > 1 ? `${retrait.items.length} éléments retirés` : 'Élément retiré' }}
          <button @click="annulerRetrait">Annuler</button>
        </div>
      </template>
    </main>

    <ActionsRecueil
      :element="elementChoisi"
      :extrait="extrait"
      :taille-section="tailleSection"
      @ajouter="ajouter"
      @viser="emplacementVise = $event"
      @changer-niveau="changerNiveau"
      @retirer="retirer"
    />
  </div>
</template>

<style src="../partages/commandes.css"></style>
<style scoped>
/* Le document et ses actions occupent chacun une colonne de l'écran ou de la fenêtre. */
.editeur-recueil { display: contents; }
.document-recueil, .actions-recueil { min-width: 0; min-height: 0; }
.actions-recueil { overflow-y: auto; scrollbar-width: thin; }
/* Place gardée pour l'ascenseur : le panneau ne bouge pas quand on sélectionne un titre. */
.actions-recueil { padding-right: .3rem; scrollbar-gutter: stable; }

/* Document : l'en-tête reste en place, seule la feuille défile. */
.document-recueil { position: relative; display: flex; flex-direction: column; border: 1px solid #ddd; border-radius: 8px; background: #fff; overflow: hidden; }
.feuille { flex: 1; min-height: 0; overflow-y: auto; padding: 1.2rem .3rem; }

/* Le document se lit comme une page : un fond n'apparaît que sous l'élément survolé ou sélectionné. */
.items-recueil { display: grid; gap: .2rem; max-width: 60rem; margin: 0; padding: 0; list-style: none; }
.items-recueil > li { position: relative; min-width: 0; padding: .4rem .6rem; border-radius: 6px; outline: none; scroll-margin: 1.2rem 0; }
.items-recueil > li:hover { background: #f6f7fa; }
.items-recueil > li.choisi { background: #ebf2fd; }
/* Tout ce qu'une flèche va déplacer. */
.items-recueil > li.bouge { background: #fff3d6; }
/* Place du prochain ajout, montrée au survol des boutons « Ajouter ». */
.ajout-apres::before { content: ''; position: absolute; right: 0; bottom: -.2rem; left: 0; border-top: 2px solid #2e73d8; }
.ajout-apres::after { content: 'L’élément arrivera ici'; position: absolute; right: .5rem; bottom: -.75rem; z-index: 1; padding: 0 .6rem; border-radius: 10px; background: #2e73d8; color: #fff; font-size: .75rem; line-height: 1.25rem; }
.items-recueil > li.titre:not(:first-child) { margin-top: .6rem; }
.saisie {
  display: block;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  outline: none;
}
/* Les zones de texte suivent la longueur de leur contenu. */
textarea.saisie { resize: none; field-sizing: content; }
.ligne-titre { display: flex; align-items: baseline; gap: .6rem; color: #1e3f7a; font-weight: 700; }
.numero { flex: none; color: #7d93b8; font-variant-numeric: tabular-nums; }
.niveau-1 { font-size: 1.3rem; }
.niveau-2 { font-size: 1.12rem; }
.niveau-3 { font-size: 1rem; }
.niveau-4 { font-size: .92rem; font-weight: 600; }
.texte, blockquote { font-size: .95rem; line-height: 1.5; }
article { padding-left: .75rem; border-left: 3px solid #a9cdb9; }
article.casse { border-color: #e0a09b; }
.provenance { margin: 0; color: #6b6b66; font-size: .78rem; }
blockquote { margin: .1rem 0 0; white-space: pre-wrap; }
.commentaire { margin-top: .3rem; color: #5d6472; font-size: .85rem; font-style: italic; line-height: 1.4; }
.saisie::placeholder { color: #8a91a0; font-style: normal; font-weight: 400; }
.diagnostic { margin: .1rem 0 0; color: #b3261e; font-size: .88rem; }

.vide { color: #6b6b66; }
.grande { margin-top: 4rem; text-align: center; }
/* Emplacement proposé entre deux éléments : ni fond ni marge d'élément. */
.items-recueil > li.place { padding: 0; }
.items-recueil > li.place:hover { background: none; }
</style>
