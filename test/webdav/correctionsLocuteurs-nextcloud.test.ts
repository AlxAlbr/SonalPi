import { describe, expect, test, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { CorpusStore } from '../../src/main/corpusStore'
import { TransactionsCorpus } from '../../src/main/distant/transactions'
import { SessionsDEntretien } from '../../src/main/distant/sessions'
import { GardePublicationWebDAV } from '../../src/main/distant/gardePublicationWebDAV'
import { ProviderFilesLock } from '../../src/main/verrous/providerFilesLock'
import { ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { fixtureLocuteursDistants } from '../fixtures/locuteursDistants'
import { parentNextcloudLocal } from '../fixtures/nextcloudLocal'
import { destinationCorrectionLocuteurs } from '../../src/main/distant/correctionsLocuteursWebDAV'
import { JournalCorrectionsLocuteursWebDAV } from '../../src/main/distant/journalCorrectionsLocuteursWebDAV'

async function banc(port: number, avecTiers = false) {
  const base = `http://localhost:${port}`, natif = port === 8080
  const parent = parentNextcloudLocal(port)
  const dossier = `sonde/locuteurs-${randomUUID()}`
  await parent.creerDossier('sonde'); await parent.creerDossier(dossier)
  let perte = false, perdu = false, putsA = 0, finalisationBloquee = false, finalisationRetardee = false, entretienRetarde = false
  let requeteRetardee: Request | undefined
  const client = new ClientWebDAV({ ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` }, async (input, init) => {
    const req = new Request(input, init)
    if (entretienRetarde && req.method === 'PUT' && new URL(req.url).pathname.endsWith('/entretiens/A.json')) {
      entretienRetarde = false; requeteRetardee = new Request(req, { signal: new AbortController().signal })
      throw new Error('Coupure avant l’envoi de l’entretien')
    }
    if (finalisationRetardee && req.method === 'PUT' && new URL(req.url).pathname.endsWith('/corpus.crp') && !JSON.parse(await req.clone().text()).locuteurs.b) {
      requeteRetardee = new Request(req, { signal: new AbortController().signal })
      throw new Error('Réponse inconnue, requête toujours en cours sur le serveur')
    }
    if (finalisationBloquee && req.method === 'PUT' && new URL(req.url).pathname.endsWith('/corpus.crp') && !JSON.parse(await req.clone().text()).locuteurs.b) return new Response('Refus de finalisation', { status: 412 })
    const reponse = await fetch(input, init)
    if (req.method === 'PUT' && new URL(req.url).pathname.endsWith('/entretiens/A.json')) {
      putsA++
      if (perte && !perdu && reponse.ok) { perdu = true; await reponse.text(); throw new Error('Réponse perdue après acceptation') }
    }
    return reponse
  })
  const tiers = new ClientWebDAV({ baseUrl: `${base}/remote.php/dav/files/olivier/MonCorpus/${dossier}`, identifiants: { utilisateur: 'olivier', motDePasse: 'olivier-olivier-5678' } })
  const f = fixtureLocuteursDistants(), dir = mkdtempSync(join(tmpdir(), 'sonal-locuteurs-nc-'))
  if (avecTiers) {
    f.corpus.locuteurs.c = { id: 'c', nom: 'Chloé' }
    f.corpus.cas = { suivi: { id: 'suivi', nom: 'Suivi', memo: '', creeLe: '', modifieLe: '', rattachements: [], regles: [{ type: 'locuteur', locuteurId: 'b', inclureEnqueteurs: true }] } }
    const tiers = structuredClone(f.entretiens[2]); tiers.id = 'D'; tiers.titre = 'Entretien D'
    tiers.data.participations[0] = { ...tiers.data.participations[0], locuteurRef: 'c', nom: 'Chloé', rapprochementsRefuses: [{ type: 'locuteur', locuteurId: 'b' }] }
    f.entretiens.push(tiers); f.corpus.membership.D = { ...f.corpus.membership.C, titre: tiers.titre }
  }
  await client.creerDossier('entretiens'); await client.creerDossier('verrous')
  await client.putTexte('corpus.crp', JSON.stringify(f.corpus), { ifNoneMatch: '*' })
  for (const s of f.sources()) await client.putTexte(`entretiens/${s.id}.json`, s.contenu, { ifNoneMatch: '*' })
  const miroir = new MiroirWebDAV(client, dir); await miroir.tirer()
  const store = new CorpusStore(dir); store.lectureSeule = true
  const identite = { userId: 'max', machineId: 'qualification-locuteurs', sessionId: randomUUID() }
  const recreer = () => new TransactionsCorpus(client, miroir, () => store, () => identite, { verrouNatif: natif })
  const reserve = (userId: string, autreClient: ClientWebDAV) => {
    const id = { userId, machineId: 'autre-poste', sessionId: randomUUID() }
    return natif ? new ProviderFilesLock(autreClient, () => id) : new ProviderPutConditionnel(autreClient, () => id)
  }
  const commande = () => ({ type: 'renommerGlobal' as const, locuteurId: 'a', nom: 'Alice publiée', attendu: f.attendu() })
  return { client, tiers, dir, f, store, tx: recreer(), recreer, reserve, chemin: natif ? 'entretiens/A.json' : 'verrous/A.lock.json', commande,
    retarderFinalisation: () => { finalisationRetardee = true },
    retarderEntretien: () => { entretienRetarde = true },
    envoyerRequeteRetardee: async () => { if (!requeteRetardee) throw new Error('Requête absente'); finalisationRetardee = false; return fetch(requeteRetardee) },
    perdre: () => { perte = true }, bloquerFinalisation: (valeur: boolean) => { finalisationBloquee = valeur }, putsA: () => putsA, nettoyer: async () => { await parent.supprimer(dossier).catch(() => {}); rmSync(dir, { recursive: true, force: true }) } }
}

for (const port of [8080, 8081]) {
  const pret = await fetch(`http://localhost:${port}/status.php`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok).catch(() => false)
  describe.skipIf(!pret)(`corrections locuteurs Nextcloud réel :${port}`, () => {
    test('les aperçus successifs ne téléchargent que les entretiens modifiés', { timeout: 120_000 }, async () => {
      const b = await banc(port)
      const lire = vi.spyOn(b.client, 'getTexteAvecEtag')
      try {
        const premier = await b.tx.lireDetailsLocuteursCorrection()
        expect(JSON.stringify(premier.inventaire)).toBe(b.f.attendu())
        expect(lire.mock.calls.map(([p]) => p)).toEqual(['corpus.crp', 'corpus.crp'])
        lire.mockClear()
        expect(await b.tx.lireDetailsLocuteursCorrection()).toEqual(premier)
        expect(lire.mock.calls.map(([p]) => p)).toEqual(['corpus.crp', 'corpus.crp'])
        const chemin = 'entretiens/C.json', version = await b.client.getTexteAvecEtag(chemin)
        b.f.entretiens[2].data.participations[0].nom = 'Nouveau nom'
        await b.client.putTexte(chemin, b.f.sources()[2].contenu, { ifMatch: version.etag! })
        lire.mockClear()
        expect(JSON.stringify((await b.tx.lireDetailsLocuteursCorrection()).inventaire)).toBe(b.f.attendu())
        expect(lire.mock.calls.map(([p]) => p)).toEqual(['corpus.crp', chemin, 'corpus.crp'])
      } finally { lire.mockRestore(); await b.nettoyer() }
    })

    test('refuse les deux comptes et un autre poste du même compte, puis conserve toutes les données au renommage', { timeout: 120_000 }, async () => {
      const b = await banc(port), tiers = b.reserve('olivier', b.tiers), autrePoste = b.reserve('max', b.client)
      try {
        const avant = await b.client.getTexte('corpus.crp')
        for (const reservation of [tiers, autrePoste]) {
          expect((await reservation.acquerir(b.chemin)).ok).toBe(true)
          await expect(b.tx.corrigerLocuteurs(b.commande())).rejects.toThrow('en cours de modification')
          expect(await b.client.getTexte('corpus.crp')).toBe(avant)
          await reservation.liberer(b.chemin)
        }
        await b.tx.corrigerLocuteurs(b.commande())
        for (const e of b.f.entretiens) {
          const apres = JSON.parse(await b.client.getTexte(`entretiens/${e.id}.json`))
          expect(apres).toEqual(e.id === 'C' ? e.data : { ...e.data, lastModified: expect.any(String), participations: [{ ...e.data.participations[0], nom: 'Alice publiée' }] })
        }
        expect(b.tx.lireSuiviCorrectionLocuteurs()).toBeNull()
      } finally { await tiers.liberer(b.chemin).catch(() => {}); await autrePoste.liberer(b.chemin).catch(() => {}); await b.nettoyer() }
    })

    test('réunion : pas de retrait prématuré, reprise de finalisation, cas et refus de tiers conservés', { timeout: 120_000 }, async () => {
      const b = await banc(port, true)
      try {
        b.bloquerFinalisation(true)
        await expect(b.tx.corrigerLocuteurs({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Identité commune', uniformiserNoms: false, attendu: b.f.attendu() })).rejects.toThrow()
        expect(JSON.parse(await b.client.getTexte('corpus.crp')).locuteurs.b).toBeDefined()
        expect(JSON.parse(await b.client.getTexte('entretiens/C.json')).participations[0].locuteurRef).toBe('a')
        const suivi = b.tx.lireSuiviCorrectionLocuteurs()!; expect(suivi.etat).toBe('a-reprendre')
        b.bloquerFinalisation(false)
        const repris = b.recreer(); await repris.reprendreCorrectionLocuteurs(suivi.operationId)
        const corpus = JSON.parse(await b.client.getTexte('corpus.crp'))
        expect(corpus.locuteurs.b).toBeUndefined()
        expect(corpus.cas.suivi.regles).toEqual([{ type: 'locuteurs', membres: [{ locuteurId: 'a', inclureEnqueteurs: true }] }])
        expect(JSON.parse(await b.client.getTexte('entretiens/D.json')).participations[0].rapprochementsRefuses).toEqual([{ type: 'locuteur', locuteurId: 'a' }])
        const avant = await b.client.getTexte('entretiens/C.json')
        await repris.corrigerLocuteurs({ type: 'supprimerVide', locuteurId: 'vide', attendu: JSON.stringify(b.store.inventaireIdentitesLocuteurs()) })
        expect(JSON.parse(await b.client.getTexte('corpus.crp')).locuteurs.vide).toBeUndefined()
        expect(await b.client.getTexte('entretiens/C.json')).toBe(avant)
      } finally { await b.nettoyer() }
    })

    test('requête retardée : protection conservée, neutralisation puis reprise sans acceptation tardive', { timeout: 120_000 }, async () => {
      const b = await banc(port, true), autre = new ProviderPutConditionnel(b.client, () => ({ userId: 'max', machineId: 'autre-poste', sessionId: randomUUID() }))
      try {
        b.retarderFinalisation()
        await expect(b.tx.corrigerLocuteurs({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Identité commune', uniformiserNoms: false, attendu: b.f.attendu() })).rejects.toThrow('doit être vérifié')
        const suivi = b.tx.lireSuiviCorrectionLocuteurs()!, repris = b.recreer()
        expect((await autre.acquerir('verrous/corpus.lock.json')).ok).toBe(false)
        await repris.reconcilierCorrectionLocuteurs(suivi.operationId)
        expect(repris.lireSuiviCorrectionLocuteurs()?.etat).toBe('a-reprendre')
        expect(JSON.parse(await b.client.getTexte('corpus.crp')).locuteurs.b).toBeDefined()
        expect((await b.envoyerRequeteRetardee()).status).toBe(412)
        await repris.reprendreCorrectionLocuteurs(suivi.operationId)
        expect(repris.lireSuiviCorrectionLocuteurs()).toBeNull()
        const corpus = JSON.parse(await b.client.getTexte('corpus.crp'))
        expect(corpus.locuteurs.b).toBeUndefined()
        expect(corpus.cas.suivi.regles).toEqual([{ type: 'locuteurs', membres: [{ locuteurId: 'a', inclureEnqueteurs: true }] }])
        expect(JSON.parse(await b.client.getTexte('entretiens/D.json')).participations[0].rapprochementsRefuses).toEqual([{ type: 'locuteur', locuteurId: 'a' }])
        expect((await autre.acquerir('verrous/corpus.lock.json')).ok).toBe(true)
        await autre.liberer('verrous/corpus.lock.json')
      } finally { await autre.liberer('verrous/corpus.lock.json').catch(() => {}); await b.nettoyer() }
    })

    test('envoi non accepté : vérifier puis arrêter libère le corpus sans laisser passer une ancienne requête', { timeout: 120_000 }, async () => {
      const b = await banc(port)
      try {
        b.retarderEntretien()
        await expect(b.tx.corrigerLocuteurs(b.commande())).rejects.toThrow('doit être vérifié')
        const suivi = b.tx.lireSuiviCorrectionLocuteurs()!, repris = b.recreer()
        await repris.reconcilierCorrectionLocuteurs(suivi.operationId)
        expect(repris.lireSuiviCorrectionLocuteurs()).toMatchObject({ etat: 'a-reprendre', termines: 0 })
        await repris.arreterCorrectionLocuteurs(suivi.operationId)
        expect(repris.lireSuiviCorrectionLocuteurs()).toBeNull()
        expect((await b.envoyerRequeteRetardee()).status).toBe(412)
        expect(JSON.parse(await b.client.getTexte('entretiens/A.json'))).toEqual(b.f.entretiens[0].data)
        await repris.corrigerLocuteurs(b.commande())
        expect(JSON.parse(await b.client.getTexte('entretiens/A.json')).participations[0].nom).toBe('Alice publiée')
      } finally { await b.nettoyer() }
    })

    test('distinction réciproque : réponse perdue, reprise puis réexamen sans regroupement', { timeout: 120_000 }, async () => {
      const b = await banc(port)
      try {
        const reference = { entretienId: 'A', participationId: 'local' }, cible = { entretienId: 'C', participationId: 'local' }
        const attendu = JSON.stringify((await b.tx.lireDetailsLocuteursCorrection()).inventaire)
        const avant = b.putsA(); b.perdre()
        await expect(b.tx.corrigerLocuteurs({ type: 'ecarterRapprochement', reference, cible, attendu })).rejects.toThrow('doit être vérifié')
        const suivi = b.tx.lireSuiviCorrectionLocuteurs()!, repris = b.recreer()
        const acquis = await b.client.getTexte('entretiens/A.json')
        await repris.reconcilierCorrectionLocuteurs(suivi.operationId)
        await repris.reprendreCorrectionLocuteurs(suivi.operationId)
        expect(b.putsA()).toBe(avant + 1)
        expect(await b.client.getTexte('entretiens/A.json')).toBe(acquis)
        const refus = { type: 'locuteur' as const, locuteurId: 'b' }
        expect(JSON.parse(acquis).participations[0].rapprochementsRefuses).toEqual([refus])
        expect(JSON.parse(await b.client.getTexte('entretiens/C.json')).participations[0].rapprochementsRefuses).toEqual([{ type: 'locuteur', locuteurId: 'a' }])
        await repris.corrigerLocuteurs({ type: 'retablirRapprochement', reference, cible: refus,
          attendu: JSON.stringify((await repris.lireDetailsLocuteursCorrection()).inventaire) })
        for (const e of b.f.entretiens) {
          const contenu = await b.client.getTexte(`entretiens/${e.id}.json`)
          if (e.id === 'B') expect(contenu).toBe(JSON.stringify(e.data))
          else expect(JSON.parse(contenu)).toEqual({ ...e.data, lastModified: expect.any(String) })
        }
        expect(repris.lireSuiviCorrectionLocuteurs()).toBeNull()
      } finally { await b.nettoyer() }
    })

    test.each(['note liée', 'valeur non choisie', 'valeur choisie'] as const)('reprise d’informations pendant la publication dans la source : %s', { timeout: 120_000 }, async cas => {
      const b = await banc(port), local = join(b.dir, 'autre-poste')
      const moi = { userId: 'olivier', machineId: 'autre-poste', sessionId: randomUUID() }
      const session = new SessionsDEntretien(b.tiers, new MiroirWebDAV(b.tiers, local), () => moi, undefined, undefined,
        { verrouNatif: port === 8080, gardePublication: new GardePublicationWebDAV(b.tiers, () => moi, local) })
      const source = 'entretiens/B.json', cible = 'entretiens/A.json'
      try {
        const edition = structuredClone(b.f.entretiens[1].data), variables: string[] = []
        if (cas === 'note liée') {
          const categorie = await b.tx.executer(() => b.store.ajouterCategorieNote('Analyse', '#123456'))
          const note = edition.notes![0]
          edition.notes = [
            { ...note, id: 'nouvelle', corps: 'Nouvelle note liée', categorieId: categorie.id },
            { ...note, rang: 1, participationIds: [], modifieLe: new Date().toISOString() },
          ]
        } else {
          const { id } = await b.tx.executer(() => b.store.ajouterVariable('Équipe', 'participation'))
          const corpus = await b.tx.executer(() => b.store.ajouterModalite(id, 'Nuit'))
          edition.participations[0].valeursLoc[id] = corpus.variables[id].modalites[0].id
          if (cas === 'valeur choisie') variables.push(id)
        }
        expect(await session.ouvrir('B')).toMatchObject({ etat: 'a-nous' })
        const attendu = JSON.stringify((await b.tx.lireDetailsLocuteursCorrection()).inventaire)
        writeFileSync(join(local, source), JSON.stringify(edition))
        session.noterSale('B')
        const envois = vi.spyOn(b.tiers, 'putTexte')
        const lire = b.client.getTexteAvecEtag.bind(b.client), observation = b.reserve('olivier', b.tiers)
        let publiee = false
        vi.spyOn(b.client, 'getTexteAvecEtag').mockImplementation(async (nom, ...args) => {
          // Attendre que la correction réserve la cible, avant son dernier contrôle de la source.
          if (nom === cible && !publiee && (await observation.etat(b.chemin))?.userId === 'max') {
            expect(await session.publier('B')).toEqual({ ok: true })
            publiee = true
          }
          return lire(nom, ...args)
        })
        const copier = (attendu: string) => b.tx.corrigerLocuteurs({ type: 'reprendreInformations', attendu,
          reference: { entretienId: 'A', participationId: 'local' }, source: { entretienId: 'B', participationId: 'local' },
          choix: { pseudo: true, variables, remplacer: true } })
        const avantCopie = b.putsA()
        if (cas === 'valeur choisie') {
          await expect(copier(attendu)).rejects.toThrow('ont changé')
          expect(b.putsA()).toBe(avantCopie)
          expect(JSON.parse(await b.client.getTexte(cible))).toEqual(b.f.entretiens[0].data)
          expect(b.tx.lireSuiviCorrectionLocuteurs()).toBeNull()
          await copier(JSON.stringify((await b.tx.lireDetailsLocuteursCorrection()).inventaire))
        } else await copier(attendu)
        expect(b.putsA()).toBe(avantCopie + 1)
        expect(publiee).toBe(true)
        expect(envois.mock.calls.map(([p]) => p)).toEqual([source])
        expect(JSON.parse(await b.client.getTexte(source))).toEqual(edition)
        const a = b.f.entretiens[0].data
        expect(JSON.parse(await b.client.getTexte(cible))).toEqual({ ...a, lastModified: expect.any(String),
          participations: [{ ...a.participations[0], pseudo: 'Pseudo B', pseudoEtat: 'confirme',
            valeursLoc: cas === 'valeur choisie' ? edition.participations[0].valeursLoc : {} }] })
        expect(b.tx.lireSuiviCorrectionLocuteurs()).toBeNull()
      } finally {
        vi.restoreAllMocks()
        await session.fermerToutes()
        await b.nettoyer()
      }
    })

    test('reprise d’informations : la source réservée par un tiers reste intacte', { timeout: 120_000 }, async () => {
      const b = await banc(port), tiers = b.reserve('olivier', b.tiers)
      const chemin = port === 8080 ? 'entretiens/B.json' : 'verrous/B.lock.json'
      try {
        expect((await tiers.acquerir(chemin)).ok).toBe(true)
        const attendu = JSON.stringify((await b.tx.lireDetailsLocuteursCorrection()).inventaire)
        await b.tx.corrigerLocuteurs({ type: 'reprendreInformations', attendu,
          reference: { entretienId: 'A', participationId: 'local' }, source: { entretienId: 'B', participationId: 'local' },
          choix: { pseudo: true, variables: [], remplacer: true } })
        const a = b.f.entretiens[0].data
        expect(JSON.parse(await b.client.getTexte('entretiens/A.json'))).toEqual({ ...a, lastModified: expect.any(String),
          participations: [{ ...a.participations[0], pseudo: 'Pseudo B', pseudoEtat: 'confirme' }] })
        for (const s of b.f.sources().slice(1)) expect(await b.client.getTexte(`entretiens/${s.id}.json`)).toBe(s.contenu)
        expect(b.tx.lireSuiviCorrectionLocuteurs()).toBeNull()
      } finally { await tiers.liberer(chemin).catch(() => {}); await b.nettoyer() }
    })

    test.each(['dissocierSelection', 'individualiserSelection'] as const)('%s : identités conservées après une réponse perdue', { timeout: 120_000 }, async geste => {
      const b = await banc(port)
      try {
        const dissocier = geste === 'dissocierSelection'
        const participations = ['A', 'B'].map(entretienId => ({ entretienId, participationId: 'local' }))
        if (!dissocier) {
          for (const e of b.f.entretiens.slice(0, 2)) {
            e.data.participations[0].locuteurRef = null
            const chemin = `entretiens/${e.id}.json`, version = await b.client.getTexteAvecEtag(chemin)
            await b.client.putTexte(chemin, JSON.stringify(e.data), { ifMatch: version.etag! })
          }
        }
        const attendu = JSON.stringify((await b.tx.lireDetailsLocuteursCorrection()).inventaire)
        const avant = b.putsA(); b.perdre()
        await expect(b.tx.corrigerLocuteurs(dissocier
          ? { type: 'dissocierSelection', locuteurId: 'a', participations: participations.slice(0, 1), attendu }
          : { type: 'individualiserSelection', participations, attendu })).rejects.toThrow('doit être vérifié')
        const suivi = b.tx.lireSuiviCorrectionLocuteurs()!, repris = b.recreer()
        const definitions = JSON.parse(await b.client.getTexte('corpus.crp')).locuteurs
        const crees = Object.keys(definitions).filter(id => !Object.hasOwn(b.f.corpus.locuteurs, id))
        expect(crees).toHaveLength(dissocier ? 1 : 2)
        const acquis = await b.client.getTexte('entretiens/A.json')
        expect(JSON.parse(acquis).participations[0].locuteurRef).toBe(crees[0])
        await repris.reconcilierCorrectionLocuteurs(suivi.operationId)
        await repris.reprendreCorrectionLocuteurs(suivi.operationId)
        expect(repris.lireSuiviCorrectionLocuteurs()).toBeNull()
        expect(b.putsA()).toBe(avant + 1)
        expect(await b.client.getTexte('entretiens/A.json')).toBe(acquis)
        expect(JSON.parse(await b.client.getTexte('corpus.crp')).locuteurs).toEqual(definitions)
        const voix = JSON.parse(await b.client.getTexte('entretiens/B.json')).participations[0]
        expect(voix.locuteurRef).toBe(dissocier ? 'a' : crees[1])
        if (dissocier) expect(voix.rapprochementsRefuses).toEqual([{ type: 'locuteur', locuteurId: crees[0] }])
        expect(await b.client.getTexte('entretiens/C.json')).toBe(b.f.sources()[2].contenu)
      } finally { await b.nettoyer() }
    })

    test.each([1, 2])('réponse perdue : reprise du suivi v%i après redémarrage, vérification sans PUT puis fin sans doublon', { timeout: 120_000 }, async version => {
      const b = await banc(port)
      try {
        b.perdre(); const avant = b.putsA()
        await expect(b.tx.corrigerLocuteurs(b.commande())).rejects.toThrow('doit être vérifié')
        const suivi = b.tx.lireSuiviCorrectionLocuteurs()!; expect(suivi.etat).toBe('a-verifier')
        const fichier = join(b.dir, '.corrections-locuteurs-webdav.json')
        if (version === 1) {
          const destination = destinationCorrectionLocuteurs(b.client.config.baseUrl, 'max')
          const ancien = new JournalCorrectionsLocuteursWebDAV(b.dir, destination).lire()!
          const c = b.f.sources().find(s => s.id === 'C')!
          ancien.sources.push({ id: c.id, avant: c.contenu, apres: c.contenu })
          const { plan } = JSON.parse(readFileSync(fichier, 'utf8'))
          writeFileSync(fichier, JSON.stringify(ancien))
          rmSync(join(b.dir, `.corrections-locuteurs-webdav.plan-${plan}.json`))
        }
        await expect(b.tx.executer(() => b.store.ajouterCategorie('Interdite'))).rejects.toThrow('reste à terminer')
        const repris = b.recreer()
        await repris.reconcilierCorrectionLocuteurs(suivi.operationId)
        expect(JSON.parse(readFileSync(fichier, 'utf8')).version).toBe(2)
        expect(b.putsA()).toBe(avant + 1)
        await repris.reprendreCorrectionLocuteurs(suivi.operationId)
        expect(b.putsA()).toBe(avant + 1)
        expect(repris.lireSuiviCorrectionLocuteurs()).toBeNull()
        expect(JSON.parse(await b.client.getTexte('corpus.crp')).locuteurs.a.nom).toBe('Alice publiée')
      } finally { await b.nettoyer() }
    })
  })
}
