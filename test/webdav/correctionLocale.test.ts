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
  creationFalsifiee: e => { e.notes![0].creeLe = 'autre' },
  champNoteInconnu: e => { Object.assign(e.notes![0], { futur: true }) },
  champNotesRetire: e => { delete e.notes },
  position: e => { e.annotations[1].from++ },
  repère: e => { e.reperesPassages = [{ id: 'r', from: 1, to: 2 }] },
  ancre: e => { e.ancres[0].pos++ },
  auteur: e => { e.annotations[1].auteur = 'Bernard' },
  decalageIncoherent: e => { e.corpsTexte = JSON.parse(JSON.stringify(e.corpsTexte).replace('Texte', 'Autre texte')) },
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

test('avec invalidation des anciens envois, les usages indépendants peuvent être combinés', () => {
  const a = source(), b = source()
  const comparer = () => correctionLocaleWebDAV(JSON.stringify(a), JSON.stringify(b), true)
  b.annotations.push({ ...a.annotations[0], code: 'nouveau', id: 'premier', from: 7, to: 14 })
  expect(comparer()).toBe(true)
  b.annotations[0].code = 'autre'
  expect(comparer()).toBe(true)
  b.meta.valeursGen.v = 'autre'
  expect(comparer()).toBe(true)
  b.notes![0].categorieId = 'nouvelle'
  b.notes![0].modifieLe = new Date().toISOString()
  expect(comparer()).toBe(true)
  expect(locale(a, b)).toBe(false)
  a.participations = b.participations = [{ id: 'voix', nom: 'Alice', index: 1, locuteurRef: null, valeursLoc: {} }]
  b.notes![0].participationIds = ['voix']
  expect(comparer()).toBe(true)
  b.participations = []
  expect(comparer()).toBe(false)
})

test('les valeurs locales sont indépendantes seulement si la voix reste identique et les anciens envois sont invalidés', () => {
  const a = source()
  a.participations.push({ id: 'voix', nom: 'Alice', index: 1, locuteurRef: null, valeursLoc: {} })
  const b = structuredClone(a)
  b.participations[0].valeursLoc.equipe = 'jour'
  const comparer = (avant = a, apres = b) => correctionLocaleWebDAV(JSON.stringify(avant), JSON.stringify(apres), true)
  expect(locale(a, b)).toBe(false)
  expect(comparer()).toBe(true)
  expect(comparer(b, a)).toBe(true)
  for (const patch of [{ id: 'autre' }, { nom: 'Autre nom' }, { locuteurRef: 'autre' }, { interviewer: true }, { pseudo: 'A' }]) {
    const candidat = structuredClone(b)
    Object.assign(candidat.participations[0], patch)
    expect(comparer(a, candidat)).toBe(false)
  }
})

