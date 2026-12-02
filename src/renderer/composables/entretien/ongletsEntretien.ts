import { ref } from 'vue'
import icoThemes from '../../assets/icones/themes.png'
import icoCommentaires from '../../assets/icones/commentaires.svg'
import icoLocuteurs from '../../assets/icones/locuteurs.png'
import icoAnon from '../../assets/icones/anon.png'
import icoBalises from '../../assets/icones/balises.svg'

/** Outils proposés à gauche du texte de l'entretien. */
export type OngletEntretien = 'locuteurs' | 'anon' | 'themes' | 'commentaires' | 'balises'

/** Tout ce que l'écran d'entretien peut afficher : les onglets de gauche et les outils du volet de droite. */
export type OngletDroite = OngletEntretien | 'donnees' | 'journal' | 'notes'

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

export const MIN_ONGLETS = 2
export const MAX_ONGLETS = 4

/** Nettoie un choix : onglets inconnus et doublons écartés, ordre de l'utilisateur conservé ;
 *  un choix illisible ou hors des limites redonne les onglets par défaut. */
export function normaliserOnglets(choix: unknown): OngletEntretien[] {
  if (!Array.isArray(choix)) return [...ONGLETS_PAR_DEFAUT]
  const retenus = choix.filter((id, rang): id is OngletEntretien =>
    ORDRE_ONGLETS.includes(id) && choix.indexOf(id) === rang)
  if (retenus.length < MIN_ONGLETS || retenus.length > MAX_ONGLETS) return [...ONGLETS_PAR_DEFAUT]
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

/** Affiche ou masque un onglet, dans la limite de 2 à 4 onglets ; un onglet ajouté se place en dernier. */
export function basculerOnglet(id: OngletEntretien): void {
  const actuels = ongletsAffiches.value
  if (actuels.includes(id)) {
    if (actuels.length > MIN_ONGLETS) appliquer(actuels.filter((onglet) => onglet !== id))
  } else if (actuels.length < MAX_ONGLETS) {
    appliquer([...actuels, id])
  }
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
