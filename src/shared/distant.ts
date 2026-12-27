/** Contrats communs aux corpus WebDAV et GitLab, sans secret retourné au renderer. */
import type { OuvertureCorpus } from './format'
import type { DestinationGitLabPublic } from './gitlab'
import type { DestinationWebDAVPublic } from './webdav'

export type DestinationDistantePublic = DestinationWebDAVPublic | DestinationGitLabPublic

/** Seuls les entretiens à télécharger sont comptés. Une actualisation n’a pas d’identifiant d’ouverture. */
export interface ProgressionMiroir {
  sens: 'entretiens'
  ouvertureId: string | null
  termines: number
  total: number
}

/** Progression d'un transfert binaire :
 *  émise périodiquement par le main pendant le pull miroir (« rapatriement ») et le téléversement.
 *  `total` null si le serveur n'expose pas la taille. */
export interface ProgressionTransfert {
  sens: 'rapatriement' | 'televersement'
  chemin: string // relatif au corpus (cible serveur dans les deux cas)
  octets: number // transférés depuis le début de CE fichier
  total: number | null
}

/** Capacités du corpus, vues par l'interface. Elles disent ce que le
 *  fournisseur courant sait faire, jamais ce qu'une session en cours autorise :
 *  l'hors ligne et la consultation seule s'appliquent au-dessus. */
export interface CapacitesCorpus {
  /** Définitions calculées sur le seul corpus partagé. */
  definitions: boolean
  /** Définitions qui relisent les entretiens publiés. */
  definitionsAvecSources: boolean
  /** Tri par dernière modification ou par longueur. */
  triContenu: boolean
  /** Création et import d'un entretien. */
  ajoutEntretien: boolean
  /** Édition d'un entretien sous session d'écriture. */
  editionEntretien: boolean
  /** Retrait et archivage d'un entretien. */
  suppressionEntretien: boolean
  /** Renommage d'un entretien, publié avec les définitions. */
  renommageEntretien: boolean
  /** Audio, SRT et autres métadonnées d'un entretien hors session. */
  metadonneesEntretien: boolean
  /** Saisie de valeurs dans la table de données d'un entretien. */
  tableDonnees: boolean
  /** Application des règles de pseudonymisation dans les entretiens. */
  pseudonymisationEntretiens: boolean
  pseudonymisationGlobale: boolean
  /** Transfert complet des décisions liées vers les définitions locales. */
  dissociationGlobale: boolean
  suppressionAnonGlobale: boolean
  /** Ajout d’une variante déclarée sans modifier les choix existants. */
  ajoutVarianteAnon: boolean
  retraitVarianteAnon: boolean
  retraitAliasAnon: boolean
  /** Transfert des codages, avec conservation optionnelle de la source. */
  transfertThemes: boolean
  /** Division manuelle des codages vers de nouvelles catégories. */
  divisionThemes: boolean
  /** Fusion des codages et retrait de la source. */
  fusionThemes: boolean
  /** Retrait de la source après une réaffectation complète. */
  suppressionSourceThemes: boolean
  /** Notes du corpus, par entretien. */
  notes: boolean
  /** Corrections des identités depuis le corpus, éditions fermées. */
  correctionsLocuteurs: boolean
  renommageLocuteurOuvert: boolean
  nommageLocuteurs: boolean
  /** Annulation d'une action du journal du corpus. */
  annulationJournal: boolean
  /** Désignation d'un média déjà présent dans un stockage partagé. */
  designationMedia: boolean
  /** Envoi d'un média vers le stockage du corpus. */
  televersementMedia: boolean
  /** Documents cadre d'une destination. */
  docsCadre: boolean
}

/** Ouverture d'un corpus distant : le corpus vient du MIROIR local (`userData/miroirs/<id>`)
 *  fraîchement tiré — le renderer ne sait pas faire la différence avec un corpus local :
 *  c'est voulu. Le pull d'ouverture livre aussi l'état des verrous (badges fiables,
 *  sans second aller-retour). */
