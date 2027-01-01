import { app, BrowserWindow, ipcMain, dialog, net, powerMonitor, protocol, shell } from 'electron'
import type {
  IpcMainInvokeEvent,
  OpenDialogOptions,
  OpenDialogReturnValue,
  SaveDialogOptions,
  SaveDialogReturnValue,
} from 'electron'
import { join, basename, extname, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, createReadStream, statSync, existsSync, readdirSync, copyFileSync, mkdirSync } from 'node:fs'
import { Readable } from 'node:stream'
import {
  CorpusStore,
  lireNomCorpus,
  completerIdsLocuteurs,
  normaliserCheminAudio,
  type PreparationOuvertureCorpus,
} from './corpusStore'
import {
  creerTransitionsLocales,
  executerTransitionPreparee,
  oublierCompte,
  RegistreContexteCourant,
} from './transitionContexte'
import { executerFermetureApplication } from './fermetureApplication'
import { OuvertureInitiale, demandeDepuisFichiers, fichiersDesArguments } from './demandesOuverture'
import { cheminCanonique, compteDuMiroir, lireFichierCorpus } from './ouvertureFichier'
import { MigrationV1, proposerDestinationMigration } from './migrationV1'
import { inspecterSourcesMigration } from './sourcesMigrationV1'
import type { DemandePreparationMigration, DemandeVerificationMigration } from '../shared/migrationV1'
import type { CibleOuvertureFichier } from '../shared/ouvertureFichier'
import type { ProgressionInstallation } from '../shared/transcription'
import { NOM_FICHIER_CORPUS } from '../shared/fichiersCorpus'
import { validerCommandeCorrectionLocuteurs, validerReferenceLocuteurOuvert, validerRenommageParticipation, type CommandeRenommageLocuteur, type DemandeRenommageParticipation, type DemandeIdentificationLocuteur, type DemandeRapprochementNommage } from '../shared/corpus/contratsLocuteurs'
import type { ReferenceParticipation } from '../shared/locuteurs'
import { validerCommandeNotes, type CommandeNotes } from '../shared/corpus/notes'
import { validerLotValeur } from '../shared/corpus/valeursVariables'
import { encoderWindows1252, type EncodageTexte } from '../shared/export/encodageWindows1252'
import { ExemplesLocaux } from './exemples'
import type { DossierFichiersExercice, ExempleId, MemoireExemples, InstallationExemple } from '../shared/exemples'
import { preferencesRenderer, securiserNavigation } from './securiteFenetre'
import { ClientWebDAV, ErreurHttp, verifierTransportWebDAV } from './webdav/client'
import { profilerServeur, sonderFilesLock } from './webdav/sondes'
import {
  ErreurConnexionNextcloud,
  demarrerConnexionNextcloud,
  estNextcloud,
  lireIdentifiantFichiers,
  normaliserAdresseServeur,
  type TentativeConnexionNextcloud,
} from './webdav/connexionNavigateur'
import {
  SessionsNextcloud,
  adresseDossier,
  listerContenuNextcloud,
  nomDossierDepuisCorpus,
  normaliserCheminNextcloud,
  type SessionNextcloud,
} from './webdav/parcoursNextcloud'
import {
  ServeursNextcloud,
  identifiantFichiersDepuisAdresseDav,
  siteDepuisAdresseDav,
} from './webdav/serveursNextcloud'
import {
  coffreReel,
  type ConfigCorpusDistant,
} from './distant/coffre'
import { poserValeurLotLocal, appliquerRegleLotLocal, RefusReservationEntretien } from './distant/transactions'
import { SuiviOuvertureDistante } from './distant/suiviOuverture'
import type { SuiviOuverture } from './distant/lecturesMiroir'
import { preparerContexteNextcloud, ContexteCorpusDistant } from './distant/contexte'
import { ContexteGitLab } from './gitlab/contexte'
import { DepotCommitsGitLabClient } from './gitlab/bailGitLab'
import { LecteurGitLab } from './gitlab/lecture'
import { TransfertGitLab } from './gitlab/transfert'
import { ServiceAuthentificationGitLab } from './gitlab/authentification'
import { InstancesGitLab } from './gitlab/oauth/instances'
import {
  destinationGitLabPublique,
  ServiceOuvertureGitLab,
} from './gitlab/ouverture'
import { preparerProjetGitLab } from './gitlab/preparationProjet'
import { ServiceMigrationGitLab } from './gitlab/migration'
import type { ConversionEntretienMigrationGitLab, DemandeBilanMigrationGitLab, DemandeSourceMigrationGitLab } from '../shared/corpus/migrationGitLab'
import {
  exigerGeste,
  gesteAutorise,
  gesteCorrectionLocuteurs,
  gestureCas,
  gestureRecueil,
  gestureTri,
  matriceCapacites,
  porteeGeste,
  type GesteCorpus,
  type FournisseurCorpus,
} from './politiqueGestes'
import { detecterInstanceGitLab } from './gitlab/detectionInstance'
import { INTERVALLE_VERIFICATION_GITLAB_MS } from './gitlab/parametresSession'
import { lireTableImport, TablesCorrespondance } from './tablesCorrespondance'
import { MAX_ENTRETIENS_IMPORT_GITLAB } from './gitlab/correspondances'
import { MAX_ENTRETIENS_IMPORT_WEBDAV } from './distant/correspondancesWebDAV'
import { BilanRenommagePerime, RenommagesAnon } from './renommagesAnon'
import { DissociationsAnon } from './dissociationsAnon'
import { RetraitsVarianteAnon } from './retraitsVarianteAnon'
import { CommandesRetraitVarianteAnon } from './commandesRetraitVarianteAnon'
import type { DemandeRetraitVarianteAnon } from '../shared/corpus/retraitVarianteAnon'
import { SuppressionsAnon } from './suppressionsAnon'
import { ApercusRetraitAliasDistants } from './retraitAliasDistant'
import { RetraitsAliasAnon } from './retraitsAliasAnon'
import type { DemandeRetraitAliasAnon } from '../shared/corpus/retraitAliasAnon'
import type { DemandeSuppressionAnon } from '../shared/corpus/suppressionAnon'
import { RefusRetraitWebDAV } from './distant/ciblesRetraitWebDAV'
import type { DemandeAjoutVarianteAnon } from '../shared/corpus/variantesAnon'
import type { DemandeDissociationAnon } from '../shared/corpus/dissociationAnon'
import type { DemandeRenommageAnon } from '../shared/corpus/renommageAnon'
import { aplatirTableV1, type OptionsTableCorrespondance } from '../shared/corpus/tablesCorrespondance'
import type { DocumentCorrespondance, CorrectionCorrespondance, ChoixImportCorrespondance } from '../shared/corpus/importCorrespondances'
import { construireDocxBuffer, imprimerPdf, urlAudioLocal, choisirDestination, ecrireFichierAtomique } from './exportEntretien'
import { archiverCorpusLocal } from './archiveCorpus'
import { assemblerInstantaneDistant, choisirDossierCorpus, listerDossierCorpus, ecrireTexteCorpus, ecrireDocxCorpus, ecrirePdfCorpus, copierMediaCorpus, fermerExportCorpus, ecrireQualcoderCorpus } from './exportCorpus'
import type { QualcoderExportModel } from '../shared/export/qualcoder/modele'
import type { DemandeExportDocx, DemandeExportPdf, DemandeExportDocxCorpus } from '../shared/format'
import type { CommandeRecueils, SourcePassageRecueil } from '../shared/corpus/recueils'
import type { CommandeCas } from '../shared/corpus/cas'
import type { CommandeTableauBord } from '../shared/corpus/tableaubord'
import type { CommandeTraitementsLexico } from '../shared/lexico/traitements'
import type { ImpactSuppressionEntretien } from '../shared/corpus/suppressionEntretien'
import { executerCommandeCas, deduireSourcesCas } from './casOrchestration'
import { creerHandlersOperationsThemes } from './ipcOperationsThemes'
import { lireOperationsAterminer } from './distant/operationsAterminer'
import type { DemandeOperationTheme, OptionsExecutionOperationTheme } from '../shared/corpus/themes'
import type {
  Categorie,
  CibleRegleAnon,
  CibleValeur,
  CorpusFichier,
  EntreeRecent,
  ItemLotValeur,
  MarqueurDemo,
  ModeTriEntretiens,
  ModeleEAV,
  OuvertureCorpus,
  OuvertureEntretienEdition,
  PatchCategorie,
  PayloadEntretien,
  PayloadImportEntretien,
  TranscriptionEntretien,
  RegleAnon,
  ResultatArchiveCorpus,
  Variable,
  ParamsAnon,
} from '../shared/format'
import type {
  EtatSessionPublic,
  OrphelinDistant,
  OuvertureDistante,
  ProgressionMiroir,
  ProgressionTransfert,
  ResultatFermetureSession,
  ResultatTiragePublic,
  ResultatListeDossierMedia,
  ResultatPreparationLectureMedia,
} from '../shared/distant'
import type {
  ConnexionNextcloudPublique,
  DemandeConnexionWebDAV,
  DemandeCreationWebDAV,
  DemarrageConnexionNextcloud,
  DestinationWebDAVPublic,
  ResultatAttenteConnexionNextcloud,
  ResultatConnexionWebDAV,
  ResultatDetectionServeur,
} from '../shared/webdav'
import type {
  DemandeConfigurationBaseMedia,
  DemandeCreationGitLab,
  DemandeOuvertureGitLab,
  DemandePreparationProjetGitLab,
  DestinationGitLabPublic,
} from '../shared/gitlab'
import { PublieurCorpus, ErreurDejaCorpus } from './distant/publication'
import {
  ErreurDossierExistant,
  copierVersLocal,
  copierVersNextcloud,
  dossierDistantExiste,
  lireSourceConversion,
  type AccesCorpusDistant,
} from './conversionCorpus'
import {
  ErreurProjetNonVierge,
  copierVersGitLab,
  nettoyerConversionGitLab,
  verifierProjetVierge,
  type DossierMediasConversion,
  type TraceConversionGitLab,
} from './conversionGitLab'
import type {
  BilanConversion,
  DossierMediasNextcloud,
  ProgressionConversion,
  RefusConversion,
  ResultatConversionGitLab,
  ResultatConversionLocale,
  ResultatConversionNextcloud,
} from '../shared/conversionCorpus'
import { EXT_AUDIO, EXT_MEDIA, extensionDe } from '../shared/media'
import type { MemoireNavigationProjet, NavigationProjet } from '../shared/navigationProjet'
import {
  listerDossierDocsCadre,
  racineDocsProjetLocal,
  creerDossierLocal,
  lireApercuLocal,
  lireApercuExemple,
  ajouterFichierLocal,
  deposerFichierLocal,
  renommerLocal,
  supprimerLocal,
  resoudreDossierLocal,
  resoudreLocal,
  resoudreExemple,
  enregistrerCopieLocal,
} from './docsCadre'
import {
  listerDossierDistant,
  lireApercuDistant,
  enregistrerCopieDistant,
  urlNextcloudPourCorpus,
} from './docsCadreDistant'
import type {
  InventaireDossierDocsCadre,
  ResultatLectureDocsCadre,
  ResultatMutationDocsCadre,
  SourceDocumentCadre,
} from '../shared/docsCadre'
import { DOSSIER_DOCS_PROJET, estCheminDocsCadre } from '../shared/docsCadre'
import { rendreReperesOrphelins } from '../shared/entretien/reperesPassages'
import { enregistrerBaseMediaVerifiee, preparerBaseMediaVerifiee, resoudreBaseMedia, type BaseMediaVerifiee } from './medias/baseMedia'
import { CapacitePlagesBase } from './medias/capacite'
import {
  listerDossierMedia,
  verifierCheminMediaRelatif,
  verifierMediaDesignable,
} from './medias/designation'
import { RelaisMediaDistant } from './medias/lectureDistante'
import { ErreurLectureMedia, informationMedia } from './webdav/lectureMedia'
import { appliquerMenu } from './menuApplication'
import { MENU_ACCUEIL, type EtatMenuApplication } from '../shared/menuApplication'
import { ouvrirDocumentation, ouvrirKitPedagogique, ouvrirPageTranscrimoi } from './documentation'
import { InstallationTranscrimoi } from './transcription/installation'
import { ServiceTranscription } from './transcription/service'
import { VERSIONS_TRANSCRIMOI, lireVersions } from './transcription/versions'
import { extraireTexteEntretien, lireFichierEntretien } from './importEntretien'
import { EXT_TEXTE_ENTRETIEN } from '../shared/importEntretien'

// Le protocole qui SERT les médias du corpus au renderer : en dev,
// le renderer est en http://localhost (Vite) et ne lit pas file:// ;
// un protocole custom streame l'audio (Range) et la forme d'onde.
// Privilèges déclarés AVANT app.ready (exigence Electron) ;
// `supportFetchAPI` permet au renderer de récupérer les octets audio,
// par fetch(), pour générer la forme d'onde.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'sonal-media',
    // standard+secure : URL http-like, utilisable depuis le renderer Vite ;
    // supportFetchAPI+corsEnabled : le renderer peut fetch() les octets audio,
    // pour générer la forme d'onde ; stream : lecture <audio> par plages.
    privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true },
  },
])

// png : pour la forme d'onde (renderer → main → fichier corpus/audio/<id>.png)
// Vidéo : <video> a besoin du bon Content-Type pour demuxer (mp4/webm/mov…)
const MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  png: 'image/png',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm', // peut être audio OU vidéo — le décodage sniff permettra de le savoir
  ogv: 'video/ogg',
  avi: 'video/x-msvideo',
}

/** Content-Type d'un média pour le téléversement (best effort) ;
 *  la table MIME ci-dessus, sinon défaut octet-stream.
 *  Couvre AUDIO ET VIDÉO ; le nom historique reste par économie de churn. */
function typeMimeAudio(chemin: string): string {
  const ext = extname(chemin).slice(1).toLowerCase()
  return MIME[ext] ?? 'application/octet-stream'
}

// Réglages du profil : corpus récents, exemples et largeur vidéo par corpus.
interface Settings {
  recents: string[] // chemins de dossiers, le plus récent en tête
  /** Identifiants des destinations distantes récemment ouvertes.
   *  La réouverture passe par leur fournisseur, jamais par le chemin du miroir.
   */
  recentsDistant?: string[]
  exemples?: MemoireExemples
  // Largeur (px) du panneau vidéo, mémorisée PAR CORPUS (clé = chemin du dossier).
  largeurVideo?: Record<string, number>
  /** Dernier emplacement consulté dans chaque projet, propre à ce profil. */
  navigationProjets?: Record<string, NavigationProjet>
  /** Dernier signataire d'un commentaire (pré-remplissage de la modale,
   *  parité SonalPi1 — pas d'identité, juste une mémoire locale). */
  signataire?: string
  /** Registre des modèles IMPORTÉS par l'utilisateur (« Mes modèles »,
   *  partagés entre tous les corpus ; niveau profil, comme signataire).
   *  Les modèles intégrés restent du code ; ici, on ne garde que ce qui a été importé. */
  modelesUtilisateur?: ModeleEAV[]
  /** Zoom de la liste des entretiens du corpus, de 0 (très compact) à 2 (aéré). */
  zoomEntretiens?: number
  /** Exécutable de Transcrimoi indiqué par l'utilisateur pour la transcription automatique. */
  transcrimoi?: string
}
function fichierSettings(): string {
  return join(app.getPath('userData'), 'settings.json')
}
/** Refuse une navigation partielle ou inconnue dans les réglages du profil. */
function estNavigationProjet(navigation: unknown): navigation is NavigationProjet {
  if (!navigation || typeof navigation !== 'object') return false
  const n = navigation as Record<string, unknown>
  if (n.vue === 'preparer') {
    return ['tableau-bord', 'docs-cadre', 'documents-exemples'].includes(String(n.onglet))
  }
  if (n.vue === 'analyser') {
    return ['synthese', 'lexico', 'analyses-croisees'].includes(String(n.onglet))
      && typeof n.panneauVisible === 'boolean'
  }
  if (n.vue === 'organiser') return ['accueil', 'cas', 'recueils', 'export'].includes(String(n.onglet))
  if (n.vue === 'corpus') {
    return ['accueil', 'themes', 'locuteurs', 'notes', 'commentaires', 'donnees', 'anon'].includes(String(n.onglet))
  }
  return false
}

/** Les anciens onglets « Accueil » de la préparation et de l'analyse rouvrent leur premier outil. */
function sansAccueilRetire(navigation: unknown): unknown {
  if (!navigation || typeof navigation !== 'object') return navigation
  const n = navigation as Record<string, unknown>
  if (n.onglet !== 'accueil') return navigation
  if (n.vue === 'preparer') return { ...n, onglet: 'tableau-bord' }
  if (n.vue === 'analyser') return { ...n, onglet: 'synthese' }
  return navigation
}

function lireNavigationsProjets(navigations: unknown): Record<string, NavigationProjet> | undefined {
  if (!navigations || typeof navigations !== 'object' || Array.isArray(navigations)) return undefined
  const valides = Object.entries(navigations as Record<string, unknown>)
    .map(([cle, navigation]): [string, unknown] => [cle, sansAccueilRetire(navigation)])
    .filter((entree): entree is [string, NavigationProjet] => entree[0] !== '' && estNavigationProjet(entree[1]))
  return valides.length ? Object.fromEntries(valides) : undefined
}

/** Garde de forme du registre des modèles (fichier de settings potentiellement écrit à la volée) ;
 *  ne pas hydrater un enregistrement partiel/corrompu. */
function estListeModeles(d: unknown): d is ModeleEAV[] {
  return (
    Array.isArray(d) &&
    d.every(
      (m): m is ModeleEAV =>
        !!m &&
        typeof m === 'object' &&
        typeof (m as ModeleEAV).nom === 'string' &&
        Array.isArray((m as ModeleEAV).modalites) &&
        (m as ModeleEAV).modalites.every((lib) => typeof lib === 'string'),
    )
  )
}
function estZoomEntretiens(z: unknown): z is number {
  return typeof z === 'number' && Number.isFinite(z) && z >= 0 && z <= 2
}
function lireSettings(): Settings {
  try {
    const s = JSON.parse(readFileSync(fichierSettings(), 'utf8')) as Partial<Settings>
    return {
      recents: Array.isArray(s.recents) ? s.recents : [],
      recentsDistant: Array.isArray(s.recentsDistant)
        ? s.recentsDistant.filter((id): id is string => typeof id === 'string')
        : undefined,
      exemples: s.exemples,
      largeurVideo:
        s.largeurVideo && typeof s.largeurVideo === 'object' ? s.largeurVideo : undefined,
      navigationProjets: lireNavigationsProjets(s.navigationProjets),
      signataire: typeof s.signataire === 'string' ? s.signataire : undefined,
      modelesUtilisateur: estListeModeles(s.modelesUtilisateur) ? s.modelesUtilisateur : undefined,
      zoomEntretiens: estZoomEntretiens(s.zoomEntretiens) ? s.zoomEntretiens : undefined,
      transcrimoi: typeof s.transcrimoi === 'string' && s.transcrimoi !== '' ? s.transcrimoi : undefined,
    }
  } catch {
    return { recents: [] }
  }
}
/** Écrit l'ensemble des réglages du profil sans retirer les champs des autres outils. */
function ecrireSettings(s: Settings): void {
  writeFileSync(fichierSettings(), JSON.stringify(s, null, 2), 'utf8')
}
const exemplesLocaux = new ExemplesLocaux({
  ressources: join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'CorpusTest'),
  documents: app.getPath('documents'),
  lire: () => lireSettings().exemples,
  ecrire: (exemples) => {
    const s = lireSettings()
    s.exemples = exemples
    ecrireSettings(s)
  },
})

function ajouterRecent(dir: string): void {
  if (exemplesLocaux.estApprentissage(dir)) { majMenu(); return }
  const s = lireSettings()
  s.recents = [dir, ...s.recents.filter((d) => d !== dir)].slice(0, 8)
  ecrireSettings(s)
  majMenu()
}
/** Retire un RACCOURCI de la liste des récents ;
 *  le dossier de corpus reste sur disque, jamais touché (l'app n'efface aucun corpus). */
function retirerRecent(dir: string): void {
  const s = lireSettings()
  s.recents = s.recents.filter((d) => d !== dir)
  ecrireSettings(s)
  majMenu()
}
/** Nom d'un corpus distant : celui de sa copie locale, sinon le nom de repli. */
function nomCorpusDistant(id: string, repli: string): string {
  try {
    const miroirCorpus = JSON.parse(
      readFileSync(join(app.getPath('userData'), 'miroirs', id, 'corpus.crp'), 'utf8'),
    ) as { nom?: string }
    if (miroirCorpus.nom) return miroirCorpus.nom
  } catch {
    /* Le nom de repli reste affiché tant que la copie locale est absente. */
  }
  return repli
}

/** Dernier dossier d'une adresse WebDAV, lisible (« Mon corpus » plutôt que « Mon%20corpus »). */
function nomDepuisAdresse(adresse: string): string {
  const dossier = basename(adresse.replace(/\/+$/, ''))
  try {
    return decodeURIComponent(dossier)
  } catch {
    return dossier
  }
}

/** Mémorise l'ouverture d'un corpus distant dans les récents (id de compte). */
function ajouterRecentDistant(id: string): void {
  const s = lireSettings()
  s.recentsDistant = [id, ...(s.recentsDistant ?? []).filter((d) => d !== id)].slice(0, 8)
  ecrireSettings(s)
  majMenu()
}

/** Reconstruction du menu applicatif (sous-menu « Corpus récents » dynamique).
 *  Crochet affecté par `enregistrerIpcCorpus` (les récents distants dépendent
 *  du coffre, créé dans sa portée) ; le défaut pré-arme un menu sans récents. */
let etatMenu: EtatMenuApplication = MENU_ACCUEIL
let majMenu: () => void = () => appliquerMenu([], ouvrirDocumentation, etatMenu)
ipcMain.on('menu:etat', (_e, etat: EtatMenuApplication) => {
  etatMenu = etat
  majMenu()
})

/** Rattache un dialogue NATIF à la fenêtre qui l'a demandé.
 *  Sans fenêtre parente, certains environnements (Linux/WSLg) affichent le dialogue DERRIÈRE l'app, ou sur un autre bureau ;
 *  le clic semble alors « ne rien ouvrir ». `e.sender` = la webContents qui invoque l'IPC ;
 *  `fromWebContents` retrouve sa fenêtre (environnement headless : on retombe sur la forme sans fenêtre). */
function montrerOuvrir(e: IpcMainInvokeEvent, options: OpenDialogOptions): Promise<OpenDialogReturnValue> {
  const fenetre = BrowserWindow.fromWebContents(e.sender)
  return fenetre ? dialog.showOpenDialog(fenetre, options) : dialog.showOpenDialog(options)
}
/** Même rattachement pour le dialogue de SAVE. */
function montrerSauver(e: IpcMainInvokeEvent, options: SaveDialogOptions): Promise<SaveDialogReturnValue> {
  const fenetre = BrowserWindow.fromWebContents(e.sender)
  return fenetre ? dialog.showSaveDialog(fenetre, options) : dialog.showSaveDialog(options)
}

// respecte le --user-data-dir passé en ligne de commande ;
// les tests e2e l'utilisent pour isoler chaque test,
// et éviter qu'ils ne se gênent mutuellement.
const userDataDir = app.commandLine.getSwitchValue('user-data-dir')
if (userDataDir) app.setPath('userData', cheminCanonique(userDataDir))

