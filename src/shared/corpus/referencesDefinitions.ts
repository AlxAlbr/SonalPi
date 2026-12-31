import type { Annotation } from '../entretien/annotation'
import { normaliserCategoriesNote } from '../entretien/notes'
import type { CorpusFichier, EntretienFichier, Variable } from '../format'

/** Le candidat peut être corrigé sans abandonner la session d’édition. */
export class ReferencesDefinitionsInvalidesError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReferencesDefinitionsInvalidesError'
  }
}

/** Une création n’a aucune référence antérieure, pas même celles du fichier importé. */
export type BaseReferences = Pick<EntretienFichier, 'annotations'>
  & Partial<Pick<EntretienFichier, 'notes' | 'meta' | 'participations'>>

function referenceSupprimee(type: string, id: string, feminin: boolean): ReferencesDefinitionsInvalidesError {
  return new ReferencesDefinitionsInvalidesError(
    `La publication référence ${feminin ? 'la' : 'le'} ${type} supprimé${feminin ? 'e' : ''} « ${id} ». `
    + 'Retirez cette référence de l’entretien, puis publiez de nouveau.',
  )
}

/** Une exception peut garder son ancien choix, mais pas mémoriser une nouvelle variante retirée. */
export function verifierPseudoMemorise(annotation: Annotation, corpus: CorpusFichier, avant?: BaseReferences): void {
  if (annotation.type !== 'anon' || !annotation.regle || annotation.etat !== 'exception' || typeof annotation.pseudo !== 'string') return
  const ancienne = avant?.annotations.find(a => a.id === annotation.id && a.type === 'anon' && a.regle === annotation.regle)
  const regle = corpus.reglesAnon[annotation.regle]
  if (ancienne?.pseudo !== annotation.pseudo && (!regle || !regle.pseudos.includes(annotation.pseudo.trim().normalize('NFC')))) {
    throw new ReferencesDefinitionsInvalidesError('Le pseudonyme mémorisé de cette nouvelle exception n’est plus déclaré. Actualisez les règles avant d’enregistrer.')
  }
}

export function verifierReferenceRegle(annotation: Annotation, corpus: CorpusFichier): void {
  if (annotation.type === 'anon' && annotation.regle && !corpus.reglesAnon[annotation.regle]) {
    throw referenceSupprimee('règle d’anonymisation', annotation.regle, true)
  }
}

/** Un lien déjà invalide peut rester sur son propriétaire, pas être copié ou transféré.
 *  L’identifiant doit désigner un seul objet dans chacune des versions. */
function proprietairePublie<T extends { id: string }>(avant: readonly T[] = [], apres: readonly T[]) {
  let publies: Map<string, T[]> | undefined
  let candidats: Map<string, T[]> | undefined
  return (id: string): T | undefined => {
    if (!id || !avant.length) return undefined
    publies ??= Map.groupBy(avant, objet => objet.id)
    const versions = publies.get(id)
    if (versions?.length !== 1) return undefined
    candidats ??= Map.groupBy(apres, objet => objet.id)
    return candidats.get(id)?.length === 1 ? versions[0] : undefined
  }
}

/** Seuls les usages des thèmes, catégories et valeurs bénéficient de cette tolérance.
 *  Les identités, choix de pseudonymes et retraits en cours ont leurs propres contrôles. */
export function verifierUsagesDefinitions(entretien: EntretienFichier, corpus: CorpusFichier, avant?: BaseReferences): void {
  const retrouver = proprietairePublie(avant?.annotations, entretien.annotations)
  for (const annotation of entretien.annotations) {
    if (annotation.type !== 'codage' || !annotation.code) continue
    if (Object.hasOwn(corpus.codebook, annotation.code) && corpus.codebook[annotation.code]) continue
    const ancienne = retrouver(annotation.id)
    if (ancienne?.type !== 'codage' || ancienne.code !== annotation.code) {
      throw referenceSupprimee('thème', annotation.code, false)
    }
  }
  verifierCategoriesNotes(entretien, corpus, avant)
  verifierReferencesVariables(entretien, corpus, avant)
}

export function verifierCategoriesNotes(entretien: EntretienFichier, corpus: CorpusFichier, avant?: BaseReferences): void {
  const categories = new Set(normaliserCategoriesNote(corpus.categoriesNote).map(categorie => categorie.id))
  const retrouver = proprietairePublie(avant?.notes ?? [], entretien.notes ?? [])
  for (const note of entretien.notes ?? []) {
    if (!note.categorieId || (!categories.has(note.categorieId) && retrouver(note.id)?.categorieId !== note.categorieId)) {
      throw referenceSupprimee('catégorie de note', note.categorieId, true)
    }
  }
}

/** Une note ne peut désigner qu’une voix de son entretien.
 *  Un lien ancien déjà absent peut rester sur la même note, mais pas être recopié. */
export function verifierParticipationsNotes(entretien: EntretienFichier, avant: BaseReferences): void {
  if (!entretien.notes?.length) return
  const voix = Map.groupBy(entretien.participations, p => p.id)
  const retrouver = proprietairePublie(avant.notes, entretien.notes)
  for (const note of entretien.notes) {
    for (const id of note.participationIds ?? []) {
      if (voix.get(id)?.length === 1) continue
      if (!voix.has(id) && retrouver(note.id)?.participationIds?.includes(id) && !avant.participations?.some(p => p.id === id)) continue
      throw new ReferencesDefinitionsInvalidesError('Une note désigne un locuteur introuvable dans cet entretien. Vérifiez les locuteurs associés à la note avant de publier.')
    }
  }
}

export function verifierReferencesVariables(entretien: EntretienFichier, corpus: CorpusFichier, avant?: BaseReferences): void {
  verifierValeurs(entretien.meta?.valeursGen ?? {}, corpus, 'entretien', avant?.meta?.valeursGen)
  const retrouver = proprietairePublie(avant?.participations, entretien.participations)
  for (const participation of entretien.participations) {
    verifierValeurs(participation.valeursLoc ?? {}, corpus, 'participation', retrouver(participation.id)?.valeursLoc)
  }
}

function verifierValeurs(valeurs: Record<string, string>, corpus: CorpusFichier, portee: Variable['portee'], avant?: Record<string, string>): void {
  for (const [variableId, modaliteId] of Object.entries(valeurs)) {
    if (avant && Object.hasOwn(avant, variableId) && avant[variableId] === modaliteId) continue
    const variable = Object.hasOwn(corpus.variables, variableId) ? corpus.variables[variableId] : undefined
    if (!variable) throw referenceSupprimee('variable', variableId, true)
    if (variable.portee !== portee) {
      throw new ReferencesDefinitionsInvalidesError(
        `La variable « ${variable.lib} » ne s’applique pas à ${portee === 'entretien' ? 'l’entretien' : 'une participation'}. Corrigez cette valeur avant de publier.`,
      )
    }
    if (modaliteId && !variable.modalites.some(modalite => modalite.id === modaliteId)) {
      throw referenceSupprimee('modalité', modaliteId, true)
    }
  }
}
