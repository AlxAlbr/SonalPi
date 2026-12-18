import type { OngletDroite } from '../entretien/ongletsEntretien'
import { ref, type Ref } from 'vue'
import { importerFichier } from '../../formatSonal/sas'
import { avecAttente } from '../../attente'
import type { VueApplication } from '../espaces'
import {
  enregistrerRapportPseudonymisation,
  exporterEntretien,
  construireInstantane,
  preparerRapportPseudonymisation,
  type ApercuRapportPseudonymisation,
  type ResultatExport,
  type ResultatPreparationRapport,
  type SourceExportEntretien,
} from '../../export/exportEntretien'
import {
  enregistrerRapportPseudonymisationCorpus,
  exporterCorpus,
  preparerRapportPseudonymisationCorpus,
  type ApercuRapportPseudonymisationCorpus,
  type DemandeLotCorpus,
  type ResultatEnregistrementRapportCorpus,
  type ResultatLotCorpus,
  type ResultatPreparationRapportCorpus,
  type SourceExportCorpus,
} from '../../export/exportCorpus'
import { assemblerModeleQualcoder } from '../../export/exportQualcoder'
import {
  type EntreeExport,
  type FormatExport,
  type InstantaneEntretienExport,
  type OptionsExport,
} from '../../../shared/export/types'
import { genererCorpusIramuteq, type OptionsIramuteq } from '../../../shared/export/iramuteq'
import { nettoyerBaseNom } from '../../../shared/export/nomsFichiers'
import { MIGRATION_ANNULEE, type DemandePreparationMigration } from '../../../shared/migrationV1'
import { infoGlobale } from '../../erreurs'
import type { ImpactSuppressionEntretien } from '../../../shared/corpus/suppressionEntretien'
import type { ReperePassage } from '../../../shared/entretien/reperesPassages'
import type {
  Categorie,
  CorpusFichier,
  EntretienFichier,
  EntretienRef,
  NoteCategory,
  PayloadEntretien,
  RegleAnon,
  MetaEntretien,
  ModeTriEntretiens,
  Variable,
} from '../../../shared/format'

import type { Note } from "../../../shared/format"

interface CorpusOperations {
  membership: Ref<Record<string, EntretienRef>>
  cas: Ref<NonNullable<CorpusFichier['cas']>>
  famillesCas: Ref<NonNullable<CorpusFichier['famillesCas']>>
  attributsCas: Ref<NonNullable<CorpusFichier['attributsCas']>>
  codebook: Ref<Categorie[]>
  variables: Ref<Variable[]>
  lireIdentitesLocuteurs: () => Promise<{ locuteurs: Array<{ id: string; nom: string }> }>
  categoriesNote: Ref<NoteCategory[]>
  reglesAnon: Ref<RegleAnon[]>
  majCodebook: (codebook: CorpusFichier['codebook']) => void
  majVariables: (variables: CorpusFichier['variables']) => void
  majCategoriesNote: (categories?: NoteCategory[] | null) => void
  rafraichirScanAnon: () => Promise<boolean>
  rafraichirReglesAnon: () => Promise<void>
  perimerScanAnon: () => void
  rafraichirUsages: () => Promise<void>
}

interface EntretienOperations {
  ouvertId: Ref<string | null>
  ongletDroite: Ref<OngletDroite>
  editeurDisponible: () => boolean
  sauver: () => Promise<void>
  donneesExport: () => Omit<EntreeExport, 'codebook' | 'variables' | 'reglesAnon'> & {
    notes?: Note[]
    reperesPassages: ReperePassage[]
    meta: MetaEntretien & { valeursGen: Record<string, string> }
  }
  fusionPossible: (copie: EntretienFichier) => boolean
  absorberFusion: (copie: EntretienFichier, recuperationLocale: boolean) => Promise<unknown>
  remplacerParCopie: (copie: EntretienFichier, enregistrer?: boolean) => Promise<void>
  allerAuTexte: (pos: number) => void
}

type RepriseEntretien = Ref<{
  id: string
  positionAudio: number
  posTexte: number | null
} | null>

const DOC_VIDE = { type: 'doc', content: [{ type: 'paragraph', attrs: { loc: null } }] }