const ouvertureInitiale = new OuvertureInitiale()
let rendererOuverture: Electron.WebContents | null = null
function recevoirFichiers(chemins: string[]): void {
  const demande = demandeDepuisFichiers(chemins)
  if (app.isReady()) {
    let win = BrowserWindow.getAllWindows()[0]
    if (!win) { createWindow(); win = BrowserWindow.getAllWindows()[0] }
    if (win?.isMinimized()) win.restore()
    win?.show()
    win?.focus()
  }
  if (!demande) return
  if (rendererOuverture && !rendererOuverture.isDestroyed()) rendererOuverture.send('ouverture:demande', demande)
  else ouvertureInitiale.retenir(demande)
}
app.on('open-file', (evenement, chemin) => {
  evenement.preventDefault()
  recevoirFichiers([chemin])
})
// En développement, chaque lancement ouvre sa propre fenêtre.
const instancePrincipale = app.isPackaged ? app.requestSingleInstanceLock() : true
if (!instancePrincipale) app.exit(0)
else {
  ouvertureInitiale.retenir(demandeDepuisFichiers(fichiersDesArguments(process.argv, process.cwd(), !app.isPackaged)))
  app.on('second-instance', (_evenement, argv, cwd) => recevoirFichiers(fichiersDesArguments(argv, cwd, !app.isPackaged)))
}
ipcMain.handle('ouverture:pret', (e) => {
  rendererOuverture = e.sender
  return ouvertureInitiale.prendre()
})

const attentesFermetureRenderer = new Map<
  string,
  { restants: number; succes: boolean; terminer: (succes: boolean) => void }
>()
ipcMain.on('application:fermeturePrete', (_e, jeton: string, succes: boolean) => {
  const attente = attentesFermetureRenderer.get(jeton)
  if (!attente) return
  attente.succes &&= succes
  attente.restants -= 1
  if (attente.restants <= 0) {
    attentesFermetureRenderer.delete(jeton)
    attente.terminer(attente.succes)
  }
})

