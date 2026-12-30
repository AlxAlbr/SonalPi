import { expect, test } from 'vitest'
import { correctionLocaleWebDAV } from '../../src/main/distant/correctionLocaleWebDAV'
import type { EntretienFichier } from '../../src/shared/format'
import { entretienAvecNote } from '../fixtures/suppressionDefinitions'

function source() {
  const e = entretienAvecNote('thème')
  e.annotations.push({ id: 'commentaire', auteur: 'Alice', type: 'commentaire', texte: 'Commentaire', from: 1, to: 5 })
  e.ancres.push({ pos: 1, t: 0 })
  return e
}

const locale = (a: EntretienFichier, b: EntretienFichier) => correctionLocaleWebDAV(JSON.stringify(a), JSON.stringify(b) + '\n')

test('la première sauvegarde initialise les champs vides sans changer les références', () => {
  const a = source(), b = source()
  b.reperesPassages = []; b.brouillonsAnon = []; b.pseudosDeclares = {}; b.definitionsAnonLocales = []
  b.legacy = { tabAnon: null, notes: '' }
  b.notes![0].participationIds = []
  Object.assign(b.meta, { audioDistant: null })
  b.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', attrs: { loc: null }, content: [{ type: 'text', text: 'Texte conservé.' }] }] }
  expect(locale(a, b)).toBe(false)
  b.notes![0].corps = 'Correction'
  b.annotations[1].texte = 'Précision'
  b.ancres[0].t = 0.3
  b.brouillonsAnon.push({ entite: 'Lieu' })
  expect(locale(a, b)).toBe(true)
})

const ecarts: Record<string, (e: EntretienFichier) => void> = {
  codage: e => { e.annotations[0].code = 'autre' },
  catégorie: e => { e.notes![0].categorieId = 'nouvelle' },
  modalité: e => { e.meta.valeursGen.v = 'autre' },
  participation: e => { e.notes![0].participationIds = ['voix'] },
  position: e => { e.annotations[1].from++ },
  repère: e => { e.reperesPassages = [{ id: 'r', from: 1, to: 2 }] },
  ancre: e => { e.ancres[0].pos++ },
  auteur: e => { e.annotations[1].auteur = 'Bernard' },
  transcription: e => { e.corpsTexte = JSON.parse(JSON.stringify(e.corpsTexte).replace('Texte', 'Autre texte')) },
  identité: e => { e.notes![0].id = 'autre' },
  inconnu: e => { Object.assign(e, { futur: [] }) },
  brouillon: e => { e.brouillonsAnon = [{ entite: 'Lieu', ...{ futur: true } }] },
  média: e => { e.meta.audioRef = 'différent' },
  format: e => { e.formatVersion++ },
}

test.each(Object.keys(ecarts))('la correction ne dissimule pas un autre changement : %s', nom => {
  const a = source(), b = source()
  b.notes![0].corps = 'Correction'
  ecarts[nom](b)
  expect(locale(a, b)).toBe(false)
})

test('coder à nouveau, réunir ou retirer des passages sans introduire de thème dans cet entretien', () => {
  const a = source(), b = source()
  b.annotations.push({ ...a.annotations[0], from: 7, to: 14, id: 'suite' })
  expect(locale(a, b)).toBe(true)
  const fusion = source()
  fusion.annotations = [fusion.annotations[1], { ...a.annotations[0], id: 'fusion', to: 14 }]
  expect(locale(b, fusion)).toBe(true)
  const retrait = source()
  retrait.annotations.shift()
  expect(locale(a, retrait)).toBe(true)
  expect(locale(retrait, a)).toBe(false)
  b.annotations[1].texte = 'Précision'
  expect(locale(a, b)).toBe(true)
  b.annotations.push({ ...a.annotations[0], code: 'autre', id: 'premier' })
  expect(locale(a, b)).toBe(false)
})

test('le premier usage coopératif reste soumis à la comparaison du reste du fichier', () => {
  const a = source(), b = source()
  const comparer = () => correctionLocaleWebDAV(JSON.stringify(a), JSON.stringify(b), 'cooperative')
  b.annotations.push({ ...a.annotations[0], code: 'nouveau', id: 'premier', from: 7, to: 14 })
  expect(comparer()).toBe(true)
  b.annotations[0].code = 'autre'
  expect(comparer()).toBe(true)
  b.meta.valeursGen.v = 'autre'
  expect(comparer()).toBe(false)
})

test('en natif, la réaffectation ne peut viser qu’un thème déjà présent, sans déplacer le passage', () => {
  const a = source()
  a.annotations.push({ ...a.annotations[0], from: 7, to: 14, code: 'autre', id: 'suite' })
  const b = structuredClone(a)
  b.annotations[0].code = 'autre'
  expect(locale(a, b)).toBe(true)
  b.annotations[0].from++
  expect(locale(a, b)).toBe(false)
})

test.each([{ id: 'commentaire' }, { id: 'a' }, { id: ' ' }, { futur: 1 }, { regle: 'ville' }, { from: 12, to: 12 }])(
  'un nouveau codage ambigu reste protégé : %o', ecart => {
    const a = source(), b = source()
    b.annotations.push({ ...a.annotations[0], id: 'suite', from: 7, to: 14, ...ecart })
    expect(locale(a, b)).toBe(false)
  })

test('une exception inchangée est admise, jamais un changement de choix ou du texte couvert', () => {
  const a = source()
  a.annotations.push({ id: 'pseudo', type: 'anon', regle: 'ville', pseudo: 'Lieu A', etat: 'exception', auteur: 'Alice', from: 1, to: 5 })
  const b = structuredClone(a)
  b.corpsTexte = JSON.parse(JSON.stringify(b.corpsTexte).replace('Texte conservé.', 'Texte conservé. Suite.'))
  expect(locale(a, b)).toBe(true)
  b.annotations[2].pseudo = 'Lieu B'
  expect(locale(a, b)).toBe(false)
  b.annotations[2].pseudo = 'Lieu A'
  a.annotations[2].to = b.annotations[2].to = 21
  expect(locale(a, b)).toBe(false)
})

test('les notes liées et les identifiants ambigus conservent le parcours protégé', () => {
  for (const modifier of [
    ecarts.participation,
    (e: EntretienFichier) => e.notes!.push({ ...e.notes![0] }),
    (e: EntretienFichier) => e.annotations.push({ ...e.annotations[1] }),
  ]) {
    const a = source()
    modifier(a)
    const b = structuredClone(a)
    b.notes![0].corps = 'Correction'
    expect(locale(a, b)).toBe(false)
  }
  expect(correctionLocaleWebDAV('', JSON.stringify(source()))).toBe(false)
  expect(correctionLocaleWebDAV(JSON.stringify(source()), '{')).toBe(false)
})
