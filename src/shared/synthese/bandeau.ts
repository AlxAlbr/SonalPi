import type { ContexteResumeSynthese } from './resume'
import type { FiltresSynthese, SelectionSynthese } from './types'

/** Critères résumés par le bandeau, dans l'ordre des sections de la colonne de gauche. */
export type CritereBandeauSynthese = 'themes' | 'cas' | 'entretiens' | 'locuteurs' | 'variables'

/** Une ligne du bandeau de requête : les choix en pastilles, ou un texte quand il n'y en a pas. */
export interface LigneBandeauSynthese {
  critere: CritereBandeauSynthese
  libelle: string
  /** Choix dans l'ordre de la colonne de gauche ; vide si la ligne affiche `texte`. */
  pastilles: string[]
  texte: string
  /** Vrai quand le critère est dans son état initial : il n'y a rien à effacer. */
  parDefaut: boolean
  /** Bilan court, repris en tête de la liste complète. */
  bilan: string
}

const LIBELLES: Record<CritereBandeauSynthese, string> = {
  themes: 'Thèmes',
  cas: 'Cas',
  entretiens: 'Entretiens',
  locuteurs: 'Locuteurs',
  variables: 'Variables',
}

function pluriel(n: number, singulier: string, plurielMot = `${singulier}s`): string {
  return `${n} ${n > 1 ? plurielMot : singulier}`
}

/** Noms des éléments choisis, rangés comme dans leur liste d'origine. */
function nomsChoisis(selection: SelectionSynthese, univers: Array<{ id: string; nom: string }>): string[] {
  if (selection.mode === 'sans-restriction') return []
  const choisis = new Set(selection.ids)
  const connus = univers.filter((element) => choisis.has(element.id)).map((element) => element.nom)
  const inconnus = selection.ids.filter((id) => !univers.some((element) => element.id === id))
  return [...connus, ...inconnus.map((id) => `Introuvable (${id})`)]
}

function ligneThemes(filtres: FiltresSynthese, contexte: ContexteResumeSynthese): LigneBandeauSynthese {
  const pastilles = nomsChoisis(filtres.themes, contexte.themes)
  const correspondance = pastilles.length > 1
    ? filtres.correspondanceThemes === 'tous-au-meme-endroit' ? ', tous au même endroit' : ', au moins un'
    : ''
  return {
    critere: 'themes',
    libelle: LIBELLES.themes,
    pastilles,
    texte: 'Aucun thème',
    parDefaut: filtres.themes.mode === 'sans-restriction',
    bilan: pastilles.length ? `${pluriel(pastilles.length, 'choisi')}${correspondance}` : 'aucun',
  }
}

function ligneCas(filtres: FiltresSynthese, contexte: ContexteResumeSynthese): LigneBandeauSynthese {
  const pastilles = nomsChoisis(filtres.cas, contexte.cas)
  return {
    critere: 'cas',
    libelle: LIBELLES.cas,
    pastilles,
    texte: 'Aucun',
    parDefaut: filtres.cas.mode === 'sans-restriction',
    bilan: pastilles.length ? pluriel(pastilles.length, 'choisi') : 'aucun',
  }
}

function ligneEntretiens(filtres: FiltresSynthese, contexte: ContexteResumeSynthese): LigneBandeauSynthese {
  const total = contexte.entretiens.length
  const selection = filtres.entretiens
  const tous = selection.mode === 'sans-restriction'
    || (contexte.entretiens.every((entretien) => selection.ids.includes(entretien.id)) && selection.ids.length === total)
  const pastilles = tous ? [] : nomsChoisis(selection, contexte.entretiens)
  return {
    critere: 'entretiens',
    libelle: LIBELLES.entretiens,
    pastilles,
    texte: tous ? `Tous (${total})` : 'Aucun',
    parDefaut: selection.mode === 'sans-restriction',
    bilan: tous ? `tous (${total})` : `${pastilles.length} sur ${total}`,
  }
}