/** Demande aux renderers de vider leur autosave, avec une attente bornée. */
async function viderRenderersAvantFermeture(delaiMs = 4_000): Promise<boolean> {
  const fenetres = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())
  if (fenetres.length === 0) return true
  const jeton = `quit-${Date.now()}-${Math.random().toString(36).slice(2)}`
  return await new Promise<boolean>((resolve) => {
    const minuterie = setTimeout(() => {
      attentesFermetureRenderer.delete(jeton)
      resolve(false)
    }, delaiMs)
    attentesFermetureRenderer.set(jeton, {
      restants: fenetres.length,
      succes: true,
      terminer: (succes) => {
        clearTimeout(minuterie)
        resolve(succes)
      },
    })
    for (const fenetre of fenetres) {
      fenetre.webContents.send('application:preparerFermeture', jeton)
    }
  })
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 860,
    show: false,
    webPreferences: preferencesRenderer(join(__dirname, '../preload/index.js')),
  })

  securiserNavigation(win.webContents)
  win.on('ready-to-show', () => win.show())
  win.on('close', (evenement) => {
    if (fermetureAutorisee) return
    evenement.preventDefault()
    app.quit()
  })

  // En dev, electron-vite sert le renderer via Vite (HMR) ; en prod, le bundle.
  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function enregistrerIpcCorpus(): () => Promise<void> {
  // Dossier de corpus par défaut = <profil>/corpus (les e2e l'isolent via --user-data-dir).
  //  Le `store` est MUTABLE : « Ouvrir un corpus… » le recrée sur un autre dossier.
  // Les handlers capturent la variable `store` (pas sa valeur)
  // → ils voient la réaffectation sans être réenregistrés.
  const dossierDefaut = join(app.getPath('userData'), 'corpus')
  let store = new CorpusStore(dossierDefaut)
  let dossierCourant = dossierDefaut
  let contexteCharge = false
  const racineMiroirs = join(app.getPath('userData'), 'miroirs')
  function verifierCibleLocale(dir: string): void {
    if (compteDuMiroir(dir, racineMiroirs) !== null) throw new Error('Ce dossier est un miroir géré. Ouvrez le corpus par son compte distant.')
  }

  // --- Corpus distant : connexion, création et ouverture ---
  // La connexion mesure le profil du serveur par sondes RÉELLES,
  // avec les préconditions PUT et les capabilities files_lock.
  // Elle n'enregistre rien avant ces sondes, et refuse un serveur qui ment.
  // Le secret vit dans safeStorage, ou seulement en mémoire sans trousseau OS.
  // Il ne remonte jamais du main vers le renderer.
  const coffre = coffreReel(app.getPath('userData'))
  // Authentification GitLab : propriétaire unique des credentials. Le renderer
  // ne voit que des états, et le navigateur du poste porte l'URL d'autorisation.
  const authentificationGitLab = new ServiceAuthentificationGitLab({
    coffre,
    instances: new InstancesGitLab(join(app.getPath('userData'), 'instances-gitlab.json')),
    ouvrirNavigateur: (url) => shell.openExternal(url),
  })
  // Le contexte assemble un seul miroir avec ses sessions et transactions.
  // Il n'est remplacé qu'après fermeture réussie de l'ancien.
  type ContexteDistantActif = ContexteCorpusDistant | ContexteGitLab
  const contextesDistants = new RegistreContexteCourant<ContexteDistantActif>()
  const relaisMediaDistant = new RelaisMediaDistant(({ id, chemin, motif }) => {
    try {
      const contexte = contextesDistants.actuel
      if (!(contexte instanceof ContexteGitLab)) return
      const entretien = contexte.store.lireEntretien(id)
      if (!entretien.ok || entretien.data.meta.audioDistant?.chemin !== chemin) return
      for (const fenetre of BrowserWindow.getAllWindows()) {
        if (!fenetre.isDestroyed()) fenetre.webContents.send('distant:etatLectureMedia', id, motif)
      }
    } catch {
      /* Un corpus en cours de fermeture n'a plus d'état média à signaler. */
    }
  })
  const capacitesPlagesMedia = new Map<string, CapacitePlagesBase>()
  const minuteurSessionsGitLab = setInterval(() => {
    const contexte = contextesDistants.actuel
    if (contexte instanceof ContexteGitLab) {
      void contexte.maintenirSessions().catch(() => {
        /* La session suspendra l'édition si sa garantie devient incertaine. */
      })
    }
  }, INTERVALLE_VERIFICATION_GITLAB_MS)
  const surSuspensionSysteme = () => {
    for (const fenetre of BrowserWindow.getAllWindows()) {
      if (!fenetre.isDestroyed()) fenetre.webContents.send('application:systemeSuspendu')
    }
  }
  const surReveilSysteme = () => {
    for (const fenetre of BrowserWindow.getAllWindows()) {
      if (!fenetre.isDestroyed()) fenetre.webContents.send('application:systemeReveille')
    }
  }
  powerMonitor.on('suspend', surSuspensionSysteme)
  powerMonitor.on('resume', surReveilSysteme)
  // Identité de session : machineId stable par poste (généré une fois, stocké dans le profil) ;
  // sessionId aléatoire par lancement d'app (voir SESSION_ID plus bas).
  // Un verrou n'est jamais hérité d'une session précédente.
  const fichierMachineId = join(app.getPath('userData'), 'machine-id')
  const machineId = (() => {
    try {
      const lu = readFileSync(fichierMachineId, 'utf8').trim()
      if (lu) return lu
    } catch {
      /* première lance */
    }
    const nouveau = `poste-${Math.random().toString(36).slice(2, 10)}`
    writeFileSync(fichierMachineId, nouveau, 'utf8')
    return nouveau
  })()

  /** Ferme l'ancien contexte avant toute bascule. Une publication ou une
   *  libération bloquée refuse la transition et conserve le contexte intact. */
  async function fermerContexteActuel(): Promise<void> {
    await contextesDistants.actuel?.fermer()
    relaisMediaDistant.invaliderTout()
  }

  let fileTransitions: Promise<void> = Promise.resolve()
  function transitionner<T>(operation: () => Promise<T>): Promise<T> {
    const resultat = fileTransitions.then(operation, operation)
    fileTransitions = resultat.then(
      () => undefined,
      () => undefined,
    )
    return resultat
  }

  function estContexteNextcloud(
    contexte: ContexteDistantActif | null,
  ): contexte is ContexteCorpusDistant {
    return contexte instanceof ContexteCorpusDistant
  }

  /** Lie une commande asynchrone à son contexte Nextcloud de départ. */
  function executerContexteDistant<T>(
    operation: (
      contexte: ContexteCorpusDistant,
      estContexteCourant: () => boolean,
    ) => Promise<T>,
  ) {
    const capture = contextesDistants.capturer()
    if (!capture) return null
    return contextesDistants.executer(capture, (contexte) => {
      if (!estContexteNextcloud(contexte)) {
        throw new Error('Ce corpus GitLab est ouvert en consultation seule.')
      }
      return operation(contexte, () => contextesDistants.estCourante(capture))
    })
  }

  /** Lie une lecture aux deux fournisseurs distants. */
  function executerContexteCommun<T>(
    operation: (contexte: ContexteDistantActif, estCourant: () => boolean) => Promise<T>,
  ) {
    const capture = contextesDistants.capturer()
    if (!capture) return null
    return contextesDistants.executer(capture, contexte => operation(contexte, () => contextesDistants.estCourante(capture)))
  }

  function executerIntentionDistante<T>(
    operation: (contexte: ContexteCorpusDistant) => Promise<T>,
  ): Promise<T> | null {
    const execution = executerContexteDistant(operation)
    if (!execution) return null
    return execution.then((resultat) => {
      if (!resultat.courant) throw new Error('Le corpus a changé pendant la commande.')
      return resultat.valeur
    })
  }

  /** Exécute une opération prise en charge par les deux fournisseurs distants. */
  function executerSelonFournisseur<T>(
    nextcloud: (contexte: ContexteCorpusDistant) => Promise<T>,
    gitlab: (contexte: ContexteGitLab) => Promise<T>,
  ): Promise<T> | null {
    const execution = executerContexteCommun((contexte) =>
      contexte instanceof ContexteGitLab ? gitlab(contexte) : nextcloud(contexte))
    if (!execution) return null
    return execution.then((resultat) => {
      if (!resultat.courant) throw new Error('Le corpus a changé pendant la commande.')
      return resultat.valeur
    })
  }

  /** Capture aussi les corpus locaux, qui n'ont pas de façade distante. */
  function capturerCorpusCourant() {
    return {
      generation: contextesDistants.generationActuelle,
      contexte: contextesDistants.actuel,
      store,
      dossier: dossierCourant,
    }
  }

  function verifierCorpusCourant(capture: ReturnType<typeof capturerCorpusCourant>): void {
    if (
      !contextesDistants.estGenerationCourante(capture.generation) ||
      store !== capture.store ||
      dossierCourant !== capture.dossier
    ) {
      throw new Error('Le corpus a changé pendant la commande.')
    }
  }

  /** Installe un store local après la fermeture réussie de l'ancien contexte. */
  function finaliserBasculeLocale(
    nouveauStore: CorpusStore,
    dir: string,
    preparation: PreparationOuvertureCorpus,
  ): OuvertureCorpus {
    const corpus = nouveauStore.finaliserOuverture(preparation)
    ajouterRecent(dir)
    store.viderApercusOperationTheme()
    store = nouveauStore
    contextesDistants.remplacer(null)
    dossierCourant = dir
    if (exemplesLocaux.reconnaitre(dir)) exemplesLocaux.selectionner(dir)
    contexteCharge = true
    return { dir, nom: corpus.nom?.trim() || basename(dir), corpus }
  }

  const transitionsLocales = creerTransitionsLocales({
    exemples: exemplesLocaux,
    verifierCible: verifierCibleLocale,
    fermerContexteActuel,
    finaliser: finaliserBasculeLocale,
  })

  /** Prépare la cible sans l'écrire, puis ferme l'ancien contexte avant le commit. */
  const changerDossier = (dir: string) =>
    transitionner(() => transitionsLocales.ouvrirDossier(dir))

  const preparationsFichier = new Map<string, { chemin: string; contenu: string; store: CorpusStore; preparation: PreparationOuvertureCorpus }>()
  ipcMain.handle('ouverture:choisir', async (e) => {
    const choix = await montrerOuvrir(e, { properties: ['openFile'], filters: [{ name: 'Corpus Sonal (.crp)', extensions: ['crp'] }] })
    return choix.canceled ? null : choix.filePaths[0] ?? null
  })
  ipcMain.handle('ouverture:preparer', (e, source: string): CibleOuvertureFichier => {
    const lecture = lireFichierCorpus(source)
    const idMiroir = compteDuMiroir(source, racineMiroirs)
    if (idMiroir !== null) {
      const gitlab = coffre.listerDestinationsGitLab().some((c) => c.id === idMiroir)
      const connu = gitlab || coffre.lister().some((c) => c.id === idMiroir)
      if (!connu) throw new Error('Ce fichier appartient à un miroir géré sans compte connu. Son ouverture locale est refusée.')
      if (contextesDistants.actuel?.id === idMiroir) return { type: 'deja-ouvert' }
      return { type: 'distant', id: idMiroir, fournisseur: gitlab ? 'gitlab' : 'webdav' }
    }
    if (lecture.classification.type === 'v1') return { type: 'migration', chemin: lecture.chemin }
    if (exemplesLocaux.estApprentissage(dirname(lecture.chemin))) {
      e.sender.send('exemples:rattache', dirname(lecture.chemin))
      majMenu()
      return { type: 'apprentissage' }
    }
    if (contexteCharge && !contextesDistants.actuel && cheminCanonique(dossierCourant) === dirname(lecture.chemin)) {
      ajouterRecent(dossierCourant)
      return { type: 'deja-ouvert' }
    }
    verifierCibleLocale(dirname(lecture.chemin))
    const cible = new CorpusStore(dirname(lecture.chemin), true)
    const preparation = cible.preparerOuverture()
    if (preparationsFichier.size >= 16) preparationsFichier.clear()
    const jeton = `ouv-${Date.now()}-${Math.random().toString(36).slice(2)}`
    preparationsFichier.set(jeton, { chemin: lecture.chemin, contenu: lecture.contenu, store: cible, preparation })
    return { type: 'local', jeton, manquants: lecture.manquants }
  })
  ipcMain.handle('ouverture:annuler', (_e, jeton: string) => { preparationsFichier.delete(jeton) })
  ipcMain.handle('ouverture:finaliser', (_e, jeton: string) => transitionner(async () => {
    const cible = preparationsFichier.get(jeton)
    if (!cible) throw new Error('Cette ouverture a expiré. Choisissez de nouveau le fichier.')
    preparationsFichier.delete(jeton)
    return executerTransitionPreparee(() => {
      verifierCibleLocale(dirname(cible.chemin))
      if (lireFichierCorpus(cible.chemin).contenu !== cible.contenu) throw new Error('Le corpus cible a changé pendant la préparation.')
      return cible.preparation
    }, fermerContexteActuel, (preparation) => finaliserBasculeLocale(cible.store, dirname(cible.chemin), preparation))
  }))

  ipcMain.handle('corpus:ouvrir', () => store.ouvrir())
  /** Indicateur pour l'UI : le corpus courant est-il un miroir distant ?
   *  (`distant` = id du compte ; null = corpus local.)
   *  Une capacité signalée, jamais un type de transport dispatché. */
  ipcMain.handle('corpus:dossierCourant', () => {
    const corpus = store.ouvrir()
    return {
      dir: dossierCourant,
      nom: corpus.nom?.trim() || basename(dossierCourant),
      distant: contextesDistants.actuel?.id ?? null,
    }
  })
  ipcMain.handle('application:ouvrirKitPedagogique', () => ouvrirKitPedagogique())
  ipcMain.handle('application:ouvrirDocumentation', (_e, entree: unknown) => {
    if (entree !== 'guide' && entree !== 'faq' && entree !== 'pseudonymisation') throw new Error('Entrée d’aide inconnue.')
    return ouvrirDocumentation(entree)
  })
  ipcMain.handle('corpus:recents', (): EntreeRecent[] => {
    const recents = listerRecents()
    majMenu() // le sous-menu du menu applicatif suit la liste fraîche
    return recents
  })
  /** Liste fraîche des récents (locaux vivants + comptes distants du coffre).
   *  Écriture de retour pour purger les entrées mortes, `demo` préservé. */
  const listerRecents = (): EntreeRecent[] => {
    const s = lireSettings()
    // Ne garder que les corpus dont le DOSSIER existe encore et contient toujours un corpus.crp ;
    // un corpus supprimé à la main (dossier effacé ou vidé de son corpus.crp) ne doit plus apparaître dans « Récents » ;
    // au démarrage, le 1ᵉʳ récent ne doit pas être ré-amorcé en silence.
    const exemplesRecents = new Map<string, ExempleId>()
    const vivants = s.recents.filter((dir) => {
      const reconnu = exemplesLocaux.reconnaitre(dir)
      if (reconnu) {
        exemplesLocaux.rattacher(dir)
        if (reconnu.travail.usage === 'libre') exemplesRecents.set(dir, reconnu.travail.exemple)
      }
      return existsSync(join(dir, 'corpus.crp')) && !exemplesLocaux.estApprentissage(dir)
    })
    if (vivants.length !== s.recents.length) {
      const frais = lireSettings()
      frais.recents = vivants
      ecrireSettings(frais)
    }
    // Récents distants : fraîcheur = le compte existe toujours au coffre (équivalent du existsSync local).
    // Le nom vient du miroir (`corpus.crp`) si présent, sinon du dernier segment de l'URL.
    // Le chemin miroir n'est JAMAIS exposé comme dossier local.
    const comptes = new Map(coffre.lister().map((c) => [c.id, c]))
    const comptesGitLab = new Map(coffre.listerComptesGitLab().map((c) => [c.id, c]))
    const destinationsGitLab = new Map(
      coffre.listerDestinationsGitLab()
        .filter((destination) => comptesGitLab.has(destination.compteId))
        .map((destination) => [destination.id, destination]),
    )
    const distants = (s.recentsDistant ?? [])
      .filter((id) => comptes.has(id) || destinationsGitLab.has(id))
    if (distants.length !== (s.recentsDistant ?? []).length) {
      const frais = lireSettings()
      frais.recentsDistant = distants
      ecrireSettings(frais)
    }
    return [
      ...distants.map((id): EntreeRecent => {
        const compteWebDAV = comptes.get(id)
        const destinationGitLab = destinationsGitLab.get(id)
        const compteGitLab = destinationGitLab
          ? comptesGitLab.get(destinationGitLab.compteId)
          : undefined
        const nom = nomCorpusDistant(
          id,
          compteWebDAV
            ? nomDepuisAdresse(compteWebDAV.urlServeur)
            : destinationGitLab?.nomProjet || `Projet ${destinationGitLab?.projetId}`,
        )
        return {
          type: 'distant',
          id,
          nom,
          url: compteWebDAV?.urlServeur ?? compteGitLab?.urlInstance ?? '',
          ...(destinationGitLab ? { fournisseur: 'gitlab' as const } : {}),
        }
      }),
      ...vivants.map((dir): EntreeRecent => ({
        type: 'local', dir, nom: lireNomCorpus(dir),
        ...(exemplesRecents.has(dir) ? { exemple: exemplesRecents.get(dir) } : {}),
      })),
    ]
  }
  // Les récents distants dépendent du coffre (portée locale) : le crochet global
  // du menu est affecté ICI, après que `listerRecents` existe.
  majMenu = () => appliquerMenu(listerRecents(), ouvrirDocumentation, etatMenu)

  /** Retire un RACCOURCI des récents (local OU distant),
   *  sans jamais toucher aux données : ni le dossier disque, ni le serveur, ni le miroir. */
  ipcMain.handle('corpus:renommer', (_e, nom: string) =>
    transitionner(async () => executerDefinitions('corpus.renommer', (cible) => cible.poserNom(nom))),
  )
  ipcMain.handle('corpus:retirerRecent', (_e, entree: EntreeRecent) => {
    if (entree.type === 'distant') {
      const s = lireSettings()
      s.recentsDistant = (s.recentsDistant ?? []).filter((id) => id !== entree.id)
      ecrireSettings(s)
    } else {
      retirerRecent(entree.dir)
    }
    return true
  })
  ipcMain.handle('corpus:ouvrirDossier', (_e, dir: string) => changerDossier(dir))

  /** Le corpus courant a été supprimé sur disque (sentinelle CORPUS_SUPPRIME,
   *  interceptée côté preload) : bascule sur le PREMIER récent local encore
   *  vivant et contenant un corpus.crp (« le suivant devient courant », et
   *  ainsi de suite). Purge au passage les récents morts. Renvoie le nouveau
   *  courant, ou null s'il n'en reste aucun — le renderer repart d'un état
   *  vide (comme un premier lancement). */
  ipcMain.handle('corpus:apresSuppression', async (): Promise<OuvertureCorpus | null> => {
    const suivant = listerRecents().find((recent) => recent.type === 'local')
    if (!suivant || suivant.type !== 'local') return null
    return await changerDossier(suivant.dir)
  })
  ipcMain.handle('corpus:choisirDossier', async (e) => {
    const r = await montrerOuvrir(e, { properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled || r.filePaths.length === 0) return null
    const dir = r.filePaths[0]
    if (exemplesLocaux.estApprentissage(dir)) {
      e.sender.send('exemples:rattache', dir)
      majMenu()
      return null
    }
    return changerDossier(dir)
  })
  /** Vérifie si un dossier est DÉJÀ un corpus (modale « Nouveau corpus… »).
   *  Sans effet de bord : on ne bascule pas le store, on ne crée rien. */
  ipcMain.handle('corpus:verifierNouveau', (_e, dir: string) => ({
    dejaCorpus: existsSync(join(dir, 'corpus.crp')),
  }))
  /** Crée ou ouvre un corpus ordinaire avec le nom saisi.
   *  Pour un exemple, exige une nouvelle destination et installe le point de départ. */
  ipcMain.handle('corpus:creerNouveau', (_e, dir: string, nom: string, exemple?: InstallationExemple) =>
    transitionner(() => transitionsLocales.creerNouveau(dir, nom, exemple)),
  )
  // Session id aléatoire PAR LANCEMENT (portée du bloc corpus entier).
  const SESSION_ID = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

  /** Exécute une mutation de DÉFINITIONS.
   *
   *  Chaque appelant nomme son geste : le dispatch refuse alors, sur GitLab,
   *  tout ce qui relit les entretiens publiés ou retire un entretien — y compris
   *  par appel IPC direct. Le calcul se fait sur une base fraîche, dans un store
   *  de préparation : le store du miroir n'est jamais la cible de la mutation.
   *  Les refus (`Error`) remontent à la bannière renderer via l'exception IPC. */
  function executerDefinitions<T>(
    geste: GesteCorpus,
    fn: (cible: CorpusStore) => T,
    regleASupprimer?: string,
  ): Promise<T> | T {
    const execution = executerContexteCommun((contexte) => {
      if (contexte instanceof ContexteGitLab) {
        return contexte.executerDefinitions(geste, fn).then((resultat) => resultat.valeur)
      }
      exigerGeste('webdav', geste)
      if (porteeGeste(geste) === 'suppression-definition') {
        return contexte.executerSuppressionDefinitions(() => fn(store), regleASupprimer)
      }
      return contexte.executerDefinitions(() => fn(store))
    })
    if (!execution) {
      exigerGeste('local', geste)
      return fn(store)
    }
    return execution.then((resultat) => {
      if (!resultat.courant) {
        throw new Error('Le corpus a changé pendant la commande.')
      }
      return resultat.valeur
    })
  }

  /** Une exception IPC perdrait la cible de la réservation. */
  async function supprimerDefinition(geste: GesteCorpus, mutation: (cible: CorpusStore) => import('../shared/format').ResultatSuppression) {
    try {
      return await executerDefinitions(geste, mutation)
    } catch (e) {
      if (e instanceof RefusReservationEntretien) return { ok: false, usages: 0, refus: e.refus }
      throw e
    }
  }

  /** Fournisseur du corpus courant, pour un refus nommé. */
  function fournisseurCourant(): FournisseurCorpus {
    const contexte = contextesDistants.actuel
    if (contexte instanceof ContexteGitLab) return 'gitlab'
    if (contexte) return 'webdav'
    return 'local'
  }

  const handlersThemes = creerHandlersOperationsThemes({
    store: () => store,
    fournisseur: fournisseurCourant,
    gitlab: {
      analyser: (demande, precedent) => executerGitLab((contexte) => contexte.analyserOperationTheme(demande, precedent)),
      details: (id, entretien) => executerGitLab(async (contexte) => contexte.detailsOperationTheme(id, entretien)),
      executer: (id, demande, options, progression) =>
        executerGitLab((contexte) => contexte.executerOperationTheme(id, demande, options, progression)),
      lireSuivi: () => executerGitLab(async (contexte) => contexte.lireSuiviOperationTheme()),
      preparerReprise: (id) => executerGitLab((contexte) => contexte.preparerRepriseOperationTheme(id)),
      reconcilier: (id) => executerGitLab((contexte) => contexte.reconcilierOperationTheme(id)),
      abandonner: (id) => executerGitLab(async (contexte) => contexte.abandonnerOperationTheme(id)),
    },
    webdav: {
      analyser: (demande, operationPrecedente) => {
        const execution = executerIntentionDistante((contexte) => contexte.analyserOperationTheme(demande, operationPrecedente))
        if (!execution) throw new Error('Aucun contexte WebDAV courant.')
        return execution
      },
      details: (operationId, entretienId) => {
        const execution = executerIntentionDistante(async (contexte) => contexte.detailsOperationTheme(operationId, entretienId))
        if (!execution) throw new Error('Aucun contexte WebDAV courant.')
        return execution
      },
      executer: (id, demande, options, progression) => {
        const execution = executerIntentionDistante((contexte) => contexte.executerOperationTheme(id, demande, options, progression))
        if (!execution) throw new Error('Aucun contexte WebDAV courant.')
        return execution
      },
      lireSuivi: () => {
        const execution = executerIntentionDistante(async (contexte) => contexte.lireSuiviOperationTheme())
        if (!execution) throw new Error('Aucun contexte WebDAV courant.')
        return execution
      },
      preparerReprise: (id) => {
        const execution = executerIntentionDistante((contexte) => contexte.preparerRepriseOperationTheme(id))
        if (!execution) throw new Error('Aucun contexte WebDAV courant.')
        return execution
      },
      reconcilier: (id) => {
        const execution = executerIntentionDistante((contexte) => contexte.reconcilierOperationTheme(id))
        if (!execution) throw new Error('Aucun contexte WebDAV courant.')
        return execution
      },
      abandonner: (id) => {
        const execution = executerIntentionDistante(async (contexte) => contexte.abandonnerOperationTheme(id))
        if (!execution) throw new Error('Aucun contexte WebDAV courant.')
        return execution
      },
    },
    progression: (etat) => {
      for (const fenetre of BrowserWindow.getAllWindows()) {
        if (!fenetre.isDestroyed()) fenetre.webContents.send('corpus:progressionOperationTheme', etat)
      }
    },
  })
  ipcMain.handle('corpus:analyserOperationTheme', (_e, demande: DemandeOperationTheme, operationPrecedente?: string) =>
    handlersThemes.analyser(demande, operationPrecedente))
  ipcMain.handle('corpus:detailsOperationTheme', (_e, operationId: string, entretienId: string) =>
    handlersThemes.details(operationId, entretienId))
  ipcMain.handle('corpus:executerOperationTheme', (_e, operationId: string, demande: DemandeOperationTheme, options: OptionsExecutionOperationTheme) =>
    handlersThemes.executer(operationId, demande, options))
  ipcMain.handle('corpus:lireSuiviOperationTheme', () => handlersThemes.lireSuivi())
  ipcMain.handle('corpus:preparerRepriseOperationTheme', (_e, id: string) => handlersThemes.preparerReprise(id))
  ipcMain.handle('corpus:reconcilierOperationTheme', (_e, id: string) => handlersThemes.reconcilier(id))
  ipcMain.handle('corpus:abandonnerOperationTheme', (_e, id: string) => handlersThemes.abandonner(id))

  /** Opération réservée au corpus GitLab courant. Un corpus local ou un autre
   *  fournisseur ne l'a pas : le refus est nommé, jamais silencieux. */
  function executerGitLab<T>(
    operation: (contexte: ContexteGitLab) => Promise<T>,
  ): Promise<T> {
    const execution = executerContexteCommun((contexte) => {
      if (!(contexte instanceof ContexteGitLab)) {
        throw new Error('Cette opération n’est disponible que sur un corpus GitLab.')
      }
      return operation(contexte)
    })
    if (!execution) throw new Error('Ce corpus distant n’est pas un corpus GitLab.')
    return execution.then((resultat) => {
      if (!resultat.courant) throw new Error('Le corpus a changé pendant la commande.')
      return resultat.valeur
    })
  }

  /** Source d'un item de recueil : un passage renvoie à un repère d'entretien
   *  publié, et le geste qui le reprend en dépend. */
  function sourceRecueil(commande: CommandeRecueils): SourcePassageRecueil | null {
    if (
      (commande.type === 'inserer-item' || commande.type === 'modifier-item') &&
      commande.item.type === 'passage'
    ) {
      return commande.item.source
    }
    return null
  }

  /** Lecture pure du miroir issu du dernier tirage en corpus distant.
   *  Elle ne contacte pas le serveur et n'ouvre aucune session d'écriture. */
  ipcMain.handle('corpus:lireEntretien', (_e, id: string) => store.lireEntretien(id))

  /** Ouverture réservée à l'éditeur, avec statut d'accès obligatoire. */
  ipcMain.handle(
    'corpus:ouvrirEntretienPourEdition',
    async (_e, id: string, reprise?: string): Promise<OuvertureEntretienEdition> => {
      if (reprise !== undefined && (!contextesDistants.actuel || !estContexteNextcloud(contextesDistants.actuel))) {
        throw new Error('Rouvrez l’entretien dans son corpus Nextcloud pour vérifier la réservation.')
      }
      if (contextesDistants.actuel instanceof ContexteGitLab) {
        const execution = executerContexteCommun((contexte) =>
          contexte.ouvrirEntretienPourEdition(id))
        if (!execution) throw new Error('Le corpus GitLab a été remplacé.')
        const resultat = await execution
        if (!resultat.courant) {
          throw new Error("Le corpus a changé pendant l'ouverture de l'entretien.")
        }
        return resultat.valeur
      }
      const execution = executerContexteDistant((contexte) =>
        contexte.ouvrirEntretienPourEdition(id, reprise))
      if (!execution) {
        const lecture = store.ouvrirEntretienPourEdition(id)
        return lecture.ok ? { ...lecture, acces: 'edition' } : lecture
      }
      const resultat = await execution
      if (!resultat.courant) {
        throw new Error("Le corpus a changé pendant l'ouverture de l'entretien.")
      }
      return resultat.valeur
    },
  )

  /** Fermeture : publication finale puis libération. */
  ipcMain.handle(
    'corpus:fermerEntretien',
    async (_e, id: string): Promise<ResultatFermetureSession> => {
      if (contextesDistants.actuel instanceof ContexteGitLab) {
        const execution = executerContexteCommun<{ fermee: boolean; raison?: string }>(
          (contexte) => contexte.fermerEntretien(id),
        )
        if (!execution) throw new Error('Le corpus GitLab a été remplacé.')
        const resultat = await execution
        if (!resultat.courant) {
          throw new Error("Le corpus a changé pendant la fermeture de l'entretien.")
        }
        if (resultat.valeur.fermee) {
          relaisMediaDistant.invaliderEntretien(id)
          return { fermee: true }
        }
        return { fermee: false, raison: 'publication', message: resultat.valeur.raison }
      }
      const execution = executerContexteDistant((contexte) =>
        contexte.fermerEntretien(id))
      if (!execution) {
        store.revoquerEcritureEntretien(id)
        return { fermee: true }
      }
      const resultat = await execution
      if (!resultat.courant) {
        throw new Error("Le corpus a changé pendant la fermeture de l'entretien.")
      }
      return resultat.valeur
    },
  )

  /** État de session (poll UI) : publication en attente ? */
  ipcMain.handle('distant:etatSession', (_e, id: string): EtatSessionPublic => {
    const contexte = contextesDistants.actuel
    if (estContexteNextcloud(contexte)) return contexte.sessions.etat(id)
    if (contexte instanceof ContexteGitLab) {
      const etat = contexte.etatSession(contexte.ressourceEntretien(id))
      if (etat.etat === 'edition') {
        return {
          etat: 'a-nous',
          dernierPubli: null,
          sale: etat.revision > etat.revisionPubliee,
        }
      }
      if (etat.etat === 'degrade') {
        return etat.raison
          ? { etat: 'degrade', raison: etat.raison }
          : { etat: 'degrade' }
      }
    }
    return { etat: 'aucune' }
  })
  ipcMain.handle('corpus:revaliderSession', async (_e, id: string): Promise<EtatSessionPublic> => {
    const contexte = contextesDistants.actuel
    if (!(contexte instanceof ContexteGitLab)) return { etat: 'aucune' }
    await contexte.revaliderSessions()
    const etat = contexte.etatSession(contexte.ressourceEntretien(id))
    if (etat.etat === 'edition') {
      return {
        etat: 'a-nous',
        dernierPubli: null,
        sale: etat.revision > etat.revisionPubliee,
      }
    }
    return etat.etat === 'degrade'
      ? { etat: 'degrade', raison: etat.raison }
      : { etat: 'aucune' }
  })
  ipcMain.handle('corpus:ecrireEntretien', async (_e, id: string, p: PayloadEntretien) => {
    const contexte = contextesDistants.actuel
    if (contexte instanceof ContexteGitLab) {
      const etat = contexte.etatSession(contexte.ressourceEntretien(id))
      if (etat.etat !== 'edition') {
        throw new Error('La session GitLab ne permet pas cette écriture.')
      }
      const now = store.ecrireEntretien(id, p)
      await contexte.marquerSessionSale(contexte.ressourceEntretien(id))
      return now
    }
    if (!contexte) store.exigerSessionLocaleEcriture(id)
    if (estContexteNextcloud(contexte)) contexte.exigerEcritureEntretien(id)
    const now = store.ecrireEntretien(id, p)
    if (estContexteNextcloud(contexte)) contexte.sessions.noterSale(id)
    return now
  })
  ipcMain.handle(
    'corpus:preserverEntretienDegrade',
    async (_e, id: string, p: PayloadEntretien): Promise<boolean> => {
      const contexte = contextesDistants.actuel
      if (estContexteNextcloud(contexte)) {
        return contexte.sessions.preserverRecuperation(id, p)
      }
      if (contexte instanceof ContexteGitLab) {
        try {
          contexte.store.ecrireEntretien(id, p)
          return await contexte.preserverSessionDegrade(contexte.ressourceEntretien(id))
        } catch {
          return false
        }
      }
      return false
    },
  )
  ipcMain.handle('corpus:creerEntretienVide', (_e, titre: string) =>
    executerSelonFournisseur(
      (contexte) => contexte.transactions.creerEntretienVide(titre),
      (contexte) => {
        exigerGeste('gitlab', 'entretien.creer')
        return contexte.creerEntretienVide(titre)
      },
    ) ?? store.creerEntretienVide(titre),
  )
  ipcMain.handle('corpus:renommerEntretien', (_e, id: string, titre: string) =>
    executerDefinitions('entretien.renommer', (cible) => cible.renommerEntretien(id, titre)),
  )
  ipcMain.handle('corpus:trierEntretiens', (_e, mode: ModeTriEntretiens) => {
    if (!['alpha', 'ajout', 'modif', 'longueur'].includes(mode)) {
      throw new Error('Mode de tri des entretiens inconnu.')
    }
    if (mode === 'modif' || mode === 'longueur') {
      // Le tri de contenu se fait sur un corpus calme : le contexte GitLab
      // refuse un entretien tenu, de notre application comme d'un autre poste.
      if (fournisseurCourant() === 'gitlab') {
        return executerGitLab((contexte) => contexte.trierEntretiens(mode))
      }
      exigerGeste(fournisseurCourant(), gestureTri(mode))
      return executerIntentionDistante((contexte) =>
        contexte.transactions.trierEntretiens(mode))
        ?? store.trierEntretiens(mode)
    }
    return executerDefinitions(gestureTri(mode), (cible) => cible.trierEntretiens(mode))
  })
  /** Suppression : DOUBLE VERROU distant (corpus PUIS entretien, ordre canonique ;
   *  publication corpus d'abord, MOVE serveur ensuite), ou directe en local.
   *  Défense en profondeur : si NOUS tenions encore la session de cet entretien,
   *  il faut la fermer d'abord (publication puis libération, ordre invariant) ;
   *  sinon, ce serait notre propre verrou qui bloquerait la suppression. */
  ipcMain.handle('corpus:analyserSuppressionEntretien', (_e, id: string) => {
    exigerGeste(fournisseurCourant(), 'entretien.analyser-suppression')
    // GitLab calcule l'aperçu sur le corpus publié, pas sur le miroir.
    if (fournisseurCourant() === 'gitlab') {
      return executerGitLab((contexte) => contexte.analyserSuppressionEntretien(id))
    }
    return store.analyserSuppressionEntretien(id)
  })
  ipcMain.handle('corpus:supprimerEntretien', async (
    _e,
    id: string,
    impactAttendu?: ImpactSuppressionEntretien,
  ) => {
    const magasin = store
    exigerGeste(fournisseurCourant(), 'entretien.supprimer')
    if (fournisseurCourant() === 'gitlab') {
      return executerGitLab((contexte) => contexte.supprimerEntretien(id, impactAttendu))
    }
    const execution = executerContexteDistant(async (contexte) => {
      magasin.revoquerEcritureEntretien(id)
      const fermeture = await contexte.sessions.fermer(id)
      if (!fermeture.fermee) {
        if (contexte.sessions.etat(id).etat === 'a-nous') {
          magasin.autoriserEcritureEntretien(id)
        }
        throw new Error(
          `Suppression impossible : session non fermée (${fermeture.raison}).`,
        )
      }
      return contexte.transactions.supprimerEntretien(id, impactAttendu)
    })
    if (!execution) return magasin.supprimerEntretien(id, impactAttendu)
    const resultat = await execution
    if (!resultat.courant) throw new Error('Le corpus a changé pendant la commande.')
    return resultat.valeur
  })
  ipcMain.handle(
    'corpus:importer',
    (_e, titre: string, payload: PayloadImportEntretien, codebook: Categorie[], variables: Variable[], reglesAnon: RegleAnon[]) =>
      executerSelonFournisseur(
        (contexte) => contexte.transactions.importerEntretien(
          titre,
          payload,
          codebook,
          variables,
          reglesAnon,
        ),
        (contexte) => {
          exigerGeste('gitlab', 'entretien.importer')
          return contexte.importerEntretien(
            titre,
            payload,
            codebook,
            variables,
            reglesAnon,
          )
        },
      ) ?? store.importerEntretien(titre, payload, codebook, variables, reglesAnon),
  )

  // Codebook (thèmes) — définitions : sous transaction en distant.
  ipcMain.handle('corpus:ajouterCategorie', (_e, nom: string, parent: string | null) =>
    executerDefinitions('theme.creer', (cible) => cible.ajouterCategorie(nom, parent)),
  )
  ipcMain.handle('corpus:modifierCategorie', (_e, ids: string | string[], patch: PatchCategorie) =>
    executerDefinitions('theme.modifier', (cible) => cible.modifierCategorie(ids, patch)),
  )
  ipcMain.handle('corpus:importerThemes', (_e, themes: unknown) =>
    executerDefinitions('theme.creer', (cible) => cible.importerThemes(themes)),
  )
  ipcMain.handle('corpus:deplacerCategorie', (_e, id: string, sens: -1 | 1) =>
    executerDefinitions('theme.deplacer', (cible) => cible.deplacerCategorie(id, sens)),
  )
  ipcMain.handle('corpus:migrerCategorie', (_e, ids: string | string[], nouveauParent: string | null) =>
    executerDefinitions('theme.migrer', (cible) => cible.migrerCategorie(ids, nouveauParent)),
  )
  ipcMain.handle('corpus:supprimerCategorie', (_e, ids: string | string[], exceptId?: string, avecCodages?: boolean) => {
    if (exceptId !== undefined) throw new Error('Enregistrez et fermez l’entretien avant de supprimer ce thème.')
    // Retirer des codages dans plusieurs entretiens n'est possible que sur un corpus local.
    if (avecCodages && contextesDistants.actuel) {
      throw new Error('Un thème utilisé dans d’autres entretiens ne peut pas être supprimé depuis un corpus partagé.')
    }
    if (contextesDistants.actuel instanceof ContexteGitLab) {
      return executerGitLab((contexte) =>
        contexte.executerDefinitions(
          'theme.supprimer',
          (cible) => cible.supprimerCategorie(ids),
        )).then((resultat) => resultat.valeur)
    }
    return supprimerDefinition(
      'theme.supprimer',
      (cible) => cible.supprimerCategorie(ids, exceptId, avecCodages),
    )
  })
  ipcMain.handle('corpus:usagesParCategorie', (_e, exceptId?: string) => store.usagesParCategorie(exceptId))

  // Catégories de note (définitions corpus) : lecture simple, mutations sous transaction, comme les autres définitions.
  ipcMain.handle('corpus:categoriesNote', () => store.categoriesNote())
  ipcMain.handle('corpus:ajouterCategorieNote', (_e, nom: string, couleur: string) =>
    executerDefinitions('note.creer-categorie', (cible) => cible.ajouterCategorieNote(nom, couleur)),
  )
  ipcMain.handle('corpus:renommerCategorieNote', (_e, id: string, nom: string) =>
    executerDefinitions('note.renommer-categorie', (cible) => cible.renommerCategorieNote(id, nom)),
  )
  ipcMain.handle('corpus:majCouleurCategorieNote', (_e, id: string, couleur: string) =>
    executerDefinitions('note.colorer-categorie', (cible) => cible.majCouleurCategorieNote(id, couleur)),
  )
  ipcMain.handle('corpus:supprimerCategorieNote', (_e, id: string) =>
    executerDefinitions('note.supprimer-categorie', (cible) => cible.supprimerCategorieNote(id)),
  )
  ipcMain.handle('corpus:compterUsagesCategorieNote', (_e, id: string) =>
    store.compterUsagesCategorieNote(id),
  )
  ipcMain.handle('corpus:resumesThematiques', () => store.resumesThematiques())
  ipcMain.handle('corpus:recueilsCommander', async (_e, commande: CommandeRecueils) => {
    const magasin = store
    const geste = gestureRecueil(commande)
    const source = sourceRecueil(commande)
    // Un recueil qui reprend un passage lit un entretien publié : sur GitLab, ce
    // geste passe par une transaction qui garde cette source, et sa validation
    // ne doit rien demander au miroir.
    if (contextesDistants.actuel instanceof ContexteGitLab) {
      return executerGitLab((contexte) => {
        const preparer = (cible: CorpusStore) => cible.recueilsCommander(commande)
        if (!source) return contexte.executerDefinitions(geste, preparer)
        return contexte.executerDefinitionsAvecSources(
          geste,
          preparer,
          () => [source.entretienId],
        )
      }).then((resultat) => resultat.valeur)
    }
    if (source && !magasin.reperePassageExiste(source.entretienId, source.repereId)) {
      throw new Error("Le repère du passage n'a pas été enregistré dans l'entretien.")
    }
    exigerGeste(fournisseurCourant(), geste)
    const execution = executerContexteDistant(async (contexte) => {
      if (source && contexte.sessions.idsTenus().includes(source.entretienId)) {
        const publication = await contexte.publierEntretien(source.entretienId)
        if (!publication.ok) {
          throw new Error(
            `Le passage n'a pas été publié (${publication.raison ?? 'échec inconnu'}).`,
          )
        }
      }
      return contexte.executerDefinitions(() => magasin.recueilsCommander(commande))
    })
    if (!execution) return magasin.recueilsCommander(commande)
    const resultat = await execution
    if (!resultat.courant) throw new Error('Le corpus a changé pendant la commande.')
    return resultat.valeur
  })
  ipcMain.handle('corpus:tableaubordCommander', (_e, commande: CommandeTableauBord) =>
    executerDefinitions('tableau-bord.modifier', (cible) => cible.tableaubordCommander(commande)),
  )
  ipcMain.handle('corpus:lexicoCommander', (_e, commande: CommandeTraitementsLexico) =>
    executerDefinitions('lexico.modifier-traitements', (cible) => cible.traitementsLexicoCommander(commande)),
  )
  ipcMain.handle('corpus:lexicoExporterTableau', async (
    e,
    demande: { nom: string; contenu: string; format: 'csv' | 'tsv' },
  ) => {
    if (!demande || typeof demande.nom !== 'string' || typeof demande.contenu !== 'string'
      || (demande.format !== 'csv' && demande.format !== 'tsv')) {
      throw new Error('La demande d’export Lexico est invalide.')
    }
    if (Buffer.byteLength(demande.contenu, 'utf8') > 50 * 1024 * 1024) {
      throw new Error('Le tableau à exporter dépasse 50 Mio.')
    }
    const extension = demande.format === 'csv' ? 'csv' : 'tsv'
    const nom = basename(demande.nom).replace(/[^a-zA-Z0-9._-]/g, '-') || `lexico.${extension}`
    const dossier = contextesDistants.actuel
      ? app.getPath('documents')
      : join(store.repertoire, 'resultats', 'lexico')
    if (!contextesDistants.actuel) mkdirSync(dossier, { recursive: true })
    const chemin = await choisirDestination(e, {
      title: 'Exporter le tableau Lexico',
      defaultPath: join(dossier, nom.endsWith(`.${extension}`) ? nom : `${nom}.${extension}`),
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    })
    if (!chemin) return { annule: true }
    mkdirSync(dirname(chemin), { recursive: true })
    ecrireFichierAtomique(chemin, demande.contenu)
    return { annule: false, chemin }
  })
  ipcMain.handle('corpus:analysesCroiseesExporter', async (
    e,
    demande: { nom: string; contenu: string; format: 'csv' | 'tsv' },
  ) => {
    if (!demande || typeof demande.nom !== 'string' || typeof demande.contenu !== 'string'
      || (demande.format !== 'csv' && demande.format !== 'tsv')) {
      throw new Error('La demande d’export des analyses croisées est invalide.')
    }
    if (Buffer.byteLength(demande.contenu, 'utf8') > 50 * 1024 * 1024) {
      throw new Error('Le tableau à exporter dépasse 50 Mio.')
    }
    const extension = demande.format
    const nom = basename(demande.nom).replace(/[^a-zA-Z0-9._-]/g, '-') || `analyses-croisees.${extension}`
    const dossier = contextesDistants.actuel
      ? app.getPath('documents')
      : join(store.repertoire, 'resultats', 'analyses-croisees')
    if (!contextesDistants.actuel) mkdirSync(dossier, { recursive: true })
    const chemin = await choisirDestination(e, {
      title: 'Exporter les analyses croisées',
      defaultPath: join(dossier, nom.endsWith(`.${extension}`) ? nom : `${nom}.${extension}`),
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    })
    if (!chemin) return { annule: true }
    mkdirSync(dirname(chemin), { recursive: true })
    ecrireFichierAtomique(chemin, demande.contenu)
    return { annule: false, chemin }
  })
  ipcMain.handle('corpus:syntheseExporterTxt', async (
    e,
    demande: { nom: string; contenu: string },
  ) => {
    if (!demande || typeof demande.nom !== 'string' || typeof demande.contenu !== 'string') {
      throw new Error('La demande d’export de la synthèse est invalide.')
    }
    if (Buffer.byteLength(demande.contenu, 'utf8') > 50 * 1024 * 1024) {
      throw new Error('La synthèse à exporter dépasse 50 Mio.')
    }
    const nom = basename(demande.nom).replace(/[^a-zA-Z0-9._-]/g, '-') || 'synthese.txt'
    const dossier = contextesDistants.actuel
      ? app.getPath('documents')
      : join(store.repertoire, 'resultats', 'synthese')
    if (!contextesDistants.actuel) mkdirSync(dossier, { recursive: true })
    const chemin = await choisirDestination(e, {
      title: 'Exporter la synthèse',
      defaultPath: join(dossier, nom.endsWith('.txt') ? nom : `${nom}.txt`),
      filters: [{ name: 'Texte', extensions: ['txt'] }],
    })
    if (!chemin) return { annule: true }
    mkdirSync(dirname(chemin), { recursive: true })
    ecrireFichierAtomique(chemin, demande.contenu)
    return { annule: false, chemin }
  })
  ipcMain.handle('corpus:casCommander', (_e, commande: CommandeCas) => {
    const magasin = store
    const geste = gestureCas(commande)
    // Sur GitLab, une commande CAS se prépare sur l'instantané Git : les
    // entretiens publiés qu'elle contrôle sont gardés dans le même commit, et
    // aucun repère n'est validé sur le miroir.
    if (contextesDistants.actuel instanceof ContexteGitLab) {
      return executerGitLab((contexte) => {
        const preparer = (cible: CorpusStore) => cible.casCommander(commande)
        const deduire = deduireSourcesCas(commande)
        if (!deduire) return contexte.executerDefinitions(geste, preparer)
        return contexte.executerDefinitionsAvecSources(geste, preparer, deduire)
      }).then((resultat) => resultat.valeur)
    }
    exigerGeste(fournisseurCourant(), geste)
    const execution = executerIntentionDistante((contexte) =>
      executerCommandeCas(commande, {
        sessionsTenues: () => contexte.sessions.idsTenus(),
        publierEntretien: (entretienId) => contexte.publierEntretien(entretienId),
        verifierReferencesPubliees: (references) =>
          contexte.transactions.verifierReferencesPassagesPubliees(references),
        repereExiste: (entretienId, repereId) =>
          magasin.reperePassageExiste(entretienId, repereId),
        executerDefinitions: () =>
          contexte.executerDefinitions(() => magasin.casCommander(commande)),
        executerDefinitionsAvecSources: () =>
          contexte.transactions.executerDefinitionsAvecSources(
            () => Object.keys(magasin.ouvrir().membership),
            () => magasin.casCommander(commande),
          ),
      }))
    if (execution) return execution
    return executerCommandeCas(commande, {
      sessionsTenues: () => [],
      publierEntretien: async () => ({ ok: true }),
      repereExiste: (entretienId, repereId) =>
        magasin.reperePassageExiste(entretienId, repereId),
      executerDefinitions: () => magasin.casCommander(commande),
    })
  })
  ipcMain.handle('corpus:reglesAnon', () => store.reglesAnon())
  ipcMain.handle('corpus:scanAnon', () => store.scanAnon())
  ipcMain.handle('corpus:notesInventaire', () => store.notesInventaire())
  ipcMain.handle('corpus:notesCommander', (
    _e,
    commande: CommandeNotes,
  ) => {
    exigerGeste(fournisseurCourant(), 'note.editer')
    validerCommandeNotes(commande)
    return store.notesCommander(commande, true)
  })
  ipcMain.handle('corpus:inventaireIdentitesLocuteurs', () => store.inventaireIdentitesLocuteurs())
  ipcMain.handle('corpus:locuteursInventaire', () => store.locuteursInventaire())
  ipcMain.handle('corpus:detailsLocuteursInventaire', async (_e, pourCorrection = false) => {
    if (typeof pourCorrection !== 'boolean') throw new Error('La demande de consultation est invalide.')
    if (!pourCorrection) return store.detailsLocuteursInventaire()
    const execution = executerContexteCommun(async (contexte) => {
      return contexte.lireDetailsLocuteursCorrection()
    })
    if (!execution) return store.detailsLocuteursInventaire()
    const resultat = await execution
    if (!resultat.courant) throw new Error('Le corpus a changé pendant la préparation.')
    return resultat.valeur
  })
  ipcMain.handle('corpus:corrigerLocuteurs', async (_e, commande: unknown) => {
    validerCommandeCorrectionLocuteurs(commande)
    exigerGeste(fournisseurCourant(), gesteCorrectionLocuteurs(commande))
    const execution = executerContexteCommun(async (contexte) => {
      return contexte.corrigerLocuteurs(commande)
    })
    if (!execution) return store.corrigerLocuteurs(commande)
    const resultat = await execution
    if (!resultat.courant) throw new Error('Le corpus a changé pendant la correction. Actualisez sa liste de locuteurs.')
    return resultat.valeur
  })
  ipcMain.handle('corpus:operationsAterminer', () => {
    const contexte = contextesDistants.actuel
    if (!contexte) return []
    const webdav = estContexteNextcloud(contexte) ? contexte : null
    return lireOperationsAterminer({
      locuteurs: webdav ? () => webdav.lireSuiviCorrectionLocuteurs() : undefined,
      themes: () => contexte.lireSuiviOperationTheme(),
      import: webdav ? () => webdav.lireSuiviImportCorrespondances() : undefined,
      renommage: () => contexte.lireSuiviRenommageAnon(),
      dissociation: () => contexte.lireSuiviDissociationAnon(),
      suppression: () => contexte.lireSuiviSuppressionAnon(),
      retrait: () => contexte.lireSuiviRetraitVarianteAnon(),
      'ajout-variante': webdav ? () => webdav.transactions.lireAjoutVariante() : undefined,
      publication: webdav ? () => webdav.transactions.lirePublicationEntretien() : undefined,
    })
  })
  ipcMain.handle('corpus:suiviCorrectionLocuteurs', async () => {
    const execution = executerContexteCommun(async (contexte) => estContexteNextcloud(contexte) ? contexte.lireSuiviCorrectionLocuteurs() : null)
    if (!execution) return null
    const resultat = await execution
    if (!resultat.courant) throw new Error('Le corpus a changé pendant la lecture du suivi.')
    return resultat.valeur
  })
  const agirCorrectionLocuteurs = async (id: unknown, action: 'verifier' | 'reprendre' | 'arreter') => {
    if (typeof id !== 'string' || !id.trim()) throw new Error('La correction demandée est invalide.')
    exigerGeste(fournisseurCourant(), `locuteurs.${action}-correction`)
    const execution = executerContexteDistant(async (contexte) => {
      if (action === 'verifier') { await contexte.reconcilierCorrectionLocuteurs(id); return null }
      if (action === 'arreter') { await contexte.arreterCorrectionLocuteurs(id); return null }
      return contexte.reprendreCorrectionLocuteurs(id)
    })
    if (!execution) throw new Error('Aucune correction distante à reprendre.')
    const resultat = await execution
    if (!resultat.courant) throw new Error('Le corpus a changé pendant la correction.')
    return resultat.valeur
  }
  ipcMain.handle('corpus:reprendreCorrectionLocuteurs', (_e, id: unknown) => agirCorrectionLocuteurs(id, 'reprendre'))
  ipcMain.handle('corpus:verifierCorrectionLocuteurs', (_e, id: unknown) => agirCorrectionLocuteurs(id, 'verifier'))
  ipcMain.handle('corpus:arreterCorrectionLocuteurs', (_e, id: unknown) => agirCorrectionLocuteurs(id, 'arreter'))
  ipcMain.handle('corpus:identifierParticipationAuNommage', (_e, demande: DemandeIdentificationLocuteur) => {
    exigerGeste(fournisseurCourant(), 'locuteurs.identifier-au-nommage')
    if (contextesDistants.actuel) return executerSelonFournisseur((c) => c.identifierParticipationAuNommage(demande), (c) => c.identifierParticipationAuNommage(demande))
    return store.identifierParticipationAuNommage(demande)
  })
  ipcMain.handle('corpus:rapprocherLocuteurDepuisEntretien', (_e, demande: DemandeRapprochementNommage) => {
    exigerGeste(fournisseurCourant(), 'locuteurs.rapprocher-depuis-entretien')
    if (contextesDistants.actuel) return executerSelonFournisseur((c) => c.rapprocherLocuteurDepuisEntretien(demande), (c) => c.rapprocherLocuteurDepuisEntretien(demande))
    return store.rapprocherLocuteurDepuisEntretien(demande)
  })
  ipcMain.handle('corpus:inventaireLocuteursDepuisEntretien', (_e, reference: ReferenceParticipation) => {
    exigerGeste(fournisseurCourant(), 'locuteurs.identifier-au-nommage')
    validerReferenceLocuteurOuvert(reference)
    if (contextesDistants.actuel) return executerSelonFournisseur((c) => c.inventaireLocuteursDepuisEntretien(reference), (c) => c.inventaireLocuteursDepuisEntretien(reference))
    return store.inventaireIdentitesLocuteurs()
  })
  // Les propositions lisent la copie de cet ordinateur : ni le serveur ni le verrou du corpus ne sont sollicités.
  // La confirmation d'un rapprochement relit, elle, l'état à jour.
  ipcMain.handle('corpus:propositionsLocuteursDepuisEntretien', () => {
    exigerGeste(fournisseurCourant(), 'locuteurs.identifier-au-nommage')
    return store.inventaireIdentitesLocuteurs()
  })
  ipcMain.handle('corpus:apercuRenommageLocuteurDepuisEntretien', (_e, reference: ReferenceParticipation) => {
    exigerGeste(fournisseurCourant(), 'locuteurs.renommer-depuis-entretien')
    validerReferenceLocuteurOuvert(reference)
    if (contextesDistants.actuel) return executerSelonFournisseur((c) => c.apercuRenommageLocuteurDepuisEntretien(reference), (c) => c.apercuRenommageLocuteurDepuisEntretien(reference))
    return store.inventaireIdentitesLocuteurs()
  })
  ipcMain.handle('corpus:renommerLocuteurDepuisEntretien', (_e, reference: ReferenceParticipation, commande: CommandeRenommageLocuteur) => {
    exigerGeste(fournisseurCourant(), 'locuteurs.renommer-depuis-entretien')
    validerReferenceLocuteurOuvert(reference); validerCommandeCorrectionLocuteurs(commande)
    if (contextesDistants.actuel) return executerSelonFournisseur((c) => c.renommerLocuteurDepuisEntretien(reference, commande), (c) => c.renommerLocuteurDepuisEntretien(reference, commande))
    return store.renommerLocuteurDepuisEntretien(reference, commande)
  })
  // Le nom saisi dans un entretien ne concerne que cet entretien : il suit le chemin d'une sauvegarde ordinaire.
  ipcMain.handle('corpus:renommerParticipationDepuisEntretien', async (_e, demande: DemandeRenommageParticipation) => {
    exigerGeste(fournisseurCourant(), 'locuteurs.renommer-participation')
    validerRenommageParticipation(demande)
    const id = demande.entretienId, contexte = contextesDistants.actuel
    if (contexte instanceof ContexteGitLab) {
      if (contexte.etatSession(contexte.ressourceEntretien(id)).etat !== 'edition') throw new Error('La session GitLab ne permet pas cette écriture.')
      const fichier = store.renommerParticipationLocale(demande)
      await contexte.marquerSessionSale(contexte.ressourceEntretien(id))
      return fichier
    }
    if (!contexte) store.exigerSessionLocaleEcriture(id)
    if (estContexteNextcloud(contexte)) contexte.exigerEcritureEntretien(id)
    const fichier = store.renommerParticipationLocale(demande)
    if (estContexteNextcloud(contexte)) contexte.sessions.noterSale(id)
    return fichier
  })
  ipcMain.handle('corpus:journalLister', () => store.journalCorpusLister())
  ipcMain.handle('corpus:journalAnnuler', (_e, id: string) => {
    if (!gesteAutorise(fournisseurCourant(), 'journal.annuler')) {
      return { ok: false, raison: 'L’annulation des actions du corpus distant n’est pas encore disponible.', temporaire: false }
    }
    return store.journalCorpusAnnuler(id)
  })
  ipcMain.handle('corpus:regleAnonParEntite', (_e, entite: string) =>
    estContexteNextcloud(contextesDistants.actuel)
      ? executerIntentionDistante(courant => courant.transactions.reglePourPartage(entite))
      : store.regleAnonParEntite(entite))
  const tablesCorrespondance = new TablesCorrespondance({ store: () => store, lecture: () => contextesDistants.actuel ? 'miroir' : 'local' })
  ipcMain.handle('corpus:apercuExportCorrespondances', (_e, options: OptionsTableCorrespondance) => tablesCorrespondance.preparerExport(options))
  ipcMain.handle('corpus:exporterCorrespondances', async (e, token: string, format: 'v2' | 'v1', confidentielConfirme: boolean, limitesConfirmees: boolean, v1Confirme: boolean) => {
    if (confidentielConfirme !== true || (format !== 'v2' && format !== 'v1') || (format === 'v1' && v1Confirme !== true)) throw new Error('Confirmez la confidentialité et les limites du format avant d’exporter.')
    const table = tablesCorrespondance.exportMemorise(token, limitesConfirmees)
    const contenu = format === 'v2' ? table : aplatirTableV1(table)
    const chemin = await choisirDestination(e, { defaultPath: `correspondances-${format}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (!chemin) return { annule: true }
    tablesCorrespondance.verifierDestination(token, chemin)
    ecrireFichierAtomique(chemin, JSON.stringify(contenu, null, 2))
    return { annule: false }
  })
  ipcMain.handle('corpus:apercuImportCorrespondances', async (_e, documents: DocumentCorrespondance[], corrections: CorrectionCorrespondance[] = []) => {
    const contexte = contextesDistants.actuel
    if (!contexte) return tablesCorrespondance.preparerImport(documents, corrections)
    const table = contexte instanceof ContexteGitLab ? lireTableImport(documents) : undefined
    const instantane = await contexte.instantaneCorrespondances(table?.ciblage)
    if (contextesDistants.actuel !== contexte) throw new Error('Le corpus a changé pendant l’aperçu. Recalculez-le.')
    return table
      ? { ...tablesCorrespondance.preparerImportGitLab(table, corrections, instantane), limiteEntretiens: MAX_ENTRETIENS_IMPORT_GITLAB }
      : { ...tablesCorrespondance.preparerImportWebDAV(documents, corrections, instantane), limiteEntretiens: MAX_ENTRETIENS_IMPORT_WEBDAV }
  })
  ipcMain.handle('corpus:importerCorrespondances', (_e, token: string, choix: Record<string, ChoixImportCorrespondance>, cibles: import('../shared/corpus/importCorrespondancesEntretiens').ChoixCibleCorrespondance[] = [], confirmees = false) => {
    const preparation = tablesCorrespondance.consommerImport(token, choix, cibles, confirmees)
    if (preparation.choixCibles.length) {
      if (preparation.store !== store) throw new Error('Le corpus a changé. Recalculez l’aperçu.')
      exigerGeste(fournisseurCourant(), 'anon.importer-cibles')
      const execution = executerContexteCommun((contexte) => contexte.importerCorrespondances(preparation))
      if (execution) return execution.then((resultat) => {
        if (!resultat.courant) throw new Error('Le corpus a changé pendant l’import. Consultez le corpus cible avant toute nouvelle tentative.')
        return resultat.valeur
      })
      return store.importerCorrespondancesEntretiens(preparation)
    }
    return executerDefinitions('anon.importer-regles', (cible) => {
      if (preparation.store !== store) throw new Error('Le corpus a changé. Recalculez l’aperçu avant d’importer.')
      return cible.importerDefinitionsAnon(preparation.lignes, preparation.choix, preparation.empreinte)
    })
  })
  ipcMain.handle('corpus:suiviImportCorrespondances', () => {
    const contexte = contextesDistants.actuel
    return estContexteNextcloud(contexte) ? contexte.lireSuiviImportCorrespondances() : null
  })
  ipcMain.handle('corpus:reprendreImportCorrespondances', (_e, operationId: string, confirmee: boolean) => {
    const contexte = contextesDistants.actuel
    if (!estContexteNextcloud(contexte)) throw new Error('La reprise ciblée exige le contexte WebDAV d’origine.')
    const execution = executerIntentionDistante((courant) => courant.reprendreImportCorrespondances(operationId, confirmee))
    if (!execution) throw new Error('Le contexte WebDAV a changé. Rouvrez le corpus cible.')
    return execution
  })
  const retraitsVarianteAnon = new RetraitsVarianteAnon({ store: () => store, local: () => !contextesDistants.actuel,
    exiger: () => exigerGeste(fournisseurCourant(), 'anon.retirer-variante') })
  const commandesRetrait = new CommandesRetraitVarianteAnon({ local: retraitsVarianteAnon,
    capturer: capturerCorpusCourant, verifier: verifierCorpusCourant,
    fournisseur: fournisseurCourant, executer: executerContexteCommun })
  ipcMain.handle('corpus:apercuRetraitVarianteAnon', (_e, demande: DemandeRetraitVarianteAnon) => commandesRetrait.preparer(demande))
  ipcMain.handle('corpus:suiviRetraitVarianteAnon', () => commandesRetrait.lireSuivi())
  ipcMain.handle('corpus:relireSuiviRetraitVarianteAnon', (_e, operationId: string) => commandesRetrait.relireSuivi(operationId))
  ipcMain.handle('corpus:apercuRepriseRetraitVarianteAnon', (_e, operationId: string) => commandesRetrait.preparerReprise(operationId))
  ipcMain.handle('corpus:retirerVarianteAnon', (_e, token: string, confirmee: boolean) => commandesRetrait.appliquer(token, confirmee))

  const apercusAliasDistants = new ApercusRetraitAliasDistants<NonNullable<typeof contextesDistants.actuel>>()
  const retraitsAliasAnon = new RetraitsAliasAnon({ store: () => store, local: () => !contextesDistants.actuel })
  ipcMain.handle('corpus:apercuRetraitAliasAnon', async (_e, demande: DemandeRetraitAliasAnon) => {
    exigerGeste(fournisseurCourant(), 'anon.retirer-alias')
    const origine = capturerCorpusCourant(), contexte = origine.contexte
    if (!contexte) return retraitsAliasAnon.preparer(demande)
    const instantane = await contexte.instantaneCorrespondances()
    verifierCorpusCourant(origine)
    return apercusAliasDistants.preparer(contexte, instantane, demande)
  })
  ipcMain.handle('corpus:retirerAliasAnon', async (_e, token: string, confirmee: boolean) => {
    exigerGeste(fournisseurCourant(), 'anon.retirer-alias')
    const origine = capturerCorpusCourant(), contexte = origine.contexte
    if (!contexte) return retraitsAliasAnon.appliquer(token, confirmee)
    const p = apercusAliasDistants.consommer(contexte, token, confirmee)
    const resultat = await executerContexteCommun(async (courant) => {
      verifierCorpusCourant(origine)
      if (courant !== contexte) throw new Error('Le corpus a changé. Recalculez le bilan.')
      await courant.retirerAlias(p.commande)
      return p.bilan
    })
    if (!resultat?.courant) throw new Error('Le corpus a changé. Vérifiez le résultat dans le corpus d’origine.')
    return resultat.valeur
  })

  const suppressionsAnon = new SuppressionsAnon({ store: () => store, local: () => !contextesDistants.actuel,
    exiger: () => exigerGeste(fournisseurCourant(), 'anon.supprimer-partout') })
  ipcMain.handle('corpus:apercuSuppressionAnon', async (_e, demande: DemandeSuppressionAnon) => {
    exigerGeste(fournisseurCourant(), 'anon.supprimer-partout')
    const contexte = contextesDistants.actuel
    if (!contexte) return suppressionsAnon.preparer(demande)
    if (!(contexte instanceof ContexteGitLab) && !estContexteNextcloud(contexte)) throw new Error('La suppression globale n’est pas qualifiée pour ce fournisseur distant.')
    const apercu = await contexte.preparerSuppressionAnon(demande)
    try {
      if (contextesDistants.actuel !== contexte) throw new Error('Le corpus a changé. Recalculez la suppression.')
      exigerGeste(fournisseurCourant(), 'anon.supprimer-partout')
    } catch (e) { contexte.oublierApercuSuppressionAnon(apercu.token); throw e }
    return apercu
  })
  ipcMain.handle('corpus:suiviSuppressionAnon', () => {
    const contexte = contextesDistants.actuel
    return contexte instanceof ContexteGitLab || estContexteNextcloud(contexte) ? contexte.lireSuiviSuppressionAnon() : null
  })
  ipcMain.handle('corpus:relireSuiviSuppressionAnon', async (_e, operationId: string) => {
    const contexte = contextesDistants.actuel
    if (!(contexte instanceof ContexteGitLab) && !estContexteNextcloud(contexte)) throw new Error('Le suivi exige le corpus distant d’origine.')
    const bilan = await contexte.relireSuiviSuppressionAnon(operationId)
    if (contextesDistants.actuel !== contexte) throw new Error('Le corpus a changé. Rouvrez le corpus cible.')
    return bilan
  })
  ipcMain.handle('corpus:abandonnerSuppressionAnon', async (_e, operationId: string) => {
    const contexte = contextesDistants.actuel
    if (!estContexteNextcloud(contexte)) throw new Error('L’abandon n’est proposé que pour un corpus Nextcloud.')
    await contexte.abandonnerSuppressionAnon(operationId)
  })
  ipcMain.handle('corpus:apercuRepriseSuppressionAnon', async (_e, operationId: string) => {
    exigerGeste(fournisseurCourant(), 'anon.supprimer-partout')
    const contexte = contextesDistants.actuel
    if (!(contexte instanceof ContexteGitLab) && !estContexteNextcloud(contexte)) throw new Error('La reprise exige le corpus distant d’origine.')
    const apercu = await contexte.preparerRepriseSuppressionAnon(operationId)
    try {
      if (contextesDistants.actuel !== contexte) throw new Error('Le corpus a changé. Rouvrez le corpus cible.')
      exigerGeste(fournisseurCourant(), 'anon.supprimer-partout')
    } catch (e) { contexte.oublierApercuSuppressionAnon(apercu.token); throw e }
    return apercu
  })
  ipcMain.handle('corpus:supprimerRegleAnonPartout', (_e, token: string, confirmee: boolean) => {
    const contexte = contextesDistants.actuel
    if (!contexte) return suppressionsAnon.appliquer(token, confirmee)
    if (!(contexte instanceof ContexteGitLab) && !estContexteNextcloud(contexte)) throw new Error('La suppression globale n’est pas qualifiée pour ce fournisseur distant.')
    const execution = executerContexteCommun((courant) => {
      if (courant !== contexte) {
        contexte.oublierApercuSuppressionAnon(token)
        throw new Error('Le corpus a changé. Recalculez la suppression.')
      }
      try { exigerGeste(fournisseurCourant(), 'anon.supprimer-partout') }
      catch (e) { contexte.oublierApercuSuppressionAnon(token); throw e }
      return contexte.supprimerRegleAnonPartout(token, confirmee).catch(erreur => {
        if (erreur instanceof RefusRetraitWebDAV) return erreur.blocage
        throw erreur
      })
    })
    if (!execution) {
      contexte.oublierApercuSuppressionAnon(token)
      throw new Error('Le corpus distant de la suppression est indisponible.')
    }
    return execution.then((resultat) => {
      if (!resultat.courant) throw new Error('Le corpus a changé pendant la suppression. Rouvrez le corpus cible sans recommencer.')
      return resultat.valeur
    })
  })

  const dissociationsAnon = new DissociationsAnon({ store: () => store, local: () => !contextesDistants.actuel,
    exiger: () => exigerGeste(fournisseurCourant(), 'anon.dissocier-globalement') })
  ipcMain.handle('corpus:apercuDissociationAnon', async (_e, demande: DemandeDissociationAnon) => {
    exigerGeste(fournisseurCourant(), 'anon.dissocier-globalement')
    const contexte = contextesDistants.actuel
    if (!contexte) return dissociationsAnon.preparer(demande)
    const apercu = await contexte.preparerDissociationAnon(demande)
    if (contextesDistants.actuel !== contexte) {
      contexte.oublierApercuDissociationAnon(apercu.token)
      throw new Error('Le contexte distant a changé. Recalculez la dissociation.')
    }
    return apercu
  })
  ipcMain.handle('corpus:suiviDissociationAnon', () => {
    const contexte = contextesDistants.actuel
    return contexte?.lireSuiviDissociationAnon() ?? null
  })
  ipcMain.handle('corpus:relireSuiviDissociationAnon', async (_e, operationId: string) => {
    const contexte = contextesDistants.actuel
    if (!contexte) throw new Error('Le suivi exige le contexte distant d’origine.')
    const bilan = await contexte.relireSuiviDissociationAnon(operationId)
    if (contextesDistants.actuel !== contexte) throw new Error('Le contexte distant a changé. Rouvrez le corpus cible.')
    return bilan
  })
  ipcMain.handle('corpus:apercuRepriseDissociationAnon', async (_e, operationId: string) => {
    exigerGeste(fournisseurCourant(), 'anon.dissocier-globalement')
    const contexte = contextesDistants.actuel
    if (!contexte) throw new Error('La reprise exige le contexte distant d’origine.')
    const apercu = await contexte.preparerRepriseDissociationAnon(operationId)
    if (contextesDistants.actuel !== contexte) {
      contexte.oublierApercuDissociationAnon(apercu.token)
      throw new Error('Le contexte distant a changé. Rouvrez le corpus cible.')
    }
    return apercu
  })
  ipcMain.handle('corpus:dissocierRegleAnon', (_e, token: string, confirmee: boolean) => {
    const contexte = contextesDistants.actuel
    if (!contexte) return dissociationsAnon.appliquer(token, confirmee)
    const execution = executerContexteCommun((courant) => {
      if (courant !== contexte) {
        contexte.oublierApercuDissociationAnon(token)
        throw new Error('Le contexte distant a changé. Recalculez la dissociation.')
      }
      try { exigerGeste(fournisseurCourant(), 'anon.dissocier-globalement') }
      catch (e) { contexte.oublierApercuDissociationAnon(token); throw e }
      return contexte.dissocierRegleAnon(token, confirmee).catch(erreur => {
        if (erreur instanceof RefusRetraitWebDAV) return erreur.blocage
        throw erreur
      })
    })
    if (!execution) {
      contexte.oublierApercuDissociationAnon(token)
      throw new Error('Le contexte distant de la dissociation est indisponible.')
    }
    return execution.then((resultat) => {
      if (!resultat.courant) throw new Error('Le corpus a changé pendant la publication. Rouvrez le corpus cible sans rejouer la dissociation.')
      return resultat.valeur
    })
  })
  const renommagesAnon = new RenommagesAnon({ store: () => store, local: () => !contextesDistants.actuel })
  ipcMain.handle('corpus:apercuRenommageAnon', async (_e, demande: DemandeRenommageAnon) => {
    exigerGeste(fournisseurCourant(), 'anon.renommer-variante')
    const contexte = contextesDistants.actuel
    if (!contexte) return renommagesAnon.preparer(demande)
    const instantane = await contexte.instantaneRenommageAnon()
    if (contextesDistants.actuel !== contexte) throw new Error('Le corpus a changé pendant l’inventaire. Recalculez-le.')
    const apercu = contexte instanceof ContexteGitLab
      ? renommagesAnon.preparerGitLab(demande, instantane, contexte.renommageAnonDisponible(), contexte)
      : renommagesAnon.preparerWebDAV(demande, instantane, contexte.renommageAnonDisponible(), contexte)
    apercu.disponibilites = await contexte.observerCiblesRenommageAnon(apercu.entretiens.filter((e) => e.renommages).map((e) => e.id))
    if (contextesDistants.actuel !== contexte) throw new Error('Le corpus a changé pendant l’inventaire. Recalculez-le.')
    return apercu
  })
  ipcMain.handle('corpus:suiviRenommageAnon', () => {
    const contexte = contextesDistants.actuel
    return contexte?.lireSuiviRenommageAnon() ?? null
  })
  ipcMain.handle('corpus:apercuRepriseRenommageAnon', async (_e, operationId: string) => {
    exigerGeste(fournisseurCourant(), 'anon.renommer-variante')
    const contexte = contextesDistants.actuel
    if (!contexte) throw new Error('La reprise exige le contexte distant d’origine.')
    const reprise = await contexte.preparerRepriseRenommageAnon(operationId)
    if (contextesDistants.actuel !== contexte) throw new Error('Le contexte distant a changé. Rouvrez le corpus cible.')
    const apercu = contexte instanceof ContexteGitLab
      ? renommagesAnon.preparerGitLab(reprise.demande, reprise.instantane, true, contexte, reprise)
      : renommagesAnon.preparerWebDAV(reprise.demande, reprise.instantane, true, contexte, reprise)
    apercu.disponibilites = await contexte.observerCiblesRenommageAnon(apercu.entretiens.filter((e) => e.renommages).map((e) => e.id))
    if (contextesDistants.actuel !== contexte) throw new Error('Le contexte distant a changé. Rouvrez le corpus cible.')
    return apercu
  })
  ipcMain.handle('corpus:renommerVarianteAnon', (_e, token: string, confirmee: boolean) => {
    exigerGeste(fournisseurCourant(), 'anon.renommer-variante')
    const contexte = contextesDistants.actuel
    if (!contexte) {
      try { return renommagesAnon.appliquer(token, confirmee) }
      catch (e) {
        if (e instanceof BilanRenommagePerime) return { refus: 'bilan-perime' }
        throw e
      }
    }
    const preparation = contexte instanceof ContexteGitLab
      ? renommagesAnon.consommerGitLab(token, confirmee, contexte)
      : renommagesAnon.consommerWebDAV(token, confirmee, contexte)
    const execution = executerContexteCommun((courant) => {
      if (courant !== contexte) throw new Error('Le contexte distant a changé. Recalculez le renommage.')
      return contexte.renommerVarianteAnon(preparation)
    })
    if (!execution) throw new Error('Le contexte distant du renommage est indisponible.')
    return execution.then((resultat) => {
      if (!resultat.courant) throw new Error('Le corpus a changé pendant la publication. Rouvrez le corpus cible, sans rejouer le renommage.')
      return resultat.valeur
    })
  })
  ipcMain.handle('corpus:regleAnonCreer', (_e, entite: string, pseudos: string[], categorie?: string) =>
    executerDefinitions('anon.creer-regle', (cible) => cible.regleAnonCreer(entite, pseudos, categorie)),
  )
  ipcMain.handle('corpus:regleAnonAjouterVariante', (_e, demande: DemandeAjoutVarianteAnon) => {
    const execution = executerContexteCommun((contexte) => contexte instanceof ContexteGitLab
      ? contexte.executerDefinitions('anon.ajouter-variante', (cible) => cible.regleAnonAjouterVariante(demande)).then((r) => r.valeur)
      : contexte.ajouterVarianteAnon(demande))
    if (!execution) { exigerGeste('local', 'anon.ajouter-variante'); return store.regleAnonAjouterVariante(demande) }
    return execution.then((r) => {
      if (!r.courant) throw new Error('Le corpus a changé pendant l’ajout. Rouvrez le corpus cible sans rejouer.')
      return r.valeur
    })
  })
  ipcMain.handle('corpus:regleAnonAjouterPseudo', (_e, id: string, pseudo: string) =>
    executerDefinitions('anon.ajouter-pseudo', (cible) => cible.regleAnonAjouterPseudo(id, pseudo)),
  )
  ipcMain.handle('corpus:regleAnonUtiliseeAilleurs', (_e, id: string, exceptId?: string) =>
    store.regleAnonUtiliseeAilleurs(id, exceptId),
  )
  ipcMain.handle('corpus:regleAnonSupprimer', (_e, id: string) =>
    executerDefinitions('anon.supprimer-regle', (cible) => cible.regleAnonSupprimer(id), id),
  )
  // Paramètres de pseudonymisation (étape 4) : lecture directe, écriture sous transaction de définitions (corpus.crp est un fichier partagé).
  ipcMain.handle('corpus:paramsAnonLire', () => store.lireParamsAnon())
  ipcMain.handle('corpus:paramsAnonEcrire', (_e, params: ParamsAnon) =>
    executerDefinitions('anon.ecrire-parametres', (cible) => cible.ecrireParamsAnon(params)),
  )
  // Thématique d'une règle (4c) : mutation de corpus.crp sous transaction.
  ipcMain.handle('corpus:regleAnonCategoriser', (_e, id: string, categorie: string | null) =>
    executerDefinitions('anon.renommer-theme', (cible) => cible.regleAnonCategoriser(id, categorie)),
  )
  ipcMain.handle('corpus:appliquerRegleAnonLot', (_e, cibles: CibleRegleAnon[]) => {
    exigerGeste(fournisseurCourant(), 'regles.lot')
    return executerSelonFournisseur(
      (contexte) => contexte.transactions.appliquerRegleLot(cibles),
      (contexte) => contexte.appliquerRegleLot(cibles),
    ) ?? appliquerRegleLotLocal(store, cibles)
  })

  // Variables & modalités (EAV) — définitions : sous transaction distant.
  ipcMain.handle('corpus:ajouterVariable', (_e, lib: string, portee: 'entretien' | 'participation') =>
    executerDefinitions('variable.creer', (cible) => cible.ajouterVariable(lib, portee)),
  )
  ipcMain.handle('corpus:modifierVariable', (_e, ids: string | string[], patch: Partial<Pick<Variable, 'lib' | 'portee' | 'priv'>>) =>
    executerDefinitions('variable.modifier', (cible) => cible.modifierVariable(ids, patch)),
  )
  ipcMain.handle('corpus:usagesDonnee', (_e, idVar: string, idMod?: string, exceptId?: string) =>
    store.usagesDonnee(idVar, idMod, exceptId),
  )
  ipcMain.handle('corpus:usagesVariables', (_e, exceptId?: string) => store.usagesVariables(exceptId))
  ipcMain.handle('corpus:supprimerVariable', (_e, ids: string | string[], exceptId?: string, avecValeurs?: boolean) => {
    if (exceptId !== undefined) throw new Error('Enregistrez et fermez l’entretien avant de supprimer cette variable.')
    // Effacer des valeurs dans plusieurs entretiens n'est possible que sur un corpus local.
    if (avecValeurs && contextesDistants.actuel) {
      throw new Error('Une variable qui a des valeurs dans d’autres entretiens ne peut pas être supprimée depuis un corpus partagé.')
    }
    return supprimerDefinition('variable.supprimer', (cible) => cible.supprimerVariable(ids, exceptId, avecValeurs))
  })
  ipcMain.handle('corpus:ajouterModalite', (_e, idVar: string, libs: string | string[]) =>
    executerDefinitions('modalite.creer', (cible) => cible.ajouterModalite(idVar, libs)),
  )
  ipcMain.handle('corpus:modifierModalite', (_e, idVar: string, idMod: string, lib: string) =>
    executerDefinitions('modalite.modifier', (cible) => cible.modifierModalite(idVar, idMod, lib)),
  )
  ipcMain.handle('corpus:supprimerModalite', (_e, idVar: string, idMod: string, exceptId?: string, avecValeurs?: boolean) => {
    if (exceptId !== undefined) throw new Error('Enregistrez et fermez l’entretien avant de supprimer cette modalité.')
    if (avecValeurs && contextesDistants.actuel) {
      throw new Error('Une modalité choisie dans d’autres entretiens ne peut pas être supprimée depuis un corpus partagé.')
    }
    return supprimerDefinition('modalite.supprimer', (cible) => cible.supprimerModalite(idVar, idMod, exceptId, avecValeurs))
  })
  ipcMain.handle('corpus:matrice', () => store.matriceCorpus())

  // Audio : une session d'éditeur existante est réutilisée. Sur un entretien
  // fermé distant, la mutation est une transaction courte construite depuis
  // le GET effectué après acquisition du verrou.
  ipcMain.handle('corpus:assignerAudio', async (_e, id: string, source: string) => {
    const execution = executerContexteCommun(async (contexte) => {
      if (contexte instanceof ContexteGitLab) {
        const ouverture = await contexte.ouvrirEntretienPourEdition(id)
        if (!ouverture.ok) throw new Error(ouverture.raison)
        if (ouverture.acces !== 'edition') {
          const utilisateur = ouverture.verrouTenuParAutrui?.userId ?? 'un autre utilisateur'
          throw new Error(`Cet entretien GitLab est déjà modifié par ${utilisateur}.`)
        }
        const resultat = contexte.store.assignerAudio(id, source)
        if (resultat) {
          await contexte.marquerSessionSale(contexte.ressourceEntretien(id))
          const publication = await contexte.publierEntretien(id)
          if (!publication.ok) {
            throw new Error(`Assignation audio non publiée : ${publication.raison ?? 'refus GitLab'}.`)
          }
        }
        await contexte.fermerEntretien(id)
        return resultat
      }

      const gestionnaire = contexte.sessions
      const magasin = contexte.store
      if (gestionnaire.idsTenus().includes(id)) {
        const resultat = magasin.assignerAudio(id, source)
        if (resultat) gestionnaire.noterSale(id)
        return resultat
      }
      const ref = normaliserCheminAudio(source)
      if (!existsSync(ref)) return null
      const resultat = await gestionnaire.modifierEntretienFerme(id, (data) => {
        data.meta.audioRef = ref
        return { audioRef: ref }
      })
      if (!resultat.ok) {
        if (resultat.raison === 'liberation') magasin.apresMutationAudio(id, false)
        throw new Error(`Assignation audio impossible : ${resultat.raison}.`)
      }
      magasin.apresMutationAudio(id, false)
      return resultat.resultat
    })
    if (!execution) return store.assignerAudio(id, source)
    const resultat = await execution
    if (!resultat.courant) throw new Error('Le corpus a changé pendant la commande.')
    return resultat.valeur
  })
  ipcMain.handle('corpus:effacerAudio', async (_e, id: string) => {
    const execution = executerContexteDistant(async (contexte) => {
      const gestionnaire = contexte.sessions
      const magasin = contexte.store
      if (gestionnaire.idsTenus().includes(id)) {
        const resultat = magasin.effacerAudio(id)
        gestionnaire.noterSale(id)
        return resultat
      }
      const resultat = await gestionnaire.modifierEntretienFerme(id, (data) => {
        data.meta.audioRef = null
        delete data.meta.audioDistant
        return { audioRef: null as null }
      })
      if (!resultat.ok) {
        if (resultat.raison === 'liberation') magasin.apresMutationAudio(id, true)
        throw new Error(`Suppression audio impossible : ${resultat.raison}.`)
      }
      magasin.apresMutationAudio(id, true)
      return resultat.resultat
    })
    if (!execution) return store.effacerAudio(id)
    const resultat = await execution
    if (!resultat.courant) throw new Error('Le corpus a changé pendant la commande.')
    return resultat.valeur
  })
  ipcMain.handle(
    'corpus:remplacerTranscription',
    async (_e, id: string, transcription: TranscriptionEntretien) => {
      const execution = executerContexteDistant(async (contexte) => {
        const gestionnaire = contexte.sessions
        const magasin = contexte.store
        if (gestionnaire.idsTenus().includes(id)) {
          const date = magasin.remplacerTranscription(id, transcription)
          if (date) gestionnaire.noterSale(id)
          return date
        }
        const resultat = await gestionnaire.modifierEntretienFerme(id, (data) => {
          data.corpsTexte = transcription.corpsTexte
          data.annotations = transcription.annotations
          data.ancres = transcription.ancres
          data.reperesPassages = rendreReperesOrphelins(data.reperesPassages)
          data.participations = completerIdsLocuteurs(
            id,
            transcription.participations,
            data.participations,
          )
          return true
        })
        if (!resultat.ok) {
          throw new Error(`Import de la transcription impossible : ${resultat.raison}.`)
        }
        return new Date().toISOString()
      })
      if (!execution) return store.remplacerTranscription(id, transcription)
      const resultat = await execution
      if (!resultat.courant) throw new Error('Le corpus a changé pendant la commande.')
      return resultat.valeur
    },
  )
  ipcMain.handle('corpus:ecrireWaveform', (_e, id: string, png: Uint8Array) =>
    store.ecrireWaveform(id, png),
  )

  /** « Associer l'audio local… » : RÉFÉRENCE un fichier présent sur CE poste,
   *  pour un entretien dont l'audioRef partagée n'y pointe nulle part.
   *  Association machine-local (`audio-locaux.json`), sans copie ni écriture
   *  au JSON/serveur — chaque poste résout chez lui. */
  ipcMain.handle('corpus:associerAudioLocal', (_e, id: string, source: string) =>
    store.associerAudioLocal(id, source),
  )
  ipcMain.handle('corpus:audios', () => store.audios())
  ipcMain.handle('corpus:verifierAudios', () => store.verifierAudios())
  /** « Faire une copie de sauvegarde du corpus (ZIP) ».
   *  Archive le dossier du corpus courant, réservé au corpus local.
   *  Un corpus distant vit sur son serveur, qui porte sa propre sauvegarde. */
  ipcMain.handle('corpus:copieSauvegardeZip', async (e): Promise<ResultatArchiveCorpus> => {
    const capture = capturerCorpusCourant()
    let nom = basename(capture.dossier)
    if (!capture.contexte) {
      try {
        nom = capture.store.ouvrir().nom ?? nom
      } catch {
        /* dossier disparu : l'absence de corpus.crp fera refuser l'archive */
      }
    }
    const resultat = await archiverCorpusLocal(
      e,
      capture.dossier,
      nom,
      capture.contexte !== null,
    )
    verifierCorpusCourant(capture)
    return resultat
  })
  // Marqueur de corpus de TEST (`corpus.crp: { demo }`) : identité, mode,
  // sources et étapes validées. Champ additif optionnel, pas de bump de version.
  ipcMain.handle('corpus:marquerDemo', (_e, marqueur: MarqueurDemo, dirAttendu?: string) => {
    exigerGeste(fournisseurCourant(), 'corpus.marquer-demo')
    if (dirAttendu && dirAttendu !== dossierCourant) throw new Error('Le corpus a changé avant l’enregistrement de la progression.')
    return store.marquerDemo(marqueur)
  })

  // --- Docs cadre projet : documents de méthode propres au corpus courant ---
  // Les chemins relatifs sont validés sous les racines du corpus ou des exemples.
  // Leurs emplacements absolus restent dans le processus principal.
  // Les exemples n'ont aucune voie de mutation (lecture + copie seulement).
  const REFUS_DOCS_CADRE_DISTANT =
    'Ces documents sont en lecture seule dans un corpus distant. ' +
    'Pour les modifier, ouvrez le dossier dans Nextcloud.'
  const dirExemplesDocs = cheminExemplesDocsCadre()

  function clientDocsCadre(contexte: ContexteDistantActif): ClientWebDAV {
    if (!estContexteNextcloud(contexte)) {
      throw new Error('Les documents cadre GitLab ne sont pas encore disponibles.')
    }
    return contexte.miroir.accesClient()
  }

  ipcMain.handle('docsCadre:lister', async (_e, source: SourceDocumentCadre, dossier = ''): Promise<InventaireDossierDocsCadre> => {
    if ((source !== 'projet' && source !== 'exemple') || !estCheminDocsCadre(dossier, true)) {
      throw new Error('Dossier documentaire invalide.')
    }
    if (source === 'exemple') return listerDossierDocsCadre(dirExemplesDocs, source, dossier)
    const capture = capturerCorpusCourant()
    if (capture.contexte) {
      try {
        const resultat = await listerDossierDistant(clientDocsCadre(capture.contexte), dossier)
        verifierCorpusCourant(capture)
        return resultat
      } catch {
        verifierCorpusCourant(capture)
        return { mode: 'distant', source, dossier, entrees: [],
          erreur: 'Impossible de lire ce dossier. Vérifiez la connexion puis actualisez.' }
      }
    }
    return listerDossierDocsCadre(racineDocsProjetLocal(capture.dossier), source, dossier)
  })

  ipcMain.handle(
    'docsCadre:lireApercu',
    async (_e, source: SourceDocumentCadre, nom: string): Promise<ResultatLectureDocsCadre> => {
      if ((source !== 'projet' && source !== 'exemple') || !estCheminDocsCadre(nom)) {
        throw new Error('Document cadre invalide.')
      }
      if (source === 'exemple') return lireApercuExemple(dirExemplesDocs, nom)
      const capture = capturerCorpusCourant()
      if (capture.contexte) {
        const resultat = await lireApercuDistant(
          clientDocsCadre(capture.contexte),
          nom,
        )
        verifierCorpusCourant(capture)
        return resultat
      }
      return lireApercuLocal(capture.dossier, nom)
    },
  )

  /** « Ajouter un fichier » : le sélecteur natif vit ICI ; le chemin choisi ne
   *  traverse pas le pont. Un 2e appel avec `nomSouhaite` (suffixe proposé
   *  après collision) copie sous un autre nom, jamais un écrasement. */
  ipcMain.handle(
    'docsCadre:ajouterFichier',
    async (e, dossier = '', nomSouhaite?: string): Promise<ResultatMutationDocsCadre> => {
      if (!estCheminDocsCadre(dossier, true)) throw new Error('Dossier invalide.')
      const capture = capturerCorpusCourant()
      if (capture.contexte) throw new Error(REFUS_DOCS_CADRE_DISTANT)
      const r = await montrerOuvrir(e, {
        title: 'Ajouter un document au corpus',
        properties: ['openFile'],
      })
      verifierCorpusCourant(capture)
      if (r.canceled || r.filePaths.length === 0) return { ok: false, raison: 'annule' }
      return ajouterFichierLocal(capture.dossier, r.filePaths[0], nomSouhaite, dossier)
    },
  )

  /** « Glisser-déposer » : copie du fichier déposé dans le dossier affiché.
   *  Le chemin vient du drop (pas d'un dialogue) mais n'existe QUE dans le
   *  main : validation fichier régulier, refus distant, jamais d'écrasement. */
  ipcMain.handle(
    'docsCadre:deposer',
    (_e, cheminSource: string, dossier = ''): ResultatMutationDocsCadre => {
      if (contextesDistants.actuel) throw new Error(REFUS_DOCS_CADRE_DISTANT)
      if (typeof cheminSource !== 'string' || !cheminSource.trim()) {
        throw new Error('Dépôt invalide : source manquante.')
      }
      return deposerFichierLocal(dossierCourant, cheminSource, dossier)
    },
  )

  ipcMain.handle(
    'docsCadre:renommer',
    (_e, ancienNom: string, nouveauNom: string): ResultatMutationDocsCadre => {
      if (contextesDistants.actuel) throw new Error(REFUS_DOCS_CADRE_DISTANT)
      return renommerLocal(dossierCourant, ancienNom, nouveauNom)
    },
  )

  ipcMain.handle('docsCadre:supprimer', (_e, nom: string): ResultatMutationDocsCadre => {
    if (contextesDistants.actuel) throw new Error(REFUS_DOCS_CADRE_DISTANT)
    return supprimerLocal(dossierCourant, nom)
  })

  ipcMain.handle('docsCadre:creerDossier', (_e, parent: string, nom: string): ResultatMutationDocsCadre => {
    if (contextesDistants.actuel) throw new Error(REFUS_DOCS_CADRE_DISTANT)
    return creerDossierLocal(dossierCourant, parent, nom)
  })

  ipcMain.handle('docsCadre:afficherDansDossier', (_e, chemin: string): void => {
    if (contextesDistants.actuel) throw new Error(REFUS_DOCS_CADRE_DISTANT)
    shell.showItemInFolder(resoudreLocal(dossierCourant, chemin))
  })

  ipcMain.handle('docsCadre:ouvrir', async (_e, nom: string): Promise<void> => {
    const capture = capturerCorpusCourant()
    if (capture.contexte) throw new Error(REFUS_DOCS_CADRE_DISTANT)
    const erreur = await shell.openPath(resoudreLocal(capture.dossier, nom))
    verifierCorpusCourant(capture)
    if (erreur) throw new Error('Impossible d’ouvrir ce document. Essayez « Afficher dans le dossier ».')
  })

  /** Ouvre le dossier documentaire dans le gestionnaire de fichiers ; sa
   *  création explicite ici permet aussi d'y déposer ses documents à la main. */
  ipcMain.handle('docsCadre:ouvrirDossier', async (_e, dossier = ''): Promise<void> => {
    const capture = capturerCorpusCourant()
    if (capture.contexte) throw new Error(REFUS_DOCS_CADRE_DISTANT)
    const dir = resoudreDossierLocal(capture.dossier, dossier)
    const erreur = await shell.openPath(dir)
    verifierCorpusCourant(capture)
    if (erreur) throw new Error('Impossible d’ouvrir ce dossier dans le gestionnaire de fichiers.')
  })

  /** « Enregistrer une copie » : le fichier original, octet pour octet,
   *  vers une destination choisie ; en FLUX pour un distant volumineux. */
  ipcMain.handle(
    'docsCadre:enregistrerCopie',
    async (e, source: SourceDocumentCadre, nom: string): Promise<boolean> => {
      if ((source !== 'projet' && source !== 'exemple') || !estCheminDocsCadre(nom)) {
        throw new Error('Document cadre invalide.')
      }
      const capture = capturerCorpusCourant()
      const sourceExemple = source === 'exemple' ? resoudreExemple(dirExemplesDocs, nom) : null
      const r = await montrerSauver(e, { defaultPath: nom.split('/').pop() })
      verifierCorpusCourant(capture)
      if (r.canceled || !r.filePath) return false
      if (sourceExemple) {
        try { copyFileSync(sourceExemple, r.filePath) }
        catch { throw new Error('Impossible d’enregistrer cette copie. Vérifiez l’emplacement choisi.') }
        return true
      }
      if (capture.contexte) {
        await enregistrerCopieDistant(
          clientDocsCadre(capture.contexte),
          nom,
          r.filePath,
        )
        verifierCorpusCourant(capture)
        return true
      }
      try { enregistrerCopieLocal(capture.dossier, nom, r.filePath) }
      catch { throw new Error('Impossible d’enregistrer cette copie. Actualisez la liste et vérifiez l’emplacement choisi.') }
      return true
    },
  )

  /** « Ouvrir dans Nextcloud » : URL construite et validée côté main,
   *  JAMAIS fournie par le renderer ; le mot de passe d'application n'est
   *  jamais transmis au navigateur. Racine non reconnue → refus propre. */
  ipcMain.handle('docsCadre:ouvrirDansNextcloud', async (_e, dossier = ''): Promise<void> => {
    const capture = capturerCorpusCourant()
    if (!capture.contexte) {
      throw new Error('Le corpus courant est local : « Ouvrir dans Nextcloud » n’a pas de sens ici.')
    }
    const client = clientDocsCadre(capture.contexte)
    const url = urlNextcloudPourCorpus(client.config.baseUrl, dossier)
    if (!url) {
      throw new Error('L’adresse du corpus distant ne correspond pas à un serveur Nextcloud reconnu.')
    }
    await shell.openExternal(url)
    verifierCorpusCourant(capture)
  })

  // --- Corpus distant : connexion et ouverture ---
  const sansSecret = (config: ConfigCorpusDistant): DestinationWebDAVPublic => ({
    fournisseur: 'webdav',
    id: config.id,
    urlServeur: config.urlServeur,
    utilisateur: config.utilisateur,
    nom: nomCorpusDistant(config.id, nomDepuisAdresse(config.urlServeur)),
    motDePasseDisponible: coffre.motDePasseDisponible(config.id),
  })

  const listerDestinationsGitLabPubliques = (): DestinationGitLabPublic[] =>
    coffre.listerDestinationsGitLab()
      .map((destination) => destinationGitLabPublique(
        coffre,
        destination,
        (compteId) => authentificationGitLab.aConnecte(compteId),
      ))
      .filter((destination): destination is DestinationGitLabPublic => destination !== null)
      .map((destination) => ({ ...destination, nom: nomCorpusDistant(destination.id, destination.nom) }))

  /** Nettoyage best effort après refus de création : supprime la FEUILLE que nous venons de créer.
   *  (Dossiers vides sans corpus, jamais un dossier préexistant de l'utilisateur.) */
  async function publierNettoyage(baseUrl: string, identifiants: { utilisateur: string; motDePasse: string }): Promise<void> {
    try {
      const u = new URL(baseUrl)
      const segments = u.pathname.split('/').filter(Boolean)
      const parent = [u.origin, ...segments.slice(0, -1)].join('/')
      await new ClientWebDAV({ baseUrl: parent, identifiants }).supprimer(decodeURIComponent(segments[segments.length - 1]))
    } catch {
      /* best effort : des dossiers vides restants sont sans danger */
    }
  }

  ipcMain.handle('webdav:lister', () => coffre.lister().map(sansSecret))
  ipcMain.handle('gitlab:lister', listerDestinationsGitLabPubliques)
  ipcMain.handle(
    'gitlab:configurerBaseMedia',
    async (_e, destinationId: string, demande: { urlBase: string; utilisateur: string; motDePasse: string }) => {
      const resultat = await enregistrerBaseMediaVerifiee(coffre, destinationId, demande)
      if (resultat.ok && contextesDistants.actuel?.id === destinationId) {
        relaisMediaDistant.invaliderTout()
      }
      return resultat
    },
  )
  ipcMain.handle('gitlab:oublierBaseMedia', (_e, destinationId: string) => {
    coffre.oublierBaseMedia(destinationId)
    if (contextesDistants.actuel?.id === destinationId) relaisMediaDistant.invaliderTout()
    return listerDestinationsGitLabPubliques()
  })
  ipcMain.handle('gitlab:detecterInstance', (_e, urlProjet: string) =>
    detecterInstanceGitLab(urlProjet))
  ipcMain.handle('gitlab:etat', (_e, urlInstance: string) =>
    authentificationGitLab.etat(urlInstance))
  ipcMain.handle('gitlab:connecter', (_e, urlInstance: string, clientId?: string) =>
    authentificationGitLab.connecter(urlInstance, clientId))
  ipcMain.handle('gitlab:connecterAvecJeton', (_e, urlInstance: string, jeton: string) =>
    authentificationGitLab.connecterAvecJeton(urlInstance, jeton))
  ipcMain.handle(
    'gitlab:deconnecter',
    (_e, urlInstance: string, utilisateur: string) =>
      authentificationGitLab.deconnecter(urlInstance, utilisateur),
  )
  ipcMain.handle('gitlab:oublierCompte', (_e, urlInstance: string, utilisateur: string) => {
    authentificationGitLab.oublierCompte(urlInstance, utilisateur)
    return listerDestinationsGitLabPubliques()
  })
  ipcMain.handle(
    'gitlab:preparerProjet',
    (_e, demande: DemandePreparationProjetGitLab) =>
      preparerProjetGitLab(demande, authentificationGitLab),
  )
  ipcMain.handle('distant:stockageSecuriseDisponible', () =>
    coffre.stockageSecuriseDisponible(),
  )

  ipcMain.handle('webdav:oublier', (_e, id: string) =>
    transitionner(() => oublierCompte({
      id,
      idActif: contextesDistants.actuel?.id ?? null,
      fermerContexteActuel,
      desactiverContexte: () => {
        contextesDistants.remplacer(null)
      },
      oublier: (idCompte) => coffre.oublier(idCompte),
      lister: () => coffre.lister().map(sansSecret),
    })),
  )

  const connecterWebDAV = async (params: DemandeConnexionWebDAV): Promise<ResultatConnexionWebDAV> => {
    const client = new ClientWebDAV({
      baseUrl: params.urlServeur.replace(/\/+$/, ''),
      identifiants: { utilisateur: params.utilisateur, motDePasse: params.motDePasse },
    })
    const profil = await profilerServeur(client)
    if (!profil.preconditions) {
      return {
        ok: false as const,
        note:
          profil.notes?.join(' ; ') ??
          'Le serveur ignore les préconditions HTTP (If-Match / If-None-Match) : aucun verrou fiable possible.',
      }
    }
    const config = coffre.enregistrer({
      urlServeur: params.urlServeur,
      utilisateur: params.utilisateur,
      motDePasse: params.motDePasse,
    })
    return {
      ok: true as const,
      compte: sansSecret(config),
      profil: { preconditions: profil.preconditions, filesLock: profil.filesLock },
    }
  }
  ipcMain.handle('webdav:connecter', (_e, params: DemandeConnexionWebDAV) => connecterWebDAV(params))

  /** Crée un corpus WebDAV sans écraser un corpus existant.
   *  La destination est enregistrée après publication ; le renderer enchaîne sur l'ouverture.
   */
  const creerWebDAV = async (params: DemandeCreationWebDAV): Promise<ResultatConnexionWebDAV> => {
    const baseUrl = params.urlServeur.trim().replace(/\/+$/, '')
    const identifiants = { utilisateur: params.utilisateur.trim(), motDePasse: params.motDePasse }
    try {
      // 1. Chaîne de dossiers D'ABORD : la sonde de préconditions écrit dans la cible,
      //    et échouerait si le dossier n'existait pas encore.
      const publieur = new PublieurCorpus({ baseUrl, identifiants })
      const { feuilleCreee } = await publieur.preparerRacine()
      // 2. Préconditions réelles, mesurées sur une cible qui existe désormais.
      const profil = await profilerServeur(new ClientWebDAV({ baseUrl, identifiants }))
      if (!profil.preconditions) {
        // Refus → nettoyage de la feuille SI nous venons de la créer ; on ne touche jamais un dossier préexistant de l'utilisateur.
        if (feuilleCreee) await publierNettoyage(baseUrl, identifiants)
        return {
          ok: false as const,
          note:
            profil.notes?.join(' ; ') ??
            'Le serveur ignore les préconditions HTTP (If-Match / If-None-Match) : aucun verrou fiable possible.',
        }
      }
      // 3. Publication puis enregistrement EN DERNIER : un échec réseau ou un « déjà corpus » ne laisse aucun compte fantôme.
      await publieur.publierSquelette(params.nomCorpus.trim())
      const config = coffre.enregistrer({ urlServeur: baseUrl, utilisateur: params.utilisateur, motDePasse: params.motDePasse })
      return {
        ok: true as const,
        compte: sansSecret(config),
        profil: { preconditions: profil.preconditions, filesLock: profil.filesLock },
      }
    } catch (e) {
      if (e instanceof ErreurDejaCorpus) return { ok: false as const, note: e.message }
      if (e instanceof ErreurHttp) {
        return { ok: false as const, note: `Publication impossible (HTTP ${e.statut}) — serveur injoignable ou droits insuffisants.` }
      }
      throw e
    }
  }
  ipcMain.handle('webdav:creer', (_e, params: DemandeCreationWebDAV) => creerWebDAV(params))

  /** Connexion à Nextcloud par le navigateur, puis choix du dossier dans l'application. */
  const sessionsNextcloud = new SessionsNextcloud()
  const serveursNextcloud = new ServeursNextcloud(
    join(app.getPath('userData'), 'serveurs-nextcloud.json'),
    () => coffre.lister().map((compte) => compte.urlServeur),
  )
  const tentativesNextcloud = new Map<string, TentativeConnexionNextcloud>()
  const connexionPublique = (session: SessionNextcloud): ConnexionNextcloudPublique => ({
    sessionId: session.id,
    urlServeur: session.urlServeur,
    utilisateur: session.utilisateur,
  })
  const messageParcours = (e: unknown): Error => {
    if (e instanceof ErreurHttp) {
      if (e.statut === 401 || e.statut === 403) {
        return new Error('Le serveur refuse ce compte. Connectez-vous de nouveau.')
      }
      if (e.statut === 404) return new Error('Ce dossier est introuvable sur le serveur.')
    }
    return e instanceof Error ? e : new Error('Le serveur ne répond pas.')
  }

  ipcMain.handle('webdav:serveursConnus', () => serveursNextcloud.lister())

  ipcMain.handle('webdav:detecterServeur', async (_e, saisie: string): Promise<ResultatDetectionServeur> => {
    const urlServeur = normaliserAdresseServeur(String(saisie))
    if (!urlServeur) {
      return { ok: false, note: 'Saisissez le nom de domaine de votre Nextcloud, par exemple nuage.exemple.org.' }
    }
    try {
      verifierTransportWebDAV(urlServeur)
    } catch (e) {
      return { ok: false, note: e instanceof Error ? e.message : 'Adresse de serveur invalide.' }
    }
    if (!(await estNextcloud(urlServeur))) {
      return { ok: false, note: 'Ce serveur n’a pas été reconnu comme un Nextcloud.' }
    }
    return { ok: true, serveur: { urlServeur, nom: new URL(urlServeur).host, origine: 'poste' } }
  })

  ipcMain.handle(
    'webdav:demarrerConnexion',
    async (_e, saisie: string, autreCompte?: boolean): Promise<DemarrageConnexionNextcloud> => {
      const urlServeur = normaliserAdresseServeur(String(saisie))
      if (!urlServeur) return { etat: 'echec', note: 'Adresse de serveur invalide.' }
      if (!autreCompte) {
        // Un compte déjà enregistré sur ce serveur évite de repasser par le navigateur.
        const existant = coffre.lister().find(
          (compte) => siteDepuisAdresseDav(compte.urlServeur) === urlServeur && coffre.motDePasseDisponible(compte.id),
        )
        const identifiantFichiers = existant ? identifiantFichiersDepuisAdresseDav(existant.urlServeur) : null
        const motDePasse = existant ? coffre.motDePasse(existant.id) : null
        if (existant && identifiantFichiers && motDePasse) {
          const session = sessionsNextcloud.creer({
            urlServeur,
            identifiantFichiers,
            utilisateur: existant.utilisateur,
            motDePasse,
          })
          return { etat: 'connecte', connexion: connexionPublique(session) }
        }
      }
      try {
        const tentative = await demarrerConnexionNextcloud(urlServeur)
        const tentativeId = randomUUID()
        tentativesNextcloud.set(tentativeId, tentative)
        // L'adresse reste affichée dans l'interface si le navigateur ne s'ouvre pas.
        shell.openExternal(tentative.lien).catch(() => undefined)
        return { etat: 'attente', tentativeId, lien: tentative.lien }
      } catch (e) {
        if (e instanceof ErreurConnexionNextcloud) return { etat: 'echec', note: e.message }
        throw e
      }
    },
  )

  ipcMain.handle(
    'webdav:attendreConnexion',
    async (_e, tentativeId: string): Promise<ResultatAttenteConnexionNextcloud> => {
      const tentative = tentativesNextcloud.get(tentativeId)
      if (!tentative) return { ok: false, annulee: false, note: 'Cette connexion n’est plus en cours.' }
      try {
        const acces = await tentative.attendre()
        const identifiantFichiers = await lireIdentifiantFichiers(acces)
        const session = sessionsNextcloud.creer({
          urlServeur: acces.urlServeur,
          identifiantFichiers,
          utilisateur: acces.identifiantConnexion,
          motDePasse: acces.motDePasseApplication,
        })
        serveursNextcloud.retenir(acces.urlServeur)
        return { ok: true, connexion: connexionPublique(session) }
      } catch (e) {
        if (e instanceof ErreurConnexionNextcloud) {
          return { ok: false, annulee: e.motif === 'annulee', note: e.message }
        }
        throw e
      } finally {
        tentativesNextcloud.delete(tentativeId)
      }
    },
  )

  ipcMain.handle('webdav:annulerConnexion', (_e, tentativeId: string) => {
    tentativesNextcloud.get(tentativeId)?.annuler()
  })

  ipcMain.handle('webdav:parcourir', async (_e, sessionId: string, chemin: string) => {
    try {
      return await listerContenuNextcloud(sessionsNextcloud.obtenir(sessionId), chemin)
    } catch (e) {
      throw messageParcours(e)
    }
  })

  ipcMain.handle(
    'webdav:choisirCorpus',
    async (_e, sessionId: string, chemin: string): Promise<ResultatConnexionWebDAV> => {
      const session = sessionsNextcloud.obtenir(sessionId)
      try {
        const contenu = await listerContenuNextcloud(session, chemin)
        if (!contenu.contientCorpus) {
          return { ok: false as const, note: 'Ce dossier ne contient pas de corpus Sonal.' }
        }
      } catch (e) {
        throw messageParcours(e)
      }
      return connecterWebDAV({
        urlServeur: adresseDossier(session, chemin),
        utilisateur: session.utilisateur,
        motDePasse: session.motDePasse,
      })
    },
  )

  ipcMain.handle(
    'webdav:creerCorpusDans',
    async (_e, sessionId: string, cheminParent: string, nomCorpus: string): Promise<ResultatConnexionWebDAV> => {
      const session = sessionsNextcloud.obtenir(sessionId)
      let chemin: string
      try {
        const parent = normaliserCheminNextcloud(cheminParent)
        const dossier = nomDossierDepuisCorpus(nomCorpus)
        chemin = parent ? `${parent}/${dossier}` : dossier
      } catch (e) {
        return { ok: false as const, note: e instanceof Error ? e.message : 'Nom de corpus invalide.' }
      }
      return creerWebDAV({
        urlServeur: adresseDossier(session, chemin),
        utilisateur: session.utilisateur,
        motDePasse: session.motDePasse,
        nomCorpus,
      })
    },
  )

  /* ── Conversion entre corpus local et corpus Nextcloud ─────────────────
   *  Convertir crée une copie dans un nouveau dossier, sans toucher l'original.
   *  Le renderer ouvre ensuite la copie par le parcours d'ouverture habituel.
   * ─────────────────────────────────────────────────────────────────────── */
  const signalerConversion = (message: string): void => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('conversion:progression', { message } satisfies ProgressionConversion)
    }
  }
  const refusConversion = (e: unknown): RefusConversion => {
    if (e instanceof ErreurDossierExistant) return { ok: false, raison: 'dossier-existant', dossier: e.dossier }
    if (e instanceof ErreurProjetNonVierge) return { ok: false, raison: 'projet-non-vierge', note: e.message }
    if (e instanceof ErreurHttp) {
      const notes: Record<number, string> = {
        401: 'Le serveur refuse ce compte. Connectez-vous de nouveau.',
        403: 'Votre compte n’a pas le droit d’écrire à cet emplacement.',
        413: 'Le serveur refuse un fichier de cette taille.',
        507: 'L’espace de stockage du serveur est plein.',
      }
      return { ok: false, raison: 'refus', note: `${notes[e.statut] ?? 'Le serveur n’a pas accepté la copie.'} Le corpus n’a pas été converti.` }
    }
    const code = (e as NodeJS.ErrnoException | null)?.code
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
      return { ok: false, raison: 'refus', note: 'Impossible d’écrire à cet emplacement. Choisissez un autre dossier.' }
    }
    if (code === 'ENOSPC') return { ok: false, raison: 'refus', note: 'Le disque est plein. Le corpus n’a pas été converti.' }
    return { ok: false, raison: 'refus', note: e instanceof Error ? e.message : 'La conversion a échoué.' }
  }

  ipcMain.handle(
    'conversion:versNextcloud',
    async (_e, sessionId: string, cheminParent: string, nomCorpus: string): Promise<ResultatConversionNextcloud> => {
      if (!contexteCharge || contextesDistants.actuel) {
        return { ok: false, raison: 'refus', note: 'Ouvrez d’abord le corpus local à convertir.' }
      }
      let baseUrl: string | null = null
      let identifiants = { utilisateur: '', motDePasse: '' }
      let racineCreee = false
      try {
        const session = sessionsNextcloud.obtenir(sessionId)
        identifiants = { utilisateur: session.utilisateur, motDePasse: session.motDePasse }
        const parent = normaliserCheminNextcloud(cheminParent)
        const dossier = nomDossierDepuisCorpus(nomCorpus)
        const clientParent = new ClientWebDAV({ baseUrl: adresseDossier(session, parent), identifiants })
        if (await dossierDistantExiste(clientParent, dossier)) {
          return { ok: false, raison: 'dossier-existant', dossier }
        }
        const source = lireSourceConversion(store, dossierCourant)
        baseUrl = adresseDossier(session, parent ? `${parent}/${dossier}` : dossier)
        racineCreee = (await new PublieurCorpus({ baseUrl, identifiants }).preparerRacine()).feuilleCreee
        const client = new ClientWebDAV({ baseUrl, identifiants })
        if (!(await profilerServeur(client)).preconditions) {
          throw new Error('Ce serveur ne protège pas les fichiers contre les écrasements entre collègues. Le corpus n’a pas été converti.')
        }
        const bilan = await copierVersNextcloud({
          source,
          dossierDocs: join(dossierCourant, DOSSIER_DOCS_PROJET),
          client,
          nom: nomCorpus,
          signaler: signalerConversion,
        })
        const config = coffre.enregistrer({ urlServeur: baseUrl, ...identifiants })
        return { ok: true, compte: sansSecret(config), bilan }
      } catch (e) {
        // Seul le dossier créé par cette conversion est retiré, avec ce qui a déjà été envoyé.
        if (racineCreee && baseUrl) await publierNettoyage(baseUrl, identifiants)
        return refusConversion(e)
      }
    },
  )

  /** Accès aux audios et documents du corpus distant ouvert, pour une copie sur le poste. */
  function accesCorpusDistant(contexte: ContexteDistantActif): AccesCorpusDistant {
    if (estContexteNextcloud(contexte)) {
      const client = contexte.miroir.accesClient()
      return {
        documents: client,
        telechargerAudio: async (reference, destination) => {
          if (reference.fournisseur === 'gitlab') throw new Error('Audio hors du corpus.')
          await client.getBinaireFichier(reference.chemin, destination)
        },
      }
    }
    return {
      telechargerAudio: async (reference, destination) => {
        if (reference.fournisseur === 'gitlab') {
          // Audio du dépôt absent de la copie de travail : lu à la version courante de la branche.
          const config = coffre.listerDestinationsGitLab().find((d) => d.id === contexte.id)
          if (!config) throw new Error('Destination GitLab inconnue.')
          const client = await authentificationGitLab.client(config.compteId, config.projetId)
          const transfert = new TransfertGitLab(
            client,
            async () => (await LecteurGitLab.depuisBranche(client, config.branche)).commit,
            config.racine,
          )
          await transfert.telechargerFichier(reference.chemin, destination)
          return
        }
        const base = resoudreBaseMedia(coffre, contexte.id)
        if (!base.ok) throw new Error('Dossier des médias indisponible.')
        await base.client.getBinaireFichier(reference.chemin, destination)
      },
    }
  }

  ipcMain.handle(
    'conversion:versLocal',
    async (_e, dossierParent: string, nomCorpus: string): Promise<ResultatConversionLocale> => {
      const contexte = contextesDistants.actuel
      if (!contexte) {
        return { ok: false, raison: 'refus', note: 'Ouvrez d’abord le corpus en ligne à convertir.' }
      }
      try {
        if (!existsSync(dossierParent)) throw new Error('L’emplacement choisi est introuvable.')
        const dir = join(dossierParent, nomDossierDepuisCorpus(nomCorpus))
        verifierCibleLocale(dir)
        if (existsSync(dir)) return { ok: false, raison: 'dossier-existant', dossier: basename(dir) }
        const source = lireSourceConversion(store, dossierCourant)
        const bilan = await copierVersLocal({
          source,
          acces: accesCorpusDistant(contexte),
          dirCible: dir,
          nom: nomCorpus,
          signaler: signalerConversion,
        })
        return { ok: true, dir, bilan }
      } catch (e) {
        return refusConversion(e)
      }
    },
  )

  ipcMain.handle(
    'conversion:versGitLab',
    async (
      _e,
      demande: DemandeOuvertureGitLab,
      nomCorpus: string,
      dossierMedias: DossierMediasNextcloud | null,
    ): Promise<ResultatConversionGitLab> => {
      if (!contexteCharge || contextesDistants.actuel) {
        return { ok: false, raison: 'refus', note: 'Ouvrez d’abord le corpus local à convertir.' }
      }
      const trace: TraceConversionGitLab = { fichiers: [], medias: [] }
      let depot: DepotCommitsGitLabClient | null = null
      let clientMedias: ClientWebDAV | null = null
      let bilan: BilanConversion
      let baseMedia: BaseMediaVerifiee | undefined
      try {
        const nom = nomCorpus.trim()
        if (!nom) throw new Error('Le nom du corpus est invalide.')
        const compte = coffre.listerComptesGitLab().find((c) => c.id === demande.compteId)
        if (!compte) throw new Error('Compte GitLab inconnu. Reconnectez-vous à GitLab.')
        const client = await authentificationGitLab.client(compte.id, demande.projetId)
        await verifierProjetVierge(client, demande.branche)
        const source = lireSourceConversion(store, dossierCourant)
        let medias: DossierMediasConversion | null = null
        if (dossierMedias) {
          const session = sessionsNextcloud.obtenir(dossierMedias.sessionId)
          const preparation = await preparerBaseMediaVerifiee({
            urlBase: adresseDossier(session, normaliserCheminNextcloud(dossierMedias.chemin)),
            utilisateur: session.utilisateur,
            motDePasse: session.motDePasse,
          })
          if (!preparation.ok) throw new Error('Le dossier Nextcloud des audios ne répond pas ou refuse ce compte.')
          baseMedia = preparation.base
          clientMedias = new ClientWebDAV({
            baseUrl: baseMedia.urlBase,
            identifiants: { utilisateur: baseMedia.utilisateur, motDePasse: baseMedia.motDePasse },
          })
          medias = { client: clientMedias, sousDossier: nomDossierDepuisCorpus(nom) }
        }
        depot = new DepotCommitsGitLabClient(client)
        bilan = await copierVersGitLab({
          source,
          depot,
          branche: demande.branche,
          medias,
          dossierDocs: join(dossierCourant, DOSSIER_DOCS_PROJET),
          nom,
          trace,
          signaler: signalerConversion,
        })
      } catch (e) {
        if (depot) await nettoyerConversionGitLab({ depot, branche: demande.branche, medias: clientMedias, trace })
        return refusConversion(e)
      }
      try {
        // Les audios n'étant pas dans le dépôt, le dossier Nextcloud est déclaré avec la destination.
        const ouverture = await transitionner(() => ouvertureGitLab.ouvrirCopie(demande, bilan.audios > 0 ? baseMedia : undefined))
        return { ok: true, ouverture, bilan }
      } catch (e) {
        return {
          ok: false,
          raison: 'refus',
          note: `Le corpus a été copié sur GitLab, mais il n’a pas pu être ouvert : ${e instanceof Error ? e.message : 'erreur inconnue'}. Ouvrez-le depuis « Ouvrir un corpus distant ».`,
        }
      }
    },
  )

  const ouverturesDistantes = new SuiviOuvertureDistante()
  function informerMiroir(fenetre: Electron.WebContents, progression: ProgressionMiroir) {
    if (!fenetre.isDestroyed()) fenetre.send('distant:progression', progression)
  }
  function ouvrirAvecSuivi<T>(fenetre: Electron.WebContents, ouvrir: (suivi: SuiviOuverture) => Promise<T>) {
    return transitionner(() => ouverturesDistantes.suivre(fenetre.id, p => informerMiroir(fenetre, p), ouvrir))
  }
  ipcMain.handle('distant:annulerOuverture', (e, id: string) => ouverturesDistantes.annuler(e.sender.id, id))

  /** Prépare entièrement un corpus distant avant de fermer l'ancien contexte,
   *  puis effectue une bascule atomique. */
  ipcMain.handle('webdav:ouvrir', (e, id: string, motDePasseSaisi?: string) =>
    ouvrirAvecSuivi(e.sender, async (suiviOuverture): Promise<OuvertureDistante> => {
      const config = coffre.lister().find((c) => c.id === id)
      if (!config) throw new Error('Compte distant inconnu')
      const motDePasse = motDePasseSaisi || coffre.motDePasse(id)
      if (!motDePasse) {
        throw new Error("Saisissez le mot de passe d'application pour cette session.")
      }
      const client = new ClientWebDAV({
        baseUrl: config.urlServeur,
        identifiants: { utilisateur: config.utilisateur, motDePasse },
      })
      const dirMiroir = join(app.getPath('userData'), 'miroirs', id)
      let evenementDuContexteCourant = (): boolean => true
      const surProgression = (p: ProgressionTransfert): void => {
        if (!evenementDuContexteCourant()) return
        for (const w of BrowserWindow.getAllWindows()) w.webContents.send('distant:progression', p)
      }
      const nouveauVerrouNatif = await sonderFilesLock(config.urlServeur, {
        utilisateur: config.utilisateur,
        motDePasse,
      })
      const contextePrecedent = contextesDistants.actuel
      const exclusionsSupplementaires =
        contextePrecedent?.id === id && estContexteNextcloud(contextePrecedent)
          ? contextePrecedent.sessions.idsTenus()
          : []
      const site = siteDepuisAdresseDav(config.urlServeur)
      const compteDav = nouveauVerrouNatif ? null : identifiantFichiersDepuisAdresseDav(config.urlServeur)
      const preparation = await preparerContexteNextcloud({
        id,
        dirLocal: dirMiroir,
        client,
        identite: () => ({ userId: compteDav ?? config.utilisateur, machineId, sessionId: SESSION_ID }),
        identifierCompte: site && compteDav ? () => lireIdentifiantFichiers({
          urlServeur: site, identifiantConnexion: config.utilisateur, motDePasseApplication: motDePasse,
        }) : undefined,
        verrouNatif: nouveauVerrouNatif,
        exclusionsSupplementaires,
        suiviOuverture,
        surProgression,
        surRetrogradation: (idRetire) => {
          if (!evenementDuContexteCourant()) return
          for (const w of BrowserWindow.getAllWindows()) {
            w.webContents.send('distant:sessionDegradee', idRetire)
          }
        },
      })

      if (motDePasseSaisi) coffre.memoriserMotDePasse(id, motDePasseSaisi)
      await fermerContexteActuel()
      store.viderApercusOperationTheme()
      store = preparation.contexte.store
      dossierCourant = preparation.contexte.dirLocal
      contextesDistants.remplacer(preparation.contexte)
      const captureInstallee = contextesDistants.capturer()!
      evenementDuContexteCourant = () => contextesDistants.estCourante(captureInstallee)
      ajouterRecentDistant(id)
      return {
        dir: dirMiroir,
        nom: preparation.corpus.nom ?? basename(config.urlServeur),
        corpus: preparation.corpus,
        distant: sansSecret(config),
        capacites: matriceCapacites('webdav'),
        verrous: preparation.verrous,
        verrousIndisponibles: preparation.verrousIndisponibles,
        inaccessibles: preparation.inaccessibles,
      }
    }),
  )

  // Ouverture GitLab : la séquence (préparation, coffre, fermeture,
  // installation) vit dans le service ; les handlers ne gardent que la file
  // de transitions, propriétaire unique de la sérialisation des bascules.
  const ouvertureGitLab: ServiceOuvertureGitLab = new ServiceOuvertureGitLab({
    coffre,
    authentification: authentificationGitLab,
    dirProfil: app.getPath('userData'),
    identiteSession: { machineId, sessionId: SESSION_ID },
    identifier: (destination) => migrationGitLab.preparation.identifier(destination),
    fermerContexte: fermerContexteActuel,
    installer: (destination, preparation) => {
      store.viderApercusOperationTheme()
      store = preparation.contexte.store
      dossierCourant = preparation.contexte.dirLocal
      contextesDistants.remplacer(preparation.contexte)
      ajouterRecentDistant(destination.id)
    },
  })

  const migrationGitLab: ServiceMigrationGitLab = new ServiceMigrationGitLab({
    authentification: authentificationGitLab, coffre, dirProfil: app.getPath('userData'),
    identite: { machineId, sessionId: SESSION_ID },
    ouvrir: (demande, signal) => ouvertureGitLab.ouvrirMigration(demande, signal),
    progression: (progression) => {
      for (const fenetre of BrowserWindow.getAllWindows()) {
        if (!fenetre.isDestroyed()) fenetre.webContents.send('migrer:gitlab:progression', progression)
      }
    },
  })
  ipcMain.handle('migrer:gitlab:decouvrir', (_e, demande: DemandeSourceMigrationGitLab) => migrationGitLab.decouvrir(demande))
  ipcMain.handle('migrer:gitlab:preparer', (_e, demande: DemandeBilanMigrationGitLab) => migrationGitLab.preparer(demande))
  ipcMain.handle('migrer:gitlab:lireEntretien', (_e, preparationId: string, index: number) => migrationGitLab.preparation.lireEntretien(preparationId, index))
  ipcMain.handle('migrer:gitlab:ajouterConversion', (_e, bilanId: string, index: number, conversion: ConversionEntretienMigrationGitLab) => migrationGitLab.ajouterConversion(bilanId, index, conversion))
  ipcMain.handle('migrer:gitlab:abandonner', (_e, preparationId: string) => migrationGitLab.abandonner(preparationId))
  ipcMain.handle('migrer:gitlab:listerSuivis', () => migrationGitLab.listerSuivis())
  ipcMain.handle('migrer:gitlab:executer', (_e, bilanId: string, confirmee: boolean) => transitionner(() => migrationGitLab.executer(bilanId, confirmee)))
  ipcMain.handle('migrer:gitlab:reprendre', (_e, operationId: string, confirmee: boolean, baseMedia?: DemandeConfigurationBaseMedia) => transitionner(() => migrationGitLab.reprendre(operationId, confirmee, baseMedia)))
  ipcMain.handle('migrer:gitlab:annuler', (_e, operationId: string) => migrationGitLab.annuler(operationId))

  ipcMain.handle(
    'gitlab:creerEtOuvrir',
    (_e, demande: DemandeCreationGitLab) => transitionner(() => ouvertureGitLab.creerEtOuvrir(demande)),
  )
  ipcMain.handle(
    'gitlab:enregistrerEtOuvrir',
    (e, demande: DemandeOuvertureGitLab) => ouvrirAvecSuivi(e.sender, suivi => ouvertureGitLab.enregistrerEtOuvrir(demande, suivi)),
  )

  ipcMain.handle(
    'gitlab:ouvrir',
    (e, id: string) => ouvrirAvecSuivi(e.sender, suivi => ouvertureGitLab.ouvrir(id, suivi)),
  )

  ipcMain.handle('gitlab:oublierDestination', (_e, id: string) =>
    transitionner(() => oublierCompte({
      id,
      idActif: contextesDistants.actuel?.id ?? null,
      fermerContexteActuel,
      desactiverContexte: () => contextesDistants.remplacer(null),
      oublier: (destinationId) => coffre.oublierDestinationGitLab(destinationId),
      lister: listerDestinationsGitLabPubliques,
    })),
  )

  /** « Actualiser » / pull doux : null si le corpus courant est local.
   *  Les fichiers SOUS NOTRE verrou sont exclus du pull — le miroir n'écrase
   *  jamais une copie de travail en session ; la divergence passe par If-Match
   *  à la publication.
   *  Les verrous sont enrichis pour les badges : scan `verrous/`, ou PROPFIND
   *  files_lock sur `entretiens/`. */
  ipcMain.handle('distant:tirer', async (e): Promise<ResultatTiragePublic | null> => {
    const execution = executerContexteCommun((contexte, estCourant) => contexte.actualiser((termines, total) => {
      if (estCourant()) informerMiroir(e.sender, { sens: 'entretiens', ouvertureId: null, termines, total })
    }))
    if (!execution) return null
    const resultat = await execution
    return resultat.courant ? resultat.valeur : null
  })

  /* ── Publication manuelle + reprise crash + badges ────────────────────── */

  /** Navigation du sélecteur de médias partagés.
   *  GitLab inventorie la base WebDAV locale.
   *  Son adresse et son secret ne quittent jamais le main. */
  ipcMain.handle(
    'distant:listerDossier',
    async (_e, dossier: string): Promise<ResultatListeDossierMedia | null> => {
      const execution = executerContexteCommun(async (contexte) => {
        if (contexte instanceof ContexteGitLab) {
          const resolution = resoudreBaseMedia(coffre, contexte.id)
          if (!resolution.ok) return { ok: false as const, motif: resolution.motif }
          return listerDossierMedia(resolution.client, dossier)
        }
        try {
          const entrees = await contexte.listerDossier(dossier)
          return { ok: true as const, entrees }
        } catch (erreur) {
          if (erreur instanceof ErreurHttp) {
            if (erreur.statut === 401 || erreur.statut === 403) {
              return { ok: false as const, motif: 'droits' as const }
            }
            if (erreur.statut === 404) {
              return { ok: false as const, motif: 'dossier-absent' as const }
            }
          }
          return { ok: false as const, motif: 'indisponible' as const }
        }
      })
      if (!execution) return null
      const resultat = await execution
      return resultat.courant ? resultat.valeur : null
    },
  )

  /** Contrôle le fichier choisi sans en lire le contenu. */
  ipcMain.handle('distant:verifierMedia', async (_e, chemin: string) => {
    try {
      verifierCheminMediaRelatif(chemin)
    } catch {
      return { ok: false as const, raison: 'chemin-invalide' as const }
    }
    const execution = executerContexteCommun(async (contexte) => {
      if (!(contexte instanceof ContexteGitLab)) return { ok: true as const }
      const resolution = resoudreBaseMedia(coffre, contexte.id)
      if (!resolution.ok) return { ok: false as const, raison: resolution.motif }
      const resultat = await verifierMediaDesignable(resolution.client, chemin)
      return resultat.ok
        ? { ok: true as const }
        : { ok: false as const, raison: resultat.motif }
    })
    if (!execution) return { ok: false as const, raison: 'indisponible' as const }
    const resultat = await execution
    return resultat.courant
      ? resultat.valeur
      : { ok: false as const, raison: 'indisponible' as const }
  })

  ipcMain.handle('distant:bilanAudios', (_e, id: string, tous: boolean) =>
    executerIntentionDistante(c => c.audios.bilan(id, tous === true)))
  ipcMain.handle('distant:annulerAudios', (_e, demande: string) =>
    executerIntentionDistante(async c => c.audios.annuler(demande)))
  ipcMain.handle('distant:telechargerAudio', async (e, demande: string, index: number) => {
    const resultat = await executerContexteDistant((c, courant) =>
      c.audios.telecharger(demande, index, (octets, total) => {
        if (courant() && !e.sender.isDestroyed()) e.sender.send('distant:progression', {
          sens: 'rapatriement', demande, index, chemin: '', octets, total,
        } satisfies ProgressionTransfert)
      }))
    return !!resultat?.courant && resultat.valeur
  })

  /** Prépare une URL opaque après avoir vérifié le média et les plages. */
  ipcMain.handle(
    'distant:preparerLectureMedia',
    async (_e, id: string): Promise<ResultatPreparationLectureMedia> => {
      const generation = contextesDistants.generationActuelle
      const execution = executerContexteCommun(async (contexte): Promise<ResultatPreparationLectureMedia> => {
        if (!(contexte instanceof ContexteGitLab)) {
          return { ok: false, raison: 'indisponible' }
        }
        const entretien = contexte.store.lireEntretien(id)
        if (!entretien.ok || !contexte.store.ouvrir().membership[id]) {
          return { ok: false, raison: 'fichier-absent' }
        }
        const designation = entretien.data.meta.audioDistant
        const chemin = designation?.chemin
        if (!chemin) return { ok: false, raison: 'fichier-absent' }
        try {
          verifierCheminMediaRelatif(chemin)
        } catch {
          return { ok: false, raison: 'chemin-invalide' }
        }
        if (designation.fournisseur === 'gitlab') {
          const audio = contexte.store.audios()[id]?.audio
          if (!audio || !contexte.store.cheminMediaAbs(audio)) return { ok: false, raison: 'fichier-absent' }
          return { ok: true, url: `sonal-media://abs/${encodeURIComponent(audio)}` }
        }
        if (!EXT_AUDIO.includes(extensionDe(chemin))) {
          return { ok: false, raison: 'format-non-pris-en-charge' }
        }
        const resolution = resoudreBaseMedia(coffre, contexte.id)
        if (!resolution.ok) return { ok: false, raison: resolution.motif }
        try {
          const cleBase = `${contexte.id}\u0000${resolution.base.urlBase}\u0000${resolution.base.utilisateur}`
          let capacite = capacitesPlagesMedia.get(cleBase)
          if (!capacite) {
            capacite = new CapacitePlagesBase()
            capacitesPlagesMedia.set(cleBase, capacite)
          }
          const plages = await capacite.mesurer(resolution.client, chemin)
          if (plages === 'non') return { ok: false, raison: 'plages-non-prises-en-charge' }
          if (plages === 'inconnue') return { ok: false, raison: 'indisponible' }
          const information = await informationMedia(resolution.client, chemin)
          return {
            ok: true,
            url: relaisMediaDistant.ouvrir({
              id,
              generation,
              chemin,
              client: resolution.client,
              information,
            }),
          }
        } catch (erreur) {
          if (erreur instanceof ErreurLectureMedia) {
            if (erreur.motif === 'fichier-absent') return { ok: false, raison: 'fichier-absent' }
            if (erreur.motif === 'droits') return { ok: false, raison: 'droits' }
          }
          return { ok: false, raison: 'indisponible' }
        }
      })
      if (!execution) return { ok: false, raison: 'indisponible' }
      const resultat = await execution
      return resultat.courant ? resultat.valeur : { ok: false, raison: 'indisponible' }
    },
  )

  /** Désignation audio : transaction courte pour un entretien fermé. */
  ipcMain.handle('distant:designerAudio', async (_e, id: string, cheminAudio: string, taille?: number) => {
    try {
      verifierCheminMediaRelatif(cheminAudio)
    } catch {
      return { ok: false as const, raison: 'chemin-invalide' }
    }
    const execution = executerContexteCommun(async (contexte) => {
      if (contexte instanceof ContexteGitLab) {
        const resolution = resoudreBaseMedia(coffre, contexte.id)
        if (!resolution.ok) return { ok: false as const, raison: resolution.motif }
        const media = await verifierMediaDesignable(resolution.client, cheminAudio)
        if (!media.ok) return { ok: false as const, raison: media.motif }
        return contexte.designerAudio(id, cheminAudio)
      }
      return contexte.designerAudio(id, cheminAudio, taille)
    })
    if (!execution) return { ok: false as const, raison: 'corpus-local' }
    const resultat = await execution
    return resultat.courant
      ? resultat.valeur
      : { ok: false as const, raison: 'contexte-remplace' }
  })

  /** Téléversement en flux d'un média choisi localement. */
  ipcMain.handle(
    'distant:televerserAudio',
    async (_e, sourceLocale: string, cheminCible: string) => {
      if (!contextesDistants.actuel) return { ok: false as const, raison: 'corpus-local' }
      let taille: number
      try {
        taille = statSync(sourceLocale).size
      } catch {
        return { ok: false as const, raison: 'lecture-impossible' }
      }
      const execution = executerContexteDistant((contexte, estContexteCourant) =>
        contexte.televerserFichier(
          cheminCible,
          sourceLocale,
          typeMimeAudio(cheminCible),
          (octets, total) => {
            if (!estContexteCourant()) return
            for (const w of BrowserWindow.getAllWindows()) {
              w.webContents.send('distant:progression', {
                sens: 'televersement',
                chemin: cheminCible,
                octets,
                total,
              } satisfies ProgressionTransfert)
            }
          },
        ))
      if (!execution) return { ok: false as const, raison: 'corpus-local' }
      try {
        const resultat = await execution
        if (!resultat.courant) return { ok: false as const, raison: 'contexte-remplace' }
        return resultat.valeur.ok ? { ...resultat.valeur, taille } : resultat.valeur
      } catch (e) {
        if (e instanceof ErreurHttp) return { ok: false as const, raison: String(e.statut) }
        return { ok: false as const, raison: 'reseau' }
      }
    },
  )

  /** « Publier maintenant » : publication sous le droit du contexte capturé. */
  ipcMain.handle('distant:publierEntretien', async (_e, id: string) => {
    const contexte = contextesDistants.actuel
    const execution = contexte instanceof ContexteGitLab
      ? executerContexteCommun((courant) => courant.publierEntretien(id))
      : executerContexteDistant((courant) => courant.publierEntretien(id))
    if (!execution) return { ok: false as const, raison: 'aucune session' }
    const resultat = await execution
    return resultat.courant
      ? resultat.valeur
      : { ok: false as const, raison: 'contexte-remplace' }
  })

  // Entretien modifié ailleurs pendant son ouverture : consultation et choix de l'utilisateur.
  ipcMain.handle('distant:versionServeurConflit', (_e, id: string) => {
    const contexte = contextesDistants.actuel
    return estContexteNextcloud(contexte) ? contexte.versionServeurEnConflit(id) : null
  })
  ipcMain.handle('distant:garderMaVersion', async (_e, id: string) => {
    const execution = executerContexteDistant((courant) => courant.garderMaVersion(id))
    if (!execution) return { ok: false as const, raison: 'aucune session' }
    const resultat = await execution
    return resultat.courant ? resultat.valeur : { ok: false as const, raison: 'contexte-remplace' }
  })
  ipcMain.handle('distant:prendreVersionServeur', async (_e, id: string) => {
    const execution = executerContexteDistant((courant) => courant.prendreVersionServeur(id))
    if (!execution) throw new Error('Aucun corpus en ligne ouvert.')
    const resultat = await execution
    if (!resultat.courant) throw new Error('Le corpus a changé pendant la commande.')
    return resultat.valeur
  })

  /** Orphelins détectables après un crash. */
  ipcMain.handle('distant:orphelins', async (): Promise<OrphelinDistant[] | null> => {
    if (contextesDistants.actuel instanceof ContexteGitLab) return []
    const execution = executerContexteDistant((contexte) => contexte.listerOrphelins())
    if (!execution) return null
    const resultat = await execution
    return resultat.courant ? resultat.valeur : null
  })

  /** Choix « reprendre et publier » du dialogue de reprise crash. */
  ipcMain.handle('distant:reprendreOrphelin', async (_e, cheminVerrou: string) => {
    const execution = executerContexteDistant((contexte) =>
      contexte.reprendreOrphelin(cheminVerrou))
    if (!execution) return { ok: false as const, raison: 'aucun corpus distant' }
    const resultat = await execution
    return resultat.courant
      ? resultat.valeur
      : { ok: false as const, raison: 'contexte-remplace' }
  })

  /** Choix « abandonner » du dialogue de reprise crash. */
  ipcMain.handle('distant:abandonnerOrphelin', async (_e, cheminVerrou: string) => {
    const execution = executerContexteDistant((contexte) =>
      contexte.abandonnerOrphelin(cheminVerrou))
    if (execution) await execution
  })

  /* --- Copies de divergence (fusion assistée) --- */

  /** Les copies mises de côté par les rétrogradations (publication 412). */
  ipcMain.handle('distant:listerDivergences', () => {
    const contexte = contextesDistants.actuel
    return estContexteNextcloud(contexte) ? contexte.sessions.listerDivergences() : []
  })
  /** Contenu d'une copie (null = absente/corrompue/chemin invalide). */
  ipcMain.handle('distant:lireDivergence', (_e, chemin: string) => {
    const contexte = contextesDistants.actuel
    return estContexteNextcloud(contexte) ? contexte.sessions.lireDivergence(chemin) : null
  })
  /** Jette une copie — choix EXPLICITE du dialogue, jamais automatique. */
  ipcMain.handle('distant:supprimerDivergence', (_e, chemin: string) => {
    const contexte = contextesDistants.actuel
    if (estContexteNextcloud(contexte)) contexte.sessions.supprimerDivergence(chemin)
  })

  let migrationActive: { migration: MigrationV1; proprietaire: Electron.WebContents } | null = null
  function obtenirMigration(e: IpcMainInvokeEvent): MigrationV1 {
    if (!migrationActive || migrationActive.proprietaire !== e.sender) throw new Error('Aucune migration en cours dans cette fenêtre.')
    return migrationActive.migration
  }
  async function abandonnerMigration(): Promise<void> {
    const active = migrationActive
    if (!active || active.migration.enBascule) return
    try { await active.migration.annuler() }
    finally { if (migrationActive === active) migrationActive = null }
  }
  ipcMain.handle('migrer:destination', (_e, chemin: string, nomDossier: string, emplacement?: string) => {
    const dossier = proposerDestinationMigration(chemin, nomDossier, emplacement)
    verifierCibleLocale(dossier)
    return dossier
  })
  ipcMain.handle('migrer:verifier', (_e, req: DemandeVerificationMigration) => {
    verifierCibleLocale(req.cheminCrp)
    for (const fichier of req.transcriptions ?? []) verifierCibleLocale(fichier.chemin)
    return inspecterSourcesMigration(req).bilan
  })
  ipcMain.handle('migrer:preparer', async (e, req: DemandePreparationMigration) => {
    if (migrationActive) throw new Error('Une migration est déjà en cours.')
    verifierCibleLocale(req.dossier)
    verifierCibleLocale(req.cheminCrp)
    for (const fichier of req.transcriptions ?? []) verifierCibleLocale(fichier.chemin)
    const migration = new MigrationV1(req)
    migrationActive = { migration, proprietaire: e.sender }
    try { return await migration.preparer() }
    catch (erreur) {
      if (migrationActive?.migration === migration) migrationActive = null
      throw erreur
    }
  })
  ipcMain.handle('migrer:lireEntretien', (e, index: number) => obtenirMigration(e).lireEntretien(index))
  ipcMain.handle('migrer:ajouterEntretien', (e, index: number, payload: PayloadImportEntretien, regles: RegleAnon[]) => {
    obtenirMigration(e).ajouterEntretien(index, payload, regles)
  })
  ipcMain.handle('migrer:annuler', async (e) => {
    if (migrationActive?.proprietaire === e.sender) await abandonnerMigration()
  })
  ipcMain.handle('migrer:finaliser', (e) => transitionner(async () => {
    const migration = obtenirMigration(e)
    try {
      migration.verifierAvantBascule()
      verifierCibleLocale(migration.dossier)
      migration.verrouillerBascule()
      return await executerTransitionPreparee(
        () => { migration.verifierAvantBascule(); return migration }, fermerContexteActuel,
        (cible) => {
          verifierCibleLocale(cible.dossier)
          cible.promouvoir()
          const nouveau = new CorpusStore(cible.dossier, true)
          const ouverture = finaliserBasculeLocale(nouveau, cible.dossier, nouveau.preparerOuverture())
          cible.marquerOuverte()
          return ouverture
        },
      )
    } catch (erreur) {
      try { await migration.nettoyer() }
      finally { if (migrationActive?.migration === migration) migrationActive = null }
      throw erreur
    }
  }))
  ipcMain.handle('migrer:terminer', (e) => transitionner(async () => {
    const migration = obtenirMigration(e)
    if (contextesDistants.actuel || dossierCourant !== migration.dossier) throw new Error('Le corpus préparé n’est plus le corpus courant.')
    const avertissement = migration.terminer()
    migrationActive = null
    return avertissement
  }))

  // Protocole `sonal-media` : ressources locales et relais WebDAV opaque.
  // Le handler capture `store` (réaffecté par changerDossier) ;
  // support des requêtes Range (l'élément <audio> de Chromium en dépend pour le seek).
  //   sonal-media://waveform/<id>  → PNG dérivé local.
  //   sonal-media://abs/<encoded>  → média local présent dans la whitelist du corpus.
  //   sonal-media://distant/<jeton> → média WebDAV sans chemin ni secret dans l'URL.
  protocol.handle('sonal-media', (req) => {
    const url = new URL(req.url)
    const hote = url.hostname
    if (hote === 'distant') {
      const jeton = url.pathname.replace(/^\/+/, '')
      return relaisMediaDistant.servir(
        jeton,
        contextesDistants.generationActuelle,
        req.method,
        req.headers.get('range'),
        req.signal,
        (id, chemin) => {
          try {
            const contexte = contextesDistants.actuel
            if (!(contexte instanceof ContexteGitLab)) return false
            const entretien = contexte.store.lireEntretien(id)
            return Boolean(
              entretien.ok &&
              contexte.store.ouvrir().membership[id] &&
              entretien.data.meta.audioDistant?.chemin === chemin,
            )
          } catch {
            return false
          }
        },
      )
    }
    let fichier: string | null = null
    if (hote === 'waveform') {
      // L'id est opaque (genId) ; on retire le `/` initial du pathname.
      const id = decodeURIComponent(url.pathname).replace(/^\/+/, '')
      fichier = store.cheminWaveform(id)
    } else if (hote === 'abs') {
      // Chemin absolu encodé : on retire le SEUL `/` initial ajouté par URL,
      // puis décode ; pour ne pas manger la barre initiale d'un chemin POSIX.
      const brut = url.pathname.replace(/^\//, '')
      fichier = store.cheminMediaAbs(decodeURIComponent(brut))
    }
    if (!fichier) return new Response('média introuvable', { status: 404 })
    const taille = statSync(fichier).size
    const entetes: Record<string, string> = {
      'Content-Type': MIME[extname(fichier).slice(1).toLowerCase()] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      // le renderer (origine Vite en dev, file:// en prod) fetch() ce schéma.
      'Access-Control-Allow-Origin': '*',
    }
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.get('range') ?? '')
    if (m) {
      const debut = Number(m[1])
      const fin = m[2] ? Math.min(Number(m[2]), taille - 1) : taille - 1
      entetes['Content-Range'] = `bytes ${debut}-${fin}/${taille}`
      entetes['Content-Length'] = String(fin - debut + 1)
      const flux = Readable.toWeb(createReadStream(fichier, { start: debut, end: fin }))
      return new Response(flux as unknown as BodyInit, { status: 206, headers: entetes })
    }
    entetes['Content-Length'] = String(taille)
    const flux = Readable.toWeb(createReadStream(fichier))
    return new Response(flux as unknown as BodyInit, { status: 200, headers: entetes })
  })
  ipcMain.handle(
    'corpus:poserValeur',
    async (_e, entretienId: string, cible: CibleValeur, idVar: string, idMod: string) => {
      const ok = store.poserValeur(entretienId, cible, idVar, idMod)
      const contexte = contextesDistants.actuel
      if (ok && estContexteNextcloud(contexte)) contexte.sessions.noterSale(entretienId)
      return ok
    },
  )
  // Lot « modifier en lot » : distant → transactions (verrou court par entretien,
  // échecs nommés) ; local → boucle directe du store. Mêmes résultats dans les deux modes.
  ipcMain.handle('corpus:poserValeurLot', (_e, items: ItemLotValeur[]) => {
    exigerGeste(fournisseurCourant(), 'valeurs.lot')
    validerLotValeur(items)
    return executerSelonFournisseur(
      (contexte) => contexte.transactions.poserValeurLot(items),
      (contexte) => contexte.poserValeurLot(items),
    ) ?? poserValeurLotLocal(store, items)
  })

  // Le main extrait le texte des documents ; le renderer interprète la transcription.
  // Les dialogues natifs peuvent être remplacés par les tests.
  // `defaultPath` optionnel : en session démo, le dialogue s'ouvre dans le dossier des sources ;
  //  l'utilisateur y retrouve les fichiers.
  // Modale « Ajouter un entretien » (à la SonalPi1, ajout-entretien.html) :
  //  DEUX zones — celle-ci choisit le fichier d'ENTRETIEN (contenu lu ici,
  //  parsé côté renderer) ; la zone son passe par dialog:choisirAudio.
  //  Le main ne touche l'audio qu'à corpus:assignerAudio, qui le RÉFÉRENCE,
  //  sans jamais le lire en mémoire.
  ipcMain.handle('dialog:choisirTexte', async (e, defaultPath?: string) => {
    const r = await montrerOuvrir(e, {
      defaultPath,
      properties: ['openFile'],
      filters: [{ name: 'Entretien', extensions: EXT_TEXTE_ENTRETIEN }],
    })
    if (r.canceled || r.filePaths.length === 0) return null
    return lireFichierEntretien(r.filePaths[0])
  })
  ipcMain.handle('fichier:extraireTexteEntretien', (_e, nom: string, octets: Uint8Array) =>
    extraireTexteEntretien(nom, octets),
  )
  // « Assigner un SRT… » (vue Corpus) : le dialogue n'accepte QUE des transcriptions chronométrées (SRT/VTT) ;
  //  l'entretien recevra texte + ancres.
  ipcMain.handle('dialog:choisirSrt', async (e, defaultPath?: string) => {
    const r = await montrerOuvrir(e, {
      defaultPath,
      properties: ['openFile'],
      filters: [{ name: 'Sous-titres (SRT / VTT)', extensions: ['srt', 'vtt'] }],
    })
    if (r.canceled || r.filePaths.length === 0) return null
    return { nom: basename(r.filePaths[0]), contenu: readFileSync(r.filePaths[0], 'utf8') }
  })
  // Zones « fichier son » de la modale + « Assigner un audio… » :
  // en réalité, le filtre couvre AUDIO + VIDÉO (les deux sont assignables).
  ipcMain.handle('dialog:choisirAudio', async (e, defaultPath?: string) => {
    const r = await montrerOuvrir(e, {
      defaultPath,
      properties: ['openFile'],
      filters: [{ name: 'Média (audio / vidéo)', extensions: EXT_MEDIA }],
    })
    if (r.canceled || r.filePaths.length === 0) return null
    return r.filePaths[0]
  })
  // Largeur du panneau vidéo, mémorisée PAR CORPUS (clé = chemin du dossier).
  ipcMain.handle('media:lireLargeurVideo', (_e, dir: string) => {
    const s = lireSettings()
    const w = s.largeurVideo?.[dir]
    return typeof w === 'number' && Number.isFinite(w) ? w : null
  })
  ipcMain.handle('media:ecrireLargeurVideo', (_e, dir: string, largeur: number) => {
    const s = lireSettings()
    s.largeurVideo = { ...(s.largeurVideo ?? {}), [dir]: largeur }
    ecrireSettings(s)
  })
  // La navigation est locale au profil : elle ne modifie jamais le corpus partagé.
  const cleNavigationProjetCourant = () => contextesDistants.actuel
    ? `distant:${contextesDistants.actuel.id}`
    : `local:${dossierCourant}`
  ipcMain.handle('profil:lireNavigationProjet', (): MemoireNavigationProjet => {
    const cle = cleNavigationProjetCourant()
    return { cle, navigation: lireSettings().navigationProjets?.[cle] ?? null }
  })
  ipcMain.handle('profil:memoriserNavigationProjet', (_e, cle: string, navigation: NavigationProjet) => {
    if (typeof cle !== 'string' || cle === '' || cle.length > 4096 || !estNavigationProjet(navigation)) {
      throw new Error('Emplacement de projet invalide.')
    }
    const s = lireSettings()
    const navigations = { ...(s.navigationProjets ?? {}) }
    delete navigations[cle]
    navigations[cle] = navigation
    const recentes = Object.entries(navigations).slice(-64)
    s.navigationProjets = Object.fromEntries(recentes)
    ecrireSettings(s)
  })
  // Dernier signataire des commentaires (settings.json, niveau profil).
  ipcMain.handle('profil:lireSignataire', () => lireSettings().signataire ?? '')
  ipcMain.handle('profil:memoriserSignataire', (_e, nom: string) => {
    const s = lireSettings()
    s.signataire = typeof nom === 'string' ? nom.trim() : ''
    ecrireSettings(s)
  })
  // Zoom de la liste des entretiens (settings.json, niveau profil) ; null si jamais réglé.
  ipcMain.handle('profil:lireZoomEntretiens', () => lireSettings().zoomEntretiens ?? null)
  ipcMain.handle('profil:memoriserZoomEntretiens', (_e, zoom: unknown) => {
    if (!estZoomEntretiens(zoom)) return
    const s = lireSettings()
    s.zoomEntretiens = zoom
    ecrireSettings(s)
  })
  // Picker de dossier PUR (aucun effet de bord sur le store), utilisé par la modale démo.
  // `kind` (sources | corpus) hinte le défaut ; soit `Documents/Sonal/démo/<kind>`, modifiable ;
  //  le retour est le chemin choisi ; le corpus est ensuite OUVERT via corpus:ouvrirDossier.
  ipcMain.handle('dialog:choisirDossier', async (e, kind?: 'sources' | 'corpus' | 'projet', proposition?: string) => {
    const defaultPath = proposition ?? (kind ? join(app.getPath('documents'), 'Sonal') : undefined)
    const r = await montrerOuvrir(e, {
      defaultPath,
      properties: ['openDirectory', 'createDirectory'],
    })
    if (r.canceled || r.filePaths.length === 0) return null
    return r.filePaths[0]
  })
  ipcMain.handle('dialog:choisirExport', async (e, nomSuggere: string, contenu: string, encodage?: EncodageTexte) => {
    const r = await montrerSauver(e, { defaultPath: nomSuggere })
    if (r.canceled || !r.filePath) return null
    if (encodage === 'windows-1252') writeFileSync(r.filePath, encoderWindows1252(contenu))
    else writeFileSync(r.filePath, contenu, 'utf8')
    return r.filePath
  })
  // Exports d'entretien en DOCX/PDF : GENERATION (buffer construit côté main,
  // lib `docx` / printToPDF), puis CHOIX DE DESTINATION, puis ECRITURE
  // ATOMIQUE — trois primitives séparées, réutilisables par un futur export
  // corpus qui choisirait la destination une fois pour un lot.
  ipcMain.handle('export:entretienDocx', async (e, demande: DemandeExportDocx): Promise<string | null> => {
    const buffer = await construireDocxBuffer(demande)
    const chemin = await choisirDestination(e, {
      defaultPath: demande.nomSuggere,
      filters: [{ name: 'Document Word', extensions: ['docx'] }],
    })
    if (!chemin) return null
    ecrireFichierAtomique(chemin, buffer)
    return chemin
  })
  // URL audio locale pour l'export HTML : le chemin est vérifié par le main
  // (whitelist des audioRef du corpus + existence disque) ; null sinon.
  ipcMain.handle('export:audioLocal', (_e, audioRef: string): string | null =>
    urlAudioLocal(store, audioRef),
  )
  // Instantané d'un entretien NON ouvert, assemblé par le main depuis les
  // fichiers natifs (export de lot) ; échec typé, jamais une exception.
  ipcMain.handle('export:instantaneCorpus', (_e, id: string) =>
    assemblerInstantaneDistant(store, id),
  )
  // Session d'écriture d'un lot de corpus : dossier choisi UNE fois, puis
  // écritures atomiques limitées à ce dossier (noms re-sécurisés au main).
  ipcMain.handle('export:corpusChoisirDossier', (e, nomSuggere: string, nouveauProjet?: boolean) =>
    choisirDossierCorpus(e, nomSuggere, nouveauProjet === true),
  )
  ipcMain.handle('export:corpusLister', (e) => listerDossierCorpus(e))
  ipcMain.handle('export:corpusEcrireTexte', (e, nom: string, contenu: string) =>
    ecrireTexteCorpus(e, nom, contenu),
  )
  ipcMain.handle('export:corpusEcrireDocx', (e, demande: DemandeExportDocxCorpus, nom: string) =>
    ecrireDocxCorpus(e, demande, nom),
  )
  ipcMain.handle('export:corpusEcrirePdf', (e, nom: string, html: string) =>
    ecrirePdfCorpus(e, nom, html),
  )
  ipcMain.handle('export:corpusCopierMedia', (e, urlAudio: string) =>
    copierMediaCorpus(e, urlAudio),
  )
  ipcMain.handle('export:corpusEcrireQualcoder', (e, modele: QualcoderExportModel) =>
    ecrireQualcoderCorpus(e, modele),
  )
  ipcMain.handle('export:corpusFermer', (e) => fermerExportCorpus(e))
  ipcMain.handle('export:entretienPdf', async (e, demande: DemandeExportPdf): Promise<string | null> => {
    const buffer = await imprimerPdf(demande.html)
    const chemin = await choisirDestination(e, {
      defaultPath: demande.nomSuggere,
      filters: [{ name: 'Document PDF', extensions: ['pdf'] }],
    })
    if (!chemin) return null
    ecrireFichierAtomique(chemin, buffer)
    return chemin
  })
  // Import d'un MODÈLE de modalités (« Importer un modèle… » dans l'éditeur de variables) :
  //  le dialogue n'accepte qu'un JSON, lu ici (même gabarit que dialog:choisirTexte) ;
  //  la validation du contenu se fait côté renderer.
  ipcMain.handle('dialog:choisirJson', async (e, defaultPath?: string, libelle?: string) => {
    const r = await montrerOuvrir(e, {
      defaultPath,
      properties: ['openFile'],
      filters: [{ name: `${typeof libelle === 'string' && libelle ? libelle : 'Modèle de modalités'} (JSON)`, extensions: ['json'] }],
    })
    if (r.canceled || r.filePaths.length === 0) return null
    return { nom: basename(r.filePaths[0]), contenu: readFileSync(r.filePaths[0], 'utf8') }
  })
  // Registre « Mes modèles » (niveau profil, settings.json). La liste ne se construit qu'à la lecture ;
  //  le dédoublonnage par nom (insensible à la casse) vit à l'ajout ; un ré-import met simplement le modèle à jour.
  ipcMain.handle('modeles:lire', (): ModeleEAV[] => lireSettings().modelesUtilisateur ?? [])
  ipcMain.handle('modeles:ajouter', (_e, modele: ModeleEAV): ModeleEAV[] => {
    const s = lireSettings()
    const liste = [...(s.modelesUtilisateur ?? [])]
    const cle = (nom: string) => nom.trim().toLowerCase()
    const i = liste.findIndex((m) => cle(m.nom) === cle(modele.nom))
    if (i >= 0) liste[i] = modele
    else liste.push(modele)
    s.modelesUtilisateur = liste
    ecrireSettings(s)
    return liste
  })

  return async () => {
    await fileTransitions
    await abandonnerMigration()
    clearInterval(minuteurSessionsGitLab)
    powerMonitor.removeListener('suspend', surSuspensionSysteme)
    powerMonitor.removeListener('resume', surReveilSysteme)
    const contexte = contextesDistants.actuel
    relaisMediaDistant.invaliderTout()
    await contexte?.fermer()
  }
}

