import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { EtatMenuApplication } from '../shared/menuApplication'
import type { OptionsTableCorrespondance, ApercuExportCorrespondance } from '../shared/corpus/tablesCorrespondance'
import type { DemandeRenommageAnon, ApercuRenommageAnon, BilanRenommageAnon, SuiviRenommageAnon } from '../shared/corpus/renommageAnon'
import type { DemandeDissociationAnon, ApercuDissociationAnon, BilanDissociationAnon, BilanDissociationDistant, SuiviDissociationAnon } from '../shared/corpus/dissociationAnon'
import type { DemandeAjoutVarianteAnon, ResultatAjoutVarianteAnon } from '../shared/corpus/variantesAnon'
import type { DemandeRetraitVarianteAnon, ApercuRetraitVarianteAnon, BilanRetraitVarianteAnon, BilanRetraitVarianteDistant, SuiviRetraitVarianteAnon } from '../shared/corpus/retraitVarianteAnon'
import type { DemandeRetraitAliasAnon, ApercuRetraitAliasAnon, BilanRetraitAliasAnon } from '../shared/corpus/retraitAliasAnon'
import type { BlocageRetraitAnon } from '../shared/corpus/lotAnon'
import type { DemandeSuppressionAnon, ApercuSuppressionAnon, BilanSuppressionAnon, BilanSuppressionDistant, SuiviSuppressionAnon } from '../shared/corpus/suppressionAnon'
import type { DocumentCorrespondance, CorrectionCorrespondance, ApercuImportCorrespondance, ChoixImportCorrespondance, BilanImportCorrespondance, SuiviImportCorrespondances } from '../shared/corpus/importCorrespondances'
import type {
  Categorie,
  CibleValeur,
  CorpusFichier,
  DossierCorpus,
  EntreeRecent,
  EntretienFichier,
  ItemLotValeur,
  CibleRegleAnon,
  LectureEntretien,
  MarqueurDemo,
  MatriceCorpus,
  ModeTriEntretiens,
  ModeleEAV,
  NoteCategory,
  ResultatLotValeur,
  ResultatLotAnon,
  OuvertureCorpus,
  OuvertureEntretienEdition,
  PatchCategorie,
  PayloadEntretien,
  PayloadImportEntretien,
  TranscriptionEntretien,
  RegleAnon,
  ResultatArchiveCorpus,
  ResultatSuppression,
  ResultatSuppressionCategorie,
  SegmentThematique,
  Variable,
  DemandeExportDocx,
  DemandeExportPdf,
  DemandeExportDocxCorpus,
  ParamsAnon,
} from '../shared/format'
import type { ApiGitLab } from '../shared/gitlab'
import type { ApiWebDAV } from '../shared/webdav'
import type { ApiConversionCorpus, ProgressionConversion } from '../shared/conversionCorpus'
import type { MemoireNavigationProjet, NavigationProjet } from '../shared/navigationProjet'
import type {
  InventaireDossierDocsCadre,
  ResultatLectureDocsCadre,
  ResultatMutationDocsCadre,
  SourceDocumentCadre,
} from '../shared/docsCadre'
import type { ScanRegle } from '../shared/corpus/scanAnon'
import type { BilanImportThemes, ThemeEchange } from '../shared/corpus/echangeThemes'
import type {
  ApercuOperationTheme,
  DemandeOperationTheme,
  DetailsOperationTheme,
  OptionsExecutionOperationTheme,
  ProgressionOperationTheme,
  ResultatOperationTheme,
  SuiviOperationTheme,
  PreparationRepriseOperationTheme,
} from '../shared/corpus/themes'
import type { InventaireIdentitesLocuteurs } from '../shared/corpus/inventaireLocuteurs'
import type { CommandeRenommageLocuteur, DemandeRenommageParticipation, DemandeIdentificationLocuteur, DemandeRapprochementNommage } from '../shared/corpus/contratsLocuteurs'
import type { ReferenceParticipation } from '../shared/locuteurs'
import type { VueLocuteursCorpus } from '../shared/corpus/repertoireLocuteurs'
import type { DetailsLocuteurs } from '../shared/corpus/detailsLocuteurs'
import type { SuiviCorrectionLocuteurs } from '../shared/corpus/suiviCorrectionsLocuteurs'
import type { CommandeCorrectionLocuteurs } from '../shared/corpus/contratsLocuteurs'
import type { CommandeNotes, InventaireNotes } from '../shared/corpus/notes'
import type { EntreeJournalCorpusVue, ResultatAnnulationCorpus } from '../shared/corpus/journal'
import type { CommandeRecueils } from '../shared/corpus/recueils'
import type { ResultatInstantaneCorpus, ResultatEcritureCorpus } from '../shared/export/corpus'
import type { QualcoderExportModel } from '../shared/export/qualcoder/modele'
import type { CommandeCas } from '../shared/corpus/cas'
import type { CommandeTableauBord } from '../shared/corpus/tableaubord'
import type { CommandeTraitementsLexico } from '../shared/lexico/traitements'
import type { ImpactSuppressionEntretien } from '../shared/corpus/suppressionEntretien'
import type {
  ApiDistant,
  EtatSessionPublic,
  ProgressionTransfert,
  ProgressionMiroir,
  ResultatFermetureSession,
} from '../shared/distant'
import type { DemandePreparationMigration, DemandeVerificationMigration } from '../shared/migrationV1'
import type { DemandeOuvertureExterne, PontOuvertureFichier } from '../shared/ouvertureFichier'
import type { DossierFichiersExercice, EtatExemples, InstallationExemple, TravailExemple } from '../shared/exemples'
import type { ApiMigrationGitLab, ProgressionMigrationGitLab } from '../shared/corpus/migrationGitLab'
import { CORPUS_SUPPRIME } from '../shared/format'
import type { OperationAterminer } from '../shared/corpus/operationsAterminer'
import type { ApiTranscription, FinTranscription, ProgressionInstallation, ProgressionTranscription } from '../shared/transcription'
import { doitRelireSuivi } from './operationsAvecSuivi'

// Invocation IPC avec garde « corpus courant supprimé » :
// tout appel qui échoue avec la sentinelle CORPUS_SUPPRIME déclenche une bascule.
// Le main bascule vers le récent vivant suivant (`corpus:apresSuppression`),
// prévient les abonnés (surSuppressionCourant), puis LAISSE PASSER l'erreur ;
// l'opération visait l'ancien corpus, elle ne doit pas s'exécuter sur le nouveau.
const ecoutesSuppression: ((r: OuvertureCorpus | null) => void)[] = []
const ecoutesFinOperationCorpus = new Set<() => void>()
let suiviOperationConnu = false
function invoquer<T>(canal: string, ...args: unknown[]): Promise<T> {
  let echec = false
  return ipcRenderer.invoke(canal, ...args).catch((err: unknown) => {
    echec = true
    const message = err instanceof Error ? err.message : String(err)
    if (!message.includes(CORPUS_SUPPRIME)) throw err
    return ipcRenderer.invoke('corpus:apresSuppression').then((suivant) => {
      for (const cb of [...ecoutesSuppression]) cb(suivant as OuvertureCorpus | null)
      throw err
    })
  }).finally(() => {
    if (doitRelireSuivi(canal, echec, suiviOperationConnu)) {
      for (const cb of ecoutesFinOperationCorpus) {
        try { cb() } catch (e) { console.error(e) }
      }
    }
  }) as Promise<T>
}

