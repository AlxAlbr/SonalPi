import { describe, expect, test, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CorpusStore } from '../../src/main/corpusStore'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { SessionsDEntretien } from '../../src/main/distant/sessions'
import { TransactionsCorpus } from '../../src/main/distant/transactions'
import { ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { ProviderFilesLock } from '../../src/main/verrous/providerFilesLock'
import { GardePublicationWebDAV } from '../../src/main/distant/gardePublicationWebDAV'
import { corpusSuppressionDefinitions, definitionsSupprimees, entretienAvecNote, entretienSuppressionDefinitions, supprimerDefinitionTest } from '../fixtures/suppressionDefinitions'

for (const port of [8080, 8081]) {
  const base = `http://localhost:${port}`
  const pret = await fetch(`${base}/status.php`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok).catch(() => false)
  describe.skipIf(!pret)(`Suppressions de définitions Nextcloud réel :${port}`, () => {
    async function installer() {
        const parent = new ClientWebDAV({ baseUrl: `${base}/remote.php/dav/files/max/MonCorpus`, identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
        const dossier = `sonde/suppression-definition-${randomUUID()}`
        await parent.creerDossier('sonde')
        await parent.creerDossier(dossier)
        const client = new ClientWebDAV({ ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` })
        const tiers = new ClientWebDAV({ baseUrl: `${base}/remote.php/dav/files/olivier/MonCorpus/${dossier}`, identifiants: { utilisateur: 'olivier', motDePasse: 'olivier-olivier-5678' } })
        return { parent, dossier, client, tiers }
    }

    test('deux notes publiées au premier clic malgré une collision sur le catalogue', { timeout: 120_000 }, async () => {
      const { parent, dossier, client, tiers } = await installer()
      const dir = mkdtempSync(join(tmpdir(), 'sonal-duo-'))
      const catalogue = 'verrous/corpus.lock.json'
      const sessions: SessionsDEntretien[] = []
      const ouvrir = async (poste: ClientWebDAV, id: string) => {
        const moi = { userId: poste.config.identifiants.utilisateur, machineId: id, sessionId: randomUUID() }
        const local = join(dir, id)
        const gardePublication = new GardePublicationWebDAV(poste, () => moi, local)
        const s = new SessionsDEntretien(poste, new MiroirWebDAV(poste, local), () => moi, undefined, undefined,
          { verrouNatif: port === 8080, gardePublication })
        sessions.push(s)
        expect((await s.ouvrir(id)).etat).toBe('a-nous')
        const e = entretienAvecNote('thème')
        e.notes![0].corps = `Correction ${id}`
        e.lastModified = e.notes![0].modifieLe = new Date().toISOString()
        writeFileSync(join(local, `entretiens/${id}.json`), JSON.stringify(e))
        s.noterSale(id)
        return s
      }
      try {
        await client.creerDossier('entretiens')
        await client.creerDossier('verrous')
        const corpus = JSON.stringify(corpusSuppressionDefinitions())
        await client.putTexte('corpus.crp', corpus, { ifNoneMatch: '*' })
        for (const id of ['e1', 'e2']) await client.putTexte(`entretiens/${id}.json`, JSON.stringify(entretienAvecNote('thème')), { ifNoneMatch: '*' })
        const a = await ouvrir(client, 'e1'), b = await ouvrir(tiers, 'e2')
        // Retenir la réponse du premier envoi jusqu’à ce que le second poste rencontre la réservation.
        const prise = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
        const envoyer = client.putTexte.bind(client)
        const premier = vi.spyOn(client, 'putTexte').mockImplementation(async (nom, ...args) => {
          const etag = await envoyer(nom, ...args)
          if (nom === 'entretiens/e1.json') { prise.resolve(); await suite.promise }
          return etag
        })
        const second = vi.spyOn(tiers, 'putTexte')
        const demander = ProviderPutConditionnel.prototype.acquerirSiRendu
        const attente = vi.spyOn(ProviderPutConditionnel.prototype, 'acquerirSiRendu').mockImplementationOnce(async function (this: ProviderPutConditionnel, ...args) {
          suite.resolve()
          return demander.apply(this, args)
        })
        const publication = a.publier('e1')
        await Promise.race([prise.promise, publication])
        const resultats = await Promise.allSettled([publication, b.publier('e2').finally(() => suite.resolve())])
        expect(attente).toHaveBeenCalled()
        for (const r of resultats) {
          if (r.status === 'rejected') throw r.reason
          expect(r.value.ok).toBe(true)
        }
        for (const [envois, id] of [[premier, 'e1'], [second, 'e2']] as const) {
          const nom = `entretiens/${id}.json`
          expect(envois.mock.calls.filter(([p]) => p === nom)).toHaveLength(1)
          expect(JSON.parse(await client.getTexte(nom)).notes[0].corps).toBe(`Correction ${id}`)
        }
        expect(await client.getTexte('corpus.crp')).toBe(corpus)
        expect(JSON.parse(await tiers.getTexte(catalogue)).libre).toBe(true)
      } finally {
        vi.restoreAllMocks()
        for (const s of sessions) {
          const fin = await s.fermerToutes()
          if (!fin.bloquees.length) s.dispose()
        }
        await parent.supprimer(dossier)
        rmSync(dir, { recursive: true, force: true })
      }
    })

    for (const type of definitionsSupprimees) {
      test(`${type} : refuse les éditions tierces puis vérifie la session de ce poste sans la fermer`, { timeout: 120_000 }, async () => {
        const { parent, dossier, client, tiers } = await installer()
        const natif = port === 8080
        const identite = (userId: string) => ({ userId, machineId: 'qualification', sessionId: randomUUID() })
        const idTiers = identite('olivier'), idAutrePoste = identite('max'), idTransaction = identite('max')
        const verrouTiers = natif ? new ProviderFilesLock(tiers, () => idTiers) : new ProviderPutConditionnel(tiers, () => idTiers)
        const verrouPropre = natif ? new ProviderFilesLock(client, () => idAutrePoste) : new ProviderPutConditionnel(client, () => idAutrePoste)
        const chemin = natif ? 'entretiens/e1.json' : 'verrous/e1.lock.json'
        const dir = mkdtempSync(join(tmpdir(), 'sonal-definitions-nc-'))
        try {
          await client.creerDossier('entretiens')
          await client.creerDossier('verrous')
          const corpus = JSON.stringify(corpusSuppressionDefinitions())
          await client.putTexte('corpus.crp', corpus, { ifNoneMatch: '*' })
          const source = JSON.stringify(entretienSuppressionDefinitions())
          for (const id of ['e1', 'e2']) await client.putTexte(`entretiens/${id}.json`, source, { ifNoneMatch: '*' })
          const miroir = new MiroirWebDAV(client, dir)
          await miroir.tirer()
          const store = new CorpusStore(dir)
          store.lectureSeule = true
          const sessions = new SessionsDEntretien(client, miroir, () => idTransaction, undefined, undefined, { verrouNatif: natif })
          const tx = new TransactionsCorpus(client, miroir, () => store, () => idTransaction, { verrouNatif: natif, getSessions: () => sessions })
          const supprimer = () => tx.executerSuppressionDefinitions(() => supprimerDefinitionTest(store, type))
          expect((await verrouTiers.acquerir(chemin)).ok).toBe(true)
          await expect(supprimer()).rejects.toThrow(/ouvert/)
          expect(await client.getTexte('corpus.crp')).toBe(corpus)
          await verrouTiers.liberer(chemin)
          expect((await verrouPropre.acquerir(chemin)).ok).toBe(true)
          await expect(supprimer()).rejects.toThrow(/ouvert/)
          await verrouPropre.liberer(chemin)
          await tiers.getTexte('entretiens/e1.json')
          expect((await sessions.ouvrir('e1')).etat).toBe('a-nous')
          try {
            expect((await supprimer()).ok).toBe(true)
            expect(sessions.etat('e1').etat).toBe('a-nous')
            for (const id of ['e1', 'e2']) expect(await client.getTexte(`entretiens/${id}.json`)).toBe(source)
          } finally { await sessions.fermerToutes() }
        } finally {
          await verrouTiers.liberer(chemin).catch(() => {})
          await verrouPropre.liberer(chemin).catch(() => {})
          await parent.supprimer(dossier)
          rmSync(dir, { recursive: true, force: true })
        }
      })
    }
  })
}
