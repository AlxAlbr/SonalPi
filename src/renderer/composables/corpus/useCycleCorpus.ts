import { onScopeDispose, ref, watch, type Ref } from 'vue'
import type {
  CapacitesCorpus,
  EntreeVerrouPublic,
  EtatSessionPublic,
  OuvertureDistante,
} from '../../../shared/distant'
import type { ResultatMigrationGitLab, SourceMigrationGitLab } from '../../../shared/corpus/migrationGitLab'
import type { ResultatOuvertureGitLab } from '../../../shared/gitlab'
import type { DemandeConfigurationBaseMedia, DemandeCreationGitLab, DemandeOuvertureGitLab } from '../../../shared/gitlab'
import type { DemandeCreationWebDAV } from '../../../shared/webdav'
import type {
  BilanConversion,
  DossierMediasNextcloud,
  ResultatConversionGitLab,
  ResultatConversionLocale,
  ResultatConversionNextcloud,
} from '../../../shared/conversionCorpus'
import type {
  CorpusFichier,
  EntreeRecent,
  EntretienRef,
  MarqueurDemo,
  ParamsAnon,
  RegleAnon,
} from '../../../shared/format'
import { paramsAnonDefaut } from '../../../shared/format'
import { squeletteCorpus } from '../../../shared/corpus/squelette'
import type { VueApplication } from '../espaces'
import type { InstallationExemple } from '../../../shared/exemples'
import { normaliserTraitementsLexico } from '../../../shared/lexico/traitements'
import type { TableauBord } from '../../../shared/corpus/tableaubord'
import {
  normaliserTableauBord,
  tableauBordParDefaut,
} from '../../../shared/corpus/tableaubord'
import { afficherErreurGlobale, effacerErreurGlobaleSi, erreurGlobalePour, erreurOuverture, infoGlobale } from '../../erreurs'
import { preparerFermetureEntretien, creerGardeOuverture, MESSAGE_OUVERTURE_EN_COURS } from '../../couturesApplication'
import { avecAttente, avecAttenteOuverture, pendantChoixUtilisateur } from '../../attente'
import { TRAVAIL_GARDE, messageEnvoiArrete, raisonConnue } from '../../messagesDistant'
import type { DemandeOuvertureExterne } from '../../../shared/ouvertureFichier'

interface ProfilCycleCorpus {
  dossierCourantNom: Ref<string>
  recents: Ref<EntreeRecent[]>
  rafraichirRecents: () => Promise<void>
  majDossierCourant: () => Promise<void>
  choisirDossier: () => Promise<{ corpus: CorpusFichier; dir: string } | null>
  ouvrirDossier: (dir: string) => Promise<CorpusFichier>
}

interface ModeleCycleCorpus {
  membership: Ref<Record<string, EntretienRef>>
  recueils: Ref<NonNullable<CorpusFichier['recueils']>>
  cas: Ref<NonNullable<CorpusFichier['cas']>>
  famillesCas: Ref<NonNullable<CorpusFichier['famillesCas']>>
  attributsCas: Ref<NonNullable<CorpusFichier['attributsCas']>>
  tableaubord: Ref<TableauBord | null>
  lexico: Ref<NonNullable<CorpusFichier['lexico']>>
  paramsAnon: Ref<ParamsAnon>
  reglesAnon: Ref<RegleAnon[]>
  majCodebook: (codebook: CorpusFichier['codebook']) => void
  majVariables: (variables: CorpusFichier['variables']) => void
  majCategoriesNote: (categories: CorpusFichier['categoriesNote']) => void
  rafraichirUsages: () => Promise<void>
  perimerScanAnon: () => void
  reinitialiserScanAnon: () => void
  reinitialiserMatrice: () => void
}

interface EntretienCycleCorpus {
  ouvertId: Ref<string | null>
  verrouAutrui: () => boolean
  repriseAutrePoste?: () => boolean
  ouvrir: (id: string, sessionExistante?: boolean) => Promise<boolean>
  reinitialiser: () => void
  viderSauvegarde: () => Promise<void>
  annulerEtAttendreSauvegarde: () => Promise<void>
  positionTexte: () => number | null
  allerAuTexte: (pos: number) => void
}