/** Gère les imports, exports et mutations des entretiens d'un corpus. */
export function useOperationsCorpus(deps: {
  corpus: CorpusOperations
  entretien: EntretienOperations
  vue: Ref<VueApplication>
  cycle: {
    appliquerCorpus: (corpus: CorpusFichier, dir?: string) => Promise<void>
    preparerBascule: () => Promise<void>
    ouvrirEntretien: (id: string) => Promise<void>
    fermerEntretien: () => Promise<void>
    reprise: RepriseEntretien
  }
  profil: {
    dossierCourantNom: Ref<string>
    rafraichirRecents: () => Promise<void>
  }
  medias: {
    genererOnde: (id: string, audioRef: string) => Promise<void>
    rafraichirAudios: () => Promise<void>
    regenererOndesManquantes: () => Promise<void>
    /** Sur un corpus en ligne, envoie l'audio importé sur le serveur et le relie à l'entretien. */
    partagerAudio?: (id: string, source: string) => Promise<void>
  }
  distant: {
    idCourant: Ref<string | null>
    quitter: () => void
  }
  selection: {
    id: Ref<string | null>
    deselectionner: () => void
  }
}) {
  const divergenceProposee = ref<{
    id: string
    chemin: string
    date: string
    contenu: unknown
    fusionnable: boolean
  } | null>(null)
  const entretienASupprimer = ref<{
    id: string
    titre: string
    impact: ImpactSuppressionEntretien
  } | null>(null)

  const etatMigration = ref<'repos' | 'preparation' | 'finalisation'>('repos')
  const annulationMigrationDemandee = ref(false)
  function verifierAnnulationMigration(): void {
    if (annulationMigrationDemandee.value) throw new Error(MIGRATION_ANNULEE)
  }
  async function annulerMigration(): Promise<void> {
    if (etatMigration.value !== 'preparation') return
    annulationMigrationDemandee.value = true
    await window.sonal.migrer.annuler()
  }
  async function migrerDepuisV1(requete: DemandePreparationMigration): Promise<boolean> {
    etatMigration.value = 'preparation'
    annulationMigrationDemandee.value = false
    try {
      await deps.cycle.preparerBascule()
      verifierAnnulationMigration()
      const preparation = await window.sonal.migrer.preparer(requete)
      verifierAnnulationMigration()
      for (let index = 0; index < preparation.nbEntretiens; index++) {
        verifierAnnulationMigration()
        const source = await window.sonal.migrer.lireEntretien(index)
        verifierAnnulationMigration()
        if (source) {
          let resultat: ReturnType<typeof importerFichier>
          try { resultat = importerFichier(source.nom, source.contenu, (html) => new DOMParser().parseFromString(html, 'text/html')) }
          catch (erreur) { throw new Error(`Entretien illisible « ${source.nom} » : ${erreur instanceof Error ? erreur.message : String(erreur)}`) }
          await window.sonal.migrer.ajouterEntretien(index, resultat.payload, resultat.reglesAnon)
        } else {
          const vide: PayloadEntretien = { corpsTexte: DOC_VIDE, annotations: [], ancres: [], participations: [], brouillonsAnon: [], meta: { valeursGen: {}, audioRef: null } }
          await window.sonal.migrer.ajouterEntretien(index, vide, [])
        }
      }
      await deps.cycle.preparerBascule()
      verifierAnnulationMigration()
      etatMigration.value = 'finalisation'
      const resultat = await window.sonal.migrer.finaliser()
      deps.distant.quitter()
      deps.profil.dossierCourantNom.value = resultat.nom
      await deps.cycle.appliquerCorpus(resultat.corpus, resultat.dir)
      await deps.corpus.rafraichirScanAnon()
      await deps.profil.rafraichirRecents()
      deps.vue.value = 'corpus'
      const avertissement = await window.sonal.migrer.terminer()
      if (avertissement) infoGlobale.value = avertissement
      return true
    } catch (erreur) {
      if (annulationMigrationDemandee.value && erreur instanceof Error && erreur.message.endsWith(MIGRATION_ANNULEE)) return false
      throw erreur
    } finally {
      try { await window.sonal.migrer.annuler() }
      finally { etatMigration.value = 'repos'; annulationMigrationDemandee.value = false }
    }
  }

  async function proposerFusionDivergence(id: string): Promise<void> {
    divergenceProposee.value = null
    if (!deps.distant.idCourant.value) return
    const divergences = await window.sonal.distant.listerDivergences()
    const copie = divergences.filter((divergence) => divergence.id === id).at(-1)
    if (!copie) return
    const contenu = await window.sonal.distant.lireDivergence(copie.chemin) as
      | EntretienFichier
      | null
    if (!contenu) return
    divergenceProposee.value = {
      id,
      chemin: copie.chemin,
      date: copie.date,
      contenu,
      fusionnable: deps.entretien.fusionPossible(contenu),
    }
  }

  async function confirmerFusion(): Promise<void> {
    const divergence = divergenceProposee.value
    if (!divergence?.fusionnable || deps.entretien.ouvertId.value !== divergence.id) return
    await deps.entretien.absorberFusion(divergence.contenu as EntretienFichier, true)
    if (divergenceProposee.value === divergence) await jeterDivergence()
  }

  async function jeterDivergence(): Promise<void> {
    const divergence = divergenceProposee.value
    if (!divergence) return
    await window.sonal.distant.supprimerDivergence(divergence.chemin)
    divergenceProposee.value = null
  }

  /** Garde la version mise de côté sur ce poste : elle remplace celle du serveur dans l'entretien ouvert,
   *  puis sera envoyée comme une modification ordinaire. */
  async function garderMaVersion(): Promise<void> {
    const divergence = divergenceProposee.value
    if (!divergence || deps.entretien.ouvertId.value !== divergence.id) return
    await deps.entretien.remplacerParCopie(divergence.contenu as EntretienFichier)
    if (divergenceProposee.value === divergence) await jeterDivergence()
  }

  /** Ferme le dialogue sans choisir, quand l'entretien est en lecture seule ; la copie reste sur ce poste. */
  function fermerDivergence(): void {
    divergenceProposee.value = null
  }

  /** Ajoute un entretien et l'affiche aussitôt dans la liste.
   *  La forme d'onde et les bilans du corpus se mettent à jour ensuite, sans faire attendre. */
  async function ajouterEntretien(
    texte: { nom: string; contenu: string } | null,
    audioChemin: string | null,
    options: {
      titreVide?: string
      /** Appelé dès que l'entretien est dans la liste, avant de lier son audio. */
      surCreation?: (id: string) => void
      /** Consulté une fois l'audio lié : faut-il ouvrir l'entretien ? */
      ouvrir?: () => boolean
    } = {},
  ): Promise<string | undefined> {
    const titreVide = options.titreVide?.trim()
    if (!texte && !audioChemin && !titreVide) return undefined
    let id: string
    if (texte) {
      const importe = importerFichier(texte.nom, texte.contenu, (html) =>
        new DOMParser().parseFromString(html, 'text/html'),
      )
      const titre = texte.nom.replace(/\.[^.]+$/, '')
      const resultat = await window.sonal.corpus.importer(
        titre,
        { ...importe.payload, legacy: importe.legacy as unknown as Record<string, unknown> },
        importe.codebook,
        importe.variables,
        importe.reglesAnon,
      )
      deps.corpus.membership.value = resultat.corpus.membership
      deps.corpus.majCodebook(resultat.corpus.codebook)
      deps.corpus.majVariables(resultat.corpus.variables)
      deps.corpus.majCategoriesNote(resultat.corpus.categoriesNote)
      id = resultat.id
    } else {
      await deps.entretien.sauver()
      const titre = audioChemin
        ? audioChemin.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
        : titreVide!
      const resultat = await window.sonal.corpus.creerEntretienVide(titre)
      deps.corpus.membership.value = resultat.corpus.membership
      deps.corpus.perimerScanAnon()
      id = resultat.id
    }
    options.surCreation?.(id)
    // Les règles importées doivent être connues avant d'ouvrir l'entretien.
    if (texte) await deps.corpus.rafraichirReglesAnon()
    if (audioChemin) {
      const audio = await window.sonal.corpus.assignerAudio(id, audioChemin)
      if (audio) {
        void deps.medias.partagerAudio?.(id, audioChemin)
        void deps.medias.genererOnde(id, audio.audioRef)
      }
      await deps.medias.rafraichirAudios()
    }
    if (options.ouvrir?.() ?? true) await deps.cycle.ouvrirEntretien(id)
    if (texte) void deps.corpus.rafraichirUsages().then(() => deps.corpus.rafraichirScanAnon())
    return id
  }

  /** Fenêtre d'export de l'entretien : le bouton ouvre la fenêtre ; l'export
   *  part ensuite avec le format et les options choisis. */
  const exportOuvert = ref(false)
  function ouvrirExport(): void {
    exportOuvert.value = true
  }
  function fermerExport(): void {
    exportOuvert.value = false
  }

  /** Empêche une navigation qui changerait les sources pendant l'export. */
  const exportCorpusEnCours = ref(false)

  /** Source du service d'export : l'entretien OUVERT (état mémoire) et les
   *  définitions du corpus courant ; les écritures et la résolution audio
   *  passent par le main. Aucune sauvegarde n'est déclenchée : un export est
   *  une photographie, pas une persistance. */
  function sourceExport(): SourceExportEntretien {
    return {
      ouvertId: () => deps.entretien.ouvertId.value,
      titre: (id) => deps.corpus.membership.value[id]?.titre ?? 'entretien',
      donneesExport: deps.entretien.donneesExport,
      codebook: () => deps.corpus.codebook.value,
      variables: () => deps.corpus.variables.value,
      categoriesNote: () => deps.corpus.categoriesNote.value,
      reglesAnon: () => deps.corpus.reglesAnon.value,
      audioLocal: (audioRef) =>
        audioRef ? window.sonal.export.audioLocal(audioRef) : Promise.resolve(null),
      ecrireTexte: (nom, contenu) => window.sonal.dialog.choisirExport(nom, contenu),
      ecrireDocx: (demande) => window.sonal.export.entretienDocx(demande),
      ecrirePdf: (demande) => window.sonal.export.entretienPdf(demande),
    }
  }

  /** Export de l'entretien ouvert : délégation au service dédié (instantané,
   *  audit, génération, écriture). */
  function exporter(
    format: FormatExport,
    options: OptionsExport,
  ): Promise<ResultatExport> {
    return exporterEntretien(format, options, sourceExport())
  }

  /** Source du service d'export CORPUS : le lot lit et écrit par le main,
 *  l'entretien ouvert s'exporte depuis la mémoire (aucune relecture disque,
 *  aucune sauvegarde déclenchée). */
  function sourceExportCorpus(): SourceExportCorpus {
    return {
      nomCorpus: () => deps.profil.dossierCourantNom.value.trim() || 'Corpus',
      instantaneOuvert: () => construireInstantane(sourceExport()),
      instantaneDistant: (id) => window.sonal.export.instantaneCorpus(id),
      choisirDossier: (nomSuggere) => window.sonal.export.corpus.choisirDossier(nomSuggere),
      listerDestination: () => window.sonal.export.corpus.lister(),
      ecrireTexte: (nom, contenu) => window.sonal.export.corpus.ecrireTexte(nom, contenu),
      ecrireDocx: (demande, nom) => window.sonal.export.corpus.ecrireDocx(demande, nom),
      ecrirePdf: (nom, html) => window.sonal.export.corpus.ecrirePdf(nom, html),
      copierMedia: (urlAudio) => window.sonal.export.corpus.copierMedia(urlAudio),
      fermer: () => window.sonal.export.corpus.fermer(),
    }
  }

  /** Export d'un lot d'entretiens : délégation au service d'orchestration.
   *  Le panneau fournit la progression et la demande d'arrêt.
   *  Le lot avance entretien par entretien. */
  function exporterCorpusLot(
    demande: DemandeLotCorpus,
    extras: {
      surProgression?: (faits: number, total: number, titre: string) => void
      continu?: () => boolean
    } = {},
  ): Promise<ResultatLotCorpus> {
    return exporterCorpus(
      demande,
      { ...sourceExportCorpus(), surProgression: extras.surProgression, doitContinuer: extras.continu },
    )
  }

  /** Photographie les entretiens sélectionnés, dans l'ordre reçu.
   *  L'entretien ouvert est pris en mémoire, les autres sont lus par le main. */
  async function instantanesSelection(
    selection: Array<{ id: string; titre: string; date: string | null }>,
  ): Promise<InstantaneEntretienExport[]> {
    const snapshots: InstantaneEntretienExport[] = []
    for (const item of selection) {
      const resultat = item.id === deps.entretien.ouvertId.value
        ? { etat: 'succes' as const, instantane: await construireInstantane(sourceExport()) }
        : await window.sonal.export.instantaneCorpus(item.id)
      if (resultat.etat === 'echec' || !resultat.instantane) {
        throw new Error(resultat.etat === 'echec' ? resultat.message : `L'entretien « ${item.titre} » n'est plus disponible.`)
      }
      snapshots.push({
        ...resultat.instantane,
        date: resultat.instantane.date ?? item.date,
        reperesPassages: resultat.instantane.reperesPassages,
      })
    }
    return snapshots
  }

  /** Écrit un seul fichier texte lisible par IRaMuTeQ pour la sélection. */
  async function exporterIramuteqLot(
    selection: Array<{ id: string; titre: string; date: string | null }>,
    options: OptionsIramuteq,
  ): Promise<
    | { etat: 'succes'; chemin: string; textes: number; vides: string[] }
    | { etat: 'annule' }
    | { etat: 'echec'; message: string }
  > {
    try {
      const snapshots = await instantanesSelection(selection)
      const corpus = genererCorpusIramuteq(
        snapshots.map((s) => ({ titre: s.titre, entree: s.entretien })),
        options,
      )
      if (corpus.textes === 0) {
        return { etat: 'echec', message: 'Aucun texte à exporter : les entretiens choisis ne contiennent pas de discours retenu par ces réglages.' }
      }
      const nom = deps.profil.dossierCourantNom.value.trim() || 'Corpus'
      const chemin = await window.sonal.dialog.choisirExport(
        `${nettoyerBaseNom(nom, 'txt')}_iramuteq.txt`,
        corpus.contenu,
        options.encodage,
      )
      if (!chemin) return { etat: 'annule' }
      return { etat: 'succes', chemin, textes: corpus.textes, vides: corpus.vides }
    } catch (erreur) {
      return { etat: 'echec', message: erreur instanceof Error ? erreur.message : String(erreur) }
    }
  }

  async function exporterQualcoderLot(
    selection: Array<{ id: string; titre: string; date: string | null }>,
    casSelectionnes: string[],
  ): Promise<{ etat: 'succes'; dossier: string } | { etat: 'annule' } | { etat: 'echec'; message: string }> {
    try {
      const snapshots = await instantanesSelection(selection)
      const inventaire = await deps.corpus.lireIdentitesLocuteurs()
      const modele = assemblerModeleQualcoder({
        nom: deps.profil.dossierCourantNom.value.trim() || 'Corpus',
        selection: snapshots,
        corpus: {
          membership: deps.corpus.membership.value,
          variables: Object.fromEntries(deps.corpus.variables.value.map((variable) => [variable.id, variable])),
          famillesCas: deps.corpus.famillesCas.value,
          attributsCas: deps.corpus.attributsCas.value,
          codebook: Object.fromEntries(deps.corpus.codebook.value.map((category) => [category.id, category])),
          cas: deps.corpus.cas.value,
        },
        locuteurs: Object.fromEntries(inventaire.locuteurs.map((locuteur) => [locuteur.id, locuteur])),
        casSelectionnes,
        owner: 'SonalPi',
      })
      const dossier = await window.sonal.export.corpus.choisirDossier(`${modele.nom}_qualcoder.qda`, true)
      if (!dossier) return { etat: 'annule' }
      try {
        await window.sonal.export.corpus.ecrireQualcoder(modele)
        return { etat: 'succes', dossier }
      } finally {
        await window.sonal.export.corpus.fermer()
      }
    } catch (erreur) {
      return { etat: 'echec', message: erreur instanceof Error ? erreur.message : String(erreur) }
    }
  }

  function preparerRapportCorpus(
    demande: DemandeLotCorpus,
  ): Promise<ResultatPreparationRapportCorpus> {
    return preparerRapportPseudonymisationCorpus(demande, sourceExportCorpus())
  }

  function enregistrerRapportCorpus(
    apercu: ApercuRapportPseudonymisationCorpus,
  ): Promise<ResultatEnregistrementRapportCorpus> {
    return enregistrerRapportPseudonymisationCorpus(
      apercu,
      (nom, contenu) => window.sonal.dialog.choisirExport(nom, contenu),
    )
  }

  function preparerRapport(
    format: FormatExport,
    options: OptionsExport,
  ): Promise<ResultatPreparationRapport> {
    return preparerRapportPseudonymisation(format, options, sourceExport())
  }

  function enregistrerRapport(
    apercu: ApercuRapportPseudonymisation,
  ): Promise<ResultatExport> {
    return enregistrerRapportPseudonymisation(apercu, sourceExport())
  }

  async function renommer(id: string, evenement: Event): Promise<void> {
    const titre = (evenement.target as HTMLInputElement).value.trim()
    if (titre) {
      deps.corpus.membership.value = (
        await avecAttente('Renommage de l’entretien…', () => window.sonal.corpus.renommerEntretien(id, titre))
      ).membership
    }
  }

  async function trierEntretiens(mode: ModeTriEntretiens): Promise<void> {
    const corpus = await window.sonal.corpus.trierEntretiens(mode)
    deps.corpus.membership.value = corpus.membership
  }

  async function supprimer(
    id: string,
    impact?: ImpactSuppressionEntretien,
  ): Promise<void> {
    await avecAttente('Suppression de l’entretien…', () => supprimerSansAttente(id, impact))
  }

  async function supprimerSansAttente(
    id: string,
    impact?: ImpactSuppressionEntretien,
  ): Promise<void> {
    if (deps.entretien.ouvertId.value === id) await deps.cycle.fermerEntretien()
    // L'impact vient souvent d'un état réactif (bannière de confirmation) : l'IPC
    // exige un objet clonable, on envoie une copie plate.
    const corpus = await window.sonal.corpus.supprimerEntretien(
      id,
      impact ? JSON.parse(JSON.stringify(impact)) : undefined,
    )
    deps.corpus.membership.value = corpus.membership
    deps.corpus.cas.value = corpus.cas ?? {}
    deps.corpus.famillesCas.value = corpus.famillesCas ?? {}
    deps.corpus.attributsCas.value = corpus.attributsCas ?? {}
    deps.corpus.perimerScanAnon()
    if (deps.cycle.reprise.value?.id === id) deps.cycle.reprise.value = null
    if (deps.selection.id.value === id) deps.selection.deselectionner()
  }

  async function ouvrirAuSegment(id: string, pos: number): Promise<void> {
    await deps.cycle.ouvrirEntretien(id)
    deps.entretien.allerAuTexte(pos)
  }

  async function ouvrirOnglet(
    id: string,
    onglet: 'notes' | 'donnees',
  ): Promise<void> {
    await deps.cycle.ouvrirEntretien(id)
    if (deps.entretien.ouvertId.value === id) deps.entretien.ongletDroite.value = onglet
  }

  async function demanderSuppressionEntretien(id: string): Promise<void> {
    const impact = await window.sonal.corpus.analyserSuppressionEntretien(id)
    entretienASupprimer.value = {
      id,
      titre: deps.corpus.membership.value[id]?.titre ?? id,
      impact,
    }
  }

  async function confirmerSuppressionEntretien(): Promise<void> {
    const cible = entretienASupprimer.value
    if (!cible) return
    try {
      await supprimer(cible.id, cible.impact)
      entretienASupprimer.value = null
    } catch (erreur) {
      try {
        cible.impact = await window.sonal.corpus.analyserSuppressionEntretien(cible.id)
      } catch {
        entretienASupprimer.value = null
      }
      throw erreur
    }
  }

  return {
    divergenceProposee,
    entretienASupprimer,
    migrerDepuisV1,
    etatMigration,
    annulationMigrationDemandee,
    annulerMigration,
    proposerFusionDivergence,
    reinitialiserDivergence: () => {
      divergenceProposee.value = null
    },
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
    allerSaisieDonnees: (id: string) => ouvrirOnglet(id, 'donnees'),
    allerNotes: (id: string) => ouvrirOnglet(id, 'notes'),
    demanderSuppressionEntretien,
    confirmerSuppressionEntretien,
  }
}
