import { afterEach, describe, expect, test } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CorpusStore } from '../src/main/corpusStore'
import { sommetsThemes } from '../src/shared/corpus/categories'
import type { EntretienFichier, PayloadEntretien } from '../src/shared/format'

const dossiers: string[] = []
afterEach(() => { for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true }) })

/** Trois thèmes (dont un sous-thème) et trois variables ; l'entretien utilise `a`, `b` et les variables `x`, `y`. */
function banc() {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-definitions-lot-'))
  dossiers.push(dir)
  const store = new CorpusStore(dir)
  store.ouvrir()
  const a = store.ajouterCategorie('A').id
  const enfant = store.ajouterCategorie('Enfant de A', a).id
  const b = store.ajouterCategorie('B').id
  const c = store.ajouterCategorie('C').id
  const [x, y, z] = ['X', 'Y', 'Z'].map((lib) => store.ajouterVariable(lib, 'entretien').id)
  const modalite = (v: string) => store.ajouterModalite(v, 'Oui').variables[v].modalites[0].id
  const payload: PayloadEntretien = {
    corpsTexte: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bonjour' }] }] },
    annotations: [a, b, c].map((code, i) => ({ id: `n${i}`, type: 'codage' as const, code, from: 1, to: 3, auteur: 'test' })),
    ancres: [], participations: [],
    meta: { valeursGen: { [x]: modalite(x), [y]: modalite(y), [z]: modalite(z) }, audioRef: null },
  }
  const id = store.importerEntretien('Un', payload, []).id
  const lire = (): EntretienFichier => JSON.parse(readFileSync(join(dir, 'entretiens', `${id}.json`), 'utf8'))
  return { store, a, enfant, b, c, x, y, z, id, lire }
}

describe('définitions modifiées en lot', () => {
  test('une même taille s’applique à tous les thèmes visés, et se retire de même', () => {
    const { store, a, b, c } = banc()
    const avec = store.modifierCategorie([a, b], { taille: 24 }).codebook
    expect([avec[a].taille, avec[b].taille, avec[c].taille]).toEqual([24, 24, undefined])
    const sans = store.modifierCategorie([a, b], { taille: undefined }).codebook
    expect([sans[a].taille, sans[b].taille]).toEqual([undefined, undefined])
  })

  test('supprimer plusieurs thèmes retire leurs codages et garde les autres', () => {
    const { store, a, enfant, b, c, lire } = banc()
    const r = store.supprimerCategorie([a, b], undefined, true)
    expect(r.ok).toBe(true)
    const { codebook } = store.ouvrir()
    expect(codebook[a]).toBeUndefined()
    expect(codebook[b]).toBeUndefined()
    expect(codebook[enfant].parent).toBeNull()
    expect(lire().annotations.map((n) => n.type === 'codage' && n.code)).toEqual([c])
  })

  test('un seul thème utilisé suffit à refuser tout le lot sans confirmation des codages', () => {
    const { store, enfant, b, lire } = banc()
    expect(store.supprimerCategorie([enfant, b])).toEqual({ ok: false, usages: 1 })
    expect(store.ouvrir().codebook[enfant]).toBeDefined()
    expect(lire().annotations).toHaveLength(3)
  })

  test('déplacer une branche cochée en entier conserve sa hiérarchie', () => {
    const { store, a, enfant, b, c } = banc()
    const { codebook } = store.migrerCategorie([a, enfant, b], c)
    expect([codebook[a].parent, codebook[b].parent]).toEqual([c, c])
    expect(codebook[enfant].parent).toBe(a)
    expect(codebook[a].ordre).toBeLessThan(codebook[b].ordre)
  })

  test('les thèmes sans ancêtre coché sont les seuls à déplacer', () => {
    const themes = [{ id: 'a', parent: null }, { id: 'b', parent: 'a' }, { id: 'c', parent: 'b' }, { id: 'd', parent: null }]
    expect(sommetsThemes(themes, ['a', 'c', 'd'])).toEqual(['a', 'd'])
    expect(sommetsThemes(themes, ['c'])).toEqual(['c'])
  })

  test('supprimer plusieurs variables efface leurs valeurs et garde les autres', () => {
    const { store, x, y, z, lire } = banc()
    expect(store.supprimerVariable([x, y])).toEqual({ ok: false, usages: 2 })
    expect(Object.keys(lire().meta.valeursGen)).toHaveLength(3)
    expect(store.supprimerVariable([x, y], undefined, true).ok).toBe(true)
    expect(Object.keys(store.ouvrir().variables)).toEqual([z])
    expect(Object.keys(lire().meta.valeursGen)).toEqual([z])
  })

  test('le statut privé et les modalités collées s’enregistrent ensemble, dans l’ordre', () => {
    const { store, x, y, z } = banc()
    const { variables } = store.modifierVariable([x, z], { priv: true })
    expect([variables[x].priv, variables[y].priv, variables[z].priv]).toEqual([true, false, true])
    const modalites = store.ajouterModalite(y, ['Non', 'Peut-être']).variables[y].modalites
    expect(modalites.map((m) => [m.mExport, m.lib])).toEqual([[1, 'Oui'], [2, 'Non'], [3, 'Peut-être']])
  })

  test('les usages de toutes les variables se lisent d’un coup, sans l’entretien ouvert', () => {
    const { store, x, id } = banc()
    expect(store.usagesVariables()[x]).toEqual({ valeurs: 1, cas: 0 })
    expect(store.usagesVariables(id)[x]).toEqual({ valeurs: 0, cas: 0 })
    expect(store.usagesParCategorie(id)).toEqual({})
  })
})
