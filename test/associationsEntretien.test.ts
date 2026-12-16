import { expect, test } from 'vitest'
import { casDeLEntretien, recueilsDeLEntretien } from '../src/renderer/editor/associationsEntretien'
import type { Cas, RegleCas } from '../src/shared/corpus/cas'
import type { Recueil } from '../src/shared/corpus/recueils'
import { debutBloc } from '../src/shared/entretien/positions'
import { FORMAT_VERSION, type EntretienFichier, type Variable } from '../src/shared/format'

const date = '2026-12-16T10:00:00.000Z'
const textes = ['Question.', 'Karine habite Lyon.', 'Paul répond.']
const debuts = textes.map((_, index) => debutBloc(textes.map((texte) => texte.length), index))

const source: EntretienFichier = {
  formatVersion: FORMAT_VERSION, lastModified: date,
  corpsTexte: {
    type: 'doc',
    content: textes.map((texte, index) => ({ type: 'paragraph', attrs: { loc: index + 1 }, content: [{ type: 'text', text: texte }] })),
  },
  annotations: [], ancres: [],
  reperesPassages: [
    { id: 'karine', from: debuts[1], to: debuts[1] + textes[1].length },
    { id: 'paul', from: debuts[2], to: debuts[2] + textes[2].length },
    { id: 'efface', from: 5, to: 5 },
  ],
  participations: [
    { id: 'loc-1', index: 1, nom: 'Enquêtrice', interviewer: true, valeursLoc: {}, locuteurRef: null },
    { id: 'loc-2', index: 2, nom: 'Karine', valeursLoc: { statut: 'salariee' }, locuteurRef: 'p1' },
    { id: 'loc-3', index: 3, nom: 'Paul', valeursLoc: {}, locuteurRef: 'p2' },
  ],
  meta: { valeursGen: { site: 'lyon' }, audioRef: null },
}
const commun = { entretienId: 'e1', titre: 'Entretien 1', source }
const variables = [
  { id: 'statut', lib: 'Statut', portee: 'participation', modalites: [{ id: 'salariee', lib: 'Salariée' }] },
  { id: 'site', lib: 'Site', portee: 'entretien', modalites: [{ id: 'lyon', lib: 'Lyon' }] },
] as unknown as Variable[]

function cas(id: string, regles: RegleCas[], passages: Array<[entretienId: string, repereId: string]> = []): Cas {
  return {
    id, nom: id, memo: '', creeLe: date, modifieLe: date, regles,
    rattachements: passages.map(([entretienId, repereId], rang) => ({
      id: `r${rang}`, source: { entretienId, repereId }, provenance: 'manuel', creeLe: date,
    })),
  }
}
const lire = (...liste: Cas[]) => casDeLEntretien({ ...commun, variables, cas: Object.fromEntries(liste.map((c) => [c.id, c])) })

test('un cas montre ses passages choisis dans l’entretien, dans l’ordre du texte', () => {
  const [seul, ...autres] = lire(
    cas('Zoé', [], [['e1', 'paul'], ['e2', 'ailleurs'], ['e1', 'karine'], ['e1', 'efface']]),
    cas('Ailleurs', [], [['e2', 'karine']]),
    cas('Vide', []),
  )
  expect(autres).toEqual([])
  expect(seul).toMatchObject({ nom: 'Zoé', automatique: '', introuvables: ['r3'] })
  expect(seul.passages.map(({ repereId, texte, locuteurs }) => [repereId, texte, locuteurs])).toEqual([
    ['karine', 'Karine habite Lyon.', ['Karine']],
    ['paul', 'Paul répond.', ['Paul']],
  ])
})

test('ce qu’un cas réunit de lui-même tient en une phrase', () => {
  const resultat = lire(
    cas('a personnes', [{ type: 'locuteurs', membres: [
      { locuteurId: 'p1', inclureEnqueteurs: false }, { locuteurId: 'p2', inclureEnqueteurs: false },
      { locuteurId: 'absente', inclureEnqueteurs: false },
    ] }]),
    cas('b entretien', [{ type: 'entretiens', entretienIds: ['e1', 'e2'] }]),
    cas('c statut', [{ type: 'modalite', variableId: 'statut', modaliteId: 'salariee', portee: 'participation', inclureEnqueteurs: false }]),
    cas('d site', [{ type: 'modalite', variableId: 'site', modaliteId: 'lyon', portee: 'entretien' }]),
    // Ni la personne ni l'entretien ne sont d'ici : ces cas ne sont pas listés.
    cas('e absente', [{ type: 'locuteur', locuteurId: 'absente', inclureEnqueteurs: false }]),
    cas('f ailleurs', [{ type: 'entretiens', entretienIds: ['e2'] }]),
  )
  expect(resultat.map(({ nom, automatique }) => [nom, automatique])).toEqual([
    ['a personnes', 'Toutes les paroles de Karine et Paul'],
    ['b entretien', 'Tout l’entretien'],
    ['c statut', 'Toutes les paroles de Karine'],
    ['d site', 'Tout l’entretien'],
  ])
  expect(resultat.flatMap((c) => c.passages)).toEqual([])
})

test('un recueil montre ses passages de l’entretien et leur commentaire', () => {
  const passage = (id: string, entretienId: string, repereId: string, commentaireEditorial = '') =>
    ({ id, type: 'passage' as const, source: { entretienId, repereId }, commentaireEditorial })
  const recueil = (id: string, items: Recueil['items']): Recueil =>
    ({ id, nom: id, creeLe: date, modifieLe: date, modeTexte: 'pseudonymise', items })
  const resultat = recueilsDeLEntretien({ ...commun, recueils: {
    citations: recueil('citations', [
      { id: 't', type: 'titre', niveau: 1, libelle: 'Partie' },
      passage('i1', 'e1', 'paul'), passage('i2', 'e1', 'karine', ' À citer '), passage('i3', 'e2', 'x'), passage('i4', 'e1', 'disparu'),
    ]),
    autre: recueil('autre', [passage('i5', 'e2', 'karine')]),
  } })
  expect(resultat).toHaveLength(1)
  expect(resultat[0]).toMatchObject({ nom: 'citations', introuvables: ['i4'] })
  expect(resultat[0].passages.map(({ id, commentaire }) => [id, commentaire])).toEqual([['i2', 'À citer'], ['i1', '']])
})
