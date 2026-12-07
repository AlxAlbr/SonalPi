import type { Categorie } from '../format'
import { ordreThemes, prochainCodeCategorie, scinderNomDescriptionTheme } from './categories'

/**
 *  Import et export des thèmes du codebook dans un fichier JSON.
 *  Le fichier ne garde que ce qui décrit un thème (nom, description, couleur,
 *  taille, état actif et sous-thèmes) : aucun identifiant ni codage n'y figure,
 *  il peut donc servir d'un corpus à l'autre.
 */

export const FORMAT_FICHIER_THEMES = 'sonal-themes'
const VERSION_FICHIER_THEMES = 1
const MAX_THEMES = 5000
const MAX_PROFONDEUR = 20
const COULEUR = /^#[0-9a-f]{6}$/i

/** Un thème tel qu'il est écrit dans le fichier, avec ses sous-thèmes. */
export interface ThemeEchange {
  nom: string
  description?: string
  couleur?: string
  taille?: number
  actif?: boolean
  sousThemes?: ThemeEchange[]
}

export interface FichierThemes {
  format: typeof FORMAT_FICHIER_THEMES
  version: number
  themes: ThemeEchange[]
}

/** Bilan d'un import : thèmes ajoutés et thèmes déjà présents, laissés tels quels. */
export interface BilanImportThemes {
  ajoutes: number
  existants: number
}

/** Construit le fichier d'export à partir du codebook, dans l'ordre d'affichage. */
export function exporterThemes(codebook: Record<string, Categorie>): FichierThemes {
  const racines: ThemeEchange[] = []
  const parId = new Map<string, ThemeEchange>()
  for (const { cat } of ordreThemes(codebook)) {
    const theme: ThemeEchange = { nom: cat.nom }
    if (cat.description) theme.description = cat.description
    if (cat.couleur) theme.couleur = cat.couleur
    if (cat.taille !== undefined) theme.taille = cat.taille
    if (!cat.actif) theme.actif = false
    parId.set(cat.id, theme)
    const parent = cat.parent ? parId.get(cat.parent) : undefined
    if (parent) (parent.sousThemes ??= []).push(theme)
    else racines.push(theme)
  }
  return { format: FORMAT_FICHIER_THEMES, version: VERSION_FICHIER_THEMES, themes: racines }
}

/** Lit le contenu d'un fichier de thèmes ; une erreur explique ce qui ne va pas. */
export function lireFichierThemes(texte: string): ThemeEchange[] {
  let donnees: unknown
  try {
    donnees = JSON.parse(texte.replace(/^﻿/, ''))
  } catch {
    throw new Error('Ce fichier n’est pas un fichier de thèmes lisible.')
  }
  const fichier = donnees as Partial<FichierThemes> | null
  if (!fichier || typeof fichier !== 'object' || fichier.format !== FORMAT_FICHIER_THEMES) {
    throw new Error('Ce fichier n’est pas un fichier de thèmes exporté depuis Sonal.')
  }
  if (typeof fichier.version !== 'number' || fichier.version > VERSION_FICHIER_THEMES) {
    throw new Error('Ce fichier de thèmes vient d’une version plus récente de Sonal.')
  }
  return validerThemes(fichier.themes)
}

/** Vérifie une liste de thèmes reçue de l'extérieur et la remet au propre. */
export function validerThemes(valeur: unknown): ThemeEchange[] {
  let total = 0
  const lire = (liste: unknown, profondeur: number): ThemeEchange[] => {
    if (!Array.isArray(liste)) throw new Error('La liste des thèmes du fichier est illisible.')
    if (profondeur > MAX_PROFONDEUR) throw new Error('Le fichier contient trop de niveaux de sous-thèmes.')
    return liste.map((brut) => {
      if (++total > MAX_THEMES) throw new Error(`Le fichier contient plus de ${MAX_THEMES} thèmes.`)
      const source = (brut ?? {}) as Record<string, unknown>
      const nom = typeof source.nom === 'string' ? source.nom.trim() : ''
      if (!nom) throw new Error('Un thème du fichier n’a pas de nom.')
      const theme: ThemeEchange = { nom }
      if (typeof source.description === 'string' && source.description.trim()) theme.description = source.description.trim()
      if (typeof source.couleur === 'string' && COULEUR.test(source.couleur)) theme.couleur = source.couleur
      if (typeof source.taille === 'number' && source.taille >= 6 && source.taille <= 72) theme.taille = source.taille
      if (source.actif === false) theme.actif = false
      if (source.sousThemes !== undefined) {
        const sousThemes = lire(source.sousThemes, profondeur + 1)
        if (sousThemes.length) theme.sousThemes = sousThemes
      }
      return theme
    })
  }
  return lire(valeur, 0)
}

const cleNom = (nom: string) => nom.trim().toLocaleLowerCase('fr')

/** Ajoute au codebook les thèmes absents.
 *  Un thème qui porte déjà le même nom au même endroit est gardé tel quel,
 *  et ses sous-thèmes du fichier sont ajoutés sous lui. */
export function importerThemes(
  codebook: Record<string, Categorie>,
  themes: ThemeEchange[],
  genId: () => string,
): BilanImportThemes {
  const bilan: BilanImportThemes = { ajoutes: 0, existants: 0 }
  const ajouter = (liste: ThemeEchange[], parent: string | null) => {
    for (const theme of liste) {
      const libelle = scinderNomDescriptionTheme(theme.nom)
      const existant = Object.values(codebook)
        .find((c) => c.parent === parent && cleNom(c.nom) === cleNom(libelle.nom))
      let id: string
      if (existant) {
        id = existant.id
        bilan.existants++
      } else {
        id = genId()
        const ordre = Object.values(codebook).reduce((m, c) => Math.max(m, c.ordre), -1) + 1
        const description = theme.description ?? libelle.description
        codebook[id] = {
          id,
          nom: libelle.nom,
          ...(description ? { description } : {}),
          ...(theme.couleur ? { couleur: theme.couleur } : {}),
          ...(theme.taille !== undefined ? { taille: theme.taille } : {}),
          ordre,
          parent,
          actif: theme.actif !== false,
          codeExport: prochainCodeCategorie(codebook),
        }
        bilan.ajoutes++
      }
      if (theme.sousThemes) ajouter(theme.sousThemes, id)
    }
  }
  ajouter(themes, null)
  return bilan
}

/** Bilan qu'aurait l'import, sans modifier le codebook. */
export function apercuImportThemes(codebook: Record<string, Categorie>, themes: ThemeEchange[]): BilanImportThemes {
  let n = 0
  const copie = JSON.parse(JSON.stringify(codebook)) as Record<string, Categorie>
  return importerThemes(copie, themes, () => `apercu-${n++}`)
}
