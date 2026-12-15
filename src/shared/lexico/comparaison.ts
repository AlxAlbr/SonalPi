import type { OccurrenceLexico } from './types'

/** Un groupe de comparaison : un thème, un cas ou une modalité de variable. */
export interface GroupeLexico {
  id: string
  libelle: string
}

export interface GroupeCompareLexico extends GroupeLexico {
  /** Libellé abrégé pour l'en-tête de colonne. */
  court: string
  /** Nombre d'occurrences retenues dans ce groupe. */
  taille: number
}

/** Ventilation des formes entre les groupes comparés. */
export interface RepartitionLexico {
  groupes: GroupeCompareLexico[]
  /** Effectifs de chaque forme, dans l'ordre des groupes. */
  effectifs: Map<string, number[]>
  /** Nombre total d'occurrences retenues, groupes ou non. */
  total: number
}

export type ValeurColonneLexico = 'effectifs' | 'pourcentage' | 'specificite'

export interface CelluleLexico {
  effectif: number
  /** Part de la forme parmi les occurrences du groupe, en pour cent. */
  pourcentage: number
  /** Positif quand la forme est plus fréquente qu'attendu dans le groupe, négatif sinon. */
  specificite: number
}

/**
 *  Compte chaque forme dans chaque groupe.
 *  Une occurrence peut appartenir à plusieurs groupes, par exemple deux thèmes qui se recouvrent ;
 *  les groupes vides sont retirés.
 */
export function repartirLexico(
  occurrences: readonly OccurrenceLexico[],
  groupes: readonly GroupeLexico[],
  groupesDe: (occurrence: OccurrenceLexico) => Iterable<number>,
): RepartitionLexico {
  const tailles = new Array<number>(groupes.length).fill(0)
  const effectifs = new Map<string, number[]>()
  for (const occurrence of occurrences) {
    for (const index of groupesDe(occurrence)) {
      let comptes = effectifs.get(occurrence.forme)
      if (!comptes) {
        comptes = new Array<number>(groupes.length).fill(0)
        effectifs.set(occurrence.forme, comptes)
      }
      comptes[index]++
      tailles[index]++
    }
  }
  const gardes = groupes.map((_, index) => index).filter((index) => tailles[index] > 0)
  const courts = abregerLibelles(gardes.map((index) => groupes[index].libelle))
  const reduits = new Map<string, number[]>()
  for (const [forme, comptes] of effectifs) reduits.set(forme, gardes.map((index) => comptes[index]))
  return {
    groupes: gardes.map((index, rang) => ({ ...groupes[index], court: courts[rang], taille: tailles[index] })),
    effectifs: reduits,
    total: occurrences.length,
  }
}

/** Valeurs d'une ligne du tableau, pour une forme de fréquence totale `frequence`. */
export function cellulesLexico(repartition: RepartitionLexico, forme: string, frequence: number): CelluleLexico[] {
  const comptes = repartition.effectifs.get(forme)
  return repartition.groupes.map((groupe, index) => {
    const effectif = comptes?.[index] ?? 0
    return {
      effectif,
      pourcentage: groupe.taille ? (effectif / groupe.taille) * 100 : 0,
      specificite: specificiteLexico(effectif, frequence, groupe.taille, repartition.total),
    }
  })
}

/** Une forme est mise en évidence quand elle est nettement plus fréquente qu'attendu dans le groupe. */
export function celluleMarquanteLexico(cellule: CelluleLexico, seuil: number): boolean {
  // Une occurrence isolée ne suffit pas à dire qu'une forme est « plus fréquente ».
  return cellule.effectif >= 2 && cellule.specificite >= seuil
}

const LOG_FACTORIELLES = (() => {
  const table = new Float64Array(256)
  for (let n = 2; n < table.length; n++) table[n] = table[n - 1] + Math.log(n)
  return table
})()

function logFactorielle(n: number): number {
  if (n < LOG_FACTORIELLES.length) return LOG_FACTORIELLES[n]
  // Formule de Stirling, très précise à partir de 256.
  return n * Math.log(n) - n + 0.5 * Math.log(2 * Math.PI * n) + 1 / (12 * n) - 1 / (360 * n ** 3)
}

function logCombinaisons(n: number, k: number): number {
  return logFactorielle(n) - logFactorielle(k) - logFactorielle(n - k)
}