interface AudioCycleCorpus {
  position: Ref<number>
  largeurVideo: Ref<number>
  estCharge: () => boolean
  charger: (audio: string | null, waveform: string | null) => void
  seek: (position: number) => void
  definirLargeurVideo: (largeur: number | null) => void
}

interface MediasCycleCorpus {
  rafraichirAudios: () => Promise<void>
  rafraichirIntegriteAudios: () => Promise<void>
  regenererOndesManquantes: () => Promise<void>
  majAudioEntretien: (id: string) => Promise<void>
}

interface DistantCycleCorpus {
  idCourant: Ref<string | null>
  /** Note qu'un échange avec le serveur vient de réussir (heure « dernière synchro »). */
  noterSynchro?: () => void
  lectureSeule: Ref<boolean>
  entretienEditable: Ref<boolean>
  statutSession: Ref<EtatSessionPublic>
  activer: (
    id: string,
    verrous: EntreeVerrouPublic[],
    inaccessibles?: { chemin: string; raison: string }[],
    lectureSeuleForcee?: boolean,
    capacites?: CapacitesCorpus,
    fournisseur?: 'webdav' | 'gitlab',
    observationIndisponible?: boolean,
    baseMedia?: 'sans-objet' | 'configuree' | 'non-configuree' | 'secret-indisponible',
  ) => void
  rafraichirOrphelins: () => Promise<void>
  quitter: () => void
  appliquerStatutSession: (statut: EtatSessionPublic) => void
}

interface EffetsCycleCorpus {
  reinitialiserSelection: () => void
  reinitialiserOutilsCorpus: () => void
  deselectionner: () => void
  apresOuvertureEntretien: (id: string) => Promise<void>
  raccrocherModeCorpus: (
    marqueur: MarqueurDemo | undefined,
    dir: string | null,
  ) => Promise<void>
  suspendreNavigationProjet: () => void
  restaurerNavigationProjet: () => Promise<void>
  reactiverNavigationProjet: () => void
}

