import { membresPersonnesRegle, type RegleCas } from '../../../../shared/corpus/cas'
import type { Variable } from '../../../../shared/format'
import type { PassageCasProjete, VueMateriauxCas } from '../../../editor/cas'

/** Phrases affichées à propos d'un cas, partagées par les trois colonnes de l'écran. */

export const pluriel = (n: number, mot: string): string => `${n} ${mot}${n > 1 && !mot.endsWith('s') ? 's' : ''}`

export const entretienDe = ({ origine }: PassageCasProjete): string =>
  origine.type === 'manuel' ? origine.source.entretienId : origine.entretienId

export function resumeCas(vue: VueMateriauxCas | null | undefined): string {
  if (!vue) return '…'
  const passages = vue.metriques.passagesDisponibles
  if (!passages) return 'Aucun passage'
  const entretiens = new Set(vue.passages.filter((passage) => passage.etat === 'disponible').map(entretienDe))
  return `${pluriel(passages, 'passage')} · ${pluriel(entretiens.size, 'entretien')}`
}

const enumerer = new Intl.ListFormat('fr', { type: 'conjunction' })
const LIMITE = 5

/** Cite tous les noms, ou les premiers suivis du nombre de noms restants. */
function citer(noms: string[], mot: string): string {
  if (noms.length <= LIMITE) return enumerer.format(noms)
  return `${noms.slice(0, 3).join(', ')} et ${noms.length - 3} autres ${mot}`
}

export interface OrigineCas {
  phrase: string
  /** Liste complète, seulement quand la phrase n'en cite qu'une partie. */
  noms: string[]
}

/** Explique en une phrase ce qu'une règle réunit automatiquement. */
export function decrireOrigine(regle: RegleCas, noms: {
  personne: (id: string) => string | undefined
  entretien: (id: string) => string | undefined
  variables: Variable[]
}): OrigineCas[] {
  const decrire = (liste: string[], mot: string, phrase: (cites: string) => string): OrigineCas => ({
    phrase: phrase(citer(liste, mot)), noms: liste.length > LIMITE ? liste : [],
  })
  if (regle.type === 'modalite') {
    const variable = noms.variables.find((v) => v.id === regle.variableId)
    const valeur = variable?.modalites.find((m) => m.id === regle.modaliteId)?.lib
    if (!variable || !valeur) return [{ phrase: 'La variable ou la valeur choisie à la création n’existe plus.', noms: [] }]
    const critere = `« ${variable.lib} » vaut « ${valeur} »`
    return [{
      phrase: regle.portee === 'entretien'
        ? `Tout le texte des entretiens dont ${critere}, questions comprises.`
        : `Toutes les paroles des personnes dont ${critere}, ${regle.inclureEnqueteurs ? 'y compris' : 'sauf'} quand elles posent les questions.`,
      noms: [],
    }]
  }
  if (regle.type === 'entretiens') {
    return [decrire(regle.entretienIds.map((id) => `« ${noms.entretien(id) ?? 'Entretien retiré du corpus'} »`), 'entretiens',
      (cites) => `Tout le texte de ${cites}, questions comprises.`)]
  }
  const membres = membresPersonnesRegle(regle)
  return [false, true].flatMap((inclure) => {
    const liste = membres.filter((membre) => membre.inclureEnqueteurs === inclure)
      .map((membre) => noms.personne(membre.locuteurId) ?? 'une personne supprimée')
    if (!liste.length) return []
    return [decrire(liste, 'personnes', (cites) => `Toutes les paroles ${cites.startsWith('une ') ? 'd’' : 'de '}${cites}, ${inclure ? 'y compris' : 'sauf'} quand `
      + `${liste.length > 1 ? 'ces personnes posent' : 'la personne pose'} les questions.`)]
  })
}

/** Dit ce qui manque au cas et quelle conséquence en tirer. */
export function problemesCas(vue: VueMateriauxCas, titre: (entretienId: string) => string): string[] {
  const entretiens = (...types: string[]) => [...new Set(vue.diagnosticsRegles
    .filter((diagnostic) => types.includes(diagnostic.type) && diagnostic.entretienId)
    .map((diagnostic) => `« ${titre(diagnostic.entretienId!)} »`))]
  const contient = (...types: string[]) => vue.diagnosticsRegles.some((diagnostic) => types.includes(diagnostic.type))
  // Un passage dont l'entretien n'a pas pu être lu n'est pas perdu pour autant.
  const nonLu = (passage: PassageCasProjete) => passage.etat.startsWith('source-')
  const illisibles = [...new Set([
    ...entretiens('source-indisponible', 'source-invalide'),
    ...vue.passages.filter(nonLu).map((passage) => `« ${titre(entretienDe(passage))} »`),
  ])]
  const retires = vue.diagnosticsRegles.filter((diagnostic) => diagnostic.type === 'entretien-hors-corpus').length
  const invalides = entretiens('valeur-invalide')
  const introuvables = vue.passages.filter((passage) => passage.etat !== 'disponible' && !nonLu(passage)).length
  return [
    illisibles.length && `${citer(illisibles, 'entretiens')} ${illisibles.length > 1 ? 'n’ont pas pu être lus' : 'n’a pas pu être lu'} : la liste des passages est peut-être incomplète.`,
    retires && `${retires > 1 ? `${retires} entretiens de ce cas ont été retirés` : 'Un entretien de ce cas a été retiré'} du corpus.`,
    contient('locuteur-introuvable') && 'Une personne choisie à la création n’existe plus.',
    contient('variable-introuvable', 'modalite-introuvable') && 'La variable ou la valeur choisie à la création n’existe plus.',
    invalides.length && `Dans ${citer(invalides, 'entretiens')}, une valeur n’existe plus : elle n’est pas prise en compte.`,
    introuvables && `${introuvables > 1 ? `${introuvables} passages ajoutés à la main sont introuvables ; ils sont signalés` : 'Un passage ajouté à la main est introuvable ; il est signalé'} dans la liste.`,
  ].filter((phrase): phrase is string => Boolean(phrase))
}
