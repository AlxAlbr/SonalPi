import { afterEach, beforeEach, expect, test } from 'vitest'
import { ClientWebDAV, DELAI_VERSION_DISTINCTE } from '../../src/main/webdav/client'
import { ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

/** Le serveur donne le même numéro aux versions écrites dans la même seconde : chaque test part d'une seconde neuve. */
beforeEach(() => new Promise((r) => setTimeout(r, 1020 - (Date.now() % 1000))))
const initial = { ...DELAI_VERSION_DISTINCTE }
afterEach(() => { Object.assign(DELAI_VERSION_DISTINCTE, initial) })

function banc(intercepter: (r: Request, numeroPut: number) => Promise<Response | undefined> = async () => undefined) {
  const serveur = new ServeurWebDAVMemoire({ olivier: 'pass' })
  serveur.variantes.etagParSeconde = true
  let puts = 0
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, async (input, init) => {
    const r = new Request(input, init)
    return await intercepter(r, r.method === 'PUT' ? ++puts : 0) ?? serveur.fetch(input, init)
  })
  const autre = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: { utilisateur: 'olivier', motDePasse: 'pass' } }, serveur.fetch)
  return { serveur, client, autre, puts: () => puts }
}
const chemin = 'entretiens/e1.json'

test('deux écritures dans la même seconde : le lecteur de la première ne peut pas écraser la seconde', async () => {
  const b = banc()
  const premier = (await b.client.putTexte(chemin, 'v1', { ifNoneMatch: '*' }))!
  const luParAutre = await b.autre.getTexteAvecEtag(chemin)
  const second = await b.client.putTexte(chemin, 'v2', { ifMatch: premier })
  expect(second).not.toBe(premier)
  await expect(b.autre.putTexte(chemin, 'écrasement', { ifMatch: luParAutre.etag! })).rejects.toMatchObject({ statut: 412 })
  expect(b.serveur.contenuDe(chemin)).toBe('v2')
})

test('une écriture au numéro déjà différent n’est envoyée qu’une fois', async () => {
  const b = banc(); b.serveur.variantes.etagParSeconde = false
  const premier = (await b.client.putTexte(chemin, 'v1', { ifNoneMatch: '*' }))!
  await b.client.putTexte(chemin, 'v2', { ifMatch: premier })
  expect(b.puts()).toBe(2)
})

test('deux postes écrivent en même temps : un seul réussit, l’autre est prévenu', async () => {
  const b = banc()
  const base = (await b.client.putTexte(chemin, 'v1', { ifNoneMatch: '*' }))!
  const issues = await Promise.allSettled([b.client.putTexte(chemin, 'de max', { ifMatch: base }), b.autre.putTexte(chemin, 'd’olivier', { ifMatch: base })])
  expect(issues.filter((i) => i.status === 'fulfilled')).toHaveLength(1)
  expect(issues.find((i) => i.status === 'rejected')).toMatchObject({ reason: { statut: 412 } })
  expect(b.serveur.contenuDe(chemin)).toBe(issues[0].status === 'fulfilled' ? 'de max' : 'd’olivier')
})

test('une panne pendant la réécriture ne transforme pas un enregistrement réussi en échec', async () => {
  DELAI_VERSION_DISTINCTE.ms = 10
  const b = banc(async (_r, n) => n >= 3 ? new Response('', { status: 503 }) : undefined)
  const premier = (await b.client.putTexte(chemin, 'v1', { ifNoneMatch: '*' }))!
  expect(await b.client.putTexte(chemin, 'v2', { ifMatch: premier })).toBe(premier)
  expect(b.serveur.contenuDe(chemin)).toBe('v2')
})

test('un battement de même version rend insuffisante la seule condition sur la version observée', async () => {
  const b = banc(), verrou = 'verrous/e1.lock.json'
  const initial = { nature: 'edition', userId: 'max', machineId: 'A', sessionId: 'A', ttl: 300,
    acquiredAt: '2025-01-15T10:00:00.000Z', refreshedAt: '2025-01-15T10:00:00.000Z' }
  const version = await b.client.putTexte(verrou, JSON.stringify(initial), { ifNoneMatch: '*' })
  const observe = await b.autre.getTexteAvecEtag(verrou)
  const battement = { ...initial, refreshedAt: new Date().toISOString() }
  expect(await b.client.putTexte(verrou, JSON.stringify(battement), { ifMatch: version!, memeVersionAcceptee: true })).toBe(observe.etag)
  // Cette écriture simule le serveur seul, pas une commande autorisée de l’application.
  const remplacement = JSON.stringify({ ...battement, machineId: 'B', sessionId: 'B' })
  await b.autre.putTexte(verrou, remplacement, { ifMatch: observe.etag!, memeVersionAcceptee: true })
  expect(b.serveur.contenuDe(verrou)).toBe(remplacement)
})

test('verrou rendu puis demandé par deux postes dans la même seconde : un seul l’obtient', async () => {
  const b = banc(), verrou = 'verrous/e1.lock.json'
  const poste = (client: ClientWebDAV, userId: string) => new ProviderPutConditionnel(client, () => ({ userId, machineId: userId, sessionId: `s-${userId}` }))
  const ancien = poste(b.client, 'ancien')
  expect((await ancien.acquerir(verrou)).ok).toBe(true)
  await ancien.liberer(verrou)
  const resultats = await Promise.all([poste(b.client, 'max').acquerir(verrou), poste(b.autre, 'olivier').acquerir(verrou)])
  expect(resultats.filter((r) => r.ok)).toHaveLength(1)
})