test('sans invalidation garantie, la réaffectation ne peut viser qu’un thème déjà présent, sans déplacer le passage', () => {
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

function paragraphe(text: string, loc: number | null = null) {
  return { type: 'paragraph', attrs: { loc }, content: [{ type: 'text', text }] }
}

test('corrections de plusieurs paragraphes : les plages suivent les décalages cumulés sans changer de voix', () => {
  const a = source()
  a.corpsTexte = { type: 'doc', content: [paragraphe('Texte'), paragraphe('Voici Alice.'), paragraphe('Suite')] }
  a.annotations.push({ id: 'alice', type: 'anon', auteur: 'Max', regle: 'nom', pseudo: 'A', etat: 'anonymise', from: 14, to: 19 })
  a.ancres.push({ pos: 8, t: 1 }, { pos: 22, t: 2 })
  a.reperesPassages = [{ id: 'r', from: 14, to: 27 }]
  const b = structuredClone(a)
  b.corpsTexte = { type: 'doc', content: [paragraphe('Texte 😃'), paragraphe('Ici Alice.'), paragraphe('Suite')] }
  b.annotations[2].from++; b.annotations[2].to++
  b.ancres[1].pos += 3; b.ancres[2].pos++
  b.reperesPassages = [{ id: 'r', from: 15, to: 28 }]
  expect(locale(a, b)).toBe(true)
  expect(locale(b, a)).toBe(true)
  const refuser = (modifier: (e: EntretienFichier) => void) => {
    const candidat = structuredClone(b)
    modifier(candidat)
    expect(locale(a, candidat)).toBe(false)
  }
  refuser(e => { e.ancres[2].pos-- })
  refuser(e => { e.annotations[2].pseudo = 'B' })
  const exception = structuredClone(b)
  exception.annotations[2].etat = 'exception'
  expect(locale(a, exception)).toBe(true)
  refuser(e => { e.annotations[2].etat = 'exception'; e.annotations[2].auteur = 'autre' })
  refuser(e => { e.annotations[2].regle = 'autre' })
  refuser(e => { e.reperesPassages![0].id = 'nouveau' })
  refuser(e => { e.reperesPassages![0].to++ })
  refuser(e => { e.reperesPassages = [] })
  refuser(e => { e.corpsTexte = { type: 'doc', content: [paragraphe('Texte 😃'), paragraphe('Ici Alice.', 1), paragraphe('Suite')] } })
  refuser(e => { e.corpsTexte = { type: 'doc', content: [paragraphe('Texte 😃'), paragraphe('Ici Alice.'), paragraphe('Suite'), paragraphe('Autre')] } })
})

test('sur la borne d’insertion, l’ancre reste en place et le début du passage suit le texte', () => {
  const a = source()
  a.reperesPassages = [{ id: 'repere', from: 1, to: 5 }]
  const b = structuredClone(a)
  b.corpsTexte = { type: 'doc', content: [paragraphe('Avant. Texte conservé.')] }
  for (const plage of [...b.annotations, ...b.reperesPassages!]) { plage.from += 7; plage.to += 7 }
  expect(locale(a, b)).toBe(true)
  b.ancres[0].pos = 8
  expect(locale(a, b)).toBe(false)
  b.ancres[0].pos = 1
  b.reperesPassages![0].from = 1
  expect(locale(a, b)).toBe(false)
})

test('la comparaison des extraits liés tient compte des retours et des paragraphes traversés', () => {
  const a = source()
  a.corpsTexte = { type: 'doc', content: [paragraphe('Texte'), paragraphe('conservé.')] }
  a.annotations.push({ id: 'nom', auteur: 'Max', type: 'anon', regle: 'nom', pseudo: 'A', from: 1, to: 16 })
  const b = structuredClone(a)
  b.corpsTexte = { type: 'doc', content: [paragraphe('Texte'), paragraphe('conservé. Suite.')] }
  expect(locale(a, b)).toBe(true)
  b.corpsTexte = { type: 'doc', content: [paragraphe('Texte'), paragraphe('conserve. Suite.')] }
  expect(locale(a, b)).toBe(false)
})

test('un passage supprimé reste repérable par son identifiant, même vide', () => {
  const a = source()
  a.corpsTexte = { type: 'doc', content: [paragraphe('Texte conservé.')] }
  a.reperesPassages = [{ id: 'r', from: 1, to: 6 }]
  const b = structuredClone(a)
  b.corpsTexte = { type: 'doc', content: [paragraphe('conservé.')] }
  for (const plage of [...b.annotations, ...b.reperesPassages!]) plage.to = 1
  expect(locale(a, b)).toBe(true)
  expect(locale(b, a)).toBe(false)
  b.reperesPassages!.push({ id: 'r', from: 1, to: 1 })
  expect(locale(a, b)).toBe(false)
})

test.each(['anonymise', 'exception'] as const)('le texte couvert par une règle reste contrôlé même sans décalage : %s', etat => {
  const a = source()
  a.annotations.push({ id: 'pseudo', type: 'anon', regle: 'ville', pseudo: 'Lieu A', etat, auteur: 'Alice', from: 7, to: 15 })
  const b = structuredClone(a)
  b.corpsTexte = { type: 'doc', content: [paragraphe('Titre conservé.')] }
  expect(locale(a, b)).toBe(true)
  b.corpsTexte = { type: 'doc', content: [paragraphe('Texte conservés.')] }
  b.annotations[2].to++
  expect(locale(a, b)).toBe(false)
  b.corpsTexte = { type: 'doc', content: [paragraphe('Texte conserver.')] }
  expect(locale(a, b)).toBe(false)
  b.annotations[2].to--
  b.corpsTexte = { type: 'doc', content: [paragraphe('Texte conserve.')] }
  expect(locale(a, b)).toBe(false)
})

test('une règle locale peut être appliquée, modifiée et remise en chantier sans toucher au corpus', () => {
  const a = source()
  a.brouillonsAnon = [{ entite: 'Texte', pseudo: 'A' }]
  a.definitionsAnonLocales = []
  a.pseudosDeclares = {}
  const b = structuredClone(a)
  b.brouillonsAnon = []
  b.definitionsAnonLocales = [{ etat: 'declaration', entite: ['Texte'], pseudos: ['A', 'B'] }]
  b.pseudosDeclares = { texte: ['A', 'B'] }
  b.annotations.push({ id: 'local', type: 'anon', auteur: 'Max', pseudo: 'A', etat: 'anonymise', from: 1, to: 6 })
  expect(locale(a, b)).toBe(true)
  expect(locale(b, a)).toBe(true)
  const c = structuredClone(b)
  c.annotations[2].pseudo = 'B'
  c.annotations[2].etat = 'exception'
  expect(locale(b, c)).toBe(true)
  expect(locale(c, b)).toBe(true)
  c.definitionsAnonLocales![0].remplaceRegle = 'autorite'
  expect(locale(b, c)).toBe(false)
  expect(locale(c, b)).toBe(false)
  delete c.definitionsAnonLocales![0].remplaceRegle
  Object.assign(c.definitionsAnonLocales![0], { futur: true })
  expect(locale(b, c)).toBe(false)
})

test('la répétition d’un nom déjà traité ne crée pas de nouvelle cible de retrait', () => {
  const a = source()
  a.corpsTexte = { type: 'doc', content: [paragraphe('Alice Alice Anne')] }
  const choix = { id: 'prenom', type: 'anon' as const, regle: 'nom', auteur: 'Max', from: 1, to: 6, pseudo: 'A' }
  a.annotations.push(choix)
  const b = structuredClone(a)
  b.annotations.push({ ...choix, id: 'b', from: 7, to: 12 })
  expect(locale(a, b)).toBe(true)
  expect(locale(b, a)).toBe(true)
  const c = structuredClone(b)
  c.annotations[3].etat = 'exception'
  expect(locale(a, c)).toBe(true)
  expect(locale(c, b)).toBe(true)
  expect(locale(b, c)).toBe(true)
  delete c.annotations[3].pseudo
  expect(locale(a, c)).toBe(true)
  expect(locale(c, b)).toBe(true)
  for (const patch of [{ regle: 'autre' }, { from: 13, to: 17 }, { pseudo: 'B' }, { etat: 'exception', pseudo: 'B' },
    { futur: 1 }, { id: 'a' }, { etat: 'inconnu' }, { pseudo: '' }, { from: 12 }, { auteur: 1 }]) {
    const mixte = structuredClone(b)
    mixte.notes![0].corps = 'Note corrigée'
    Object.assign(mixte.annotations[3], patch)
    expect(correctionLocaleWebDAV(JSON.stringify(a), JSON.stringify(mixte), true), JSON.stringify(patch)).toBe(false)
  }
})

test('annoncer chaque règle concernée une seule fois, seulement si la révision complète est admissible', () => {
  const a = source()
  a.corpsTexte = { type: 'doc', content: [paragraphe('Alice Alice Anne')] }
  const b = structuredClone(a)
  const choix = { id: 'a1', type: 'anon' as const, regle: 'nom', auteur: 'Max', from: 1, to: 6, pseudo: 'A' }
  b.annotations.push(choix, { ...choix, id: 'a2', from: 7, to: 12 }, { ...choix, id: 'a3', regle: 'autre', from: 13, to: 17, etat: 'exception' })
  const regles = new Set<string>()
  expect(correctionLocaleWebDAV(JSON.stringify(a), JSON.stringify(b), false, regles)).toBe(false)
  expect(regles.size).toBe(0)
  expect(correctionLocaleWebDAV(JSON.stringify(a), JSON.stringify(b), true, regles)).toBe(true)
  expect([...regles]).toEqual(['nom', 'autre'])
  b.participations.push({ id: 'voix', nom: 'Max', index: 1, locuteurRef: null, valeursLoc: {} })
  expect(correctionLocaleWebDAV(JSON.stringify(a), JSON.stringify(b), true, new Set())).toBe(false)
})

test('une exception est concernée par le retrait mais ne suffit pas pour un premier usage actif lors du renommage', () => {
  const a = source()
  a.annotations.push({ id: 'prenom', type: 'anon', regle: 'nom', auteur: 'Max', from: 1, to: 6, pseudo: 'A', etat: 'exception' })
  const b = structuredClone(a)
  b.annotations[2].etat = 'anonymise'
  const regles = new Set<string>()
  expect(correctionLocaleWebDAV(JSON.stringify(a), JSON.stringify(b), true, regles)).toBe(true)
  expect([...regles]).toEqual(['nom'])
  expect(locale(b, a)).toBe(true)
  expect(locale(a, b)).toBe(false)
  expect(locale(a, source())).toBe(true)
  expect(locale(source(), a)).toBe(false)
  expect(locale(source(), b)).toBe(false)
})

test('une exception inchangée est admise, mais pas un choix inédit ni un changement du texte couvert', () => {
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

test.each([{ corps: 'Correction' }, { titre: 'Nouveau titre' }, { statut: 'public' }, { date: '2025-03-15' }, { participationIds: [] }])(
  'modifier une note liée sans créer de nouvel usage : %o', patch => {
    const a = source()
    a.participations.push({ id: 'voix', nom: 'Alice', index: 1, locuteurRef: null, valeursLoc: {} })
    a.notes![0].participationIds = ['voix']
    const b = structuredClone(a)
    Object.assign(b.notes![0], patch, { modifieLe: new Date().toISOString() })
    expect(locale(a, b)).toBe(true)
    expect(locale(b, a)).toBe(true)
  })

test('créer la première note, en ajouter une, les réordonner et les supprimer', () => {
  const vide = source(), une = source(), deux = source()
  delete vide.notes
  deux.notes = [{ ...une.notes![0], id: 'autre', categorieId: 'essai' }, { ...une.notes![0], rang: 1 }]
  for (const [a, b] of [[vide, une], [une, deux]]) {
    expect(locale(a, b)).toBe(false)
    expect(correctionLocaleWebDAV(JSON.stringify(a), JSON.stringify(b), true)).toBe(true)
  }
  const inverse = structuredClone(deux)
  inverse.notes!.reverse().forEach((n, i) => { n.rang = i })
  expect(locale(deux, inverse)).toBe(true)
  expect(locale(deux, une)).toBe(true)
  expect(locale(une, { ...une, notes: [] })).toBe(true)
  inverse.notes![0].id = inverse.notes![1].id
  expect(correctionLocaleWebDAV(JSON.stringify(deux), JSON.stringify(inverse), true)).toBe(false)
})

test('les identifiants ambigus conservent le parcours protégé', () => {
  for (const modifier of [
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
