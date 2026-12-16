<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { utiliserSonal } from '../../../composables/sonal'
import {
  blocDeplace, bornesSection, destinationDeplacement, type ItemRecueil, type Recueil,
} from '../../../../shared/corpus/recueils'
import { numeroterTitres, type StyleNumerotation } from '../../../../shared/corpus/numerotation'
import type { ItemRecueilProjete } from '../../../editor/recueils'
import ActionsRecueil from './ActionsRecueil.vue'
import ListeRecueils from './ListeRecueils.vue'

// Trois colonnes, une par type d'action : le recueil entier à gauche (ListeRecueils.vue),
// la lecture, la correction et l'ordre du document au milieu,
// l'ajout et les réglages de l'élément sélectionné à droite (ActionsRecueil.vue).
const {
  enregistrerContextePanneau,
  recueilOuvert,
  recueilOuvertId,
  projection,
  chargement,
  messageRecueil,
  etatSauvegardeRecueil,
  resoudreRecueil,
  ajouterItem,
  modifierItem,
  deplacerElement,
  supprimerItem,
  supprimerSection,
  retraitAnnulable,
  retablirItems,
  changerModeRecueil,
  voirPassage,
  exporterRecueil,
  lectureSeule,
} = utiliserSonal()

const exportCommentaires = ref(true)
const exportSources = ref(true)
const styleNumerotation = ref<StyleNumerotation>('decimal')
const elementChoisiId = ref<string | null>(null)
onBeforeUnmount(enregistrerContextePanneau('organiser-recueils', () => {
  const etat = {
    numerotation: styleNumerotation.value, commentaires: exportCommentaires.value,
    sources: exportSources.value, element: elementChoisiId.value,
  }
  return () => {
    styleNumerotation.value = etat.numerotation
    exportCommentaires.value = etat.commentaires
    exportSources.value = etat.sources
    elementChoisiId.value = etat.element
  }
}))
const modaleIncomplet = ref<null | {
  resoudre: (ok: boolean) => void
  nombre: number
  exemples: string[]
}>(null)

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
const extrait = computed(() => {
  const item = elementChoisi.value
  if (!item) return ''
  const texte = (item.type === 'passage' ? item.texte ?? item.titreEntretien : valeur(item)).trim()
  return texte ? `« ${texte.slice(0, 80)} »` : ''
})
const tailleSection = computed(() => {
  const items = recueilOuvert.value?.items ?? []
  if (!items.some((item) => item.id === elementChoisiId.value && item.type === 'titre')) return 0
  const { debut, fin } = bornesSection(items, elementChoisiId.value!)
  return fin - debut - 1
})
const numeros = computed(() => numeroterTitres(elements.value ?? [], styleNumerotation.value))
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`
const bilan = computed(() => {
  const items = recueilOuvert.value?.items ?? []
  return `${pluriel(items.length, 'élément')} · ${pluriel(items.filter((item) => item.type === 'passage').length, 'passage')}`
})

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
  if (!await executer(() => deplacerElement(id, sens))) return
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
  await executer(async () => {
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
  await executer(async () => {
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
  if (!await executer(() => retablirItems(annule.items, annule.suivantId))) return
  retrait.value = null
  await montrer(annule.items[0].id)
}
watch(recueilOuvertId, () => {
  retrait.value = null
  nouveau.value = null
})

// Menu « Exporter » : un clic ailleurs ou Échap le referme.
const menuExport = ref(false)
const ancreExport = ref<HTMLElement | null>(null)
function fermerSiDehors(evenement: PointerEvent) {
  if (!ancreExport.value?.contains(evenement.target as Node)) menuExport.value = false
}
function fermerSurEchap(evenement: KeyboardEvent) {
  if (evenement.key === 'Escape') menuExport.value = false
}
onMounted(() => {
  document.addEventListener('pointerdown', fermerSiDehors)
  document.addEventListener('keydown', fermerSurEchap)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', fermerSiDehors)
  document.removeEventListener('keydown', fermerSurEchap)
})

async function demanderExport(format: 'md' | 'txt') {
  menuExport.value = false
  // L'export reprend aussi la dernière saisie.
  await derniereModification
  try {
    await exporterRecueil(format, {
      commentaires: exportCommentaires.value,
      sources: exportSources.value,
      numerotation: styleNumerotation.value,
    }, (infos) => new Promise((resoudre) => {
      modaleIncomplet.value = { resoudre, nombre: infos.nombre, exemples: infos.exemples }
    }))
  } catch (erreur) {
    messageRecueil.value = `Export non enregistré : ${erreur instanceof Error ? erreur.message : String(erreur)}`
  }
}
function fermerModaleIncomplet(ok: boolean) {
  modaleIncomplet.value?.resoudre(ok)
  modaleIncomplet.value = null
}

// Corrections faites dans le document : gardées ici jusqu'à leur enregistrement,
// qui part après une courte pause ou en quittant le champ.
const brouillons = ref<Record<string, string>>({})
const sauvegardesDifferees = new Map<string, ReturnType<typeof setTimeout>>()
onBeforeUnmount(() => sauvegardesDifferees.forEach(clearTimeout))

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
  await executer(async () => {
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
  <section class="recueils-corpus">
    <ListeRecueils :executer="executer" />

    <main class="document-recueil">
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
          <div class="affichage">
            <select
              class="champ"
              :value="recueilOuvert.modeTexte"
              :disabled="lectureSeule"
              aria-label="Mode du texte"
              @change="executer(() => changerModeRecueil(($event.target as HTMLSelectElement).value as Recueil['modeTexte']))"
            >
              <option value="pseudonymise">Texte pseudonymisé</option>
              <option value="original">Texte original</option>
            </select>
            <select v-model="styleNumerotation" class="champ" aria-label="Numérotation des titres">
              <option value="decimal">Titres 1.2.3</option>
              <option value="plan">Titres I. A. 1. a.</option>
              <option value="aucune">Titres sans numéro</option>
            </select>
            <button class="bouton" :aria-busy="chargement" title="Relire les passages dans les entretiens" @click="resoudreRecueil()">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5M20 4v4.5h-4.5" /></svg>
              Actualiser
            </button>
            <div ref="ancreExport" class="export">
              <button class="bouton" :class="{ actif: menuExport }" :aria-expanded="menuExport" @click="menuExport = !menuExport">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg>
                Exporter
              </button>
              <div v-if="menuExport" class="menu-export" role="dialog" aria-label="Exporter le recueil">
                <label><input v-model="exportCommentaires" type="checkbox" /> Avec les commentaires</label>
                <label><input v-model="exportSources" type="checkbox" /> Avec les sources des passages</label>
                <div class="formats">
                  <button class="bouton" @click="demanderExport('md')">Markdown</button>
                  <button class="bouton" @click="demanderExport('txt')">Texte</button>
                </div>
              </div>
            </div>
          </div>
        </header>
        <p v-if="recueilOuvert.modeTexte === 'original'" class="avertissement original">
          Le recueil affiche les transcriptions originales. Les textes éditoriaux et les titres peuvent aussi contenir des informations identifiantes.
        </p>
        <p v-else class="avertissement">
          Les passages et locuteurs sont pseudonymisés. Cela concerne les verbatims où une pseudonymisation a été produite. Vérifiez séparément les titres, textes libres et commentaires éditoriaux.
        </p>

        <div ref="feuille" class="feuille" @click.self="elementChoisiId = null">
          <p v-if="!elements" class="vide">Lecture des passages…</p>
          <p v-else-if="!elements.length" class="vide grande">Ce recueil est vide. Ajoutez un titre ou un texte avec les boutons de droite.</p>
          <ol v-else class="items-recueil" @click.self="elementChoisiId = null" @mouseover="survoler" @mouseleave="survoleId = null">
            <li
              v-for="item in elements"
              :key="item.id"
              :class="[item.type, { choisi: item.id === elementChoisiId, bouge: bloc.has(item.id), 'ajout-apres': item.id === emplacementId }]"
              :data-recueil-item="item.id"
              tabindex="-1"
              @focusin="elementChoisiId = item.id"
              @click="elementChoisiId = item.id"
            >
              <div v-if="item.id !== nouveau?.item.id" class="outils">
                <button v-if="item.type === 'passage' && item.etat === 'disponible'" class="voir" @click="voirPassage(item)">Voir dans l’entretien</button>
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

    <Teleport to="body">
      <div v-if="modaleIncomplet" class="fond-incomplet" role="dialog" aria-modal="true" aria-label="Export incomplet">
        <section class="modale-incomplet">
          <h3>Passages indisponibles</h3>
          <p>
            {{ modaleIncomplet.nombre }} passage(s) de ce recueil ne peuvent pas être lus
            (source indisponible ou passage introuvable). Sans autorisation, l'export est bloqué.
          </p>
          <ul v-if="modaleIncomplet.exemples.length" class="exemples">
            <li v-for="(exemple, index) in modaleIncomplet.exemples" :key="index">⚠ {{ exemple }}</li>
          </ul>
          <p>Si vous autorisez cet export, chaque passage concerné y sera remplacé par un signal explicite, jamais omis silencieusement.</p>
          <footer>
            <button @click="fermerModaleIncomplet(false)">Annuler</button>
            <button class="confirmer" @click="fermerModaleIncomplet(true)">Autoriser cet export incomplet</button>
          </footer>
        </section>
      </div>
    </Teleport>
  </section>
</template>

<style src="./commandes.css"></style>
<style scoped>
.recueils-corpus {
  display: grid;
  grid-template-columns:
    clamp(210px, 20vw, var(--largeur-organisation))
    minmax(0, 1fr)
    clamp(240px, 21vw, var(--largeur-organisation));
  gap: 1rem;
  height: 100%;
  min-height: 0;
}
.recueils-corpus > * { min-width: 0; min-height: 0; }
.liste-recueils, .actions-recueil { overflow-y: auto; scrollbar-width: thin; }
/* Place gardée pour l'ascenseur : le panneau ne bouge pas quand on sélectionne un titre. */
.actions-recueil { padding-right: .3rem; scrollbar-gutter: stable; }

/* Document : l'en-tête reste en place, seule la feuille défile. */
.document-recueil { position: relative; display: flex; flex-direction: column; border: 1px solid #ddd; border-radius: 8px; background: #fff; overflow: hidden; }
.entete-document { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem 1rem; padding: .7rem .9rem; border-bottom: 1px solid #e5e5ef; }
.identite { flex: 1 1 14rem; min-width: 0; }
.identite h2 { margin: 0; overflow: hidden; font-size: 1.05rem; text-overflow: ellipsis; white-space: nowrap; }
.identite p { margin: .1rem 0 0; color: #6b6b66; font-size: .78rem; }
.etat-enregistrement { color: #2e7d32; }
.etat-enregistrement.conflit { color: #b3261e; }
.affichage { display: flex; gap: .4rem; min-width: 0; }
.affichage select.champ { flex: 0 1 auto; width: auto; }
.export { position: relative; }
.export .bouton.actif { border-color: #9db8e0; background: #dbe8fb; color: #1d4f91; }
.menu-export {
  position: absolute;
  top: calc(100% + .3rem);
  right: 0;
  z-index: 5;
  display: grid;
  gap: .45rem;
  width: 15rem;
  box-sizing: border-box;
  padding: .7rem .8rem;
  border: 1px solid #d8dbe1;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, .12);
  font-size: .82rem;
}
.menu-export label { display: flex; align-items: center; gap: .4rem; cursor: pointer; }
.menu-export input { margin: 0; }
.formats { display: grid; grid-template-columns: 1fr 1fr; gap: .4rem; margin-top: .2rem; }
.avertissement { margin: 0; padding: .45rem .9rem; background: #f7f8fb; color: #5d6472; font-size: .76rem; line-height: 1.4; }
.avertissement.original { background: #fff2d9; color: #5c4300; }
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

/* Commandes de l'élément, posées sur son bord au survol ou en y arrivant au clavier. */
.outils {
  position: absolute;
  right: .5rem;
  bottom: calc(100% - .7rem);
  z-index: 2;
  display: flex;
  align-items: center;
  height: 1.75rem;
  border: 1px solid #cfd3da;
  border-radius: 6px;
  background: #fff;
  color: #444b5a;
  font-size: .78rem;
  opacity: 0;
  pointer-events: none;
}
li:hover > .outils, .outils:has(:focus-visible) { opacity: 1; pointer-events: auto; }
.outils button { display: grid; place-items: center; min-width: 1.75rem; height: 100%; margin: 0; padding: 0; border: 0; border-radius: 5px; background: none; color: inherit; font: inherit; cursor: pointer; }
.outils button:hover:not(:disabled) { background: #f0f6ff; color: #1d4f91; }
.outils button:disabled { opacity: .35; cursor: default; }
.outils button:focus-visible { outline: 2px solid #2e73d8; }
.outils .voir { padding: 0 .6rem; }
.outils svg { width: .95rem; height: .95rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.annulation { position: absolute; bottom: 1rem; left: 50%; z-index: 4; display: flex; align-items: center; gap: .9rem; padding: .4rem .4rem .4rem 1rem; border-radius: 8px; background: #232a39; color: #fff; font-size: .85rem; white-space: nowrap; transform: translateX(-50%); }
.annulation button { margin: 0; padding: .3rem .8rem; border: 0; border-radius: 5px; background: #3d4860; color: #fff; font: inherit; cursor: pointer; }
.annulation button:hover { background: #4d5a78; }

.erreur { margin: 0; padding: .5rem .9rem; background: #fdecea; color: #b3261e; font-size: .82rem; }
.vide { color: #6b6b66; }
.grande { margin-top: 4rem; text-align: center; }

.fond-incomplet { position: fixed; inset: 0; z-index: 950; background: rgba(0, 0, 0, .45); display: flex; align-items: center; justify-content: center; }
.modale-incomplet { width: min(32rem, 90vw); background: #fff; border-radius: 8px; padding: 1rem 1.2rem; box-shadow: 0 8px 35px rgba(0, 0, 0, .3); }
.modale-incomplet h3 { margin: 0 0 .6rem; font-size: 1.05rem; }
.modale-incomplet p { font-size: .88rem; }
.exemples { margin: .4rem 0; padding-left: 1rem; font-size: .8rem; color: #b3261e; }
.modale-incomplet footer { display: flex; justify-content: flex-end; gap: .4rem; margin-top: .8rem; }
.confirmer { color: #b00020; font-weight: 700; }

/* Fenêtre étroite : les actions passent sous la liste, puis tout s'empile. */
@media (max-width: 1000px) {
  .recueils-corpus { grid-template: auto minmax(0, 1fr) / 240px minmax(0, 1fr); }
  .document-recueil { grid-area: 1 / 2 / 3 / 3; }
  .liste-recueils { max-height: 14rem; }
}
@media (max-width: 780px) {
  .recueils-corpus { display: flex; flex-direction: column; height: auto; }
  .document-recueil, .feuille { overflow: visible; }
}
</style>
