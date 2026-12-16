import { computed, ref } from 'vue'
import icoJournal from '../../assets/icones/journal.png'
import icoNotes from '../../assets/icones/notes.png'
import icoDonnees from '../../assets/icones/tableau.svg'
import icoThemes from '../../assets/icones/themes.png'
import icoCommentaires from '../../assets/icones/commentaires.svg'
import icoLocuteurs from '../../assets/icones/locuteurs.png'
import icoAnon from '../../assets/icones/anon.png'
import icoBalises from '../../assets/icones/balises.svg'
import icoCas from '../../assets/icones/cas.svg'
import icoRecueils from '../../assets/icones/recueils.svg'

/** Outils proposés à gauche du texte de l'entretien. */
export type OngletEntretien = 'locuteurs' | 'anon' | 'themes' | 'commentaires' | 'balises'

/** Tout ce que l'écran d'entretien peut afficher : les onglets de gauche et les outils du volet de droite. */
export type OngletDroite = OngletEntretien | OutilVolet

export interface DescriptionOnglet {
  /** Forme longue quand la colonne a la place, courte sinon. */
  libelleLong: string
  libelleCourt: string
  titre: string
  /** Rôle de l'outil, affiché dans le choix des onglets. */
  description: string
  icone: string
  /** Repère utilisé par le guidage pas à pas. */
  tour?: string
}

/** Tous les outils disponibles, dans leur ordre d'affichage. */
export const CATALOGUE_ONGLETS: Record<OngletEntretien, DescriptionOnglet> = {
  locuteurs: {
    libelleLong: 'Locuteurs', libelleCourt: 'Locuteurs', titre: 'Locuteurs',
    description: 'Qui parle, et la répartition de la parole.', icone: icoLocuteurs, tour: 'onglet-locuteurs',
  },
  anon: {
    libelleLong: 'Pseudonymisation', libelleCourt: 'Pseudo.', titre: 'Pseudonymisation du texte',
    description: 'Remplacer les noms par des pseudonymes.', icone: icoAnon,
  },
  themes: {
    libelleLong: 'Thématiques', libelleCourt: 'Thèmes', titre: 'Thématiques',
    description: 'Coder des passages par thème.', icone: icoThemes, tour: 'onglet-themes',
  },
  commentaires: {
    libelleLong: 'Commentaires', libelleCourt: 'Comment.', titre: 'Commentaires',
    description: 'Les commentaires posés sur le texte.', icone: icoCommentaires,
  },
  balises: {
    libelleLong: 'Balises', libelleCourt: 'Balises', titre: 'Balises',
    description: 'Insérer [rire], [inaudible]… dans le texte.', icone: icoBalises,
  },
}

export const ORDRE_ONGLETS = Object.keys(CATALOGUE_ONGLETS) as OngletEntretien[]

/** Onglets affichés tant que l'utilisateur n'a rien choisi ;
 *  les outils ajoutés plus tard au catalogue n'y entrent pas d'office. */
export const ONGLETS_PAR_DEFAUT: readonly OngletEntretien[] = ['locuteurs', 'anon', 'themes', 'commentaires']

/** Nombre d'onglets d'une zone ; au-delà, les onglets suivants passent dans la zone du bas. */
export const ONGLETS_PAR_ZONE = 4

/** Nettoie un choix : onglets inconnus et doublons écartés, ordre de l'utilisateur conservé.
 *  Aucun onglet est un choix valable ; un choix illisible redonne les onglets par défaut. */
export function normaliserOnglets(choix: unknown): OngletEntretien[] {
  if (!Array.isArray(choix)) return [...ONGLETS_PAR_DEFAUT]
  const retenus = choix.filter((id, rang): id is OngletEntretien =>
    ORDRE_ONGLETS.includes(id) && choix.indexOf(id) === rang)
  if (choix.length > 0 && retenus.length === 0) return [...ONGLETS_PAR_DEFAUT]
  return retenus
}

// Préférence propre à ce poste, comme la largeur des panneaux.
const CLE_ONGLETS = 'sonalpi.entretien.onglets'

