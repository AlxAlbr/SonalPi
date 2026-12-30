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
import { contenuVerrou, ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { lireIdentifiantFichiers } from '../../src/main/webdav/connexionNavigateur'
import { ProviderFilesLock } from '../../src/main/verrous/providerFilesLock'
import { GardePublicationWebDAV } from '../../src/main/distant/gardePublicationWebDAV'
import { JournalSessionsWebDAV } from '../../src/main/distant/journalSessionsWebDAV'
import { preparerContexteNextcloud } from '../../src/main/distant/contexte'
import { ajouterChoixPublies, corpusSuppressionDefinitions, definitionsSupprimees, entretienAvecNote, entretienSuppressionDefinitions, supprimerDefinitionTest } from '../fixtures/suppressionDefinitions'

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

    test.each(['deux notes', 'transcription et commentaire', 'deux codages du même thème déjà utilisé', 'notes et codage', 'codage et modalité'] as const)('deux auteurs : %s', { timeout: 120_000 }, async cas => {
      const { parent, dossier, client, tiers } = await installer()
      const dir = mkdtempSync(join(tmpdir(), 'sonal-duo-'))
      const catalogue = 'verrous/corpus.lock.json'
      const sessions: SessionsDEntretien[] = []
      const proteger = cas === 'codage et modalité' || (port === 8080 && cas === 'notes et codage')
      const recodage = cas === 'deux codages du même thème déjà utilisé'
      const base = entretienAvecNote(recodage ? 'thème' : undefined), definitions = corpusSuppressionDefinitions()
      base.annotations.push({ id: 'commentaire', type: 'commentaire', auteur: 'test', texte: 'Observation', from: 1, to: 5 })
      if (recodage || cas === 'transcription et commentaire') ajouterChoixPublies(definitions, base)
      const correction = (id: string) => {
        const e = structuredClone(base)
        if (recodage) {
          e.annotations.push({ id: `nouveau-${id}`, type: 'codage', auteur: id, code: 'theme', from: 7, to: 15 })
        } else if (cas === 'transcription et commentaire') {
          if (id === 'e1') e.corpsTexte = JSON.parse(JSON.stringify(e.corpsTexte).replace('Texte conservé.', 'Texte conservé. Suite.'))
          else e.annotations[0].texte = 'Commentaire corrigé'
        } else {
          e.notes![0].corps = `Correction ${id}`
          e.notes![0].modifieLe = new Date().toISOString()
          if (cas !== 'deux notes') e.annotations.push(...entretienSuppressionDefinitions('thème').annotations)
          if (cas === 'codage et modalité') e.meta.valeursGen.v = 'm'
        }
        e.lastModified = new Date().toISOString()
        return e
      }
      const candidats = { e1: correction('e1'), e2: correction('e2') }
      const ouvrir = async (poste: ClientWebDAV, id: keyof typeof candidats) => {
        const moi = { userId: poste.config.identifiants.utilisateur, machineId: id, sessionId: randomUUID() }
        const local = join(dir, id)
        const gardePublication = new GardePublicationWebDAV(poste, () => moi, local)
        const s = new SessionsDEntretien(poste, new MiroirWebDAV(poste, local), () => moi, undefined, undefined,
          { verrouNatif: port === 8080, gardePublication })
        sessions.push(s)
        expect((await s.ouvrir(id)).etat).toBe('a-nous')
        writeFileSync(join(local, `entretiens/${id}.json`), JSON.stringify(candidats[id]))
        s.noterSale(id)
        return s
      }
      try {
        await client.creerDossier('entretiens')
        await client.creerDossier('verrous')
        const corpus = JSON.stringify(definitions)
        await client.putTexte('corpus.crp', corpus, { ifNoneMatch: '*' })
        for (const id of ['e1', 'e2']) await client.putTexte(`entretiens/${id}.json`, JSON.stringify(base), { ifNoneMatch: '*' })
        const a = await ouvrir(client, 'e1'), b = await ouvrir(tiers, 'e2')
        // Retenir le premier envoi jusqu’à la publication du second ou sa rencontre avec la réservation.
        const prise = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
        const envoyer = client.putTexte.bind(client)
        const premier = vi.spyOn(client, 'putTexte').mockImplementation(async (nom, ...args) => {
          if (nom !== 'entretiens/e1.json') return envoyer(nom, ...args)
          // Pour un envoi protégé, provoquer la collision en ne retardant que la réponse.
          const resultat = proteger ? await envoyer(nom, ...args) : undefined
          prise.resolve()
          await suite.promise
          return proteger ? resultat! : envoyer(nom, ...args)
        })
        const second = vi.spyOn(tiers, 'putTexte')
        const attente = vi.spyOn(ProviderPutConditionnel.prototype, 'acquerirSiRendu')
        const demander = ProviderPutConditionnel.prototype.acquerir
        vi.spyOn(ProviderPutConditionnel.prototype, 'acquerir').mockImplementation(async function (this: ProviderPutConditionnel, ...args) {
          const resultat = await demander.apply(this, args)
          // Dès le refus initial, laisser A rendre le catalogue sans attendre la première relance de B.
          if (proteger && args[0] === catalogue && !resultat.ok) suite.resolve()
          return resultat
        })
        const publication = a.publier('e1')
        try {
          await Promise.race([prise.promise, publication.then(() => { throw new Error('Premier envoi non observé.') })])
          expect(await b.publier('e2')).toEqual({ ok: true })
          if (proteger) expect(attente).toHaveBeenCalled()
          else {
            expect(attente).not.toHaveBeenCalled()
            expect(JSON.parse(await client.getTexte('entretiens/e1.json'))).toEqual(base)
            expect(JSON.parse(await client.getTexte('entretiens/e2.json'))).toEqual(candidats.e2)
          }
        } finally { suite.resolve(); expect(await publication).toEqual({ ok: true }) }
        for (const [envois, id] of [[premier, 'e1'], [second, 'e2']] as const) {
          const nom = `entretiens/${id}.json`
          expect(envois.mock.calls.filter(([p]) => p === nom)).toHaveLength(1)
          expect(JSON.parse(await client.getTexte(nom))).toEqual(candidats[id])
          if (!proteger) expect(envois.mock.calls.map(([p]) => p)).toEqual([nom])
        }
        expect(await client.getTexte('corpus.crp')).toBe(corpus)
        if (proteger) expect(JSON.parse(await tiers.getTexte(catalogue)).libre).toBe(true)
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

    if (port === 8081) test('reprise sans saisie puis suppression du thème : le premier codage retardé est refusé',
      { timeout: 120_000 }, async () => {
        const { parent, dossier, client, tiers } = await installer()
        const dir = mkdtempSync(join(tmpdir(), 'sonal-transfert-'))
        const nom = 'entretiens/e1.json', original = JSON.stringify(entretienSuppressionDefinitions())
        const identite = { userId: client.config.identifiants.utilisateur, machineId: 'poste-b', sessionId: randomUUID() }
        const identifierCompte = () => lireIdentifiantFichiers({ urlServeur: base, identifiantConnexion: identite.userId,
          motDePasseApplication: client.config.identifiants.motDePasse })
        const sessions = new SessionsDEntretien(client, new MiroirWebDAV(client, dir), () => identite, undefined, undefined,
          { identifierCompte, gardePublication: new GardePublicationWebDAV(client, () => identite, dir) })
        try {
          for (const chemin of ['entretiens', 'verrous', 'presence']) await client.creerDossier(chemin)
          await client.putTexte('corpus.crp', JSON.stringify(corpusSuppressionDefinitions()), { ifNoneMatch: '*' })
          for (const chemin of [nom, 'entretiens/e2.json']) await client.putTexte(chemin, original, { ifNoneMatch: '*' })
          const posteA = { ...identite, machineId: 'poste-a', sessionId: randomUUID() }
          const ancien = { ...contenuVerrou(posteA, 300, new Date(Date.now() - 480_000)), nature: 'edition' }
          await client.putTexte('verrous/e1.lock.json', JSON.stringify(ancien), { ifNoneMatch: '*' })
          const depart = await client.getTexteAvecEtag(nom)
          expect(depart.etag).toBeTruthy()
          const proposition = await sessions.ouvrir('e1')
          if (proposition.etat !== 'tenu-par-autrui' || !proposition.reprise) throw new Error('Reprise attendue.')
          const envois = vi.spyOn(client, 'putTexte')
          expect(await sessions.ouvrir('e1', proposition.reprise)).toMatchObject({ etat: 'a-nous', sale: false })
          const relu = await client.getTexteAvecEtag(nom)
          expect(relu.etag).toBeTruthy()
          expect(relu.etag).not.toBe(depart.etag)
          expect(relu.contenu).toBe(original + '\n')
          expect(await sessions.fermer('e1')).toEqual({ fermee: true })
          expect(envois.mock.calls.filter(([p]) => p === nom)).toHaveLength(1)
          envois.mockRestore()
          const autre = { userId: tiers.config.identifiants.utilisateur, machineId: 'poste-c', sessionId: randomUUID() }
          const { contexte } = await preparerContexteNextcloud({ id: 'tiers', dirLocal: join(dir, 'tiers'), client: tiers,
            identite: () => autre, verrouNatif: false })
          try {
            expect(await contexte.executerSuppressionDefinitions(() => contexte.store.supprimerCategorie('theme'))).toMatchObject({ ok: true })
            expect(JSON.parse(await client.getTexte('corpus.crp')).codebook.theme).toBeUndefined()
            // Envoyer directement l’ancien candidat pour vérifier le refus du serveur.
            const codage = JSON.stringify(entretienSuppressionDefinitions('thème'))
            const tardif = client.putTexte(nom, codage, { ifMatch: depart.etag!, memeVersionAcceptee: true })
            await expect(tardif).rejects.toMatchObject({ statut: 412 })
            expect(await tiers.getTexte(nom)).toBe(original + '\n')
          } finally { await contexte.fermer() }
        } finally {
          await sessions.fermerToutes()
          await parent.supprimer(dossier)
          rmSync(dir, { recursive: true, force: true })
        }
      })

    if (port === 8080) test.each(['maintenue', 'rendue'] as const)('relance native après acceptation, réservation %s', { timeout: 120_000 }, async cas => {
      const { parent, dossier, client, tiers } = await installer()
      const dir = mkdtempSync(join(tmpdir(), 'sonal-relance-'))
      const chemin = 'entretiens/e1.json'
      const identite = { userId: 'max', machineId: 'poste-a', sessionId: randomUUID() }
      try {
        for (const nom of ['entretiens', 'verrous', 'presence']) await client.creerDossier(nom)
        const definitions = corpusSuppressionDefinitions(), e = entretienAvecNote()
        ajouterChoixPublies(definitions, e)
        await client.putTexte('corpus.crp', JSON.stringify(definitions), { ifNoneMatch: '*' })
        for (const id of ['e1', 'e2']) await client.putTexte(`entretiens/${id}.json`, JSON.stringify(e), { ifNoneMatch: '*' })
        const miroir = new MiroirWebDAV(client, dir, undefined, undefined, { fournisseur: 'webdav', destinationId: 'relance' })
        await miroir.tirer()
        await client.verrouiller(chemin)
        const source = await client.getTexteAvecEtag(chemin)
        new JournalSessionsWebDAV(dir, client.config.baseUrl).ajouter('e1', null, source.contenu, source.etag!)
        const garde = new GardePublicationWebDAV(client, () => identite, dir)
        e.notes![0].corps = 'Correction acceptée'
        const candidat = JSON.stringify(e)
        writeFileSync(join(dir, chemin), candidat)
        const envois = vi.spyOn(client, 'putTexte')
        // Le serveur a accepté le fichier, le poste s’arrête sans enregistrer la réponse.
        await expect(garde.publier(candidat, source.contenu, async () => {
          await client.putTexte(chemin, candidat, { ifMatch: source.etag! })
          throw new TypeError('Réponse perdue')
        }, chemin, { cooperative: false, correctionLocale: true, revalider: async () => source.etag! })).rejects.toThrow('Réponse perdue')
        if (cas === 'rendue') {
          e.notes![0].corps = 'Correction acceptée et nouvelle saisie privée'
          writeFileSync(join(dir, chemin), JSON.stringify(e))
          await client.deverrouiller(chemin)
        }
        const sessionId = randomUUID()
        const { contexte } = await preparerContexteNextcloud({ id: 'relance', dirLocal: dir, client, verrouNatif: true,
          identite: () => ({ ...identite, sessionId }) })
        try {
          expect(contexte.transactions.lirePublicationEntretien()).toBeNull()
          if (cas === 'maintenue') {
            expect((await contexte.listerOrphelins()).map(o => o.id)).toEqual(['e1'])
            expect(await contexte.reprendreOrphelin(chemin)).toEqual({ ok: true })
          } else {
            expect(await contexte.listerOrphelins()).toEqual([])
            const copies = contexte.sessions.listerDivergences()
            expect(copies).toHaveLength(1)
            expect(contexte.sessions.lireDivergence(copies[0].chemin)).toEqual(e)
          }
          expect(envois.mock.calls.filter(([nom]) => nom === chemin)).toHaveLength(1)
          expect(await tiers.getTexte(chemin)).toBe(candidat)
          expect((await tiers.etatVerrouNatif(chemin))?.verrouille).not.toBe(true)
        } finally { await contexte.fermer() }
      } finally {
        vi.restoreAllMocks()
        await client.deverrouiller(chemin).catch(() => {})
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
