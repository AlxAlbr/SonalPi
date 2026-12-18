<script setup lang="ts">
import { descriptionReservation } from '../../../../shared/distant'
import { nettoyerMessage } from '../../../erreurs'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { usePanneauxEntretien, type OngletEntretien } from '../../../composables/entretien/usePanneauxEntretien'
import {
  CATALOGUE_ONGLETS, CATALOGUE_OUTILS_VOLET, ONGLETS_PAR_ZONE, ORDRE_ONGLETS, barreTourAffichee, choixOngletsDemande, ongletsAffiches,
  outilsVoletAffiches, type OutilVolet,
} from '../../../composables/entretien/ongletsEntretien'
import { styleTexte } from '../../../composables/entretien/affichageTexte'
import { EditorContent } from '@tiptap/vue-3'
import LecteurAudio from './LecteurAudio.vue'
import FenetreHorodatageTour from './FenetreHorodatageTour.vue'
import BarreTourEntretien from './BarreTourEntretien.vue'
import VideoPanel from './VideoPanel.vue'
import MenuContexte from './MenuContexte.vue'
import EditionCommentaire from './EditionCommentaire.vue'
import PanneauAffichageTexte from './PanneauAffichageTexte.vue'
import PanneauAnonymisationEntretien from './PanneauAnonymisationEntretien.vue'
import PanneauAssociationsEntretien from './PanneauAssociationsEntretien.vue'
import PanneauDonneesEntretien from './PanneauDonneesEntretien.vue'
import PanneauCommentairesEntretien from './PanneauCommentairesEntretien.vue'
import PanneauJournalEntretien from './PanneauJournalEntretien.vue'
import PanneauLocuteursEntretien from './PanneauLocuteursEntretien.vue'
import ConflitDistant from '../../distant/ConflitDistant.vue'
import { messageEnvoiArrete } from '../../../messagesDistant'
import PanneauBalisesEntretien from './PanneauBalisesEntretien.vue'
import ModaleReglagesEntretien from './ModaleReglagesEntretien.vue'
import PanneauNotesEntretien from './PanneauNotesEntretien.vue'
import PanneauThemesEntretien from './PanneauThemesEntretien.vue'
import DefilementSuperpose from './DefilementSuperpose.vue'
import SuiviTranscriptionAuto from '../partages/SuiviTranscriptionAuto.vue'
import { utiliserSonal } from '../../../composables/sonal'
// Icônes du volet de droite (glyphe noir à plat).
import icoReglages from '../../../assets/icones/reglages.svg'
import icoRecherche from '../../../assets/icones/recherche.png'

const {
  ongletDroite,
  rechercheOuverte,
  rechercheTexte,
  remplacementTexte,
  occurrencesRecherche,
  indexRecherche,
  ouvrirRecherche,
  fermerRecherche,
  naviguerRecherche,
  remplacerOccurrenceCourante,
  remplacerTout,
  menuContextuel,
  fermerMenu,
  basculerException,
  basculerAnonymise,
  basculerPseudoOccurrence,
  editionCommentaire,
  commenterDepuisMenu,
  copierSelectionMenu,
  editerCommentaire,
  fermerEditionCommentaire,
  validerCommentaire,
  supprimerCommentaire,
  retirerCodageMenu,
  editor,
  modePipette,
  audio,
  suiviLecture,
  enteteEditeur,
  verrouAutrui,
  reprendreEditionIci,
  enLigne,
  statutSession,
  editionNomsSuspendue,
  renommageEnCours,
  publiErreur,
  publierMaintenant,
  afficherCasPourAssociation,
  afficherRecueilsPourAssociation,
  rafraichirCompteursAAAnonymiser,
  reglesAnon,
  tourHorodatage,
  retourCorpus,
  reprendre,
  ouvertId,
  membership,
  suivisTranscription,
  transcriptionEnCours,
  transcriptionPossible,
  demanderTranscription,
  pasAPas,
} = utiliserSonal()

/** Vrai pendant qu'une transcription automatique est suivie pour l'entretien ouvert. */
const transcriptionSuivie = computed(() => Boolean(ouvertId.value && suivisTranscription.value[ouvertId.value]))
const texteVide = computed(() => !editor.value?.state.doc.textContent.trim())
/** Pendant la transcription, le texte attendu ne peut pas être modifié ; les notes restent accessibles. */
const texteVerrouille = computed(() => Boolean(ouvertId.value && transcriptionEnCours(ouvertId.value)))
// Le parcours guidé assigne lui-même la transcription.
const transcriptionProposee = computed(() =>
  Boolean(ouvertId.value && transcriptionPossible(ouvertId.value)) && texteVide.value && !roContenu.value && !pasAPas.value)

/** Ferme puis rouvre l'entretien suspendu : on retrouve la version du serveur
 *  et le choix à faire pour les modifications gardées sur ce poste. */
async function rouvrirEntretienSuspendu() {
  try {
    await retourCorpus()
  } catch {
    return // l'échec de fermeture est déjà affiché
  }
  await reprendre()
}

const dialogueReprise = ref<HTMLDialogElement>()
const erreurReprise = ref('')
const repriseEnCours = ref(false)
watch(verrouAutrui, () => { erreurReprise.value = ''; dialogueReprise.value?.close() })
async function confirmerReprise() {
  const cle = verrouAutrui.value?.reprise
  if (!cle || repriseEnCours.value) return
  dialogueReprise.value?.close()
  repriseEnCours.value = true
  try { await reprendreEditionIci(cle) }
  catch (e) {
    if (verrouAutrui.value?.reprise !== cle) throw e
    erreurReprise.value = nettoyerMessage(e)
  } finally { repriseEnCours.value = false }
}

/** Le bouton indique l'envoi en cours, sans bloquer l'édition. */
const publicationEnCours = ref(false)
async function publierAMaDemande() {
  if (publicationEnCours.value) return
  publicationEnCours.value = true
  try {
    await publierMaintenant()
  } finally {
    publicationEnCours.value = false
  }
}

type OngletLateral = OutilVolet | 'recherche'
let animationNavigationTexte: number | null = null
let defilementTranscript = 0
let dernierDefilementTranscript = 0
const SEUIL_DEFILEMENT_MANUEL = 48
const FENETRE_DEFILEMENT_MANUEL = 250

// Seul un défilement manuel pendant la lecture coupe le suivi :
// parcourir le texte audio à l'arrêt ne doit pas le désactiver.
function desactiverSuiviApresDefilement(event: WheelEvent) {
  if (!suiviLecture.value || !audio.enLecture.value || event.deltaY === 0) return
  const maintenant = performance.now()
  if (maintenant - dernierDefilementTranscript > FENETRE_DEFILEMENT_MANUEL) defilementTranscript = 0
  dernierDefilementTranscript = maintenant
  defilementTranscript += Math.abs(event.deltaY)
  if (defilementTranscript < SEUIL_DEFILEMENT_MANUEL) return
  defilementTranscript = 0
  suiviLecture.value = false
}

// Le défilement natif au clavier ne tient pas compte des barres fixes.
function garderCurseurVisible(event: KeyboardEvent) {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) return
  if (animationNavigationTexte !== null) cancelAnimationFrame(animationNavigationTexte)
  animationNavigationTexte = requestAnimationFrame(() => {
    // Le navigateur termine d’abord son propre défilement du curseur.
    animationNavigationTexte = requestAnimationFrame(() => {
      animationNavigationTexte = null
      const ed = editor.value
      const entete = enteteEditeur.value
      if (!ed || !entete || !ed.view.hasFocus()) return
      const { head } = ed.state.selection
      if (head === 1) {
        window.scrollTo({ top: 0, behavior: 'instant' })
        return
      }
      const hautVisible = entete.getBoundingClientRect().bottom + 8
      const curseur = ed.view.coordsAtPos(head)
      if (curseur.top < hautVisible) {
        window.scrollBy({ top: Math.floor(curseur.top - hautVisible), behavior: 'instant' })
      }
    })
  })
}
const outilsVolet = CATALOGUE_OUTILS_VOLET
const fenetreJournal = ref<HTMLElement | null>(null)

