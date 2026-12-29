import { verifierBarriereDissociationWebDAV } from '../../shared/corpus/barriereDissociationWebDAV'
import { verifierChoixPseudosAnon } from '../../shared/corpus/choixPseudosAnon'
import { verifierReferencesLocuteurs } from '../../shared/corpus/identitesLocuteurs'
import { verifierPseudoMemorise, verifierUsagesDefinitions, type BaseReferences } from '../../shared/corpus/referencesDefinitions'
import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier } from '../../shared/format'

export type AjoutsDefinitionsWebDAV = Partial<Pick<CorpusFichier, 'codebook' | 'variables' | 'reglesAnon' | 'locuteurs'>>

/** Un entretien importé peut précéder ses nouvelles définitions sur le serveur.
 *  Les ajouts autorisés par l’accord ne doivent pas remplacer une définition existante. */
function avecAjouts<T>(publies: Record<string, T>, ajouts: Record<string, T> | undefined, conflit: string): Record<string, T> {
  if (!ajouts) return publies
  const definitions = Object.assign(Object.create(null), publies)
  for (const [id, valeur] of Object.entries(ajouts)) {
    if (Object.hasOwn(definitions, id)) throw new Error(conflit)
    definitions[id] = valeur
  }
  return definitions
}

/** Vérifie le candidat contre le catalogue relu et la dernière version publiée de l’entretien. */
export function verifierReferencesWebDAV(source: {
  chemin: string
  contenu: string
  contenuAvant: string
  contenuCorpus: string
  ajouts: AjoutsDefinitionsWebDAV
  exigerMembre?: boolean
}): void {
  let corpus: CorpusFichier
  let avant: BaseReferences
  let candidat: EntretienFichier
  try {
    corpus = JSON.parse(source.contenuCorpus)
    avant = JSON.parse(source.contenuAvant)
    candidat = JSON.parse(source.contenu)
  } catch {
    throw new Error('La base publiée ou le candidat est illisible. Aucun PUT envoyé.')
  }
  if (corpus.formatVersion !== FORMAT_VERSION || candidat.formatVersion !== FORMAT_VERSION
    || !Array.isArray(avant.annotations) || !Array.isArray(candidat.annotations)) {
    throw new Error('La publication n’est pas prise en charge dans ce format.')
  }
  const id = /^entretiens\/([^/]+)\.json$/.exec(source.chemin)?.[1]
  if (!id) throw new Error('La destination de publication d’entretien est invalide.')

  if (source.exigerMembre && !Object.hasOwn(corpus.membership, id)) throw new Error('Cet entretien ne fait plus partie du corpus. Aucun envoi effectué.')
  const { ajouts } = source
  const locuteurs = avecAjouts(corpus.locuteurs, ajouts.locuteurs, 'Un locuteur importé existe déjà. Recalculez l’import.')
  verifierReferencesLocuteurs(candidat, { locuteurs })
  verifierBarriereDissociationWebDAV(corpus, candidat, id)
  const regles = avecAjouts(corpus.reglesAnon ?? {}, ajouts.reglesAnon, 'Une règle importée existe déjà. Recalculez l’import.')
  verifierChoixPseudosAnon(candidat.annotations, regles, avant.annotations)
  const definitions = {
    ...corpus, reglesAnon: regles,
    codebook: avecAjouts(corpus.codebook, ajouts.codebook, 'Un thème importé existe déjà. Recalculez l’import.'),
    variables: avecAjouts(corpus.variables, ajouts.variables, 'Une variable importée existe déjà. Recalculez l’import.'),
  }
  // Un passage laissé en clair peut aussi mémoriser une variante pour un usage ultérieur.
  for (const annotation of candidat.annotations) verifierPseudoMemorise(annotation, definitions, avant)
  verifierUsagesDefinitions(candidat, definitions, avant)
}
