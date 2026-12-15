import { describe, expect, test } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { FORMAT_VERSION, type EntretienFichier } from '../src/shared/format'
import { squeletteCorpus } from '../src/shared/corpus/squelette'
import { inventorierRetraitAliasAnon, preparerRetraitAliasAnon, type DemandeRetraitAliasAnon } from '../src/shared/corpus/retraitAliasAnon'
import { CorpusStore } from '../src/main/corpusStore'
import { RetraitsAliasAnon } from '../src/main/retraitsAliasAnon'

/** Règle « Lyon / Lyons » → Ville ; les décisions liées portent sur les deux graphies. */
function fixture() {
  const corpus = squeletteCorpus('Retrait d’alias synthétique')
  corpus.reglesAnon = { ville: { id: 'ville', entite: ['Lyon', 'Lyons'], pseudos: ['Ville'], categorie: 'LOC' } }
  const texte = 'Lyon. Lyons. Lyons. Lyons.'
  const positions = [...texte.matchAll(/Lyons?/g)].map((m) => ({ from: m.index + 1, to: m.index + 1 + m[0].length }))
  const data: EntretienFichier = { formatVersion: FORMAT_VERSION, lastModified: '2026-11-27T00:00:00.000Z',
    corpsTexte: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: texte }] }] },
    annotations: [
      { id: 'a0', type: 'anon', ...positions[0], auteur: 't', pseudo: 'Ville', etat: 'anonymise', regle: 'ville' },
      { id: 'a1', type: 'anon', ...positions[1], auteur: 't', pseudo: 'Ville', etat: 'anonymise', regle: 'ville' },
      { id: 'a2', type: 'anon', ...positions[2], auteur: 't', pseudo: 'Ville', etat: 'exception', regle: 'ville' },
      // Décision indépendante sur la même graphie : jamais attribuée à la règle.
      { id: 'a3', type: 'anon', ...positions[3], auteur: 't', pseudo: 'Autre', etat: 'anonymise' },
    ],
    ancres: [], meta: { valeursGen: {}, audioRef: null }, participations: [] }
  const sources = ['e1', 'e2'].map((id) => {
    corpus.membership[id] = { titre: `Entretien ${id}`, date: null, lastModified: data.lastModified }
    return { id, titre: `Entretien ${id}`, data: structuredClone(data) }
  })
  sources[1].data.annotations = []
  corpus.ordreEntretiens = ['e1', 'e2']
  const demande = (mode: DemandeRetraitAliasAnon['mode'], alias = 'Lyons'): DemandeRetraitAliasAnon => ({ regleAvant: structuredClone(corpus.reglesAnon.ville), alias, mode })
  return { corpus, sources, demande }
}

