import { afterEach, describe, expect, test, vi } from 'vitest'
import { ClientOpenWebUI } from '../src/main/predetection/clientOpenWebUI'
import { CONFIGURATION_PREDETECTION_INITIALE, ErreurPredetection } from '../src/shared/predetection/types'

const configuration = { ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'modele-test' }
const resultat = { propositions: [{
  type: 'regle', classement: 'a-remplacer', extraits: ['Jean'], remplacement: 'Paul', categorie: 'personne', raison: 'Prénom cité.',
}] }
function reponse(content = JSON.stringify(resultat), finish_reason = 'stop'): Response {
  return Response.json({ choices: [{ finish_reason, message: { role: 'assistant', content } }] })
}
function clientAvec(implementation: typeof fetch) {
  return new ClientOpenWebUI(configuration, 'secret-test', implementation)
}

afterEach(() => vi.useRealTimers())

describe('client Open WebUI sans réseau réel', () => {
  test('appelle la route explicite sans outils, redirection, ni streaming', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reponse())
    const client = clientAvec(fetchImpl)
    expect(await client.analyser('Jean est arrivé.')).toEqual(resultat.propositions)
    const [url, options] = fetchImpl.mock.calls[0]
    expect(url).toBe('http://localhost:3000/api/chat/completions')
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer secret-test' } })
    const body = JSON.parse(options!.body as string)
    expect(body).toMatchObject({ model: 'modele-test', max_tokens: 4096, stream: false })
    expect(body.tools).toBeUndefined()
    expect(body.messages[1]).toEqual({ role: 'user', content: JSON.stringify({ transcription: 'Jean est arrivé.' }) })
    expect(JSON.stringify(body)).not.toContain('secret-test')
    expect(JSON.stringify(client)).not.toContain('secret-test')
  })

  test('teste la connexion avec un texte synthétique sans exiger une réponse JSON', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reponse('OK'))
    await clientAvec(fetchImpl).testerConnexion()
    const body = JSON.parse(fetchImpl.mock.calls[0][1]!.body as string)
    expect(body.messages[1].content).toContain('sans donnée de recherche')
    expect(body).toMatchObject({ model: 'modele-test', max_tokens: 4096, stream: false })
    expect(body).not.toHaveProperty('contexteTokens')
  })

  test.each([400, 413, 422])('un test refusé affiche HTTP %i sans incriminer la fenêtre contextuelle', async (status) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('Jean ; Bearer secret-test', { status }))
    await expect(clientAvec(fetchImpl).testerConnexion()).rejects.toMatchObject({
      code: 'test-refuse',
      message: `Le service a refusé le test de connexion. Vérifiez le modèle et les paramètres acceptés par le service. (HTTP ${status})`,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test.each([
    [401, 'authentification'], [403, 'authentification'], [404, 'modele'],
    [429, 'quota'], [500, 'serveur'],
  ] as const)('le test de connexion conserve le diagnostic HTTP %i', async (status, code) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('Jean ; Bearer secret-test', { status }))
    await expect(clientAvec(fetchImpl).testerConnexion()).rejects.toMatchObject({
      code, message: new ErreurPredetection(code).message,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test.each(['', 'avec espace', 'cle\nsecrete', 'x'.repeat(8193)])('refuse une clé mal formée sans la réafficher', (cle) => {
    expect(() => new ClientOpenWebUI(configuration, cle)).toThrowError(expect.objectContaining({ code: 'configuration' }))
  })

  test('refuse une requête hors budget avant tout envoi', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    await expect(clientAvec(fetchImpl).analyser('Jean '.repeat(20000))).rejects.toMatchObject({ code: 'budget' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  test.each([
    [401, 'authentification'], [403, 'authentification'], [404, 'modele'],
    [400, 'contexte'], [413, 'contexte'], [422, 'contexte'], [429, 'quota'],
    [500, 'serveur'], [302, 'serveur'],
  ])('assainit les erreurs HTTP %i', async (status, code) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('Jean ; Bearer secret-test', { status }))
    try {
      await clientAvec(fetchImpl).analyser('Jean.')
      expect.unreachable()
    } catch (e) {
      expect(e).toMatchObject({ code })
      expect(String(e)).not.toContain('Jean')
      expect(String(e)).not.toContain('secret-test')
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test('ne propage pas une erreur réseau contenant un extrait ou une clé', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new Error('secret-test Jean'))
    await expect(clientAvec(fetchImpl).analyser('Jean.')).rejects.toMatchObject({
      code: 'connexion', message: 'Le service d’analyse est inaccessible.',
    })
  })

  test('détecte une réponse tronquée même si son JSON semble valide', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reponse(JSON.stringify(resultat), 'length'))
    await expect(clientAvec(fetchImpl).analyser('Jean.')).rejects.toMatchObject({ code: 'tronquee' })
  })

  test.each([
    Response.json({ choices: [] }), Response.json({ choices: [null] }),
    Response.json({ choices: [{ finish_reason: 'stop', message: { content: 3 } }] }),
    Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{}', tool_calls: [] } }] }),
    reponse('pas-json'), reponse('{}'), reponse('{}', 'tool_calls'), new Response('pas-json'),
  ])('refuse une réponse incompatible sans afficher son contenu', async (r) => {
    await expect(clientAvec(vi.fn<typeof fetch>().mockResolvedValue(r)).analyser('Jean.'))
      .rejects.toMatchObject({ code: 'reponse' })
  })

  test('borne les octets lus même sans Content-Length', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('x'.repeat(1048577)))
    await expect(clientAvec(fetchImpl).analyser('Jean.')).rejects.toMatchObject({ code: 'reponse' })
  })

  test('ne découpe pas les caractères UTF-8 entre morceaux de réponse', async () => {
    const contenu = JSON.stringify({ propositions: [{ ...resultat.propositions[0], raison: 'Prénom cité à vérifier.' }] })
    const octets = new TextEncoder().encode(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: contenu } }] }))
    const flux = new ReadableStream<Uint8Array>({
      start(controleur) {
        for (const octet of octets) controleur.enqueue(new Uint8Array([octet]))
        controleur.close()
      },
    })
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(flux))
    expect((await clientAvec(fetchImpl).analyser('Jean.'))[0].raison).toBe('Prénom cité à vérifier.')
  })

  test('l’annulation avant envoi ne fait aucun appel', async () => {
    const controleur = new AbortController()
    controleur.abort()
    const fetchImpl = vi.fn<typeof fetch>()
    await expect(clientAvec(fetchImpl).analyser('Jean.', controleur.signal)).rejects.toMatchObject({ code: 'annulee' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  test('annule une requête en cours', async () => {
    const controleur = new AbortController()
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('arrêt')), { once: true })
    }))
    const promesse = clientAvec(fetchImpl).analyser('Jean.', controleur.signal)
    controleur.abort()
    await expect(promesse).rejects.toMatchObject({ code: 'annulee' })
  })

  test('le délai couvre également la lecture d’une réponse lente', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_url, options) => new Response(new ReadableStream({
      start(controleur) {
        options?.signal?.addEventListener('abort', () => controleur.error(new Error('arrêt')), { once: true })
      },
    })))
    const client = new ClientOpenWebUI({ ...configuration, delaiMs: 1000 }, 'secret-test', fetchImpl)
    const verification = expect(client.analyser('Jean.')).rejects.toMatchObject({ code: 'delai' })
    await vi.advanceTimersByTimeAsync(1001)
    await verification
  })
})
