import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import type {
  CapacitesCorpus,
  EntreeVerrouPublic,
  EtatSessionPublic,
  EtatVerrouPublic,
  OrphelinDistant,
  ProgressionMiroir,
  ProgressionTransfert,
} from '../../../shared/distant'
import { appliquerStatutSession as appliquerStatutSessionApplication } from '../../couturesApplication'
import { estRefusApplication, nettoyerMessage } from '../../erreurs'
import { TRAVAIL_GARDE, messageEnvoiArrete } from '../../messagesDistant'
import { tirageAutomatiqueSuspendu } from '../../tirageAutomatique'
import { annoncerFermeture, progressionOuverture } from '../../attente'
import type { EntretienFichier } from '../../../shared/format'
import type { VueApplication } from '../espaces'

/** Un corpus local sait tout faire : c'est la référence des capacités. */
const TOUTES_CAPACITES: CapacitesCorpus = {
  definitions: true,
  definitionsAvecSources: true,
  triContenu: true,
  ajoutEntretien: true,
  editionEntretien: true,
  suppressionEntretien: true,
  renommageEntretien: true,
  metadonneesEntretien: true,
  tableDonnees: true,
  pseudonymisationEntretiens: true,
  pseudonymisationGlobale: true,
  dissociationGlobale: true,
  suppressionAnonGlobale: true,
  ajoutVarianteAnon: true,
  retraitVarianteAnon: true,
  retraitAliasAnon: true,
  transfertThemes: true,
  divisionThemes: true,
  fusionThemes: true,
  suppressionSourceThemes: true,
  notes: true,
  correctionsLocuteurs: true,
  renommageLocuteurOuvert: true,
  nommageLocuteurs: true,
  annulationJournal: true,
  designationMedia: true,
  televersementMedia: false,
  docsCadre: true,
}

interface EffetsDistantCorpus {
  annulerPreparation?: () => Promise<void>
  actualisationBloqueeParSuivi?: () => boolean | Promise<boolean>
  rafraichirCorpusSansFermer: () => Promise<void>
  nettoyerMiroirChange: () => void
  detecterDivergencesAnon: () => void
  majAudiosInaccessibles: (liste: { chemin: string; raison: string }[]) => void
  reinitialiserDivergence: () => void
  rendreEditeurEditable: (editable: boolean) => void
}

interface EntretienDistantCorpus {
  ouvertId: Ref<string | null>
  verrouAutrui: () => boolean
  sauver: () => Promise<void>
  viderSauvegarde: () => Promise<void>
  preserverEtAnnulerSauvegarde: () => Promise<boolean>
  annulerEtAttendreSauvegarde: () => Promise<void>
  correctionLocuteursEnCours?: () => boolean
  /** Affiche une autre version de l'entretien ouvert, sans l'enregistrer. */
  afficherVersion?: (version: EntretienFichier) => Promise<void>
}

/** Le tri par contenu se calcule sur les versions publiées de tous les
 *  entretiens : il demande donc un corpus calme. Sur un corpus distant, un
 *  entretien ouvert n'est jamais publié en silence pour le faire passer. */
export function verifierTriContenu(options: {
  capacite: boolean
  distant: boolean
  entretienOuvert: boolean
}): void {
  if (!options.capacite) {
    throw new Error('Le tri par contenu n’est pas disponible sur ce corpus.')
  }
  if (options.distant && options.entretienOuvert) {
    throw new Error(
      'Le tri par contenu demande la fermeture de tous les entretiens : '
      + 'fermez celui qui est ouvert, puis relancez le tri.',
    )
  }
}

