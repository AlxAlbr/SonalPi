import { test, expect, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { SessionsDEntretien } from '../../src/main/distant/sessions'
import { lireIdentifiantFichiers } from '../../src/main/webdav/connexionNavigateur'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { GardePublicationWebDAV } from '../../src/main/distant/gardePublicationWebDAV'
import { corpusSuppressionDefinitions, entretienSuppressionDefinitions } from '../fixtures/suppressionDefinitions'

const site = 'http://localhost:8081'
const pret = await fetch(`${site}/status.php`, { signal: AbortSignal.timeout(800) }).then(r => r.ok).catch(() => false)
test.skipIf(!pret)('trafic courant puis reprise sur deux profils isolés sur Nextcloud B', { timeout: 120_000 }, async () => {
  const parent = new ClientWebDAV({ baseUrl: `${site}/remote.php/dav/files/max/MonCorpus`, identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
  const dossier = `sonde/mesure-edition-${randomUUID()}`
  await parent.creerDossier('sonde')
  await parent.creerDossier(dossier)
  const appels: string[] = []
  const client = new ClientWebDAV({ ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` }, (url, init) => {
    appels.push(`${init?.method} ${String(url).split(dossier + '/').pop()}`)
    return fetch(url, init)
  })
  const dir = mkdtempSync(join(tmpdir(), 'sonal-mesure-'))
  const identite = { userId: 'max', machineId: 'mesure', sessionId: randomUUID() }
  const garde = new GardePublicationWebDAV(client, () => identite, dir, (chemin, contenu, etag) => sessions.confirmerSource(chemin, contenu, etag))
  const identifierCompte = () => lireIdentifiantFichiers({ urlServeur: site, identifiantConnexion: client.config.identifiants.utilisateur,
    motDePasseApplication: client.config.identifiants.motDePasse })
  const sessions = new SessionsDEntretien(client, new MiroirWebDAV(client, dir), () => identite, undefined, undefined, { gardePublication: garde, identifierCompte })
  const dirA = mkdtempSync(join(tmpdir(), 'sonal-poste-a-'))
  const identiteA = { userId: 'max', machineId: 'poste-A', sessionId: randomUUID() }
  const posteA = new SessionsDEntretien(client, new MiroirWebDAV(client, dirA), () => identiteA)
  const mesurer = async (nom: string, operation: () => Promise<unknown>) => {
    appels.length = 0
    const debut = performance.now()
    await operation()
    console.info(nom, Math.round(performance.now() - debut), 'ms', appels.length, appels.join(', '))
  }
  try {
    await client.creerDossier('entretiens')
    await client.creerDossier('verrous')
    await client.putTexte('corpus.crp', JSON.stringify(corpusSuppressionDefinitions()), { ifNoneMatch: '*' })
    const source = entretienSuppressionDefinitions()
    await client.putTexte('entretiens/e1.json', JSON.stringify(source), { ifNoneMatch: '*' })
    await mesurer('ouverture', async () => { expect((await sessions.ouvrir('e1')).etat).toBe('a-nous') })
    const observer = async () => {
      const resultat = await sessions.observationVerrous.observerVerrous()
      expect(resultat.indisponible).toBe(false)
    }
    await observer()
    for (let i = 1; i <= 5; i++) {
      await mesurer('badges', observer)
      expect(appels).toEqual(['PROPFIND verrous'])
      await mesurer('battement', () => sessions.tic())
      expect(appels.filter(a => a.endsWith('/e1.lock.json'))).toEqual(['PUT verrous/e1.lock.json'])
      writeFileSync(join(dir, 'entretiens/e1.json'), JSON.stringify(source).replace('Texte conservé.', 'Texte modifié ' + 'x'.repeat(i)))
      sessions.noterSale('e1')
      await mesurer('publication', async () => { expect(await sessions.publier('e1')).toEqual({ ok: true }) })
      expect(appels).not.toContain('PUT verrous/e1.lock.json')
      await observer()
    }
    await sessions.fermer('e1')
    await mesurer('après restitution', async () => {
      expect(await posteA.orphelins()).toEqual([])
      expect(await posteA.observationVerrous.observerVerrous()).toEqual({ entrees: [], indisponible: false })
    })
    expect(appels).toEqual(['PROPFIND verrous', 'PROPFIND verrous'])
    const fichier = 'entretiens/e2.json'
    await client.putTexte(fichier, JSON.stringify(source), { ifNoneMatch: '*' })
    // Simuler huit minutes de veille sans modifier le serveur ni attendre réellement.
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() - 480_000)
      expect((await posteA.ouvrir('e2')).etat).toBe('a-nous')
      writeFileSync(join(dirA, fichier), JSON.stringify(source).replace('Texte conservé.', 'Brouillon privé de A'))
      posteA.noterSale('e2')
    } finally { vi.useRealTimers() }
    const refus = await sessions.ouvrir('e2')
    if (refus.etat !== 'tenu-par-autrui' || !refus.reprise) throw new Error('Proposition attendue')
    await mesurer('reprise', async () => { expect((await sessions.ouvrir('e2', refus.reprise)).etat).toBe('a-nous') })
    await posteA.tic()
    expect(posteA.etat('e2').etat).toBe('degrade')
    expect(JSON.stringify(posteA.lireDivergence(posteA.listerDivergences()[0].chemin))).toContain('Brouillon privé de A')
    expect(JSON.parse(await client.getTexte('verrous/e2.lock.json'))).toMatchObject(identite)
    expect(await client.getTexte(fichier)).toBe(JSON.stringify(source) + '\n')
  } finally {
    await posteA.fermerToutes().catch(() => {})
    await sessions.fermerToutes().catch(() => {})
    await parent.supprimer(dossier)
    rmSync(dir, { recursive: true, force: true })
    rmSync(dirA, { recursive: true, force: true })
  }
})