// Les onglets affichés se choisissent depuis le menu Entretiens.
const ongletGauche = ref<OngletEntretien>(ongletsAffiches.value[0] ?? ORDRE_ONGLETS[0])
const {
  ongletsHaut, ongletsBas, actifHaut, actifBas, partage, peutRegrouper, proportionHaut,
  colonne, cibleHaut, cibleBas, ongletGlisse, destination, position,
  visible: outilVisible, cliquer: cliquerOnglet, deplacerAuClavier: deplacerOnglet, regrouper,
  commencerGlissement, glisser, terminerGlissement,
  commencerRedimensionnement, redimensionner, terminerRedimensionnement, redimensionnerAuClavier,
  revenirAuReglageAutomatique,
} = usePanneauxEntretien(ongletGauche, ongletsAffiches)
const idPanneaux = `panneaux-${useId()}`
const outilsGauche = CATALOGUE_ONGLETS
// Sans onglet ni tour de parole, la colonne de gauche disparaît et le texte prend sa place.
const colonneGaucheVisible = computed(() => ongletsAffiches.value.length > 0 || barreTourAffichee.value)
const zonesGauche = computed(() => [
  { id: 'haut', onglets: ongletsHaut.value, actif: actifHaut.value },
  ...(partage.value ? [{ id: 'bas', onglets: ongletsBas.value, actif: actifBas.value }] : []),
])
// Pendant le glissement d'un onglet, la colonne prend déjà la disposition en deux zones :
// la cible de dépôt occupe la place du futur panneau du bas.
const depotBasVisible = computed(() => Boolean(ongletGlisse.value) && !partage.value && ongletsHaut.value.length > 1)
const dispositionPartagee = computed(() => partage.value || depotBasVisible.value)
// Hauteur du contenu de l'outil glissé, mesurée au début du glissement, même s'il est masqué.
const hauteurOutilGlisse = ref(0)
watch(ongletGlisse, (id) => {
  if (!id) return
  const panneau = document.querySelector<HTMLElement>(`.colonne-gauche [data-outil="${id}"]`)
  if (!panneau) return
  const affichage = panneau.style.display
  panneau.style.display = ''
  hauteurOutilGlisse.value = panneau.offsetHeight
  panneau.style.display = affichage
})
function cibleOutil(id: OngletEntretien) {
  return `#${idPanneaux}-${ongletsBas.value.includes(id) ? 'bas' : 'haut'}`
}
// Volet de droite : un seul contenu à la fois, choisi dans la barre au-dessus du texte.
// Sans outil ouvert, il garde sa place et propose les réglages d'affichage du texte.
const ongletLateral = ref<OngletLateral>('notes')
const voletNotesOuvert = ref(false)
const libellesFermeture: Record<OngletLateral, string> = {
  notes: 'Fermer les notes',
  donnees: 'Fermer les données',
  cas: 'Fermer les cas',
  recueils: 'Fermer les recueils',
  recherche: 'Fermer la recherche',
  journal: 'Fermer le journal',
}
const journalOuvert = computed(() => voletNotesOuvert.value && ongletLateral.value === 'journal')

async function ouvrirJournal() {
  ouvrirVolet('journal')
  await nextTick()
  fenetreJournal.value?.focus()
}

function fermerJournal() {
  fermerVolet()
  document.querySelector<HTMLElement>('.outils-editeur [data-onglet="journal"]')?.focus()
}

// Masquer le bouton de l'outil affiché referme le volet.
watch(outilsVoletAffiches, (affiches) => {
  const outil = ongletLateral.value
  if (voletNotesOuvert.value && outil !== 'recherche' && !affiches.includes(outil)) fermerVolet()
  // Les boutons n'ont pas tous la même largeur.
  void nextTick(mesurerMinimumTranscript)
})

// La recherche (bouton ou Ctrl+F) s'affiche dans le volet ;
// changer de contenu ou fermer le volet la referme, avec ses surlignages.
watch(rechercheOuverte, (ouverte) => {
  if (ouverte) {
    ongletLateral.value = 'recherche'
    voletNotesOuvert.value = true
  } else if (ongletLateral.value === 'recherche') {
    voletNotesOuvert.value = false
  }
})
watch([voletNotesOuvert, ongletLateral], ([ouvert, onglet]) => {
  if (rechercheOuverte.value && !(ouvert && onglet === 'recherche')) fermerRecherche()
})
const statistiquesOuvertes = ref(false)
const interventionStatistique = ref<{ loc: number | null; pos: number } | null>(null)
// Le panneau peut rester visible quand on passe à un autre entretien.
watch([() => outilVisible('anon'), ouvertId, reglesAnon], ([visible, id]) => {
  if (visible && id) rafraichirCompteursAAAnonymiser()
}, { immediate: true })
const afficherStatistiquesAudio = computed(() => outilVisible('locuteurs') && statistiquesOuvertes.value)
watch(afficherStatistiquesAudio, (afficher) => {
  if (!afficher) interventionStatistique.value = null
})

// Le bouton ⚙ et le menu Entretiens ouvrent le même réglage de l'affichage.
const reglagesOuverts = ref(false)
function fermerReglages() {
  reglagesOuverts.value = false
  void nextTick(() => document.querySelector<HTMLElement>('.outils-editeur [data-tour="reglage-onglets"]')?.focus())
}
watch(choixOngletsDemande, (demande) => {
  if (!demande) return
  choixOngletsDemande.value = false
  reglagesOuverts.value = true
}, { immediate: true })

// Les raccourcis du corpus peuvent aussi ouvrir les outils de droite.
watch(ongletDroite, (onglet) => {
  if (onglet === 'journal') {
    void ouvrirJournal()
  } else if (onglet === 'notes' || onglet === 'donnees' || onglet === 'cas' || onglet === 'recueils') {
    ongletLateral.value = onglet
    voletNotesOuvert.value = true
  } else if (ongletsAffiches.value.includes(onglet)) {
    ongletGauche.value = onglet
  } else {
    // Onglet masqué : la demande est ignorée.
    ongletDroite.value = ongletGauche.value
  }
}, { immediate: true })
watch(ongletGauche, (onglet) => { ongletDroite.value = onglet })
const largeurNotesPersonnalisee = ref<number | null>(null)
// Largeur du panneau d'outils de gauche : réglable via la poignée à son bord droit,
// mémorisée localement comme la largeur du volet de notes.
const RACCOURCI_LARGEUR_OUTILS = 'sonalpi.entretien.largeurOutils'
const largeurMinimaleOutils = 280
const largeurOutilsPersonnalisee = ref<number | null>(null)
try {
  const memorisee = Number(localStorage.getItem(RACCOURCI_LARGEUR_OUTILS))
  if (Number.isFinite(memorisee) && memorisee > 0) largeurOutilsPersonnalisee.value = memorisee
} catch { /* Stockage facultatif. */ }
const redimensionnementOutils = ref(false)

// Largeur minimale du transcript : celle de sa barre de boutons.
// La grille et les poignées de redimensionnement s'appuient sur cette même mesure.
const largeurMinTranscript = ref(0)

function mesurerMinimumTranscript(): number {
  const outils = document.querySelector<HTMLElement>('.grille-ent .colonne-droite .outils-editeur')
  if (!outils) return 0
  const style = getComputedStyle(outils)
  const boutons = Array.from(outils.children) as HTMLElement[]
  let minimum = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight)
    + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth)
    + (Number.parseFloat(style.columnGap) || 0) * Math.max(0, boutons.length - 1)
  for (const bouton of boutons) {
    const s = getComputedStyle(bouton)
    minimum += bouton.offsetWidth + Number.parseFloat(s.marginLeft) + Number.parseFloat(s.marginRight)
  }
  // Boutons pas encore affichés : on garde la dernière mesure valable.
  if (boutons.every((bouton) => bouton.offsetWidth === 0)) return largeurMinTranscript.value
  largeurMinTranscript.value = Math.ceil(minimum)
  return largeurMinTranscript.value
}

// Les boutons peuvent n'avoir leur taille définitive qu'après l'affichage
// (écran encore masqué, polices chargées plus tard) : on remesure à chaque changement.
let observateurBoutons: ResizeObserver | null = null
onMounted(() => {
  void nextTick(() => {
    const outils = document.querySelector<HTMLElement>('.grille-ent .colonne-droite .outils-editeur')
    if (!outils) return
    observateurBoutons = new ResizeObserver(() => { mesurerMinimumTranscript() })
    for (const bouton of Array.from(outils.children)) observateurBoutons.observe(bouton)
  })
})
onBeforeUnmount(() => observateurBoutons?.disconnect())

/** Place que le transcript peut encore céder avant d'atteindre sa largeur minimale. */
function margeTranscript(): number {
  const colonne = document.querySelector<HTMLElement>('.grille-ent .colonne-droite')
  if (!colonne) return Infinity
  const minimum = mesurerMinimumTranscript()
  return colonne.getBoundingClientRect().width - minimum
}

/** Largeur bornée : au moins le minimum, au plus la moitié de la fenêtre,
 *  sans écraser le transcript sous la largeur de sa barre de boutons. */
function bornerLargeurOutils(valeur: number): number {
  const actuelle = document.querySelector<HTMLElement>('.grille-ent .colonne-gauche')?.getBoundingClientRect().width ?? 0
  const max = Math.min(Math.max(largeurMinimaleOutils, window.innerWidth * 0.5), actuelle + margeTranscript())
  return Math.max(largeurMinimaleOutils, Math.min(valeur, max))
}