/**
 *  Indice de spécificité (modèle hypergéométrique de Lafon, utilisé en lexicométrie).
 *  Pour une forme vue `effectif` fois dans un groupe de `taille` occurrences,
 *  sur `frequence` fois dans un corpus de `total` occurrences,
 *  l'indice vaut −log10 de la probabilité d'en voir au moins autant par hasard.
 *  Il est négatif quand la forme est moins fréquente qu'attendu ;
 *  2 correspond à une chance sur 100.
 */
export function specificiteLexico(effectif: number, frequence: number, taille: number, total: number): number {
  if (total <= 0 || taille <= 0 || frequence <= 0 || taille >= total) return 0
  const autres = total - frequence
  const min = Math.max(0, taille - autres)
  const max = Math.min(frequence, taille)
  if (effectif < min || effectif > max) return 0
  const logProba = (k: number) => logCombinaisons(frequence, k) + logCombinaisons(autres, taille - k) - logCombinaisons(total, taille)
  const attendu = (frequence * taille) / total
  const auDessus = effectif >= attendu
  // Somme des probabilités au-delà de l'effectif observé, relative au premier terme.
  let terme = 1
  let somme = 1
  if (auDessus) {
    for (let k = effectif; k < max; k++) {
      terme *= ((frequence - k) * (taille - k)) / ((k + 1) * (autres - taille + k + 1))
      somme += terme
      if (terme < somme * 1e-15) break
    }
  } else {
    for (let k = effectif; k > min; k--) {
      terme *= (k * (autres - taille + k)) / ((frequence - k + 1) * (taille - k + 1))
      somme += terme
      if (terme < somme * 1e-15) break
    }
  }
  const log10Queue = Math.min(0, (logProba(effectif) + Math.log(somme)) / Math.LN10)
  return auDessus ? -log10Queue : log10Queue
}

/**
 *  Abrège les libellés des colonnes : « Rencontres » devient « Renc. ».
 *  Les abréviations restent distinctes entre elles.
 */
export function abregerLibelles(libelles: readonly string[]): string[] {
  const abreger = (libelle: string, longueur: number) => {
    const propre = libelle.trim()
    if (propre.length <= 6) return propre
    const mot = propre.split(/\s+/)[0]
    return mot.length <= longueur ? `${mot}${mot.length < propre.length ? '…' : ''}` : `${mot.slice(0, longueur)}.`
  }
  const resultats = libelles.map((libelle) => abreger(libelle, 4))
  for (let longueur = 5; longueur <= 12; longueur++) {
    const doublons = resultats.filter((valeur, index) => resultats.indexOf(valeur) !== index)
    if (!doublons.length) break
    resultats.forEach((valeur, index) => {
      if (doublons.includes(valeur)) resultats[index] = abreger(libelles[index], longueur)
    })
  }
  return resultats.map((valeur, index) => resultats.indexOf(valeur) !== index ? libelles[index].trim() : valeur)
}

// Formateurs créés une seule fois : en créer un par case ralentit nettement l'affichage du tableau.
const ENTIER = new Intl.NumberFormat('fr-FR')
const POURCENT_FIN = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
const POURCENT = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const INDICE = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Nombre entier écrit à la française, avec espace des milliers. */
export function formaterEntierLexico(nombre: number): string {
  return ENTIER.format(nombre)
}

/** Texte d'une cellule selon la valeur choisie dans les options. */
export function formaterCelluleLexico(cellule: CelluleLexico, valeur: ValeurColonneLexico): string {
  if (valeur === 'effectifs') return ENTIER.format(cellule.effectif)
  if (valeur === 'pourcentage') {
    if (!cellule.effectif) return '0'
    return `${(cellule.pourcentage < 0.1 ? POURCENT_FIN : POURCENT).format(cellule.pourcentage)} %`
  }
  const arrondi = Math.round(cellule.specificite * 10) / 10
  if (arrondi === 0) return '0'
  return `${arrondi > 0 ? '+' : '−'}${INDICE.format(Math.abs(arrondi))}`
}

/** Valeur numérique utilisée pour trier ou exporter une cellule. */
export function valeurCelluleLexico(cellule: CelluleLexico, valeur: ValeurColonneLexico): number {
  if (valeur === 'effectifs') return cellule.effectif
  if (valeur === 'pourcentage') return cellule.pourcentage
  return cellule.specificite
}