/** Ressources « Documents exemples » des Docs cadre (même principe que CorpusTest).
 *  Dev : ressources/ à la racine du projet ; prod : copié en ressources empaquetées. */
function cheminExemplesDocsCadre(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'docsCadreExemples')
    : join(app.getAppPath(), 'ressources', 'docsCadreExemples')
}

function enregistrerIpcExemples(): void {
  ipcMain.handle('exemples:etat', () => exemplesLocaux.etat())
  ipcMain.handle('exemples:textesSources', () => exemplesLocaux.textesSources())
  ipcMain.handle('exemples:selectionner', (_e, dir: string) => exemplesLocaux.selectionner(dir))
  ipcMain.handle('exemples:rattacher', (_e, dir: string, ancienDir?: string) => exemplesLocaux.rattacher(dir, ancienDir))
  ipcMain.handle('exemples:restaurerSources', () => exemplesLocaux.restaurerSources())
  ipcMain.handle('exemples:voirSources', async (_e, dossier?: DossierFichiersExercice) => {
    const sousDossiers: Record<DossierFichiersExercice, string> = {
      audio: 'audio',
      transcriptions: 'srt',
      documents: 'docs',
    }
    const sources = exemplesLocaux.etat().sources
    const cible = dossier && Object.hasOwn(sousDossiers, dossier)
      ? join(sources, sousDossiers[dossier])
      : sources
    const erreur = await shell.openPath(cible)
    if (erreur) throw new Error('Nous ne retrouvons pas les fichiers d’exercice. Revenez aux parcours pour les restaurer.')
    return ''
  })
}

