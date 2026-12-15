import { projeterAncres, type Ancre, type AncreTexte } from './audio'

/**
 *  Horodatage des tours de parole : les temps d'un tour sont ceux des ancres
 *  qui tombent dans son texte. Quand un changement de locuteur coupe un passage,
 *  la limite entre les deux tours est estimée à partir des ancres voisines.
 *  Arithmétique pure, sans ProseMirror : testable sans éditeur.
 */

/** Un bloc du document, vu par l'horodatage : début de son contenu, longueur, locuteur. */
export interface BlocHorodatage {
  pos: number
  longueur: number
  loc: number | null
  /** Nombre d'espaces au début et à la fin du texte (0 si le bloc n'a que des espaces). */
  blancsDebut?: number
  blancsFin?: number
}

/** Un tour de parole et les ancres qui tombent dans son texte. */
export interface TourHorodatage {
  /** Index du premier et du dernier bloc du tour. */
  premierBloc: number
  dernierBloc: number
  /** Positions du début et de la fin du texte du tour. */
  debut: number
  fin: number
  /** Index de la première et de la dernière ancre du tour (`derniereAncre < premiereAncre` : aucune). */
  premiereAncre: number
  derniereAncre: number
}

/** Premier index d'ancre dont la position est ≥ `pos` (dichotomie, ancres triées). */
export function premiereAncreApres(ancres: Ancre[], pos: number): number {
  let bas = 0
  let haut = ancres.length
  while (bas < haut) {
    const mi = (bas + haut) >> 1
    if (ancres[mi].pos < pos) bas = mi + 1
    else haut = mi
  }
  return bas
}

/** Découpe les blocs en tours (blocs consécutifs du même locuteur) et rattache leurs ancres. */
export function toursHorodates(blocs: BlocHorodatage[], ancres: Ancre[]): TourHorodatage[] {
  const tours: TourHorodatage[] = []
  let k = 0
  while (k < blocs.length) {
    let j = k
    while (j + 1 < blocs.length && blocs[j + 1].loc === blocs[k].loc) j++
    const debut = blocs[k].pos
    const fin = blocs[j].pos + blocs[j].longueur
    const premiereAncre = premiereAncreApres(ancres, debut)
    const derniereAncre = premiereAncreApres(ancres, fin + 1) - 1
    tours.push({ premierBloc: k, dernierBloc: j, debut, fin, premiereAncre, derniereAncre })
    k = j + 1
  }
  return tours
}

/**
 *  Complète les ancres pour que deux tours voisins aient chacun leur borne :
 *  une ancre à la fin du premier, une autre au début du second.
 *  Un repère déjà présent à la limite est partagé entre les deux tours ;
 *  sinon, le temps est estimé au prorata du texte entre les ancres voisines.
 *  Un texte sans ancre avant ou après lui reste sans temps.
 *  Le tableau reçu n'est pas modifié ; il est rendu tel quel s'il est déjà complet.
 */
export function completerAncresTours(blocs: BlocHorodatage[], ancres: Ancre[]): Ancre[] {
  if (ancres.length < 2) return ancres
  const tours = toursHorodates(blocs, ancres)
  const deplacees = new Map<number, number>()
  const ajoutees: Ancre[] = []
  let projetees: AncreTexte[] | null = null
  let x = 0
  for (let i = 0; i + 1 < tours.length; i++) {
    const avant = tours[i]
    const apres = tours[i + 1]
    for (let k = avant.premierBloc; k <= avant.dernierBloc; k++) x += blocs[k].longueur

    // Les espaces autour de la coupe ne comptent pas : une ancre qui s'y trouve est à la limite.
    const seuilFin = avant.fin - (blocs[avant.dernierBloc].blancsFin ?? 0)
    const seuilDebut = apres.debut + (blocs[apres.premierBloc].blancsDebut ?? 0)
    let nbFin = 0
    while (avant.derniereAncre - nbFin >= avant.premiereAncre && ancres[avant.derniereAncre - nbFin].pos >= seuilFin) nbFin++
    let nbDebut = 0
    while (apres.premiereAncre + nbDebut <= apres.derniereAncre && ancres[apres.premiereAncre + nbDebut].pos <= seuilDebut) nbDebut++
    if (nbFin > 0 && nbDebut > 0) continue

    // Dernière ancre avant la limite et première ancre après elle.
    const g = apres.premiereAncre - 1
    const d = apres.premiereAncre
    if (nbFin > 1) {
      deplacees.set(g, apres.debut)
    } else if (nbDebut > 1) {
      deplacees.set(d, avant.fin)
    } else if (g >= 0 && d < ancres.length && ancres[g].t < ancres[d].t) {
      if (nbFin === 1) {
        ajoutees.push({ pos: apres.debut, t: ancres[g].t })
      } else if (nbDebut === 1) {
        ajoutees.push({ pos: avant.fin, t: ancres[d].t })
      } else {
        projetees ??= projeterAncres(ancres, blocs.map((bloc) => bloc.longueur))
        const a = projetees[g]
        const b = projetees[d]
        if (a.x >= x || x >= b.x) continue
        const t = a.t + ((b.t - a.t) * (x - a.x)) / (b.x - a.x)
        ajoutees.push({ pos: avant.fin, t }, { pos: apres.debut, t })
      }
    }
  }
  if (!deplacees.size && !ajoutees.length) return ancres
  return ancres
    .map((a, i) => (deplacees.has(i) ? { pos: deplacees.get(i)!, t: a.t } : a))
    .concat(ajoutees)
    .sort((a, b) => a.pos - b.pos || a.t - b.t)
}

/** Temps de début et de fin d'un tour, s'il porte au moins deux ancres. */
export function bornesTour(tour: TourHorodatage, ancres: Ancre[]): { debut: number; fin: number } | null {
  if (tour.derniereAncre - tour.premiereAncre < 1) return null
  return { debut: ancres[tour.premiereAncre].t, fin: ancres[tour.derniereAncre].t }
}

/** « 0:12.4 » (ou « 1:02:03.4 » au-delà d'une heure), au dixième de seconde. */
export function formaterTemps(t: number): string {
  const dixiemes = Math.round(Math.max(0, t) * 10)
  const h = Math.floor(dixiemes / 36000)
  const m = Math.floor(dixiemes / 600) % 60
  const s = Math.floor(dixiemes / 10) % 60
  const d = dixiemes % 10
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}.${d}` : `${m}:${ss}.${d}`
}

/** « 19,4 s » sous la minute, « 2 min 05 s » au-delà. */
export function formaterDuree(secondes: number): string {
  const s = Math.max(0, secondes)
  if (s < 60) return `${(Math.round(s * 10) / 10).toFixed(1).replace('.', ',')} s`
  const total = Math.round(s)
  return `${Math.floor(total / 60)} min ${String(total % 60).padStart(2, '0')} s`
}

/**
 *  Lit un temps saisi : « 12.4 », « 12,4 », « 0:12.4 » ou « 1:02:03.4 ».
 *  Rend null si la saisie n'est pas un temps.
 */
export function lireTemps(saisie: string): number | null {
  const morceaux = saisie.trim().replace(',', '.').split(':')
  if (morceaux.length > 3 || morceaux.some((m) => !/^\d+(\.\d*)?$/.test(m))) return null
  const valeurs = morceaux.map(Number)
  if (valeurs.slice(1).some((v) => v >= 60)) return null
  return valeurs.reduce((total, v) => total * 60 + v, 0)
}
