import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { afterEach, expect, test, vi } from 'vitest'
import { lireEntretiensMiroir } from '../src/main/distant/lecturesMiroir'
import { MiroirDistant } from '../src/main/distant/miroir'
import { MiroirWebDAV } from '../src/main/distant/miroirWebDAV'
import { SuiviOuvertureDistante } from '../src/main/distant/suiviOuverture'
import { ClientGitLab, autorisationOAuth } from '../src/main/gitlab/client'
import { LecteurGitLab } from '../src/main/gitlab/lecture'
import { ClientWebDAV, ErreurHttp } from '../src/main/webdav/client'
import { ServeurWebDAVMemoire } from './webdav/serveurWebdavMemoire'
import { corpusDistantValide, entretienDistantValide } from './webdav/fixturesCorpusDistant'

const dossiers: string[] = []
const ids = ['a', 'b', 'c', 'd', 'e']
const chemin = (id: string) => `entretiens/${id}.json`
const texte = (id: string) => entretienDistantValide({ texte: `Version de ${id}` })
function dossier() {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-lectures-'))
  dossiers.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function webdav(avant: (nom: string, signal: AbortSignal) => Promise<Response | void>) {
  const serveur = new ServeurWebDAVMemoire()
  serveur.poser('corpus.crp', corpusDistantValide(ids))
  for (const id of ids) serveur.poser(chemin(id), texte(id))
  const lectures: string[] = []
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, async (url, init) => {
    const requete = new Request(url, init)
    const fichier = new URL(requete.url).pathname.slice(serveur.racineDav.length + 1)
    if (requete.method === 'GET' && fichier.startsWith('entretiens/')) {
      lectures.push(fichier)
      const reponse = await avant(fichier, requete.signal)
      if (reponse) return reponse
    }
    return serveur.fetch(url, init)
  })
  const dir = dossier()
  return { dir, serveur, lectures, miroir: new MiroirWebDAV(client, dir) }
}

test('WebDAV : deux lectures par défaut, réponse tardive, version réellement reçue et réouverture ciblée', async () => {
  const attente = Promise.withResolvers<void>()
  const b = webdav(async fichier => {
    if (fichier === chemin('a')) await attente.promise
    if (fichier === chemin('c')) b.serveur.poser(fichier, texte('modifié'))
    if (fichier === chemin('e')) attente.resolve()
  })
  const progression = vi.fn()
  const resultat = await b.miroir.tirer([], undefined, progression)
  expect(resultat.telecharges).toEqual(['corpus.crp', ...ids.map(chemin)])
  expect(progression.mock.calls).toEqual([0, 1, 2, 3, 4, 5].map(n => [n, 5]))
  expect(b.miroir.etagDistant(chemin('c'))).toBe(b.serveur.etagDe(chemin('c')))
  expect(b.miroir.versionsPourBilan()[chemin('c')]).toHaveProperty('preuve')
  expect(readFileSync(join(b.dir, chemin('c')), 'utf8')).toBe(texte('modifié'))
  progression.mockClear()
  b.lectures.length = 0
  await b.miroir.tirer([], undefined, progression)
  expect(progression).not.toHaveBeenCalled()
  writeFileSync(join(b.dir, chemin('b')), texte('brouillon'))
  for (const id of ['a', 'b', 'd']) b.serveur.poser(chemin(id), texte('nouveau'))
  await b.miroir.tirer([chemin('b')], undefined, progression)
  expect(b.lectures).toEqual(['a', 'd'].map(chemin))
  expect(progression.mock.calls).toEqual([[0, 2], [1, 2], [2, 2]])
  expect(readFileSync(join(b.dir, chemin('b')), 'utf8')).toBe(texte('brouillon'))
})

test.each([1, 2, 4] as const)('au plus %i lectures simultanées, sans attendre tout un groupe', async limite => {
  let actives = 0, pic = 0
  await lireEntretiensMiroir(ids, async () => {
    pic = Math.max(pic, ++actives)
    await setImmediate()
    actives--
  }, {}, limite)
  expect(pic).toBe(limite)
})

test('WebDAV : un refus attend la fin des lectures déjà lancées, sans toucher au miroir ni poursuivre', async () => {
  let panne = false, terminee = false
  const b = webdav(async (fichier, signal) => {
    if (!panne) return
    if (fichier === chemin('a')) return new Response(null, { status: 403 })
    await setImmediate()
    expect(signal.aborted).toBe(true)
    terminee = true
  })
  await b.miroir.tirer()
  const manifeste = readFileSync(join(b.dir, '.manifeste.json'), 'utf8')
  for (const id of ids) b.serveur.poser(chemin(id), texte('autre'))
  b.lectures.length = 0
  panne = true
  const progression = vi.fn()
  await expect(b.miroir.tirer([], undefined, progression)).rejects.toMatchObject({ statut: 403 })
  expect(terminee).toBe(true)
  expect(b.lectures).toEqual(['a', 'b'].map(chemin))
  expect(progression.mock.calls).toEqual([[0, 5]])
  expect(readFileSync(join(b.dir, '.manifeste.json'), 'utf8')).toBe(manifeste)
  expect(existsSync(join(b.dir, '.installation-miroir'))).toBe(false)
  for (const id of ids) expect(readFileSync(join(b.dir, chemin(id)), 'utf8')).toBe(texte(id))
})