/** Coordonne les changements de corpus et le cycle de l'entretien ouvert. */
export function useCycleCorpus(deps: {
  vue: Ref<VueApplication>
  profil: ProfilCycleCorpus
  corpus: ModeleCycleCorpus
  entretien: EntretienCycleCorpus
  audio: AudioCycleCorpus
  medias: MediasCycleCorpus
  distant: DistantCycleCorpus
  effets: EffetsCycleCorpus
}) {
  const ouvertureEnCours = ref(false)
  const effectuerOuverture = creerGardeOuverture((occupee) => { ouvertureEnCours.value = occupee })
  const migrationProposee = ref<{ chemin: string } | null>(null)
  const renommagePropose = ref(false)
  const authentificationProposee = ref<'webdav' | 'gitlab' | null>(null)
  const migrationGitLabProposee = ref<{ source?: SourceMigrationGitLab } | null>(null)
  const conversionProposee = ref<'vers-distant' | 'vers-local' | null>(null)
  let terminerModale: (() => void) | null = null
  async function proposerModale(ouvrir: () => void): Promise<void> {
    await pendantChoixUtilisateur(() => new Promise<void>((resolve) => { terminerModale = resolve; ouvrir() }))
  }
  function fermerModales(): void {
    migrationProposee.value = null
    renommagePropose.value = false
    authentificationProposee.value = null
    migrationGitLabProposee.value = null
    conversionProposee.value = null
    terminerModale?.()
    terminerModale = null
  }
  async function ouvrirFichier(chemin: string): Promise<void> {
    const cible = await window.sonal.ouverture.preparer(chemin)
    if (cible.type === 'deja-ouvert') {
      if (deps.vue.value === 'accueil') {
        await deps.profil.rafraichirRecents()
        deps.vue.value = 'corpus'
      }
      return
    }
    if (cible.type === 'apprentissage') return
    if (cible.type === 'migration') {
      await proposerModale(() => { migrationProposee.value = cible })
      return
    }
    if (cible.type === 'distant') {
      const gitlab = cible.fournisseur === 'gitlab'
      const disponible = gitlab
        ? (await window.sonal.gitlab.lister()).find((c) => c.id === cible.id)?.connexionDisponible
        : (await window.sonal.webdav.lister()).find((c) => c.id === cible.id)?.motDePasseDisponible
      if (disponible) {
        if (gitlab) await ouvrirDestinationGitLab(cible.id)
        else await ouvrirCorpusWebDAV(cible.id)
      } else await proposerModale(() => { authentificationProposee.value = gitlab ? 'gitlab' : 'webdav' })
      return
    }
    try {
      await preparerBascule()
      const resultat = await window.sonal.ouverture.finaliser(cible.jeton)
      deps.profil.dossierCourantNom.value = resultat.nom
      await deps.profil.rafraichirRecents()
      await restaurerApresOuverture(async () => {
        deps.distant.quitter()
        await appliquerCorpus(resultat.corpus, resultat.dir)
        deps.vue.value = 'corpus'
      })
      if (cible.manquants.length) infoGlobale.value = `Corpus incomplet : ${cible.manquants.length} entretien(s) référencé(s) absent(s) (${cible.manquants.join(', ')}). Aucun contenu vide n’a été créé.`
    } finally { await window.sonal.ouverture.annuler(cible.jeton) }
  }
  async function choisirFichier(): Promise<void> {
    const chemin = await window.sonal.ouverture.choisir()
    if (chemin) await ouvrirFichier(chemin)
  }
  async function traiterDemande(demande: DemandeOuvertureExterne): Promise<void> {
    if (demande.multiple) infoGlobale.value = 'L’ouverture multiple n’est pas prise en charge. Seul le premier fichier sera traité.'
    try { await ouvrirFichier(demande.chemin) }
    catch (erreur) { if (erreurOuverture(erreur)) afficherErreurGlobale(erreur, 'Ouverture du corpus refusée') }
  }
  const arreterOuvertures = window.sonal.ouverture?.surDemande((demande) => {
    void effectuerOuverture(() => traiterDemande(demande)).catch((erreur) => {
      if (erreur instanceof Error && erreur.message === MESSAGE_OUVERTURE_EN_COURS) infoGlobale.value = erreur.message
      else afficherErreurGlobale(erreur, 'Ouverture du corpus refusée')
    })
  })
  const dossierCourantDir = ref<string | null>(null)
  const identifiantPreferences = ref<string | null>(null)

  // Les corpus locaux n'ont pas d'identifiant propre. Ne pas enregistrer leur chemin dans les préférences.
  async function identifierCorpus(dir?: string): Promise<string | null> {
    if (deps.distant.idCourant.value) return `distant.${deps.distant.idCourant.value}`
    if (!dir || !globalThis.crypto?.subtle) return null
    const empreinte = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dir))
    return Array.from(new Uint8Array(empreinte), octet => octet.toString(16).padStart(2, '0')).join('')
  }
  const revisionCorpus = ref(0)
  const reprise = ref<{
    id: string
    positionAudio: number
    posTexte: number | null
  } | null>(null)

  async function chargerTailleVideo(): Promise<void> {
    const dir = dossierCourantDir.value
    if (!dir) return
    deps.audio.definirLargeurVideo(await window.sonal.media.lireLargeurVideo(dir))
  }

  const arreterMemoireLargeur = watch(deps.audio.largeurVideo, (largeur) => {
    const dir = dossierCourantDir.value
    if (dir && largeur > 0) void window.sonal.media.ecrireLargeurVideo(dir, largeur)
  })

  async function appliquerCorpus(corpus: CorpusFichier, dir?: string): Promise<void> {
    revisionCorpus.value++
    // Le guidage de l'ancien corpus s'arrête avant les relectures asynchrones.
    await deps.effets.raccrocherModeCorpus(undefined, null)
    deps.entretien.reinitialiser()
    deps.audio.charger(null, null)
    if (dir) dossierCourantDir.value = dir
    identifiantPreferences.value = await identifierCorpus(dir)
    deps.audio.largeurVideo.value = 0
    reprise.value = null
    deps.effets.reinitialiserSelection()
    deps.effets.reinitialiserOutilsCorpus()
    deps.corpus.reinitialiserScanAnon()
    deps.corpus.reinitialiserMatrice()
    deps.corpus.membership.value = corpus.membership
    deps.corpus.recueils.value = corpus.recueils ?? {}
    deps.corpus.cas.value = corpus.cas ?? {}
    deps.corpus.famillesCas.value = corpus.famillesCas ?? {}
    deps.corpus.attributsCas.value = corpus.attributsCas ?? {}
    deps.corpus.tableaubord.value = normaliserTableauBord(corpus.tableaubord) ?? tableauBordParDefaut()
    deps.corpus.lexico.value = normaliserTraitementsLexico(corpus.lexico)
    deps.corpus.majCodebook(corpus.codebook)
    deps.corpus.majVariables(corpus.variables)
    deps.corpus.majCategoriesNote(corpus.categoriesNote)
    deps.corpus.paramsAnon.value = { ...paramsAnonDefaut(), ...(corpus.paramsAnon ?? {}) }
    // Les règles doivent être disponibles dans l’entretien même sans avoir ouvert le panneau corpus.
    deps.corpus.reglesAnon.value = structuredClone(Object.values(corpus.reglesAnon ?? {}))
    await deps.corpus.rafraichirUsages()
    await deps.medias.rafraichirAudios()
    await deps.medias.rafraichirIntegriteAudios()
    void deps.medias.regenererOndesManquantes()
    void chargerTailleVideo()
    await deps.effets.raccrocherModeCorpus(corpus.demo, dir ?? null)
  }

  async function chargerCorpus(): Promise<void> {
    deps.vue.value = 'accueil'
    const initiale = await window.sonal.ouverture?.pret()
    const demande = initiale?.demande
    if (demande) {
      if (initiale.demandeRefusee) infoGlobale.value = MESSAGE_OUVERTURE_EN_COURS
      await effectuerOuverture(() => traiterDemande(demande))
      return
    }
    await effectuerOuverture(async () => {
      deps.distant.quitter()
      await deps.profil.rafraichirRecents()
      const premierLocal = deps.profil.recents.value.find((recent) => recent.type === 'local')
      if (premierLocal?.type === 'local') {
        await appliquerCorpus(
          await deps.profil.ouvrirDossier(premierLocal.dir),
          premierLocal.dir,
        )
      }
      deps.vue.value = 'accueil'
    })
  }

  async function preparerBascule(): Promise<void> {
    if (!deps.entretien.ouvertId.value) return
    if (
      deps.distant.idCourant.value &&
      deps.distant.statutSession.value.etat === 'degrade'
    ) {
      await deps.entretien.annulerEtAttendreSauvegarde()
      return
    }
    if (
      !deps.distant.idCourant.value ||
      (!deps.distant.entretienEditable.value && !deps.entretien.verrouAutrui())
    ) {
      await deps.entretien.viderSauvegarde()
    }
  }

  async function restaurerApresOuverture(operation: () => Promise<void>): Promise<void> {
    const ancienRefus = erreurGlobalePour('Ouverture du corpus refusée')
    deps.effets.suspendreNavigationProjet()
    try {
      await operation()
      await deps.effets.restaurerNavigationProjet()
      // Une ouverture réussie rend l'ancien refus caduc, mais pas les nouvelles erreurs.
      if (ancienRefus) effacerErreurGlobaleSi(ancienRefus)
    } catch (erreur) {
      deps.effets.reactiverNavigationProjet()
      throw erreur
    }
  }

  async function choisirDossier(): Promise<void> {
    await preparerBascule()
    const resultat = await deps.profil.choisirDossier()
    if (!resultat) return
    await restaurerApresOuverture(async () => {
      deps.distant.quitter()
      await appliquerCorpus(resultat.corpus, resultat.dir)
      deps.vue.value = 'corpus'
    })
  }

  async function creerNouveauCorpus(dir: string, nom: string, exemple?: InstallationExemple): Promise<void> {
    await preparerBascule()
    const resultat = await window.sonal.corpus.creerNouveau(dir, nom, exemple)
    deps.profil.dossierCourantNom.value = resultat.nom
    await deps.profil.rafraichirRecents()
    await restaurerApresOuverture(async () => {
      deps.distant.quitter()
      await appliquerCorpus(resultat.corpus, resultat.dir)
      deps.vue.value = 'corpus'
    })
  }

  async function ouvrirRecent(entree: EntreeRecent): Promise<void> {
    return avecAttente('Ouverture du corpus…', () => ouvrirRecentSansAttente(entree))
  }

  async function ouvrirRecentSansAttente(entree: EntreeRecent): Promise<void> {
    await preparerBascule()
    if (entree.type === 'distant') {
      if (entree.fournisseur === 'gitlab') await ouvrirDestinationGitLab(entree.id)
      else await ouvrirCorpusWebDAV(entree.id)
      return
    }
    await restaurerApresOuverture(async () => {
      const corpus = await deps.profil.ouvrirDossier(entree.dir)
      deps.distant.quitter()
      await appliquerCorpus(corpus, entree.dir)
      deps.vue.value = 'corpus'
    })
  }

  async function appliquerOuvertureDistante(
    resultat: OuvertureDistante,
    consultationSeule = false,
  ): Promise<void> {
    await restaurerApresOuverture(async () => {
      deps.distant.activer(
        resultat.distant.id,
        resultat.verrous,
        resultat.inaccessibles,
        consultationSeule,
        resultat.capacites,
        resultat.distant.fournisseur,
        resultat.verrousIndisponibles,
        resultat.distant.fournisseur === 'gitlab'
          ? resultat.distant.baseMedia === null
            ? 'non-configuree'
            : resultat.distant.baseMedia.secretDisponible
              ? 'configuree'
              : 'secret-indisponible'
          : 'sans-objet',
      )
      deps.profil.dossierCourantNom.value = resultat.nom
      await appliquerCorpus(resultat.corpus, resultat.dir)
      if (!consultationSeule) await deps.distant.rafraichirOrphelins()
      deps.vue.value = 'corpus'
    })
  }

  async function ouvrirCorpusWebDAV(id: string, motDePasse?: string): Promise<void> {
    await avecAttenteOuverture(async () => {
      await preparerBascule()
      await appliquerOuvertureDistante(
        await window.sonal.webdav.ouvrir(id, motDePasse),
      )
      // Le corpus rejoint les récents à l'ouverture : la liste de l'accueil doit le montrer au retour.
      await deps.profil.rafraichirRecents()
    })
  }

  /** Bilan court affiché une fois la copie ouverte. */
  function annoncerConversion(bilan: BilanConversion, destination: string): void {
    const audios = bilan.audios > 0 ? `, ${bilan.audios} audio(s)` : ''
    const documents = bilan.documents > 0 ? `, ${bilan.documents} document(s) du projet` : ''
    const manquants = bilan.audiosNonCopies.length > 0
      ? ` L’audio n’a pas pu être copié pour : ${bilan.audiosNonCopies.map((titre) => `« ${titre} »`).join(', ')}. Vous pourrez l’associer depuis l’entretien.`
      : ''
    const sansDocuments = bilan.documentsNonCopies > 0
      ? ` Les documents du projet (${bilan.documentsNonCopies}) ne sont pas copiés : un corpus GitLab ne les gère pas encore.`
      : ''
    infoGlobale.value = `Le corpus a été copié ${destination} (${bilan.entretiens} entretien(s)${audios}${documents}). Le corpus d’origine reste inchangé dans vos corpus récents.${manquants}${sansDocuments}`
  }

  /** Copie le corpus local ouvert sur Nextcloud, puis ouvre la copie. */
  async function convertirVersNextcloud(
    sessionId: string,
    cheminParent: string,
    nomCorpus: string,
  ): Promise<ResultatConversionNextcloud> {
    await preparerBascule()
    const resultat = await window.sonal.conversion.versNextcloud(sessionId, cheminParent, nomCorpus)
    if (resultat.ok) {
      await ouvrirCorpusWebDAV(resultat.compte.id)
      annoncerConversion(resultat.bilan, 'sur Nextcloud')
    }
    return resultat
  }

  /** Copie le corpus local ouvert dans un projet GitLab vierge ; la copie est ouverte par le même appel. */
  async function convertirVersGitLab(
    demande: DemandeOuvertureGitLab,
    nomCorpus: string,
    dossierMedias: DossierMediasNextcloud | null,
  ): Promise<ResultatConversionGitLab> {
    await preparerBascule()
    const resultat = await window.sonal.conversion.versGitLab(demande, nomCorpus, dossierMedias)
    if (resultat.ok) {
      await appliquerOuvertureDistante(resultat.ouverture)
      await deps.profil.rafraichirRecents()
      annoncerConversion(resultat.bilan, 'sur GitLab')
    }
    return resultat
  }

  /** Copie le corpus en ligne ouvert sur le poste, puis ouvre la copie. */
  async function convertirVersLocal(dossierParent: string, nomCorpus: string): Promise<ResultatConversionLocale> {
    await preparerBascule()
    const resultat = await window.sonal.conversion.versLocal(dossierParent, nomCorpus)
    if (resultat.ok) {
      await restaurerApresOuverture(async () => {
        const corpus = await deps.profil.ouvrirDossier(resultat.dir)
        deps.distant.quitter()
        await appliquerCorpus(corpus, resultat.dir)
        deps.vue.value = 'corpus'
      })
      annoncerConversion(resultat.bilan, 'sur ce poste')
    }
    return resultat
  }

  async function proposerPassageGitLab(source?: SourceMigrationGitLab): Promise<void> {
    const ouvrir = () => {
      authentificationProposee.value = null
      migrationGitLabProposee.value = { source }
    }
    if (terminerModale) ouvrir()
    else await proposerModale(ouvrir)
  }

  async function appliquerResultatGitLab(resultat: ResultatOuvertureGitLab): Promise<boolean> {
    if ('distant' in resultat) {
      await appliquerOuvertureDistante(resultat)
      return true
    }
    await proposerPassageGitLab(resultat.source)
    return false
  }

  async function ouvrirDestinationGitLab(id: string): Promise<boolean> {
    return avecAttenteOuverture(async () => {
      await preparerBascule()
      return appliquerResultatGitLab(await window.sonal.gitlab.ouvrir(id))
    })
  }

  async function enregistrerEtOuvrirGitLab(demande: DemandeOuvertureGitLab): Promise<boolean> {
    return avecAttenteOuverture(async () => {
      await preparerBascule()
      return appliquerResultatGitLab(await window.sonal.gitlab.enregistrerEtOuvrir(demande))
    })
  }

  async function creerEtOuvrirGitLab(
    demande: DemandeCreationGitLab,
  ): Promise<void> {
    await preparerBascule()
    await appliquerOuvertureDistante(
      await window.sonal.gitlab.creerEtOuvrir(demande),
    )
  }

  async function appliquerMigrationGitLab(operation: () => Promise<ResultatMigrationGitLab>): Promise<ResultatMigrationGitLab> {
    await preparerBascule()
    const resultat = await operation()
    if (resultat.etat === 'terminee') {
      await appliquerOuvertureDistante(resultat.ouverture)
      await deps.profil.rafraichirRecents()
    }
    return resultat
  }

  const migrerGitLab = (bilanId: string, confirmee: boolean) => appliquerMigrationGitLab(() => window.sonal.migrer.gitlab.executer(bilanId, confirmee))
  const reprendreMigrationGitLab = (id: string, confirmee: boolean, baseMedia?: DemandeConfigurationBaseMedia) => appliquerMigrationGitLab(() => window.sonal.migrer.gitlab.reprendre(id, confirmee, baseMedia))

  async function creerCorpusWebDAV(params: DemandeCreationWebDAV) {
    const resultat = await window.sonal.webdav.creer(params)
    if (!resultat.ok) throw new Error(resultat.note)
    await deps.profil.rafraichirRecents()
    await ouvrirCorpusWebDAV(resultat.compte.id)
    return resultat.compte
  }

  /** Ouvre le corpus déjà présent dans un dossier Nextcloud choisi après connexion. */
  async function ouvrirCorpusNextcloudChoisi(sessionId: string, chemin: string) {
    const resultat = await window.sonal.webdav.choisirCorpus(sessionId, chemin)
    if (!resultat.ok) throw new Error(resultat.note)
    await ouvrirCorpusWebDAV(resultat.compte.id)
    return resultat.compte
  }

  /** Crée un corpus dans un nouveau dossier Nextcloud, puis l'ouvre. */
  async function creerCorpusNextcloudDans(sessionId: string, cheminParent: string, nomCorpus: string) {
    const resultat = await window.sonal.webdav.creerCorpusDans(sessionId, cheminParent, nomCorpus)
    if (!resultat.ok) throw new Error(resultat.note)
    await ouvrirCorpusWebDAV(resultat.compte.id)
    return resultat.compte
  }

  async function oublierDestinationWebDAV(id: string) {
    await fermerEntretien()
    return window.sonal.webdav.oublier(id)
  }

  async function rafraichirCorpusSansFermer(): Promise<void> {
    const charge = await window.sonal.corpus.ouvrir()
    await deps.profil.majDossierCourant()
    deps.corpus.membership.value = charge.membership
    deps.corpus.recueils.value = charge.recueils ?? {}
    deps.corpus.cas.value = charge.cas ?? {}
    deps.corpus.famillesCas.value = charge.famillesCas ?? {}
    deps.corpus.attributsCas.value = charge.attributsCas ?? {}
    deps.corpus.tableaubord.value = normaliserTableauBord(charge.tableaubord) ?? tableauBordParDefaut()
    deps.corpus.lexico.value = normaliserTraitementsLexico(charge.lexico)
    deps.corpus.majCodebook(charge.codebook)
    deps.corpus.majVariables(charge.variables)
    deps.corpus.majCategoriesNote(charge.categoriesNote)
    deps.corpus.paramsAnon.value = { ...paramsAnonDefaut(), ...(charge.paramsAnon ?? {}) }
    // Actualise aussi les règles utilisées par l’entretien resté ouvert.
    deps.corpus.reglesAnon.value = structuredClone(Object.values(charge.reglesAnon ?? {}))
    deps.corpus.perimerScanAnon()
    await deps.corpus.rafraichirUsages()
    await deps.medias.rafraichirAudios()
  }

  let derniereErreurSortie: string | null = null
  async function fermerEntretienPourNavigation(): Promise<void> {
    try {
      await avecAttente('Enregistrement et fermeture de l’entretien…', fermerEntretien)
      if (derniereErreurSortie) effacerErreurGlobaleSi(derniereErreurSortie)
      derniereErreurSortie = null
    } catch (erreur) {
      derniereErreurSortie = afficherErreurGlobale(
        erreur,
        'Vous restez dans l’entretien, car sa fermeture a échoué',
      )
      throw erreur
    }
  }

  async function retourCorpus(): Promise<void> {
    await fermerEntretienPourNavigation()
    if (deps.distant.idCourant.value) {
      void window.sonal.distant.noterEntretienOuvert(null)
    }
    deps.vue.value = 'corpus'
  }

  async function allerAccueil(): Promise<void> {
    await fermerEntretienPourNavigation()
    if (deps.distant.idCourant.value) {
      void window.sonal.distant.noterEntretienOuvert(null)
    }
    deps.vue.value = 'accueil'
  }

  async function ouvrirEntretien(id: string): Promise<void> {
    await avecAttente('Ouverture de l’entretien…', () => ouvrirEntretienSansAttente(id))
  }

  async function ouvrirEntretienSansAttente(id: string): Promise<void> {
    if (!(await deps.entretien.ouvrir(id))) return
    // Un verrou laissé par une session interrompue de ce poste doit proposer la reprise, pas la lecture seule.
    if (deps.distant.idCourant.value && deps.entretien.verrouAutrui() && !deps.entretien.repriseAutrePoste?.()) {
      await deps.distant.rafraichirOrphelins().catch(() => {})
    }
    if (deps.distant.idCourant.value) {
      void window.sonal.distant.noterEntretienOuvert(id)
    }
    await deps.effets.apresOuvertureEntretien(id)
    await deps.medias.majAudioEntretien(id)
    deps.vue.value = 'entretien'
  }

  async function fermerEntretien(): Promise<void> {
    const id = deps.entretien.ouvertId.value
    if (!id) return
    const sessionDegradee =
      deps.distant.idCourant.value !== null &&
      deps.distant.statutSession.value.etat === 'degrade'
    await preparerFermetureEntretien({
      distant: deps.distant.idCourant.value !== null,
      degrade: sessionDegradee,
      lectureSeule: !deps.distant.entretienEditable.value,
      verrouAutrui: deps.entretien.verrouAutrui(),
      annulerSauvegarde: deps.entretien.annulerEtAttendreSauvegarde,
      viderSauvegarde: deps.entretien.viderSauvegarde,
    })
    const resultat = await window.sonal.corpus.fermerEntretien(id)
    if (!resultat.fermee) {
      if (resultat.message === 'conflit-distant') {
        throw new Error('Avant de fermer, choisissez quelle version garder dans le bandeau jaune en haut de l’entretien.')
      }
      if (raisonConnue(resultat.message)) throw new Error(messageEnvoiArrete(resultat.message))
      throw new Error(`L’entretien n’a pas pu être fermé. ${TRAVAIL_GARDE}${resultat.message ? ` Détail : ${resultat.message}` : ''}`)
    }
    if (deps.distant.idCourant.value) {
      deps.distant.appliquerStatutSession({ etat: 'aucune' })
      deps.distant.noterSynchro?.()
    }
    reprise.value = {
      id,
      positionAudio: deps.audio.position.value,
      posTexte: deps.entretien.positionTexte(),
    }
    deps.entretien.reinitialiser()
    deps.audio.charger(null, null)
  }

  async function reprendre(): Promise<void> {
    const point = reprise.value
    if (!point || !deps.corpus.membership.value[point.id]) return
    await ouvrirEntretien(point.id)
    if (point.posTexte != null) deps.entretien.allerAuTexte(point.posTexte)
    if (deps.audio.estCharge() && point.positionAudio > 0) {
      deps.audio.seek(point.positionAudio)
    }
  }

  function nettoyerMiroirChange(): void {
    reprise.value = null
    deps.effets.deselectionner()
  }

  let basculeEnCours = false
  const arreterSuppressionCourant = window.sonal.corpus.surSuppressionCourant(
    async (suivant) => {
      if (basculeEnCours) return
      basculeEnCours = true
      try {
        deps.distant.quitter()
        if (suivant) {
          await appliquerCorpus(suivant.corpus, suivant.dir)
          await deps.profil.majDossierCourant()
          infoGlobale.value =
            'Le dossier du corpus courant a été supprimé sur disque — ' +
            `le corpus « ${suivant.nom} » devient le corpus courant.`
        } else {
          await appliquerCorpus(squeletteCorpus())
          dossierCourantDir.value = null
          deps.profil.dossierCourantNom.value = ''
          infoGlobale.value =
            "Le dossier du corpus courant a été supprimé sur disque ; aucun autre corpus récent n'existe."
        }
        deps.vue.value = 'accueil'
      } finally {
        basculeEnCours = false
      }
    },
  )

  onScopeDispose(() => {
    arreterMemoireLargeur()
    arreterSuppressionCourant()
    arreterOuvertures?.()
  })

  return {
    dossierCourantDir,
    identifiantPreferences,
    revisionCorpus,
    reprise,
    appliquerCorpus,
    chargerCorpus,
    preparerBascule,
    ouvertureEnCours,
    migrationProposee,
    renommagePropose,
    authentificationProposee,
    migrationGitLabProposee,
    fermerMigration: fermerModales,
    fermerRenommage: fermerModales,
    fermerAuthentification: fermerModales,
    fermerMigrationGitLab: fermerModales,
    ouvrirAuthentification: (fournisseur: 'webdav' | 'gitlab' = 'webdav') => effectuerOuverture(() => proposerModale(() => { authentificationProposee.value = fournisseur })),
    choisirFichier: () => effectuerOuverture(choisirFichier),
    choisirDossier: () => effectuerOuverture(choisirDossier),
    creerNouveauCorpus: (...args: Parameters<typeof creerNouveauCorpus>) => effectuerOuverture(() => creerNouveauCorpus(...args)),
    ouvrirRecent: (entree: EntreeRecent) => effectuerOuverture(() => ouvrirRecent(entree)),
    ouvrirRenommage: () => effectuerOuverture(() => proposerModale(() => { renommagePropose.value = true })),
    conversionProposee,
    ouvrirConversion: (sens: 'vers-distant' | 'vers-local') =>
      effectuerOuverture(() => proposerModale(() => { conversionProposee.value = sens })),
    fermerConversion: fermerModales,
    convertirVersNextcloud,
    convertirVersGitLab,
    convertirVersLocal,
    ouvrirRepriseMigrationGitLab: () => proposerPassageGitLab(),
    renommerCorpus: async (nom: string) => {
      await window.sonal.corpus.renommer(nom)
      await rafraichirCorpusSansFermer()
      await deps.profil.rafraichirRecents()
    },
    restaurerApresOuverture,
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
  }
}