describe('retrait d’un alias', () => {
  test('bilan : seules les décisions liées posées sur cet alias comptent', () => {
    const f = fixture(), i = inventorierRetraitAliasAnon(f.corpus, f.sources, f.demande('conserver'))
    expect(i.faisable).toBe(true)
    expect(i.bilan).toEqual({ decisions: 2, anonymisees: 1, exceptions: 1, entretiens: 1, mode: 'conserver' })
    expect(i.entretiens[0].passages.map((p) => p.annotationId)).toEqual(['a1', 'a2'])
  })
  test('conserver : décisions gardées, détachées de la règle et mémorisées localement', () => {
    const f = fixture(), r = preparerRetraitAliasAnon(f.corpus, f.sources, f.demande('conserver'))
    expect(r.corpusApres.reglesAnon.ville.entite).toEqual(['Lyon'])
    const apres = r.entretiens[0].apres
    expect(apres.annotations.map((a) => [a.id, a.regle, a.etat])).toEqual([
      ['a0', 'ville', 'anonymise'], ['a1', undefined, 'anonymise'], ['a2', undefined, 'exception'], ['a3', undefined, 'anonymise']])
    expect(apres.definitionsAnonLocales).toEqual([{ entite: ['Lyons'], pseudos: ['Ville'], categorie: 'LOC', etat: 'declaration' }])
    expect(r.entretiens).toHaveLength(1)
  })
  test('retirer : décisions de l’alias enlevées, le reste intact', () => {
    const f = fixture(), r = preparerRetraitAliasAnon(f.corpus, f.sources, f.demande('retirer'))
    expect(r.corpusApres.reglesAnon.ville.entite).toEqual(['Lyon'])
    expect(r.entretiens[0].apres.annotations.map((a) => a.id)).toEqual(['a0', 'a3'])
    expect(r.entretiens[0].apres.definitionsAnonLocales).toBeUndefined()
  })
  test('alias sans usage : seule la règle change', () => {
    const f = fixture(), r = preparerRetraitAliasAnon(f.corpus, f.sources.slice(1), f.demande('retirer'))
    expect(r.entretiens).toEqual([]); expect(r.corpusApres.reglesAnon.ville.entite).toEqual(['Lyon'])
  })
  test('une définition locale différente bloque « conserver », pas « retirer »', () => {
    const f = fixture()
    f.sources[0].data.definitionsAnonLocales = [{ entite: ['Lyons'], pseudos: ['Cité'], etat: 'declaration' }]
    const i = inventorierRetraitAliasAnon(f.corpus, f.sources, f.demande('conserver'))
    expect(i.faisable).toBe(false); expect(i.obstacles.map((o) => o.code)).toEqual(['definition-locale-differente'])
    expect(inventorierRetraitAliasAnon(f.corpus, f.sources, f.demande('retirer')).faisable).toBe(true)
  })
  test.each([
    ['dernier alias', (f: ReturnType<typeof fixture>) => { f.corpus.reglesAnon.ville.entite = ['Lyons'] }, 'au moins un alias'],
    ['définition périmée', (f: ReturnType<typeof fixture>) => { f.corpus.reglesAnon.ville.pseudos = ['Cité'] }, 'a changé'],
    ['alias inconnu', null, 'n’appartient plus'],
  ] as const)('refus : %s', (_cas, preparer, message) => {
    const f = fixture()
    let demande = f.demande('retirer')
    if (preparer) { preparer(f); if (_cas === 'dernier alias') demande = { ...demande, regleAvant: structuredClone(f.corpus.reglesAnon.ville) } }
    else demande = f.demande('retirer', 'Paris')
    expect(() => inventorierRetraitAliasAnon(f.corpus, f.sources, demande)).toThrow(message)
  })
})

describe('service local', () => {
  test('bilan puis application : entretiens puis règle écrits, refus si un fichier change entre-temps', () => {
    const f = fixture(), dir = mkdtempSync(join(tmpdir(), 'retrait-alias-'))
    try {
      mkdirSync(join(dir, 'entretiens'))
      writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(f.corpus))
      f.sources.forEach((s) => writeFileSync(join(dir, `entretiens/${s.id}.json`), JSON.stringify(s.data)))
      const store = new CorpusStore(dir); store.ouvrir()
      const service = new RetraitsAliasAnon({ store: () => store, local: () => true })
      const premier = service.preparer(f.demande('retirer'))
      writeFileSync(join(dir, 'entretiens/e1.json'), JSON.stringify({ ...f.sources[0].data, annotations: [] }))
      expect(() => service.appliquer(premier.token, true)).toThrow('a changé')
      writeFileSync(join(dir, 'entretiens/e1.json'), JSON.stringify(f.sources[0].data))
      const apercu = service.preparer(f.demande('retirer'))
      expect(() => service.appliquer(apercu.token, false)).toThrow()
      const second = service.preparer(f.demande('retirer'))
      expect(service.appliquer(second.token, true)).toMatchObject({ decisions: 2, mode: 'retirer' })
      expect(JSON.parse(readFileSync(join(dir, 'corpus.crp'), 'utf8')).reglesAnon.ville.entite).toEqual(['Lyon'])
      expect(JSON.parse(readFileSync(join(dir, 'entretiens/e1.json'), 'utf8')).annotations.map((a: { id: string }) => a.id)).toEqual(['a0', 'a3'])
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  test('corpus non local : refusé', () => {
    const service = new RetraitsAliasAnon({ store: () => { throw new Error('non lu') }, local: () => false })
    expect(() => service.preparer(fixture().demande('retirer'))).toThrow('Le retrait d’un alias n’est pas disponible pour ce corpus.')
  })
})
