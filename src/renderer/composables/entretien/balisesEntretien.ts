import { ref } from 'vue'

/** Balises proposées d'office, à insérer dans le texte pendant la relecture. */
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

// Balises ajoutées par l'utilisateur : propres à ce poste, comme le choix des onglets.
const CLE_BALISES = 'sonalpi.entretien.balises'

function lireBalises(): string[] {
  try {
    const brut = JSON.parse(localStorage.getItem(CLE_BALISES) ?? '[]')
    if (!Array.isArray(brut)) return []
    return brut.filter((b): b is string => typeof b === 'string' && formaterBalise(b) === b)
  } catch {
    return []
  }
}

export const balisesPersonnalisees = ref<string[]>(lireBalises())

function memoriser(): void {
  try {
    localStorage.setItem(CLE_BALISES, JSON.stringify(balisesPersonnalisees.value))
  } catch { /* Stockage facultatif. */ }
}

/** Ajoute une balise à la liste ; renvoie la balise retenue, ou null si la saisie est inutilisable. */
export function ajouterBalise(saisie: string): string | null {
  const balise = formaterBalise(saisie)
  if (!balise) return null
  const existe = [...BALISES_PAR_DEFAUT, ...balisesPersonnalisees.value]
    .some((b) => b.toLowerCase() === balise.toLowerCase())
  if (!existe) {
    balisesPersonnalisees.value = [...balisesPersonnalisees.value, balise]
    memoriser()
  }
  return balise
}

export function retirerBalise(balise: string): void {
  balisesPersonnalisees.value = balisesPersonnalisees.value.filter((b) => b !== balise)
  memoriser()
}