test('annulation réservée à la fenêtre et à son ouverture, sans installation partielle ni événement tardif', async () => {
  const suivi = new SuiviOuvertureDistante()
  let id = ''
  const b = webdav(async () => { await setImmediate() })
  const etapes: number[] = []
  await expect(suivi.suivre(4, p => {
    etapes.push(p.termines)
    id = p.ouvertureId!
    if (p.termines !== 1) return
    expect(suivi.annuler(3, id)).toBe(false)
    expect(suivi.annuler(4, 'ancienne')).toBe(false)
    expect(suivi.annuler(4, id)).toBe(true)
  }, s => b.miroir.tirer([], s.signal, s.progression))).rejects.toThrow('Ouverture annulée.')
  expect(etapes).toEqual([0, 1])
  expect(b.lectures).toHaveLength(2)
  expect(existsSync(join(b.dir, 'corpus.crp'))).toBe(false)
  expect(existsSync(join(b.dir, '.installation-miroir'))).toBe(false)
  expect(suivi.annuler(4, id)).toBe(false)
  await suivi.suivre(4, p => {
    expect(suivi.annuler(4, id)).toBe(false)
    if (p.termines === p.total) expect(suivi.annuler(4, p.ouvertureId!)).toBe(false)
  }, s => b.miroir.tirer([], s.signal, s.progression))
  expect(existsSync(join(b.dir, 'corpus.crp'))).toBe(true)
})

test('WebDAV : après surcharge, ne reprendre que les lectures manquantes, une par une', async () => {
  let actives = 0, picReprise = 0
  const b = webdav(async fichier => {
    if (fichier === chemin('a') && b.lectures.length === 1) return new Response(null, { status: 503, headers: { 'Retry-After': '0' } })
    actives++
    if (b.lectures.length > 2) picReprise = Math.max(picReprise, actives)
    await setImmediate()
    actives--
  })
  const progression = vi.fn()
  await b.miroir.tirer([], undefined, progression)
  expect(b.lectures).toEqual(['a', 'b', 'a', 'c', 'd', 'e'].map(chemin))
  expect(picReprise).toBe(1)
  expect(progression.mock.calls).toEqual([0, 1, 2, 3, 4, 5].map(n => [n, 5]))
})

test('si le serveur demande une longue pause, ne pas réessayer trop tôt', async () => {
  const lire = vi.fn(async () => { throw new ErreurHttp(429, 'limite', '60') })
  await expect(lireEntretiensMiroir(ids, lire, {})).rejects.toThrow('limite')
  expect(lire).toHaveBeenCalledTimes(2)
})

test('GitLab : même commit et une seule relance par le lot en cas de limitation persistante', async () => {
  const sha = 'a'.repeat(40), requetes: string[] = []
  const client = new ClientGitLab({ urlInstance: 'https://gitlab.example.org', projetId: 1, autorisation: autorisationOAuth('test') }, async (url, init) => {
    const u = new URL(String(url))
    expect(u.searchParams.get('ref')).toBe(sha)
    if (u.pathname.endsWith('/tree')) {
      const liste = u.searchParams.has('path') ? ids.map(chemin) : ['corpus.crp', 'entretiens']
      return Response.json(liste.map(path => ({ path, id: `blob-${path}`, type: path === 'entretiens' ? 'tree' : 'blob' })))
    }
    const path = decodeURIComponent(u.pathname).split('/files/')[1].slice(0, -4)
    if (path === 'corpus.crp') return new Response(corpusDistantValide(ids))
    expect(init?.signal).toBeDefined()
    requetes.push(path)
    return new Response(null, { status: 429, headers: { 'Retry-After': '0' } })
  })
  const dir = dossier()
  const miroir = new MiroirDistant(dir, async () => new LecteurGitLab(client, sha), { fournisseur: 'gitlab', destinationId: 'test' })
  await expect(miroir.tirer()).rejects.toMatchObject({ statut: 429 })
  expect(requetes).toEqual(['a', 'b', 'a'].map(chemin))
  expect(existsSync(join(dir, '.manifeste.json'))).toBe(false)
})
