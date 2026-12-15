import { ref } from 'vue'

/** Balises proposées tant que l'utilisateur n'a pas modifié la liste. */
export const BALISES_PAR_DEFAUT: readonly string[] = [
  '[rire]', '[inaudible]', '[pause]', '[silence]',
  '[hésitation]', '[chevauchement]', '[toux]', '[soupir]',
]

const LONGUEUR_MAX = 40

/** Met une saisie sous la forme « [texte] » ; renvoie null si elle est vide ou trop longue. */
export function formaterBalise(saisie: string): string | null {
  const nom = saisie.trim().replace(/^\[+|\]+$/g, '').trim()
  if (!nom || nom.length > LONGUEUR_MAX || /[[\]\n]/.test(nom)) return null
  return `[${nom}]`
}

/** Texte à insérer, avec les espaces utiles pour que la balise ne colle pas aux mots voisins.
 *  `avant` et `apres` sont le caractère juste avant et juste après le point d'insertion. */
export function texteBalise(balise: string, avant: string, apres: string): string {
  const espaceAvant = avant !== '' && !/[\s([«'’-]/u.test(avant) ? ' ' : ''
  const espaceApres = /[\p{L}\p{N}]/u.test(apres) ? ' ' : ''
  return `${espaceAvant}${balise}${espaceApres}`
}

// Liste des balises : propre à ce poste, comme le choix des onglets.
const CLE_BALISES = 'sonalpi.entretien.listeBalises'
// Ancien stockage, qui ne gardait que les balises ajoutées aux balises par défaut.
const CLE_BALISES_AJOUTEES = 'sonalpi.entretien.balises'

function lireListe(cle: string): string[] | null {
  const brut = JSON.parse(localStorage.getItem(cle) ?? 'null')
  if (!Array.isArray(brut)) return null
  return brut.filter((b): b is string => typeof b === 'string' && formaterBalise(b) === b)
}

function lireBalises(): string[] {
  try {
    const liste = lireListe(CLE_BALISES)
    if (liste) return liste
    return [...BALISES_PAR_DEFAUT, ...(lireListe(CLE_BALISES_AJOUTEES) ?? [])]
  } catch {
    return [...BALISES_PAR_DEFAUT]
  }
}

/** Balises proposées dans l'onglet, dans l'ordre d'ajout. */
export const balises = ref<string[]>(lireBalises())

function memoriser(): void {
  try {
    localStorage.setItem(CLE_BALISES, JSON.stringify(balises.value))
  } catch { /* Stockage facultatif. */ }
}

/** Ajoute une balise en fin de liste ; renvoie la balise retenue, ou null si la saisie est inutilisable. */
export function ajouterBalise(saisie: string): string | null {
  const balise = formaterBalise(saisie)
  if (!balise) return null
  if (!balises.value.some((b) => b.toLowerCase() === balise.toLowerCase())) {
    balises.value = [...balises.value, balise]
    memoriser()
  }
  return balise
}

export function retirerBalise(balise: string): void {
  balises.value = balises.value.filter((b) => b !== balise)
  memoriser()
}

export function reinitialiserBalises(): void {
  balises.value = [...BALISES_PAR_DEFAUT]
  memoriser()
}