function memoriserLargeurOutils(): void {
  if (largeurOutilsPersonnalisee.value === null) return
  try { localStorage.setItem(RACCOURCI_LARGEUR_OUTILS, String(largeurOutilsPersonnalisee.value)) } catch { /* Stockage facultatif. */ }
}

function commencerRedimensionnementOutils(event: PointerEvent): void {
  redimensionnementOutils.value = true
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function redimensionnerOutils(event: PointerEvent): void {
  if (!redimensionnementOutils.value) return
  const colonne = document.querySelector<HTMLElement>('.grille-ent .colonne-gauche')
  if (!colonne) return
  largeurOutilsPersonnalisee.value = bornerLargeurOutils(event.clientX - colonne.getBoundingClientRect().left)
}

function finirRedimensionnementOutils(event: PointerEvent): void {
  if (!redimensionnementOutils.value) return
  redimensionnementOutils.value = false
  const element = event.currentTarget as HTMLElement
  if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId)
  memoriserLargeurOutils()
}

function ajusterLargeurOutilsAuClavier(event: KeyboardEvent): void {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  largeurOutilsPersonnalisee.value = bornerLargeurOutils(event.key === 'Home'
    ? largeurMinimaleOutils
    : event.key === 'End'
      ? Infinity
      : (largeurOutilsPersonnalisee.value ?? largeurMinimaleOutils) + (event.key === 'ArrowLeft' ? -20 : 20))
  memoriserLargeurOutils()
}

/** Variables CSS des largeurs personnalisées (notes à droite, outils à gauche). */
const styleGrille = computed(() => {
  const style: Record<string, string> = {}
  if (largeurNotesPersonnalisee.value !== null) style['--volet-notes-largeur-personnalisee'] = `${largeurNotesPersonnalisee.value}px`
  if (largeurOutilsPersonnalisee.value !== null) style['--largeur-outils-personnalisee'] = `${largeurOutilsPersonnalisee.value}px`
  if (largeurMinTranscript.value > 0) style['--largeur-min-transcript'] = `${largeurMinTranscript.value}px`
  return Object.keys(style).length ? style : undefined
})

// Le texte s'affiche pseudonymisé (pseudo seul, comme dans l'export).
// Pendant le travail dans l'onglet Pseudos, il passe en comparaison :
// nom réel barré et pseudo côte à côte.
function fermerHorodatage() {
  tourHorodatage.value = null
}

const affichageNoms = computed(() => (outilVisible('anon') ? 'comparer' : 'pseudonymise'))

/** Classes de la colonne de l'éditeur : sélection anon en cours + vue des noms
 *  (les règles CSS globales de editeur.css s'y accrochent). */
const classesColonneDroite = computed(() => ({
  'selection-pseudo-active': outilVisible('anon') && ajoutSelectionActif.value,
  'pipette-relever': modePipette.value === 'prelever',
  'pinceau-appliquer': modePipette.value === 'appliquer',
  'noms-pseudonymise': affichageNoms.value === 'pseudonymise',
  // Hors de l'onglet Locuteurs, les libellés passent en gris pour ne pas distraire.
  'locuteurs-discrets': !outilVisible('locuteurs'),
  // Même idée pour le soulignage des thèmes, atténué hors de l'onglet Thèmes.
  'themes-discrets': !outilVisible('themes'),
}))
const redimensionnementNotesActif = ref(false)
const largeurMinimaleNotes = 240

// Heure locale courte d'un horodatage ISO (« HH:MM »).
const heureDe = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''

// Lecture seule de l'entretien : verrou détenu par autrui ou session dégradée.
const roEntretien = computed(
  () => verrouAutrui.value !== null || statutSession.value.etat === 'degrade' || editionNomsSuspendue.value || renommageEnCours.value,
)
// Le texte et ses outils sont aussi bloqués pendant une transcription automatique.
const roContenu = computed(() => roEntretien.value || texteVerrouille.value)

const messageSessionSuspendue = computed(() => {
  if (statutSession.value.etat !== 'degrade') return ''
  return messageEnvoiArrete(statutSession.value.raison)
})
const conflitSuspendu = computed(() => statutSession.value.etat === 'degrade' && statutSession.value.raison === 'conflit')

// Compteur « i/N » de la boîte recherche/remplacement (vide sans requête).
const compteRecherche = computed(() => {
  if (!rechercheTexte.value.trim()) return ''
  const n = occurrencesRecherche.value.length
  return n === 0 ? '0/0' : `${indexRecherche.value + 1}/${n}`
})
// État partagé du scope média pour l'organisation d'écran (mode vidéo).
const { estVideo, videoVisible, toggleVideo } = audio
const CLE_AJOUT_SELECTION = 'sonal:pseudonymisation:ajout-selection'
const ajoutSelectionActif = ref(localStorage.getItem(CLE_AJOUT_SELECTION) !== 'false')
watch(ajoutSelectionActif, (actif) => {
  localStorage.setItem(CLE_AJOUT_SELECTION, String(actif))
}, { flush: 'sync' })

onBeforeUnmount(() => {
  if (animationNavigationTexte !== null) cancelAnimationFrame(animationNavigationTexte)
})

function ouvrirCasDepuisSelection() {
  fermerMenu()
  void afficherCasPourAssociation()
}

function ouvrirRecueilsDepuisSelection() {
  fermerMenu()
  void afficherRecueilsPourAssociation()
}

function ouvrirVolet(onglet: OngletLateral) {
  ongletLateral.value = onglet
  voletNotesOuvert.value = true
  if (onglet !== 'recherche') ongletDroite.value = onglet
}

function fermerVolet() {
  voletNotesOuvert.value = false
  ongletDroite.value = ongletGauche.value
}

/** Bouton de la barre : ouvre ce contenu dans le volet, ou referme le volet s'il l'affiche déjà. */
function cliquerVolet(onglet: OngletLateral) {
  if (voletNotesOuvert.value && ongletLateral.value === onglet) {
    if (onglet === 'journal') fermerJournal()
    else fermerVolet()
  } else if (onglet === 'recherche') {
    void ouvrirRecherche()
  } else if (onglet === 'journal') {
    void ouvrirJournal()
  } else {
    ouvrirVolet(onglet)
  }
}

/** Largeur du volet bornée : au moins le minimum, au plus 85 % de la fenêtre,
 *  sans écraser le transcript sous la largeur de sa barre de boutons. */
function bornerLargeurNotes(valeur: number): number {
  const actuelle = document.querySelector<HTMLElement>('.grille-ent .volet-notes')?.getBoundingClientRect().width ?? 0
  const max = Math.min(Math.max(largeurMinimaleNotes, window.innerWidth * 0.85), actuelle + margeTranscript())
  return Math.max(largeurMinimaleNotes, Math.min(valeur, max))
}

// Poignée au bord gauche du volet : elle règle sa largeur à la souris ou au clavier.
function commencerRedimensionnementNotes(event: PointerEvent): void {
  if (event.button !== 0) return
  redimensionnementNotesActif.value = true
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function redimensionnerNotes(event: PointerEvent): void {
  if (!redimensionnementNotesActif.value) return
  const volet = document.querySelector<HTMLElement>('.grille-ent .volet-notes')
  if (!volet) return
  largeurNotesPersonnalisee.value = bornerLargeurNotes(volet.getBoundingClientRect().right - event.clientX)
}

function finirRedimensionnementNotes(event: PointerEvent): void {
  if (!redimensionnementNotesActif.value) return
  redimensionnementNotesActif.value = false
  const element = event.currentTarget as HTMLElement
  if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId)
}

function ajusterLargeurNotesAuClavier(event: KeyboardEvent): void {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const actuelle = largeurNotesPersonnalisee.value
    ?? document.querySelector<HTMLElement>('.grille-ent .volet-notes')?.getBoundingClientRect().width
    ?? largeurMinimaleNotes
  largeurNotesPersonnalisee.value = bornerLargeurNotes(event.key === 'Home'
    ? largeurMinimaleNotes
    : event.key === 'End'
      ? Infinity
      : actuelle + (event.key === 'ArrowLeft' ? 20 : -20))
}

</script>

