import type { Locuteur } from '../locuteurs'
import type { Variable } from '../format'

/** Une ligne du bandeau de requête : les choix en pastilles, ou un texte quand il n'y en a pas. */
export interface LigneBandeauRequete<C extends string = string> {
  critere: C
  libelle: string
  /** Choix dans l'ordre de la colonne de gauche ; vide si la ligne affiche `texte`. */
  pastilles: string[]
  texte: string
  /** Vrai quand le critère est dans son état initial : il n'y a rien à effacer. */
  parDefaut: boolean
  /** Bilan court, repris en tête de la liste complète. */
  bilan: string
  /** Texte du bouton qui remet le critère dans son état initial. */
  libelleEffacer: string
}

/** Sélection commune aux outils : « sans restriction » ou une liste explicite, même vide. */
export type SelectionBandeau =
  | { mode: 'sans-restriction' }
  | { mode: 'choix'; ids: string[] }

export interface ElementNommeBandeau { id: string; nom: string }

export function pluriel(n: number, singulier: string, plurielMot = `${singulier}s`): string {
  return `${n} ${n > 1 ? plurielMot : singulier}`
}

/** Noms des éléments choisis, rangés comme dans leur liste d'origine. */
export function nomsChoisis(ids: readonly string[], univers: readonly ElementNommeBandeau[]): string[] {
  const choisis = new Set(ids)
  const connus = univers.filter((element) => choisis.has(element.id)).map((element) => element.nom)
  const inconnus = ids.filter((id) => !univers.some((element) => element.id === id))
  return [...connus, ...inconnus.map((id) => `Introuvable (${id})`)]
}

export function nomsSelection(selection: SelectionBandeau, univers: readonly ElementNommeBandeau[]): string[] {
  return selection.mode === 'sans-restriction' ? [] : nomsChoisis(selection.ids, univers)
}

/** Ligne d'une liste où « sans restriction » retient tout : entretiens, par exemple. */
export function ligneListeComplete<C extends string>(
  critere: C,
  libelle: string,
  selection: SelectionBandeau,
  univers: readonly ElementNommeBandeau[],
): LigneBandeauRequete<C> {
  const total = univers.length
  const tous = selection.mode === 'sans-restriction'
    || (selection.ids.length === total && univers.every((element) => selection.ids.includes(element.id)))
  const pastilles = tous ? [] : nomsSelection(selection, univers)
  return {
    critere,
    libelle,
    pastilles,
    texte: tous ? `Tous (${total})` : 'Aucun',
    parDefaut: selection.mode === 'sans-restriction',
    bilan: tous ? `tous (${total})` : `${pastilles.length} sur ${total}`,
    libelleEffacer: `Reprendre tous les ${libelle.toLowerCase()}`,
  }
}

export interface FiltreLocuteursBandeau {
  selection: SelectionBandeau
  sansIdentiteCommune: boolean
  sansParticipation: boolean
}

/** Ligne des locuteurs : sans choix précis, seuls les enquêtés comptent, sauf si les enquêteurs sont ajoutés. */
export function ligneLocuteurs<C extends string>(
  critere: C,
  filtre: FiltreLocuteursBandeau,
  inclureEnqueteurs: boolean,
  locuteurs: readonly Pick<Locuteur, 'id' | 'nom'>[],
): LigneBandeauRequete<C> {
  const { selection, sansIdentiteCommune, sansParticipation } = filtre
  const parDefaut = selection.mode === 'sans-restriction' && !inclureEnqueteurs
  const noms = nomsSelection(selection, locuteurs)
  const speciaux = [
    ...(sansIdentiteCommune ? ['Locuteurs non associés'] : []),
    ...(sansParticipation ? ['Passages sans locuteur'] : []),
  ]
  const choixPrecis = noms.length > 0 || speciaux.length > 0
  const pastilles = choixPrecis
    ? [...noms, ...speciaux, ...(inclureEnqueteurs ? ['Enquêteurs inclus'] : [])]
    : inclureEnqueteurs ? ['Enquêtés', 'Enquêteurs'] : []
  return {
    critere,
    libelle: 'Locuteurs',
    pastilles,
    texte: parDefaut ? 'Enquêtés' : 'Aucun',
    parDefaut,
    bilan: parDefaut ? 'enquêtés' : choixPrecis ? pluriel(noms.length + speciaux.length, 'choisi') : 'enquêtés et enquêteurs',
    libelleEffacer: 'Revenir aux enquêtés seulement',
  }
}

export interface FiltreVariableBandeau {
  modaliteIds: string[]
  nonRenseigne: boolean
}

/** Ligne des variables : une pastille par modalité retenue, « non renseigné » compris. */
export function ligneVariables<C extends string>(
  critere: C,
  filtres: Record<string, FiltreVariableBandeau>,
  variables: readonly Pick<Variable, 'id' | 'lib' | 'modalites'>[],
): LigneBandeauRequete<C> {
  const pastilles: string[] = []
  // Les variables suivent l'ordre du corpus ; une variable disparue reste signalée en fin de liste.
  const ids = [
    ...variables.map((variable) => variable.id).filter((id) => id in filtres),
    ...Object.keys(filtres).filter((id) => !variables.some((variable) => variable.id === id)),
  ]
  for (const id of ids) {
    const filtre = filtres[id]
    const variable = variables.find((candidate) => candidate.id === id)
    const nom = variable?.lib ?? `Introuvable (${id})`
    const modalites = variable
      ? variable.modalites.filter((modalite) => filtre.modaliteIds.includes(modalite.id)).map((modalite) => modalite.lib)
      : filtre.modaliteIds
    for (const modalite of modalites) pastilles.push(`${nom} : ${modalite}`)
    if (filtre.nonRenseigne) pastilles.push(`${nom} : non renseigné`)
  }
  return {
    critere,
    libelle: 'Variables',
    pastilles,
    texte: 'Aucune',
    parDefaut: ids.length === 0,
    bilan: ids.length ? pluriel(ids.length, 'filtre') : 'aucune',
    libelleEffacer: 'Effacer : variables',
  }
}

/**
 *  Nombre de pastilles qui tiennent sur une ligne de `largeur` pixels.
 *  Les suivantes sont regroupées dans une pastille « +k » de largeur `reserve`.
 */
export function pastillesVisibles(largeurs: number[], largeur: number, reserve: number): number {
  let occupe = 0
  let visibles = 0
  for (let i = 0; i < largeurs.length; i++) {
    const resteApres = largeurs.length - i - 1 > 0 ? reserve : 0
    if (visibles > 0 && occupe + largeurs[i] + resteApres > largeur) break
    occupe += largeurs[i]
    visibles++
  }
  return visibles
}