// Les dialogues de migration ne modifient ni les sources ni le contexte actif.
function enregistrerIpcMigration(): void {
  ipcMain.handle('migrer:choisirCrp', async (e) => {
    const r = await montrerOuvrir(e, { properties: ['openFile'], filters: [{ name: 'Corpus SonalPi1', extensions: ['crp'] }] })
    if (r.canceled || !r.filePaths.length) return null
    const lecture = lireFichierCorpus(r.filePaths[0])
    if (compteDuMiroir(lecture.chemin, join(app.getPath('userData'), 'miroirs')) !== null) throw new Error('Ce fichier appartient à un miroir géré.')
    if (lecture.classification.type !== 'v1') throw new Error('Ce fichier n’est pas un corpus SonalPi1.')
    return lecture.chemin
  })
  ipcMain.handle('migrer:choisirTranscription', async (e) => {
    const r = await montrerOuvrir(e, {
      title: 'Retrouver la transcription de l’entretien', properties: ['openFile'],
      filters: [{ name: 'Transcriptions', extensions: ['sonal', 'Sonal', 'SONAL', 'txt', 'srt', 'vtt'] }],
    })
    return r.canceled ? null : r.filePaths[0] ?? null
  })
  ipcMain.handle('migrer:choisirEmplacement', async (e, emplacement?: string) => {
    const r = await montrerOuvrir(e, { defaultPath: emplacement ?? app.getPath('documents'), properties: ['openDirectory'] })
    return r.canceled ? null : r.filePaths[0] ?? null
  })
}

