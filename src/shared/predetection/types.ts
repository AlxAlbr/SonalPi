export interface ConfigurationPredetection {
  /** URL de base Open WebUI, terminée par /api. */
  urlApi: string
  modele: string
  contexteTokens: number
  sortieTokens: number
  delaiMs: number
  autoriserHttp: boolean
}

export const CONFIGURATION_PREDETECTION_INITIALE: ConfigurationPredetection = {
  urlApi: 'http://localhost:3000/api',
  modele: '',
  contexteTokens: 32768,
  sortieTokens: 4096,
  delaiMs: 120000,
  autoriserHttp: false,
}

export type CodeErreurPredetection =
  | 'configuration' | 'budget' | 'limite' | 'source' | 'connexion' | 'authentification'
  | 'modele' | 'contexte' | 'test-refuse' | 'quota' | 'serveur' | 'reponse' | 'tronquee'
  | 'delai' | 'annulee' | 'perimee' | 'occupee' | 'texte-modifie' | 'regle-modifiee'

const MESSAGES: Record<CodeErreurPredetection, string> = {
  configuration: 'Vérifiez l’URL, le modèle et les limites de l’analyse.',
  budget: 'La fenêtre contextuelle est trop petite pour les instructions et la réponse réservée.',
  limite: 'Le volume de cette analyse dépasse la limite autorisée.',
  source: 'Une transcription n’est pas dans un format textuel pris en charge.',
  connexion: 'Le service d’analyse est inaccessible.',
  authentification: 'Le service a refusé la clé d’accès.',
  modele: 'Le modèle ou la route d’analyse est introuvable.',
  contexte: 'Le service a refusé la requête. Vérifiez notamment la fenêtre contextuelle du modèle.',
  'test-refuse': 'Le service a refusé le test de connexion. Vérifiez le modèle et les paramètres acceptés par le service.',
  quota: 'Le service limite les requêtes. Réessayez plus tard.',
  serveur: 'Le service n’a pas pu terminer l’analyse.',
  reponse: 'La réponse du service est incompatible ou invalide.',
  tronquee: 'La réponse est incomplète. Augmentez la réserve de sortie ou réduisez les fragments.',
  delai: 'Le service n’a pas répondu dans le délai prévu.',
  annulee: 'L’analyse a été annulée.',
  perimee: 'Le corpus a changé. Rouvrez l’analyse avant de recommencer.',
  occupee: 'Une analyse ou un test de connexion est déjà en cours.',
  'texte-modifie': 'Cet entretien a changé depuis l’analyse. Ses occurrences restent à vérifier.',
  'regle-modifiee': 'Un remplacement a changé depuis l’analyse. Les occurrences restent à vérifier.',
}

/** Les erreurs affichables ne reprennent jamais le contenu renvoyé par le serveur. */
export class ErreurPredetection extends Error {
  constructor(public readonly code: CodeErreurPredetection, statutHttp?: number) {
    const statut = typeof statutHttp === 'number' && Number.isInteger(statutHttp) && statutHttp >= 400 && statutHttp <= 599
      ? ` (HTTP ${statutHttp})` : ''
    super(MESSAGES[code] + statut)
    this.name = 'ErreurPredetection'
  }
}

export interface FragmentPredetection {
  debut: number
  fin: number
  texte: string
}

export interface PropositionModele {
  type: 'regle' | 'signalement' | 'ecarte'
  classement: 'a-remplacer' | 'a-examiner' | 'non-retenu'
  extraits: string[]
  categorie: string
  remplacement?: string
  raison: string
}

export interface PreuvePredetection {
  /** Positions dans le texte plat source, pas dans le document ProseMirror. */
  debut: number
  fin: number
  texte: string
  avant: string
  apres: string
}

export interface PropositionVerifiee extends PropositionModele {
  id: string
  entretienId: string
  empreinteSource: string
  fragments: Array<{ debut: number; fin: number }>
  preuves: PreuvePredetection[]
  creable: boolean
  avertissements: Array<'preuve-absente' | 'hors-bloc' | 'alias-incompatible'>
}

export interface SourcePredetection {
  entretienId: string
  corpsTexte: unknown
}

export interface ProgressionPredetection {
  traites: number
  total: number
  entretienId: string
}

export interface ResultatFragmentPredetection {
  entretienId: string
  debut: number
  fin: number
  etat: 'analyse' | 'echec' | 'annule' | 'non-analyse'
  erreur?: CodeErreurPredetection
  propositions: number
}

export interface ResultatPredetection {
  etat: 'complete' | 'partielle' | 'annulee'
  fragments: ResultatFragmentPredetection[]
  propositions: PropositionVerifiee[]
  entretiensVides: string[]
}
