import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { ObservationVerrousWebDAV } from '../../src/main/distant/observationVerrousWebDAV'
import { SessionsDEntretien } from '../../src/main/distant/sessions'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const identite = () => ({ userId: 'max', machineId: 'poste-max', sessionId: 'session-max' })

function banc(maintenant = () => Date.parse('2026-01-02T00:00:00Z')) {
  const serveur = new ServeurWebDAVMemoire()
  const client = new ClientWebDAV(
    { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
    serveur.fetch,
  )
  const dir = mkdtempSync(join(tmpdir(), 'sonal-observation-verrous-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const sessions = new SessionsDEntretien(client, new MiroirWebDAV(client, dir), identite, undefined, undefined, { maintenant })
  return { serveur, client, sessions }
}

describe('observation de la coordination WebDAV', () => {
  test('les verrous coopératifs sont observés hors du tirage du miroir', async () => {
    const b = banc()
    b.serveur.poser('verrous/e1.lock.json', JSON.stringify({
      userId: 'olivier',
      machineId: 'poste-olivier',
      sessionId: 'session-olivier',
      acquiredAt: '2026-01-01T10:00:00.000Z',
      refreshedAt: '2026-01-01T10:00:00.000Z',
      ttl: 3600,
    }))
    await expect(b.sessions.observationVerrous.observerVerrous()).resolves.toEqual({
      indisponible: false,
      entrees: [{
        chemin: 'verrous/e1.lock.json',
        etag: b.serveur.etagDe('verrous/e1.lock.json'),
        contenu: {
          userId: 'olivier',
          machineId: 'poste-olivier',
          acquiredAt: '2026-01-01T10:00:00.000Z',
          perime: true,
        },
      }],
    })
  })

  test('une réservation inchangée peut expirer sans nouveau téléchargement du badge', async () => {
    let heure = Date.now()
    const b = banc(() => heure)
    const date = new Date(heure).toISOString()
    b.serveur.poser('verrous/e1.lock.json', JSON.stringify({ userId: 'max', machineId: 'autre', sessionId: 'autre', acquiredAt: date, refreshedAt: date, ttl: 300 }))
    const observation = b.sessions.observationVerrous
    const get = vi.spyOn(b.client, 'getTexteAvecEtag')
    await b.sessions.orphelins()
    expect((await observation.observerVerrous()).entrees[0].contenu?.perime).toBe(false)
    heure += 420_001
    expect((await observation.observerVerrous()).entrees[0].contenu?.perime).toBe(true)
    expect(get).toHaveBeenCalledTimes(1)
    // La recherche d’une édition interrompue relit le serveur même si le badge est connu.
    await b.sessions.orphelins()
    expect(get).toHaveBeenCalledTimes(2)
  })

  test('en natif, seule notre édition est masquée, pas les autres postes du même compte', async () => {
    const client = new ServeurWebDAVMemoire().client()
    const etat = { verrouille: true, owner: 'max', displayname: 'Max', time: 1000, timeout: 300 }
    const lire = vi.spyOn(client, 'etatsVerrouxDossier').mockResolvedValue({
      'ici.json': etat, 'ailleurs.json': etat, 'libre.json': { ...etat, verrouille: false },
    })
    const observation = new ObservationVerrousWebDAV(client, { identite, idsTenus: () => ['ici'], verrouNatif: true })
    expect(await observation.observerVerrous()).toEqual({
      indisponible: false,
      entrees: [{ chemin: 'entretiens/ailleurs.json', etag: null,
        contenu: { userId: 'max', machineId: '', acquiredAt: new Date(1000000).toISOString() } }],
    })
    expect(lire).toHaveBeenCalledExactlyOnceWith('entretiens')
    lire.mockRejectedValueOnce(new Error('Hors ligne'))
    expect(await observation.observerVerrous()).toEqual({ entrees: [], indisponible: true })
  })

  test('un dossier de verrous absent signifie qu’aucun verrou coopératif n’est observé', async () => {
    const b = banc()
    await expect(b.sessions.observationVerrous.observerVerrous()).resolves.toEqual({
      entrees: [],
      indisponible: false,
    })
  })

  test('une panne de lecture d’un verrou inventorié rend l’observation indisponible', async () => {
    const serveur = new ServeurWebDAVMemoire()
    serveur.poser('verrous/e1.lock.json', '{}')
    const client = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (requete, init) => {
        const methode = init?.method ?? (requete instanceof Request ? requete.method : 'GET')
        const url = requete instanceof Request ? requete.url : String(requete)
        return methode === 'GET' && new URL(url).pathname.endsWith('/verrous/e1.lock.json')
          ? new Response(null, { status: 503 })
          : serveur.fetch(requete, init)
      },
    )
    await expect(new ObservationVerrousWebDAV(client, { identite, idsTenus: () => [] }).observerVerrous())
      .resolves.toEqual({ entrees: [], indisponible: true })
  })

  test('une panne d’inventaire se signale au lieu de ressembler à « personne »', async () => {
    const serveur = new ServeurWebDAVMemoire()
    const client = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (requete, init) => {
        const methode = init?.method ?? (requete instanceof Request ? requete.method : 'GET')
        return methode === 'PROPFIND'
          ? new Response(null, { status: 500 })
          : serveur.fetch(requete, init)
      },
    )
    await expect(new ObservationVerrousWebDAV(client, { identite, idsTenus: () => [] }).observerVerrous())
      .resolves.toEqual({ entrees: [], indisponible: true })
  })
})
