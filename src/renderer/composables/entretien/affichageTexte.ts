import { computed, ref } from 'vue'

/**
 *  Affichage du texte de l'entretien : taille et interligne.
 *  Préférences propres à ce poste, communes à tous les entretiens ;
 *  elles ne changent ni le texte enregistré ni les exports.
 */

export const TAILLE_MIN = 80
export const TAILLE_MAX = 200
const PAS_TAILLE = 10
const CLE_TAILLE = 'sonalpi.entretien.tailleTexte'
const CLE_INTERLIGNE = 'sonalpi.entretien.interligne'

export const INTERLIGNES = [
  { id: 'serre', libelle: 'Serré', valeur: 1.5 },
  { id: 'normal', libelle: 'Normal', valeur: 1.9 },
  { id: 'aere', libelle: 'Aéré', valeur: 2.4 },
] as const
export type Interligne = (typeof INTERLIGNES)[number]['id']

function lire(cle: string): string | null {
  try { return localStorage.getItem(cle) } catch { return null }
}
function memoriser(cle: string, valeur: string): void {
  try { localStorage.setItem(cle, valeur) } catch { /* Stockage facultatif. */ }
}

function lireTaille(): number {
  const taille = Number(lire(CLE_TAILLE))
  return taille >= TAILLE_MIN && taille <= TAILLE_MAX ? taille : 100
}

/** Taille du texte, en pourcentage de la taille normale. */
export const tailleTexte = ref(lireTaille())
export const interligne = ref<Interligne>(INTERLIGNES.find((i) => i.id === lire(CLE_INTERLIGNE))?.id ?? 'normal')

export function changerTailleTexte(sens: -1 | 1): void {
  tailleTexte.value = Math.min(TAILLE_MAX, Math.max(TAILLE_MIN, tailleTexte.value + sens * PAS_TAILLE))
  memoriser(CLE_TAILLE, String(tailleTexte.value))
}

export function choisirInterligne(id: Interligne): void {
  interligne.value = id
  memoriser(CLE_INTERLIGNE, id)
}

export const affichageParDefaut = computed(() => tailleTexte.value === 100 && interligne.value === 'normal')

export function reinitialiserAffichageTexte(): void {
  tailleTexte.value = 100
  memoriser(CLE_TAILLE, '100')
  choisirInterligne('normal')
}

/** Variables CSS lues par la feuille de style de l'éditeur. */
export const styleTexte = computed(() => ({
  '--echelle-texte': String(tailleTexte.value / 100),
  '--interligne-texte': String(INTERLIGNES.find((i) => i.id === interligne.value)!.valeur),
}))
