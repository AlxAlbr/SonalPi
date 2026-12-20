import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { JournalRenommageAnonWebDAV, type LotRenommageWebDAV } from '../../src/main/distant/journalRenommageAnonWebDAV'
import * as fichiersSuivi from '../../src/main/distant/fichiersSuiviWebDAV'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ClientWebDAV, type ImplementationFetch } from '../../src/main/webdav/client'
import { ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { ProviderFilesLock } from '../../src/main/verrous/providerFilesLock'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'
import { fixtureRenommageAnon } from '../fixtures/renommageAnon'
import { simulerVersionsWebDAV } from '../fixtures/versionsWebDAV'
import { serviceRenommageWebDAV, preparationRenommageWebDAV } from '../fixtures/renommageAnonWebDAV'

const dossiers: string[] = []
afterEach(() => { vi.restoreAllMocks(); for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true }) })
function banc(natif = false, nombre = 3) {
  const serveur = new ServeurWebDAVMemoire({ olivier: 'pass-oli' })
  serveur.creerDossierRelatif('verrous')
  const f = fixtureRenommageAnon(Array.from({ length: nombre }, (_, i) => `e${i + 1}`))
  for (const s of f.sources.slice(2)) s.data.annotations = []
  serveur.poser('corpus.crp', JSON.stringify(f.corpus, null, 2))
  for (const s of f.sources) serveur.poser(`entretiens/${s.id}.json`, JSON.stringify(s.data, null, 2))
  const dir = mkdtempSync(join(tmpdir(), 'sonal-rename-dav-')); dossiers.push(dir)
  const puts: string[] = []; const pistes: string[] = []; const miroirs: string[] = []; const sessions: string[] = []
  const pieges = { avant: async (_chemin: string, _init?: RequestInit) => {}, apres: async (_chemin: string, _init?: RequestInit) => {},
    reponse: (_chemin: string, _init?: RequestInit): Response | null => null }
  const fetch: ImplementationFetch = async (url, init) => {
    const chemin = new URL(String(url)).pathname.replace(`${serveur.racineDav}/`, '')
    pistes.push(`${init?.method ?? 'GET'} ${chemin}`)
    await pieges.avant(chemin, init)
    const r = pieges.reponse(chemin, init) ?? await serveur.fetch(url, init)
    if (init?.method === 'PUT' && r.ok && (chemin === 'corpus.crp' || chemin.startsWith('entretiens/'))) puts.push(chemin)
    await pieges.apres(chemin, init)
    return r
  }
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, fetch)
  const options = serviceRenommageWebDAV(client, dir, natif, sessions, (chemin) => { miroirs.push(chemin) })
  const preparer = async () => preparationRenommageWebDAV(options.store, await options.service.instantane(), f.demande)
  const reprendre = async (service = options.service) => {
    const r = await service.preparerReprise(service.lireSuivi()!.operationId)
    return service.appliquer(preparationRenommageWebDAV(options.store, r.instantane, r.demande, r))
  }
  const tiers = async (id: string) => {
    const c = serveur.client({ utilisateur: 'olivier', motDePasse: 'pass-oli' })
    const identite = { userId: 'olivier', machineId: 'autre', sessionId: 'autre' }
    const provider = natif ? new ProviderFilesLock(c, () => identite) : new ProviderPutConditionnel(c, () => identite)
    const chemin = natif ? `entretiens/${id}.json` : `verrous/${id}.lock.json`
    expect((await provider.acquerir(chemin)).ok).toBe(true)
    return () => provider.liberer(chemin)
  }
  return { serveur, client, dir, puts, pistes, pieges, sessions, miroirs, preparer, reprendre, tiers, f, ...options }
}
function bancAvecVersions(natif: boolean, nombre = 3, lectureImmediate = false) {
  const b = banc(natif, nombre)
  return { ...b, ...simulerVersionsWebDAV(b.client, b.serveur, b.f.sources, lectureImmediate) }
}