function ligneLocuteurs(filtres: FiltresSynthese, contexte: ContexteResumeSynthese): LigneBandeauSynthese {
  const { selection, sansIdentiteCommune, sansParticipation } = filtres.locuteurs
  const parDefaut = selection.mode === 'sans-restriction' && !filtres.inclureEnqueteurs
  const noms = nomsChoisis(selection, contexte.locuteurs)
  const speciaux = [
    ...(sansIdentiteCommune ? ['Locuteurs non associés'] : []),
    ...(sansParticipation ? ['Passages sans locuteur'] : []),
  ]
  const choixPrecis = noms.length > 0 || speciaux.length > 0
  // Sans choix précis, seuls les enquêtés comptent, sauf si les enquêteurs sont ajoutés.
  const pastilles = choixPrecis
    ? [...noms, ...speciaux, ...(filtres.inclureEnqueteurs ? ['Enquêteurs inclus'] : [])]
    : filtres.inclureEnqueteurs ? ['Enquêtés', 'Enquêteurs'] : []
  return {
    critere: 'locuteurs',
    libelle: LIBELLES.locuteurs,
    pastilles,
    texte: parDefaut ? 'Enquêtés' : 'Aucun',
    parDefaut,
    bilan: parDefaut ? 'enquêtés' : choixPrecis ? pluriel(noms.length + speciaux.length, 'choisi') : 'enquêtés et enquêteurs',
  }
}

function ligneVariables(filtres: FiltresSynthese, contexte: ContexteResumeSynthese): LigneBandeauSynthese {
  const pastilles: string[] = []
  const filtresParVariable = filtres.variables
  // Les variables suivent l'ordre du corpus ; une variable disparue reste signalée en fin de liste.
  const ids = [
    ...contexte.variables.map((variable) => variable.id).filter((id) => id in filtresParVariable),
    ...Object.keys(filtresParVariable).filter((id) => !contexte.variables.some((variable) => variable.id === id)),
  ]
  for (const id of ids) {
    const filtre = filtresParVariable[id]
    const variable = contexte.variables.find((candidate) => candidate.id === id)
    const nom = variable?.lib ?? `Introuvable (${id})`
    const modalites = variable
      ? variable.modalites.filter((modalite) => filtre.modaliteIds.includes(modalite.id)).map((modalite) => modalite.lib)
      : filtre.modaliteIds
    for (const modalite of modalites) pastilles.push(`${nom} : ${modalite}`)
    if (filtre.nonRenseigne) pastilles.push(`${nom} : non renseigné`)
  }
  return {
    critere: 'variables',
    libelle: LIBELLES.variables,
    pastilles,
    texte: 'Aucune',
    parDefaut: ids.length === 0,
    bilan: ids.length ? pluriel(ids.length, 'filtre') : 'aucune',
  }
}

/** Résume la requête de « Tri et synthèse », une ligne par critère affiché dans la colonne de gauche. */
export function lignesBandeauSynthese(
  filtres: FiltresSynthese,
  contexte: ContexteResumeSynthese,
  criteres: readonly CritereBandeauSynthese[],
): LigneBandeauSynthese[] {
  const construire: Record<CritereBandeauSynthese, () => LigneBandeauSynthese> = {
    themes: () => ligneThemes(filtres, contexte),
    cas: () => ligneCas(filtres, contexte),
    entretiens: () => ligneEntretiens(filtres, contexte),
    locuteurs: () => ligneLocuteurs(filtres, contexte),
    variables: () => ligneVariables(filtres, contexte),
  }
  return criteres.map((critere) => construire[critere]())
}

/** Remet un seul critère dans son état initial, sans toucher aux autres. */
export function effacerCritereSynthese(filtres: FiltresSynthese, critere: CritereBandeauSynthese): FiltresSynthese {
  if (critere === 'variables') return { ...filtres, variables: {} }
  if (critere === 'locuteurs') {
    return {
      ...filtres,
      inclureEnqueteurs: false,
      locuteurs: { selection: { mode: 'sans-restriction' }, sansIdentiteCommune: false, sansParticipation: false },
    }
  }
  return { ...filtres, [critere]: { mode: 'sans-restriction' } }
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
