import { computed, ref, toRaw, watch, type Ref } from 'vue'
import type { SelectionAssociationCas } from './useCasCorpus'
import type { CorpusFichier, EntretienFichier, EntretienRef } from '../../../shared/format'
import {
  destinationDeplacement,
  type CommandeRecueils,
  type ItemRecueil,
  type Recueil,
} from '../../../shared/corpus/recueils'
import {
  exporterRecueilMarkdown,
  exporterRecueilTexte,
  projeterRecueil,
  type ProjectionRecueil,
  type SourceRecueilChargee,
  type StyleNumerotation,
} from '../../editor/recueils'

const nouvelId = (prefixe: string): string => `${prefixe}-${globalThis.crypto.randomUUID()}`

export function useRecueilsCorpus(deps: {
  recueils: Ref<Record<string, Recueil>>
  membership: Ref<Record<string, EntretienRef>>
  ouvertId: Ref<string | null>
  sourceOuverte: () => EntretienFichier | null
  selectionCourante?: () => Omit<SelectionAssociationCas, 'titreEntretien'> | null
  enregistrerRepereSelection: (attendu?: { entretienId: string; from: number; to: number }) => Promise<{ id: string; from: number; to: number }>
  ouvrirSource: (entretienId: string, pos: number) => void
  fermerAutreFenetre: () => void
  /** Le fournisseur sait-il garder la source publiée d'un passage repris ? */
  definitionsAvecSources: () => boolean
}) {
  const recueilOuvertId = ref<string | null>(null)
  const recueilsOuverts = ref(false)
  /** Vrai quand la fenêtre sert à modifier un recueil, faux quand elle place un passage. */
  const modificationRecueil = ref(false)
  const associationRecueil = ref<SelectionAssociationCas | null>(null)
  const creationRecueilAssociation = ref<Extract<CommandeRecueils, { type: 'creer' }> | null>(null)

  function afficherRecueilsPourAssociation(): void {
    if (!ajoutPassageEnAttente.value && !creationRecueilAssociation.value) {
      const selection = deps.selectionCourante?.()
      if (!selection) throw new Error('Sélectionnez un passage avant de l’ajouter à un recueil.')
      associationRecueil.value = { ...selection, titreEntretien: deps.membership.value[selection.entretienId]?.titre ?? selection.entretienId }
    }
    deps.fermerAutreFenetre()
    modificationRecueil.value = false
    recueilsOuverts.value = true
    messageRecueil.value = null
  }

  /** Ouvre un recueil par-dessus l'entretien, sans passage à ajouter. */
  async function modifierRecueilDansFenetre(id: string): Promise<void> {
    deps.fermerAutreFenetre()
    modificationRecueil.value = true
    recueilsOuverts.value = true
    messageRecueil.value = null
    await ouvrirRecueil(id)
  }

  async function creerRecueilPourAssociation(nom: string): Promise<string> {
    if (!deps.definitionsAvecSources()) throw new Error('L’ajout de passages aux recueils n’est pas disponible pour ce corpus.')
    const commande = creationRecueilAssociation.value ?? { type: 'creer' as const, id: nouvelId('rec'), nom }
    creationRecueilAssociation.value = commande
    await commander(commande)
    return commande.id
  }
  const projection = ref<ProjectionRecueil | null>(null)
  const chargement = ref(false)
  const messageRecueil = ref<string | null>(null)
  const etatSauvegardeRecueil = ref<'à jour' | 'enregistrement…' | 'conflit'>('à jour')
  const ajoutPassageEnAttente = ref<{
    recueilId: string
    item: Extract<ItemRecueil, { type: 'passage' }>
    avantId: string | null
  } | null>(null)
  let generation = 0
  let generationCorpus = 0

  /** Efface aussi les requêtes en vol et les ajouts du corpus quitté. */
  function reinitialiserRecueils(): void {
    generation++
    generationCorpus++
    recueilsOuverts.value = false
    recueilOuvertId.value = null
    projection.value = null
    chargement.value = false
    messageRecueil.value = null
    etatSauvegardeRecueil.value = 'à jour'
    ajoutPassageEnAttente.value = null
    associationRecueil.value = null
    creationRecueilAssociation.value = null
  }

  const recueilOuvert = computed(() =>
    recueilOuvertId.value ? deps.recueils.value[recueilOuvertId.value] ?? null : null,
  )
  const listeRecueils = computed(() =>
    Object.values(deps.recueils.value).sort((a, b) => b.modifieLe.localeCompare(a.modifieLe)),
  )

  // La fenêtre emprunte le recueil ouvert : l'écran des recueils retrouve le sien à la fermeture.
  let recueilAvantFenetre: string | null = null
  watch(recueilsOuverts, (ouverts) => {
    if (ouverts) {
      recueilAvantFenetre = recueilOuvertId.value
      return
    }
    recueilOuvertId.value = recueilAvantFenetre && deps.recueils.value[recueilAvantFenetre] ? recueilAvantFenetre : null
    void resoudreRecueil()
  }, { flush: 'sync' })

  watch(deps.recueils, () => {
    if (recueilOuvertId.value && !deps.recueils.value[recueilOuvertId.value]) {
      recueilOuvertId.value = null
      projection.value = null
    } else if (recueilOuvertId.value) {
      void resoudreRecueil(recueilOuvertId.value)
    }
  })

  async function commander(commande: CommandeRecueils): Promise<void> {
    const courant = generationCorpus
    messageRecueil.value = null
    etatSauvegardeRecueil.value = 'enregistrement…'
    try {
      const corpus = await window.sonal.corpus.recueilsCommander(toRaw(commande))
      if (courant !== generationCorpus) throw new Error('Le corpus a changé.')
      etatSauvegardeRecueil.value = 'à jour'
      deps.recueils.value = corpus.recueils ?? {}
      if (recueilOuvertId.value) await resoudreRecueil(recueilOuvertId.value)
      if (courant !== generationCorpus) throw new Error('Le corpus a changé.')
    } catch (erreur) {
      if (courant !== generationCorpus) throw erreur
      etatSauvegardeRecueil.value = 'conflit'
      messageRecueil.value = `Modification non enregistrée : ${erreur instanceof Error ? erreur.message : String(erreur)}`
      try {
        const corpus = await window.sonal.corpus.ouvrir()
        if (courant === generationCorpus) deps.recueils.value = corpus.recueils ?? {}
      } catch {
        // L'erreur initiale reste celle affichée.
      }
      throw erreur
    }
  }

  async function creerRecueil(nom: string): Promise<string> {
    const id = nouvelId('rec')
    await commander({ type: 'creer', id, nom })
    recueilOuvertId.value = id
    await resoudreRecueil(id)
    return id
  }

  function fermerRecueils(): void {
    recueilsOuverts.value = false
  }

  async function ouvrirRecueil(id: string): Promise<void> {
    recueilOuvertId.value = id
    await resoudreRecueil(id)
  }

  async function resoudreRecueil(id = recueilOuvertId.value): Promise<ProjectionRecueil | null> {
    const recueil = id ? deps.recueils.value[id] : null
    if (!recueil) {
      projection.value = null
      return null
    }
    const maGeneration = ++generation
    chargement.value = true
    const sources = new Map<string, SourceRecueilChargee>()
    const ids = [...new Set(
      recueil.items
        .filter((item): item is Extract<ItemRecueil, { type: 'passage' }> => item.type === 'passage')
        .map((item) => item.source.entretienId),
    )]
    await Promise.all(ids.map(async (entretienId) => {
      if (entretienId === deps.ouvertId.value) {
        const data = deps.sourceOuverte()
        sources.set(entretienId, data
          ? { ok: true, data }
          : { ok: false, raison: 'Source ouverte indisponible.' })
        return
      }
      try {
        const lecture = await window.sonal.corpus.lireEntretien(entretienId)
        sources.set(entretienId, lecture.ok
          ? { ok: true, data: lecture.data }
          : { ok: false, raison: lecture.raison, invalide: lecture.raison === 'version' })
      } catch (erreur) {
        sources.set(entretienId, {
          ok: false,
          raison: erreur instanceof Error ? erreur.message : String(erreur),
        })
      }
    }))
    if (maGeneration !== generation || recueilOuvertId.value !== id) return null
    projection.value = projeterRecueil(
      { membership: deps.membership.value },
      structuredClone(toRaw(recueil)),
      sources,
    )
    chargement.value = false
    return projection.value
  }

  const ordre = (recueil: Recueil): string[] => recueil.items.map((item) => item.id)

  async function insererItem(item: ItemRecueil, avantId: string | null = null): Promise<void> {
    const recueil = recueilOuvert.value
    if (!recueil) throw new Error('Ouvrez un recueil avant d’ajouter un item.')
    await commander({
      type: 'inserer-item',
      recueilId: recueil.id,
      attenduOrdre: ordre(recueil),
      item,
      avantId,
    })
  }

  /** Ajoute l'élément juste après celui indiqué, ou à la fin. */
  async function ajouterItem(item: ItemRecueil, apresId: string | null): Promise<void> {
    const items = recueilOuvert.value?.items ?? []
    const rang = apresId ? items.findIndex((candidat) => candidat.id === apresId) : -1
    await insererItem(item, rang < 0 ? null : items[rang + 1]?.id ?? null)
  }

  /** Remettre un passage demande de pouvoir relire son entretien publié. */
  const retraitAnnulable = (items: ItemRecueil[]): boolean =>
    deps.definitionsAvecSources() || items.every((item) => item.type !== 'passage')

  /** Remet des éléments retirés à leur place, ou à la fin si leur voisin a disparu. */
  async function retablirItems(items: ItemRecueil[], suivantId: string | null): Promise<void> {
    const avantId = recueilOuvert.value?.items.some((item) => item.id === suivantId) ? suivantId : null
    for (const item of items) await insererItem(structuredClone(toRaw(item)), avantId)
  }

  async function ajouterSelectionAuRecueil(recueilId: string, avantId: string | null = null, commentaire = ''): Promise<void> {
    const courant = generationCorpus
    const entretienId = deps.ouvertId.value
    // Reprendre un passage écrit une référence : le repère ne doit pas être
    // enregistré dans l'entretien pour une commande que le corpus refuse.
    if (!deps.definitionsAvecSources()) {
      throw new Error(
        'Ce corpus ne sait pas relire les entretiens publiés : '
        + 'reprendre un passage n’y est pas disponible.',
      )
    }
    let recueil = deps.recueils.value[recueilId]
    if (!recueil) throw new Error("Ce recueil n'existe plus.")
    messageRecueil.value = null
    let attente = ajoutPassageEnAttente.value
    if (!attente || attente.recueilId !== recueilId) {
      const repere = await deps.enregistrerRepereSelection(associationRecueil.value ?? undefined)
      if (courant !== generationCorpus || entretienId !== deps.ouvertId.value) {
        throw new Error('L’entretien a changé. Sélectionnez de nouveau le passage.')
      }
      attente = {
        recueilId,
        avantId,
        item: {
          id: nouvelId('item'),
          type: 'passage',
          source: { entretienId: entretienId!, repereId: repere.id },
          commentaireEditorial: commentaire.trim(),
        },
      }
      ajoutPassageEnAttente.value = attente
    } else {
      attente.avantId = avantId
    }
    try {
      recueil = deps.recueils.value[recueilId]
      if (!recueil) throw new Error("Ce recueil n'existe plus.")
      await commander({
        type: 'inserer-item',
        recueilId,
        attenduOrdre: ordre(recueil),
        item: structuredClone(toRaw(attente.item)),
        avantId: attente.avantId,
      })
      ajoutPassageEnAttente.value = null
    } catch (erreur) {
      if (courant !== generationCorpus) throw erreur
      messageRecueil.value = 'Le repère et l’item ont été conservés. Réessayez pour terminer l’ajout.'
      throw erreur
    }
  }

  function abandonnerAjoutPassage(): void {
    ajoutPassageEnAttente.value = null
    creationRecueilAssociation.value = null
    associationRecueil.value = null
    recueilsOuverts.value = false
    messageRecueil.value = null
  }

  async function modifierItem(attendu: ItemRecueil, item: ItemRecueil): Promise<void> {
    const recueil = recueilOuvert.value
    if (!recueil) return
    await commander({
      type: 'modifier-item',
      recueilId: recueil.id,
      itemId: attendu.id,
      attendu: structuredClone(toRaw(attendu)),
      item: structuredClone(toRaw(item)),
    })
  }

  async function supprimerItem(item: ItemRecueil): Promise<void> {
    const recueil = recueilOuvert.value
    if (!recueil) return
    await commander({
      type: 'supprimer-item',
      recueilId: recueil.id,
      itemId: item.id,
      attendu: structuredClone(toRaw(item)),
    })
  }

  /** Monte ou descend l'élément d'un cran ; un titre emmène sa section. */
  async function deplacerElement(id: string, sens: -1 | 1): Promise<void> {
    const recueil = recueilOuvert.value
    const item = recueil?.items.find((candidat) => candidat.id === id)
    if (!recueil || !item) return
    const rang = destinationDeplacement(recueil.items, id, sens)
    if (rang === null) return
    const place = { recueilId: recueil.id, avantId: recueil.items[rang]?.id ?? null, attenduOrdre: ordre(recueil) }
    await commander(item.type === 'titre'
      ? { type: 'deplacer-section', titreId: id, ...place }
      : { type: 'deplacer-item', itemId: id, ...place })
  }

  async function supprimerSection(titreId: string): Promise<void> {
    const recueil = recueilOuvert.value
    if (!recueil) return
    await commander({
      type: 'supprimer-section',
      recueilId: recueil.id,
      titreId,
      attenduOrdre: ordre(recueil),
    })
  }

  async function renommerRecueil(nom: string, id: string): Promise<void> {
    const recueil = deps.recueils.value[id]
    if (recueil) await commander({ type: 'renommer', recueilId: recueil.id, attendu: recueil.nom, nom })
  }

  async function changerModeRecueil(mode: Recueil['modeTexte']): Promise<void> {
    const recueil = recueilOuvert.value
    if (recueil) await commander({
      type: 'changer-mode',
      recueilId: recueil.id,
      attendu: recueil.modeTexte,
      mode,
    })
  }

  async function supprimerRecueil(id: string): Promise<void> {
    const recueil = deps.recueils.value[id]
    if (!recueil) return
    await commander({
      type: 'supprimer-recueil',
      recueilId: recueil.id,
      attenduModifieLe: recueil.modifieLe,
    })
    if (recueilOuvertId.value !== id) return
    recueilOuvertId.value = null
    projection.value = null
  }

  function voirPassage(item: ItemRecueilProjetePassage): void {
    if (item.etat === 'disponible' && item.from !== null) {
      recueilsOuverts.value = false
      deps.ouvrirSource(item.source.entretienId, item.from)
    }
  }

  async function exporter(
    format: 'md' | 'txt',
    choix: { commentaires: boolean; sources: boolean; numerotation: StyleNumerotation },
    confirmerIncomplet: (infos: { nombre: number; exemples: string[] }) => Promise<boolean> = async () => false,
  ): Promise<void> {
    const courant = await resoudreRecueil()
    if (!courant) return
    let incomplet = false
    if (courant.problemes > 0) {
      const exemples = courant.items
        .filter((item) => item.type === 'passage' && item.etat !== 'disponible')
        .slice(0, 5)
        .map((item) => item.type === 'passage' ? `${item.titreEntretien} : ${item.diagnostic}` : '')
      incomplet = await confirmerIncomplet({ nombre: courant.problemes, exemples })
      if (!incomplet) return
    }
    const options = {
      commentaires: choix.commentaires,
      sources: choix.sources,
      date: new Date().toLocaleString(),
      incomplet,
      numerotation: choix.numerotation,
    }
    const contenu = format === 'md'
      ? exporterRecueilMarkdown(courant, options)
      : exporterRecueilTexte(courant, options)
    const nom = courant.nom.replace(/[\\/:*?"<>|]/g, '-').trim() || 'recueil'
    await window.sonal.dialog.choisirExport(`${nom}.${format}`, contenu)
  }

  type ItemRecueilProjetePassage = Extract<NonNullable<typeof projection.value>['items'][number], { type: 'passage' }>

  return {
    recueils: deps.recueils,
    listeRecueils,
    recueilOuvertId,
    recueilOuvert,
    recueilsOuverts, modificationRecueil, associationRecueil, creationRecueilAssociation,
    afficherRecueilsPourAssociation, modifierRecueilDansFenetre, creerRecueilPourAssociation,
    fermerRecueils,
    reinitialiserRecueils,
    projection,
    chargement,
    messageRecueil,
    etatSauvegardeRecueil,
    ajoutPassageEnAttente,
    creerRecueil,
    ouvrirRecueil,
    resoudreRecueil,
    ajouterItem,
    retraitAnnulable,
    retablirItems,
    ajouterSelectionAuRecueil,
    abandonnerAjoutPassage,
    modifierItem,
    supprimerItem,
    deplacerElement,
    supprimerSection,
    renommerRecueil,
    changerModeRecueil,
    supprimerRecueil,
    voirPassage,
    exporterRecueil: exporter,
  }
}
