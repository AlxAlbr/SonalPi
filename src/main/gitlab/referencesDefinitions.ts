import { lireBarriereRetraitVarianteAnon, memeVarianteAnon } from '../../shared/corpus/barriereRetraitVarianteAnon'
import { verifierReferencesLocuteurs } from '../../shared/corpus/identitesLocuteurs'
import {
  ReferencesDefinitionsInvalidesError,
  type BaseReferences,
  verifierPseudoMemorise,
  verifierReferenceRegle,
  verifierUsagesDefinitions,
} from '../../shared/corpus/referencesDefinitions'
import { verifierChoixPseudosAnon } from '../../shared/corpus/choixPseudosAnon'
import { exigerAbsenceSuppressionAnon, lireBarriereSuppressionAnon } from '../../shared/corpus/barriereSuppressionAnon'
import { versionSupportee, type CorpusFichier, type EntretienFichier } from '../../shared/format'

export { ReferencesDefinitionsInvalidesError }

/** Les mutations concurrentes du corpus ne peuvent retirer ni altérer une barrière publiée. */
export function exigerAbsenceDissociationGitLab(corpus: CorpusFichier): void {
  exigerAbsenceSuppressionAnon(corpus)
  if (corpus.dissociationAnon !== undefined) throw new Error('Une dissociation GitLab est engagée. Reprenez son suivi avant toute autre mutation du corpus.')
}

/** Vérifie toutes les références d'un entretien vers les définitions du corpus. */
export function verifierReferencesDefinitions(
  entretien: EntretienFichier,
  corpus: CorpusFichier,
  avant?: BaseReferences,
): void {
  if (!versionSupportee(entretien.formatVersion)) {
    throw new ReferencesDefinitionsInvalidesError(
      'La version de l’entretien n’est pas prise en charge.',
    )
  }
  if (
    !Array.isArray(entretien.annotations) ||
    !Array.isArray(entretien.participations) ||
    !entretien.meta ||
    typeof entretien.meta.valeursGen !== 'object'
  ) {
    throw new ReferencesDefinitionsInvalidesError('L’entretien à publier est incomplet.')
  }

  try { verifierReferencesLocuteurs(entretien, corpus) }
  catch (e) { throw new ReferencesDefinitionsInvalidesError(e instanceof Error ? e.message : 'Les associations des locuteurs ont changé.') }

  const barriere = corpus.dissociationAnon
  if (barriere !== undefined && (!barriere || typeof barriere !== 'object'
    || typeof barriere.regleId !== 'string' || !barriere.regleId.trim()
    || typeof barriere.operationId !== 'string' || !/^dissociation-[a-zA-Z0-9_-]+$/.test(barriere.operationId))) {
    throw new ReferencesDefinitionsInvalidesError('L’état publié de dissociation est invalide. Aucun entretien publié.')
  }
  let suppression: ReturnType<typeof lireBarriereSuppressionAnon>
  try { suppression = lireBarriereSuppressionAnon(corpus) }
  catch (e) { throw new ReferencesDefinitionsInvalidesError(e instanceof Error ? e.message : 'État de suppression invalide.') }
  let retrait: ReturnType<typeof lireBarriereRetraitVarianteAnon>
  try { retrait = lireBarriereRetraitVarianteAnon(corpus) }
  catch (e) { throw new ReferencesDefinitionsInvalidesError(e instanceof Error ? e.message : 'État de retrait invalide.') }
  for (const annotation of entretien.annotations) {
    if (retrait && annotation.regle === retrait.regleId && typeof annotation.pseudo === 'string' && memeVarianteAnon(annotation.pseudo, retrait.pseudoRetire)) {
      throw new ReferencesDefinitionsInvalidesError('Cette variante est en cours de retrait. Aucun ancien choix lié, même mémorisé dans une exception, ne peut être réintroduit.')
    }
    verifierPseudoMemorise(annotation, corpus, avant)
    if (suppression && annotation.regle === suppression.regleId) {
      throw new ReferencesDefinitionsInvalidesError('La règle est en cours de suppression. Relisez l’entretien publié avant de l’enregistrer ; aucun ancien lien ne peut être réintroduit.')
    }
    if (barriere && annotation.regle === barriere.regleId) {
      throw new ReferencesDefinitionsInvalidesError('La règle est en cours de dissociation. Relisez l’entretien publié avant de l’enregistrer ; aucun ancien lien ne peut être réintroduit.')
    }
    verifierReferenceRegle(annotation, corpus)
  }
  if (avant) {
    try { verifierChoixPseudosAnon(entretien.annotations, corpus.reglesAnon, avant.annotations) } catch (e) {
      throw new ReferencesDefinitionsInvalidesError(e instanceof Error ? e.message : 'Choix de variante invalide.')
    }
  }

  verifierUsagesDefinitions(entretien, corpus, avant)
}

/** Parse les deux documents avant de vérifier leurs références. */
export function verifierContenusReferencesDefinitions(
  contenuEntretien: string,
  contenuCorpus: string,
  contenuAvant?: string,
): void {
  let entretien: EntretienFichier
  let corpus: CorpusFichier
  try {
    entretien = JSON.parse(contenuEntretien) as EntretienFichier
  } catch {
    throw new ReferencesDefinitionsInvalidesError('L’entretien à publier est illisible.')
  }
  try {
    corpus = JSON.parse(contenuCorpus) as CorpusFichier
  } catch {
    throw new Error('Le fichier corpus.crp de GitLab est illisible.')
  }
  if (!versionSupportee(corpus.formatVersion)) {
    throw new Error('La version du corpus GitLab n’est pas prise en charge.')
  }
  let avant: EntretienFichier | undefined
  if (contenuAvant !== undefined) {
    try { avant = JSON.parse(contenuAvant) as EntretienFichier } catch {
      throw new ReferencesDefinitionsInvalidesError('La base publiée de l’entretien est illisible.')
    }
    if (!Array.isArray(avant?.annotations)) throw new ReferencesDefinitionsInvalidesError('La base publiée de l’entretien est incomplète.')
  }
  verifierReferencesDefinitions(entretien, corpus, avant)
}
