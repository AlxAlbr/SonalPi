import { describe, expect, it, vi } from 'vitest'
import {
  ErreurConnexionNextcloud,
  demarrerConnexionNextcloud,
  estNextcloud,
  lireIdentifiantFichiers,
  normaliserAdresseServeur,
} from '../../src/main/webdav/connexionNavigateur'

const SITE = 'https://nuage.example.org'

function json(corps: unknown, status = 200): Response {
  return new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json' } })
}

function demarrage(extra: Record<string, unknown> = {}) {
  return {
    poll: { token: 'jeton-poll', endpoint: `${SITE}/login/v2/poll` },
    login: `${SITE}/login/v2/flow/abc`,
    ...extra,
  }
}

describe('normaliserAdresseServeur', () => {
  it.each([
    ['nuage.exemple.org', 'https://nuage.exemple.org'],
    ['  https://nuage.exemple.org/  ', 'https://nuage.exemple.org'],
    ['https://nuage.exemple.org/apps/files/files/12?dir=/Projets', 'https://nuage.exemple.org'],
    ['https://nuage.exemple.org/remote.php/dav/files/moi/Corpus', 'https://nuage.exemple.org'],
    ['https://hote.org/nextcloud/index.php/login', 'https://hote.org/nextcloud'],
    ['https://hote.org/nextcloud', 'https://hote.org/nextcloud'],
    ['localhost:8080', 'http://localhost:8080'],
    ['127.0.0.1:8080/apps/files', 'http://127.0.0.1:8080'],
  ])('%s → %s', (saisie, attendu) => {
    expect(normaliserAdresseServeur(saisie)).toBe(attendu)
  })

  it.each(['', '   ', 'ftp://nuage.exemple.org', 'https://moi:mdp@nuage.exemple.org'])(
    'refuse %j',
    (saisie) => {
      expect(normaliserAdresseServeur(saisie)).toBeNull()
    },
  )
})

describe('connexion Nextcloud par le navigateur', () => {
  it('attend l’autorisation puis renvoie l’accès remis par le serveur', async () => {
    let sondages = 0
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const adresse = String(url)
      if (adresse === `${SITE}/index.php/login/v2`) return json(demarrage())
      if (adresse === `${SITE}/login/v2/poll`) {
        expect(String(init?.body)).toBe('token=jeton-poll')
        sondages += 1
        return sondages < 3
          ? new Response('', { status: 404 })
          : json({ server: SITE, loginName: 'moi@exemple.org', appPassword: 'mdp-appli' })
      }
      throw new Error(`requête inattendue : ${adresse}`)
    }) as unknown as typeof fetch

    const tentative = await demarrerConnexionNextcloud(SITE, { fetchImpl, intervalleMs: 1 })
    expect(tentative.lien).toBe(`${SITE}/login/v2/flow/abc`)
    await expect(tentative.attendre()).resolves.toEqual({
      urlServeur: SITE,
      identifiantConnexion: 'moi@exemple.org',
      motDePasseApplication: 'mdp-appli',
    })
    expect(sondages).toBe(3)
  })

  it('refuse une adresse de connexion qui sort du site demandé', async () => {
    const fetchImpl = vi.fn(async () =>
      json(demarrage({ login: 'https://autre.example.net/login/v2/flow/abc' })),
    ) as unknown as typeof fetch
    await expect(demarrerConnexionNextcloud(SITE, { fetchImpl })).rejects.toMatchObject({
      motif: 'incompatible',
    })
  })

  it('refuse une adresse de sondage qui sort du site demandé', async () => {
    const fetchImpl = vi.fn(async () =>
      json(demarrage({ poll: { token: 't', endpoint: 'https://autre.example.net/poll' } })),
    ) as unknown as typeof fetch
    await expect(demarrerConnexionNextcloud(SITE, { fetchImpl })).rejects.toBeInstanceOf(
      ErreurConnexionNextcloud,
    )
  })

  it('signale un serveur qui ne propose pas ce mode de connexion', async () => {
    const fetchImpl = vi.fn(async () => new Response('Not found', { status: 404 })) as unknown as typeof fetch
    await expect(demarrerConnexionNextcloud(SITE, { fetchImpl })).rejects.toMatchObject({
      motif: 'incompatible',
    })
  })

  it('signale un serveur injoignable', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    await expect(demarrerConnexionNextcloud(SITE, { fetchImpl })).rejects.toMatchObject({
      motif: 'indisponible',
    })
  })

  it('refuse HTTP hors poste local', async () => {
    await expect(demarrerConnexionNextcloud('http://nuage.example.org')).rejects.toMatchObject({
      motif: 'incompatible',
    })
  })

  it('s’arrête quand la personne annule', async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith('/login/v2') ? json(demarrage()) : new Response('', { status: 404 }),
    ) as unknown as typeof fetch
    const tentative = await demarrerConnexionNextcloud(SITE, { fetchImpl, intervalleMs: 5 })
    const attente = tentative.attendre()
    tentative.annuler()
    await expect(attente).rejects.toMatchObject({ motif: 'annulee' })
  })

  it('s’arrête quand le délai est dépassé', async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith('/login/v2') ? json(demarrage()) : new Response('', { status: 404 }),
    ) as unknown as typeof fetch
    const tentative = await demarrerConnexionNextcloud(SITE, { fetchImpl, intervalleMs: 1, delaiMs: 20 })
    await expect(tentative.attendre()).rejects.toMatchObject({ motif: 'delai' })
  })

  it('abandonne quand le serveur ne répond plus pendant l’attente', async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith('/login/v2')) return json(demarrage())
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const tentative = await demarrerConnexionNextcloud(SITE, { fetchImpl, intervalleMs: 1 })
    await expect(tentative.attendre()).rejects.toMatchObject({ motif: 'indisponible' })
  })
})

describe('identité du compte', () => {
  const acces = { urlServeur: SITE, identifiantConnexion: 'moi@exemple.org', motDePasseApplication: 'mdp' }

  it('lit l’identifiant des fichiers, distinct du nom de connexion', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)['OCS-APIRequest']).toBe('true')
      return json({ ocs: { data: { id: 'moi' } } })
    }) as unknown as typeof fetch
    await expect(lireIdentifiantFichiers(acces, fetchImpl)).resolves.toBe('moi')
  })

  it('échoue quand le serveur ne désigne pas le compte', async () => {
    const fetchImpl = vi.fn(async () => json({ ocs: { data: {} } })) as unknown as typeof fetch
    await expect(lireIdentifiantFichiers(acces, fetchImpl)).rejects.toBeInstanceOf(
      ErreurConnexionNextcloud,
    )
  })
})

describe('reconnaissance d’un Nextcloud', () => {
  it('reconnaît la réponse de status.php', async () => {
    const fetchImpl = vi.fn(async () =>
      json({ installed: true, maintenance: false, version: '29.0.4.1' }),
    ) as unknown as typeof fetch
    await expect(estNextcloud(SITE, fetchImpl)).resolves.toBe(true)
  })

  it.each([
    ['une page web ordinaire', () => new Response('<html></html>', { status: 200 })],
    ['une page absente', () => new Response('', { status: 404 })],
  ])('refuse %s', async (_nom, reponse) => {
    const fetchImpl = vi.fn(async () => reponse()) as unknown as typeof fetch
    await expect(estNextcloud(SITE, fetchImpl)).resolves.toBe(false)
  })
})