// Pont du store « dossier de corpus » : le renderer ne touche JAMAIS le disque directement ;
// tout passe par le main process.
contextBridge.exposeInMainWorld('sonal', {
  platform: process.platform,
  application: {
    ouvrirKitPedagogique: (): Promise<void> => invoquer('application:ouvrirKitPedagogique'),
    ouvrirDocumentation: (entree: 'guide' | 'faq' | 'pseudonymisation'): Promise<void> => invoquer('application:ouvrirDocumentation', entree),
    /** Demande du main avant fermeture : attendre le callback, puis acquitter. */
    surPreparationFermeture: (cb: () => Promise<void>): (() => void) => {
      const ecouteur = async (_e: Electron.IpcRendererEvent, jeton: string): Promise<void> => {
        try {
          await cb()
          ipcRenderer.send('application:fermeturePrete', jeton, true)
        } catch {
          ipcRenderer.send('application:fermeturePrete', jeton, false)
        }
      }
      ipcRenderer.on('application:preparerFermeture', ecouteur)
      return () => ipcRenderer.removeListener('application:preparerFermeture', ecouteur)
    },
    /** Ferme sans attendre la fin de l'envoi au serveur ; le travail reste sur le poste. */
    fermerSansAttendre: (): void => ipcRenderer.send('application:fermerSansAttendre'),
    surSuspensionSysteme: (cb: () => Promise<void>): (() => void) => {
      const ecouteur = (): void => { void cb() }
      ipcRenderer.on('application:systemeSuspendu', ecouteur)
      return () => ipcRenderer.removeListener('application:systemeSuspendu', ecouteur)
    },
    surReveilSysteme: (cb: () => Promise<void>): (() => void) => {
      const ecouteur = (): void => { void cb() }
      ipcRenderer.on('application:systemeReveille', ecouteur)
      return () => ipcRenderer.removeListener('application:systemeReveille', ecouteur)
    },
  },
  /** Menu applicatif (construit côté main) : les items émettent un canal,
   *  le renderer route vers les actions/modales existantes. */
  menu: {
    actualiserEtat: (etat: EtatMenuApplication): void => { ipcRenderer.send('menu:etat', etat) },
    /** Action de menu (voir menuApplication.ts). Renvoie le désabonnement. */
    surAction: (
      cb: (action: string, mode?: ModeTriEntretiens) => void,
    ): (() => void) => {
      const ecouteur = (
        _e: Electron.IpcRendererEvent,
        action: string,
        mode?: ModeTriEntretiens,
      ): void => cb(action, mode)
      ipcRenderer.on('menu:action', ecouteur)
      return () => ipcRenderer.removeListener('menu:action', ecouteur)
    },
    /** Choix d'un corpus récent (entrée locale OU distante, jamais un chemin
     *  miroir) ; le renderer route vers ouvrirRecent. Renvoie le désabonnement. */
    surOuvrirRecent: (cb: (entree: EntreeRecent) => void): (() => void) => {
      const ecouteur = (_e: Electron.IpcRendererEvent, entree: EntreeRecent): void => cb(entree)
      ipcRenderer.on('menu:ouvrirRecent', ecouteur)
      return () => ipcRenderer.removeListener('menu:ouvrirRecent', ecouteur)
    },
  },
  /** Documents du corpus et exemples ; seuls des chemins relatifs sont échangés. */
  docsCadre: {
    /** Enfants directs du dossier demandé. */
    lister: (source: SourceDocumentCadre, dossier: string): Promise<InventaireDossierDocsCadre> =>
      invoquer('docsCadre:lister', source, dossier),
    /** Fiche + aperçu d'un document ; formats non pris en charge expliqués. */
    lireApercu: (source: SourceDocumentCadre, nom: string): Promise<ResultatLectureDocsCadre> =>
      invoquer('docsCadre:lireApercu', source, nom),
    /** Sélecteur natif et copie du fichier dans le dossier affiché ;
     *  un 2e appel avec `nomSouhaite` reprend après collision (suffixe proposé). */
    ajouterFichier: (dossier: string, nomSouhaite?: string): Promise<ResultatMutationDocsCadre> =>
      invoquer('docsCadre:ajouterFichier', dossier, nomSouhaite),
    creerDossier: (parent: string, nom: string): Promise<ResultatMutationDocsCadre> =>
      invoquer('docsCadre:creerDossier', parent, nom),
    /** Copie d'un fichier glissé-déposé dans le dossier affiché ; jamais un
     *  écrasement (homonyme refusé). Vaut pour le corpus local uniquement. */
    deposer: (cheminSource: string, dossier: string): Promise<ResultatMutationDocsCadre> =>
      invoquer('docsCadre:deposer', cheminSource, dossier),
    renommer: (ancienNom: string, nouveauNom: string): Promise<ResultatMutationDocsCadre> =>
      invoquer('docsCadre:renommer', ancienNom, nouveauNom),
    /** Suppression douce dans la corbeille documentaire du corpus. */
    supprimer: (nom: string): Promise<ResultatMutationDocsCadre> =>
      invoquer('docsCadre:supprimer', nom),
    /** Ouvre le document avec l'application par défaut du poste. */
    ouvrirAvecApplication: (nom: string): Promise<void> =>
      invoquer('docsCadre:ouvrir', nom),
    /** Ouvre le dossier courant dans le gestionnaire de fichiers. */
    ouvrirDossierLocal: (dossier: string): Promise<void> => invoquer('docsCadre:ouvrirDossier', dossier),
    afficherDansDossier: (chemin: string): Promise<void> => invoquer('docsCadre:afficherDansDossier', chemin),
    /** Copie EXACTE du fichier original vers une destination choisie
     *  (false si annulé). Flux streamé pour un distant volumineux. */
    enregistrerCopie: (source: SourceDocumentCadre, nom: string): Promise<boolean> =>
      invoquer('docsCadre:enregistrerCopie', source, nom),
    /** Corpus distant : ouvre le dossier du corpus dans l'app Fichiers Nextcloud. */
    ouvrirDansNextcloud: (dossier: string): Promise<void> => invoquer('docsCadre:ouvrirDansNextcloud', dossier),
  },
  ouverture: {
    choisir: () => ipcRenderer.invoke('ouverture:choisir'),
    preparer: (chemin) => ipcRenderer.invoke('ouverture:preparer', chemin),
    finaliser: (jeton) => ipcRenderer.invoke('ouverture:finaliser', jeton),
    annuler: (jeton) => ipcRenderer.invoke('ouverture:annuler', jeton),
    pret: () => ipcRenderer.invoke('ouverture:pret'),
    surDemande: (cb) => {
      const ecouteur = (_e: Electron.IpcRendererEvent, demande: DemandeOuvertureExterne) => cb(demande)
      ipcRenderer.on('ouverture:demande', ecouteur)
      return () => ipcRenderer.removeListener('ouverture:demande', ecouteur)
    },
  } satisfies PontOuvertureFichier,
  corpus: {
    operationsAterminer: (): Promise<OperationAterminer[]> => invoquer<OperationAterminer[]>('corpus:operationsAterminer').then((operations) => {
      suiviOperationConnu = Array.isArray(operations) && operations.length > 0
      return operations
    }),
    surFinOperation: (cb: () => void): (() => void) => {
      ecoutesFinOperationCorpus.add(cb)
      return () => { ecoutesFinOperationCorpus.delete(cb) }
    },
    /** S'abonner aux bascules « corpus courant supprimé sur disque ».
     *  Le paramètre est le nouveau courant (`OuvertureCorpus`), ou null si
     *  aucun récent vivant — l'UI repart d'un état vide. Renvoie le désabonnement. */
    surSuppressionCourant: (cb: (r: OuvertureCorpus | null) => void): (() => void) => {
      ecoutesSuppression.push(cb)
      return () => {
        const i = ecoutesSuppression.indexOf(cb)
        if (i >= 0) ecoutesSuppression.splice(i, 1)
      }
    },
    ouvrir: (): Promise<CorpusFichier> => invoquer('corpus:ouvrir'),
    renommer: (nom: string): Promise<CorpusFichier> => invoquer('corpus:renommer', nom),
    dossierCourant: (): Promise<DossierCorpus> => invoquer('corpus:dossierCourant'),
    recents: (): Promise<EntreeRecent[]> => invoquer('corpus:recents'),
    retirerRecent: (
      entree: { type: 'distant'; id: string } | { type: 'local'; dir: string },
    ): Promise<boolean> => invoquer('corpus:retirerRecent', entree),
    ouvrirDossier: (dir: string): Promise<OuvertureCorpus> =>
      invoquer('corpus:ouvrirDossier', dir),
    choisirDossier: (): Promise<OuvertureCorpus | null> =>
      invoquer('corpus:choisirDossier'),
    /** Vérifie si un dossier est DÉJÀ un corpus (modale « Nouveau corpus… »). */
    verifierNouveau: (dir: string): Promise<{ dejaCorpus: boolean }> =>
      invoquer('corpus:verifierNouveau', dir),
    /** « Nouveau corpus » : crée (ou ouvre) et bascule le store dessus. */
    creerNouveau: (dir: string, nom: string, exemple?: InstallationExemple): Promise<OuvertureCorpus> =>
      invoquer('corpus:creerNouveau', dir, nom, exemple),
    lireEntretien: (id: string): Promise<LectureEntretien> =>
      invoquer('corpus:lireEntretien', id),
    ouvrirEntretienPourEdition: (id: string, reprise?: string): Promise<OuvertureEntretienEdition> =>
      invoquer('corpus:ouvrirEntretienPourEdition', id, reprise),
    /** Corpus distant : fermer la session (publication finale + libération du verrou).
     *  Sans effet en corpus local. */
    fermerEntretien: (id: string): Promise<ResultatFermetureSession> =>
      invoquer('corpus:fermerEntretien', id),
    /** Signale sans attendre le prochain poll qu'une session a perdu son verrou. */
    surSessionDegradee: (cb: (id: string) => void): (() => void) => {
      const ecouteur = (_e: Electron.IpcRendererEvent, id: string): void => cb(id)
      ipcRenderer.on('distant:sessionDegradee', ecouteur)
      return () => ipcRenderer.removeListener('distant:sessionDegradee', ecouteur)
    },
    /** État de session distant (poll UI) pour un entretien ouvert. */
    etatSession: (id: string): Promise<EtatSessionPublic> =>
      invoquer('distant:etatSession', id),
    revaliderSession: (id: string): Promise<EtatSessionPublic> =>
      invoquer('corpus:revaliderSession', id),
    /** « Publier maintenant » : PUT If-Match sous verrou toujours tenu.
     *  { ok: false, raison: 'divergence' } = le serveur a changé sous nos pieds :
     *  la copie locale a été mise de côté, JAMAIS écrasée. */
    publierEntretien: (id: string): Promise<{ ok: boolean; raison?: string }> =>
      invoquer('distant:publierEntretien', id),
    versionServeurConflit: (id: string): Promise<EntretienFichier | null> =>
      invoquer('distant:versionServeurConflit', id),
    garderMaVersion: (id: string): Promise<{ ok: boolean; raison?: string }> =>
      invoquer('distant:garderMaVersion', id),
    prendreVersionServeur: (id: string): Promise<EntretienFichier> =>
      invoquer('distant:prendreVersionServeur', id),
    ecrireEntretien: (id: string, p: PayloadEntretien): Promise<string> =>
      invoquer('corpus:ecrireEntretien', id, p),
    preserverEntretienDegrade: (id: string, p: PayloadEntretien): Promise<boolean> =>
      invoquer('corpus:preserverEntretienDegrade', id, p),
    remplacerTranscription: (id: string, t: TranscriptionEntretien): Promise<string | null> =>
      invoquer('corpus:remplacerTranscription', id, t),
    creerEntretienVide: (titre: string): Promise<{ id: string; corpus: CorpusFichier }> =>
      invoquer('corpus:creerEntretienVide', titre),
    renommerEntretien: (id: string, titre: string): Promise<CorpusFichier> =>
      invoquer('corpus:renommerEntretien', id, titre),
    trierEntretiens: (mode: ModeTriEntretiens): Promise<CorpusFichier> =>
      invoquer('corpus:trierEntretiens', mode),
    analyserSuppressionEntretien: (id: string): Promise<ImpactSuppressionEntretien> =>
      invoquer('corpus:analyserSuppressionEntretien', id),
    supprimerEntretien: (
      id: string,
      impactAttendu?: ImpactSuppressionEntretien,
    ): Promise<CorpusFichier> => invoquer('corpus:supprimerEntretien', id, impactAttendu),
    importer: (
      titre: string,
      payload: PayloadImportEntretien,
      codebook: Categorie[],
      variables: Variable[],
      reglesAnon?: RegleAnon[],
    ): Promise<{ id: string; corpus: CorpusFichier }> =>
      invoquer('corpus:importer', titre, payload, codebook, variables, reglesAnon),
    ajouterCategorie: (
      nom: string,
      parent: string | null = null,
    ): Promise<{ id: string; corpus: CorpusFichier }> =>
      invoquer('corpus:ajouterCategorie', nom, parent),
    modifierCategorie: (ids: string | string[], patch: PatchCategorie): Promise<CorpusFichier> =>
      invoquer('corpus:modifierCategorie', ids, patch),
    importerThemes: (themes: ThemeEchange[]): Promise<BilanImportThemes & { corpus: CorpusFichier }> =>
      invoquer('corpus:importerThemes', themes),
    deplacerCategorie: (id: string, sens: -1 | 1): Promise<CorpusFichier> =>
      invoquer('corpus:deplacerCategorie', id, sens),
    migrerCategorie: (ids: string | string[], nouveauParent: string | null): Promise<CorpusFichier> =>
      invoquer('corpus:migrerCategorie', ids, nouveauParent),
    supprimerCategorie: (ids: string | string[], exceptId?: string, avecCodages?: boolean): Promise<ResultatSuppressionCategorie> =>
      invoquer('corpus:supprimerCategorie', ids, exceptId, avecCodages),
    analyserOperationTheme: (demande: DemandeOperationTheme, operationPrecedente?: string): Promise<ApercuOperationTheme> =>
      invoquer('corpus:analyserOperationTheme', demande, operationPrecedente),
    detailsOperationTheme: (operationId: string, entretienId: string): Promise<DetailsOperationTheme> =>
      invoquer('corpus:detailsOperationTheme', operationId, entretienId),
    executerOperationTheme: (operationId: string, demande: DemandeOperationTheme, options: OptionsExecutionOperationTheme): Promise<ResultatOperationTheme> =>
      invoquer('corpus:executerOperationTheme', operationId, demande, options),
    lireSuiviOperationTheme: (): Promise<SuiviOperationTheme | null> => invoquer('corpus:lireSuiviOperationTheme'),
    preparerRepriseOperationTheme: (id: string): Promise<PreparationRepriseOperationTheme> => invoquer('corpus:preparerRepriseOperationTheme', id),
    reconcilierOperationTheme: (id: string): Promise<ResultatOperationTheme> => invoquer('corpus:reconcilierOperationTheme', id),
    abandonnerOperationTheme: (id: string): Promise<void> => invoquer('corpus:abandonnerOperationTheme', id),
    surProgressionOperationTheme: (cb: (etat: ProgressionOperationTheme) => void): (() => void) => {
      const ecouteur = (_e: Electron.IpcRendererEvent, etat: ProgressionOperationTheme) => cb(etat)
      ipcRenderer.on('corpus:progressionOperationTheme', ecouteur)
      return () => ipcRenderer.removeListener('corpus:progressionOperationTheme', ecouteur)
    },
    usagesParCategorie: (exceptId?: string): Promise<Record<string, number>> =>
      invoquer('corpus:usagesParCategorie', exceptId),
    // Catégories de note (définitions corpus)
    categoriesNote: (): Promise<NoteCategory[]> => invoquer('corpus:categoriesNote'),
    ajouterCategorieNote: (
      nom: string,
      couleur: string,
    ): Promise<{ id: string; corpus: CorpusFichier }> =>
      invoquer('corpus:ajouterCategorieNote', nom, couleur),
    renommerCategorieNote: (id: string, nom: string): Promise<CorpusFichier> =>
      invoquer('corpus:renommerCategorieNote', id, nom),
    majCouleurCategorieNote: (id: string, couleur: string): Promise<CorpusFichier> =>
      invoquer('corpus:majCouleurCategorieNote', id, couleur),
    supprimerCategorieNote: (id: string): Promise<ResultatSuppressionCategorie> =>
      invoquer('corpus:supprimerCategorieNote', id),
    compterUsagesCategorieNote: (id: string): Promise<number> =>
      invoquer('corpus:compterUsagesCategorieNote', id),
    resumesThematiques: (): Promise<Record<string, SegmentThematique[]>> =>
      invoquer('corpus:resumesThematiques'),
    recueilsCommander: (commande: CommandeRecueils): Promise<CorpusFichier> =>
      invoquer('corpus:recueilsCommander', commande),
    casCommander: (commande: CommandeCas): Promise<CorpusFichier> =>
      invoquer('corpus:casCommander', commande),
    tableaubordCommander: (commande: CommandeTableauBord): Promise<CorpusFichier> =>
      invoquer('corpus:tableaubordCommander', commande),
    lexicoCommander: (commande: CommandeTraitementsLexico): Promise<CorpusFichier> =>
      invoquer('corpus:lexicoCommander', commande),
    lexicoExporterTableau: (demande: {
      nom: string
      contenu: string
      format: 'csv' | 'tsv'
    }): Promise<{ annule: boolean; chemin?: string }> =>
      invoquer('corpus:lexicoExporterTableau', demande),
    analysesCroiseesExporter: (demande: {
      nom: string
      contenu: string
      format: 'csv' | 'tsv'
    }): Promise<{ annule: boolean; chemin?: string }> =>
      invoquer('corpus:analysesCroiseesExporter', demande),
    syntheseExporterTxt: (demande: { nom: string; contenu: string }): Promise<{ annule: boolean; chemin?: string }> =>
      invoquer('corpus:syntheseExporterTxt', demande),
    reglesAnon: (): Promise<RegleAnon[]> => invoquer('corpus:reglesAnon'),
    scanAnon: (): Promise<ScanRegle[]> => invoquer('corpus:scanAnon'),
    notesInventaire: (): Promise<InventaireNotes> => invoquer('corpus:notesInventaire'),
    notesCommander: (commande: CommandeNotes): Promise<string | null> =>
      invoquer('corpus:notesCommander', commande),
    inventaireIdentitesLocuteurs: (): Promise<InventaireIdentitesLocuteurs> => invoquer('corpus:inventaireIdentitesLocuteurs'),
    identifierParticipationAuNommage: (demande: DemandeIdentificationLocuteur): Promise<EntretienFichier> =>
      invoquer('corpus:identifierParticipationAuNommage', demande),
    rapprocherLocuteurDepuisEntretien: (demande: DemandeRapprochementNommage): Promise<EntretienFichier> =>
      invoquer('corpus:rapprocherLocuteurDepuisEntretien', demande),
    inventaireLocuteursDepuisEntretien: (reference: ReferenceParticipation): Promise<InventaireIdentitesLocuteurs> =>
      invoquer('corpus:inventaireLocuteursDepuisEntretien', reference),
    propositionsLocuteursDepuisEntretien: (): Promise<InventaireIdentitesLocuteurs> =>
      invoquer('corpus:propositionsLocuteursDepuisEntretien'),
    apercuRenommageLocuteurDepuisEntretien: (reference: ReferenceParticipation): Promise<InventaireIdentitesLocuteurs> =>
      invoquer('corpus:apercuRenommageLocuteurDepuisEntretien', reference),
    renommerLocuteurDepuisEntretien: (reference: ReferenceParticipation, commande: CommandeRenommageLocuteur): Promise<EntretienFichier> =>
      invoquer('corpus:renommerLocuteurDepuisEntretien', reference, commande),
    renommerParticipationDepuisEntretien: (demande: DemandeRenommageParticipation): Promise<EntretienFichier> =>
      invoquer('corpus:renommerParticipationDepuisEntretien', demande),
    locuteursInventaire: (): Promise<VueLocuteursCorpus> => invoquer('corpus:locuteursInventaire'),
    detailsLocuteursInventaire: (pourCorrection = false): Promise<DetailsLocuteurs> => invoquer('corpus:detailsLocuteursInventaire', pourCorrection),
    corrigerLocuteurs: (commande: CommandeCorrectionLocuteurs): Promise<string | null> => invoquer('corpus:corrigerLocuteurs', commande),
    suiviCorrectionLocuteurs: (): Promise<SuiviCorrectionLocuteurs | null> => invoquer('corpus:suiviCorrectionLocuteurs'),
    reprendreCorrectionLocuteurs: (id: string): Promise<string | null> => invoquer('corpus:reprendreCorrectionLocuteurs', id),
    verifierCorrectionLocuteurs: (id: string): Promise<null> => invoquer('corpus:verifierCorrectionLocuteurs', id),
    arreterCorrectionLocuteurs: (id: string): Promise<null> => invoquer('corpus:arreterCorrectionLocuteurs', id),
    journalLister: (): Promise<EntreeJournalCorpusVue[]> => invoquer('corpus:journalLister'),
    journalAnnuler: (id: string): Promise<ResultatAnnulationCorpus> => invoquer('corpus:journalAnnuler', id),
    regleAnonParEntite: (entite: string): Promise<RegleAnon | undefined> =>
      invoquer('corpus:regleAnonParEntite', entite),
    apercuExportCorrespondances: (options: OptionsTableCorrespondance): Promise<ApercuExportCorrespondance> => invoquer('corpus:apercuExportCorrespondances', options),
    exporterCorrespondances: (token: string, format: 'v2' | 'v1', confidentiel: boolean, limites: boolean, v1: boolean): Promise<{ annule: boolean }> => invoquer('corpus:exporterCorrespondances', token, format, confidentiel, limites, v1),
    apercuImportCorrespondances: (documents: DocumentCorrespondance[], corrections: CorrectionCorrespondance[] = []): Promise<ApercuImportCorrespondance> => invoquer('corpus:apercuImportCorrespondances', documents, corrections),
    importerCorrespondances: (token: string, choix: Record<string, ChoixImportCorrespondance>, cibles: import('../shared/corpus/importCorrespondancesEntretiens').ChoixCibleCorrespondance[] = [], confirmees = false): Promise<BilanImportCorrespondance> => invoquer('corpus:importerCorrespondances', token, choix, cibles, confirmees),
    suiviImportCorrespondances: (): Promise<SuiviImportCorrespondances | null> => invoquer('corpus:suiviImportCorrespondances'),
    reprendreImportCorrespondances: (operationId: string, confirmee: boolean): Promise<BilanImportCorrespondance> => invoquer('corpus:reprendreImportCorrespondances', operationId, confirmee),
    apercuRetraitVarianteAnon: (demande: DemandeRetraitVarianteAnon): Promise<ApercuRetraitVarianteAnon> => invoquer('corpus:apercuRetraitVarianteAnon', demande),
    retirerVarianteAnon: (token: string, confirmee: boolean): Promise<BilanRetraitVarianteAnon | BilanRetraitVarianteDistant | BlocageRetraitAnon> => invoquer('corpus:retirerVarianteAnon', token, confirmee),
    suiviRetraitVarianteAnon: (): Promise<SuiviRetraitVarianteAnon | null> => invoquer('corpus:suiviRetraitVarianteAnon'),
    relireSuiviRetraitVarianteAnon: (operationId: string): Promise<BilanRetraitVarianteDistant> => invoquer('corpus:relireSuiviRetraitVarianteAnon', operationId),
    apercuRepriseRetraitVarianteAnon: (operationId: string): Promise<ApercuRetraitVarianteAnon> => invoquer('corpus:apercuRepriseRetraitVarianteAnon', operationId),
    apercuRetraitAliasAnon: (demande: DemandeRetraitAliasAnon): Promise<ApercuRetraitAliasAnon> => invoquer('corpus:apercuRetraitAliasAnon', demande),
    retirerAliasAnon: (token: string, confirmee: boolean): Promise<BilanRetraitAliasAnon> => invoquer('corpus:retirerAliasAnon', token, confirmee),
    apercuSuppressionAnon: (demande: DemandeSuppressionAnon): Promise<ApercuSuppressionAnon> => invoquer('corpus:apercuSuppressionAnon', demande),
    supprimerRegleAnonPartout: (token: string, confirmee: boolean): Promise<BilanSuppressionAnon | BilanSuppressionDistant | BlocageRetraitAnon> => invoquer('corpus:supprimerRegleAnonPartout', token, confirmee),
    suiviSuppressionAnon: (): Promise<SuiviSuppressionAnon | null> => invoquer('corpus:suiviSuppressionAnon'),
    relireSuiviSuppressionAnon: (operationId: string): Promise<BilanSuppressionDistant> => invoquer('corpus:relireSuiviSuppressionAnon', operationId),
    abandonnerSuppressionAnon: (operationId: string): Promise<void> => invoquer('corpus:abandonnerSuppressionAnon', operationId),
    apercuRepriseSuppressionAnon: (operationId: string): Promise<ApercuSuppressionAnon> => invoquer('corpus:apercuRepriseSuppressionAnon', operationId),
    apercuDissociationAnon: (demande: DemandeDissociationAnon): Promise<ApercuDissociationAnon> => invoquer('corpus:apercuDissociationAnon', demande),
    dissocierRegleAnon: (token: string, confirmee: boolean): Promise<BilanDissociationAnon | BilanDissociationDistant | BlocageRetraitAnon> => invoquer('corpus:dissocierRegleAnon', token, confirmee),
    suiviDissociationAnon: (): Promise<SuiviDissociationAnon | null> => invoquer('corpus:suiviDissociationAnon'),
    relireSuiviDissociationAnon: (operationId: string): Promise<BilanDissociationDistant> => invoquer('corpus:relireSuiviDissociationAnon', operationId),
    apercuRepriseDissociationAnon: (operationId: string): Promise<ApercuDissociationAnon> => invoquer('corpus:apercuRepriseDissociationAnon', operationId),
    apercuRenommageAnon: (demande: DemandeRenommageAnon): Promise<ApercuRenommageAnon> => invoquer('corpus:apercuRenommageAnon', demande),
    renommerVarianteAnon: (token: string, confirmee: boolean): Promise<BilanRenommageAnon | { refus: 'bilan-perime' }> => invoquer('corpus:renommerVarianteAnon', token, confirmee),
    suiviRenommageAnon: (): Promise<SuiviRenommageAnon | null> => invoquer('corpus:suiviRenommageAnon'),
    apercuRepriseRenommageAnon: (operationId: string): Promise<ApercuRenommageAnon> => invoquer('corpus:apercuRepriseRenommageAnon', operationId),
    regleAnonCreer: (entite: string, pseudos: string[], categorie?: string): Promise<{ regle: RegleAnon; existait: boolean }> =>
      invoquer('corpus:regleAnonCreer', entite, pseudos, categorie),
    regleAnonAjouterVariante: (demande: DemandeAjoutVarianteAnon): Promise<ResultatAjoutVarianteAnon> =>
      invoquer('corpus:regleAnonAjouterVariante', demande),
    regleAnonAjouterPseudo: (id: string, pseudo: string): Promise<RegleAnon | null> =>
      invoquer('corpus:regleAnonAjouterPseudo', id, pseudo),
    regleAnonUtiliseeAilleurs: (id: string, exceptId?: string): Promise<boolean> =>
      invoquer('corpus:regleAnonUtiliseeAilleurs', id, exceptId),
    regleAnonSupprimer: (id: string): Promise<void> => invoquer('corpus:regleAnonSupprimer', id),
    appliquerRegleAnonLot: (cibles: CibleRegleAnon[]): Promise<ResultatLotAnon> =>
      invoquer('corpus:appliquerRegleAnonLot', cibles),
    paramsAnonLire: (): Promise<ParamsAnon> => invoquer('corpus:paramsAnonLire'),
    paramsAnonEcrire: (params: ParamsAnon): Promise<ParamsAnon> =>
      invoquer('corpus:paramsAnonEcrire', params),
    regleAnonCategoriser: (id: string, categorie: string | null): Promise<RegleAnon | null> =>
      invoquer('corpus:regleAnonCategoriser', id, categorie),
    ajouterVariable: (
      lib: string,
      portee: 'entretien' | 'participation',
    ): Promise<{ id: string; corpus: CorpusFichier }> =>
      invoquer('corpus:ajouterVariable', lib, portee),
    modifierVariable: (ids: string | string[], patch: Partial<Pick<Variable, 'lib' | 'portee' | 'priv'>>): Promise<CorpusFichier> =>
      invoquer('corpus:modifierVariable', ids, patch),
    usagesDonnee: (idVar: string, idMod?: string, exceptId?: string): Promise<{ valeurs: number; cas: number }> =>
      invoquer('corpus:usagesDonnee', idVar, idMod, exceptId),
    usagesVariables: (exceptId?: string): Promise<Record<string, { valeurs: number; cas: number }>> =>
      invoquer('corpus:usagesVariables', exceptId),
    supprimerVariable: (ids: string | string[], exceptId?: string, avecValeurs?: boolean): Promise<ResultatSuppression> =>
      invoquer('corpus:supprimerVariable', ids, exceptId, avecValeurs),
    ajouterModalite: (idVar: string, libs: string | string[]): Promise<CorpusFichier> =>
      invoquer('corpus:ajouterModalite', idVar, libs),
    modifierModalite: (idVar: string, idMod: string, lib: string): Promise<CorpusFichier> =>
      invoquer('corpus:modifierModalite', idVar, idMod, lib),
    supprimerModalite: (idVar: string, idMod: string, exceptId?: string, avecValeurs?: boolean): Promise<ResultatSuppression> =>
      invoquer('corpus:supprimerModalite', idVar, idMod, exceptId, avecValeurs),
    matrice: (): Promise<MatriceCorpus> => invoquer('corpus:matrice'),
    marquerDemo: (marqueur: MarqueurDemo, dirAttendu?: string): Promise<CorpusFichier> =>
      invoquer('corpus:marquerDemo', marqueur, dirAttendu),
    assignerAudio: (id: string, source: string): Promise<{ audioRef: string } | null> =>
      invoquer('corpus:assignerAudio', id, source),
    /** Détache l'audio d'un entretien (ref + onde dérivée) — le texte reste. */
    effacerAudio: (id: string): Promise<{ audioRef: null }> => invoquer('corpus:effacerAudio', id),
    ecrireWaveform: (id: string, png: Uint8Array): Promise<string> =>
      invoquer('corpus:ecrireWaveform', id, png),
    /** Copie de sauvegarde du corpus LOCAL en archive ZIP (refus en distant). */
    copieSauvegardeZip: (): Promise<ResultatArchiveCorpus> =>
      invoquer('corpus:copieSauvegardeZip'),
    /** « Associer l'audio local… » : référence un fichier de CE poste,
     *  pour un entretien dont l'audioRef partagée n'y pointe nulle part. */
    associerAudioLocal: (id: string, source: string): Promise<{ audioRef: string } | null> =>
      invoquer('corpus:associerAudioLocal', id, source),
    audios: (): Promise<Record<string, { audio: string | null; waveform: string | null }>> =>
      invoquer('corpus:audios'),
    verifierAudios: (): Promise<Record<string, 'ok' | 'manquant'>> =>
      invoquer('corpus:verifierAudios'),
    poserValeur: (
      entretienId: string,
      cible: CibleValeur,
      idVar: string,
      idMod: string,
    ): Promise<boolean> =>
      invoquer('corpus:poserValeur', entretienId, cible, idVar, idMod),
    /** Lot « modifier en lot » : une valeur appliquée à plusieurs entretiens ;
     *  verrou court par entretien côté main, échecs nommés, un échec ne bloque
     *  jamais les autres. */
    poserValeurLot: (items: ItemLotValeur[]): Promise<ResultatLotValeur> =>
      invoquer('corpus:poserValeurLot', items),
  },
  gitlab: {
    lister: () => invoquer('gitlab:lister'),
    detecterInstance: (urlProjet) => invoquer('gitlab:detecterInstance', urlProjet),
    etat: (urlInstance) => invoquer('gitlab:etat', urlInstance),
    connecter: (urlInstance, clientId) => invoquer('gitlab:connecter', urlInstance, clientId),
    connecterAvecJeton: (urlInstance, jeton) =>
      invoquer('gitlab:connecterAvecJeton', urlInstance, jeton),
    deconnecter: (urlInstance, utilisateur) =>
      invoquer('gitlab:deconnecter', urlInstance, utilisateur),
    oublierCompte: (urlInstance, utilisateur) =>
      invoquer('gitlab:oublierCompte', urlInstance, utilisateur),
    preparerProjet: (demande) => invoquer('gitlab:preparerProjet', demande),
    enregistrerEtOuvrir: (demande) => invoquer('gitlab:enregistrerEtOuvrir', demande),
    creerEtOuvrir: (demande) => invoquer('gitlab:creerEtOuvrir', demande),
    ouvrir: (id) => invoquer('gitlab:ouvrir', id),
    configurerBaseMedia: (destinationId, demande) =>
      invoquer('gitlab:configurerBaseMedia', destinationId, demande),
    oublierBaseMedia: (destinationId) =>
      invoquer('gitlab:oublierBaseMedia', destinationId),
    oublierDestination: (id) => invoquer('gitlab:oublierDestination', id),
  } satisfies ApiGitLab,
  webdav: {
    serveursConnus: () => invoquer('webdav:serveursConnus'),
    detecterServeur: (saisie) => invoquer('webdav:detecterServeur', saisie),
    demarrerConnexion: (urlServeur, autreCompte) =>
      invoquer('webdav:demarrerConnexion', urlServeur, autreCompte),
    attendreConnexion: (tentativeId) => invoquer('webdav:attendreConnexion', tentativeId),
    annulerConnexion: (tentativeId) => invoquer('webdav:annulerConnexion', tentativeId),
    parcourir: (sessionId, chemin) => invoquer('webdav:parcourir', sessionId, chemin),
    choisirCorpus: (sessionId, chemin) => invoquer('webdav:choisirCorpus', sessionId, chemin),
    creerCorpusDans: (sessionId, cheminParent, nomCorpus) =>
      invoquer('webdav:creerCorpusDans', sessionId, cheminParent, nomCorpus),
    lister: () => invoquer('webdav:lister'),
    connecter: (demande) => invoquer('webdav:connecter', demande),
    creer: (demande) => invoquer('webdav:creer', demande),
    ouvrir: (id, motDePasse) => invoquer('webdav:ouvrir', id, motDePasse),
    oublier: (id) => invoquer('webdav:oublier', id),
  } satisfies ApiWebDAV,
  conversion: {
    versNextcloud: (sessionId, cheminParent, nomCorpus) =>
      invoquer('conversion:versNextcloud', sessionId, cheminParent, nomCorpus),
    versGitLab: (demande, nomCorpus, dossierMedias) =>
      invoquer('conversion:versGitLab', demande, nomCorpus, dossierMedias),
    versLocal: (dossierParent, nomCorpus) => invoquer('conversion:versLocal', dossierParent, nomCorpus),
    surProgression: (cb: (progression: ProgressionConversion) => void): (() => void) => {
      const ecouteur = (_e: Electron.IpcRendererEvent, progression: ProgressionConversion): void => cb(progression)
      ipcRenderer.on('conversion:progression', ecouteur)
      return () => ipcRenderer.removeListener('conversion:progression', ecouteur)
    },
  } satisfies ApiConversionCorpus,
  distant: {
    stockageSecuriseDisponible: () => invoquer('distant:stockageSecuriseDisponible'),
    tirer: () => invoquer('distant:tirer'),
    listerDossier: (dossier) => invoquer('distant:listerDossier', dossier),
    verifierMedia: (chemin) => invoquer('distant:verifierMedia', chemin),
    bilanAudios: (id, tous) => invoquer('distant:bilanAudios', id, tous),
    telechargerAudio: (demande, index) => invoquer('distant:telechargerAudio', demande, index),
    annulerAudios: (demande) => invoquer('distant:annulerAudios', demande),
    preparerLectureMedia: (id) => invoquer('distant:preparerLectureMedia', id),
    surEtatLectureMedia: (cb) => {
      const ecouteur = (
        _e: Electron.IpcRendererEvent,
        id: Parameters<typeof cb>[0],
        motif: Parameters<typeof cb>[1],
      ): void => cb(id, motif)
      ipcRenderer.on('distant:etatLectureMedia', ecouteur)
      return () => ipcRenderer.removeListener('distant:etatLectureMedia', ecouteur)
    },
    designerAudio: (id, cheminAudio, taille) => invoquer('distant:designerAudio', id, cheminAudio, taille),
    televerserAudio: (sourceLocale, cheminCible) =>
      invoquer('distant:televerserAudio', sourceLocale, cheminCible),
    orphelins: () => invoquer('distant:orphelins'),
    annulerOuverture: (id) => invoquer('distant:annulerOuverture', id),
    surProgression: (cb) => {
      const ecouteur = (_e: Electron.IpcRendererEvent, p: ProgressionTransfert | ProgressionMiroir): void => cb(p)
      ipcRenderer.on('distant:progression', ecouteur)
      return () => ipcRenderer.removeListener('distant:progression', ecouteur)
    },
    reprendreOrphelin: (cheminVerrou) => invoquer('distant:reprendreOrphelin', cheminVerrou),
    abandonnerOrphelin: (cheminVerrou) => invoquer('distant:abandonnerOrphelin', cheminVerrou),
    listerDivergences: () => invoquer('distant:listerDivergences'),
    lireDivergence: (chemin) => invoquer('distant:lireDivergence', chemin),
    supprimerDivergence: (chemin) => invoquer('distant:supprimerDivergence', chemin),
  } satisfies ApiDistant,
  media: {
    /** Largeur (px) du panneau vidéo mémorisée pour un corpus (dir), ou null. */
    lireLargeurVideo: (dir: string): Promise<number | null> =>
      invoquer('media:lireLargeurVideo', dir),
    /** Mémorise la largeur du panneau vidéo pour un corpus (dir). */
    ecrireLargeurVideo: (dir: string, largeur: number): Promise<void> =>
      invoquer('media:ecrireLargeurVideo', dir, largeur),
  },
  profil: {
    /** Dernier emplacement consulté dans le projet courant, sur ce poste. */
    lireNavigationProjet: (): Promise<MemoireNavigationProjet> =>
      invoquer('profil:lireNavigationProjet'),
    memoriserNavigationProjet: (cle: string, navigation: NavigationProjet): Promise<void> =>
      invoquer('profil:memoriserNavigationProjet', cle, navigation),
    /** Dernier signataire des commentaires (settings.json du profil). */
    signataire: (): Promise<string> => invoquer('profil:lireSignataire'),
    memoriserSignataire: (nom: string): Promise<void> =>
      invoquer('profil:memoriserSignataire', nom),
    /** Zoom de la liste des entretiens (settings.json du profil) ; null si jamais réglé. */
    zoomEntretiens: (): Promise<number | null> => invoquer('profil:lireZoomEntretiens'),
    memoriserZoomEntretiens: (zoom: number): Promise<void> =>
      invoquer('profil:memoriserZoomEntretiens', zoom),
  },
  dialog: {
    /** Choisir un fichier d'entretien (contenu lu ici).
     *  `defaultPath` est hinté par la démo (racineSources) pour que le dialogue
     *  natif s'ouvre au bon endroit. */
    choisirTexte: (defaultPath?: string): Promise<{ nom: string; contenu: string } | null> =>
      invoquer('dialog:choisirTexte', defaultPath),
    /** Choisir une transcription chronométrée (SRT/VTT) — « Assigner un SRT… ». */
    choisirSrt: (defaultPath?: string): Promise<{ nom: string; contenu: string } | null> =>
      invoquer('dialog:choisirSrt', defaultPath),
    /** Choisir un fichier audio (chemin référencé, jamais copié). */
    choisirAudio: (defaultPath?: string): Promise<string | null> =>
      invoquer('dialog:choisirAudio', defaultPath),
    /** Choisir un DOSSIER pur (aucun effet de bord) — modale démo à deux dossiers ;
     *  `kind` hinte le défaut Documents/Sonal/démo/<kind>. */
    choisirDossier: (kind?: 'sources' | 'corpus' | 'projet', proposition?: string): Promise<string | null> =>
      invoquer('dialog:choisirDossier', kind, proposition),
    choisirExport: (nomSuggere: string, contenu: string, encodage?: 'utf8' | 'windows-1252'): Promise<string | null> =>
      invoquer('dialog:choisirExport', nomSuggere, contenu, encodage),
    /** Choisir un fichier JSON ; `libelle` nomme le filtre (modèle de modalités par défaut). */
    choisirJson: (defaultPath?: string, libelle?: string): Promise<{ nom: string; contenu: string } | null> =>
      invoquer('dialog:choisirJson', defaultPath, libelle),
  },
  /** Exports d'entretien dont le BUFFER est construit côté main (DOCX, PDF). */
  export: {
    /** DOCX : document intermédiaire assemblé par le renderer, buffer posé au main. */
    entretienDocx: (demande: DemandeExportDocx): Promise<string | null> =>
      invoquer('export:entretienDocx', demande),
    /** PDF : le HTML autonome est imprimé par le main (printToPDF). */
    entretienPdf: (demande: DemandeExportPdf): Promise<string | null> =>
      invoquer('export:entretienPdf', demande),
    /** URL audio locale vérifiée pour l'export HTML ; null si média absent
     *  ou inaccessible (le chemin est whiteliste par le main). */
    audioLocal: (audioRef: string): Promise<string | null> =>
      invoquer('export:audioLocal', audioRef),
    /** Instantané d'un entretien NON ouvert, assemblé par le main depuis les
     *  fichiers du corpus (export de lot) ; échec typé sinon. */
    instantaneCorpus: (id: string): Promise<ResultatInstantaneCorpus> =>
      invoquer('export:instantaneCorpus', id),
    /** Session d'écriture d'un LOT de corpus : dossier choisi une fois, puis
     *  écritures atomiques limitées à ce dossier (noms re-sécurisés au main). */
    corpus: {
      choisirDossier: (nomSuggere: string, nouveauProjet?: boolean): Promise<string | null> =>
        invoquer('export:corpusChoisirDossier', nomSuggere, nouveauProjet),
      lister: (): Promise<string[]> => invoquer('export:corpusLister'),
      ecrireTexte: (nom: string, contenu: string): Promise<ResultatEcritureCorpus> =>
        invoquer('export:corpusEcrireTexte', nom, contenu),
      ecrireDocx: (demande: DemandeExportDocxCorpus, nom: string): Promise<ResultatEcritureCorpus> =>
        invoquer('export:corpusEcrireDocx', demande, nom),
      ecrirePdf: (nom: string, html: string): Promise<ResultatEcritureCorpus> =>
        invoquer('export:corpusEcrirePdf', nom, html),
      copierMedia: (urlAudio: string): Promise<ResultatEcritureCorpus> =>
        invoquer('export:corpusCopierMedia', urlAudio),
      ecrireQualcoder: (modele: QualcoderExportModel): Promise<void> =>
        invoquer('export:corpusEcrireQualcoder', modele),
      fermer: (): Promise<void> => invoquer('export:corpusFermer'),
    },
  },
  modeles: {
    /** Registre « Mes modèles » du profil (settings.json), partagé entre corpus. */
    lire: (): Promise<ModeleEAV[]> => invoquer('modeles:lire'),
    /** Ajoute (ou remplace, par nom insensible à la casse) un modèle IMPORTÉ. */
    ajouter: (modele: ModeleEAV): Promise<ModeleEAV[]> => invoquer('modeles:ajouter', modele),
  },
  transcription: {
    etat: () => invoquer('transcription:etat'),
    localiser: () => invoquer('transcription:localiser'),
    ouvrirPageInstallation: () => invoquer('transcription:ouvrirPageInstallation'),
    versions: () => invoquer('transcription:versions'),
    installer: (id) => invoquer('transcription:installer', id),
    annulerInstallation: () => invoquer('transcription:annulerInstallation'),
    surInstallation: (cb) => {
      const ecouteur = (_e: Electron.IpcRendererEvent, p: ProgressionInstallation | null): void => cb(p)
      ipcRenderer.on('transcription:installation', ecouteur)
      return () => ipcRenderer.removeListener('transcription:installation', ecouteur)
    },
    lancer: (entretienId, cheminAudio) => invoquer('transcription:lancer', entretienId, cheminAudio),
    annuler: (entretienId) => invoquer('transcription:annuler', entretienId),
    surProgression: (cb) => {
      const ecouteur = (_e: Electron.IpcRendererEvent, p: ProgressionTranscription): void => cb(p)
      ipcRenderer.on('transcription:progression', ecouteur)
      return () => ipcRenderer.removeListener('transcription:progression', ecouteur)
    },
    surFin: (cb) => {
      const ecouteur = (_e: Electron.IpcRendererEvent, f: FinTranscription): void => cb(f)
      ipcRenderer.on('transcription:fin', ecouteur)
      return () => ipcRenderer.removeListener('transcription:fin', ecouteur)
    },
  } satisfies ApiTranscription,
  fichier: {
    extraireTexteEntretien: (nom: string, octets: Uint8Array): Promise<string> =>
      invoquer('fichier:extraireTexteEntretien', nom, octets),
    // Chemin réel d'un File GLISSÉ-DÉPOSÉ (modale d'ajout) ;
    // `File.path` n'existe plus, seul le preload peut le résoudre (webUtils).
    cheminDe: (f: File): string => webUtils.getPathForFile(f),
  },
  migrer: {
    gitlab: {
      decouvrir: (demande) => invoquer('migrer:gitlab:decouvrir', demande),
      preparer: (demande) => invoquer('migrer:gitlab:preparer', demande),
      lireEntretien: (preparationId, index) =>
        invoquer('migrer:gitlab:lireEntretien', preparationId, index),
      abandonner: (preparationId) => invoquer('migrer:gitlab:abandonner', preparationId),
      ajouterConversion: (bilanId, index, conversion) => invoquer('migrer:gitlab:ajouterConversion', bilanId, index, conversion),
      executer: (bilanId, confirmee) => invoquer('migrer:gitlab:executer', bilanId, confirmee),
      listerSuivis: () => invoquer('migrer:gitlab:listerSuivis'),
      reprendre: (operationId, confirmee, baseMedia) => invoquer('migrer:gitlab:reprendre', operationId, confirmee, baseMedia),
      annuler: (operationId) => invoquer('migrer:gitlab:annuler', operationId),
      surProgression: (cb) => {
        const ecouteur = (_e: Electron.IpcRendererEvent, p: ProgressionMigrationGitLab) => cb(p)
        ipcRenderer.on('migrer:gitlab:progression', ecouteur)
        return () => ipcRenderer.removeListener('migrer:gitlab:progression', ecouteur)
      },
    } satisfies ApiMigrationGitLab,
    choisirCrp: () => ipcRenderer.invoke('migrer:choisirCrp'),
    choisirEmplacement: (emplacement?: string) => ipcRenderer.invoke('migrer:choisirEmplacement', emplacement),
    choisirTranscription: () => ipcRenderer.invoke('migrer:choisirTranscription'),
    verifier: (req: DemandeVerificationMigration) => ipcRenderer.invoke('migrer:verifier', req),
    destination: (chemin: string, nomDossier: string, emplacement?: string) => ipcRenderer.invoke('migrer:destination', chemin, nomDossier, emplacement),
    preparer: (req: DemandePreparationMigration) => ipcRenderer.invoke('migrer:preparer', req),
    lireEntretien: (index: number) => ipcRenderer.invoke('migrer:lireEntretien', index),
    ajouterEntretien: (index: number, payload: PayloadImportEntretien, regles: RegleAnon[]) => ipcRenderer.invoke('migrer:ajouterEntretien', index, payload, regles),
    finaliser: () => ipcRenderer.invoke('migrer:finaliser'),
    terminer: () => ipcRenderer.invoke('migrer:terminer'),
    annuler: () => ipcRenderer.invoke('migrer:annuler'),
  },
  exemples: {
    etat: (): Promise<EtatExemples> => invoquer('exemples:etat'),
    textesSources: (): Promise<Array<{ cle: string; contenu: string }>> => invoquer('exemples:textesSources'),
    selectionner: (dir: string): Promise<void> => invoquer('exemples:selectionner', dir),
    rattacher: (dir: string, ancienDir?: string): Promise<TravailExemple> => invoquer('exemples:rattacher', dir, ancienDir),
    restaurerSources: (): Promise<void> => invoquer('exemples:restaurerSources'),
    voirSources: (dossier?: DossierFichiersExercice): Promise<string> => invoquer('exemples:voirSources', dossier),
    surRattachement: (cb: (dir: string) => void): (() => void) => {
      const ecoute = (_e: Electron.IpcRendererEvent, dir: string) => cb(dir)
      ipcRenderer.on('exemples:rattache', ecoute)
      return () => ipcRenderer.removeListener('exemples:rattache', ecoute)
    },
  },
})
