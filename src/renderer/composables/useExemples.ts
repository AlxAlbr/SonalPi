import { computed, onScopeDispose, ref, type Ref } from 'vue'
import { nettoyerMessage } from '../erreurs'
import type { ParcoursId } from '../../shared/format'
import type { EtatExemples, ExempleId, PaquetExempleId, ResumeTravailExemple } from '../../shared/exemples'
import { lireProgressionsDemo } from './parcours/marqueur'
import { etatPresentationParcours } from './parcours/presentation'
import type { useGuide } from './parcours/useGuide'
import type { VueApplication } from './espaces'

interface DemandeLancement {
  parcoursId: ParcoursId
  etapeId: string
  explicite: boolean
}
/** Corpus exemple à télécharger puis à ouvrir depuis la fenêtre dédiée. */
export interface DemandeTelechargement {
  paquet: PaquetExempleId
  lancement?: DemandeLancement
  /** Un corpus existe déjà pour cet usage : le nouveau prendra sa place dans la liste. */
  remplacement?: boolean
}

/** Relie le catalogue aux corpus exemples téléchargés et à leur ouverture. */
export function useExemples(deps: {
  guide: ReturnType<typeof useGuide>
  vue: Ref<VueApplication>
  ouvrir: (dir: string) => Promise<void>
  afficherSynthese: () => void
}) {
  const etatExemples = ref<EtatExemples | null>(null)
  const parcoursChoisi = ref<ParcoursId>('preparation')
  const catalogueParcoursOuvert = ref(false)
  const explorationExemples = ref(false)
  const demandeTelechargement = ref<DemandeTelechargement | null>(null)
  const erreurExemples = ref<string | null>(null)
  const operationExemple = ref(false)
  const repereAnalyse = ref(false)
  const definitionChoisie = computed(() => deps.guide.catalogueParcours.find((p) => p.id === parcoursChoisi.value)!)
  const travailApprentissage = computed(() => {
    const id = etatExemples.value?.apprentissages[parcoursChoisi.value]
    return etatExemples.value?.travaux.find((travail) => travail.id === id)
  })
  const progressionChoisie = computed(() => {
    if (travailApprentissage.value?.dir === deps.guide.dossierGuide.value && deps.guide.pasAPas.value) {
      return deps.guide.valideesParParcours.value[parcoursChoisi.value]
    }
    const marqueur = travailApprentissage.value?.marqueur
    if (!marqueur) return new Set<string>()
    const validees = lireProgressionsDemo(marqueur).progressions[parcoursChoisi.value]
    return validees
  })
  const presentationChoisie = computed(() => etatPresentationParcours(definitionChoisie.value.etapes, progressionChoisie.value))

  async function rafraichirExemples(): Promise<void> {
    etatExemples.value = await window.sonal.exemples.etat()
  }
  async function ouvrirCatalogueParcours(id?: ParcoursId): Promise<void> {
    erreurExemples.value = null
    if (id) parcoursChoisi.value = id
    explorationExemples.value = false
    catalogueParcoursOuvert.value = true
    try { await rafraichirExemples() } catch (e) { erreurExemples.value = nettoyerMessage(e) }
  }
  async function ouvrirExemples(): Promise<void> {
    erreurExemples.value = null
    catalogueParcoursOuvert.value = false
    explorationExemples.value = true
    try { await rafraichirExemples() } catch (e) { erreurExemples.value = nettoyerMessage(e) }
  }
  function choisirParcours(id: ParcoursId): void {
    parcoursChoisi.value = id
    erreurExemples.value = null
  }
  function fermerDecouverte(): void {
    if (operationExemple.value) return
    catalogueParcoursOuvert.value = false
    explorationExemples.value = false
  }
  function activerLancement(lancement: DemandeLancement): void {
    const definition = deps.guide.catalogueParcours.find((p) => p.id === lancement.parcoursId)!
    const progression = deps.guide.valideesParParcours.value[lancement.parcoursId]
    const prochaine = etatPresentationParcours(definition.etapes, progression).prochaine
    const etapeId = lancement.explicite ? lancement.etapeId
      : prochaine?.id ?? definition.etapes[0].id
    deps.vue.value = lancement.parcoursId === 'organisation' ? 'organiser'
      : lancement.parcoursId === 'analyse' ? 'analyser'
      : lancement.parcoursId === 'preparation' && ['organiser-suivi', 'documents-cadre'].includes(etapeId) ? 'preparer' : 'corpus'
    deps.guide.activer(lancement.parcoursId, etapeId)
  }
  async function reprendreTravail(travail: ResumeTravailExemple, lancement?: DemandeLancement): Promise<void> {
    if (travail.etat !== 'pret') throw new Error(travail.etat === 'absent'
      ? 'Nous ne retrouvons plus votre corpus. Retrouvez son dossier pour reprendre votre travail.'
      : 'Ce corpus ne peut pas être lu. Il ne sera pas remplacé ; choisissez un autre travail ou demandez de l’aide.')
    await window.sonal.exemples.selectionner(travail.dir)
    await deps.ouvrir(travail.dir)
    explorationExemples.value = false
    catalogueParcoursOuvert.value = false
    if (lancement) activerLancement(lancement)
    else if (travail.exemple === 'synth-annote') repereAnalyse.value = true
  }
  async function lancerParcours(etapeId?: string): Promise<void> {
    if (operationExemple.value || !etatExemples.value) return
    erreurExemples.value = null
    const etape = etapeId ?? presentationChoisie.value.prochaine?.id
      ?? definitionChoisie.value.etapes[0]?.id
    const definition = definitionChoisie.value.etapes.find((e) => e.id === etape)
    if (!etape || !definition || (definition.requiere && !progressionChoisie.value.has(definition.requiere))) return
    const lancement = { parcoursId: parcoursChoisi.value, etapeId: etape, explicite: !!etapeId }
    const travail = travailApprentissage.value
    if (travail) {
      operationExemple.value = true
      try { await reprendreTravail(travail, lancement) } catch (e) { erreurExemples.value = nettoyerMessage(e) }
      finally { operationExemple.value = false }
    } else {
      demandeTelechargement.value = { paquet: lancement.parcoursId, lancement }
    }
  }
  async function explorerExemple(exemple: ExempleId, nouveau = false): Promise<void> {
    if (operationExemple.value || !etatExemples.value) return
    erreurExemples.value = null
    const travail = etatExemples.value.travaux.find((t) => t.id === etatExemples.value?.libres[exemple])
    if (travail && !nouveau) {
      operationExemple.value = true
      try { await reprendreTravail(travail) } catch (e) { erreurExemples.value = nettoyerMessage(e) }
      finally { operationExemple.value = false }
    } else {
      demandeTelechargement.value = { paquet: exemple, remplacement: !!travail }
    }
  }
  /** Repartir d'un nouveau téléchargement : la démo actuelle reste sur l'ordinateur. */
  function recommencerDemo(): void {
    if (operationExemple.value || !travailApprentissage.value) return
    erreurExemples.value = null
    const parcoursId = parcoursChoisi.value
    demandeTelechargement.value = {
      paquet: parcoursId,
      lancement: { parcoursId, etapeId: definitionChoisie.value.etapes[0].id, explicite: false },
      remplacement: true,
    }
  }
  async function telechargerExemple(): Promise<void> {
    const demande = demandeTelechargement.value
    if (demande) await window.sonal.exemples.telecharger(demande.paquet)
  }
  /** Fait choisir le corpus décompressé, vérifie qu'il correspond, puis l'ouvre. */
  async function ouvrirExempleTelecharge(): Promise<void> {
    const demande = demandeTelechargement.value
    if (!demande || operationExemple.value) return
    operationExemple.value = true
    try {
      const dir = await window.sonal.exemples.choisirTelecharge(demande.paquet)
      if (!dir) return
      await rafraichirExemples()
      const travail = etatExemples.value?.travaux.find((t) => t.dir === dir)
      if (!travail) throw new Error('Ce corpus exemple n’a pas pu être reconnu.')
      await reprendreTravail(travail, demande.lancement)
      demandeTelechargement.value = null
      if (!demande.lancement) {
        if (travail.exemple === 'synth-annote') deps.afficherSynthese()
        else deps.vue.value = 'corpus'
      }
    } finally { operationExemple.value = false }
  }
  async function choisirTravail(dir: string): Promise<void> {
    try { await window.sonal.exemples.selectionner(dir); await rafraichirExemples() }
    catch (e) { erreurExemples.value = nettoyerMessage(e) }
  }
  async function retrouverTravail(travail: ResumeTravailExemple): Promise<void> {
    const dir = await window.sonal.dialog.choisirDossier('corpus')
    if (!dir) return
    try {
      await window.sonal.exemples.rattacher(dir, travail.dir)
      await rafraichirExemples()
    } catch (e) { erreurExemples.value = nettoyerMessage(e) }
  }
  const retirerEcoute = window.sonal.exemples.surRattachement(async (dir) => {
    await window.sonal.exemples.selectionner(dir)
    const parcours = (await window.sonal.exemples.etat()).travaux.find((t) => t.dir === dir)?.parcoursApprentissage
    await ouvrirCatalogueParcours(parcours)
  })
  onScopeDispose(retirerEcoute)
  return { etatExemples, parcoursChoisi, catalogueParcoursOuvert, explorationExemples, demandeTelechargement,
    erreurExemples, operationExemple, repereAnalyse,
    definitionChoisie, travailApprentissage, progressionChoisie, presentationChoisie,
    ouvrirCatalogueParcours, ouvrirExemples, choisirParcours, fermerDecouverte, lancerParcours,
    recommencerDemo, explorerExemple, telechargerExemple, ouvrirExempleTelecharge, choisirTravail,
    retrouverTravail }
}
