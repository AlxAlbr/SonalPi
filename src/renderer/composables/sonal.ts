import type { DemandeEditionRegleCorpus } from './entretien/useAnonymisationEntretien'
import { computed, ref, watch, nextTick, onMounted, onScopeDispose, provide, inject, type InjectionKey } from 'vue'
import { compterValeursVariable } from '../../shared/corpus/requetes'
import { useRetoursContextuels } from './useRetoursContextuels'
import { useContextesPanneaux } from './useContextesPanneaux'
import { capturerAffichage, capturerSelection } from './contexteVisuel'
import {
  resumerAssociationsPassage,
  type ResumeAssociationsPassage,
} from '../editor/associationsPassage'
import { preparerFermetureEntretien } from '../couturesApplication'
import type { MarqueurDemo, ModeTriEntretiens } from '../../shared/format'
import type { NavigationProjet } from '../../shared/navigationProjet'
import type { EtatMenuApplication } from '../../shared/menuApplication'
import { MOTS_LIAISON_DEFAUT } from '../../shared/format'
import { useProfil } from './useProfil'
import { afficherErreurGlobale, infoGlobale } from '../erreurs'
import { useCorpus } from './useCorpus'
import { useSelectionCorpus } from './corpus/useSelectionCorpus'
import { useMediasCorpus } from './corpus/useMediasCorpus'
import { useTranscriptionAuto } from './corpus/useTranscriptionAuto'
import { useDistantCorpus, verifierTriContenu } from './corpus/useDistantCorpus'
import { useCycleCorpus } from './corpus/useCycleCorpus'
import { useOperationsCorpus } from './corpus/useOperationsCorpus'
import { useRecueilsCorpus } from './corpus/useRecueilsCorpus'
import { useDocsCadre } from './corpus/useDocsCadre'
import { useCasCorpus } from './corpus/useCasCorpus'
import { useTableauBordCorpus } from './corpus/useTableauBordCorpus'
import { useLexicoCorpus } from './corpus/useLexicoCorpus'
import { useSyntheseCorpus } from './corpus/useSyntheseCorpus'
import { useSourcesAnalyseCorpus } from './corpus/useSourcesAnalyseCorpus'
import { useAnalysesCroisees } from './corpus/useAnalysesCroisees'
import type { ElementASupprimer } from './corpus/elementASupprimer'
import { confirmerSuppression, type DemandeSuppression } from './corpus/confirmationSuppression'
import { useEspacesTravail } from './useEspacesTravail'
import { useOperationsAterminer } from './corpus/useOperationsAterminer'
import type { OperationAterminer } from '../../shared/corpus/operationsAterminer'
import { avecAttente } from '../attente'
import type { SousEspaceAnalyse, SousEspaceOrganisation, SousEspacePreparation, VueApplication } from './espaces'
import { useEntretien } from './useEntretien'
import { CATALOGUE_ONGLETS, ouvrirChoixOnglets, type OngletEntretien, type OutilVolet } from './entretien/ongletsEntretien'
import { useOngletDroit } from './entretien/useOngletDroit'
import { useAudio } from './useAudio'
import {
  changerTailleTexte, choisirInterligne, interligne, reinitialiserAffichageTexte, tailleTexte,
} from './entretien/affichageTexte'
import { useGuide } from './parcours/useGuide'
import { useExemples } from './useExemples'
import type { DestinationGuide } from './parcours/types'
import {
  installerOperationGlobaleCorpus,
  lancerOperationGlobale,
} from '../operationGlobaleCorpus'

/**
 *  ORCHESTRATION applicative : instancie et COUD les trois scopes (profil,
 *  corpus, entretien) et porte la navigation. Créé UNE fois par l'App (`fournirSonal`),
 *  `provide`/`inject` aux composants de vue → tous partagent le même éditeur et le
 *  même modèle (les composables ne sont pas ré-instanciés).
 */
