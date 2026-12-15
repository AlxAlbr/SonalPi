import { describe, test, expect } from 'vitest'
import type { Annotation } from '../src/shared/entretien/annotation'
import type { Entretien } from '../src/shared/entretien/entretien'
import {
  ECART_MAX_JOINTURE,
  estJointureProche,
  jointuresProches,
  plageFusionnee,
  remplacerParFusion,
  sontColles,
} from '../src/shared/entretien/fusionCodages'
import { appliquerInverse, estApplicable, type CtxInverse } from '../src/shared/entretien/journal'

/** Texte d'un seul paragraphe ; la position p désigne le caractère d'indice p. */
const TEXTE = 'Karine habite Lyon, aujourd’hui-même. Puis à Paris.'
const texteEntre = (from: number, to: number) => TEXTE.slice(from, to)
const plageDe = (mot: string) => {
  const from = TEXTE.indexOf(mot)
  return { from, to: from + mot.length }
}

let n = 0
const genId = () => `f-${++n}`
const codage = (mot: string, code = 'lieu'): Annotation => ({ id: genId(), type: 'codage', auteur: 'moi', code, ...plageDe(mot) })
const entretienAvec = (...annotations: Annotation[]): Entretien => ({ annotations, ancres: [], reperesPassages: [] })

describe('écarts entre passages', () => {
  test('seule la ponctuation colle deux passages, un espace non', () => {
    expect(sontColles('')).toBe(true)
    expect(sontColles('’')).toBe(true)
    expect(sontColles('-')).toBe(true)
    expect(sontColles('…')).toBe(true)
    expect(sontColles(' ')).toBe(false)
    expect(sontColles(', ')).toBe(false)
    expect(sontColles('\n')).toBe(false)
  })

  test('une jointure proche est courte et ne change pas de paragraphe', () => {
    expect(estJointureProche(' et ')).toBe(true)
    expect(estJointureProche(' '.repeat(ECART_MAX_JOINTURE))).toBe(true)
    expect(estJointureProche(' '.repeat(ECART_MAX_JOINTURE + 1))).toBe(false)
    expect(estJointureProche('')).toBe(false)
    expect(estJointureProche(' \n ')).toBe(false)
  })
})

describe('fusion au moment de coder', () => {
  test('un passage collé par de la ponctuation est absorbé', () => {
    const existant = codage('aujourd')
    const e = entretienAvec(existant)
    const fusion = plageFusionnee(e, plageDe('hui'), 'lieu', texteEntre)
    expect(fusion.absorbes).toEqual([existant])
    expect(TEXTE.slice(fusion.from, fusion.to)).toBe('aujourd’hui')
  })

  test('les passages qui chevauchent ou sont collés sont réunis de proche en proche', () => {
    const a = codage('Karine habite')
    const b = codage('même')
    const e = entretienAvec(a, b)
    // « habite Lyon, aujourd’hui » chevauche le premier et rejoint le second par un trait d'union.
    const fusion = plageFusionnee(e, plageDe('habite Lyon, aujourd’hui'), 'lieu', texteEntre)
    expect(fusion.absorbes).toHaveLength(2)
    expect(TEXTE.slice(fusion.from, fusion.to)).toBe('Karine habite Lyon, aujourd’hui-même')
  })

  test('un espace, un autre thème ou un passage orphelin ne fusionnent pas', () => {
    const e = entretienAvec(codage('Karine'), codage('aujourd', 'travail'), { ...codage('Paris'), to: plageDe('Paris').from })
    expect(plageFusionnee(e, plageDe('habite'), 'lieu', texteEntre).absorbes).toEqual([])
    expect(plageFusionnee(e, plageDe('hui'), 'lieu', texteEntre).absorbes).toEqual([])
    expect(plageFusionnee(e, plageDe('Puis'), 'lieu', texteEntre).absorbes).toEqual([])
  })

  test('le remplacement laisse un seul codage', () => {
    const a = codage('aujourd')
    const autre = codage('Paris', 'travail')
    const e = entretienAvec(a, autre)
    const fusion = plageFusionnee(e, plageDe('hui'), 'lieu', texteEntre)
    const nouveau = remplacerParFusion(e, { ...fusion, code: 'lieu', auteur: 'moi' }, genId)
    expect(e.annotations).toEqual([autre, nouveau])
    expect(TEXTE.slice(nouveau.from, nouveau.to)).toBe('aujourd’hui')
  })
})

describe('jointures proposées', () => {
  test('deux passages séparés par un petit mot forment une jointure', () => {
    const a = codage('Puis')
    const b = codage('Paris')
    const loin = codage('Karine')
    const jointures = jointuresProches([b, loin, a, codage('Lyon', 'travail')], texteEntre)
    expect(jointures).toEqual([{ avant: a, apres: b }])
  })

  test('un passage contenu dans un autre ne compte pas comme voisin', () => {
    const large = codage('même. Puis')
    const inclus = codage('Puis')
    const suivant = codage('Paris')
    // « même. Puis » et « Paris » sont séparés par « à » ; le passage inclus est ignoré.
    expect(jointuresProches([inclus, suivant, large], texteEntre)).toEqual([{ avant: large, apres: suivant }])
  })
})

describe('annuler une fusion', () => {
  const ctx = (entretien: Entretien): CtxInverse => ({ entretienId: 'e1', entretien, participations: [], valeursGen: {} })

  test('le codage fusionné laisse la place aux passages d’origine', () => {
    const a = codage('Karine')
    const b = codage('habite')
    const e = entretienAvec(a, b)
    const originaux = [{ ...a }, { ...b }]
    const fusion = remplacerParFusion(e, { from: a.from, to: b.to, code: 'lieu', auteur: 'moi', absorbes: [a, b] }, genId)
    const inverse = { type: 'defusionnerCodages' as const, annotationId: fusion.id, annotations: originaux }
    expect(appliquerInverse(inverse, ctx(e))).toBe(true)
    expect(e.annotations).toEqual(originaux)
    // Déjà défaite : rien à refaire.
    expect(estApplicable(inverse, ctx(e))).toBe(false)
  })
})
