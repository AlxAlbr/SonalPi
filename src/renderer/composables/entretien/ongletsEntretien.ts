import { ref } from 'vue'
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
export type DestinationOnglet = OngletEntretien | OutilVolet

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
function normaliser<T extends string>(choix: unknown, ids: T[], defaut: readonly T[]): T[] {
  if (!Array.isArray(choix)) return [...defaut]
  const retenus = choix.filter((id, rang): id is T => ids.includes(id) && choix.indexOf(id) === rang)
  return choix.length && !retenus.length ? [...defaut] : retenus
}

export function normaliserOnglets(choix: unknown): OngletEntretien[] {
  return normaliser(choix, ORDRE_ONGLETS, ONGLETS_PAR_DEFAUT)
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
  deplacer(ongletsAffiches.value, id, sens, appliquer)
}

function deplacer<T>(ids: T[], id: T, sens: -1 | 1, enregistrer: (choix: T[]) => void): void {
  const choix = [...ids]
  const de = choix.indexOf(id)
  const vers = de + sens
  if (de < 0 || vers < 0 || vers >= choix.length) return
  ;[choix[de], choix[vers]] = [choix[vers], choix[de]]
  enregistrer(choix)
}

export function reinitialiserOnglets(): void {
  appliquer(ONGLETS_PAR_DEFAUT)
}

/** Onglets à droite du texte. */
export type OutilVolet = 'journal' | 'notes' | 'donnees' | 'cas' | 'recueils'

export interface DescriptionOutilVolet extends DescriptionOnglet {
  panneau: string
}

/** Tous les outils du volet de droite, dans leur ordre d'affichage. */
export const CATALOGUE_OUTILS_VOLET: Record<OutilVolet, DescriptionOutilVolet> = {
  journal: {
    libelleLong: 'Journal', libelleCourt: 'Journal', titre: 'Journal des actions',
    description: 'Ce qui a été fait dans l’entretien, et par qui.',
    icone: icoJournal, panneau: 'panneau-journal-entretien', tour: 'onglet-journal',
  },
  notes: {
    libelleLong: 'Notes', libelleCourt: 'Notes', titre: 'Notes',
    description: 'Vos remarques sur l’entretien.',
    icone: icoNotes, panneau: 'panneau-notes-entretien', tour: 'onglet-notes',
  },
  donnees: {
    libelleLong: 'Données', libelleCourt: 'Données', titre: 'Données',
    description: 'Les informations qui décrivent l’entretien.',
    icone: icoDonnees, panneau: 'panneau-donnees-entretien', tour: 'onglet-donnees',
  },
  cas: {
    libelleLong: 'Cas', libelleCourt: 'Cas', titre: 'Cas',
    description: 'Les cas qui reprennent des passages de l’entretien.',
    icone: icoCas, panneau: 'panneau-cas-entretien', tour: 'onglet-cas',
  },
  recueils: {
    libelleLong: 'Recueils', libelleCourt: 'Recueils', titre: 'Recueils',
    description: 'Les recueils qui citent des passages de l’entretien.',
    icone: icoRecueils, panneau: 'panneau-recueils-entretien', tour: 'onglet-recueils',
  },
}

export const ORDRE_OUTILS_VOLET = Object.keys(CATALOGUE_OUTILS_VOLET) as OutilVolet[]

export const OUTILS_VOLET_PAR_DEFAUT: readonly OutilVolet[] = ['notes', 'donnees', 'recueils', 'journal']

export function normaliserOutilsVolet(choix: unknown): OutilVolet[] {
  return normaliser(choix, ORDRE_OUTILS_VOLET, OUTILS_VOLET_PAR_DEFAUT)
}

const CLE_OUTILS_VOLET = 'sonalpi.entretien.ongletsDroite'

export function lireOutilsVolet(): OutilVolet[] {
  try {
    const choix = localStorage.getItem(CLE_OUTILS_VOLET) ?? localStorage.getItem('sonalpi.entretien.outilsVolet')
    if (choix !== null) return normaliserOutilsVolet(JSON.parse(choix))
    // Les premiers réglages ne retenaient que les boutons masqués parmi les trois d'origine.
    const masques = JSON.parse(localStorage.getItem('sonalpi.entretien.outilsVoletMasques') ?? 'null')
    const anciens: OutilVolet[] = ['journal', 'notes', 'donnees']
    return Array.isArray(masques) ? anciens.filter(id => !masques.includes(id)) : [...OUTILS_VOLET_PAR_DEFAUT]
  } catch {
    return [...OUTILS_VOLET_PAR_DEFAUT]
  }
}

export const outilsVoletAffiches = ref(lireOutilsVolet())

function appliquerVolet(choix: readonly OutilVolet[]): void {
  outilsVoletAffiches.value = normaliserOutilsVolet(choix)
  try {
    localStorage.setItem(CLE_OUTILS_VOLET, JSON.stringify(outilsVoletAffiches.value))
  } catch { /* Stockage facultatif. */ }
}

export function basculerOutilVolet(id: OutilVolet): void {
  const ids = outilsVoletAffiches.value
  appliquerVolet(ids.includes(id) ? ids.filter(autre => autre !== id) : [...ids, id])
}

export function deplacerOutilVolet(id: OutilVolet, sens: -1 | 1): void {
  deplacer(outilsVoletAffiches.value, id, sens, appliquerVolet)
}

export function reinitialiserOutilsVolet(): void {
  appliquerVolet(OUTILS_VOLET_PAR_DEFAUT)
}

/** Le guide montre l'onglet ou les réglages si celui-ci est masqué. */
export const cibleOutilVolet = (id: 'notes' | 'donnees'): string =>
  `[data-tour="${outilsVoletAffiches.value.includes(id) ? `onglet-${id}` : 'reglage-onglets'}"]`

export const consigneOutilVolet = (id: 'notes' | 'donnees'): string => {
  const { libelleLong: libelle } = CATALOGUE_OUTILS_VOLET[id]
  return outilsVoletAffiches.value.includes(id)
    ? `Ouvrez l’onglet ${libelle}`
    : `Affichez l’onglet ${libelle} depuis « Réglages de l’affichage » (en haut à droite du texte), puis ouvrez-le`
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