export function creerSonal() {
  const profil = useProfil()

  // Indirection pour casser le cycle : le scope corpus doit sauver l'entretien ouvert avant un compte d'usages (`flush`),
  // mais l'entretien est créé APRÈS le corpus, qui lui injecte `couleurTrait` ; on route `flush` via un holder réaffecté.
  let sauverEntretien: () => Promise<void> = async () => {}
  let publierAvantSuppressionDefinition: () => Promise<boolean> = async () => true
  let demanderDissociationCorpus: (
    regleId: string,
    cible: 'entretien' | 'brouillon',
    entite: string,
  ) => Promise<boolean> = async () => false
  const demandeDissociationAnon = ref<{ regleId: string; revision: number } | null>(null)
  let demanderEditionRegleCorpus: (demande: DemandeEditionRegleCorpus) => Promise<boolean> = async () => false
  /** Modification globale d'une règle demandée depuis un entretien, ouverte ensuite dans l'écran Corpus. */
  const demandeEditionRegleAnon = ref<(DemandeEditionRegleCorpus & { revision: number }) | null>(null)
  // Le cycle du corpus est créé avant le guide.
  // Ce rappel lui transmet ensuite l'identité et les acquis du corpus ouvert.
  let raccrocherModeCorpus: (
    marqueur: MarqueurDemo | undefined,
    dir: string | null,
  ) => Promise<void> = async () => {}
  let racineSourcesExercice: () => string | null = () => null
  let distantActifPourMedias: () => boolean = () => false
  let fournisseurPourMedias: () => 'webdav' | 'gitlab' | null = () => null
  let etatBasePourMedias: () => 'sans-objet' | 'configuree' | 'non-configuree' | 'secret-indisponible' = () => 'sans-objet'
  let actualiserDistantPourMedias: (silencieux?: boolean) => Promise<boolean> = async () => false
  let televersementPossiblePourMedias: () => boolean = () => false
  let reinitialiserOutilsCorpus: () => void = () => {}
  const corpus = useCorpus({ flush: () => sauverEntretien(), revision: () => revisionCorpus.value })

  // Scope AUDIO : le lecteur de l'entretien ouvert.
  // Les trois consommateurs (LecteurAudio en haut, barre sur la forme d'onde, bloc-lu de l'éditeur)
  // se coordonnent par cet état réactif partagé.
  const audio = useAudio()
  let entretienActifPourRaccourcis = () => true

  const ent = useEntretien({
    actif: () => entretienActifPourRaccourcis(),
    couleurTrait: corpus.couleurTrait, // le marquage résout la couleur d'un code (corpus)
    tailleTrait: corpus.tailleTheme, // …et sa taille de police (parité SonalPi1)
    // Un thème inactif est masqué du marquage et refusé au codage (scope entretien).
    estCodeActif: corpus.estCodeActif,
    apresSauvegarde: async () => {
      corpus.perimerScanAnon()
      await corpus.rafraichirUsages()
    },
    modaliteParLibelle: corpus.modaliteParLibelle,
    codeExtraits: () => corpus.codeCourant.value, // filtre de la requête Extraits
    nomCode: (code) => corpus.nomTheme(code), // libellés du journal (noms au corpus)
    themeExiste: (id) => corpus.codebook.value.some((theme) => theme.id === id),
    valeurExiste: (idVar, idMod) => {
      const variable = corpus.variables.value.find((v) => v.id === idVar)
      return !!variable && (idMod === null || variable.modalites.some((m) => m.id === idMod))
    },
    // Catégories de note : définitions au corpus, résolues ici pour le scope entretien (nom affichable + défaut du formulaire de création).
    nomCategorieNote: (id) => corpus.nomCategorieNote(id),
    categorieNoteDefaut: () => corpus.categorieNoteDefaut(),
    reglesAnon: () => corpus.reglesAnon.value, // règles corpus (menu multi-pseudo, promotions 3b)
    rafraichirReglesCorpus: () => corpus.rafraichirReglesAnon(),
    publierAvantSuppressionDefinition: () => publierAvantSuppressionDefinition(),
    demanderDissociationCorpus: (id, cible, entite) => demanderDissociationCorpus(id, cible, entite),
    demanderEditionRegleCorpus: (demande) => demanderEditionRegleCorpus(demande),
    prioriteAnon: () => corpus.paramsAnon.value.prioriteValidation,
    estNextcloud: () => fournisseurCourant.value === 'webdav',
    // Mots de liaison : suggestion d'entité-cœur à la validation d'une entité à affixe.
    motsLiaison: () =>
      corpus.paramsAnon.value.motsLiaison ?? { actif: true, liste: [...MOTS_LIAISON_DEFAUT] },
    thematiques: () =>
      corpus.paramsAnon.value.thematiques ?? { actif: false, liste: ['PER', 'LOC', 'ORG', 'DAT'] }, // 4c
    categoriserRegle: async (id, cat) => {
      await window.sonal.corpus.regleAnonCategoriser(id, cat)
      await corpus.rafraichirScanAnon() // la projection des lignes relit la règle fraîche
    },
    lectureSeule: () => !distant.entretienEditable.value, // aucune écriture d'entretien si la session n'est pas éditable
    entretienEditable: () => distant.entretienEditable.value,
    identificationLocuteursPossible: () => distant.gesteDisponible('nommageLocuteurs') && distant.entretienEditable.value,
    apresCorrectionLocuteurs: () => { corpus.revisionLocuteursCorpus.value++; corpus.reinitialiserMatrice() },
    libelleValeur: (idVar, idMod) => {
      const v = corpus.variables.value.find((x) => x.id === idVar)
      const nomVar = v?.lib ?? idVar
      if (!idMod) return `${nomVar} effacée`
      return `${nomVar} = ${v?.modalites.find((m) => m.id === idMod)?.lib ?? idMod}`
    },
    // Clic sur la gouttière → seek au début du tour (si un audio est chargé).
    clicTour: (posBloc) => {
      if (!audio.url.value) return
      const t = ent.tempsDuBloc(posBloc)
      if (t != null) audio.seek(t)
    },
    // Clic DANS le texte → seek au temps interpolé à cet endroit,
    // la barre sur la forme d'onde suit, play reprend là.
    // Pendant la lecture, un clic dans le passage en cours sert à le corriger : le son continue.
    clicTexte: (pos) => {
      if (!audio.url.value) return
      if (audio.enLecture.value && ent.estDansPlageLue(pos)) return
      const t = ent.tempsAuTexte(pos)
      if (t != null) audio.seek(t)
    },
    // Double-espace dans le texte = play/pause. Ne bascule (et ne signale d'avoir
    // agi) que si un audio est chargé.
    basculerLecture: () => {
      if (!audio.url.value) return false
      audio.basculer()
      return true
    },
    decalerLecture: (secondes) => {
      if (!audio.url.value) return false
      audio.decaler(secondes)
      return true
    },
  })
  sauverEntretien = ent.viderSauvegarde

  // La lecture avance → le bloc lu suit (surlignage + défilement).
  // Décharger l'audio (url null) éteint le surlignage.
  watch(audio.position, (t) => {
    ent.majPlageLue(audio.url.value ? t : null)
    if (audio.url.value) ent.suivreTempsLecture(t)
  })
  watch(audio.url, (u) => {
    if (!u) ent.majPlageLue(null)
  })

  // --- Navigation : Accueil → espaces de travail → traitement (Corpus → Entretien). ---
  const vue = ref<VueApplication>('corpus')
  entretienActifPourRaccourcis = () => vue.value === 'entretien'
  const espaces = useEspacesTravail({ vue })
  const {
    ongletCorpus,
    panneauCasActif,
    enregistrerNavigationCorpus,
    choisirOngletCorpus,
    vueTraitement,
    sousEspacePreparation,
    sousEspaceAnalyse,
    panneauAnalyseVisible,
    preparationActive,
    analyseActive,
    entrerPreparation: selectionnerPreparation,
    sousEspaceOrganisation,
    organisationActive,
    panneauRecueilsActif,
    entrerAnalyse: selectionnerAnalyse,
    entrerOrganisation: selectionnerOrganisation,
    tableauBordOuverts,
    docsCadreOuverts,
    documentsExemplesOuverts,
    documentsOuverts,
    analysesCroiseesOuvertes,
    revenirTraitement,
    basculerPanneauAnalyse,
    afficherPanneauAnalyse,
    reinitialiserEspaces,
  } = espaces

  let navigationProjetActive = false
  let cleNavigationProjet: string | null = null
  let ecrituresNavigation = Promise.resolve()

  function navigationProjetCourante(): NavigationProjet | null {
    if (vue.value === 'accueil') return null
    if (vue.value === 'entretien') return { vue: 'corpus', onglet: 'accueil' }
    if (vue.value === 'preparer') {
      return { vue: 'preparer', onglet: sousEspacePreparation.value }
    }
    if (vue.value === 'analyser') {
      return {
        vue: 'analyser',
        onglet: sousEspaceAnalyse.value,
        panneauVisible: panneauAnalyseVisible.value,
      }
    }
    if (vue.value === 'organiser') {
      return { vue: 'organiser', onglet: sousEspaceOrganisation.value }
    }
    return {
      vue: 'corpus',
      onglet: ongletCorpus.value === 'recherche' ? 'accueil' : ongletCorpus.value,
    }
  }

  function memoriserNavigationProjet(): void {
    if (!navigationProjetActive || !cleNavigationProjet) return
    const navigation = navigationProjetCourante()
    if (!navigation) return
    const cle = cleNavigationProjet
    ecrituresNavigation = ecrituresNavigation
      .catch(() => undefined)
      .then(() => window.sonal.profil.memoriserNavigationProjet(cle, navigation))
      .catch(() => undefined)
  }

  function suspendreNavigationProjet(): void {
    navigationProjetActive = false
  }

  function reactiverNavigationProjet(): void {
    navigationProjetActive = cleNavigationProjet !== null
    memoriserNavigationProjet()
  }

  /** Première ouverture de CE corpus sur ce poste : l'aiguillage s'affiche
   *  par-dessus l'accueil de « Préparer et suivre » et se referme au choix. */
  const premiereOuvertureCorpus = ref(false)
  /** Corpus d'exemple ou d'apprentissage : son propre catalogue guide déjà les
   *  premiers pas, l'aiguillage resterait une fenêtre de plus. */
  const corpusDemo = ref(false)

  async function restaurerNavigationProjet(): Promise<void> {
    premiereOuvertureCorpus.value = false
    let navigation: NavigationProjet | null = null
    try {
      const memoire = await window.sonal.profil.lireNavigationProjet()
      cleNavigationProjet = memoire.cle
      navigation = memoire.navigation
    } catch {
      cleNavigationProjet = null
    }

    try {
      if (!navigation) {
        await entrerPreparation('tableau-bord')
        premiereOuvertureCorpus.value = !corpusDemo.value
      } else if (navigation.vue === 'preparer') await entrerPreparation(navigation.onglet)
      else if (navigation.vue === 'analyser') {
        panneauAnalyseVisible.value = navigation.panneauVisible
        await entrerAnalyse(navigation.onglet)
      } else if (navigation.vue === 'organiser') {
        await entrerOrganisation(navigation.onglet)
      } else {
        ongletCorpus.value = navigation.onglet
        vue.value = 'corpus'
      }
    } catch {
      selectionnerPreparation('tableau-bord')
    }

    navigationProjetActive = cleNavigationProjet !== null
    memoriserNavigationProjet()
  }

  watch(
    [
      vue,
      sousEspacePreparation,
      sousEspaceAnalyse,
      sousEspaceOrganisation,
      ongletCorpus,
      panneauAnalyseVisible,
    ],
    memoriserNavigationProjet,
    { flush: 'sync' },
  )

  // La vue Corpus enregistre le gestionnaire de cette navigation.
  // Lui seul sélectionne son Accueil en respectant les gardes locales.
  type GestionnaireParcours = (
    parcoursId?: import('../../shared/format').ParcoursId,
  ) => Promise<boolean>
  let gestionnaireParcours: GestionnaireParcours | null = null
  function enregistrerNavigationParcours(gestionnaire: GestionnaireParcours): () => void {
    gestionnaireParcours = gestionnaire
    return () => {
      if (gestionnaireParcours === gestionnaire) gestionnaireParcours = null
    }
  }

  const selectionCorpus = useSelectionCorpus({
    variables: corpus.variables,
    lireEntretien: (id) => window.sonal.corpus.lireEntretien(id),
  })
  const {
    corpusSelId,
    corpusSelMeta,
    selectionnerCorpus,
    rafraichirMetaSelection,
    deselectionnerCorpus,
    reinitialiser: reinitialiserSelectionCorpus,
  } = selectionCorpus
  // Confirmation de suppression d'un ou plusieurs thèmes, depuis l'écran Corpus comme depuis l'entretien.
  //  `n` : codages dans l'entretien ouvert ; `autres` : codages dans les autres entretiens ;
  //  `partage` : corpus distant, où l'on ne peut pas retirer des codages d'autres entretiens.
  //  Les éléments dont `possible` est faux sont conservés, les autres peuvent être supprimés.
  const themesASupprimer = ref<DemandeSuppression | null>(null)
  // Même principe pour des variables ou une modalité (`idMod`) : `n` et `autres` comptent des valeurs saisies,
  //  `cas` les règles ou dérivations des cas qui s'en servent et empêchent la suppression.
  const donneesASupprimer = ref<DemandeSuppression | null>(null)

  const mediasCorpus = useMediasCorpus({
    membership: corpus.membership,
    selection: {
      corpusSelId,
      corpusSelMeta,
      rafraichirMetaSelection,
    },
    entretien: {
      ouvertId: ent.ouvertId,
      meta: ent.meta,
      sauver: ent.sauver,
      // Une note en cours de rédaction survit au remplacement du texte.
      reouvrir: async (id, sessionExistante) => {
        const { brouillonNote, brouillonEditionNote } = ent
        const [brouillon, edition] = [brouillonNote.value, brouillonEditionNote.value]
        const ouvert = await ent.ouvrir(id, sessionExistante)
        if (ouvert) {
          brouillonNote.value = brouillon
          brouillonEditionNote.value = edition
        }
        return ouvert
      },
    },
    chargerLecteur: audio.charger,
    afficherOndeLecteur: (waveform) => { audio.waveformUrl.value = waveform },
    perimerScanAnon: corpus.perimerScanAnon,
    choisirSrt: () => window.sonal.dialog.choisirSrt(racineSourcesExercice() ?? undefined),
    distantActif: () => distantActifPourMedias(),
    fournisseurDistant: () => fournisseurPourMedias(),
    etatBaseMedia: () => etatBasePourMedias(),
    actualiserDistant: (silencieux) => actualiserDistantPourMedias(silencieux),
    televersementPossible: () => televersementPossiblePourMedias(),
  })
  const {
    audiosCorpus,
    audiosManquants,
    srtASurEcrire,
    srtMessage,
    designationAudioId,
    etatAudioOuvert,
    majAudiosInaccessibles,
    rafraichirAudios,
    rafraichirIntegriteAudios,
    genererOnde,
    regenererOndesManquantes,
    urlWaveform,
    majAudioEntretien,
    partagerAudio,
    assignerAudioSelection,
    effacerAudioSelection,
    demanderSrt,
    confirmerSrt,
    reassignerAudioEntretienOuvert,
    associerAudioEntretienOuvert,
    rapatrierAudioMaintenant,
    lireAudioDistant,
    lireAudioLocal,
    preparationLectureDistante,
    lectureDistanteActive,
    mediaDistantDesigne,
    audioLocalDisponible,
    creerEntretienVideDistant,
    ouvrirDesignationAudio,
    fermerDesignationAudio,
    confirmerDesignationAudio,
  } = mediasCorpus
  const transcriptionAuto = useTranscriptionAuto({
    appliquerSrt: mediasCorpus.appliquerSrt,
    texteEntretienPresent: mediasCorpus.texteEntretienPresent,
    audioLocal: (id) => (audiosManquants.value[id] ? null : audiosCorpus.value[id]?.audio ?? null),
  })

  // Quitter l'écran entretien met la lecture en PAUSE : le lecteur n'est visible
  // que là, pas de lecture fantôme sans commandes à l'écran. Consulter un autre
  // espace suit la même règle ; l'entretien, lui, reste monté en arrière-plan.
  watch(vue, (v, avant) => {
    if (v !== 'entretien') audio.pause()
    // La fiche tient compte de ce qui vient d'être fait dans l'entretien.
    if (v === 'corpus' && avant === 'entretien') void rafraichirMetaSelection()
  })

  // Le corpus met à jour `codebook` (recolorer / (dés)activer / supprimer un thème)
  // → l'entretien redessine le marquage (couplage inter-scope par OBSERVATION).
  watch(corpus.codebook, () => ent.rafraichirDecorations())

  let rafraichirCorpusDepuisDistant: () => Promise<void> = async () => {}
  let nettoyerMiroirDepuisDistant: () => void = () => {}
  let reinitialiserDivergenceDepuisDistant: () => void = () => {}
  let proposerFusionDepuisCycle: (id: string) => Promise<void> = async () => {}

  const distant = useDistantCorpus({
    vue,
    entretien: {
      ouvertId: ent.ouvertId,
      verrouAutrui: () => ent.verrouAutrui.value !== null,
      sauver: ent.sauver,
      viderSauvegarde: ent.viderSauvegarde,
      preserverEtAnnulerSauvegarde: ent.preserverEtAnnulerSauvegarde,
      annulerEtAttendreSauvegarde: ent.annulerEtAttendreSauvegarde,
      correctionLocuteursEnCours: () => ent.renommageEnCours.value,
      afficherVersion: (version) => ent.remplacerParCopie(version, false),
    },
    effets: {
      annulerPreparation: () => annulerMigration(),
      rafraichirCorpusSansFermer: () => rafraichirCorpusDepuisDistant(),
      nettoyerMiroirChange: () => nettoyerMiroirDepuisDistant(),
      // Le bandeau peut être en retard sur une reprise qui vient de réussir : on relit le suivi avant de refuser.
      actualisationBloqueeParSuivi: async (): Promise<boolean> => {
        const bloquante = (ops: OperationAterminer[]) => ops.some((op) => op.type === 'locuteurs' || op.type === 'import')
        return bloquante(operationsInterrompues.operations.value) && bloquante(await operationsInterrompues.relire())
      },
      detecterDivergencesAnon: ent.detecterDivergencesPostTirage,
      majAudiosInaccessibles,
      reinitialiserDivergence: () => reinitialiserDivergenceDepuisDistant(),
      rendreEditeurEditable: (editable) => ent.editor.value?.setEditable(editable),
    },
  })
  const {
    idDistantCourant,
    dernierTirage,
    derniereSynchro,
    noterSynchro,
    tirageEnCours,
    progressionDistant,
    pourcentageProgression,
    lectureSeule,
    ajoutEntretienPossible,
    fournisseurCourant,
    etatBaseMedia,
    verrousIndisponibles,
    entretienEditable,
    enLigne,
    badgesVerrous,
    badgeVerrou,
    orphelinsDistants,
    statutSession,
    publiErreur,
    activerDistant,
    rafraichirOrphelins,
    quitterDistant,
    actualiserDistant,
    capacites,
    gesteDisponible,
    repriseCorrectionLocuteursPossible,
    repriseImportPossible,
    signalerServeurJoignable,
    tableLigneEditable,
    pseudonymisationLigneEditable,
    metaEditables,
    designationMediaPossible,
    renommagePossible,
    suppressionPossible,
    reprendreOrphelin,
    abandonnerOrphelin,
    appliquerStatutSession,
    publierMaintenant,
    lireVersionServeurConflit,
    garderMaVersionConflit,
    prendreVersionServeurConflit,
  } = distant
  installerOperationGlobaleCorpus({
    compterEntretiens: () => Object.keys(corpus.membership.value).length,
    estCorpusGitLab: () => fournisseurCourant.value === 'gitlab',
    compterVerrousAutrui: () => Object.keys(badgesVerrous.value).length,
  })
  distantActifPourMedias = () => idDistantCourant.value !== null
  fournisseurPourMedias = () => fournisseurCourant.value
  etatBasePourMedias = () => etatBaseMedia.value
  actualiserDistantPourMedias = actualiserDistant
  televersementPossiblePourMedias = () => gesteDisponible('televersementMedia')
  publierAvantSuppressionDefinition = async () => {
    if (idDistantCourant.value === null) {
      await ent.sauver()
      return true
    }
    return publierMaintenant()
  }

  const cycleCorpus = useCycleCorpus({
    vue,
    profil,
    corpus,
    entretien: {
      ouvertId: ent.ouvertId,
      verrouAutrui: () => ent.verrouAutrui.value !== null,
      repriseAutrePoste: () => !!ent.verrouAutrui.value?.reprise,
      ouvrir: ent.ouvrir,
      reinitialiser: ent.reinitialiser,
      viderSauvegarde: ent.viderSauvegarde,
      annulerEtAttendreSauvegarde: ent.annulerEtAttendreSauvegarde,
      positionTexte: () => ent.editor.value?.state.selection.from ?? null,
      allerAuTexte: ent.allerAuTexte,
    },
    audio: {
      position: audio.position,
      largeurVideo: audio.largeurVideo,
      estCharge: () => audio.url.value !== null,
      charger: audio.charger,
      seek: audio.seek,
      definirLargeurVideo: audio.definirLargeurVideo,
    },
    medias: {
      rafraichirAudios,
      rafraichirIntegriteAudios,
      regenererOndesManquantes,
      majAudioEntretien,
    },
    distant: {
      idCourant: idDistantCourant,
      lectureSeule,
      entretienEditable,
      statutSession,
      activer: activerDistant,
      rafraichirOrphelins,
      quitter: quitterDistant,
      appliquerStatutSession,
      noterSynchro,
    },
    effets: {
      reinitialiserSelection: reinitialiserSelectionCorpus,
      reinitialiserOutilsCorpus: () => reinitialiserOutilsCorpus(),
      deselectionner: deselectionnerCorpus,
      apresOuvertureEntretien: (id) => proposerFusionDepuisCycle(id),
      raccrocherModeCorpus: (marqueur, dir) => raccrocherModeCorpus(marqueur, dir),
      suspendreNavigationProjet,
      restaurerNavigationProjet,
      reactiverNavigationProjet,
    },
  })
  const {
    dossierCourantDir,
    revisionCorpus,
    reprise,
    appliquerCorpus,
    chargerCorpus,
    preparerBascule,
    ouvertureEnCours, choisirFichier,
    migrationProposee, fermerMigration,
    renommagePropose, ouvrirRenommage, fermerRenommage, renommerCorpus,
    conversionProposee, ouvrirConversion, fermerConversion, convertirVersNextcloud, convertirVersGitLab,
    authentificationProposee, ouvrirAuthentification, fermerAuthentification,
    migrationGitLabProposee, ouvrirRepriseMigrationGitLab, fermerMigrationGitLab,
    choisirDossier,
    creerNouveauCorpus,
    ouvrirRecent,
    ouvrirCorpusWebDAV,
    ouvrirDestinationGitLab,
    enregistrerEtOuvrirGitLab,
    creerEtOuvrirGitLab,
    migrerGitLab,
    reprendreMigrationGitLab,
    creerCorpusWebDAV,
    ouvrirCorpusNextcloudChoisi,
    creerCorpusNextcloudDans,
    oublierDestinationWebDAV,
    rafraichirCorpusSansFermer,
    nettoyerMiroirChange,
    retourCorpus,
    allerAccueil,
    ouvrirEntretien,
    fermerEntretien,
    reprendre,
  } = cycleCorpus
  const voletDroit = useOngletDroit(cycleCorpus.identifiantPreferences, ent.ouvertId, ent.rechercheOuverte, ent.fermerRecherche)
  watch([ent.ouvertId, voletDroit.outilDroitVisible], ([id, outil]) => {
    if (id && outil === 'donnees') void corpus.rafraichirMatrice()
  })

  async function reprendreEditionIci(cle: string) {
    const id = ent.ouvertId.value
    if (!id || ent.verrouAutrui.value?.reprise !== cle || !enLigne.value) return
    await avecAttente('Vérification de la dernière version en ligne…', async () => {
      if (!await ent.ouvrir(id, false, cle) || ent.verrouAutrui.value) {
        throw new Error('Impossible de reprendre l’édition. Fermez puis rouvrez l’entretien.')
      }
      delete badgesVerrous.value[id]
      appliquerStatutSession(await window.sonal.corpus.etatSession(id))
      await proposerFusionDepuisCycle(id)
      await majAudioEntretien(id)
    })
  }

  /** La copie part de la dernière version du serveur lorsque celui-ci répond. */
  async function convertirVersLocal(dossierParent: string, nomCorpus: string) {
    await actualiserDistant(true)
    return cycleCorpus.convertirVersLocal(dossierParent, nomCorpus)
  }
  const operationsInterrompues = useOperationsAterminer({ revision: revisionCorpus, distant: idDistantCourant })
  const demandeSuiviOperation = ref<'import' | 'renommage' | null>(null)
  watch(revisionCorpus, () => { demandeDissociationAnon.value = null; demandeEditionRegleAnon.value = null; demandeSuiviOperation.value = null })
  async function consulterOperationInterrompue(operation: OperationAterminer): Promise<void> {
    const revision = revisionCorpus.value
    try {
      if (operation.destination === 'actualiser') {
        await avecAttente('Vérification de l’enregistrement…', () => actualiserDistant())
      } else {
        if (vue.value === 'entretien') await retourCorpus()
        if (revision !== revisionCorpus.value) return
        const onglet = operation.destination === 'import' ? 'anon' : operation.destination
        if (!(await choisirOngletCorpus(onglet)) || revision !== revisionCorpus.value) return
        vue.value = 'corpus'
        if (operation.type === 'import' || operation.type === 'renommage') demandeSuiviOperation.value = operation.type
        if (operation.type === 'locuteurs') await corpus.rafraichirSuiviLocuteurs()
      }
    } catch (e) {
      afficherErreurGlobale(e, 'Impossible d’ouvrir le suivi pour le moment')
    } finally { if (revision === revisionCorpus.value) await operationsInterrompues.actualiser() }
  }
  // L'entretien est enregistré et fermé : le bilan global lit tous les entretiens à jour.
  demanderEditionRegleCorpus = async (demande) => {
    if (lectureSeule.value || !ent.ouvertId.value) return false
    let engage = false
    const executee = await lancerOperationGlobale(async () => {
      await ent.sauver()
      const revision = revisionCorpus.value
      await retourCorpus()
      if (vue.value !== 'corpus' || revisionCorpus.value !== revision) return
      await corpus.rafraichirReglesAnon(false)
      if (revisionCorpus.value !== revision) return
      demandeEditionRegleAnon.value = { ...demande, revision }
      engage = true
    }, { confirmation: 'deja-confirmee', message: '' })
    return executee && engage
  }
  demanderDissociationCorpus = async (regleId, cible, entite) => {
    if (!gesteDisponible('dissociationGlobale') || lectureSeule.value) return false
    const entretienId = ent.ouvertId.value
    if (!entretienId) return false
    let engagee = false
    const executee = await lancerOperationGlobale(async () => {
      await ent.sauver()
      const premier = await window.sonal.corpus.apercuDissociationAnon({ regleId })
      const autres = premier.entretiens.filter((e) => e.id !== entretienId && e.annotations > 0)
      if (autres.length) {
        const portee = autres.length === 1 ? 'un autre entretien' : `${autres.length} autres entretiens`
        const suite = cible === 'brouillon' ? 'Le retour en brouillon se fera ensuite, dans cet entretien uniquement. Les noms pourront alors redevenir visibles.\n\n' : ''
        if (!window.confirm(`Dissocier « ${entite} » ici et dans ${portee} ? Chaque entretien gardera ses choix.\n\n${suite}Cet entretien sera enregistré et fermé. Voir le bilan avant de confirmer ?`)) return
      } else if (cible === 'brouillon' && !window.confirm(`Retirer « ${entite} » du corpus et revenir au brouillon ? Cet entretien sera enregistré et fermé. Ses pseudonymisations et exceptions pour ce nom seront retirées. Les noms d’origine pourront redevenir visibles.`)) return
      if (entretienId !== ent.ouvertId.value || lectureSeule.value) return
      engagee = true
      const revision = revisionCorpus.value
      await retourCorpus()
      if (vue.value !== 'corpus' || revisionCorpus.value !== revision || !gesteDisponible('dissociationGlobale') || lectureSeule.value) return
      await corpus.rafraichirReglesAnon(false)
      if (revisionCorpus.value !== revision) return
      if (autres.length) {
        demandeDissociationAnon.value = { regleId, revision }
        return
      }
      const frais = await window.sonal.corpus.apercuDissociationAnon({ regleId })
      const cibles = frais.entretiens.filter((e) => e.annotations > 0)
      if (!frais.faisable || !frais.applicationDisponible || cibles.length !== 1 || cibles[0].id !== entretienId) {
        demandeDissociationAnon.value = { regleId, revision }
        return
      }
      const bilan = await window.sonal.corpus.dissocierRegleAnon(frais.token, true)
      if ('statut' in bilan && bilan.statut !== 'termine') {
        demandeDissociationAnon.value = { regleId, revision }
        return
      }
      await corpus.rafraichirReglesAnon(false)
      await reprendre()
      if (ent.ouvertId.value !== entretienId) throw new Error("L’entretien n’a pas pu être rouvert après la modification.")
      if (cible === 'brouillon') {
        const ligneLocale = ent.lignesAnon.value.find((ligne) => ligne.entite === entite)
        if (!ligneLocale || ligneLocale.etat !== 'entretien') {
          throw new Error('Règle dissociée. Vérifiez cet entretien avant de revenir au brouillon.')
        }
        await ent.changerPorteeAnon(entite, 'brouillon')
        await ent.sauver()
      }
    }, { confirmation: 'deja-confirmee', message: '' })
    return executee && engagee
  }
  rafraichirCorpusDepuisDistant = rafraichirCorpusSansFermer
  nettoyerMiroirDepuisDistant = nettoyerMiroirChange

  const operationsCorpus = useOperationsCorpus({
    vue,
    corpus: {
      ...corpus,
      lireIdentitesLocuteurs: corpus.lireIdentitesLocuteurs,
    },
    entretien: {
      ouvertId: ent.ouvertId,
      choisirOngletDroit: voletDroit.choisirOngletDroit,
      editeurDisponible: () => ent.editor.value !== null,
      sauver: ent.sauver,
      donneesExport: ent.donneesExport,
      fusionPossible: ent.fusionPossible,
      absorberFusion: ent.absorberFusion,
      remplacerParCopie: ent.remplacerParCopie,
      allerAuTexte: ent.allerAuTexte,
    },
    cycle: {
      appliquerCorpus,
      preparerBascule,
      ouvrirEntretien,
      fermerEntretien,
      reprise,
    },
    profil: {
      dossierCourantNom: profil.dossierCourantNom,
      rafraichirRecents: profil.rafraichirRecents,
    },
    medias: {
      genererOnde,
      rafraichirAudios,
      regenererOndesManquantes,
      partagerAudio,
    },
    distant: {
      idCourant: idDistantCourant,
      quitter: quitterDistant,
    },
    selection: {
      id: corpusSelId,
      deselectionner: deselectionnerCorpus,
    },
  })
  const {
    divergenceProposee,
    entretienASupprimer,
    migrerDepuisV1,
    etatMigration, annulationMigrationDemandee, annulerMigration,
    proposerFusionDivergence,
    reinitialiserDivergence,
    confirmerFusion,
    jeterDivergence,
    garderMaVersion,
    fermerDivergence,
    ajouterEntretien,
    exportOuvert,
    ouvrirExport,
    fermerExport,
    exportCorpusEnCours,
    exporterCorpusLot,
    exporterQualcoderLot,
    exporterIramuteqLot,
    preparerRapportCorpus,
    enregistrerRapportCorpus,
    exporter,
    preparerRapport,
    enregistrerRapport,
    renommer,
    trierEntretiens,
    supprimer,
    ouvrirAuSegment,
    allerSaisieDonnees,
    allerNotes,
    demanderSuppressionEntretien,
    confirmerSuppressionEntretien,
  } = operationsCorpus
  proposerFusionDepuisCycle = proposerFusionDivergence
  reinitialiserDivergenceDepuisDistant = reinitialiserDivergence

  const docsCadre = useDocsCadre({
    estDistant: () => idDistantCourant.value !== null,
    actif: documentsOuverts,
  })

  let fermerCasPourRecueils: () => void = () => {}
  const recueilsCorpus = useRecueilsCorpus({
    recueils: corpus.recueils,
    membership: corpus.membership,
    ouvertId: ent.ouvertId,
    sourceOuverte: ent.donneesSourceOuverte,
    enregistrerRepereSelection: ent.enregistrerRepereSelection,
    selectionCourante: ent.passageATraiter,
    ouvrirSource: ouvrirSourceLiee,
    fermerAutreFenetre: () => fermerCasPourRecueils(),
    definitionsAvecSources: () => gesteDisponible('definitionsAvecSources'),
  })
  const casCorpus = useCasCorpus({
    panneauActif: panneauCasActif,
    cas: corpus.cas,
    famillesCas: corpus.famillesCas,
    attributsCas: corpus.attributsCas,
    variables: corpus.variables,
    membership: corpus.membership,
    ouvertId: ent.ouvertId,
    sourceOuverte: ent.donneesSourceOuverte,
    selectionCourante: ent.passageATraiter,
    enregistrerRepereSelection: ent.enregistrerRepereSelection,
    lireIdentitesLocuteurs: corpus.lireIdentitesLocuteurs,
    ouvrirSource: ouvrirSourceLiee,
    fermerRecueils: recueilsCorpus.fermerRecueils,
    definitionsAvecSources: () => gesteDisponible('definitionsAvecSources'),
  })
  fermerCasPourRecueils = casCorpus.fermerCas
  const tableauBordCorpus = useTableauBordCorpus({ tableaubord: corpus.tableaubord })

  /** La barre, les onglets et le guidage partagent la même ouverture. */
  async function entrerPreparation(
    sousEspace: SousEspacePreparation = sousEspacePreparation.value,
  ): Promise<void> {
    if (vue.value === 'accueil') return
    const cible = sousEspace === 'docs-cadre' && !gesteDisponible('docsCadre')
      ? 'tableau-bord' : sousEspace
    fermerDialoguesOutils()
    selectionnerPreparation(cible)
    if (cible === 'docs-cadre') await docsCadre.preparerDocsCadre('projet')
    if (cible === 'documents-exemples') await docsCadre.preparerDocsCadre('exemple')
  }

  function afficherTableauBord(): Promise<void> {
    return entrerPreparation('tableau-bord')
  }

  function afficherDocsCadre(): Promise<void> {
    return entrerPreparation('docs-cadre')
  }

  function afficherDocumentsExemples(): Promise<void> {
    return entrerPreparation('documents-exemples')
  }

  /** Le guidage masque les panneaux sans effacer leur contexte de travail. */
  function fermerTableauBord(): void {
    if (tableauBordOuverts.value) revenirTraitement()
  }

  function fermerDocsCadre(): void {
    if (docsCadreOuverts.value) revenirTraitement()
  }
  const sourcesAnalyseCorpus = useSourcesAnalyseCorpus({
    membership: corpus.membership,
    ouvertId: ent.ouvertId,
    sourceOuverte: ent.donneesSourceOuverte,
  })

  /** Les dialogues d'ajout ne quittent jamais leur entretien. */
  function fermerDialoguesOutils(): void {
    recueilsCorpus.fermerRecueils()
    casCorpus.fermerCas()
  }

  const lexicoCorpus = useLexicoCorpus({
    membership: corpus.membership,
    variables: corpus.variables,
    codebook: corpus.codebook,
    cas: corpus.cas,
    traitements: corpus.lexico,
    ouvertId: ent.ouvertId,
    sourceOuverte: ent.donneesSourceOuverte,
    ouvrirSource: ouvrirSourceLiee,
    sources: sourcesAnalyseCorpus,
  })
  const syntheseCorpus = useSyntheseCorpus({
    membership: corpus.membership,
    variables: corpus.variables,
    codebook: corpus.codebook,
    cas: corpus.cas,
    ouvertId: ent.ouvertId,
    sourceOuverte: ent.donneesSourceOuverte,
    ouvrirSource: ouvrirSourceLiee,
    sources: sourcesAnalyseCorpus,
  })
  const analysesCroisees = useAnalysesCroisees({
    membership: corpus.membership,
    codebook: corpus.codebook,
    sources: sourcesAnalyseCorpus,
    ouvrirSource: ouvrirSourceLiee,
    afficherDansSynthese: (themeId, entretienId) => {
      syntheseCorpus.filtresSynthese.value = {
        ...syntheseCorpus.filtresSynthese.value,
        themes: { mode: 'choix', ids: [themeId] },
        entretiens: { mode: 'choix', ids: [entretienId] },
      }
      void entrerAnalyse('synthese')
    },
  })

  const associationsPassage = ref<ResumeAssociationsPassage>({ cas: [], recueils: [], problemes: [] })
  const etatAssociationsPassage = ref<'sans-selection' | 'chargement' | 'pret' | 'incomplet'>('sans-selection')
  let generationAssociations = 0
  let cachePersonnes: { cle: string; ids: Set<string> } | null = null

  async function actualiserAssociationsPassage(): Promise<void> {
    const selection = ent.selectionPassage.value
    if (vue.value !== 'entretien' || !selection || selection.entretienId !== ent.ouvertId.value) {
      generationAssociations += 1
      associationsPassage.value = { cas: [], recueils: [], problemes: [] }
      etatAssociationsPassage.value = 'sans-selection'
      return
    }
    const generationCourante = ++generationAssociations
    etatAssociationsPassage.value = 'chargement'
    const utilisePersonnes = Object.values(corpus.cas.value).some((courant) =>
      courant.regles.some((regle) => regle.type === "locuteur" || regle.type === "locuteurs"))
    let personnesConnues: Set<string> | null = new Set<string>()
    if (utilisePersonnes) {
      const cle = `${revisionCorpus.value}:${corpus.revisionLocuteursCorpus.value}:${dernierTirage.value ?? ''}`
      if (cachePersonnes?.cle === cle) personnesConnues = cachePersonnes.ids
      else {
        try {
          const inventaire = await window.sonal.corpus.inventaireIdentitesLocuteurs()
          personnesConnues = new Set(inventaire.locuteurs.map((personne) => personne.id))
          cachePersonnes = { cle, ids: personnesConnues }
        } catch {
          if (generationCourante !== generationAssociations) return
          personnesConnues = null
        }
      }
    }
    if (generationCourante !== generationAssociations) return
    const source = ent.donneesSourceOuverte()
    if (!source || !ent.ouvertId.value) {
      etatAssociationsPassage.value = 'sans-selection'
      return
    }
    associationsPassage.value = resumerAssociationsPassage({
      entretienId: ent.ouvertId.value,
      source,
      selection,
      cas: corpus.cas.value,
      recueils: corpus.recueils.value,
      variables: corpus.variables.value,
      personnesConnues,
    })
    etatAssociationsPassage.value = associationsPassage.value.problemes.length ? 'incomplet' : 'pret'
  }

  watch([
    ent.selectionPassage,
    corpus.cas,
    corpus.recueils,
    corpus.variables,
    corpus.revisionLocuteursCorpus,
    dernierTirage,
    revisionCorpus,
    vue,
  ], () => { void actualiserAssociationsPassage() }, { immediate: true })

  const contextesPanneaux = useContextesPanneaux()

  function capturerContexte() {
    const ecran = vue.value
    if (ecran === 'accueil') return null
    const selecteur = ecran === 'entretien' ? '.entretien-ecran' : ecran === 'corpus' ? '.corpus-ecran'
      : ecran === 'analyser' ? '.espace-analyse' : ecran === 'preparer' ? '.espace-preparation' : '.organisation-ecran'
    const nom = ecran === 'analyser'
      ? ({ accueil: 'à l’accueil de l’analyse', synthese: 'au tri et à la synthèse', lexico: 'à Lexico', 'analyses-croisees': 'aux analyses croisées' }[sousEspaceAnalyse.value])
      : ecran === 'organiser' && sousEspaceOrganisation.value === 'cas'
        ? `au cas « ${casCorpus.casOuvert.value?.nom ?? 'Cas'} »`
        : ecran === 'organiser' && sousEspaceOrganisation.value === 'recueils'
          ? `au recueil « ${recueilsCorpus.recueilOuvert.value?.nom ?? 'Recueils'} »`
          : ecran === 'entretien' ? `au passage de « ${corpus.membership.value[ent.ouvertId.value ?? '']?.titre ?? 'l’entretien'} »`
            : ecran === 'preparer' ? 'à la préparation' : 'au corpus'
    const panneau = ecran === 'analyser' ? `analyser-${sousEspaceAnalyse.value}` : ecran === 'organiser' ? `organiser-${sousEspaceOrganisation.value}` : ecran
    const entretienId = ent.ouvertId.value
    const selection = capturerSelection(ecran === 'entretien' ? ent.editor.value ?? null : null, () => ent.ouvertId.value === entretienId)
    return { libelle: `Revenir ${nom}`, contexte: {
      vue: ecran, revision: revisionCorpus.value,
      preparation: sousEspacePreparation.value, analyse: sousEspaceAnalyse.value, organisation: sousEspaceOrganisation.value,
      ongletCorpus: ongletCorpus.value, casId: casCorpus.casOuvertId.value, modeCas: casCorpus.modeMateriauxCas.value,
      modeTexteCas: casCorpus.modeTexteCas.value,
      recueilId: recueilsCorpus.recueilOuvertId.value,
      entretienId: ent.ouvertId.value, ongletGauche: ent.ongletGauche.value, ongletDroit: voletDroit.ongletDroit.value,
      ...selection,
      positionAudio: audio.position.value, restaurerAffichage: capturerAffichage(selecteur),
      restaurerPanneau: contextesPanneaux.capturerContextePanneau(panneau),
    } }
  }
  type ContexteTravail = NonNullable<ReturnType<typeof capturerContexte>>['contexte']

  const retours = useRetoursContextuels<ContexteTravail>({
    capturer: capturerContexte,
    restaurer: restaurerContexte,
    liberer: (contexte) => contexte.liberer(),
    apresRetour: async (contexte, valide) => {
      await nextTick()
      if (valide() && contexte.revision === revisionCorpus.value) contexte.restaurerAffichage()
    },
    erreur: (erreur) => afficherErreurGlobale(erreur, 'La consultation n’a pas pu être ouverte'),
  })
  watch(revisionCorpus, retours.terminerConsultation, { flush: 'sync' })
  watch(vue, (ecran) => { if (ecran === 'accueil') retours.terminerConsultation() })

  async function preparerChangementSource(): Promise<void> {
    if (!ent.ouvertId.value) return
    await preparerFermetureEntretien({
      distant: idDistantCourant.value !== null,
      degrade: statutSession.value.etat === 'degrade',
      lectureSeule: !entretienEditable.value,
      verrouAutrui: ent.verrouAutrui.value !== null,
      annulerSauvegarde: ent.annulerEtAttendreSauvegarde,
      viderSauvegarde: ent.viderSauvegarde,
    })
  }

  async function restaurerContexte(contexte: ContexteTravail, valide: () => boolean): Promise<boolean> {
    if (contexte.revision !== revisionCorpus.value || !valide()) return false
    if (contexte.vue === 'entretien') {
      if (!contexte.entretienId || !corpus.membership.value[contexte.entretienId]) {
        infoGlobale.value = 'Cet entretien n’est plus dans le corpus.'
        if (!(await choisirOngletCorpus('accueil')) || !valide()) return false
        if (ent.ouvertId.value) await retourCorpus()
        if (!valide()) return false
        vue.value = 'corpus'
        return true
      }
      if (ent.ouvertId.value !== contexte.entretienId) {
        await preparerChangementSource()
        if (!valide() || contexte.revision !== revisionCorpus.value) return false
        await ouvrirEntretien(contexte.entretienId)
      }
      if (!valide() || contexte.revision !== revisionCorpus.value || ent.ouvertId.value !== contexte.entretienId) return false
      vue.value = 'entretien'
      ent.ongletGauche.value = contexte.ongletGauche
      if (contexte.ongletDroit) voletDroit.choisirOngletDroit(contexte.ongletDroit)
      else voletDroit.quitterOutilTemporaire()
      restaurerSelection(contexte)
      ent.editor.value?.commands.focus(undefined, { scrollIntoView: false })
      audio.pause()
      if (audio.url.value) audio.seek(contexte.positionAudio)
    } else if (contexte.vue === 'analyser') {
      fermerDialoguesOutils()
      selectionnerAnalyse(contexte.analyse)
    } else if (contexte.vue === 'preparer') {
      await entrerPreparation(contexte.preparation)
    } else if (contexte.vue === 'organiser') {
      await entrerOrganisation(contexte.organisation)
      if (!valide() || contexte.revision !== revisionCorpus.value) return false
      if (contexte.organisation === 'cas') {
        casCorpus.casOuvertId.value = null
        if (contexte.casId && corpus.cas.value[contexte.casId]) {
          await casCorpus.ouvrirCas(contexte.casId)
          casCorpus.modeMateriauxCas.value = contexte.modeCas
          if (casCorpus.modeTexteCas.value !== contexte.modeTexteCas) await casCorpus.changerModeTexteCas(contexte.modeTexteCas)
        } else if (contexte.casId) infoGlobale.value = 'Ce cas a été supprimé. Son répertoire reste disponible.'
      } else if (contexte.organisation === 'recueils') {
        recueilsCorpus.recueilOuvertId.value = null
        if (contexte.recueilId && corpus.recueils.value[contexte.recueilId]) await recueilsCorpus.ouvrirRecueil(contexte.recueilId)
        else if (contexte.recueilId) infoGlobale.value = 'Ce recueil a été supprimé. Sa liste reste disponible.'
      }
    } else {
      if (!(await choisirOngletCorpus(contexte.ongletCorpus)) || !valide()) return false
      if (ent.ouvertId.value) await retourCorpus()
      if (!valide()) return false
      vue.value = 'corpus'
    }
    if (!valide() || contexte.revision !== revisionCorpus.value) return false
    contexte.restaurerPanneau()
    await nextTick()
    return valide() && contexte.revision === revisionCorpus.value
  }

  function restaurerSelection(contexte: ContexteTravail): void {
    const editeur = ent.editor.value
    if (!editeur || !contexte.selection || ent.ouvertId.value !== contexte.entretienId) return
    const borne = (pos: number) => Math.max(1, Math.min(pos, editeur.state.doc.content.size - 1))
    editeur.commands.setTextSelection({ from: borne(contexte.selection.from), to: borne(contexte.selection.to) })
    if (contexte.etatSelection.supprimee) infoGlobale.value = 'Le passage sélectionné a été supprimé. L’entretien reste ouvert à son emplacement.'
  }

  async function ouvrirSourceLiee(entretienId: string, pos: number): Promise<void> {
    await retours.suivreConsultation(async (valide) => {
      const revision = revisionCorpus.value
      if (!corpus.membership.value[entretienId]) {
        infoGlobale.value = 'Cet entretien n’est plus dans le corpus.'
        return false
      }
      if (ent.ouvertId.value !== entretienId) {
        await preparerChangementSource()
        if (revision !== revisionCorpus.value || !valide()) return false
        await ouvrirEntretien(entretienId)
      }
      if (revision !== revisionCorpus.value || ent.ouvertId.value !== entretienId || !valide()) return false
      vue.value = 'entretien'
      ent.allerAuTexte(pos)
      return true
    })
  }

  /** Prépare l'outil choisi sans réinitialiser les panneaux quittés. */
  async function entrerAnalyse(
    sousEspace: SousEspaceAnalyse = sousEspaceAnalyse.value,
  ): Promise<void> {
    if (vue.value === 'accueil') return
    fermerDialoguesOutils()
    selectionnerAnalyse(sousEspace)
    if (sousEspace === 'lexico') await lexicoCorpus.preparerLexico()
    else if (sousEspace === 'analyses-croisees') analysesCroisees.preparerAnalyseCroisee()
  }

  reinitialiserOutilsCorpus = () => {
    recueilsCorpus.reinitialiserRecueils()
    casCorpus.reinitialiserCas()
    tableauBordCorpus.reinitialiserTableauBord()
    docsCadre.reinitialiserDocsCadre()
    lexicoCorpus.reinitialiserLexico()
    syntheseCorpus.reinitialiserSynthese()
    analysesCroisees.reinitialiserAnalysesCroisees()
    sourcesAnalyseCorpus.reinitialiserSourcesAnalyse()
    confirmationAjout.value = null
    themesASupprimer.value = null
    donneesASupprimer.value = null
    libererContexteAjout('cas')
    libererContexteAjout('recueil')
    retours.terminerConsultation()
    // Un autre corpus repart sur le traitement, onglets initiaux des espaces.
    reinitialiserEspaces()
  }
  watch(ent.etatSauvegarde, (etat) => {
    if (etat !== 'à jour') {
      sourcesAnalyseCorpus.invaliderSourceAnalyse(ent.ouvertId.value)
      lexicoCorpus.perimerLexico()
      syntheseCorpus.perimerSynthese()
      analysesCroisees.perimerAnalysesCroisees()
      return
    }
    if (recueilsCorpus.recueilOuvertId.value) void recueilsCorpus.resoudreRecueil()
    // La sauvegarde vient de finir : ne pas en relancer une en relisant les personnes.
    if (casCorpus.casActifs.value) void casCorpus.actualiserMateriauxCas()
  })

  // --- Suppression de thèmes (croise corpus ↔ entretien) ---
  function blocageSuppressionDefinition(usagesOuverts: number): string | null {
    if (!ent.ouvertId.value || !entretienEditable.value) return null
    return usagesOuverts > 0 ? 'Cet entretien utilise cette définition. Enregistrez-le et fermez-le avant de la supprimer depuis le corpus.' : null
  }

  /** Un élément sert encore dans l'entretien ouvert, dans un corpus partagé ou dans des cas : il est conservé. */
  function elementASupprimer(id: string, nom: string, n: number, autres: number, cas: number): ElementASupprimer {
    const blocage = blocageSuppressionDefinition(n)
    const partage = idDistantCourant.value !== null
    return { id, nom, n, autres, cas, blocage, possible: !blocage && cas === 0 && !(n + autres > 0 && partage) }
  }

  /** Ce qui reste supprimable au moment de confirmer, et s'il faut aussi effacer des usages. */
  function suppressionConfirmee(demande: { elements: ElementASupprimer[] }) {
    const elements = demande.elements.filter((e) => e.possible && !blocageSuppressionDefinition(e.n))
    return {
      ids: elements.map((e) => e.id),
      avecUsages: idDistantCourant.value === null && elements.some((e) => e.n + e.autres > 0),
      refus: elements.length === 1
        ? `« ${elements[0].nom} » vient d'être utilisé ailleurs : la suppression n'a pas été faite.`
        : 'Un des éléments cochés vient d’être utilisé ailleurs : la suppression n\'a pas été faite.',
    }
  }

  /** Compte les usages et explique les éventuelles raisons de refus. */
  async function demanderSuppressionThemes(ids: string[]) {
    ent.hintCodage.value = null
    corpus.messageTheme.value = null
    const revision = revisionCorpus.value
    const ouvert = ent.ouvertId.value
    const usages = await window.sonal.corpus.usagesParCategorie(ouvert ?? undefined)
    if (revision !== revisionCorpus.value || ouvert !== ent.ouvertId.value) return
    const ouverts = ouvert ? ent.entretien.annotations.filter((a) => a.type === 'codage') : []
    themesASupprimer.value = {
      partage: idDistantCourant.value !== null,
      elements: ids.map((id) => elementASupprimer(
        id, corpus.nomTheme(id), ouverts.filter((a) => a.code === id).length, usages[id] ?? 0, 0,
      )),
    }
  }
  async function enregistrerAvantSuppression() {
    if (ent.ouvertId.value && entretienEditable.value) await ent.viderSauvegarde()
  }

  async function confirmerSuppressionThemes() {
    const demande = themesASupprimer.value
    if (!demande) return
    const { ids, avecUsages, refus } = suppressionConfirmee(demande)
    if (!ids.length) return
    const revision = revisionCorpus.value
    await confirmerSuppression(demande, () => themesASupprimer.value === demande && revision === revisionCorpus.value,
      enregistrerAvantSuppression, () => window.sonal.corpus.supprimerCategorie(ids, undefined, avecUsages), refus,
      async (resultat) => {
        themesASupprimer.value = null
        corpus.majCodebook(resultat.codebook)
        ent.rafraichir()
        if (ids.includes(corpus.codeCourant.value)) corpus.codeCourant.value = corpus.codebook.value[0]?.id ?? ''
        await corpus.rafraichirUsages()
      })
  }

  // --- Suppression de variables ou d'une modalité (même logique que les thèmes) ---
  const valeursOuvertes = () => ({ meta: ent.meta, participations: ent.locuteurs.value })
  /** Compte les valeurs et vérifie que l'entretien concerné n'est plus en édition. */
  async function demanderSuppressionVariables(ids: string[]) {
    corpus.messageVar.value = null
    const revision = revisionCorpus.value
    const ouvert = ent.ouvertId.value
    const usages = await window.sonal.corpus.usagesVariables(ouvert ?? undefined)
    if (revision !== revisionCorpus.value || ouvert !== ent.ouvertId.value) return
    donneesASupprimer.value = {
      partage: idDistantCourant.value !== null,
      elements: ids.map((id) => elementASupprimer(
        id, corpus.variables.value.find((v) => v.id === id)?.lib ?? id,
        ouvert ? compterValeursVariable(valeursOuvertes(), id) : 0,
        usages[id]?.valeurs ?? 0, usages[id]?.cas ?? 0,
      )),
    }
  }
  async function demanderSuppressionModalite(idVar: string, idMod: string) {
    corpus.messageVar.value = null
    const revision = revisionCorpus.value
    const ouvert = ent.ouvertId.value
    const usages = await window.sonal.corpus.usagesDonnee(idVar, idMod, ouvert ?? undefined)
    if (revision !== revisionCorpus.value || ouvert !== ent.ouvertId.value) return
    const nom = corpus.modalitesDe(idVar).find((m) => m.id === idMod)?.lib ?? idMod
    donneesASupprimer.value = {
      partage: idDistantCourant.value !== null, idMod,
      elements: [elementASupprimer(
        idVar, nom, ouvert ? compterValeursVariable(valeursOuvertes(), idVar, idMod) : 0, usages.valeurs, usages.cas,
      )],
    }
  }
  /** La suppression ne modifie aucune valeur dans une session encore ouverte. */
  async function confirmerSuppressionDonnees() {
    const demande = donneesASupprimer.value
    if (!demande) return
    const { ids, avecUsages, refus } = suppressionConfirmee(demande)
    if (!ids.length) return
    const revision = revisionCorpus.value
    await confirmerSuppression(demande, () => donneesASupprimer.value === demande && revision === revisionCorpus.value,
      enregistrerAvantSuppression, () => demande.idMod === undefined
        ? window.sonal.corpus.supprimerVariable(ids, undefined, avecUsages)
        : window.sonal.corpus.supprimerModalite(ids[0], demande.idMod, undefined, avecUsages), refus,
      async (resultat) => {
        donneesASupprimer.value = null
        corpus.majVariables(resultat.variables)
        ent.rafraichir()
        await corpus.rafraichirMatrice()
      })
  }

  watch([dernierTirage, corpus.revisionLocuteursCorpus], () => {
    if (casCorpus.casActifs.value) void casCorpus.actualiserCas()
  })

  /** Les outils d'organisation masquent l'entretien sans terminer sa session. */
  async function entrerOrganisation(
    sousEspace: SousEspaceOrganisation = sousEspaceOrganisation.value,
  ): Promise<void> {
    if (vue.value === 'accueil') return
    fermerDialoguesOutils()
    selectionnerOrganisation(sousEspace)
    if (sousEspace === 'recueils' && recueilsCorpus.recueilOuvertId.value) {
      await recueilsCorpus.resoudreRecueil()
    }
  }

  async function afficherCas(id?: string, valide: () => boolean = () => true): Promise<boolean> {
    if (vue.value === 'accueil') return false
    const revision = revisionCorpus.value
    await entrerOrganisation('cas')
    if (revision !== revisionCorpus.value || !valide()) return false
    if (id) await casCorpus.ouvrirCas(id)
    return revision === revisionCorpus.value
  }

  async function afficherRecueils(id?: string, valide: () => boolean = () => true): Promise<void> {
    const revision = revisionCorpus.value
    if (vue.value === 'accueil') return
    await entrerOrganisation('recueils')
    if (id && revision === revisionCorpus.value && valide()) await recueilsCorpus.ouvrirRecueil(id)
  }

  async function ouvrirCasAssocie(id: string): Promise<void> {
    await retours.suivreConsultation(async (valide) => {
      if (!corpus.cas.value[id]) {
        infoGlobale.value = 'Ce cas a été supprimé.'
        return false
      }
      return afficherCas(id, valide)
    })
  }

  async function ouvrirOccurrenceRecueilAssociee(recueilId: string, itemId?: string): Promise<void> {
    await retours.suivreConsultation(async (valide) => {
      const recueil = corpus.recueils.value[recueilId]
      if (!recueil) {
        infoGlobale.value = 'Ce recueil a été supprimé.'
        return false
      }
      if (itemId && !recueil.items.some((item) => item.id === itemId)) {
        infoGlobale.value = 'Cette occurrence a été retirée du recueil.'
        return false
      }
      await afficherRecueils(recueilId, valide)
      if (!valide() || vue.value !== 'organiser' || recueilsCorpus.recueilOuvertId.value !== recueilId) return false
      if (!itemId) return true
      await nextTick()
      const cible = [...document.querySelectorAll<HTMLElement>('[data-recueil-item]')]
        .find((element) => element.dataset.recueilItem === itemId)
      if (!cible) {
        infoGlobale.value = 'Le recueil est ouvert, mais cette occurrence n’est plus visible.'
        return true
      }
      cible.scrollIntoView({ block: 'center' })
      cible.focus({ preventScroll: true })
      return true
    })
  }

  const confirmationAjout = ref<{ type: 'cas' | 'recueil'; destinations: Array<{ id: string; nom: string }> } | null>(null)
  const contextesAjout: Partial<Record<'cas' | 'recueil', ContexteTravail>> = {}
  function libererContexteAjout(type: 'cas' | 'recueil'): void {
    contextesAjout[type]?.liberer()
    delete contextesAjout[type]
  }
  function fermerConfirmationAjout(): void {
    const type = confirmationAjout.value?.type
    confirmationAjout.value = null
    if (type) libererContexteAjout(type)
  }

  onScopeDispose(() => { libererContexteAjout('cas'); libererContexteAjout('recueil') })

  async function afficherCasPourAssociation(): Promise<void> {
    if (vue.value !== 'entretien' || !entretienEditable.value || lectureSeule.value) return
    if (!gesteDisponible('definitionsAvecSources')) throw new Error('L’ajout de passages aux cas n’est pas disponible pour ce corpus.')
    fermerConfirmationAjout()
    if (!casCorpus.ajoutCasEnAttente.value) {
      libererContexteAjout('cas')
      contextesAjout.cas = capturerContexte()?.contexte
    }
    confirmationAjout.value = null
    await casCorpus.afficherCasPourAssociation()
  }

  function afficherRecueilsPourAssociation(): void {
    if (vue.value !== 'entretien' || !entretienEditable.value || lectureSeule.value) return
    if (!gesteDisponible('definitionsAvecSources')) throw new Error('L’ajout de passages aux recueils n’est pas disponible pour ce corpus.')
    fermerConfirmationAjout()
    if (!recueilsCorpus.ajoutPassageEnAttente.value && !recueilsCorpus.creationRecueilAssociation.value) {
      libererContexteAjout('recueil')
      contextesAjout.recueil = capturerContexte()?.contexte
    }
    confirmationAjout.value = null
    recueilsCorpus.afficherRecueilsPourAssociation()
  }

  async function retrouverPassageAjout(type: 'cas' | 'recueil'): Promise<void> {
    const contexte = contextesAjout[type]
    await nextTick()
    if (!contexte || contexte.revision !== revisionCorpus.value || vue.value !== 'entretien' || ent.ouvertId.value !== contexte.entretienId) return
    restaurerSelection(contexte)
    ent.editor.value?.commands.focus(undefined, { scrollIntoView: false })
    contexte.restaurerAffichage()
  }

  async function fermerAjoutCas(abandonner = false): Promise<void> {
    if (casCorpus.modificationCas.value) {
      casCorpus.fermerCas()
      return
    }
    if (abandonner) casCorpus.annulerAssociationCas()
    else casCorpus.fermerCas()
    await retrouverPassageAjout('cas')
    if (!casCorpus.ajoutCasEnAttente.value) libererContexteAjout('cas')
  }
  async function fermerAjoutRecueil(abandonner = false): Promise<void> {
    recueilsCorpus.fermerRecueils()
    // Après une simple modification, il n'y a ni passage à retrouver ni tentative à oublier.
    if (recueilsCorpus.modificationRecueil.value) return
    if (abandonner || (!recueilsCorpus.ajoutPassageEnAttente.value && !recueilsCorpus.creationRecueilAssociation.value)) recueilsCorpus.abandonnerAjoutPassage()
    await retrouverPassageAjout('recueil')
    if (!recueilsCorpus.ajoutPassageEnAttente.value && !recueilsCorpus.creationRecueilAssociation.value) libererContexteAjout('recueil')
  }

  async function confirmerAjoutCas(ids: string[], nouveau?: { nom: string; memo: string }): Promise<void> {
    if (!entretienEditable.value || lectureSeule.value) throw new Error('Cet entretien est en lecture seule.')
    const revision = revisionCorpus.value
    const ajoutes = await casCorpus.associerSelectionCas(ids, nouveau)
    if (revision !== revisionCorpus.value) return
    confirmationAjout.value = { type: 'cas', destinations: ajoutes.map((id) => ({ id, nom: corpus.cas.value[id]?.nom ?? id })) }
    await retrouverPassageAjout('cas')
  }

  async function confirmerAjoutRecueil(id: string, avantId: string | null, nouveauNom?: string, commentaire = ''): Promise<void> {
    if (!entretienEditable.value || lectureSeule.value) throw new Error('Cet entretien est en lecture seule.')
    const revision = revisionCorpus.value
    if (nouveauNom !== undefined) id = await recueilsCorpus.creerRecueilPourAssociation(nouveauNom)
    if (revision !== revisionCorpus.value) return
    await recueilsCorpus.ajouterSelectionAuRecueil(id, avantId, commentaire)
    if (revision !== revisionCorpus.value) return
    recueilsCorpus.abandonnerAjoutPassage()
    confirmationAjout.value = { type: 'recueil', destinations: [{ id, nom: corpus.recueils.value[id]?.nom ?? id }] }
    await retrouverPassageAjout('recueil')
  }

  async function ouvrirDestinationAjout(id: string): Promise<void> {
    const confirmation = confirmationAjout.value
    if (!confirmation) return
    const origine = contextesAjout[confirmation.type]
    const ouvert = await retours.suivreConsultation(async (valide) => {
      if (confirmation.type === 'cas') {
        if (!corpus.cas.value[id]) { infoGlobale.value = 'Ce cas a été supprimé.'; return false }
        return afficherCas(id, valide)
      }
      if (!corpus.recueils.value[id]) { infoGlobale.value = 'Ce recueil a été supprimé.'; return false }
      await afficherRecueils(id, valide)
      return vue.value === 'organiser' && recueilsCorpus.recueilOuvertId.value === id
    }, origine ? { libelle: `Revenir au passage de « ${corpus.membership.value[origine.entretienId ?? '']?.titre ?? 'l’entretien'} »`, contexte: origine } : undefined)
    if (ouvert) {
      confirmationAjout.value = null
      if (contextesAjout[confirmation.type] === origine) delete contextesAjout[confirmation.type]
    }
  }

  const listeEntretiens = () =>
    Object.entries(corpus.membership.value).map(([id, ref]) => ({ id, ...ref }))

  /** La navigation dédiée ferme d'abord l'entretien avec le chemin sécurisé.
   *  La vue Corpus applique ensuite sa garde et met le parcours en vue. */
  async function revenirAuCorpusPourParcours(): Promise<boolean> {
    revenirTraitement()
    if (vue.value === 'entretien') {
      try {
        await retourCorpus()
      } catch {
        return false
      }
    }
    return vue.value === 'corpus' && gestionnaireParcours !== null
  }

  async function voirParcours(parcoursId?: import('../../shared/format').ParcoursId): Promise<boolean> {
    await exemples.ouvrirCatalogueParcours(parcoursId)
    return true
  }

  async function retourAccueilParcours(
    parcoursId?: import('../../shared/format').ParcoursId,
  ): Promise<boolean> {
    if (!(await revenirAuCorpusPourParcours()) || !gestionnaireParcours) return false
    return gestionnaireParcours(parcoursId)
  }

  // Le guide n'installe aucun corpus ; il observe le travail actuellement ouvert.
  const guide = useGuide({
    analyse: { sousEspaceAnalyse, synthese: syntheseCorpus, lexico: lexicoCorpus, croisees: analysesCroisees },
    organisation: { sousEspaceOrganisation, cas: corpus.cas, recueils: corpus.recueils, recueilOuvertId: recueilsCorpus.recueilOuvertId,
      sauvegardeCas: casCorpus.etatSauvegardeCas, sauvegardeRecueil: recueilsCorpus.etatSauvegardeRecueil },
    retourParcours: retourAccueilParcours,
    vue,
    membership: corpus.membership,
    entretien: ent.entretien,
    locuteurs: ent.locuteurs,
    meta: ent.meta,
    ouvertId: ent.ouvertId,
    outilDroitVisible: voletDroit.outilDroitVisible,
    outilGaucheVisible: ent.panneauxGauche.visible,
    variables: corpus.variables,
    notes: ent.notes,
    audiosCorpus,
    corpusSelId,
    corpusSelMeta,
    tableaubord: corpus.tableaubord,
    tableauBordOuverts,
    docsCadreOuverts,
    documentsProjet: docsCadre.documentsProjet,
    fermerTableauBord,
    fermerDocsCadre,
  })
  racineSourcesExercice = () => guide.racineSources.value

  /** Navigation typée utilisée par les retours du guidage, sans clic DOM. */
  async function naviguerGuide(destination: DestinationGuide): Promise<boolean> {
    retours.terminerConsultation()
    if (destination.surface === 'tableau-bord') {
      await afficherTableauBord()
      return true
    }
    if (destination.surface === 'docs-cadre') {
      await afficherDocsCadre()
      return true
    }
    if (destination.surface === 'entretien') {
      await ouvrirEntretien(destination.entretienId)
      const onglet = destination.onglet
      if (onglet && ent.ouvertId.value === destination.entretienId) {
        if (onglet in CATALOGUE_ONGLETS) ent.ongletGauche.value = onglet as OngletEntretien
        else voletDroit.choisirOngletDroit(onglet as OutilVolet)
      }
      return true
    }
    if (destination.surface === 'corpus-accueil') {
      return retourAccueilParcours(destination.parcoursId)
    }
    return voirParcours(destination.surface === 'catalogue' ? undefined : destination.parcoursId)
  }

  // --- Menu applicatif : routage des items vers les actions existantes. ---
  // Le main construit le menu et émet ; ICI on route vers les modales et les
  // fonctions d'orchestration, comme si l'utilisateur avait cliqué dans l'UI.
  const modaleNouveauCorpus = ref(false)
  const modaleCorpusDistant = computed({
    get: () => authentificationProposee.value !== null,
    set: (ouvrir: boolean) => { if (ouvrir) void ouvrirAuthentification(); else fermerAuthentification() },
  })
  const exemples = useExemples({
    guide, vue,
    creer: creerNouveauCorpus,
    ouvrir: (dir) => ouvrirRecent({ type: 'local', dir, nom: '' }),
    afficherSynthese: () => { void entrerAnalyse('synthese') },
  })
  raccrocherModeCorpus = async (marqueur, dir) => {
    corpusDemo.value = marqueur !== undefined
    exemples.catalogueParcoursOuvert.value = false
    exemples.explorationExemples.value = false
    exemples.repereAnalyse.value = false
    exemples.demoReinitialisee.value = null
    await guide.raccrocherModeCorpus(marqueur, dir)
  }
  /** Signal consommé par AjoutEntretien.vue (la modale vit dans la vue Corpus). */
  const demandeAjoutEntretien = ref(false)

  /** Amène la vue Corpus et y ouvre la modale « + Ajouter un entretien ». */
  async function ouvrirAjoutEntretien(): Promise<void> {
    if (!ajoutEntretienPossible.value) return
    revenirTraitement()
    if (vue.value === 'entretien') await retourCorpus()
    else if (vue.value === 'accueil' && dossierCourantDir.value) {
      vue.value = 'corpus'
    }
    if (vue.value !== 'corpus') return
    retours.terminerConsultation()
    demandeAjoutEntretien.value = true
  }

  const corrigerPremiereOuverturePossible = computed(() =>
    Object.keys(corpus.membership.value).length > 0 || ajoutEntretienPossible.value,
  )

  /** Aiguillage de première ouverture : corriger un entretien.
   *  Un corpus vide n'offre rien à corriger : on propose d'en importer un. */
  async function corrigerEntretienPremiereOuverture(): Promise<void> {
    if (!corrigerPremiereOuverturePossible.value) return
    premiereOuvertureCorpus.value = false
    if (Object.keys(corpus.membership.value).length === 0) {
      await ouvrirAjoutEntretien()
      return
    }
    revenirTraitement()
  }

  /** Aiguillage de première ouverture : la gestion de projet, où l'app se trouve déjà. */
  function gererProjetPremiereOuverture(): void {
    premiereOuvertureCorpus.value = false
    void entrerPreparation('tableau-bord')
  }

  /** Referme l'aiguillage sans choisir : on reste sur le tableau de bord affiché. */
  function fermerPremiereOuverture(): void {
    premiereOuvertureCorpus.value = false
  }

  const etatMenu = computed<EtatMenuApplication>(() => {
    const travail = vue.value !== 'accueil' && dossierCourantDir.value !== null
    const disponible = travail && !exportCorpusEnCours.value
    // Pendant l'édition d'un entretien, les commandes qui portent sur tout le corpus sont grisées :
    // on revient d'abord au corpus.
    const horsEntretien = vue.value !== 'entretien'
    const corpusDisponible = disponible && horsEntretien
    const nombreEntretiens = Object.keys(corpus.membership.value).length
    const trier = corpusDisponible && !lectureSeule.value && nombreEntretiens > 1
    return {
      travail: disponible,
      naviguer: !exportCorpusEnCours.value && horsEntretien,
      enregistrer: disponible && ent.ouvertId.value !== null
        && (!idDistantCourant.value || (!lectureSeule.value && entretienEditable.value)),
      sauvegarder: corpusDisponible && idDistantCourant.value === null,
      renommer: corpusDisponible && !lectureSeule.value && !ouvertureEnCours.value,
      convertirDistant: corpusDisponible && idDistantCourant.value === null && !ouvertureEnCours.value,
      convertirLocal: corpusDisponible && idDistantCourant.value !== null && !ouvertureEnCours.value,
      exporter: corpusDisponible && nombreEntretiens > 0,
      exporterEntretien: disponible && vue.value === 'entretien' && ent.ouvertId.value !== null,
      ongletsEntretien: disponible && vue.value === 'entretien',
      ajouter: corpusDisponible && ajoutEntretienPossible.value,
      trier,
      trierContenu: trier && gesteDisponible('triContenu')
        && (idDistantCourant.value === null || ent.ouvertId.value === null),
      affichageTexte: disponible && vue.value === 'entretien'
        ? { taille: tailleTexte.value, interligne: interligne.value }
        : null,
    }
  })
  // Une modification des données ne reconstruit pas le menu si ses choix restent identiques.
  watch(() => JSON.stringify(etatMenu.value), () => {
    window.sonal.menu.actualiserEtat(etatMenu.value)
  }, { immediate: true })

  window.sonal.menu.surAction(async (action, modeTri) => {
    if (exportCorpusEnCours.value) return
    const disponibles: Record<string, boolean> = {
      enregistrer: etatMenu.value.enregistrer,
      'ajouter-entretien': etatMenu.value.ajouter,
      'trier-entretiens': etatMenu.value.trier,
      'exporter-corpus': etatMenu.value.exporter,
      'exporter-entretien': etatMenu.value.exporterEntretien,
      'choisir-onglets-entretien': etatMenu.value.ongletsEntretien,
      'agrandir-texte': etatMenu.value.affichageTexte !== null,
      'reduire-texte': etatMenu.value.affichageTexte !== null,
      'interligne-serre': etatMenu.value.affichageTexte !== null,
      'interligne-normal': etatMenu.value.affichageTexte !== null,
      'interligne-aere': etatMenu.value.affichageTexte !== null,
      'affichage-texte-normal': etatMenu.value.affichageTexte !== null,
      'sauvegarde-zip': etatMenu.value.sauvegarder,
      'renommer-corpus': etatMenu.value.renommer,
      'convertir-distant': etatMenu.value.convertirDistant,
      'convertir-local': etatMenu.value.convertirLocal,
      'nouveau-corpus': etatMenu.value.naviguer,
      'ouvrir-corpus': etatMenu.value.naviguer,
      'ouvrir-distant': etatMenu.value.naviguer,
    }
    if (disponibles[action] === false) return
    try {
      switch (action) {
        case 'exporter-entretien':
          ouvrirExport()
          break
        case 'choisir-onglets-entretien':
          ouvrirChoixOnglets()
          break
        case 'agrandir-texte':
          changerTailleTexte(1)
          break
        case 'reduire-texte':
          changerTailleTexte(-1)
          break
        case 'interligne-serre':
          choisirInterligne('serre')
          break
        case 'interligne-normal':
          choisirInterligne('normal')
          break
        case 'interligne-aere':
          choisirInterligne('aere')
          break
        case 'affichage-texte-normal':
          reinitialiserAffichageTexte()
          break
        case 'annuler-frappe':
        case 'retablir-frappe': {
          const editeur = ent.editor.value
          if (vue.value === 'entretien' && editeur?.view.hasFocus()) {
            if (!editeur.isEditable) break
            if (action === 'annuler-frappe') editeur.commands.undo()
            else editeur.commands.redo()
          } else {
            document.execCommand(action === 'annuler-frappe' ? 'undo' : 'redo')
          }
          break
        }
        case 'nouveau-corpus':
        case 'ouvrir-distant': {
          // Ces modales vivent sur l'Accueil : on y revient d'abord si besoin
          // (la navigation ferme proprement l'entretien ouvert).
          if (vue.value !== 'accueil') await allerAccueil()
          if (action === 'nouveau-corpus') modaleNouveauCorpus.value = true
          else modaleCorpusDistant.value = true
          break
        }
        case 'ouvrir-corpus':
          // Dialogue natif + bascule : marche depuis n'importe quelle vue.
          await choisirFichier()
          break
        case 'enregistrer':
          // Hors entretien ouvert, rien à enregistrer (les définitions corpus
          // sont écrites à la volée). Distant : flush + publication immédiate.
          if (!ent.ouvertId.value) break
          if (idDistantCourant.value) {
            if (
              statutSession.value.etat !== 'degrade' &&
              !lectureSeule.value &&
              !ent.verrouAutrui.value
            ) {
              await publierMaintenant()
            }
          } else {
            await ent.viderSauvegarde()
          }
          break
        case 'ajouter-entretien': {
          await ouvrirAjoutEntretien()
          break
        }
        case 'renommer-corpus':
          await ouvrirRenommage()
          break
        case 'convertir-distant':
          await ouvrirConversion('vers-distant')
          break
        case 'convertir-local':
          await ouvrirConversion('vers-local')
          break
        case 'trier-entretiens': {
          const modes: readonly ModeTriEntretiens[] = ['alpha', 'ajout', 'modif', 'longueur']
          if (!modeTri || !modes.includes(modeTri)) throw new Error('Mode de tri inconnu.')
          if (lectureSeule.value || Object.keys(corpus.membership.value).length === 0) break
          if (modeTri === 'modif' || modeTri === 'longueur') {
            verifierTriContenu({
              capacite: gesteDisponible('triContenu'),
              distant: idDistantCourant.value !== null,
              entretienOuvert: ent.ouvertId.value !== null,
            })
            // En local, le tri se fait sur le dossier : vider la sauvegarde suffit.
            if (ent.ouvertId.value) await ent.viderSauvegarde()
          }
          await trierEntretiens(modeTri)
          break
        }
        case 'exporter-corpus': {
          await entrerOrganisation('export')
          break
        }
        case 'sauvegarde-zip': {
          if (idDistantCourant.value) {
            infoGlobale.value =
              "La copie de sauvegarde (ZIP) n'est disponible que pour un corpus local."
            break
          }
          // L'archive doit refléter ce qui est à l'écran.
          // On vide donc d'abord le délai d'autosave de l'entretien ouvert.
          if (ent.ouvertId.value) await ent.viderSauvegarde()
          const archive = await window.sonal.corpus.copieSauvegardeZip()
          if (archive.etat === 'succes') {
            infoGlobale.value = `Copie de sauvegarde créée (${archive.fichiers} fichier(s)) : ${archive.chemin}`
          } else if (archive.etat === 'refus') {
            infoGlobale.value = archive.message
          } else if (archive.etat === 'echec') {
            afficherErreurGlobale(archive.message)
          }
          break
        }
      }
    } catch (erreur) {
      afficherErreurGlobale(erreur, 'L’action du menu a échoué')
    }
  })
  window.sonal.menu.surOuvrirRecent((entree) => {
    if (!etatMenu.value.naviguer) return
    void ouvrirRecent(entree).catch((erreur) =>
      afficherErreurGlobale(erreur, 'L’ouverture du corpus récent a échoué'),
    )
  })

  onMounted(chargerCorpus)

  // Retour PLAT : les templates (App + composants) utilisent des noms nus ;
  // les wrappers d'orchestration (choisirDossier/ouvrirRecent) écrasent les bruts du profil.
  return {
    ...profil,
    ...corpus,
    ...ent,
    ...voletDroit,
    ...recueilsCorpus,
    ...casCorpus,
    ...tableauBordCorpus,
    ...docsCadre,
    ...lexicoCorpus,
    ...syntheseCorpus,
    ...analysesCroisees,
    ...transcriptionAuto,
    audio, // scope audio (objet nommé : les vues déstructurent ses refs)
    audiosCorpus,
    audiosManquants,
    urlWaveform,
    assignerAudioSelection,
    effacerAudioSelection,
    demanderSrt,
    confirmerSrt,
    srtASurEcrire,
    srtMessage,
    reassignerAudioEntretienOuvert,
    associerAudioEntretienOuvert,
    designationAudioId,
    ouvrirDesignationAudio,
    fermerDesignationAudio,
    confirmerDesignationAudio,
    etatAudioOuvert,
    demandeAudios: mediasCorpus.demandeAudios,
    majAudioEntretien,
    rafraichirAudios,
    rapatrierAudioMaintenant,
    lireAudioDistant,
    lireAudioLocal,
    preparationLectureDistante,
    lectureDistanteActive,
    mediaDistantDesigne,
    audioLocalDisponible,
    creerEntretienVideDistant,
    vue,
    vueTraitement,
    sousEspacePreparation,
    sousEspaceAnalyse,
    panneauAnalyseVisible,
    preparationActive,
    analyseActive,
    ongletCorpus,
    panneauCasActif,
    enregistrerNavigationCorpus,
    tableauBordOuverts,
    docsCadreOuverts,
    documentsExemplesOuverts,
    analysesCroiseesOuvertes,
    entrerPreparation: (...args: Parameters<typeof entrerPreparation>) => { retours.terminerConsultation(); return entrerPreparation(...args) },
    entrerAnalyse: (...args: Parameters<typeof entrerAnalyse>) => { retours.terminerConsultation(); return entrerAnalyse(...args) },
    revenirTraitement: () => { retours.terminerConsultation(); revenirTraitement() },
    basculerPanneauAnalyse,
    afficherPanneauAnalyse,
    afficherTableauBord,
    afficherDocsCadre,
    afficherDocumentsExemples,
    fermerTableauBord,
    fermerDocsCadre,
    afficherCas: (id?: string) => { retours.terminerConsultation(); return afficherCas(id) },
    afficherRecueils: (id?: string) => { retours.terminerConsultation(); return afficherRecueils(id) },
    ouvrirCas: (id: string) => { retours.terminerConsultation(); return casCorpus.ouvrirCas(id) },
    ouvrirRecueil: (id: string) => { retours.terminerConsultation(); return recueilsCorpus.ouvrirRecueil(id) },
    afficherRecueilsPourAssociation,
    // Choisir dans la fenêtre ne quitte pas l'entretien : le retour proposé reste valable.
    choisirRecueilDansFenetre: recueilsCorpus.ouvrirRecueil,
    choisirCasDansFenetre: casCorpus.ouvrirCas,
    lireSourcesPassages: sourcesAnalyseCorpus.chargerSourcesAnalyse,
    entrerOrganisation: (...args: Parameters<typeof entrerOrganisation>) => { retours.terminerConsultation(); return entrerOrganisation(...args) },
    afficherCasPourAssociation, confirmerAjoutCas, confirmerAjoutRecueil, fermerAjoutCas, fermerAjoutRecueil,
    confirmationAjout, ouvrirDestinationAjout, fermerConfirmationAjout,
    associationsPassage, etatAssociationsPassage, ouvrirCasAssocie, ouvrirOccurrenceRecueilAssociee,
    revenirContexte: retours.revenirContexte, libelleRetourContexte: retours.libelleRetourContexte,
    enregistrerContextePanneau: contextesPanneaux.enregistrerContextePanneau,
    navigationContexteEnCours: retours.navigationContexteEnCours,
    sousEspaceOrganisation,
    organisationActive,
    panneauRecueilsActif,
    afficherLexico: () => entrerAnalyse('lexico'),
    afficherSynthese: () => entrerAnalyse('synthese'),
    afficherAnalysesCroisees: () => entrerAnalyse('analyses-croisees'),
    themesASupprimer,
    donneesASupprimer,
    corpusSelId,
    corpusSelMeta,
    selectionnerCorpus,
    deselectionnerCorpus,
    appliquerCorpus,
    chargerCorpus,
    choisirDossier,
    creerNouveauCorpus,
    creerCorpusWebDAV,
    ouvrirCorpusNextcloudChoisi,
    creerCorpusNextcloudDans,
    oublierDestinationWebDAV,
    ouvrirRecent,
    ouvrirCorpusWebDAV,
    ouvrirDestinationGitLab,
    enregistrerEtOuvrirGitLab,
    creerEtOuvrirGitLab,
    migrerGitLab,
    reprendreMigrationGitLab,
    idDistantCourant,
    dossierCourantDir,
    revisionCorpus,
    operationsAterminer: operationsInterrompues.operations,
    erreurOperationsAterminer: operationsInterrompues.erreur,
    lectureOperationsAterminer: operationsInterrompues.lecture,
    actualiserOperationsAterminer: operationsInterrompues.actualiser,
    consulterOperationInterrompue,
    demandeSuiviOperation,
    demandeDissociationAnon,
    demandeEditionRegleAnon,
    dernierTirage,
    derniereSynchro,
    tirageEnCours,
    progressionDistant,
    pourcentageProgression,
    actualiserDistant,
    lectureSeule,
    ajoutEntretienPossible,
    fournisseurCourant,
    etatBaseMedia,
    verrousIndisponibles,
    capacites,
    gesteDisponible,
    repriseCorrectionLocuteursPossible,
    repriseImportPossible,
    signalerServeurJoignable,
    tableLigneEditable,
    pseudonymisationLigneEditable,
    metaEditables,
    designationMediaPossible,
    renommagePossible,
    suppressionPossible,
    enLigne,
    badgesVerrous,
    badgeVerrou,
    orphelinsDistants,
    reprendreOrphelin,
    abandonnerOrphelin,
    statutSession,
    publiErreur,
    publierMaintenant,
    lireVersionServeurConflit,
    garderMaVersionConflit,
    prendreVersionServeurConflit,
    migrerDepuisV1,
    retourCorpus: async () => { await retourCorpus(); retours.terminerConsultation() },
    allerAccueil,
    reprendreEditionIci,
    ouvrirEntretien: async (id: string) => { await ouvrirEntretien(id); if (ent.ouvertId.value === id) retours.terminerConsultation() },
    voirParcours,
    naviguerGuide,
    enregistrerNavigationParcours,
    entretienEditable: computed(() => entretienEditable.value && !ent.editionNomsSuspendue.value && !ent.renommageEnCours.value
      && !(ent.ouvertId.value && transcriptionAuto.transcriptionEnCours(ent.ouvertId.value))),
    renommageGlobalDisponible: computed(() => distant.gesteDisponible('renommageLocuteurOuvert') && distant.entretienEditable.value),
    divergenceProposee,
    confirmerFusion,
    jeterDivergence,
    garderMaVersion,
    fermerDivergence,
    ouvrirAuSegment,
    allerSaisieDonnees,
    allerNotes,
    ajouterEntretien,
    exportOuvert,
    ouvrirExport,
    fermerExport,
    exportCorpusEnCours,
    exporterCorpusLot,
    exporterQualcoderLot,
    exporterIramuteqLot,
    preparerRapportCorpus,
    enregistrerRapportCorpus,
    exporter,
    preparerRapport,
    enregistrerRapport,
    renommer,
    trierEntretiens,
    supprimer,
    entretienASupprimer,
    demanderSuppressionEntretien,
    confirmerSuppressionEntretien,
    reprise,
    reprendre,
    demanderSuppressionThemes,
    confirmerSuppressionThemes,
    demanderSuppressionVariables,
    demanderSuppressionModalite,
    confirmerSuppressionDonnees,
    listeEntretiens,
    modaleNouveauCorpus,
    modaleCorpusDistant,
    ouvertureEnCours, choisirFichier,
    migrationProposee, fermerMigration,
    renommagePropose, ouvrirRenommage, fermerRenommage, renommerCorpus,
    conversionProposee, ouvrirConversion, fermerConversion, convertirVersNextcloud, convertirVersGitLab, convertirVersLocal,
    authentificationProposee, ouvrirAuthentification, fermerAuthentification,
    migrationGitLabProposee, ouvrirRepriseMigrationGitLab, fermerMigrationGitLab,
    etatMigration, annulationMigrationDemandee, annulerMigration,
    demandeAjoutEntretien,
    premiereOuvertureCorpus,
    corrigerPremiereOuverturePossible,
    corrigerEntretienPremiereOuverture,
    gererProjetPremiereOuverture,
    fermerPremiereOuverture,
    ...guide,
    ...exemples,
  }
}

export type Sonal = ReturnType<typeof creerSonal>

const CLE: InjectionKey<Sonal> = Symbol('sonal')

/** À appeler UNE fois dans l'App : crée le contexte applicatif et le fournit. */
export function fournirSonal(): Sonal {
  const s = creerSonal()
  provide(CLE, s)
  return s
}
/** Dans un composant de vue : récupère le contexte applicatif partagé. */
export function utiliserSonal(): Sonal {
  const s = inject(CLE)
  if (!s) throw new Error('Contexte « sonal » absent (fournirSonal non appelé).')
  return s
}