for (const natif of [false, true]) describe(`renommage WebDAV ciblé — ${natif ? 'natif' : 'conditionnel'}`, () => {
  test('les inventaires protégés relisent les cibles mais pas les 198 autres entretiens stables', async () => {
    const b = bancAvecVersions(natif, 200), p = await b.preparer()
    b.pistes.length = 0
    const resultat = await b.service.appliquer(p)
    expect(resultat).toMatchObject({ statut: 'termine', entretiens: 2, annotations: 4 })
    expect(b.liste).toHaveBeenCalledTimes(4)
    const lectures = b.pistes.filter(p => p.startsWith('GET entretiens/'))
    expect(lectures).toHaveLength(10)
    expect(new Set(lectures)).toEqual(new Set(['GET entretiens/e1.json', 'GET entretiens/e2.json']))
    expect(b.pistes.filter(p => p === 'PUT verrous/corpus.lock.json').length).toBeLessThan(30)
    expect(b.miroirs).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
  })
  test.each(['préparation', 'contrôle final'] as const)('nouvel usage pendant la lecture des cibles : %s', async phase => {
    const b = bancAvecVersions(natif), p = await b.preparer()
    const controle = phase === 'contrôle final'
    b.pieges.avant = async (chemin, init) => {
      if (init?.method === 'GET' && chemin === 'entretiens/e2.json' && b.liste.mock.calls.length === (controle ? 3 : 1)) {
        b.serveur.poser('entretiens/e3.json', JSON.stringify(b.f.sources[0].data))
      }
    }
    if (!controle) {
      await expect(b.service.appliquer(p)).rejects.toThrow('nouveaux usages')
      expect(b.puts).toEqual([])
      expect(b.service.lireSuivi()).toBeNull()
    } else {
      expect(await b.service.appliquer(p)).toMatchObject({ statut: 'partiel', nouvellesCibles: ['e3'] })
      b.pieges.avant = async () => {}
      b.liste.mockClear(); b.pistes.length = 0
      expect(await b.reprendre()).toMatchObject({ statut: 'termine', annotations: 6 })
      expect(b.liste).not.toHaveBeenCalled()
      expect(b.pistes.filter(p => p === 'GET entretiens/e1.json')).toHaveLength(3)
      expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json', 'entretiens/e3.json'])
    }
  })
  test('même version dans la seconde de modification : la non-cible est relue', async () => {
    const b = bancAvecVersions(natif, 3, true), p = await b.preparer()
    b.liste.mockResolvedValue(b.versions())
    b.serveur.poser('entretiens/e3.json', JSON.stringify(b.f.sources[0].data))
    await expect(b.service.appliquer(p)).rejects.toThrow('nouveaux usages')
    expect(b.puts).toEqual([])
  })
  test('perte de la réservation pendant la vérification des versions : aucune publication', async () => {
    const b = bancAvecVersions(natif), p = await b.preparer()
    b.liste.mockResolvedValueOnce(b.versions()).mockImplementationOnce(async () => {
      b.serveur.poser('verrous/corpus.lock.json', JSON.stringify({ userId: 'olivier', sessionId: 'autre' }))
      return b.versions()
    })
    await expect(b.service.appliquer(p)).rejects.toThrow('verrou du renommage a été perdu')
    expect(b.puts).toEqual([])
    expect(b.service.lireSuivi()).toBeNull()
    expect(JSON.parse(b.serveur.contenuDe('verrous/corpus.lock.json')!).userId).toBe('olivier')
  })
  test('perte de lecture en fin d’inventaire : pas de publication sur la foi du cache', async () => {
    const b = bancAvecVersions(natif), p = await b.preparer()
    const sansAcces = b.versions()
    sansAcces[2].lectureAutorisee = false
    b.liste.mockResolvedValueOnce(b.versions()).mockResolvedValueOnce(sansAcces)
    b.pieges.reponse = (chemin, init) => chemin === 'entretiens/e3.json' && init?.method === 'GET' ? new Response(null, { status: 403 }) : null
    await expect(b.service.appliquer(p)).rejects.toThrow('à résoudre')
    expect(b.puts).toEqual([])
    expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })
  test('échec de la liste de contrôle : repli sur le contenu distant sans écrasement', async () => {
    const b = bancAvecVersions(natif), p = await b.preparer()
    b.pistes.length = 0
    b.liste.mockResolvedValueOnce(b.versions()).mockRejectedValueOnce(new Error('Dossier indisponible'))
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'termine' })
    expect(b.pistes.filter(p => p === 'GET entretiens/e3.json')).toHaveLength(1)
    expect(b.miroirs).not.toContain('entretiens/e3.json')
  })
  test('150 membres, deux cibles : définition puis seules cibles, aucun verrou ni miroir des autres', async () => {
    const b = banc(natif, 150); const p = await b.preparer()
    expect(b.pistes.every((p) => p.startsWith('GET'))).toBe(true)
    b.sessions.push('e3')
    const liberer = await b.tiers('e4')
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'termine', annotations: 4, incluses: 2, entretiens: 2, definitionModifiee: true })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
    expect(b.miroirs).toEqual(b.puts)
    const avant = b.f.sources[0].data
    const apres = JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!)
    expect(apres.participations).toEqual(avant.participations)
    expect(apres.definitionsAnonLocales).toEqual(avant.definitionsAnonLocales)
    expect(apres.annotations.filter((a: { id: string }) => !['a0', 'a5'].includes(a.id))).toEqual(avant.annotations.filter((a) => !['a0', 'a5'].includes(a.id)))
    expect(b.pistes.filter((p) => /^(PUT verrous\/e|LOCK entretiens\/e)/.test(p)).every((p) => /\/e[124](?:\.|\/)/.test(p))).toBe(true)
    expect(b.service.lireSuivi()).toBeNull()
    await liberer()
  })
  test('cible tenue : succès acquis et reprise fraîche, pas de rejeu du premier entretien', async () => {
    const b = banc(natif); const p = await b.preparer(); const liberer = await b.tiers('e2')
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'partiel', annotations: 2, entretiens: 1 })
    const suivi = b.service.lireSuivi()!
    expect(suivi.cibles).toContainEqual(expect.objectContaining({ id: 'e2', etat: 'a-faire' }))
    expect(JSON.stringify(suivi)).not.toContain('Rue Karine')
    if (process.platform !== 'win32') expect(statSync(join(b.dir, '.renommage-anon-webdav.json')).mode & 0o777).toBe(0o600)
    suivi.cibles[0].id = 'faux'; suivi.bilan.annotations = 100
    expect(b.service.lireSuivi()!.bilan.annotations).toBe(2)
    await expect(b.service.instantane()).rejects.toThrow('reste à reprendre')
    await liberer()
    expect(await b.reprendre(b.creer())).toMatchObject({ statut: 'termine', annotations: 4, entretiens: 2 })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
  })
  test('cible changée différée, modification étrangère acceptée et aucun écrasement', async () => {
    const b = banc(natif); const p = await b.preparer()
    for (const id of ['e2', 'e3']) {
      const data = JSON.parse(b.serveur.contenuDe(`entretiens/${id}.json`)!)
      data.meta.titre = 'Publication concurrente synthétique'
      b.serveur.poser(`entretiens/${id}.json`, JSON.stringify(data))
    }
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'partiel', annotations: 2 })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json'])
    expect(await b.reprendre()).toMatchObject({ statut: 'termine', annotations: 4 })
    expect(JSON.parse(b.serveur.contenuDe('entretiens/e2.json')!).meta.titre).toBe('Publication concurrente synthétique')
    expect(b.miroirs).not.toContain('entretiens/e3.json')
  })
  test('nouvel usage avant publication refuse ; après publication exige une nouvelle cible consentie', async () => {
    const b = banc(natif); const p = await b.preparer()
    const e3 = structuredClone(b.f.sources[0].data)
    b.serveur.poser('entretiens/e3.json', JSON.stringify(e3))
    await expect(b.service.appliquer(p)).rejects.toThrow('nouveaux usages')
    expect(b.puts).toEqual([])
    e3.annotations = []
    b.serveur.poser('entretiens/e3.json', JSON.stringify(e3))
    b.pieges.apres = async (chemin, init) => {
      if (chemin === 'entretiens/e2.json' && init?.method === 'PUT') b.serveur.poser('entretiens/e3.json', JSON.stringify(b.f.sources[0].data))
    }
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'partiel', nouvellesCibles: ['e3'], annotations: 4 })
    b.pieges.apres = async () => {}
    expect(await b.reprendre()).toMatchObject({ statut: 'termine', annotations: 6, entretiens: 3 })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json', 'entretiens/e3.json'])
  })
  test('session récupérable ciblée différée ; non-ciblée ne refuse pas le lot', async () => {
    const b = banc(natif); const p = await b.preparer(); b.sessions.push('e2', 'e3')
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'partiel', annotations: 2 })
    b.sessions.splice(0, 1)
    expect(await b.reprendre()).toMatchObject({ statut: 'termine', annotations: 4 })
  })
  test('reprise retire la cible disparue sans recréer de décision', async () => {
    const b = banc(natif); const p = await b.preparer(); const liberer = await b.tiers('e2')
    await b.service.appliquer(p); await liberer()
    const data = JSON.parse(b.serveur.contenuDe('entretiens/e2.json')!)
    data.annotations = []
    b.serveur.poser('entretiens/e2.json', JSON.stringify(data))
    expect(await b.reprendre()).toMatchObject({ statut: 'termine', annotations: 2, ciblesRetirees: ['e2'] })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json'])
  })
  test('catégorie préservée à la reprise ; divergence de variante interdit la poursuite', async () => {
    const b = banc(natif); const p = await b.preparer(); const liberer = await b.tiers('e2')
    await b.service.appliquer(p); await liberer()
    const corpus = JSON.parse(b.serveur.contenuDe('corpus.crp')!)
    corpus.reglesAnon.personne.categorie = 'Catégorie concurrente'
    b.serveur.poser('corpus.crp', JSON.stringify(corpus))
    expect(await b.reprendre()).toMatchObject({ statut: 'termine' })
    expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).reglesAnon.personne.categorie).toBe('Catégorie concurrente')
    const c = banc(natif); const q = await c.preparer(); const rendre = await c.tiers('e2')
    await c.service.appliquer(q); await rendre()
    const divergent = JSON.parse(c.serveur.contenuDe('corpus.crp')!)
    divergent.reglesAnon.personne.pseudos = ['Choix concurrent']
    c.serveur.poser('corpus.crp', JSON.stringify(divergent))
    await expect(c.reprendre()).rejects.toThrow('définition du lot a changé')
    expect(c.puts).toEqual(['corpus.crp', 'entretiens/e1.json'])
  })
  test('réponse perdue : octets acceptés reconnus sans rejeu', async () => {
    const b = banc(natif)
    b.pieges.apres = async (chemin, init) => { if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') throw new Error('réponse perdue') }
    expect(await b.service.appliquer(await b.preparer())).toMatchObject({ statut: 'termine', annotations: 4 })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
  })
  test('réponse et relecture perdues : verrous conservés, instance vivante reprend sans nouveau PUT', async () => {
    const b = banc(natif); const p = await b.preparer(); let disparu = false
    b.pieges.apres = async (chemin, init) => { if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') { disparu = true; throw new Error('réponse perdue') } }
    b.pieges.avant = async (chemin, init) => { if (disparu && chemin === 'entretiens/e1.json' && init?.method === 'GET') throw new Error('lecture perdue') }
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'indetermine', annotations: 0, definitionModifiee: true })
    expect(b.service.lireSuivi()!.indeterminee).toBe(true)
    b.pieges.avant = async () => {}; b.pieges.apres = async () => {}
    await expect(b.reprendre(b.creer())).rejects.toThrow(/réservé|en cours de modification/)
    expect(await b.reprendre()).toMatchObject({ statut: 'termine', annotations: 4 })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
  })
  test('original relu après envoi incertain ne constitue jamais une preuve de refus', async () => {
    const b = banc(natif); const p = await b.preparer()
    b.pieges.avant = async (chemin, init) => { if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') throw new Error('avant transport') }
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'indetermine' })
    b.pieges.avant = async () => {}
    await expect(b.reprendre()).rejects.toThrow('indéterminée')
    expect(b.puts).toEqual(['corpus.crp'])
  })
  test('PUT définitivement refusé reste différé, sans état inconnu ni verrou conservé', async () => {
    const b = banc(natif)
    b.pieges.reponse = (chemin, init) => chemin === 'entretiens/e1.json' && init?.method === 'PUT' ? new Response(null, { status: 403 }) : null
    expect(await b.service.appliquer(await b.preparer())).toMatchObject({ statut: 'partiel', annotations: 2 })
    expect(b.service.lireSuivi()!.indeterminee).toBe(false)
    b.pieges.reponse = () => null
    expect(await b.reprendre(b.creer())).toMatchObject({ statut: 'termine', annotations: 4 })
  })
  test('modification entre GET et PUT : If-Match refuse l’écrasement', async () => {
    const b = banc(natif)
    b.pieges.avant = async (chemin, init) => {
      if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') {
        const data = JSON.parse(b.serveur.contenuDe(chemin)!); data.meta.titre = 'Course concurrente'
        b.serveur.poser(chemin, JSON.stringify(data))
      }
    }
    expect(await b.service.appliquer(await b.preparer())).toMatchObject({ statut: 'partiel', annotations: 2 })
    expect(b.service.lireSuivi()!.indeterminee).toBe(false)
    expect(JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!).meta.titre).toBe('Course concurrente')
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e2.json'])
  })
  test('ETag faible refuse l’inventaire, expiration refuse le PUT de la cible', async () => {
    const b = banc(natif)
    b.pieges.reponse = (chemin, init) => chemin === 'corpus.crp' && init?.method === 'GET'
      ? new Response(b.serveur.contenuDe(chemin), { headers: { ETag: 'W/"faible"' } }) : null
    await expect(b.service.instantane()).rejects.toThrow('ETag fort')
    b.pieges.reponse = () => null
    const p = await b.preparer(); let saute = false
    b.pieges.apres = async (chemin, init) => {
      if (!saute && b.puts.length && chemin === 'entretiens/e1.json' && init?.method === 'GET') {
        saute = true
        const futur = Date.now() + 600_000
        vi.spyOn(Date, 'now').mockReturnValue(futur)
      }
    }
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'partiel', annotations: 2 })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e2.json'])
  })
  test('contrôle final indisponible interdit une fausse fin complète', async () => {
    const b = banc(natif); const p = await b.preparer(); let final = false
    b.pieges.apres = async (chemin, init) => { if (chemin === 'entretiens/e2.json' && init?.method === 'PUT') final = true }
    b.pieges.avant = async (chemin, init) => { if (final && chemin === 'entretiens/e3.json' && init?.method === 'GET') throw new Error('source indisponible') }
    expect(await b.service.appliquer(p)).toMatchObject({ statut: 'partiel', annotations: 4, motif: expect.stringContaining('contrôle final') })
    b.pieges.avant = async () => {}
    expect(await b.reprendre()).toMatchObject({ statut: 'termine', annotations: 4 })
    expect(b.puts).toHaveLength(3)
  })
  test('panne de miroir après acquis : aucune compensation ni répétition', async () => {
    const b = banc(natif); const p = await b.preparer()
    const c = serviceRenommageWebDAV(b.client, b.dir, natif, [], () => { throw new Error('miroir indisponible') })
    expect(await c.service.appliquer({ ...p, store: c.store })).toMatchObject({ statut: 'partiel', definitionModifiee: true, annotations: 0 })
    await expect(c.service.preparerReprise(c.service.lireSuivi()!.operationId)).rejects.toThrow('miroir reste incomplet')
    const r = await c.creer().preparerReprise(c.service.lireSuivi()!.operationId)
    expect(await b.service.appliquer(preparationRenommageWebDAV(b.store, r.instantane, r.demande, r))).toMatchObject({ statut: 'termine', annotations: 4 })
    expect(b.puts).toHaveLength(3)
  })
  test('journal altéré, mauvaise destination et faux chemins refusés sans PUT', async () => {
    const b = banc(natif); const p = await b.preparer(); const liberer = await b.tiers('e2')
    await b.service.appliquer(p); await liberer()
    const chemin = join(b.dir, '.renommage-anon-webdav.json')
    const etat = JSON.parse(readFileSync(chemin, 'utf8'))
    const plan = join(b.dir, `.renommage-anon-webdav.plan-${etat.plan}.json`)
    expect(etat.version).toBe(2)
    expect(etat.cibles[0]).not.toHaveProperty('avant')
    if (process.platform !== 'win32') expect(statSync(plan).mode & 0o777).toBe(0o600)
    const original = readFileSync(plan, 'utf8')
    for (const alterer of [
      (j: any) => { j.destination = 'etrangere' },
      (j: any) => { j.cibles[0].id = '../faux' },
      (j: any) => { j.cibles[0].apres = j.cibles[0].apres.replace('Rue Karine', 'Autre texte') },
      (j: any) => { j.regleApres.pseudos = ['Autre choix'] },
      (j: any) => { j.cibles[0].annotations = 100 },
    ]) {
      const j = JSON.parse(original); alterer(j); writeFileSync(plan, JSON.stringify(j))
      expect(() => b.creer().lireSuivi()).toThrow('invalide')
    }
    rmSync(plan)
    expect(() => b.creer().lireSuivi()).toThrow('invalide')
    writeFileSync(plan, original)
    etat.cibles[1].etat = 'confirme'
    writeFileSync(chemin, JSON.stringify(etat))
    expect(() => b.creer().lireSuivi()).toThrow('invalide')
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json'])
  })

  test('un suivi ancien est validé, converti à la prochaine écriture puis repris sans rejouer les acquis', async () => {
    const b = banc(natif), p = await b.preparer(), liberer = await b.tiers('e2')
    await b.service.appliquer(p)
    const chemin = join(b.dir, '.renommage-anon-webdav.json')
    const etat = JSON.parse(readFileSync(chemin, 'utf8'))
    const journal = new JournalRenommageAnonWebDAV(b.dir, etat.destination)
    const ancien = journal.lire()!
    writeFileSync(chemin, JSON.stringify(ancien))
    rmSync(join(b.dir, `.renommage-anon-webdav.plan-${etat.plan}.json`))
    expect(b.creer().lireSuivi()?.bilan.annotations).toBe(2)
    expect(JSON.parse(readFileSync(chemin, 'utf8')).version).toBe(1)
    expect(await b.reprendre(b.creer())).toMatchObject({ statut: 'partiel', annotations: 2 })
    expect(JSON.parse(readFileSync(chemin, 'utf8')).version).toBe(2)
    await liberer()
    expect(await b.reprendre(b.creer())).toMatchObject({ statut: 'termine', annotations: 4 })
    expect(readdirSync(b.dir).some(n => n.includes('.plan-'))).toBe(false)
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
  })

  test('un autre accord, une copie modifiée ou une progression périmée ne peuvent pas écraser le suivi', async () => {
    const b = banc(natif), p = await b.preparer(), liberer = await b.tiers('e2')
    await b.service.appliquer(p); await liberer()
    const chemin = join(b.dir, '.renommage-anon-webdav.json')
    const etat = JSON.parse(readFileSync(chemin, 'utf8'))
    const journal = new JournalRenommageAnonWebDAV(b.dir, etat.destination)
    const j = journal.lire()!, perime = journal.lire()!, modifie = journal.lire()!
    modifie.cibles[1].apres += ' '
    expect(() => journal.ecrire(modifie)).toThrow('choix')
    expect(() => journal.ecrire(structuredClone(j), true)).toThrow('reste à terminer')
    j.motif = 'État courant'; journal.ecrire(j)
    expect(() => journal.ecrire(perime)).toThrow('a changé')
    expect(journal.lire()?.motif).toBe('État courant')
    const plan = join(b.dir, `.renommage-anon-webdav.plan-${etat.plan}.json`)
    writeFileSync(plan, '{}')
    expect(() => journal.ecrire(j)).toThrow('a changé')
  })

  test('échec du remplacement du plan à la reprise : l’ancien accord et les acquis restent lisibles', async () => {
    const b = banc(natif), p = await b.preparer(), liberer = await b.tiers('e2')
    await b.service.appliquer(p); await liberer()
    const tiers = structuredClone(b.f.sources[1].data)
    tiers.participations[0].nom = 'Modification par un autre poste'
    b.serveur.poser('entretiens/e2.json', JSON.stringify(tiers))
    const chemin = join(b.dir, '.renommage-anon-webdav.json'), avant = readFileSync(chemin, 'utf8')
    const ecrire = fichiersSuivi.ecrirePrive
    const panne = vi.spyOn(fichiersSuivi, 'ecrirePrive').mockImplementation((fichier, contenu) => {
      if (fichier === chemin) throw new Error('Disque plein')
      ecrire(fichier, contenu)
    })
    await expect(b.reprendre()).rejects.toThrow('Disque plein')
    panne.mockRestore()
    expect(readFileSync(chemin, 'utf8')).toBe(avant)
    expect(readdirSync(b.dir).filter(n => n.includes('.plan-'))).toHaveLength(1)
    expect(b.creer().lireSuivi()?.bilan.annotations).toBe(2)
    expect(await b.reprendre(b.creer())).toMatchObject({ statut: 'termine', annotations: 4 })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
    expect(JSON.parse(b.serveur.contenuDe('entretiens/e2.json')!).participations).toEqual(tiers.participations)
    expect(readdirSync(b.dir).some(n => n.includes('.plan-'))).toBe(false)
  })

  test('disque plein avant le plan : aucune publication', async () => {
    const b = banc(natif), p = await b.preparer(), ecrire = fichiersSuivi.ecrirePrive
    vi.spyOn(fichiersSuivi, 'ecrirePrive').mockImplementation((chemin, contenu) => {
      if (chemin.includes('.plan-')) throw new Error('Disque plein')
      ecrire(chemin, contenu)
    })
    await expect(b.service.appliquer(p)).rejects.toThrow('Disque plein')
    expect(b.puts).toEqual([])
    expect(b.creer().lireSuivi()).toBeNull()
  })

  test('disque plein après un envoi accepté : seule la relecture permet de poursuivre', async () => {
    const b = banc(natif), p = await b.preparer(), ecrire = fichiersSuivi.ecrirePrive
    const panne = vi.spyOn(fichiersSuivi, 'ecrirePrive').mockImplementation((chemin, contenu) => {
      if (b.puts.includes('entretiens/e1.json')) throw new Error('Disque plein')
      ecrire(chemin, contenu)
    })
    await expect(b.service.appliquer(p)).rejects.toThrow('Disque plein')
    panne.mockRestore()
    expect(b.creer().lireSuivi()?.indeterminee).toBe(true)
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json'])
    expect(await b.reprendre()).toMatchObject({ statut: 'termine', annotations: 4 })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
  })

  test('un ancien envoi incertain doit correspondre exactement à la copie de la cible', async () => {
    const b = banc(natif), p = await b.preparer()
    b.pieges.avant = async (chemin, init) => { if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') throw new Error('hors ligne') }
    await b.service.appliquer(p)
    const chemin = join(b.dir, '.renommage-anon-webdav.json')
    const etat = JSON.parse(readFileSync(chemin, 'utf8'))
    const ancien: LotRenommageWebDAV = new JournalRenommageAnonWebDAV(b.dir, etat.destination).lire()!
    ancien.cibles[0].avant = ancien.envoi!.avant; ancien.cibles[0].apres = ancien.envoi!.apres
    writeFileSync(chemin, JSON.stringify(ancien))
    expect(b.creer().lireSuivi()?.indeterminee).toBe(true)
    ancien.envoi!.apres += ' '
    writeFileSync(chemin, JSON.stringify(ancien))
    expect(() => b.creer().lireSuivi()).toThrow('invalide')
  })
})
