import { expect, test } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { textePseudonymise } from '../src/renderer/editor/copiePseudonymisee'
import type { Annotation } from '../src/shared/entretien/annotation'

const schema = new Schema({
  nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} },
})
// « Bonjour Karine de Lyon. » puis « Merci Karine. »
const doc = schema.node('doc', null, [
  schema.node('paragraph', null, [schema.text('Bonjour Karine de Lyon.')]),
  schema.node('paragraph', null, [schema.text('Merci Karine.')]),
])
const pos = (paragraphe: number, mot: string) => {
  let debut = 0
  let trouve = -1
  doc.forEach((node, offset, index) => {
    if (index === paragraphe) {
      debut = offset + 1
      trouve = node.textContent.indexOf(mot)
    }
  })
  return { from: debut + trouve, to: debut + trouve + mot.length }
}
const anon = (id: string, plage: { from: number; to: number }, extra: Partial<Annotation> = {}): Annotation => ({
  id, type: 'anon', auteur: '', etat: 'anonymise', ...plage, ...extra,
})

test('les occurrences anonymisées sont copiées comme elles sont affichées', () => {
  const annotations = [
    anon('a1', pos(0, 'Karine'), { pseudo: 'Mme M.' }),
    anon('a2', pos(0, 'Lyon'), { etat: 'exception', pseudo: 'Ville' }),
    anon('a3', pos(1, 'Karine'), { pseudo: 'Mme M.' }),
  ]
  expect(textePseudonymise(doc, annotations, 1, doc.content.size - 1))
    .toBe('Bonjour [Mme M.] de Lyon.\nMerci [Mme M.].')
})

test('une sélection partielle ne laisse jamais passer le nom réel', () => {
  const karine = pos(0, 'Karine')
  const annotations = [anon('a1', karine, { pseudo: 'Mme M.' })]
  expect(textePseudonymise(doc, annotations, karine.from + 2, karine.to + 3)).toBe('[Mme M.] de')
  // Sans pseudo, l'occurrence est masquée à l'écran : rien n'est copié à sa place.
  expect(textePseudonymise(doc, [anon('a1', karine)], 1, karine.to)).toBe('Bonjour ')
})

test('une occurrence incluse dans une plus large ne double pas le pseudo', () => {
  const large = { from: pos(0, 'Karine').from, to: pos(0, 'Lyon').to }
  const annotations = [anon('incluse', pos(0, 'Karine'), { pseudo: 'X' }), anon('large', large, { pseudo: 'Mme M. de Ville' })]
  expect(textePseudonymise(doc, annotations, 1, pos(0, 'Lyon.').to)).toBe('Bonjour [Mme M. de Ville].')
})
