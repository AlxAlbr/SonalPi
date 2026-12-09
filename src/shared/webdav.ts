import type { OuvertureDistante } from './distant'

/** Capacités WebDAV mesurées lors de la connexion. */
export interface ProfilCapacitesWebDAV {
  /** Préconditions HTTP honorées pour les écritures conditionnelles. */
  preconditions: boolean
  /** Verrouillage natif Nextcloud disponible. */
  filesLock: boolean
  notes?: string[]
}

/** Destination WebDAV et identité associée, sans mot de passe. */
export interface DestinationWebDAVPublic {
  fournisseur: 'webdav'
  id: string
  urlServeur: string
  utilisateur: string
  /** Nom du corpus : celui de la copie locale, sinon le dossier de l'adresse. */
  nom: string
  motDePasseDisponible: boolean
}

export interface DemandeConnexionWebDAV {
  /** URL DAV complète du dossier du corpus. */
  urlServeur: string
  utilisateur: string
  /** Mot de passe d'application saisi, transmis uniquement vers le main. */
  motDePasse: string
}

export interface DemandeCreationWebDAV extends DemandeConnexionWebDAV {
  nomCorpus: string
}

export type ResultatConnexionWebDAV =
  | { ok: true; compte: DestinationWebDAVPublic; profil: ProfilCapacitesWebDAV }
  | { ok: false; note: string }

/** Serveur Nextcloud proposé à la connexion. */
export interface ServeurNextcloud {
  /** Adresse du site, sans chemin technique. */
  urlServeur: string
  nom: string
  /** `distribution` : fourni avec Sonal ; `poste` : déjà utilisé sur ce poste. */
  origine: 'distribution' | 'poste'
}

/** Compte connecté par le navigateur, sans aucun secret. */
export interface ConnexionNextcloudPublique {
  /** Identifiant de la connexion, valable tant que Sonal reste ouvert. */
  sessionId: string
  urlServeur: string
  utilisateur: string
}

export type DemarrageConnexionNextcloud =
  | { etat: 'connecte'; connexion: ConnexionNextcloudPublique }
  | { etat: 'attente'; tentativeId: string; lien: string }
  | { etat: 'echec'; note: string }

export type ResultatAttenteConnexionNextcloud =
  | { ok: true; connexion: ConnexionNextcloudPublique }
  | { ok: false; annulee: boolean; note: string }

export type ResultatDetectionServeur =
  | { ok: true; serveur: ServeurNextcloud }
  | { ok: false; note: string }

export interface DossierNextcloud {
  nom: string
  /** Chemin relatif au dossier personnel, sans barre initiale. */
  chemin: string
}

export interface ContenuDossierNextcloud {
  chemin: string
  dossiers: DossierNextcloud[]
  /** Le dossier contient directement un corpus Sonal. */
  contientCorpus: boolean
}

/** Configuration et ouverture des destinations WebDAV. */
export interface ApiWebDAV {
  serveursConnus(): Promise<ServeurNextcloud[]>
  /** Reconnaît un Nextcloud à partir de son nom de domaine. */
  detecterServeur(saisie: string): Promise<ResultatDetectionServeur>
  /** Réutilise un compte déjà enregistré, sinon ouvre la connexion dans le navigateur. */
  demarrerConnexion(urlServeur: string, autreCompte?: boolean): Promise<DemarrageConnexionNextcloud>
  attendreConnexion(tentativeId: string): Promise<ResultatAttenteConnexionNextcloud>
  annulerConnexion(tentativeId: string): Promise<void>
  parcourir(sessionId: string, chemin: string): Promise<ContenuDossierNextcloud>
  /** Enregistre le corpus déjà présent dans ce dossier, sans l'ouvrir. */
  choisirCorpus(sessionId: string, chemin: string): Promise<ResultatConnexionWebDAV>
  /** Crée un corpus dans un nouveau dossier du dossier indiqué, sans l'ouvrir. */
  creerCorpusDans(sessionId: string, cheminParent: string, nomCorpus: string): Promise<ResultatConnexionWebDAV>
  lister(): Promise<DestinationWebDAVPublic[]>
  connecter(demande: DemandeConnexionWebDAV): Promise<ResultatConnexionWebDAV>
  /** Publie le corpus et enregistre la destination, sans l'ouvrir. */
  creer(demande: DemandeCreationWebDAV): Promise<ResultatConnexionWebDAV>
  ouvrir(id: string, motDePasse?: string): Promise<OuvertureDistante>
  oublier(id: string): Promise<DestinationWebDAVPublic[]>
}
