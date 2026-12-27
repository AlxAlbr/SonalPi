import { expect, test } from 'vitest'
import { etagWebDAVFort, idWebDAVSain } from '../../src/main/webdav/validation'

test('la version attendue est celle du client, sans guillemets ni préfixe faible', () => {
  expect(etagWebDAVFort('version-1')).toBe(true)
  for (const valeur of [null, undefined, 1, '', 'W/abc', 'w/abc', '"abc"', 'a"b', 'a\rb', 'a\nb']) {
    expect(etagWebDAVFort(valeur)).toBe(false)
  }
})

test('un identifiant WebDAV désigne un seul segment du chemin', () => {
  expect(idWebDAVSain('entretien.1')).toBe(true)
  for (const valeur of ['', '.', '..', 'a/b', 'a\\b', 'a\0b']) expect(idWebDAVSain(valeur)).toBe(false)
})