export interface OuvertureDistante extends OuvertureCorpus {
  distant: DestinationDistantePublic
  /** Ce que ce fournisseur sait faire, déduit des gestes classés. */
  capacites: CapacitesCorpus
  verrous: EntreeVerrouPublic[]
  /** L'observation des détenteurs a échoué à l'ouverture : les listes ne
   *  montrent aucun badge, et cela ne prouve rien sur les exclusions. */
  verrousIndisponibles?: boolean
  /** Audios désignés non rapatriés par le pull d'ouverture (403/404/réseau)
   *  — alimente l'étiquette du lecteur dès l'arrivée.
   *  Champ optionnel : absent si rien à signaler. */
  inaccessibles?: { chemin: string; raison: string }[]
}

/** Dernière observation destinée à l’affichage, sans droit d’écriture. */
export type EtatVerrouPublic = import('./format').VerrouTenuParAutrui

export function descriptionReservation(v: EtatVerrouPublic): string {
  const date = new Date(v.acquiredAt)
  const depuis = Number.isFinite(date.getTime())
    ? ` depuis le ${date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : ''
  if (v.perime) return `Réservation de ${v.userId}${depuis}. Cette réservation a expiré.`
  return `Entretien ouvert par ${v.userId}${depuis}.`
}

/** Une entrée `verrous/` vue au pull, avec son contenu décodé (null = fichier illisible/corrompu —
 *  badge omis, jamais deviné). Les verrous de NOTRE propre session sont filtrés côté main :
 *  un badge « tenu par moi » sur la carte que je suis en train d'éditer n'apporte rien. */
export interface EntreeVerrouPublic {
  chemin: string // « verrous/<id>.lock.json »
  etag: string | null
  contenu: EtatVerrouPublic | null
}

/** Résultat d'un tirage (pull incrémental par ETags). */
export interface ResultatTiragePublic {
  telecharges: string[]
  corbeille: string[]
  verrous: EntreeVerrouPublic[]
  /** L'observation des détenteurs a échoué (droits, coupure, réponse illisible) :
   *  les badges de ce cycle manquent, ce qui ne prouve aucune absence
   *  d'exclusion. L'ouverture d'un entretien, elle, reste vérifiée par le
   *  verrou lui-même. Absent dès qu'une observation aboutit. */
  verrousIndisponibles?: boolean
  /** Audios désignés (meta.audioDistant) dont la récupération a échoué (403/404/réseau) —
   *  matière des badges « audio inaccessible ». Non bloquant : le prochain tirage re-tentera.
   *  Absent si corpus local ou rien à signaler. */
  inaccessibles?: { chemin: string; raison: string }[]
  /** Présences vivantes des autres postes — informatif, jamais décisionnel.
   *  Absent si corpus local. */
  presences?: PresencePublic[]
  date: string
}

/** Présence informative : qui consulte quoi, SANS valeur décisionnelle (la décision,
 *  c'est le verrou). Une présence > 10 min est morte (filtrée). */
export interface PresencePublic {
  userId: string
  machineId: string
  entretienOuvert: string | null
  refreshedAt: string // ISO
}

/** Verrou orphelin détecté à l'ouverture du corpus (crash sans libération),
 *  proposé au dialogue « reprendre / abandonner ». */
export interface OrphelinDistant {
  cheminVerrou: string // « verrous/<id>.lock.json »
  id: string // id de l'entretien (extrait du chemin)
  userId: string
  machineId: string
  acquiredAt: string // ISO
}

/** Raison publique d'une suspension de session. */
export type RaisonDegradationSession =
  | 'droit-perdu'
  | 'conflit'
  | 'droits'
  | 'limite'
  | 'indetermine'
  | 'reseau'

/** État d'une session d'écriture distante exposé au renderer. */
export type EtatSessionPublic =
  | { etat: 'aucune' }
  | {
      etat: 'a-nous'
      dernierPubli: string | null
      sale: boolean
      /** Date à laquelle on a vu l'entretien modifié ailleurs ; l'envoi attend le choix de l'utilisateur. */
      conflitDistant?: string
    }
  | { etat: 'degrade'; raison?: RaisonDegradationSession }

/** Résultat explicite d'une fermeture de session d'écriture. */
export type ResultatFermetureSession =
  | { fermee: true }
  | {
      fermee: false
      raison: 'publication' | 'liberation'
      message?: string
    }

/** Bilan d'une fermeture de toutes les sessions avant une bascule. */
export interface ResultatFermetureToutes {
  fermees: string[]
  bloquees: Array<{
    id: string
    raison: 'publication' | 'liberation'
    message?: string
  }>
}

/** Une copie de DIVERGENCE mise de côté après une rétrogradation de publication 412 —
 *  matière du dialogue de fusion assistée.
 *  Le contenu ne traverse le pont que sur demande explicite (`lireDivergence`). */
export interface DivergenceDistante {
  chemin: string // « sessions/<id>.divergence-<sessionId>.copie-<uuid>.json » (relatif miroir)
  id: string // id de l'entretien concerné
  sessionId: string // session d'écriture qui a subi la rétrogradation
  date: string // ISO (mtime de la copie — affichage « copie du JJ/MM HH:MM »)
}

/** Indisponibilité normale d'une base média ou d'un fichier choisi. */
export type MotifIndisponibiliteMedia =
  | 'non-configuree'
  | 'secret-indisponible'
  | 'adresse-invalide'
  | 'droits'
  | 'dossier-absent'
  | 'fichier-absent'
  | 'indisponible'
  | 'chemin-invalide'

export type MotifLectureMediaDistante =
  | MotifIndisponibiliteMedia
  | 'plages-non-prises-en-charge'
  | 'format-non-pris-en-charge'

export type MotifEvenementLectureMedia =
  | Extract<MotifLectureMediaDistante, 'droits' | 'fichier-absent' | 'indisponible' | 'plages-non-prises-en-charge'>
  | 'version-changee'

export type ResultatPreparationLectureMedia =
  | { ok: true; url: string }
  | { ok: false; raison: MotifLectureMediaDistante }

export type ResultatListeDossierMedia =
  | { ok: true; entrees: { nom: string; dossier: boolean }[] }
  | { ok: false; motif: MotifIndisponibiliteMedia }

/** Services du corpus distant courant, selon les capacités de son fournisseur. */
export interface ApiDistant {
  stockageSecuriseDisponible(): Promise<boolean>
  tirer(): Promise<ResultatTiragePublic | null>
  listerDossier(dossier: string): Promise<ResultatListeDossierMedia | null>
  verifierMedia(chemin: string): Promise<{ ok: boolean; raison?: MotifIndisponibiliteMedia }>
  preparerLectureMedia(id: string): Promise<ResultatPreparationLectureMedia>
  surEtatLectureMedia(cb: (id: string, motif: MotifEvenementLectureMedia) => void): () => void
  designerAudio(id: string, cheminAudio: string): Promise<{
    ok: boolean
    raison?: string
    tenuPar?: string
  }>
  televerserAudio(sourceLocale: string, cheminCible: string): Promise<{
    ok: boolean
    raison?: string
    suggere?: string
  }>
  orphelins(): Promise<OrphelinDistant[] | null>
  surProgression(cb: (progression: ProgressionTransfert | ProgressionMiroir) => void): () => void
  annulerOuverture(ouvertureId: string): Promise<boolean>
  reprendreOrphelin(cheminVerrou: string): Promise<{ ok: boolean; raison?: string }>
  abandonnerOrphelin(cheminVerrou: string): Promise<void>
  listerDivergences(): Promise<DivergenceDistante[]>
  lireDivergence(chemin: string): Promise<unknown>
  supprimerDivergence(chemin: string): Promise<void>
  noterEntretienOuvert(id: string | null): Promise<void>
}