/** Gère l'état, les tirages et les sessions d'un corpus distant. */
export function useDistantCorpus(deps: {
  vue: Ref<VueApplication>
  entretien: EntretienDistantCorpus
  effets: EffetsDistantCorpus
}) {
  const idDistantCourant = ref<string | null>(null)
  const dernierTirage = ref<string | null>(null)
  /** Heure affichée « dernière synchro » : dernière mise à jour depuis le serveur ou dernier envoi réussi. */
  const derniereSynchro = ref<string | null>(null)
  function noterSynchro(date = new Date().toISOString()): void {
    if (!derniereSynchro.value || date > derniereSynchro.value) derniereSynchro.value = date
  }
  const tirageEnCours = ref(false)
  const progressionDistant = ref<ProgressionTransfert | ProgressionMiroir | null>(null)
  const enLigne = ref(true)
  const consultationSeule = ref(false)
  const fournisseurCourant = ref<'webdav' | 'gitlab' | null>(null)
  const etatBaseMedia = ref<'sans-objet' | 'configuree' | 'non-configuree' | 'secret-indisponible'>('sans-objet')
  const badgesVerrous = ref<Record<string, EtatVerrouPublic>>({})
  /** L'observation des détenteurs a échoué : aucun badge n'est fiable, et
   *  l'absence de badge ne prouve rien. Ne décide jamais d'une écriture. */
  const verrousIndisponibles = ref(false)
  const orphelinsDistants = ref<OrphelinDistant[]>([])
  const statutSession = ref<EtatSessionPublic>({ etat: 'aucune' })
  const publiErreur = ref<string | null>(null)

  const pourcentageProgression = computed(() => {
    const progression = progressionDistant.value
    if (!progression || progression.sens === 'entretiens' || !progression.total) return null
    return Math.min(100, Math.round((progression.octets / progression.total) * 100))
  })

  /** Ce que le fournisseur courant sait faire, reçu du main à l'ouverture.
   *  Il ne décide d'aucun accès : l'hors ligne et la consultation seule
   *  s'appliquent au-dessus, la session d'un entretien en plus. */
  const capacites = ref<CapacitesCorpus>(TOUTES_CAPACITES)

  /** Blocage d'ordre général : réseau et mode consultation. */
  const indisponible = computed(
    () => !enLigne.value || consultationSeule.value,
  )

  const lectureSeule = computed(
    () => idDistantCourant.value !== null && (indisponible.value || !capacites.value.definitions),
  )

  const ajoutEntretienPossible = computed(
    () =>
      idDistantCourant.value === null ||
      (!indisponible.value && capacites.value.ajoutEntretien),
  )

  const entretienEditable = computed(
    () =>
      enLigne.value &&
      !consultationSeule.value &&
      !deps.entretien.verrouAutrui() &&
      statutSession.value.etat !== 'degrade',
  )

  function absorberVerrous(entrees: EntreeVerrouPublic[]): void {
    const suivant: Record<string, EtatVerrouPublic> = {}
    for (const entree of entrees) {
      if (!entree.contenu) continue
      let correspondance = /^verrous\/(.+)\.lock\.json$/.exec(entree.chemin)
      if (!correspondance) {
        correspondance = /^entretiens\/(.+)\.json$/.exec(entree.chemin)
      }
      if (correspondance) suivant[correspondance[1]] = entree.contenu
    }
    badgesVerrous.value = suivant
  }

  function badgeVerrou(id: string): EtatVerrouPublic | null {
    return badgesVerrous.value[id] ?? null
  }

  function activerDistant(
    id: string,
    verrous: EntreeVerrouPublic[],
    inaccessibles: { chemin: string; raison: string }[] = [],
    lectureSeuleForcee = false,
    capacitesCourant: CapacitesCorpus = TOUTES_CAPACITES,
    fournisseur: 'webdav' | 'gitlab' = 'webdav',
    observationIndisponible = false,
    baseMedia: 'sans-objet' | 'configuree' | 'non-configuree' | 'secret-indisponible' = 'sans-objet',
  ): void {
    idDistantCourant.value = id
    enLigne.value = true
    consultationSeule.value = lectureSeuleForcee
    capacites.value = capacitesCourant
    fournisseurCourant.value = fournisseur
    etatBaseMedia.value = baseMedia
    dernierTirage.value = new Date().toISOString()
    derniereSynchro.value = dernierTirage.value
    if (fournisseur === 'webdav') reprogrammerTirage()
    verrousIndisponibles.value = observationIndisponible
    absorberVerrous(verrous)
    deps.effets.majAudiosInaccessibles(inaccessibles)
  }

  async function rafraichirOrphelins(): Promise<void> {
    orphelinsDistants.value = (await window.sonal.distant.orphelins()) ?? []
  }

  function quitterDistant(): void {
    idDistantCourant.value = null
    dernierTirage.value = null
    derniereSynchro.value = null
    badgesVerrous.value = {}
    verrousIndisponibles.value = false
    orphelinsDistants.value = []
    statutSession.value = { etat: 'aucune' }
    publiErreur.value = null
    deps.effets.reinitialiserDivergence()
    enLigne.value = true
    consultationSeule.value = false
    capacites.value = TOUTES_CAPACITES
    fournisseurCourant.value = null
    etatBaseMedia.value = 'sans-objet'
  }

  /** Un geste est proposé quand le fournisseur le sait faire et qu'on est en
   *  ligne. L'observation des détenteurs n'entre pas ici : un badge manquant ne
   *  prouve aucune absence d'exclusion, et c'est le bail qui refuse. */
  function gesteDisponible(capacite: keyof CapacitesCorpus): boolean {
    return idDistantCourant.value === null ||
      (!indisponible.value && capacites.value[capacite])
  }

  function repriseCorrectionLocuteursPossible(): boolean {
    return !!idDistantCourant.value && !consultationSeule.value && capacites.value.correctionsLocuteurs
  }

  /** La reprise d'un import interrompu reste proposée hors ligne : c'est elle qui
   *  vérifie le serveur, sans permettre de lancer un nouvel import. */
  function repriseImportPossible(): boolean {
    return !!idDistantCourant.value && !consultationSeule.value && capacites.value.definitions
  }

  /** Une écriture vient d'aboutir sur le serveur : il est donc joignable. */
  function signalerServeurJoignable(): void {
    if (idDistantCourant.value) enLigne.value = true
  }

  function tableLigneEditable(id: string): boolean {
    return gesteDisponible('tableDonnees') && !badgeVerrou(id)
  }

  function pseudonymisationLigneEditable(id: string): boolean {
    return gesteDisponible('pseudonymisationEntretiens') && !badgeVerrou(id)
  }

  function metaEditables(id: string): boolean {
    return gesteDisponible('metadonneesEntretien') && !badgeVerrou(id)
  }

  function designationMediaPossible(id: string): boolean {
    return gesteDisponible('designationMedia') && !badgeVerrou(id)
  }

  function renommagePossible(id: string): boolean {
    return gesteDisponible('renommageEntretien') && !badgeVerrou(id)
  }

  function suppressionPossible(id: string): boolean {
    return gesteDisponible('suppressionEntretien') && !badgeVerrou(id)
  }

  async function actualiserDistant(silencieux = false): Promise<boolean> {
    if (!idDistantCourant.value || tirageEnCours.value || (silencieux && (tirageAutomatiqueSuspendu.value || deps.entretien.correctionLocuteursEnCours?.()))) return false
    tirageEnCours.value = true
    let bloquee: boolean
    try { bloquee = (await deps.effets.actualisationBloqueeParSuivi?.()) === true }
    catch { bloquee = true }
    if (bloquee) {
      tirageEnCours.value = false
      if (!silencieux) throw new Error('Une modification reste à terminer. Consultez le suivi en haut de la fenêtre avant d’actualiser le corpus.')
      return false
    }
    try {
      const tirage = await window.sonal.distant.tirer()
      if (!tirage) {
        idDistantCourant.value = null
        return false
      }
      enLigne.value = true
      verrousIndisponibles.value = tirage.verrousIndisponibles === true
      absorberVerrous(tirage.verrous)
      deps.effets.majAudiosInaccessibles(tirage.inaccessibles ?? [])
      if (tirage.telecharges.includes('corpus.crp') && deps.entretien.ouvertId.value) {
        deps.effets.detecterDivergencesAnon()
      }
      if (tirage.telecharges.length > 0 || tirage.corbeille.length > 0) {
        if (!deps.entretien.ouvertId.value) deps.effets.nettoyerMiroirChange()
        await deps.effets.rafraichirCorpusSansFermer()
      }
      dernierTirage.value = tirage.date
      noterSynchro(tirage.date)
      if (fournisseurCourant.value === 'webdav') reprogrammerTirage()
      return true
    } catch (erreur) {
      // Un tirage refusé le temps qu'une autre opération se termine ne signifie pas que le serveur est injoignable.
      if (!estRefusApplication(erreur)) enLigne.value = false
      if (!silencieux) throw erreur
      return false
    } finally {
      tirageEnCours.value = false
      progressionDistant.value = null
    }
  }

  async function reprendreOrphelin(
    cheminVerrou: string,
  ): Promise<{ ok: boolean; raison?: string }> {
    const resultat = await window.sonal.distant.reprendreOrphelin(cheminVerrou)
    orphelinsDistants.value = orphelinsDistants.value.filter(
      (orphelin) => orphelin.cheminVerrou !== cheminVerrou,
    )
    if (resultat.ok) await actualiserDistant(true)
    return resultat
  }

  async function abandonnerOrphelin(cheminVerrou: string): Promise<void> {
    await window.sonal.distant.abandonnerOrphelin(cheminVerrou)
    orphelinsDistants.value = orphelinsDistants.value.filter(
      (orphelin) => orphelin.cheminVerrou !== cheminVerrou,
    )
    await actualiserDistant(true)
  }

  function appliquerStatutSession(statut: EtatSessionPublic): void {
    appliquerStatutSessionApplication(statutSession.value, statut, {
      definirStatut: (nouveauStatut) => {
        statutSession.value = nouveauStatut
      },
      rendreEditeurNonModifiable: () => deps.effets.rendreEditeurEditable(false),
      preserverEtAnnulerSauvegarde: async () => {
        try {
          const preserve = await deps.entretien.preserverEtAnnulerSauvegarde()
          if (!preserve) {
            publiErreur.value =
              'La dernière modification n’a pas pu être enregistrée sur ce poste. Gardez cette fenêtre ouverte pour ne pas la perdre.'
          }
        } catch {
          publiErreur.value =
            'La dernière modification n’a pas pu être enregistrée sur ce poste. Gardez cette fenêtre ouverte pour ne pas la perdre.'
        }
      },
    })
  }

  async function rafraichirStatutSession(): Promise<void> {
    const id = deps.entretien.ouvertId.value
    if (!id || !idDistantCourant.value) {
      appliquerStatutSession({ etat: 'aucune' })
      return
    }
    try {
      appliquerStatutSession(await window.sonal.corpus.etatSession(id))
    } catch {
      // Le main n'a plus de corpus distant : le dernier statut reste affiché.
    }
  }

  /* Entretien modifié en ligne pendant son ouverture : l'envoi attend le choix de l'utilisateur. */

  /** Version du serveur, pour la comparer à celle affichée. */
  async function lireVersionServeurConflit(): Promise<EntretienFichier | null> {
    const id = deps.entretien.ouvertId.value
    return id ? await window.sonal.corpus.versionServeurConflit(id) : null
  }

  /** La version affichée remplace celle modifiée ailleurs. */
  async function garderMaVersionConflit(): Promise<void> {
    const id = deps.entretien.ouvertId.value
    if (!id) return
    await deps.entretien.viderSauvegarde()
    const resultat = await window.sonal.corpus.garderMaVersion(id)
    if (resultat.ok) noterSynchro()
    else publiErreur.value = messageEnvoiArrete(resultat.raison)
    await rafraichirStatutSession()
  }

  /** La version du serveur remplace celle affichée ; les modifications de ce poste depuis l'ouverture sont abandonnées. */
  async function prendreVersionServeurConflit(): Promise<void> {
    const id = deps.entretien.ouvertId.value
    if (!id) return
    await deps.entretien.annulerEtAttendreSauvegarde()
    const version = await window.sonal.corpus.prendreVersionServeur(id)
    await deps.entretien.afficherVersion?.(version)
    noterSynchro()
    await rafraichirStatutSession()
  }

  async function publierMaintenant(): Promise<boolean> {
    const id = deps.entretien.ouvertId.value
    if (!id || !idDistantCourant.value) return true
    await deps.entretien.sauver()
    publiErreur.value = null
    try {
      const resultat = await window.sonal.corpus.publierEntretien(id)
      // Le bandeau du conflit explique déjà la situation et propose les choix.
      if (!resultat.ok && resultat.raison !== 'conflit-distant') {
        publiErreur.value = messageEnvoiArrete(resultat.raison)
      }
      if (resultat.ok) noterSynchro()
      await rafraichirStatutSession()
      return resultat.ok
    } catch (e) {
      // Seule une vraie coupure réseau est présentée comme telle ;
      // les autres refus gardent leur explication.
      const detail = nettoyerMessage(e)
      publiErreur.value = /fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|network/i.test(detail)
        ? `${messageEnvoiArrete('reseau')} Réessayez « Publier maintenant ».`
        : `L’envoi n’a pas abouti. ${TRAVAIL_GARDE} Détail : ${detail}`
      await rafraichirStatutSession()
      return false
    }
  }

  const arreterProgression = window.sonal.distant.surProgression((progression) => {
    if (progression.sens === 'entretiens' && progression.ouvertureId) {
      progressionOuverture.value = progression
    } else if (progression.sens !== 'entretiens' || tirageEnCours.value) {
      progressionDistant.value = progression
    }
  })
  const arreterPreparationFermeture = window.sonal.application.surPreparationFermeture(
    async () => {
      if (idDistantCourant.value) annoncerFermeture()
      await deps.effets.annulerPreparation?.()
      if (!deps.entretien.ouvertId.value) return
      if (idDistantCourant.value && statutSession.value.etat === 'degrade') {
        await deps.entretien.annulerEtAttendreSauvegarde()
        return
      }
      if (!idDistantCourant.value || !deps.entretien.verrouAutrui()) {
        await deps.entretien.viderSauvegarde()
      }
    },
  )
  const arreterSessionDegradee = window.sonal.corpus.surSessionDegradee((id) => {
    if (idDistantCourant.value && deps.entretien.ouvertId.value === id) {
      appliquerStatutSession({ etat: 'degrade' })
    }
  })
  const arreterSuiviSession = watch(
    [deps.entretien.ouvertId, idDistantCourant],
    () => void rafraichirStatutSession(),
  )
  const arreterSuspensionSysteme = window.sonal.application.surSuspensionSysteme
    ? window.sonal.application.surSuspensionSysteme(async () => {
      if (!idDistantCourant.value || !deps.entretien.ouvertId.value) return
      try {
        await deps.entretien.viderSauvegarde()
      } catch {
        /* La copie locale déjà journalisée reste la dernière protection. */
      }
    })
    : () => undefined
  const arreterReveilSysteme = window.sonal.application.surReveilSysteme
    ? window.sonal.application.surReveilSysteme(async () => {
      const id = deps.entretien.ouvertId.value
      if (!idDistantCourant.value) return
      if (!id) { retourPremierPlan(); return }
      deps.effets.rendreEditeurEditable(false)
      try {
        await deps.entretien.viderSauvegarde()
        const statut = await window.sonal.corpus.revaliderSession(id)
        appliquerStatutSession(statut)
        if (statut.etat === 'a-nous') deps.effets.rendreEditeurEditable(true)
      } catch {
        appliquerStatutSession({ etat: 'degrade', raison: 'reseau' })
      }
    })
    : () => undefined
  const arreterEdition = watch(entretienEditable, (editable) => {
    deps.effets.rendreEditeurEditable(editable)
  })
  // Au retour d'un entretien, la copie du corpus est mise à jour tout de suite, sans attendre la minuterie.
  const arreterRetourCorpus = watch(() => deps.vue.value, (vue, avant) => {
    if (vue === 'corpus' && avant === 'entretien' && idDistantCourant.value) void actualiserDistant(true)
  })
  const periodeTirage = 60_000
  function corpusAuPremierPlan() {
    return deps.vue.value === 'corpus' && !window.document.hidden && window.document.hasFocus()
  }
  function retourPremierPlan() {
    if (fournisseurCourant.value !== 'webdav' || !corpusAuPremierPlan()) return
    const age = Date.now() - Date.parse(dernierTirage.value ?? '')
    if (!Number.isFinite(age) || age < 0 || age > periodeTirage) void actualiserDistant(true)
  }
  function tiragePeriodique() {
    if (!idDistantCourant.value || deps.vue.value !== 'corpus') return
    if (fournisseurCourant.value !== 'webdav' || corpusAuPremierPlan()) void actualiserDistant(true)
  }
  // Repartir du dernier succès évite un second tirage juste après un retour au premier plan.
  let minuteurTirage: ReturnType<typeof setInterval> | undefined = setInterval(tiragePeriodique, periodeTirage)
  function reprogrammerTirage() {
    if (!minuteurTirage) return
    clearInterval(minuteurTirage)
    minuteurTirage = setInterval(tiragePeriodique, periodeTirage)
  }
  window.addEventListener('focus', retourPremierPlan)
  window.document.addEventListener('visibilitychange', retourPremierPlan)
  const minuteurSession = setInterval(() => {
    if (deps.vue.value === 'entretien' && idDistantCourant.value) {
      void rafraichirStatutSession()
    }
  }, 5_000)

  onScopeDispose(() => {
    clearInterval(minuteurTirage)
    minuteurTirage = undefined
    window.removeEventListener('focus', retourPremierPlan)
    window.document.removeEventListener('visibilitychange', retourPremierPlan)
    clearInterval(minuteurSession)
    arreterProgression()
    arreterPreparationFermeture()
    arreterSessionDegradee()
    arreterSuiviSession()
    arreterSuspensionSysteme()
    arreterReveilSysteme()
    arreterEdition()
    arreterRetourCorpus()
  })

  return {
    idDistantCourant,
    dernierTirage,
    derniereSynchro,
    noterSynchro,
    tirageEnCours,
    progressionDistant,
    pourcentageProgression,
    lectureSeule,
    capacites,
    gesteDisponible,
    repriseCorrectionLocuteursPossible,
    repriseImportPossible,
    signalerServeurJoignable,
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
  }
}