function lireOnglets(): OngletEntretien[] {
  try {
    const brut = localStorage.getItem(CLE_ONGLETS)
    return normaliserOnglets(brut === null ? undefined : JSON.parse(brut))
  } catch {
    return [...ONGLETS_PAR_DEFAUT]
  }
}

/** Onglets affichés, dans l'ordre choisi ; partagés entre l'écran d'entretien et le volet de réglage. */
export const ongletsAffiches = ref<OngletEntretien[]>(lireOnglets())

/** Demande d'ouverture du volet de réglage (menu Entretiens) ; l'écran d'entretien la prend en charge. */
export const choixOngletsDemande = ref(false)

export function ouvrirChoixOnglets(): void {
  choixOngletsDemande.value = true
}

function appliquer(choix: readonly OngletEntretien[]): void {
  ongletsAffiches.value = normaliserOnglets(choix)
  try {
    localStorage.setItem(CLE_ONGLETS, JSON.stringify(ongletsAffiches.value))
  } catch { /* Stockage facultatif. */ }
}

/** Affiche ou masque un onglet ; un onglet ajouté se place en dernier. */
export function basculerOnglet(id: OngletEntretien): void {
  const actuels = ongletsAffiches.value
  appliquer(actuels.includes(id) ? actuels.filter((onglet) => onglet !== id) : [...actuels, id])
}

/** Fait monter (-1) ou descendre (1) un onglet affiché. */
export function deplacerOngletAffiche(id: OngletEntretien, sens: -1 | 1): void {
  const choix = [...ongletsAffiches.value]
  const de = choix.indexOf(id)
  const vers = de + sens
  if (de < 0 || vers < 0 || vers >= choix.length) return
  ;[choix[de], choix[vers]] = [choix[vers], choix[de]]
  appliquer(choix)
}

export function reinitialiserOnglets(): void {
  appliquer(ONGLETS_PAR_DEFAUT)
}

/** Outils ouverts dans le volet de droite, depuis les boutons au-dessus du texte. */
export type OutilVolet = 'journal' | 'notes' | 'donnees' | 'cas' | 'recueils'

export interface DescriptionOutilVolet {
  libelle: string
  titre: string
  description: string
  icone: string
  /** Identifiant du panneau ouvert par le bouton. */
  panneau: string
  /** Repère utilisé par le guidage pas à pas. */
  tour?: string
}

/** Tous les outils du volet de droite, dans leur ordre d'affichage. */
export const CATALOGUE_OUTILS_VOLET: Record<OutilVolet, DescriptionOutilVolet> = {
  journal: {
    libelle: 'Journal', titre: 'Journal des actions',
    description: 'Ce qui a été fait dans l’entretien, et par qui.',
    icone: icoJournal, panneau: 'panneau-journal-entretien',
  },
  notes: {
    libelle: 'Notes', titre: 'Notes',
    description: 'Vos remarques sur l’entretien.',
    icone: icoNotes, panneau: 'panneau-notes-entretien', tour: 'onglet-notes',
  },
  donnees: {
    libelle: 'Données', titre: 'Données',
    description: 'Les informations qui décrivent l’entretien.',
    icone: icoDonnees, panneau: 'panneau-donnees-entretien', tour: 'onglet-donnees',
  },
  cas: {
    libelle: 'Cas', titre: 'Cas',
    description: 'Les cas qui reprennent des passages de l’entretien.',
    icone: icoCas, panneau: 'panneau-cas-entretien',
  },
  recueils: {
    libelle: 'Recueils', titre: 'Recueils',
    description: 'Les recueils qui citent des passages de l’entretien.',
    icone: icoRecueils, panneau: 'panneau-recueils-entretien',
  },
}

export const ORDRE_OUTILS_VOLET = Object.keys(CATALOGUE_OUTILS_VOLET) as OutilVolet[]

/** Boutons affichés tant que l'utilisateur n'a rien choisi ; les autres s'ajoutent dans les réglages. */
export const OUTILS_VOLET_PAR_DEFAUT: readonly OutilVolet[] = ['journal', 'notes', 'donnees']

