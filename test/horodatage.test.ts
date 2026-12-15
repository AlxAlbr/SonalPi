import { describe, expect, test } from 'vitest'
import {
  bornesTour,
  completerAncresTours,
  formaterDuree,
  formaterTemps,
  lireTemps,
  toursHorodates,
  type BlocHorodatage,
} from '../src/shared/entretien/horodatage'

// Trois blocs de 10 caractères : deux du locuteur 1, puis un du locuteur 2.
// Contenus : [1, 11], [13, 23], [25, 35].
const blocs: BlocHorodatage[] = [
  { pos: 1, longueur: 10, loc: 1 },
  { pos: 13, longueur: 10, loc: 1 },
  { pos: 25, longueur: 10, loc: 2 },
]
// Une ancre au début et à la fin de chaque bloc, comme après un import SRT.
const ancres = [
  { pos: 1, t: 0 },
  { pos: 11, t: 2 },
  { pos: 13, t: 2.5 },
  { pos: 23, t: 5 },
  { pos: 25, t: 6 },
  { pos: 35, t: 9 },
]

describe('horodatage des tours', () => {
  test('regroupe les blocs du même locuteur et rattache leurs ancres', () => {
    const tours = toursHorodates(blocs, ancres)
    expect(tours.map((t) => [t.premierBloc, t.dernierBloc, t.premiereAncre, t.derniereAncre])).toEqual([
      [0, 1, 0, 3],
      [2, 2, 4, 5],
    ])
    expect(bornesTour(tours[0], ancres)).toEqual({ debut: 0, fin: 5 })
    expect(bornesTour(tours[1], ancres)).toEqual({ debut: 6, fin: 9 })
  })

  test('un tour sans ancres n’a pas de temps', () => {
    const tours = toursHorodates(blocs, ancres.slice(0, 4))
    expect(bornesTour(tours[1], ancres.slice(0, 4))).toBeNull()
  })

  test('formats d’affichage', () => {
    expect(formaterTemps(12.44)).toBe('0:12.4')
    expect(formaterTemps(3723.4)).toBe('1:02:03.4')
    expect(formaterDuree(19.4)).toBe('19,4 s')
    expect(formaterDuree(125)).toBe('2 min 05 s')
  })

  test('lecture des temps saisis', () => {
    expect(lireTemps('12,4')).toBeCloseTo(12.4)
    expect(lireTemps('0:12.4')).toBeCloseTo(12.4)
    expect(lireTemps('1:02:03.4')).toBeCloseTo(3723.4)
    expect(lireTemps('1:75')).toBeNull()
    expect(lireTemps('abc')).toBeNull()
  })
})

describe('temps d’un tour créé en changeant le locuteur d’un passage', () => {
  /** Blocs du document : le texte et le locuteur de chacun, avec les espaces de bord. */
  function doc(...textes: Array<[string, number | null]>): BlocHorodatage[] {
    let pos = 1
    return textes.map(([texte, loc]) => {
      const bloc = {
        pos, longueur: texte.length, loc,
        blancsDebut: texte.trim() ? texte.length - texte.trimStart().length : 0,
        blancsFin: texte.trim() ? texte.length - texte.trimEnd().length : 0,
      }
      pos += texte.length + 2
      return bloc
    })
  }
  const bornes = (blocs: BlocHorodatage[], ancres: Array<{ pos: number; t: number }>) => {
    const completes = completerAncresTours(blocs, ancres)
    return toursHorodates(blocs, completes).map((t) => bornesTour(t, completes))
  }

  test('un passage coupé en son milieu reçoit des temps estimés au prorata du texte', () => {
    const blocs = doc(['AAAAA', 1], ['BBBBB', 2], ['CCCCC', 1])
    // Un seul passage de 0 à 15 s : le début est resté en tête, la fin en queue.
    expect(bornes(blocs, [{ pos: 1, t: 0 }, { pos: 20, t: 15 }])).toEqual([
      { debut: 0, fin: 5 }, { debut: 5, fin: 10 }, { debut: 10, fin: 15 },
    ])
  })

  test('une phrase entière reprend ses temps mesurés, silences compris', () => {
    const blocs = doc(['AAAAA', 1], ['BBBBB', 2], ['CCCCC', 1])
    // À la coupe, les repères de fin et de début sont tous restés à la fin du tour précédent.
    const ancres = [
      { pos: 1, t: 0 }, { pos: 6, t: 4 }, { pos: 6, t: 5 },
      { pos: 13, t: 9 }, { pos: 13, t: 10 }, { pos: 20, t: 15 },
    ]
    expect(bornes(blocs, ancres)).toEqual([
      { debut: 0, fin: 4 }, { debut: 5, fin: 9 }, { debut: 10, fin: 15 },
    ])
  })

  test('les espaces autour de la coupe ne décalent pas les temps mesurés', () => {
    // Les phrases commencent par une espace, que la sélection n'a pas prise.
    const blocs = doc(['AAAAA ', 1], ['BBBBB', 2], [' CCCCC', 1])
    const ancres = [{ pos: 1, t: 0 }, { pos: 6, t: 5 }, { pos: 14, t: 10 }, { pos: 22, t: 15 }]
    expect(bornes(blocs, ancres)).toEqual([
      { debut: 0, fin: 5 }, { debut: 5, fin: 10 }, { debut: 10, fin: 15 },
    ])
    const avecSilences = [
      { pos: 1, t: 0 }, { pos: 6, t: 4 }, { pos: 6, t: 5 },
      { pos: 17, t: 9 }, { pos: 17, t: 10 }, { pos: 22, t: 15 },
    ]
    expect(bornes(blocs, avecSilences)).toEqual([
      { debut: 0, fin: 4 }, { debut: 5, fin: 9 }, { debut: 10, fin: 15 },
    ])
  })

  test('un tour déjà borné et un texte sans temps restent tels quels', () => {
    expect(completerAncresTours(blocs, ancres)).toBe(ancres)
    const sansSuite = ancres.slice(0, 4)
    expect(completerAncresTours(blocs, sansSuite)).toBe(sansSuite)
  })

  test('un paragraphe ajouté entre deux tours jointifs reste sans temps', () => {
    const ajout = doc(['AAAAA', 1], ['ajout', 3], ['CCCCC', 2])
    const jointifs = [{ pos: 1, t: 0 }, { pos: 6, t: 5 }, { pos: 15, t: 5 }, { pos: 20, t: 9 }]
    expect(bornes(ajout, jointifs)[1]).toBeNull()
  })
})