const transcriptions = new ServiceTranscription({
  lireChemin: () => lireSettings().transcrimoi,
  memoriserChemin: (chemin) => {
    const s = lireSettings()
    s.transcrimoi = chemin
    ecrireSettings(s)
  },
  dossierTravail: join(app.getPath('userData'), 'transcriptions'),
})

// En développement, une liste de versions à essayer peut remplacer celle de l'application.
const versionsAEssayer = app.isPackaged ? undefined : process.env.SONALPI_VERSIONS_TRANSCRIMOI
const installationTranscrimoi = new InstallationTranscrimoi({
  dossier: join(app.getPath('userData'), 'transcrimoi'),
  versions: versionsAEssayer ? lireVersions(versionsAEssayer) : VERSIONS_TRANSCRIMOI,
  // Passe par le réseau de Chromium, qui respecte le proxy du poste.
  telecharger: (url, options) => net.fetch(url, options),
})

// Transcription automatique par Transcrimoi, installé à part sur le poste.
function enregistrerIpcTranscription(): void {
  ipcMain.handle('transcription:etat', () => transcriptions.etat())
  ipcMain.handle('transcription:localiser', async (e) => {
    const r = await montrerOuvrir(e, {
      title: 'Où se trouve Transcrimoi ?',
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'Transcrimoi', extensions: ['exe'] }] : [],
    })
    if (r.canceled || r.filePaths.length === 0) return null
    return transcriptions.adopter(r.filePaths[0])
  })
  ipcMain.handle('transcription:ouvrirPageInstallation', () => ouvrirPageTranscrimoi())
  ipcMain.handle('transcription:versions', () => installationTranscrimoi.proposees(lireSettings().transcrimoi))
  ipcMain.handle('transcription:installer', async (e, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Version de Transcrimoi invalide.')
    const envoyer = (p: ProgressionInstallation | null): void => {
      if (!e.sender.isDestroyed()) e.sender.send('transcription:installation', p)
    }
    const executable = await installationTranscrimoi.installer(id, envoyer).finally(() => envoyer(null))
    return executable ? transcriptions.adopter(executable) : null
  })
  ipcMain.handle('transcription:annulerInstallation', () => installationTranscrimoi.annuler())
  // L'avancement et l'issue ne sont envoyés qu'à la fenêtre qui a lancé la transcription.
  ipcMain.handle('transcription:lancer', (e, entretienId: unknown, cheminAudio: unknown) => {
    if (typeof entretienId !== 'string' || entretienId === '' || typeof cheminAudio !== 'string' || cheminAudio === '') {
      throw new Error('Demande de transcription invalide.')
    }
    const envoyer = (canal: string, donnee: unknown): void => {
      if (!e.sender.isDestroyed()) e.sender.send(canal, donnee)
    }
    return transcriptions.lancer(entretienId, cheminAudio, {
      progression: (p) => envoyer('transcription:progression', p),
      fin: (f) => envoyer('transcription:fin', f),
    })
  })
  ipcMain.handle('transcription:annuler', (_e, entretienId: unknown) => {
    if (typeof entretienId === 'string') transcriptions.annuler(entretienId)
  })
}

let nettoyerAvantQuit: (() => Promise<void>) | null = null
let fermetureAutorisee = false
let fermetureEnCours = false

app.whenReady().then(() => {
  if (!instancePrincipale) return
  const nettoyerCorpus = enregistrerIpcCorpus()
  nettoyerAvantQuit = async () => {
    await Promise.all([transcriptions.toutAnnuler(), installationTranscrimoi.suspendre()])
    await nettoyerCorpus()
  }
  enregistrerIpcExemples()
  enregistrerIpcMigration()
  enregistrerIpcTranscription()
  majMenu()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', (evenement) => {
  if (fermetureAutorisee) return
  evenement.preventDefault()
  if (fermetureEnCours) return
  fermetureEnCours = true
  void executerFermetureApplication({
    viderRenderers: viderRenderersAvantFermeture,
    nettoyerDistant: nettoyerAvantQuit,
    abandon: new Promise<void>((resolve) => ipcMain.once('application:fermerSansAttendre', () => resolve())),
    quitter: () => {
      fermetureAutorisee = true
      app.quit()
    },
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