/** Au-delà, la barre de boutons prendrait trop de place au-dessus du texte. */
export const OUTILS_VOLET_MAX = 3

/** Nettoie un choix : boutons inconnus écartés, ordre du catalogue, trois boutons au plus. */
export function normaliserOutilsVolet(choix: unknown): OutilVolet[] {
  if (!Array.isArray(choix)) return [...OUTILS_VOLET_PAR_DEFAUT]
  return ORDRE_OUTILS_VOLET.filter((id) => choix.includes(id)).slice(0, OUTILS_VOLET_MAX)
}

// Boutons affichés : préférence propre à ce poste.
const CLE_OUTILS_VOLET = 'sonalpi.entretien.outilsVolet'
// Ancien réglage, qui retenait les boutons masqués : il est repris tant qu'aucun choix plus récent n'existe.
const CLE_OUTILS_VOLET_MASQUES = 'sonalpi.entretien.outilsVoletMasques'

export function lireOutilsVolet(): OutilVolet[] {
  try {
    const choix = localStorage.getItem(CLE_OUTILS_VOLET)
    if (choix !== null) return normaliserOutilsVolet(JSON.parse(choix))
    const masques = JSON.parse(localStorage.getItem(CLE_OUTILS_VOLET_MASQUES) ?? '[]')
    return OUTILS_VOLET_PAR_DEFAUT.filter((id) => !Array.isArray(masques) || !masques.includes(id))
  } catch {
    return [...OUTILS_VOLET_PAR_DEFAUT]
  }
}

/** Boutons à afficher au-dessus du texte, dans l'ordre fixe du catalogue. */
export const outilsVoletAffiches = ref<OutilVolet[]>(lireOutilsVolet())

/** Il faut masquer un bouton avant d'en ajouter un autre. */
export const outilsVoletComplets = computed(() => outilsVoletAffiches.value.length >= OUTILS_VOLET_MAX)

/** Affiche ou masque un bouton ; sans place libre, la demande d'ajout est ignorée. */
export function afficherOutilVolet(id: OutilVolet, affiche: boolean): void {
  const autres = outilsVoletAffiches.value.filter((autre) => autre !== id)
  if (affiche && autres.length >= OUTILS_VOLET_MAX) return
  outilsVoletAffiches.value = normaliserOutilsVolet(affiche ? [...autres, id] : autres)
  try {
    localStorage.setItem(CLE_OUTILS_VOLET, JSON.stringify(outilsVoletAffiches.value))
  } catch { /* Stockage facultatif. */ }
}

/** Élément que le guidage met en avant : le bouton de l'outil, ou les réglages s'il est masqué. */
export const cibleOutilVolet = (id: 'notes' | 'donnees'): string =>
  `[data-tour="${outilsVoletAffiches.value.includes(id) ? `onglet-${id}` : 'reglage-onglets'}"]`

/** Début de consigne du guidage, selon que le bouton de l'outil est affiché ou non. */
export const consigneOutilVolet = (id: 'notes' | 'donnees'): string => {
  const { libelle } = CATALOGUE_OUTILS_VOLET[id]
  return outilsVoletAffiches.value.includes(id)
    ? `Ouvrez l’onglet ${libelle}`
    : `Affichez le bouton ${libelle} depuis « Réglages de l’affichage » (en haut à droite du texte), puis ouvrez-le`
}

// Encart du tour de parole courant (locuteur et temps), affiché au-dessus des onglets.
const CLE_BARRE_TOUR = 'sonalpi.entretien.barreTour'

function lireBarreTour(): boolean {
  try {
    return localStorage.getItem(CLE_BARRE_TOUR) !== 'false'
  } catch {
    return true
  }
}

export const barreTourAffichee = ref(lireBarreTour())

export function afficherBarreTour(affichee: boolean): void {
  barreTourAffichee.value = affichee
  try {
    localStorage.setItem(CLE_BARRE_TOUR, String(affichee))
  } catch { /* Stockage facultatif. */ }
}