<template>
    <section class="ecran entretien-ecran">
      <div v-if="verrouAutrui" class="banniere-ro">
        🔒 Lecture seule — {{ descriptionReservation(verrouAutrui) }}
        <template v-if="verrouAutrui.perime === false">Terminez l’édition sur l’autre poste, puis rouvrez cet entretien.</template>
        <template v-if="verrouAutrui.reprise">
          <span v-if="erreurReprise" role="alert">{{ erreurReprise }}</span>
          <button v-else class="publier-maintenant" :disabled="!enLigne || repriseEnCours" @click="dialogueReprise?.showModal()">Reprendre l’édition ici</button>
          <dialog ref="dialogueReprise" class="confirmation-reprise" aria-label="Reprendre l’édition ici">
            <strong>Vous avez terminé sur l’autre ordinateur ?</strong>
            <p>Vous repartirez de la dernière version en ligne. Les modifications non envoyées restent sur l’autre ordinateur.</p>
            <p>Si vous y travaillez encore, annulez et terminez l’édition sur l’autre ordinateur avant de continuer ici.</p>
            <div class="confirm-actions">
              <button autofocus @click="dialogueReprise?.close()">Annuler</button>
              <button :disabled="!enLigne || repriseEnCours" @click="confirmerReprise">Reprendre l’édition ici</button>
            </div>
          </dialog>
        </template>
      </div>
      <!-- Entretien modifié en ligne pendant son ouverture : l'utilisateur choisit la version à garder. -->
      <ConflitDistant />
      <div
        class="grille-ent"
        :class="{
          'notes-ouvert': voletNotesOuvert,
          'mode-audio': !estVideo,
          'redimensionnement-notes': redimensionnementNotesActif,
          'redimensionnement-outils': redimensionnementOutils,
          'sans-outils': !colonneGaucheVisible,
        }"
        :style="styleGrille"
      >
        <!-- Le retour au corpus reste accessible au-dessus des panneaux de travail. -->
        <div class="barre">
          <!-- Corpus distant, session à nous : statut de publication + « Publier maintenant ».
               En lecture seule (verrou autrui) : rien à publier,
               le bandeau 🔒 au-dessus parle déjà. -->
          <span v-if="statutSession.etat === 'degrade'" class="statut-session divergence suspendue">
            ⚠️ {{ messageSessionSuspendue }}
            <button class="publier-maintenant" @click="rouvrirEntretienSuspendu">{{ conflitSuspendu ? 'Choisir une version' : 'Rouvrir l’entretien' }}</button>
          </span>
          <template v-else-if="statutSession.etat === 'a-nous'">
            <span v-if="publiErreur" class="statut-session divergence">⚠️ {{ publiErreur }}</span>
            <span v-else-if="statutSession.sale" class="statut-session sale" title="Publication périodique toutes les 5 min ; le bouton force à la demande.">
              ● modifications non publiées<template v-if="statutSession.dernierPubli"> depuis {{ heureDe(statutSession.dernierPubli) }}</template>
            </span>
            <span v-else class="statut-session publie">☁ publié<template v-if="statutSession.dernierPubli"> à {{ heureDe(statutSession.dernierPubli) }}</template></span>
            <button v-if="!roEntretien" class="publier-maintenant" :disabled="publicationEnCours" :aria-busy="publicationEnCours" @click="publierAMaDemande">{{ publicationEnCours ? 'Publication…' : 'Publier maintenant' }}</button>
          </template>
          <div v-if="!estVideo" class="lecteur-barre">
            <LecteurAudio :afficher-locuteurs="afficherStatistiquesAudio" :intervention-active="interventionStatistique" />
          </div>
        </div>

        <!-- Chaque zone garde ses onglets visibles et son propre défilement. -->
        <div
          v-show="colonneGaucheVisible"
          ref="colonne"
          class="colonne-gauche"
          :class="{ partagee: dispositionPartagee, 'glissement-onglet': ongletGlisse }"
        >
          <!-- Tour de parole courant : suit le curseur, flèches pour passer d'un tour à l'autre. -->
          <BarreTourEntretien v-if="barreTourAffichee" />
          <template v-for="zone in zonesGauche" :key="zone.id">
            <!-- Poignée invisible, posée dans l'écart entre les deux zones ; double-clic : retour au réglage automatique. -->
            <div
              v-if="zone.id === 'bas'"
              class="separation-outils"
              role="separator"
              tabindex="0"
              aria-label="Hauteur des panneaux de gauche"
              aria-orientation="horizontal"
              :aria-controls="`${idPanneaux}-haut ${idPanneaux}-bas`"
              :aria-valuenow="proportionHaut === null ? undefined : Math.round(proportionHaut)"
              :aria-valuemin="20"
              :aria-valuemax="80"
              title="Faites glisser pour régler la hauteur des panneaux ; double-clic pour revenir à l’ajustement automatique"
              @pointerdown="commencerRedimensionnement"
              @pointermove="redimensionner"
              @pointerup="terminerRedimensionnement"
              @pointercancel="terminerRedimensionnement"
              @lostpointercapture="terminerRedimensionnement"
              @keydown="redimensionnerAuClavier"
              @dblclick="revenirAuReglageAutomatique"
            ></div>
            <div
              v-show="zone.onglets.length > 0"
              :ref="(el) => { if (zone.id === 'haut') cibleHaut = el as HTMLElement; else cibleBas = el as HTMLElement }"
              class="groupe-outils"
              :class="{ 'depot-actif': destination === zone.id, seul: zone.onglets.length === 1 }"
              :data-zone="zone.id"
              :style="partage && proportionHaut !== null
                ? { flex: `${zone.id === 'haut' ? proportionHaut : 100 - proportionHaut} 1 0`, maxHeight: 'none' }
                : undefined"
            >
              <!-- Un outil seul dans sa zone s'affiche en panneau plein, avec son titre, comme le volet de droite ;
                   le titre se déplace comme un onglet. -->
              <h3 v-if="zone.onglets.length === 1" class="titre-zone">
                <button
                  type="button"
                  :data-onglet="zone.onglets[0]"
                  :data-tour="outilsGauche[zone.onglets[0]].tour"
                  :title="zone.id === 'bas' ? `${outilsGauche[zone.onglets[0]].titre} — glisser vers le haut (Alt + ↑)` : undefined"
                  @mousedown.prevent
                  @pointerdown="commencerGlissement($event, zone.onglets[0])"
                  @pointermove="glisser"
                  @pointerup="terminerGlissement"
                  @pointercancel="terminerGlissement"
                  @lostpointercapture="terminerGlissement"
                  @keydown.alt.down.prevent="deplacerOnglet(zone.onglets[0], 'bas')"
                  @keydown.alt.up.prevent="deplacerOnglet(zone.onglets[0], 'haut')"
                >
                  <img class="ico-onglet" :src="outilsGauche[zone.onglets[0]].icone" alt="" draggable="false" />
                  {{ outilsGauche[zone.onglets[0]].libelleLong }}
                </button>
              </h3>
              <nav
                v-else
                class="onglets"
                :class="{ 'en-ligne': zone.onglets.length < ONGLETS_PAR_ZONE, deux: zone.onglets.length === 2 }"
                :aria-label="zone.id === 'haut' ? 'Outils du haut' : 'Outils du bas'"
              >
                <button
                  v-for="id in zone.onglets"
                  :key="id"
                  type="button"
                  :data-onglet="id"
                  :data-tour="outilsGauche[id].tour"
                  :class="{ actif: zone.actif === id }"
                  :aria-pressed="zone.actif === id"
                  :title="`${outilsGauche[id].titre} — glisser vers le ${zone.id === 'haut' ? 'bas' : 'haut'} (Alt + ${zone.id === 'haut' ? '↓' : '↑'})`"
                  @mousedown.prevent
                  @click="cliquerOnglet(id); ongletDroite = ongletGauche"
                  @pointerdown="commencerGlissement($event, id)"
                  @pointermove="glisser"
                  @pointerup="terminerGlissement"
                  @pointercancel="terminerGlissement"
                  @lostpointercapture="terminerGlissement"
                  @keydown.alt.down.prevent="deplacerOnglet(id, 'bas')"
                  @keydown.alt.up.prevent="deplacerOnglet(id, 'haut')"
                >
                  <img class="ico-onglet" :src="outilsGauche[id].icone" alt="" draggable="false" />
                  <span class="libelle-long">{{ outilsGauche[id].libelleLong }}</span>
                  <span class="libelle-court">{{ outilsGauche[id].libelleCourt }}</span>
                </button>
              </nav>
              <DefilementSuperpose>
                <div v-if="zone.id === 'haut'" data-tour="ancre-guide-pp"></div>
                <div :id="`${idPanneaux}-${zone.id}`" class="contenus-outils"></div>
              </DefilementSuperpose>
              <button v-if="zone.id === 'bas' && peutRegrouper" class="regrouper-outils" type="button" @click="regrouper">
                Regrouper les onglets en haut
              </button>
            </div>
          </template>
          <!-- Silhouette du futur panneau du bas : même cadre, même titre et même hauteur de contenu,
               pour que la cible soit exactement là où l'outil s'affichera. -->
          <div
            v-if="depotBasVisible && ongletGlisse"
            :ref="(el) => { if (el) cibleBas = el as HTMLElement; else if (!partage) cibleBas = null }"
            class="groupe-outils seul zone-depot-bas"
            :class="{ 'depot-actif': destination === 'bas' }"
          >
            <h3 class="titre-zone" aria-hidden="true">
              <button type="button" tabindex="-1">
                <img class="ico-onglet" :src="outilsGauche[ongletGlisse].icone" alt="" draggable="false" />
                {{ outilsGauche[ongletGlisse].libelleLong }}
              </button>
            </h3>
            <DefilementSuperpose aria-hidden="true">
              <div :style="{ height: `${hauteurOutilGlisse}px` }"></div>
            </DefilementSuperpose>
            <button class="regrouper-outils" type="button" tabindex="-1" aria-hidden="true">Regrouper les onglets en haut</button>
            <p class="message-depot">Déposer ici pour afficher en dessous</p>
          </div>
          <div
            v-if="ongletGlisse"
            class="apercu-onglet"
            aria-hidden="true"
            :style="{ left: `${position.x + 12}px`, top: `${position.y + 12}px` }"
          >{{ outilsGauche[ongletGlisse].libelleLong }}</div>

          <!-- Déplacer le contenu existant conserve les saisies et les outils ouverts. -->
          <Teleport defer :to="cibleOutil('themes')">
            <PanneauThemesEntretien data-outil="themes" v-show="outilVisible('themes')" :lecture-seule-contenu="roContenu" />
          </Teleport>
          <Teleport defer :to="cibleOutil('locuteurs')">
            <PanneauLocuteursEntretien
              data-outil="locuteurs"
              v-show="outilVisible('locuteurs')"
              :actif="outilVisible('locuteurs')"
              :lecture-seule="roContenu"
              v-model:statistiques-ouvertes="statistiquesOuvertes"
              @naviguer-statistique="interventionStatistique = $event"
            />
          </Teleport>
          <Teleport defer :to="cibleOutil('commentaires')">
            <PanneauCommentairesEntretien data-outil="commentaires" v-show="outilVisible('commentaires')" :lecture-seule="roContenu" />
          </Teleport>
          <Teleport defer :to="cibleOutil('balises')">
            <PanneauBalisesEntretien data-outil="balises" v-show="outilVisible('balises')" :lecture-seule="roContenu" />
          </Teleport>
          <Teleport defer :to="cibleOutil('anon')">
            <PanneauAnonymisationEntretien
              data-outil="anon"
              v-show="outilVisible('anon')"
              :actif="outilVisible('anon')"
              :lecture-seule-contenu="roContenu"
              v-model:ajout-selection-actif="ajoutSelectionActif"
            />
          </Teleport>

          <!-- Réglage de la largeur du panneau, comme le séparateur de l'onglet Pseudonymisation. -->
          <div
            class="poignee-largeur"
            role="separator"
            aria-label="Largeur des panneaux de gauche"
            aria-orientation="vertical"
            tabindex="0"
            :aria-valuenow="largeurOutilsPersonnalisee ?? undefined"
            :aria-valuemin="largeurMinimaleOutils"
            @pointerdown="commencerRedimensionnementOutils"
            @pointermove="redimensionnerOutils"
            @pointerup="finirRedimensionnementOutils"
            @pointercancel="finirRedimensionnementOutils"
            @lostpointercapture="finirRedimensionnementOutils"
            @keydown="ajusterLargeurOutilsAuClavier"
          ></div>
        </div>

        <!-- Colonne DROITE : éditeur en audio ; en vidéo, zone média épinglée
             (lecteur + waveform EMPILÉS à gauche ‖ panneau vidéo à droite)
             puis éditeur pleine largeur dessous. -->
        <div class="colonne-droite" :class="classesColonneDroite" :style="styleTexte">
          <div ref="enteteEditeur" class="entete-editeur">
            <div v-if="estVideo" class="zone-media">
              <div class="tele">
                <LecteurAudio :empile="true" :afficher-locuteurs="afficherStatistiquesAudio" :intervention-active="interventionStatistique" />
                <!-- Ouvrir ou fermer la vidéo laisse toute la place disponible au lecteur. -->
                <button class="video-toggle" :title="videoVisible ? 'Masquer la vidéo' : 'Afficher la vidéo'" @click="toggleVideo">
                  {{ videoVisible ? '▾ Masquer la vidéo' : '▸ Afficher la vidéo' }}
                </button>
              </div>
              <VideoPanel v-show="videoVisible" />
            </div>
            <!-- Chaque bouton ouvre son contenu dans le volet de droite ;
                 un second clic sur le bouton actif referme le volet. -->
            <div class="outils-editeur" role="group" aria-label="Outils de l’entretien">
              <button
                class="ouvrir-recherche"
                data-onglet="recherche"
                :class="{ actif: voletNotesOuvert && ongletLateral === 'recherche' }"
                :aria-expanded="voletNotesOuvert && ongletLateral === 'recherche'"
                aria-controls="panneau-recherche-entretien"
                :title="roContenu ? 'Rechercher dans le texte (Ctrl+F)' : 'Rechercher et remplacer dans le texte (Ctrl+F)'"
                :aria-label="roContenu ? 'Rechercher dans le texte' : 'Rechercher et remplacer dans le texte'"
                @mousedown.prevent
                @click="cliquerVolet('recherche')"
              >
                <img :src="icoRecherche" alt="" draggable="false" />
              </button>
              <button
                v-for="id in outilsVoletAffiches"
                :key="id"
                class="bouton-volet"
                :data-onglet="id"
                :data-tour="outilsVolet[id].tour"
                :class="{ actif: voletNotesOuvert && ongletLateral === id }"
                :aria-expanded="voletNotesOuvert && ongletLateral === id"
                :aria-controls="outilsVolet[id].panneau"
                :title="outilsVolet[id].titre"
                @click="cliquerVolet(id)"
              >
                <img :src="outilsVolet[id].icone" alt="" draggable="false" />
                <span>{{ outilsVolet[id].libelle }}</span>
              </button>
              <!-- Réglages de l'écran : onglets de gauche et boutons de cette barre. -->
              <button
                class="bouton-reglages"
                data-onglet="onglets"
                data-tour="reglage-onglets"
                :class="{ actif: reglagesOuverts }"
                aria-haspopup="dialog"
                title="Réglages de l’affichage"
                aria-label="Réglages de l’affichage"
                @click="reglagesOuverts = true"
              >
                <img :src="icoReglages" alt="" draggable="false" />
              </button>
            </div>
          </div>
          <!-- Transcription automatique : son avancement occupe la place du texte attendu. -->
          <SuiviTranscriptionAuto
            v-if="ouvertId && transcriptionSuivie"
            :entretien-id="ouvertId"
            :titre="membership[ouvertId]?.titre ?? ''"
            emplacement="entretien"
            :sans-texte="texteVide"
          />
          <!-- Entretien avec un audio et sans texte : la transcription est proposée au milieu du cadre vide. -->
          <div v-if="transcriptionProposee" class="proposition-transcription">
            <button type="button" @click="ouvertId && demanderTranscription(ouvertId)">Transcrire automatiquement</button>
            <span>ou cliquez dans le cadre pour écrire le texte vous-même</span>
          </div>
          <EditorContent
            v-show="!(texteVerrouille && texteVide)"
            :editor="editor"
            class="cadre"
            :class="{ verrouille: texteVerrouille }"
            :inert="texteVerrouille"
            @keydown.capture="garderCurseurVisible"
            @wheel.passive="desactiverSuiviApresDefilement"
          />
        </div>

        <aside class="volet-notes" :class="{ ouvert: voletNotesOuvert }">
          <div
            class="poignee-volet"
            role="separator"
            aria-orientation="vertical"
            aria-label="Largeur du volet de droite"
            tabindex="0"
            title="Faites glisser pour régler la largeur"
            @pointerdown="commencerRedimensionnementNotes"
            @pointermove="redimensionnerNotes"
            @pointerup="finirRedimensionnementNotes"
            @pointercancel="finirRedimensionnementNotes"
            @keydown="ajusterLargeurNotesAuClavier"
          ></div>
          <div class="cadre-notes">
            <PanneauAffichageTexte v-if="!voletNotesOuvert" />
            <PanneauDonneesEntretien
              id="panneau-donnees-entretien"
              v-show="voletNotesOuvert && ongletLateral === 'donnees'"
              :lecture-seule="roEntretien"
            />
            <PanneauNotesEntretien
              id="panneau-notes-entretien"
              v-show="voletNotesOuvert && ongletLateral === 'notes'"
              :lecture-seule="roEntretien"
            />
            <template v-for="type in (['cas', 'recueils'] as const)" :key="type">
              <PanneauAssociationsEntretien
                v-if="voletNotesOuvert && ongletLateral === type"
                :id="outilsVolet[type].panneau"
                :type="type"
                :lecture-seule="roContenu"
              />
            </template>
            <!-- Recherche et remplacement : Entrée passe à l'occurrence suivante, Échap ferme.
                 Le remplacement est masqué quand l'entretien est en lecture seule. -->
            <section
              v-if="rechercheOuverte"
              id="panneau-recherche-entretien"
              class="panneau barre-recherche"
              aria-label="Recherche dans le texte"
            >
              <div class="corpus-tete">
                <h3>{{ roContenu ? 'Rechercher' : 'Rechercher et remplacer' }}</h3>
              </div>
              <div class="ligne-recherche">
                <input
                  id="champ-recherche"
                  v-model="rechercheTexte"
                  placeholder="Rechercher…"
                  @keydown.enter.prevent="naviguerRecherche(1)"
                  @keydown.escape="fermerRecherche"
                />
                <span class="compte">{{ compteRecherche }}</span>
                <button title="Occurrence précédente" :disabled="!occurrencesRecherche.length" @click="naviguerRecherche(-1)">‹</button>
                <button title="Occurrence suivante (Entrée)" :disabled="!occurrencesRecherche.length" @click="naviguerRecherche(1)">›</button>
              </div>
              <div v-if="!roContenu" class="ligne-remplacement">
                <input
                  v-model="remplacementTexte"
                  placeholder="Remplacer par…"
                  @keydown.enter.prevent="remplacerOccurrenceCourante"
                  @keydown.escape="fermerRecherche"
                />
                <button :disabled="!occurrencesRecherche.length || indexRecherche < 0" title="Remplacer l'occurrence courante" @click="remplacerOccurrenceCourante">Remplacer</button>
                <button :disabled="!occurrencesRecherche.length" title="Remplacer toutes les occurrences (une seule annulation Ctrl+Z)" @click="remplacerTout">Tout</button>
              </div>
            </section>
            <section
              v-if="journalOuvert"
              id="panneau-journal-entretien"
              ref="fenetreJournal"
              class="fenetre-journal"
              aria-label="Journal des actions de l’entretien"
              tabindex="-1"
              @keydown.escape.stop.prevent="fermerJournal"
            >
              <PanneauJournalEntretien :lecture-seule="roContenu" />
            </section>
            <!-- Croix commune : referme le volet, quel que soit son contenu. -->
            <button
              v-if="voletNotesOuvert"
              type="button"
              class="fermer-volet"
              :aria-label="libellesFermeture[ongletLateral]"
              :title="ongletLateral === 'recherche' || ongletLateral === 'journal' ? 'Fermer (Échap)' : 'Fermer'"
              @click="cliquerVolet(ongletLateral)"
            >✕</button>
          </div>
        </aside>
      </div>

      <ModaleReglagesEntretien :ouverte="reglagesOuverts" @fermer="fermerReglages" />

      <!-- Menu contextuel de l'éditeur (clic droit) : sections anon,
           codages couvrants (retrait sans resélectionner) et commentaires
           (créer / éditer). -->
      <MenuContexte
        v-if="menuContextuel"
        :x="menuContextuel.x"
        :y="menuContextuel.y"
        :anon="menuContextuel.anon"
        :codages="menuContextuel.codages"
        :commentaires="menuContextuel.commentaires"
        :peut-commenter="menuContextuel.peutCommenter"
        :peut-ajouter-cas="menuContextuel.peutAjouterCas"
        :peut-ajouter-recueil="menuContextuel.peutAjouterRecueil"
        :peut-copier="menuContextuel.peutCopier"
        @copier="copierSelectionMenu"
        @basculer-exception="basculerException(menuContextuel.anon!.id)"
        @basculer-anonymise="basculerAnonymise(menuContextuel.anon!.id)"
        @basculer-pseudo="basculerPseudoOccurrence(menuContextuel.anon!.id, $event)"
        @retirer-codage="retirerCodageMenu"
        @commenter="commenterDepuisMenu"
        @ajouter-cas="ouvrirCasDepuisSelection"
        @ajouter-recueil="ouvrirRecueilsDepuisSelection"
        @editer-commentaire="editerCommentaire"
        @fermer="fermerMenu"
      />

      <!-- Modale d'un commentaire (création/édition/suppression). -->
      <EditionCommentaire
        v-if="editionCommentaire"
        :id="editionCommentaire.id"
        :auteur-initial="editionCommentaire.auteur"
        :texte-initial="editionCommentaire.texte"
        @valider="validerCommentaire"
        @supprimer="supprimerCommentaire(editionCommentaire!.id!)"
        @fermer="fermerEditionCommentaire"
      />

      <!-- Temps d'un tour de parole (bouton ✎ du libellé du tour). -->
      <FenetreHorodatageTour
        v-if="tourHorodatage != null"
        :key="tourHorodatage"
        :pos-bloc="tourHorodatage"
        @fermer="fermerHorodatage"
      />

    </section>
