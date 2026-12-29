import { squeletteCorpus } from '../../src/shared/corpus/squelette'
import { FORMAT_VERSION, type EntretienFichier } from '../../src/shared/format'
import type { CorpusStore } from '../../src/main/corpusStore'

export type DefinitionSupprimee = 'thème' | 'variable' | 'modalité'
export const definitionsSupprimees: DefinitionSupprimee[] = ['thème', 'variable', 'modalité']

export function corpusSuppressionDefinitions() {
  const corpus = squeletteCorpus('Suppression de définitions')
  corpus.codebook.theme = { id: 'theme', nom: 'Thème', ordre: 10, parent: null, actif: true, codeExport: 'theme' }
  corpus.variables.v = { id: 'v', lib: 'Variable', portee: 'entretien', priv: false, ordre: 0, vExport: 1, modalites: [{ id: 'm', lib: 'Modalité', mExport: 1 }] }
  corpus.membership = Object.fromEntries(['e1', 'e2'].map((id) => [id, { titre: id, date: null, lastModified: '2026-01-01T00:00:00.000Z' }]))
  corpus.ordreEntretiens = ['e1', 'e2']
  return corpus
}

export function entretienSuppressionDefinitions(usage?: DefinitionSupprimee): EntretienFichier {
  return {
    formatVersion: FORMAT_VERSION, lastModified: '2026-01-01T00:00:00.000Z',
    corpsTexte: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texte conservé.' }] }] },
    annotations: usage === 'thème' ? [{ id: 'a', type: 'codage', code: 'theme', from: 1, to: 3, auteur: 'test' }] : [],
    ancres: [], participations: [], meta: { valeursGen: usage && usage !== 'thème' ? { v: 'm' } : {}, audioRef: null },
  }
}

export function entretienAvecNote(usage?: DefinitionSupprimee) {
  const entretien = entretienSuppressionDefinitions(usage)
  entretien.notes = [{ id: 'note', categorieId: 'ncat_generale', titre: 'Observation', date: null, statut: 'prive',
    corps: 'Texte initial', rang: 0, creeLe: entretien.lastModified, modifieLe: null }]
  return entretien
}

/** Le même fichier contient une décision active et une exception dont le choix doit être conservé. */
export function ajouterChoixPublies(corpus: ReturnType<typeof corpusSuppressionDefinitions>, entretien: EntretienFichier) {
  corpus.reglesAnon.document = { id: 'document', entite: ['Texte', 'conservé'], pseudos: ['Document A', 'Document B'] }
  entretien.annotations.push(
    { id: 'actif', type: 'anon', auteur: 'test', from: 1, to: 6, regle: 'document', etat: 'anonymise', pseudo: 'Document A' },
    { id: 'exception', type: 'anon', auteur: 'test', from: 7, to: 15, regle: 'document', etat: 'exception', pseudo: 'Document B' },
  )
}

/** La valeur historique est sans définition, et la catégorie à retirer est encore inutilisée. */
export function publicationAvecAnomalie() {
  const corpus = corpusSuppressionDefinitions()
  delete corpus.membership.e2
  corpus.ordreEntretiens = ['e1']
  corpus.categoriesNote = [
    { id: 'ncat_generale', nom: 'Générale', couleur: '#121212' },
    { id: 'essai', nom: 'Essai', couleur: '#789abc' },
  ]
  const entretien = entretienAvecNote()
  entretien.meta.valeursGen.ancienne = 'archive'
  return { corpus, entretien }
}

export function supprimerDefinitionTest(store: CorpusStore, type: DefinitionSupprimee) {
  if (type === 'thème') return store.supprimerCategorie('theme')
  if (type === 'variable') return store.supprimerVariable('v')
  return store.supprimerModalite('v', 'm')
}