</template>

<style scoped>
.grille-ent {
  display: grid;
  /* Largeur du volet de droite : il garde sa place sans outil ouvert, et le texte reste au centre. */
  --volet-notes-largeur: min(360px, 34vw);
  --volet-notes-largeur-ajustee: min(var(--volet-notes-largeur-personnalisee, var(--volet-notes-largeur)), 85vw);
  --panneaux-decalage: 1rem;
  /* Écart entre le lecteur et le haut des trois panneaux : les boutons posés sur le bord du transcript y respirent. */
  --ecart-haut-panneaux: 1.75rem;
  /* Largeur commune aux onglets et aux commandes du lecteur, qui restent ainsi alignés.
     Réglable via la poignée à droite du panneau (valeur personnalisée en pixels).
     Elle ne suit pas la largeur de la fenêtre et ne descend jamais sous 280px. */
  --largeur-outils: max(280px, var(--largeur-outils-personnalisee, 23.25rem));
  grid-template-columns: var(--largeur-outils) minmax(auto, 1fr) var(--volet-notes-largeur-ajustee);
  gap: var(--ecart-haut-panneaux) 1rem;
  align-items: start;
  grid-template-areas:
    'barre barre barre'
    'gauche droite volet';
  transition: grid-template-columns 220ms ease;
  /* Hauteur de la barre d'actions (ci-dessous), pour caler les colonnes. */
  --barre-h: 2.4rem;
}
.grille-ent.mode-audio {
  --barre-h: calc(3rem + var(--panneaux-decalage));
}
.grille-ent.sans-outils {
  --largeur-outils: 0px;
}
.grille-ent.redimensionnement-notes {
  transition: none;
}
.grille-ent.redimensionnement-outils {
  transition: none;
}
.grille-ent.redimensionnement-notes .colonne-droite {
  transition: none;
}
/* Sans lecteur ni statut, aucune barre supplémentaire n'est nécessaire. */
.grille-ent:not(:has(.barre .lecteur-audio, .barre .statut-session)) {
  --barre-h: 0px;
}
.grille-ent:not(:has(.barre .lecteur-audio, .barre .statut-session)) .barre {
  display: none;
}
.barre {
  grid-area: barre;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  /* Barre d'actions épinglée juste sous l'en-tête de l'appli (--entete-h est défini dans App.vue).
     Fond opaque pour masquer le contenu qui glisse. */
  position: sticky;
  top: var(--entete-h);
  z-index: 30;
  background: #fff;
  height: var(--barre-h);
  box-sizing: border-box;
}
/* L'en-tête s'épingle à la même hauteur que les panneaux voisins :
 *  le haut du transcript ne bouge donc pas pendant le défilement.
 *  Un cache blanc couvre l'écart au-dessus, pour que le texte n'y réapparaisse pas. */
.entete-editeur {
  position: sticky;
  top: calc(var(--entete-h) + var(--barre-h) + var(--ecart-haut-panneaux));
  z-index: 20;
  background: #fff;
}
.entete-editeur::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 100%;
  height: var(--ecart-haut-panneaux);
  background: #fff;
}
/* Les boutons sont à cheval sur le bord haut du transcript :
 *  la bande n'a que la hauteur de leur moitié basse, la moitié haute dépasse au-dessus du bord. */
.outils-editeur {
  --hauteur-bouton-outils: 2rem;
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 0.4rem;
  height: calc(var(--hauteur-bouton-outils) / 2);
  padding: 0 0.6rem;
  background: #fff;
  border: 1px solid #ddd;
  border-bottom: none;
  border-radius: 8px 8px 0 0;
}
.outils-editeur button {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.45rem;
  border: 1px solid #ddd;
  border-radius: 5px;
  background: #fff;
  cursor: pointer;
  font-size: 0.8rem;
}
.outils-editeur button:hover,
.outils-editeur button.actif {
  background: #e8f0fb;
}
.outils-editeur .ouvrir-recherche,
.outils-editeur .bouton-reglages,
.outils-editeur .bouton-volet {
  box-sizing: border-box;
  height: var(--hauteur-bouton-outils);
  margin-top: calc(var(--hauteur-bouton-outils) / -2);
  /* Au-dessus du cache blanc qui couvre l'écart sous le lecteur. */
  position: relative;
  z-index: 1;
  font-size: 14px;
  padding: 0 0.6rem;
}
.outils-editeur .bouton-reglages {
  margin-left: 0.4rem;
  padding: 0 0.45rem;
}
.outils-editeur img {
  display: block;
  width: 18px;
  height: 18px;
  object-fit: contain;
}
.mode-audio .barre {
  padding-top: var(--panneaux-decalage);
}
/* Statut de session (publication) dans la barre d'actions */
.statut-session {
  font-size: 0.8rem;
  white-space: nowrap;
  color: #555;
}
.statut-session.suspendue {
  white-space: normal;
  display: flex;
  align-items: center;
  gap: 0.6rem;
}
.statut-session.sale {
  color: #a05a00;
}
.statut-session.publie {
  color: #2e7d32;
}
.statut-session.divergence {
  color: #b3261e;
  max-width: 34rem;
  white-space: normal;
  line-height: 1.25;
}
.publier-maintenant {
  padding: 0.3rem 0.8rem;
  border: 1px solid #2e7d32;
  color: #2e7d32;
  background: #fff;
  border-radius: 5px;
  cursor: pointer;
}
.publier-maintenant:hover {
  background: #edf7ee;
}
/* Hôte <EditorContent> (le contenteditable ProseMirror est stylé dans editeur.css). */
.cadre {
  /* Une carte de commentaire posée en fin de texte agrandit le cadre au lieu d'en sortir. */
  display: flow-root;
  border: 1px solid #ddd;
  border-top: none;
  border-radius: 0 0 8px 8px;
  padding: 0.8rem 1rem;
  background: #fff;
}
.cadre.verrouille {
  opacity: 0.55;
}
/* La proposition flotte au-dessus du cadre vide, sans le décaler ni gêner le clic pour écrire. */
.proposition-transcription {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6rem;
  height: 0;
  color: #666675;
  font-size: 0.85rem;
  text-align: center;
  pointer-events: none;
}
.proposition-transcription button {
  flex: none;
  margin-top: 8rem;
  padding: 0.5rem 1.1rem;
  border: 1px solid #1565c0;
  border-radius: 6px;
  background: #2e73d8;
  color: #fff;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  pointer-events: auto;
}
.proposition-transcription button:hover {
  background: #1f63c6;
}
/* Colonne de gauche collante : onglets + panneau, reste visible ; au-delà d'un écran, elle défile en interne.
   Ses points d'épinglage tiennent compte des deux barres épinglées du dessus (en-tête app + barre d'actions).
   La hauteur max est RÉDUITE du même décalage que `top` :
   sinon une liste longue (beaucoup de thèmes) déborderait sous le bord bas de la fenêtre,
   et les derniers thèmes resteraient inaccessibles tant que le texte n'a pas défilé (la colonne collante repart vers le haut). */
.colonne-gauche {
  grid-area: gauche;
  /* Les libellés d'onglets s'adaptent à la largeur de cette colonne (voir plus bas). */
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  position: sticky;
  top: calc(var(--entete-h) + var(--barre-h) + var(--ecart-haut-panneaux));
  /* Le panneau reste entièrement visible entre la barre fixe et le bas de la fenêtre,
     avec une marge inférieure d'un rem. */
  max-height: calc(100vh - var(--entete-h) - var(--barre-h) - var(--ecart-haut-panneaux) - 1rem);
}
/* Deux zones : chacune prend la hauteur de son contenu, et la place se partage à égalité
   seulement quand les deux débordent. Une zone courte laisse ainsi le reste à l'autre. */
.colonne-gauche.partagee {
  height: calc(100vh - var(--entete-h) - var(--barre-h) - var(--ecart-haut-panneaux) - 1rem);
}
.colonne-gauche.partagee > .groupe-outils {
  flex: 1 1 0;
  max-height: max-content;
}
/* Poignée invisible, logée dans l'écart entre les deux zones (marges négatives : elle ne prend pas de place) ;
   elle déborde de quelques pixels sur les cadres pour être facile à saisir. Un trait n'apparaît qu'au clavier. */
.separation-outils {
  position: relative;
  z-index: 3;
  flex: 0 0 14px;
  margin: -11px 0;
  cursor: ns-resize;
  touch-action: none;
}
.separation-outils:focus-visible {
  outline: none;
}
.separation-outils:focus-visible::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 6px;
  height: 2px;
  border-radius: 1px;
  background: #1565c0;
}
/* Le cadre du panneau entoure la zone qui défile : son bas reste visible, seul le contenu défile. */
.groupe-outils:not(.seul) > .defilement-superpose {
  border: 1px solid #ddd;
  border-radius: 0 8px 8px 8px;
  background: #fafafe;
}
.groupe-outils :deep(.panneau) {
  border: none;
  background: transparent;
}
.groupe-outils.seul {
  gap: 0;
  border: 1px solid #ddd;
  border-radius: 8px;
  background: #fafafe;
}
.titre-zone {
  margin: 0;
  padding: 0.75rem 0.75rem 0;
}
.titre-zone button {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 0.95rem;
  font-weight: 700;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.groupe-outils[data-zone='haut'] .titre-zone button {
  cursor: default;
}
.titre-zone .ico-onglet {
  width: 20px;
  height: 20px;
  opacity: 1;
}
.groupe-outils {
  display: flex;
  flex-direction: column;
  flex: 0 1 auto;
  gap: 0.5rem;
  min-height: 0;
  border-radius: 6px;
}
.contenus-outils {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.partagee .groupe-outils > .defilement-superpose {
  flex: 1;
}
.partagee .groupe-outils :deep(.zone-defilement) {
  flex: 1;
}
.colonne-gauche .onglets button {
  touch-action: none;
  user-select: none;
}
.glissement-onglet {
  user-select: none;
}
/* Silhouette : même bordure que le panneau, pour occuper sa place ;
   l'épaisseur du tireté vient d'une ombre, qui ne compte pas dans la mise en page. */
.groupe-outils.zone-depot-bas {
  position: relative;
  border: 1px dashed #7aa4df;
  box-shadow: inset 0 0 0 1px #7aa4df;
  background: #edf4ff;
}
.zone-depot-bas > :not(.message-depot) {
  opacity: 0.35;
  pointer-events: none;
}
.message-depot {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0.5rem;
  color: #15559e;
  font-size: 0.8rem;
  text-align: center;
  pointer-events: none;
}
.depot-actif {
  outline: 2px solid #1565c0;
  background-color: #edf4ff;
}
.apercu-onglet {
  position: fixed;
  z-index: 100;
  pointer-events: none;
  padding: 0.4rem 0.7rem;
  border: 1px solid #7aa4df;
  border-radius: 6px;
  background: white;
  box-shadow: 0 3px 12px #0002;
  color: #1565c0;
  font-size: 0.8rem;
}
.regrouper-outils {
  flex: none;
  align-self: flex-end;
  border: none;
  background: none;
  padding: 0.2rem;
  color: #666;
  font: inherit;
  font-size: 0.7rem;
  cursor: pointer;
}
.regrouper-outils:hover {
  color: #1565c0;
  text-decoration: underline;
}
/* Sans consigne de parcours, son emplacement n'ajoute pas d'espace au-dessus du panneau. */
[data-tour="ancre-guide-pp"]:empty {
  display: none;
}
/* Colonne de droite : l'éditeur de transcription et, en vidéo, la zone média. */
/* Poignée de réglage de la largeur du panneau de gauche, posée dans la gouttière
   entre les colonnes ; invisible au repos, visible au survol et au clavier. */
.poignee-largeur {
  position: absolute;
  top: 0;
  bottom: 0;
  right: -0.55rem;
  width: 0.7rem;
  cursor: col-resize;
  touch-action: none;
  border-radius: 5px;
  z-index: 40;
}
.poignee-largeur:hover,
.poignee-largeur:focus-visible {
  background: #e8edf5;
}
.poignee-largeur:focus {
  outline: 2px solid #1565c0;
  outline-offset: -2px;
}
.colonne-droite {
  grid-area: droite;
  display: flex;
  flex-direction: column;
  /* Jamais plus étroit que sa barre de boutons (mesurée au montage). */
  min-width: var(--largeur-min-transcript, 0px);
  /* Le transcript s'étend dans les gouttières de la grille,
     pour ne laisser que cet écart avec les panneaux voisins. */
  --ecart-panneaux: 0.5rem;
  margin-left: calc(var(--ecart-panneaux) - var(--panneaux-decalage));
  margin-right: calc(var(--ecart-panneaux) - var(--panneaux-decalage));
  transition: margin-right 220ms ease;
  /* En fin de défilement, le bas du transcript laisse la même marge que les panneaux voisins. */
  margin-bottom: 1rem;
}
.volet-notes {
  grid-area: volet;
  display: flex;
  align-items: stretch;
  align-self: start;
  min-width: 0;
  position: sticky;
  z-index: 22;
  top: calc(var(--entete-h) + var(--barre-h) + var(--ecart-haut-panneaux));
  height: calc(100vh - var(--entete-h) - var(--barre-h) - var(--ecart-haut-panneaux) - 1rem);
  max-height: calc(100vh - var(--entete-h) - var(--barre-h) - var(--ecart-haut-panneaux) - 1rem);
  box-sizing: border-box;
}
/* Fenêtre étroite : le volet ne prend sa place que pour afficher un outil. */
@media (max-width: 1100px) {
  .grille-ent:not(.notes-ouvert) {
    grid-template-columns: var(--largeur-outils) minmax(auto, 1fr) 0px;
  }
  .grille-ent:not(.notes-ouvert) .colonne-droite {
    margin-right: calc(-1 * var(--panneaux-decalage));
  }
  .volet-notes:not(.ouvert) {
    visibility: hidden;
  }
}
/* Le contenu garde sa largeur pendant l'ouverture : le volet le dévoile sans le recomposer. */
.cadre-notes {
  position: absolute;
  inset: 0;
  overflow: clip;
}
.cadre-notes > .panneau,
.cadre-notes > .fenetre-journal {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: max(240px, var(--volet-notes-largeur-ajustee));
  box-sizing: border-box;
  border-radius: 8px;
  overflow-y: auto;
}
/* Poignée de réglage de la largeur, posée dans l'écart entre le texte et le volet. */
.poignee-volet {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -0.5rem;
  width: 0.5rem;
  cursor: col-resize;
  touch-action: none;
  border-radius: 5px;
  z-index: 25;
}
.poignee-volet:hover,
.poignee-volet:focus-visible {
  background: #e8edf5;
}
.poignee-volet:focus {
  outline: 2px solid #1565c0;
  outline-offset: -2px;
}
.lecteur-barre {
  flex: 1 1 0;
  height: 100%;
  min-width: min-content;
}
.lecteur-barre :deep(.lecteur-audio) {
  height: 100%;
  box-sizing: border-box;
  margin-bottom: 0;
  gap: 0.5rem;
}
/* Le filet des commandes tombe sur le bord droit des onglets (bordure et marge du lecteur déduites). */
.lecteur-barre :deep(.commandes) {
  box-sizing: border-box;
  min-width: calc(var(--largeur-outils) - 0.6rem - 1px);
}
/* Zone média du MODE VIDÉO : lecteur+waveform empilés à gauche ‖ panneau vidéo à droite.
   Collante comme le lecteur audio. Les deux colonnes SE PARTAGENT la largeur :
   le lecteur (flex 1 1) prend ce que la vidéo ne prend pas, et quand on réduit la vidéo,
   la place libérée revient à la barre de son (jamais tronquée). */
.zone-media {
  display: flex;
  align-items: flex-start;
  gap: 0.8rem;
  /* Respire au-dessus de l'éditeur (le bouton vidéo n'est pas collé au cadre). */
  padding-bottom: 0.75rem;
}
.tele {
  flex: 1 1 auto;
  min-width: 260px; /* garde au lecteur une largeur confortable, la vidéo se réduit */
}
/* Bouton ouvrir/fermer la vue vidéo, sous la waveform — aligné à gauche, sobre. */
.video-toggle {
  align-self: flex-start;
  border: 1px solid #dce4ef;
  border-radius: 5px;
  background: #fafdff;
  color: #555;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: ew-resize;
  touch-action: none;
  user-select: none;
  padding: 0.2rem 0.6rem;
  margin-top: 0.1rem;
}
.video-toggle:hover {
  border-color: #2e73d8;
  color: #1565c0;
}
.onglets {
  display: flex;
  flex: none;
  gap: 0.25rem;
}
.onglets button {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.28rem;
  border: 1px solid #ddd;
  border-bottom: none;
  border-radius: 6px 6px 0 0;
  background: #f0f0f5;
  padding: 0.3rem 0.1rem;
  font-size: 0.78rem;
  cursor: pointer;
}
.colonne-gauche .onglets button {
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.5rem 0.1rem;
}
.onglets button span {
  font-size: 14px;
  font-weight: 400;
}
/* Moins de quatre onglets dans un étage : icône et libellé sur une même ligne, pour gagner de la hauteur ;
   à trois onglets, seulement si la colonne laisse assez de largeur à chaque libellé. */
.colonne-gauche .onglets.en-ligne.deux button {
  flex-direction: row;
  gap: 0.4rem;
  padding: 0.45rem 0.3rem;
}
@container (min-width: 330px) {
  .colonne-gauche .onglets.en-ligne button {
    flex-direction: row;
    gap: 0.4rem;
    padding: 0.45rem 0.3rem;
  }
}
/* Libellé court par défaut ; le libellé complet s'affiche quand chaque onglet a la place.
   Seuls les onglets de la colonne gauche sont concernés (le panneau de droite garde ses libellés). */
.colonne-gauche .onglets .libelle-long {
  display: none;
}
@container (min-width: 480px) {
  .colonne-gauche .onglets .libelle-long {
    display: inline;
  }
  .colonne-gauche .onglets .libelle-court {
    display: none;
  }
}
.onglets button.actif {
  background: #fff;
  font-weight: 600;
  color: #1565c0;
}
/* Icônes des onglets (glyphes noirs), adoucies sur l'onglet inactif.
   Plus grandes dans la barre gauche (20px).
   L'onglet Anonymisation est un cran plus grand (23px). */
.ico-onglet {
  object-fit: contain;
  opacity: 0.55;
  flex: none;
}
.onglets .ico-onglet {
  width: 20px;
  height: 20px;
}
.onglets button[data-onglet="anon"] .ico-onglet {
  width: 23px;
  height: 23px;
}
.onglets button.actif .ico-onglet {
  opacity: 1;
}
/* --- Onglet Thématique : clic = coder --- */
.barre-aide {
  flex: 1;
  font-size: 0.72rem;
  color: #999;
  align-self: center;
}

.confirmation-reprise {
  max-width: 28rem;
  padding: 1.3rem;
  border: none;
  border-radius: 10px;
  font-size: 0.95rem;
  line-height: 1.45;
}
.confirmation-reprise::backdrop { background: rgb(0 0 0 / 35%); }

/* Corpus distant — bandeau de lecture seule au-dessus de la grille. */
.banniere-ro {
  background: #fff8e6;
  color: #8a6d1a;
  border: 1px solid #ecd9a0;
  border-radius: 8px;
  padding: 0.45rem 0.7rem;
  font-size: 0.8rem;
  margin-bottom: 0.5rem;
}

/* --- Recherche/remplacement (Ctrl+F) et journal, affichés dans le volet de droite. */
.barre-recherche {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.fenetre-journal {
  border: 1px solid #ddd;
  background: #fafafe;
}
.fenetre-journal > .panneau {
  border: none;
}
/* Les titres laissent la place à la croix de fermeture du volet. */
.cadre-notes :deep(.corpus-tete) {
  padding-right: 2rem;
}
.fermer-volet {
  position: absolute;
  z-index: 1;
  top: 0.5rem;
  right: 0.5rem;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: #fff;
  cursor: pointer;
  padding: 0.15rem 0.45rem;
}
.ligne-recherche,
.ligne-remplacement {
  display: flex;
  align-items: center;
  gap: 0.3rem;
}
.barre-recherche input {
  flex: 1;
  min-width: 0;
  border: 1px solid #ccc;
  border-radius: 4px;
  padding: 0.2rem 0.4rem;
  font-size: 0.85rem;
}
.barre-recherche .compte {
  min-width: 2.6rem;
  text-align: center;
  font-size: 0.75rem;
  color: #666;
  white-space: nowrap;
}
.barre-recherche button {
  border: 1px solid #ccc;
  border-radius: 4px;
  background: #fff;
  cursor: pointer;
  padding: 0.15rem 0.45rem;
  font-size: 0.8rem;
}
.barre-recherche button:hover:not(:disabled) {
  background: #eef4ff;
}
.barre-recherche button:disabled {
  opacity: 0.4;
  cursor: default;
}
@media (max-width: 1000px) {
  .grille-ent {
    --volet-notes-largeur: min(320px, 34vw);
  }
}
@media (prefers-reduced-motion: reduce) {
  .grille-ent {
    transition: none;
  }
  .colonne-droite {
    transition: none;
  }
}
</style>
