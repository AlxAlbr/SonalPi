import { afterEach, expect, test, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { ClientWebDAV } from '../src/main/webdav/client'
import { ProviderFilesLock } from '../src/main/verrous/providerFilesLock'
import { DELAIS_REESSAI_VERROU_MS, ProviderPutConditionnel } from '../src/main/verrous/providerPutConditionnel'
import { CorrectionsLocuteursWebDAV, destinationCorrectionLocuteurs } from '../src/main/distant/correctionsLocuteursWebDAV'
import { JournalCorrectionsLocuteursWebDAV } from '../src/main/distant/journalCorrectionsLocuteursWebDAV'
import { ServeurWebDAVMemoire } from './webdav/serveurWebdavMemoire'
import { fixtureLocuteursDistants } from './fixtures/locuteursDistants'
import { simulerVersionsWebDAV } from './fixtures/versionsWebDAV'
import { ApercusRetraitAliasDistants } from '../src/main/retraitAliasDistant'

const panne = vi.hoisted(() => ({ avantRemplacement: undefined as ((temporaire: string, fichier: string) => void) | undefined }))
vi.mock('node:fs', async original => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, renameSync: (...args: Parameters<typeof fs.renameSync>) => {
    panne.avantRemplacement?.(String(args[0]), String(args[1]))
    fs.renameSync(...args)
  } }
})

const dossiers: string[] = []
afterEach(() => {
  panne.avantRemplacement = undefined
  vi.restoreAllMocks()
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true })
})
function banc(natif = false, nombre = 3, cibles = nombre === 3 ? 2 : nombre) {
  const fixture = fixtureLocuteursDistants(), serveur = new ServeurWebDAVMemoire()
  for (let i = 3; i < nombre; i++) {
    const id = `E${i}`, e = structuredClone(fixture.entretiens[0]); e.id = id; e.titre = id
    fixture.entretiens.push(e); fixture.corpus.membership[id] = { ...fixture.corpus.membership.A, titre: id }
  }
  fixture.entretiens.forEach((e, i) => { e.data.participations[0].locuteurRef = i < cibles ? 'a' : 'b' })
  serveur.creerDossierRelatif('verrous')
  serveur.poser('corpus.crp', JSON.stringify(fixture.corpus))
  for (const s of fixture.sources()) serveur.poser(`entretiens/${s.id}.json`, s.contenu)
  const dir = mkdtempSync(join(tmpdir(), 'sonal-locuteurs-webdav-')); dossiers.push(dir)
  let intercepter: (r: Request) => Promise<Response | undefined> = async () => undefined
  const requetes: Request[] = [], miroir = new Map<string, string>(), sessions: string[] = []
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, async (input, init) => {
    const req = new Request(input, init); requetes.push(req)
    return await intercepter(req) ?? serveur.fetch(input, init)
  })
  const identite = () => ({ userId: 'max', machineId: 'poste', sessionId: randomUUID() })
  const recreer = () => new CorrectionsLocuteursWebDAV({ client, dirLocal: dir, utilisateur: () => 'max', sessionsLocales: () => sessions, verifierContexte: () => {},
    miroir: (chemin, contenu) => { miroir.set(chemin, contenu) },
    verrouCorpus: () => { const id = identite(); return { provider: new ProviderPutConditionnel(client, () => id), chemin: 'verrous/corpus.lock.json' } },
    verrouEntretien: (id) => { const propre = identite(); return { provider: natif ? new ProviderFilesLock(client, () => propre) : new ProviderPutConditionnel(client, () => propre), chemin: natif ? `entretiens/${id}.json` : `verrous/${id}.lock.json` } },
  })
  const commande = () => ({ type: 'renommerGlobal' as const, locuteurId: 'a', nom: 'Alice publiée', attendu: fixture.attendu() })
  const puts = () => requetes.filter((r) => r.method === 'PUT' && /\/(corpus\.crp|entretiens\/[^/]+\.json)$/.test(new URL(r.url).pathname))
  const cible = (r: Request, id: string) => new URL(r.url).pathname.endsWith(`/entretiens/${id}.json`)
  const journal = () => JSON.parse(readFileSync(join(dir, '.corrections-locuteurs-webdav.json'), 'utf8'))
  const suivi = () => new JournalCorrectionsLocuteursWebDAV(dir, destinationCorrectionLocuteurs(client.config.baseUrl, 'max')).lire()!
  const cheminPlan = () => join(dir, `.corrections-locuteurs-webdav.plan-${journal().plan}.json`)
  return { fixture, serveur, client, dir, recreer, service: recreer(), commande, puts, cible, journal, suivi, cheminPlan, requetes, miroir, sessions,
    intercepter: (fn: typeof intercepter) => { intercepter = fn } }
}

test.each([false, true])('aperçu natif=%s : sources serveur complètes, aucun verrou ni PUT de données', async (natif) => {
  const b = banc(natif), details = await b.service.lireDetails()
  expect(JSON.stringify(details.inventaire)).toBe(b.fixture.attendu())
  expect(details.inventaire.notes).toHaveLength(3)
  expect(b.requetes.every((r) => r.method === 'GET')).toBe(true)
  expect(b.miroir.size).toBe(0)
})

function bancAvecVersions(natif = false, lectureImmediate = false) {
  const b = banc(natif)
  const { liste, versions } = simulerVersionsWebDAV(b.client, b.serveur, b.fixture.entretiens, lectureImmediate)
  const lectures = () => b.requetes.splice(0).filter(r => r.method === 'GET').map(r => new URL(r.url).pathname.split('/').at(-1))
  return { ...b, liste, versions, lectures }
}

test('aperçus : seules les versions changées sont téléchargées, sans réutiliser une saisie locale', async () => {
  const b = bancAvecVersions(), avant = b.fixture.sources()[0].contenu, local = JSON.parse(avant)
  local.participations[0].nom = 'Saisie locale'
  const session = await b.service.lireDetails({ entretienId: 'A', avant, etag: b.serveur.etagDe('entretiens/A.json')!, candidat: JSON.stringify(local) })
  expect(JSON.stringify(session.inventaire)).toContain('Saisie locale')
  expect(b.lectures()).toEqual(['corpus.crp', 'A.json', 'B.json', 'C.json', 'corpus.crp'])
  expect(JSON.stringify((await b.service.lireDetails()).inventaire)).toBe(b.fixture.attendu())
  expect(b.liste).toHaveBeenCalledExactlyOnceWith('entretiens', true)
  expect(b.lectures()).toEqual(['corpus.crp', 'corpus.crp'])

  const perimee = b.commande()
  b.fixture.entretiens[2].data.participations[0].nom = 'Nouveau nom'
  b.serveur.poser('entretiens/C.json', b.fixture.sources()[2].contenu)
  expect(JSON.stringify((await b.service.lireDetails()).inventaire)).toBe(b.fixture.attendu())
  expect(b.lectures()).toEqual(['corpus.crp', 'C.json', 'corpus.crp'])
  await expect(b.service.appliquer(perimee)).rejects.toThrow('ont changé')
  expect(b.puts()).toEqual([])
  expect(b.lectures()).toEqual(['corpus.lock.json', 'corpus.crp', 'corpus.crp'])
  expect(b.liste).toHaveBeenCalledTimes(3)
})

test.each([false, true])('renommage natif=%s : les deux contrôles encadrent la réservation et aucune non-cible inchangée n’est téléchargée', async natif => {
  const b = bancAvecVersions(natif)
  await b.service.lireDetails(); b.lectures()
  const etats: boolean[] = []
  b.liste.mockImplementation(async () => {
    expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeDefined()
    etats.push(!!(natif ? b.serveur.verrouNatifDe('entretiens/B.json') : b.serveur.reservationDe('verrous/B.lock.json')))
    return b.versions()
  })
  await b.service.appliquer(b.commande())
  expect(etats).toEqual([false, true])
  expect(b.lectures().filter(p => /^[ABC]\.json$/.test(p!))).toEqual(['A.json', 'B.json', 'A.json', 'B.json'])
})

test.each([false, true])('renommage natif=%s : les notes publiées depuis l’aperçu restent intactes, y compris sur une cible', async natif => {
  const b = bancAvecVersions(natif), commande = b.commande()
  await b.service.lireDetails()
  for (const e of b.fixture.entretiens) {
    Object.assign(e.data.notes![0], { titre: 'Nouveau titre', corps: `Correction ${e.id}`, statut: 'public' })
    if (e.id === 'A') e.data.notes!.push({ ...e.data.notes![0], id: 'nouvelle', rang: 1 })
    if (e.id === 'B') e.data.notes = []
    if (e.id === 'C') e.data.notes![0].participationIds = []
    b.serveur.poser(`entretiens/${e.id}.json`, JSON.stringify(e.data))
  }
  await b.service.appliquer(commande)
  for (const e of b.fixture.entretiens) {
    const resultat = JSON.parse(b.serveur.contenuDe(`entretiens/${e.id}.json`)!)
    expect(resultat.notes).toEqual(e.data.notes)
    if (e.id === 'C') expect(resultat).toEqual(e.data)
    else expect(resultat.participations[0].nom).toBe(commande.nom)
  }
})

test.each(['ajout', 'retrait', 'nom', 'pseudo'] as const)('renommage : un changement de l’inventaire (%s) reste bloquant', async cas => {
  const b = bancAvecVersions(), commande = b.commande()
  await b.service.lireDetails(); b.lectures()
  const e = b.fixture.entretiens[cas === 'retrait' ? 0 : 2]
  if (cas === 'ajout') e.data.participations[0].locuteurRef = 'a'
  if (cas === 'retrait') e.data.participations[0].locuteurRef = 'b'
  if (cas === 'pseudo') e.data.participations[0].pseudo = 'Autre pseudonyme'
  if (cas === 'nom') e.data.participations[0].nom = 'Nom modifié ailleurs'
  b.serveur.poser(`entretiens/${e.id}.json`, JSON.stringify(e.data))
  await expect(b.service.appliquer(commande)).rejects.toThrow('ont changé')
  expect(b.puts()).toHaveLength(0)
  expect(b.lectures().filter(p => /^[ABC]\.json$/.test(p!))).toEqual([`${e.id}.json`])
})

test.each(['transcription', 'participation', 'corpus'] as const)('pendant les réservations : changement de %s', async cas => {
  const b = bancAvecVersions(), commande = b.commande()
  await b.service.lireDetails(); b.lectures()
  const tiers = structuredClone(b.fixture.entretiens[2].data)
  if (cas === 'participation') tiers.participations[0].locuteurRef = 'a'
  else tiers.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Changement sans rapport' }] }] }
  b.intercepter(async r => {
    if (r.method === 'PUT' && r.url.endsWith('/verrous/B.lock.json')) {
      if (cas === 'corpus') b.serveur.poser('corpus.crp', JSON.stringify({ ...b.fixture.corpus, nom: 'Autre nom' }))
      else b.serveur.poser('entretiens/C.json', JSON.stringify(tiers))
    }
  })
  if (cas === 'transcription') {
    await b.service.appliquer(commande)
    expect(b.serveur.contenuDe('entretiens/C.json')).toBe(JSON.stringify(tiers))
    expect(b.miroir.has('entretiens/C.json')).toBe(false)
  } else {
    await expect(b.service.appliquer(commande)).rejects.toThrow('chang')
    expect(b.puts()).toHaveLength(0)
    expect(b.service.lireSuivi()).toBeNull()
  }
  expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
})

test.each([false, true])('renommage natif=%s : ne pas écraser une note publiée après la préparation de la cible', async natif => {
  const b = bancAvecVersions(natif), commande = b.commande()
  await b.service.lireDetails()
  const cible = structuredClone(b.fixture.entretiens[1].data)
  cible.notes![0].corps = 'Correction concurrente'
  b.intercepter(async r => {
    if (r.method === 'GET' && b.cible(r, 'A')) b.serveur.poser('entretiens/B.json', JSON.stringify(cible))
  })
  await expect(b.service.appliquer(commande)).rejects.toThrow('Cet entretien a changé')
  expect(b.puts()).toHaveLength(0)
  expect(b.service.lireSuivi()).toBeNull()
  expect(b.serveur.contenuDe('entretiens/B.json')).toBe(JSON.stringify(cible))
})

test('la transcription récente d’une cible est conservée et un cache trompeur ne peut pas écraser une saisie', async () => {
  const b = bancAvecVersions()
  await b.service.lireDetails(); b.lectures()
  const tiers = structuredClone(b.fixture.entretiens[0].data)
  tiers.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nouvelle transcription' }] }] }
  tiers.annotations[0].auteur = 'Autre poste'
  const anciennes = b.versions()
  b.serveur.poser('entretiens/A.json', JSON.stringify(tiers))
  b.liste.mockResolvedValueOnce(anciennes)
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('a changé')
  expect(b.puts()).toHaveLength(0)
  await b.service.appliquer(b.commande())
  expect(JSON.parse(b.serveur.contenuDe('entretiens/A.json')!)).toMatchObject({ corpsTexte: tiers.corpsTexte, annotations: tiers.annotations })
})

test('deux versions de même taille dans la même seconde : une nouvelle participation reste détectée malgré le même ETag', async () => {
  const b = bancAvecVersions(false, true)
  const versions = b.versions()
  await b.service.lireDetails(); b.lectures()
  const tiers = structuredClone(b.fixture.entretiens[2].data)
  tiers.participations[0].locuteurRef = 'a'
  b.serveur.poser('entretiens/C.json', JSON.stringify(tiers))
  b.liste.mockResolvedValue(versions)
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('ont changé')
  expect(b.lectures()).toContain('C.json')
  expect(b.puts()).toHaveLength(0)
})

test.each(['erreur', 'droits', 'doublon', 'faible', 'taille', 'date', 'disparu'] as const)('renommage : inventaire incertain (%s) et lecture refusée bloquent la publication', async cas => {
  const b = bancAvecVersions()
  await b.service.lireDetails(); b.lectures()
  const liste = b.versions()
  if (cas === 'erreur') b.liste.mockRejectedValueOnce(new Error('Indisponible'))
  else {
    if (cas === 'droits') liste[2].lectureAutorisee = false
    if (cas === 'doublon') liste.push(liste[2])
    if (cas === 'faible') liste[2].etag = 'W/ancien'
    if (cas === 'taille') Object.assign(liste[2], { taille: 1 })
    if (cas === 'date') liste[2].dernierModifie = 'Wed, 01 Jan 2025 12:00:01 GMT'
    if (cas === 'disparu') liste.pop()
    b.liste.mockResolvedValueOnce(liste)
  }
  const status = cas === 'disparu' ? 404 : 403
  b.intercepter(async r => b.cible(r, 'C') ? new Response(null, { status }) : undefined)
  await expect(b.service.appliquer(b.commande())).rejects.toThrow(String(status))
  expect(b.puts()).toHaveLength(0)
  expect(b.lectures()).toContain('C.json')
})

test('droit de lecture perdu pendant les réservations : aucun envoi et toutes les réservations rendues', async () => {
  const b = bancAvecVersions()
  await b.service.lireDetails(); b.lectures()
  const dernier = b.versions()
  dernier[2].lectureAutorisee = false
  b.liste.mockResolvedValueOnce(b.versions()).mockResolvedValueOnce(dernier)
  b.intercepter(async r => b.cible(r, 'C') ? new Response(null, { status: 403 }) : undefined)
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('403')
  expect(b.puts()).toHaveLength(0)
  expect(b.service.lireSuivi()).toBeNull()
  for (const id of ['corpus', 'A', 'B']) expect(b.serveur.reservationDe(`verrous/${id}.lock.json`)).toBeUndefined()
})

test('sans confirmation des droits, la relecture est obligatoire et son échec bloque l’aperçu', async () => {
  const b = bancAvecVersions()
  await b.service.lireDetails()
  b.lectures()
  const versions = b.versions()
  versions[1].lectureAutorisee = false
  b.liste.mockResolvedValueOnce(versions)
  b.intercepter(async r => b.cible(r, 'B') ? new Response('Accès refusé', { status: 403 }) : undefined)
  await expect(b.service.lireDetails()).rejects.toThrow()
  expect(b.lectures()).toEqual(['corpus.crp', 'B.json'])
})

test('aperçu puis renommage quand les entretiens ne sont pas rangés par identifiant dans le corpus', async () => {
  const b = banc(), corpus = structuredClone(b.fixture.corpus)
  corpus.membership = { C: corpus.membership.C, A: corpus.membership.A, B: corpus.membership.B }
  b.serveur.poser('corpus.crp', JSON.stringify(corpus))
  const attendu = JSON.stringify((await b.service.lireDetails()).inventaire)
  await b.service.appliquer({ type: 'renommerGlobal', locuteurId: 'a', nom: 'Alice publiée', attendu })
  expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.a.nom).toBe('Alice publiée')
})

test.each([false, true])('renommage natif=%s : seuls les entretiens modifiés sont protégés, données conservées et miroir confirmé', async (natif) => {
  const b = banc(natif)
  expect(await b.service.appliquer(b.commande())).toBe('a')
  expect(b.puts()).toHaveLength(3)
  for (const e of b.fixture.entretiens) {
    const lu = JSON.parse(b.serveur.contenuDe(`entretiens/${e.id}.json`)!)
    expect(lu).toEqual(e.id === 'C' ? e.data : { ...e.data, lastModified: expect.any(String), participations: [{ ...e.data.participations[0], nom: 'Alice publiée' }] })
    expect(b.serveur.reservationDe(`verrous/${e.id}.lock.json`)).toBeUndefined()
    expect(b.serveur.verrouNatifDe(`entretiens/${e.id}.json`)).toBeUndefined()
    if (e.id === 'C') expect(b.miroir.has(`entretiens/${e.id}.json`)).toBe(false)
    else expect(JSON.parse(b.miroir.get(`entretiens/${e.id}.json`)!)).toEqual(lu)
  }
  expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.a.nom).toBe('Alice publiée')
  expect(b.journal().termine).toBe(true); expect(b.service.lireSuivi()).toBeNull()
})

test.each([false, true])('réunion natif=%s : la définition absorbée reste présente jusqu’à la dernière publication', async (natif) => {
  const b = bancAvecVersions(natif)
  await b.service.lireDetails(); b.lectures()
  b.intercepter(async (r) => {
    if (r.method === 'PUT' && b.cible(r, 'C')) expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.b).toBeDefined()
    return undefined
  })
  await b.service.appliquer({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Réunis', uniformiserNoms: false, attendu: b.fixture.attendu() })
  expect(b.puts()).toHaveLength(2)
  expect(b.liste).toHaveBeenCalledTimes(4)
  expect(b.lectures().filter(n => /^[ABC]\.json$/.test(n!))).toEqual(['C.json', 'C.json', 'C.json'])
  expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.b).toBeUndefined()
  expect(JSON.parse(b.serveur.contenuDe('entretiens/C.json')!).participations[0]).toEqual({ ...b.fixture.entretiens[2].data.participations[0], locuteurRef: 'a' })
})

test.each(['voix', 'refus', 'transcription'] as const)('réunion : changement hors sélection pendant la réservation (%s)', async cas => {
  const b = bancAvecVersions()
  await b.service.lireDetails()
  const tiers = structuredClone(b.fixture.entretiens[0].data)
  if (cas === 'voix') tiers.participations[0].locuteurRef = 'b'
  else if (cas === 'refus') tiers.participations[0].rapprochementsRefuses = [{ type: 'locuteur', locuteurId: 'b' }]
  else tiers.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nouvelle transcription' }] }] }
  b.intercepter(async r => {
    if (r.method === 'GET' && b.cible(r, 'C') && b.liste.mock.calls.length === 1) b.serveur.poser('entretiens/A.json', JSON.stringify(tiers))
  })
  const correction = b.service.appliquer({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Réunis',
    uniformiserNoms: false, attendu: b.fixture.attendu() })
  if (cas === 'transcription') await expect(correction).resolves.toBe('a')
  else {
    await expect(correction).rejects.toThrow('ont changé')
    expect(b.puts()).toHaveLength(0)
  }
  expect(b.service.lireSuivi()).toBeNull()
  expect(b.serveur.contenuDe('entretiens/A.json')).toBe(JSON.stringify(tiers))
  expect(b.miroir.has('entretiens/A.json')).toBe(false)
})

test('réunion avec noms uniformisés : les voix conservées font aussi partie des cibles', async () => {
  const b = bancAvecVersions()
  await b.service.lireDetails(); b.lectures()
  await b.service.appliquer({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Réunis',
    uniformiserNoms: true, attendu: b.fixture.attendu() })
  expect(b.puts()).toHaveLength(4)
  for (const id of ['A', 'B', 'C']) {
    expect(JSON.parse(b.serveur.contenuDe(`entretiens/${id}.json`)!).participations[0]).toMatchObject({ locuteurRef: 'a', nom: 'Réunis' })
  }
})

test('identité vide : contrôle de tous les membres sans télécharger ni réserver les entretiens stables', async () => {
  const b = bancAvecVersions()
  await b.service.lireDetails(); b.requetes.length = 0
  await b.service.appliquer({ type: 'supprimerVide', locuteurId: 'vide', attendu: b.fixture.attendu() })
  expect(b.requetes.some(r => r.url.includes('/entretiens/') || /\/[ABC]\.lock\.json$/.test(r.url))).toBe(false)
  expect(b.puts()).toHaveLength(1)
  expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.vide).toBeUndefined()
  expect([...b.miroir.keys()]).toEqual(['corpus.crp'])
})

test.each(['cas', 'refus', 'voix'] as const)('identité vide : un usage existant (%s) interdit le retrait', async cas => {
  const b = bancAvecVersions()
  if (cas === 'cas') {
    b.fixture.corpus.cas = { suivi: { id: 'suivi', nom: 'Suivi', memo: '', creeLe: '', modifieLe: '', rattachements: [],
      regles: [{ type: 'locuteurs', membres: [{ locuteurId: 'vide', inclureEnqueteurs: true }] }] } }
    b.serveur.poser('corpus.crp', JSON.stringify(b.fixture.corpus))
  } else {
    const p = b.fixture.entretiens[0].data.participations[0]
    if (cas === 'refus') p.rapprochementsRefuses = [{ type: 'locuteur', locuteurId: 'vide' }]
    else p.locuteurRef = 'vide'
    b.serveur.poser('entretiens/A.json', b.fixture.sources()[0].contenu)
  }
  await b.service.lireDetails()
  await expect(b.service.appliquer({ type: 'supprimerVide', locuteurId: 'vide', attendu: b.fixture.attendu() }))
    .rejects.toThrow(/règles des cas|rapprochements refusés|Déliez/)
  expect(b.puts()).toEqual([]); expect(b.service.lireSuivi()).toBeNull()
})

test('identité vide : une association apparue pendant une interruption bloque la reprise sans cache', async () => {
  const b = bancAvecVersions()
  await b.service.lireDetails()
  b.intercepter(async r => { if (r.method === 'PUT' && r.url.endsWith('/corpus.crp')) return new Response(null, { status: 412 }) })
  await expect(b.service.appliquer({ type: 'supprimerVide', locuteurId: 'vide', attendu: b.fixture.attendu() })).rejects.toThrow()
  const service = b.recreer(), id = service.lireSuivi()!.operationId
  b.intercepter(async () => undefined); b.liste.mockClear()
  const tiers = structuredClone(b.fixture.entretiens[2].data)
  tiers.participations[0].locuteurRef = 'vide'
  b.serveur.poser('entretiens/C.json', JSON.stringify(tiers))
  await expect(service.reprendre(id)).rejects.toThrow('utilise encore')
  expect(b.puts()).toHaveLength(1); expect(b.liste).not.toHaveBeenCalled()
  expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.vide).toBeDefined()
  expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
})

for (const natif of [false, true]) {
  test.each(['voix', 'refus', 'illisible', 'cible', 'cas'] as const)(`réunion, natif=${natif} : changement avant retrait (%s)`, async cas => {
    const b = bancAvecVersions(natif)
    await b.service.lireDetails()
    const tiers = structuredClone(b.fixture.entretiens[0].data)
    if (cas === 'voix') tiers.participations[0].locuteurRef = 'b'
    else tiers.participations[0].rapprochementsRefuses = [{ type: 'locuteur', locuteurId: 'b' }]
    b.intercepter(async r => {
      if (r.method === 'GET' && b.cible(r, 'C') && b.liste.mock.calls.length === 3) {
        if (cas === 'cas') {
          const corpus = structuredClone(b.fixture.corpus)
          corpus.cas = { suivi: { id: 'suivi', nom: 'Suivi', memo: '', creeLe: '', modifieLe: '', rattachements: [],
            regles: [{ type: 'locuteur', locuteurId: 'b', inclureEnqueteurs: false }] } }
          b.serveur.poser('corpus.crp', JSON.stringify(corpus))
        } else if (cas === 'cible') b.serveur.poser('entretiens/C.json', JSON.stringify(tiers))
        else b.serveur.poser('entretiens/A.json', JSON.stringify(tiers))
      }
      if (cas === 'illisible' && r.method === 'GET' && b.cible(r, 'A')) return new Response(null, { status: 403 })
    })
    await expect(b.service.appliquer({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Réunis',
      uniformiserNoms: false, attendu: b.fixture.attendu() })).rejects.toThrow()
    expect(b.puts()).toHaveLength(1)
    expect(b.service.lireSuivi()?.termines).toBe(1)
    expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.b).toBeDefined()
    expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    if (cas === 'cas' || cas === 'cible') return
    b.intercepter(async () => undefined); b.liste.mockClear()
    const reprise = b.recreer(), id = reprise.lireSuivi()!.operationId
    await expect(reprise.reprendre(id)).rejects.toThrow('utilise encore')
    expect(b.liste).not.toHaveBeenCalled()
    b.serveur.poser('entretiens/A.json', b.fixture.sources()[0].contenu)
    await reprise.reprendre(id)
    expect(b.puts().filter(r => b.cible(r, 'C'))).toHaveLength(1)
    expect(reprise.lireSuivi()).toBeNull()
  })
}

const gestesDetails = ['ecarterRapprochement', 'retablirRapprochement', 'reprendreInformations'] as const
async function bancDetails(natif: boolean, type: typeof gestesDetails[number]) {
  const b = bancAvecVersions(natif)
  const reference = { entretienId: 'A', participationId: 'local' }
  const refus = { type: 'locuteur' as const, locuteurId: 'b' }
  if (type === 'retablirRapprochement') {
    for (const e of b.fixture.entretiens) {
      e.data.participations[0].rapprochementsRefuses = [e.id === 'C' ? { type: 'locuteur', locuteurId: 'a' } : refus]
      b.serveur.poser(`entretiens/${e.id}.json`, JSON.stringify(e.data))
    }
  }
  const attendu = JSON.stringify((await b.service.lireDetails()).inventaire)
  b.lectures()
  const appliquer = () => b.service.appliquer(type === 'reprendreInformations'
    ? { type, reference, source: { entretienId: 'B', participationId: 'local' }, choix: { pseudo: true, variables: [], remplacer: true }, attendu }
    : type === 'ecarterRapprochement' ? { type, reference, cible: { entretienId: 'C', participationId: 'local' }, attendu }
      : { type, reference, cible: refus, attendu })
  return { ...b, appliquer }
}

for (const geste of gestesDetails) {
  const cibles = geste === 'reprendreInformations' ? ['A'] : geste === 'ecarterRapprochement' ? ['A', 'C'] : ['A', 'B', 'C']
  test.each([false, true])(`${geste}, natif=%s : seules les cibles sont réservées, relues et publiées`, async natif => {
    const b = await bancDetails(natif, geste)
    if (!cibles.includes('B')) b.sessions.push('B')
    await b.appliquer()
    expect(b.liste).toHaveBeenCalledTimes(2)
    expect(b.puts().map(r => new URL(r.url).pathname.split('/').at(-1))).toEqual([...cibles.map(id => `${id}.json`), 'corpus.crp'])
    expect(b.lectures().filter(n => /^[ABC]\.json$/.test(n!))).toEqual([...cibles, ...cibles].map(id => `${id}.json`))
    for (const { id, data } of b.fixture.entretiens) {
      const chemin = `entretiens/${id}.json`, contenu = b.serveur.contenuDe(chemin)!
      if (!cibles.includes(id)) {
        expect(contenu).toBe(JSON.stringify(data)); expect(b.miroir.has(chemin)).toBe(false)
        continue
      }
      const p = structuredClone(data.participations[0])
      if (geste === 'reprendreInformations') { p.pseudo = 'Pseudo B'; p.pseudoEtat = 'confirme' }
      else p.rapprochementsRefuses = geste === 'ecarterRapprochement' ? [{ type: 'locuteur', locuteurId: id === 'A' ? 'b' : 'a' }] : []
      expect(JSON.parse(contenu)).toEqual({ ...data, lastModified: expect.any(String), participations: [p] })
    }
  })

  test(`${geste} : après une réponse perdue, la reprise ne renvoie pas le premier entretien`, async () => {
    const b = await bancDetails(false, geste)
    b.intercepter(async r => {
      if (r.method === 'PUT' && b.cible(r, 'A')) { await b.serveur.fetch(r.clone()); throw new Error('Réponse perdue') }
    })
    await expect(b.appliquer()).rejects.toThrow('doit être vérifié')
    const j = b.suivi(), repris = b.recreer()
    b.intercepter(async () => undefined)
    await repris.reconcilier(j.operationId)
    expect(b.puts()).toHaveLength(1)
    await repris.reprendre(j.operationId)
    expect(repris.lireSuivi()).toBeNull()
    expect(b.puts().filter(r => b.cible(r, 'A'))).toHaveLength(1)
    for (const e of j.etapes) expect(b.serveur.contenuDe(e.chemin)).toBe(e.apres)
  })

  test(`${geste} : une distinction concurrente pendant la réservation interdit toute publication`, async () => {
    const b = await bancDetails(false, geste)
    const autre = structuredClone(b.fixture.entretiens[1].data)
    autre.participations[0].rapprochementsRefuses = [{ type: 'locuteur', locuteurId: 'vide' }]
    b.intercepter(async r => {
      if (r.method === 'GET' && b.cible(r, 'A')) b.serveur.poser('entretiens/B.json', JSON.stringify(autre))
    })
    await expect(b.appliquer()).rejects.toThrow('changé')
    expect(b.puts()).toEqual([]); expect(b.service.lireSuivi()).toBeNull()
    expect(b.serveur.contenuDe('entretiens/B.json')).toBe(JSON.stringify(autre))
  })
}

test('reprise d’informations : un champ déjà rempli sans accord de remplacement ne déclenche aucun envoi', async () => {
  const b = bancAvecVersions()
  const attendu = JSON.stringify((await b.service.lireDetails()).inventaire)
  b.sessions.push('A', 'B')
  await b.service.appliquer({ type: 'reprendreInformations', attendu,
    reference: { entretienId: 'A', participationId: 'local' }, source: { entretienId: 'B', participationId: 'local' },
    choix: { pseudo: true, variables: [], remplacer: false } })
  expect(b.puts()).toEqual([])
  expect(b.service.lireSuivi()).toBeNull()
})

test('reprise d’informations : si le droit de lecture de la source est incertain, la version en mémoire ne suffit pas', async () => {
  const b = await bancDetails(false, 'reprendreInformations')
  b.liste.mockResolvedValue(b.versions().map(v => ({ ...v, lectureAutorisee: v.chemin !== 'B.json' })))
  b.intercepter(async r => {
    if (r.method === 'GET' && b.cible(r, 'B')) return new Response(null, { status: 403 })
  })
  await expect(b.appliquer()).rejects.toThrow()
  expect(b.puts()).toEqual([])
  expect(b.lectures()).toContain('B.json')
  expect(b.service.lireSuivi()).toBeNull()
})

test.each(['pseudo', 'note', 'lien', 'création', 'suppression', 'valeur', 'illisible', 'transcription'] as const)('reprise d’informations : source modifiée pendant la réservation (%s)', async cas => {
  const b = await bancDetails(false, 'reprendreInformations')
  const autre = structuredClone(b.fixture.entretiens[1].data)
  if (cas === 'pseudo') autre.participations[0].pseudo = 'Pseudo concurrent'
  else if (cas === 'note') autre.notes![0].corps = 'Note modifiée'
  else if (cas === 'lien') autre.notes![0].participationIds = []
  else if (cas === 'création') autre.notes!.push({ ...autre.notes![0], id: 'autre', rang: 1 })
  else if (cas === 'suppression') autre.notes = []
  else if (cas === 'valeur') autre.participations[0].valeursLoc.equipe = 'jour'
  else autre.annotations[0].auteur = 'Autre poste'
  b.intercepter(async r => {
    if (r.method === 'GET' && b.cible(r, 'A')) b.serveur.poser('entretiens/B.json', JSON.stringify(autre))
    if (cas === 'illisible' && r.method === 'GET' && b.cible(r, 'B')) return new Response(null, { status: 403 })
  })
  if (['transcription', 'note', 'lien', 'création', 'suppression', 'valeur'].includes(cas)) {
    await b.appliquer()
    const cible = JSON.parse(b.serveur.contenuDe('entretiens/A.json')!)
    expect(cible.participations[0].pseudo).toBe('Pseudo B')
    expect(cible.notes).toEqual(b.fixture.entretiens[0].data.notes)
  } else {
    await expect(b.appliquer()).rejects.toThrow()
    expect(b.puts()).toEqual([])
  }
  expect(b.serveur.contenuDe('entretiens/B.json')).toBe(JSON.stringify(autre))
  expect(b.service.lireSuivi()).toBeNull()
  expect(b.serveur.reservationDe('verrous/A.lock.json')).toBeUndefined()
})

test.each(['avant contrôle', 'après contrôle', 'autre variable', 'sans remplacement', 'modalité inconnue'] as const)(
  'copie de la variable Équipe : %s', async cas => {
    const b = bancAvecVersions()
    const equipe = { id: 'equipe', lib: 'Équipe', portee: 'participation' as const, priv: false, ordre: 0, vExport: 1,
      modalites: [{ id: 'jour', lib: 'Jour', mExport: 1 }, { id: 'nuit', lib: 'Nuit', mExport: 2 }] }
    b.fixture.corpus.variables = { equipe, autre: { ...equipe, id: 'autre', lib: 'Autre', vExport: 2 } }
    b.serveur.poser('corpus.crp', JSON.stringify(b.fixture.corpus))
    const [a, source] = b.fixture.entretiens.map(e => e.data)
    if (cas === 'sans remplacement') {
      delete a.participations[0].pseudo
      a.participations[0].valeursLoc.equipe = 'nuit'
    }
    source.participations[0].valeursLoc.equipe = cas === 'modalité inconnue' ? 'ancienne' : 'jour'
    b.serveur.poser('entretiens/A.json', JSON.stringify(a))
    b.serveur.poser('entretiens/B.json', JSON.stringify(source))
    const attendu = JSON.stringify((await b.service.lireDetails()).inventaire)
    b.lectures()
    // La liste du dossier peut encore annoncer la version de l’aperçu.
    b.liste.mockResolvedValue(b.versions())
    const nouvelle = structuredClone(source)
    nouvelle.participations[0].valeursLoc[cas === 'autre variable' ? 'autre' : 'equipe'] = 'nuit'
    let publiee = false
    b.intercepter(async r => {
      if (!publiee && b.cible(r, 'A') && r.method === (cas === 'après contrôle' ? 'PUT' : 'GET')) {
        b.serveur.poser('entretiens/B.json', JSON.stringify(nouvelle))
        publiee = true
      }
    })
    const copie = b.service.appliquer({ type: 'reprendreInformations', attendu,
      reference: { entretienId: 'A', participationId: 'local' }, source: { entretienId: 'B', participationId: 'local' },
      choix: { pseudo: true, variables: ['equipe'], remplacer: cas !== 'sans remplacement' } })
    if (cas === 'avant contrôle' || cas === 'modalité inconnue') {
      await expect(copie).rejects.toThrow(cas === 'avant contrôle' ? 'ont changé' : 'modalité supprimée')
      expect(b.puts()).toHaveLength(0)
      expect(b.serveur.contenuDe('entretiens/A.json')).toBe(JSON.stringify(a))
    } else {
      await copie
      expect(JSON.parse(b.serveur.contenuDe('entretiens/A.json')!).participations[0].valeursLoc)
        .toEqual({ equipe: cas === 'sans remplacement' ? 'nuit' : 'jour' })
    }
    if (cas !== 'modalité inconnue') {
      expect(publiee).toBe(true)
      expect(b.lectures()).toContain('B.json')
      expect(b.serveur.contenuDe('entretiens/B.json')).toBe(JSON.stringify(nouvelle))
    }
    expect(b.service.lireSuivi()).toBeNull()
  })

async function bancCreationIdentites(natif: boolean, type: 'dissocierSelection' | 'individualiserSelection') {
  const b = bancAvecVersions(natif)
  const participations = ['B', 'A'].map(entretienId => ({ entretienId, participationId: 'local' }))
  if (type === 'individualiserSelection') {
    for (const e of b.fixture.entretiens.slice(0, 2)) {
      e.data.participations[0].locuteurRef = null
      b.serveur.poser(`entretiens/${e.id}.json`, JSON.stringify(e.data))
    }
  }
  const attendu = JSON.stringify((await b.service.lireDetails()).inventaire)
  b.lectures()
  const appliquer = () => b.service.appliquer(type === 'dissocierSelection'
    ? { type, locuteurId: 'a', participations: participations.slice(0, 1), attendu }
    : { type, participations, attendu })
  return { ...b, appliquer }
}

for (const geste of ['dissocierSelection', 'individualiserSelection'] as const) {
  test.each([false, true])(`${geste}, natif=%s : les définitions précèdent les associations, seules les cibles sont relues`, async natif => {
    const b = await bancCreationIdentites(natif, geste)
    const dissocier = geste === 'dissocierSelection'
    b.sessions.push('C')
    const resultat = await b.appliquer()
    expect(b.liste).toHaveBeenCalledTimes(2)
    expect(b.puts().map(r => new URL(r.url).pathname.split('/').at(-1))).toEqual(['corpus.crp', 'A.json', 'B.json', 'corpus.crp'])
    const definitions = JSON.parse(await b.puts()[0].clone().text()).locuteurs
    const crees = Object.keys(definitions).filter(id => !Object.hasOwn(b.fixture.corpus.locuteurs, id))
    expect(crees).toHaveLength(dissocier ? 1 : 2)
    expect(resultat).toBe(dissocier ? 'a' : crees[0])
    const a = JSON.parse(b.serveur.contenuDe('entretiens/A.json')!).participations[0]
    const autre = JSON.parse(b.serveur.contenuDe('entretiens/B.json')!).participations[0]
    expect(autre.locuteurRef).toBe(crees[0]); expect(a.locuteurRef).toBe(dissocier ? 'a' : crees[1])
    if (dissocier) {
      expect(a.rapprochementsRefuses).toEqual([{ type: 'locuteur', locuteurId: crees[0] }])
      expect(autre.rapprochementsRefuses).toEqual([{ type: 'locuteur', locuteurId: 'a' }])
    }
    expect(b.lectures().filter(n => /^[ABC]\.json$/.test(n!))).toEqual(['A.json', 'B.json', 'A.json', 'B.json'])
    expect(b.miroir.has('entretiens/C.json')).toBe(false)
  })

  test.each(['cible', 'association', 'note', 'illisible', 'transcription'] as const)(`${geste} : changement pendant la réservation (%s)`, async cas => {
    const b = await bancCreationIdentites(false, geste)
    const tiers = structuredClone(b.fixture.entretiens[cas === 'cible' ? 1 : 2])
    if (cas === 'association') tiers.data.participations[0].locuteurRef = 'a'
    else if (cas === 'note') tiers.data.notes![0].corps = 'Note modifiée'
    else tiers.data.annotations[0].auteur = 'Autre poste'
    const chemin = `entretiens/${tiers.id}.json`
    b.intercepter(async r => {
      if (r.method === 'GET' && b.cible(r, 'A') && b.liste.mock.calls.length === 1) b.serveur.poser(chemin, JSON.stringify(tiers.data))
      if (cas === 'illisible' && r.method === 'GET' && b.cible(r, 'C')) return new Response(null, { status: 403 })
    })
    if (cas === 'transcription' || cas === 'note') {
      await b.appliquer()
      expect(b.puts()).toHaveLength(4)
      expect(b.miroir.has(chemin)).toBe(false)
      const definitions = JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs
      const id = JSON.parse(b.serveur.contenuDe('entretiens/B.json')!).participations[0].locuteurRef
      expect(definitions[id].nom).toBe('Alice B')
    } else {
      await expect(b.appliquer()).rejects.toThrow()
      expect(b.puts()).toHaveLength(0)
    }
    expect(b.serveur.contenuDe(chemin)).toBe(JSON.stringify(tiers.data))
    expect(b.service.lireSuivi()).toBeNull()
    for (const nom of ['corpus', 'A', 'B']) expect(b.serveur.reservationDe(`verrous/${nom}.lock.json`)).toBeUndefined()
  })
}

test('dissociation : définition publiée avant son association et ids stables après un arrêt', async () => {
  const b = banc()
  b.intercepter(async (r) => {
    if (r.method === 'PUT' && b.cible(r, 'A')) return new Response('Refus certain', { status: 412 })
    return undefined
  })
  await expect(b.service.appliquer({ type: 'dissocierSelection', locuteurId: 'a', participations: [{ entretienId: 'A', participationId: 'local' }], attendu: b.fixture.attendu() })).rejects.toThrow()
  const apresDefinition = JSON.parse(b.serveur.contenuDe('corpus.crp')!), id = Object.keys(apresDefinition.locuteurs).find((id) => !Object.hasOwn(b.fixture.corpus.locuteurs, id))!
  expect(id).toBeTruthy(); expect(b.service.lireSuivi()?.etat).toBe('a-reprendre')
  const operation = b.service.lireSuivi()!.operationId
  b.intercepter(async () => undefined)
  const repris = b.recreer()
  await repris.reprendre(operation)
  expect(JSON.parse(b.serveur.contenuDe('entretiens/A.json')!).participations[0].locuteurRef).toBe(id)
  expect(Object.keys(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs)).toHaveLength(4)
  expect(repris.lireSuivi()).toBeNull()
})

test.each([0, 1, 2, 3].flatMap((etape) => [false, true].map((accepte) => ({ etape, accepte }))))('dissociation à l’étape $etape, acceptée=$accepte : reprise des candidats fixes sans doublon', async ({ etape, accepte }) => {
  const b = banc(); let numero = 0
  b.intercepter(async (r) => {
    if (r.method !== 'PUT' || !/\/(corpus\.crp|entretiens\/[ABC]\.json)$/.test(new URL(r.url).pathname) || numero++ !== etape) return undefined
    if (!accepte) return new Response('Refus avant acceptation', { status: 412 })
    await b.serveur.fetch(r.clone()); throw new Error('Réponse perdue après acceptation')
  })
  await expect(b.service.appliquer({ type: 'dissocierSelection', locuteurId: 'a', participations: [{ entretienId: 'A', participationId: 'local' }], attendu: b.fixture.attendu() })).rejects.toThrow()
  const journal = b.suivi(), avant = b.puts().length, repris = b.recreer()
  expect(journal.etapes).toHaveLength(4)
  b.intercepter(async () => undefined)
  if (accepte) {
    await repris.reconcilier(journal.operationId)
    expect(b.puts()).toHaveLength(avant)
  }
  if (repris.lireSuivi()) await repris.reprendre(journal.operationId)
  expect(repris.lireSuivi()).toBeNull()
  expect(b.journal()).toMatchObject({ termine: true, position: journal.etapes.length })
  expect(b.journal().plan).toBeUndefined()
  expect(b.puts()).toHaveLength(accepte ? 4 : 5)
  expect(b.serveur.contenuDe('corpus.crp')).toBe(journal.corpusApres)
  for (const s of journal.sources) expect(b.serveur.contenuDe(`entretiens/${s.id}.json`)).toBe(s.apres)
})

test('réponse perdue après acceptation : vérification sans PUT, puis reprise sans réécriture du succès', async () => {
  const b = banc()
  let perdu = false
  b.intercepter(async (r) => {
    if (!perdu && r.method === 'PUT' && b.cible(r, 'A')) {
      perdu = true; await b.serveur.fetch(r.clone()); throw new Error('Réponse perdue')
    }
    return undefined
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const suivi = b.service.lireSuivi()!; expect(suivi.etat).toBe('a-verifier')
  await expect(b.service.reprendre(suivi.operationId)).rejects.toThrow('Vérifiez')
  await expect(b.service.arreter(suivi.operationId)).rejects.toThrow('Vérifiez')
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('reste à terminer')
  const repris = b.recreer(), avant = b.puts().length
  await repris.reconcilier(suivi.operationId)
  expect(b.puts()).toHaveLength(avant); expect(repris.lireSuivi()?.etat).toBe('a-reprendre')
  await repris.reprendre(suivi.operationId)
  expect(b.puts().filter((r) => b.cible(r, 'A'))).toHaveLength(1)
  expect(repris.lireSuivi()).toBeNull()
})

test.each([false, true])('réponse inconnue sans acceptation natif=%s : neutraliser l’ancien envoi permet un arrêt sûr', async (natif) => {
  const b = banc(natif); let retard: Request | undefined
  b.intercepter(async (r) => {
    if (r.method === 'PUT' && b.cible(r, 'A')) { retard = r.clone(); throw new Error('Requête interrompue') }
    return undefined
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const suivi = b.service.lireSuivi()!, original = b.fixture.entretiens[0].data
  b.intercepter(async () => undefined)
  await b.recreer().reconcilier(suivi.operationId)
  expect(b.service.lireSuivi()).toMatchObject({ etat: 'a-reprendre', termines: 0 })
  await b.recreer().arreter(suivi.operationId)
  expect(b.service.lireSuivi()).toBeNull()
  expect((await b.serveur.fetch(retard!)).status).toBe(412)
  expect(JSON.parse(b.serveur.contenuDe('entretiens/A.json')!)).toEqual(original)
  expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
})

test.each([false, true])('requête retardée avant finalisation natif=%s : neutralisation puis reprise, sans acceptation tardive', async (natif) => {
  const b = banc(natif); let retard: Request | undefined
  b.intercepter(async (r) => {
    if (r.method === 'PUT' && new URL(r.url).pathname.endsWith('/corpus.crp') && !JSON.parse(await r.clone().text()).locuteurs.b) {
      retard = r.clone(); throw new Error('Requête toujours en cours sur le serveur')
    }
    return undefined
  })
  await expect(b.service.appliquer({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Réunis', uniformiserNoms: false, attendu: b.fixture.attendu() })).rejects.toThrow('vérifié')
  expect(retard).toBeDefined()
  const j = b.journal(), verrou = b.serveur.reservationDe('verrous/corpus.lock.json')
  expect(j.verrouCorpus.contenu).toBe(verrou)
  const autre = new ProviderPutConditionnel(b.client, () => ({ userId: 'max', machineId: 'autre-poste', sessionId: 'autre-session' }))
  expect((await autre.acquerir('verrous/corpus.lock.json')).ok).toBe(false)
  const repris = b.recreer()
  await repris.reconcilier(j.operationId)
  expect(repris.lireSuivi()).toMatchObject({ etat: 'a-reprendre', termines: 1 })
  expect((await b.serveur.fetch(retard!)).status).toBe(412)
  b.intercepter(async () => undefined)
  await repris.reprendre(j.operationId)
  expect(repris.lireSuivi()).toBeNull()
  expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.b).toBeUndefined()
  expect(JSON.parse(b.serveur.contenuDe('entretiens/C.json')!).participations[0].locuteurRef).toBe('a')
})

test('réponse de libération perdue : le résultat reconnu reste acquis sans répéter sa publication', async () => {
  const b = banc(); let perdu = false, liberationPerdue = false
  b.intercepter(async (r) => {
    if (!perdu && r.method === 'PUT' && b.cible(r, 'A')) { perdu = true; await b.serveur.fetch(r.clone()); throw new Error('Réponse perdue') }
    if (!liberationPerdue && perdu && r.method === 'PUT' && new URL(r.url).pathname.endsWith('/verrous/corpus.lock.json') && (await r.clone().text()).includes('"libre": true')) {
      liberationPerdue = true; await b.serveur.fetch(r.clone()); throw new Error('Libération inconnue')
    }
    return undefined
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const id = b.journal().operationId
  await expect(b.recreer().reconcilier(id)).rejects.toThrow('Libération inconnue')
  expect(b.journal().envoi).toBeUndefined(); expect(b.journal().verrouCorpus).toBeDefined()
  await b.recreer().reprendre(id)
  expect(b.puts().filter((r) => b.cible(r, 'A'))).toHaveLength(1)
  expect(b.service.lireSuivi()).toBeNull()
})

test('une protection remplacée ne peut être reprise, forcée ni supprimée pour reconnaître un envoi', async () => {
  const b = banc(); let perte = true
  b.intercepter(async (r) => {
    if (perte && r.method === 'PUT' && b.cible(r, 'A')) { perte = false; await b.serveur.fetch(r.clone()); throw new Error('Réponse perdue') }
    return undefined
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const j = b.journal(), autre = JSON.stringify({ userId: 'max', machineId: 'autre-poste', sessionId: 'autre-generation', acquiredAt: '', refreshedAt: '', ttl: 300 })
  b.serveur.poser('verrous/corpus.lock.json', autre)
  const avant = b.puts().length, suppressions = b.requetes.filter((r) => r.method === 'DELETE').length
  await expect(b.recreer().reconcilier(j.operationId)).rejects.toThrow('protection de cette correction a changé')
  expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBe(autre)
  expect(b.puts()).toHaveLength(avant); expect(b.requetes.filter((r) => r.method === 'DELETE')).toHaveLength(suppressions)
})

test('ancien suivi sans preuve conservée : la vérification protège les définitions sans répéter l’envoi', async () => {
  const b = banc()
  b.intercepter(async (r) => r.method === 'PUT' && b.cible(r, 'A') ? Promise.reject(new Error('Réponse inconnue')) : undefined)
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const j = b.suivi(), preuve = j.verrouCorpus!
  const c = b.fixture.sources()[2]
  j.sources.push({ id: c.id, avant: c.contenu, apres: c.contenu })
  rmSync(b.cheminPlan())
  await b.client.supprimer('verrous/corpus.lock.json', preuve.etag)
  delete j.verrouCorpus; writeFileSync(join(b.dir, '.corrections-locuteurs-webdav.json'), JSON.stringify(j))
  b.intercepter(async () => undefined)
  await b.recreer().reconcilier(j.operationId)
  expect(b.journal().version).toBe(2)
  expect(b.journal().envoi).toBeUndefined()
  expect(b.journal().verrouCorpus).toBeUndefined()
  expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  expect(b.service.lireSuivi()?.etat).toBe('a-reprendre')
})

test.each([3, 150])('200 membres, %i cibles : reprise sur le plan initial sans renvoyer les succès', { timeout: 30_000 }, async cibles => {
  const b = banc(false, 200, cibles), index = Math.floor(cibles / 2)
  const cible = b.fixture.entretiens[index].id
  b.intercepter(async r => {
    if (r.method === 'PUT' && b.cible(r, cible)) {
      await b.serveur.fetch(r.clone())
      throw new Error('Retour perdu')
    }
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const etat = b.journal(), fichier = b.cheminPlan(), contenu = readFileSync(fichier, 'utf8')
  const plan = JSON.parse(contenu)
  expect(etat).toMatchObject({ version: 2, position: index, envoi: index })
  expect(etat.sources).toBeUndefined()
  expect(plan.sources).toHaveLength(cibles)
  expect(plan.temoins).toHaveLength(200 - cibles)
  expect(plan.temoins.at(-1)).toEqual({ id: 'E199', references: ['b'] })
  expect(plan.etapes).toEqual([...b.fixture.entretiens.slice(0, cibles).map(e => `entretiens/${e.id}.json`), 'corpus.crp'])
  const autre = 'entretiens/E199.json', copie = JSON.parse(b.serveur.contenuDe(autre)!)
  copie.notes[0].corps = 'Édition tierce'
  b.serveur.poser(autre, JSON.stringify(copie))
  b.intercepter(async () => undefined)
  await b.recreer().reconcilier(etat.operationId)
  expect(readFileSync(fichier, 'utf8')).toBe(contenu)
  await b.recreer().reprendre(etat.operationId)
  expect(b.puts()).toHaveLength(cibles + 1)
  expect(new Set(b.puts().map(r => r.url)).size).toBe(cibles + 1)
  expect(b.serveur.contenuDe(autre)).toBe(JSON.stringify(copie))
  expect(b.miroir.has(autre)).toBe(false)
  expect(existsSync(fichier)).toBe(false)
  expect(b.recreer().lireSuivi()).toBeNull()
})

test.each(['absent', 'altéré', 'autre opération'] as const)('plan %s : reprise bloquée avant tout accès au serveur', async cas => {
  const b = banc()
  b.intercepter(async r => r.method === 'PUT' && b.cible(r, 'B') ? new Response('refus', { status: 412 }) : undefined)
  await expect(b.service.appliquer(b.commande())).rejects.toThrow()
  const fichier = b.cheminPlan(), journal = b.journal()
  if (cas === 'absent') rmSync(fichier)
  if (cas === 'altéré') writeFileSync(fichier, readFileSync(fichier, 'utf8').replace('Alice publiée', 'Autre nom'))
  if (cas === 'autre opération') {
    const autre = banc()
    autre.intercepter(async r => r.method === 'PUT' && autre.cible(r, 'B') ? new Response('refus', { status: 412 }) : undefined)
    await expect(autre.service.appliquer(autre.commande())).rejects.toThrow()
    writeFileSync(fichier, readFileSync(autre.cheminPlan()))
  }
  const avant = b.requetes.length
  await expect(b.recreer().reprendre(journal.operationId)).rejects.toThrow('suivi')
  expect(b.requetes).toHaveLength(avant)
})

test('une ancienne progression ne peut pas écraser la confirmation du même envoi', async () => {
  const b = banc()
  b.intercepter(async r => {
    if (r.method === 'PUT' && b.cible(r, 'A')) {
      await b.serveur.fetch(r.clone())
      throw new Error('Retour perdu')
    }
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const historique = new JournalCorrectionsLocuteursWebDAV(b.dir, destinationCorrectionLocuteurs(b.client.config.baseUrl, 'max'))
  const ancienne = historique.lire()!
  await b.recreer().reconcilier(ancienne.operationId)
  expect(() => historique.ecrire(ancienne)).toThrow('suivi de la correction a changé')
  expect(b.recreer().lireSuivi()).toMatchObject({ etat: 'a-reprendre', termines: 1 })
})

test('disque plein entre le plan et la première progression : aucun envoi ni fichier temporaire', async () => {
  const b = banc()
  panne.avantRemplacement = (_, fichier) => {
    if (fichier.endsWith('.corrections-locuteurs-webdav.json')) throw new Error('Disque plein')
  }
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('Disque plein')
  expect(b.puts()).toHaveLength(0)
  expect(readdirSync(b.dir)).toEqual([])
  expect(b.recreer().lireSuivi()).toBeNull()
})

test('disque plein après un PUT : la dernière intention reste vérifiable sans rejeu', async () => {
  const b = banc()
  panne.avantRemplacement = (temporaire, fichier) => {
    if (fichier.endsWith('.corrections-locuteurs-webdav.json') && JSON.parse(readFileSync(temporaire, 'utf8')).position === 1) throw new Error('Disque plein')
  }
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('Disque plein')
  panne.avantRemplacement = undefined
  expect(b.recreer().lireSuivi()?.etat).toBe('a-verifier')
  const id = b.journal().operationId
  await b.recreer().reconcilier(id)
  await b.recreer().reprendre(id)
  expect(b.puts().filter(r => b.cible(r, 'A'))).toHaveLength(1)
  expect(b.recreer().lireSuivi()).toBeNull()
})

async function bancAlias(natif = false, mode: 'retirer' | 'conserver' = 'retirer', lectureImmediate = false) {
  const b = bancAvecVersions(natif, lectureImmediate), { corpus, entretiens } = b.fixture
  corpus.reglesAnon.site = { id: 'site', entite: ['Paroles', 'Mots'], pseudos: ['Discours'] }
  entretiens[0].data.annotations.push({ id: 'lie', type: 'anon', from: 1, to: 8, auteur: 'Test', regle: 'site', pseudo: 'Discours', etat: 'anonymise' })
  b.serveur.poser('corpus.crp', JSON.stringify(corpus))
  b.serveur.poser('entretiens/A.json', JSON.stringify(entretiens[0].data))
  await b.service.lireDetails(); b.lectures()
  const apercus = new ApercusRetraitAliasDistants<string>()
  const apercu = apercus.preparer('test', { corpus, entretiens: entretiens.map(e => ({ ...e, ok: true, avant: e.data })) },
    { regleAvant: corpus.reglesAnon.site, alias: 'Paroles', mode })
  const appliquer = () => b.service.retirerAlias(apercus.consommer('test', apercu.token, true).commande)
  const nouvelUsage = () => {
    const tiers = structuredClone(entretiens[2].data)
    tiers.annotations.push(structuredClone(entretiens[0].data.annotations[1]))
    b.serveur.poser('entretiens/C.json', JSON.stringify(tiers))
  }
  return { ...b, appliquer, nouvelUsage }
}

for (const natif of [false, true]) {
  test.each(['retirer', 'conserver'] as const)(`alias, natif=${natif} : %s sans télécharger les non-cibles stables`, async mode => {
    const b = await bancAlias(natif, mode)
    await b.appliquer()
    expect(b.liste).toHaveBeenCalledTimes(4)
    expect(b.lectures().filter(n => /^[ABC]\.json$/.test(n!))).toEqual(['A.json', 'A.json', 'A.json'])
    expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).reglesAnon.site.entite).toEqual(['Mots'])
    const data = JSON.parse(b.serveur.contenuDe('entretiens/A.json')!)
    expect(data.annotations).toHaveLength(mode === 'retirer' ? 1 : 2)
    if (mode === 'conserver') {
      expect(data.annotations[1]).not.toHaveProperty('regle')
      expect(data.definitionsAnonLocales[0].entite).toEqual(['Paroles'])
    }
    expect(b.service.lireSuivi()).toBeNull()
  })

  test.each(['usage', 'note', 'cible'] as const)(`alias, natif=${natif} : changement pendant les réservations (%s)`, async cas => {
    const b = await bancAlias(natif)
    b.intercepter(async r => {
      if (r.method !== 'GET' || !b.cible(r, 'A')) return
      if (cas === 'usage') b.nouvelUsage()
      else {
        const e = b.fixture.entretiens[cas === 'note' ? 2 : 0]
        e.data.notes![0].corps = 'Autre poste'
        b.serveur.poser(`entretiens/${e.id}.json`, JSON.stringify(e.data))
      }
    })
    await expect(b.appliquer()).rejects.toThrow('changé')
    expect(b.puts()).toHaveLength(0)
    expect(b.service.lireSuivi()).toBeNull()
  })

  test.each(['usage', 'lecture refusée'] as const)(`alias, natif=${natif} : contrôle final incomplet (%s)`, async cas => {
    const b = await bancAlias(natif)
    b.intercepter(async r => {
      if (r.method === 'GET' && b.cible(r, 'A') && b.liste.mock.calls.length === 3) b.nouvelUsage()
      if (cas === 'lecture refusée' && r.method === 'GET' && b.cible(r, 'C')) return new Response(null, { status: 403 })
    })
    await expect(b.appliquer()).rejects.toThrow('reste en place')
    expect(b.service.lireSuivi()?.termines).toBe(1)
    expect(b.puts()).toHaveLength(1)
    expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).reglesAnon.site.entite).toEqual(['Paroles', 'Mots'])
    b.intercepter(async () => undefined)
    b.liste.mockClear()
    const reprise = b.recreer(), id = reprise.lireSuivi()!.operationId
    await expect(reprise.reprendre(id)).rejects.toThrow('utilisent encore')
    expect(b.liste).not.toHaveBeenCalled()
    b.serveur.poser('entretiens/C.json', b.fixture.sources()[2].contenu)
    await reprise.reprendre(id)
    expect(b.puts().filter(r => b.cible(r, 'A'))).toHaveLength(1)
    expect(reprise.lireSuivi()).toBeNull()
  })
}

test('alias : même version dans la seconde de modification, relecture obligatoire', async () => {
  const b = await bancAlias(false, 'retirer', true)
  b.liste.mockResolvedValue(b.versions()); b.nouvelUsage()
  await expect(b.appliquer()).rejects.toThrow('changé depuis le bilan')
  expect(b.puts()).toHaveLength(0)
  expect(b.lectures()).toContain('C.json')
})

test('retrait d’alias : toutes les sources restent disponibles pour recalculer la commande à la reprise', async () => {
  const b = await bancAlias()
  b.intercepter(async r => r.method === 'PUT' && r.url.endsWith('/corpus.crp') ? new Response('refus', { status: 412 }) : undefined)
  await expect(b.appliquer()).rejects.toThrow()
  expect(b.suivi().sources).toHaveLength(3)
  b.intercepter(async () => undefined)
  await b.recreer().reprendre(b.journal().operationId)
  expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).reglesAnon.site.entite).toEqual(['Mots'])
  expect(b.puts().filter(r => b.cible(r, 'A'))).toHaveLength(1)
})

test('une édition extérieure après un progrès confirmé suspend la reprise sans l’écraser', async () => {
  const b = banc()
  b.intercepter(async (r) => r.method === 'PUT' && b.cible(r, 'B') ? new Response('conflit', { status: 412 }) : undefined)
  await expect(b.service.appliquer(b.commande())).rejects.toThrow()
  const operation = b.service.lireSuivi()!.operationId, nouveau = structuredClone(b.fixture.entretiens[1].data)
  nouveau.notes![0].corps = 'Modification d’un collègue'; b.serveur.poser('entretiens/B.json', JSON.stringify(nouveau))
  b.intercepter(async () => undefined)
  const avant = b.puts().length
  await expect(b.recreer().reprendre(operation)).rejects.toThrow('a changé')
  expect(b.puts()).toHaveLength(avant)
  expect(JSON.parse(b.serveur.contenuDe('entretiens/B.json')!).notes[0].corps).toBe('Modification d’un collègue')
})

test('arrêt explicite d’un lot connu : aucun PUT de plus, aucun retour des étapes déjà confirmées', async () => {
  const b = banc()
  b.intercepter(async (r) => r.method === 'PUT' && b.cible(r, 'B') ? new Response('refus', { status: 412 }) : undefined)
  await expect(b.service.appliquer(b.commande())).rejects.toThrow()
  const suivi = b.service.lireSuivi()!, avant = b.puts().length
  await b.recreer().arreter(suivi.operationId)
  expect(b.service.lireSuivi()).toBeNull()
  expect(b.puts()).toHaveLength(avant)
  expect(JSON.parse(b.serveur.contenuDe('entretiens/A.json')!).participations[0].nom).toBe('Alice publiée')
  expect(JSON.parse(b.serveur.contenuDe('entretiens/B.json')!).participations[0].nom).toBe('Alice B')
  expect(b.journal().abandonne).toBe(true)
})

test('la perte d’un droit après un premier succès arrête le lot avant toute autre publication', async () => {
  const b = banc()
  b.intercepter(async (r) => {
    if (r.method === 'PUT' && b.cible(r, 'A')) {
      const reponse = await b.serveur.fetch(r.clone())
      b.serveur.poser('verrous/B.lock.json', JSON.stringify({ userId: 'autre', machineId: 'autre-poste', sessionId: 'reprise-etrangere', acquiredAt: new Date().toISOString(), refreshedAt: new Date().toISOString(), ttl: 300 }))
      return reponse
    }
    return undefined
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('protection')
  expect(b.puts()).toHaveLength(1)
  expect(b.service.lireSuivi()).toMatchObject({ etat: 'a-reprendre', termines: 1 })
  expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.a.nom).toBe('Alice')
})

test.each([false, true])('neutralisation natif=%s : réponse perdue, redémarrage puis reprise sans doublon', async (natif) => {
  const b = banc(natif); let phase = 0
  b.intercepter(async (r) => {
    if (r.method !== 'PUT' || !b.cible(r, 'A')) return undefined
    if (phase++ === 0) throw new Error('Envoi non accepté')
    await b.serveur.fetch(r.clone()); throw new Error('Réponse de neutralisation perdue')
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const id = b.journal().operationId
  await expect(b.recreer().reconcilier(id)).rejects.toThrow('neutralisation perdue')
  expect(b.journal().neutralisation).toBeDefined()
  b.intercepter(async () => undefined)
  const avant = b.puts().length
  await b.recreer().reconcilier(id)
  expect(b.puts()).toHaveLength(avant)
  await b.recreer().reprendre(id)
  expect(b.service.lireSuivi()).toBeNull()
  expect(JSON.parse(b.serveur.contenuDe('entretiens/A.json')!).participations[0].nom).toBe('Alice publiée')
})

test.each([0, -1, 1.5, 128 * 1024 * 1024 + 1, 'contenu remplacé'])('une neutralisation invalide %s est refusée avant tout nouvel envoi', async (valeur) => {
  const b = banc()
  b.intercepter(async (r) => { if (r.method === 'PUT' && b.cible(r, 'A')) throw new Error('Coupure'); return undefined })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const j = b.journal(), avant = b.puts().length
  j.neutralisation = valeur
  delete j.controle
  j.controle = createHash('sha256').update(JSON.stringify(j)).digest('hex')
  writeFileSync(join(b.dir, '.corrections-locuteurs-webdav.json'), JSON.stringify(j))
  await expect(b.recreer().reconcilier(j.operationId)).rejects.toThrow('suivi')
  expect(b.puts()).toHaveLength(avant)
})

test('l’envoi initial peut gagner la course avec sa neutralisation, sans être répété', async () => {
  const b = banc(); let retard: Request | undefined, phase = 0
  b.intercepter(async (r) => {
    if (r.method !== 'PUT' || !b.cible(r, 'A')) return undefined
    if (phase++ === 0) { retard = r.clone(); throw new Error('Envoi retardé') }
    expect((await b.serveur.fetch(retard!)).ok).toBe(true)
    return undefined
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const id = b.journal().operationId
  await b.recreer().reconcilier(id)
  expect(b.service.lireSuivi()).toMatchObject({ etat: 'a-reprendre', termines: 1 })
  b.intercepter(async () => undefined)
  await b.recreer().reprendre(id)
  expect(b.service.lireSuivi()).toBeNull()
  const corps = await Promise.all(b.puts().filter((r) => b.cible(r, 'A')).map((r) => r.clone().json()))
  expect(corps.filter((c) => c.participations[0].nom === 'Alice publiée')).toHaveLength(1)
})

test('des interruptions successives produisent des versions distinctes avant un arrêt', async () => {
  const b = banc(); const retards: Request[] = []
  const couper = async (r: Request) => {
    if (r.method === 'PUT' && b.cible(r, 'A')) { retards.push(r.clone()); throw new Error('Coupure') }
    return undefined
  }
  b.intercepter(couper)
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('vérifié')
  const id = b.journal().operationId
  let longueur = b.serveur.contenuDe('entretiens/A.json')!.length
  for (let i = 0; i < 3; i++) {
    b.intercepter(async () => undefined)
    await b.recreer().reconcilier(id)
    const nouvelleLongueur = b.serveur.contenuDe('entretiens/A.json')!.length
    expect(nouvelleLongueur).toBeGreaterThan(longueur)
    longueur = nouvelleLongueur
    if (i < 2) {
      b.intercepter(couper)
      await expect(b.recreer().reprendre(id)).rejects.toThrow('vérifié')
    }
  }
  await b.recreer().arreter(id)
  for (const r of retards) expect((await b.serveur.fetch(r)).status).toBe(412)
  expect(JSON.parse(b.serveur.contenuDe('entretiens/A.json')!)).toEqual(b.fixture.entretiens[0].data)
})

test.each([false, true])('un entretien sans rapport natif=%s reste réservé par un autre poste et n’est jamais remplacé dans le miroir', async (natif) => {
  const b = banc(natif), identite = () => ({ userId: 'max', machineId: 'autre-poste', sessionId: 'autre' })
  const autre = natif ? new ProviderFilesLock(b.client, identite) : new ProviderPutConditionnel(b.client, identite)
  const chemin = natif ? 'entretiens/C.json' : 'verrous/C.lock.json'
  expect((await autre.acquerir(chemin)).ok).toBe(true)
  b.sessions.push('C')
  b.miroir.set('entretiens/C.json', 'Saisie locale non publiée')
  const data = structuredClone(b.fixture.entretiens[2].data); data.notes![0].corps = 'Modification d’un collègue'
  b.intercepter(async (r) => {
    if (r.method === 'PUT' && b.cible(r, 'A')) b.serveur.poser('entretiens/C.json', JSON.stringify(data))
    return undefined
  })
  await b.service.appliquer(b.commande())
  expect(JSON.parse(b.serveur.contenuDe('entretiens/C.json')!)).toEqual(data)
  expect(b.miroir.get('entretiens/C.json')).toBe('Saisie locale non publiée')
  expect(natif ? b.serveur.verrouNatifDe(chemin) : b.serveur.contenuDe(chemin)).toBeDefined()
  await autre.liberer(chemin)
})

test('un verrou natif qui change l’ETag ne provoque qu’une relecture ciblée après acquisition', async () => {
  const b = banc(true), acquis = new Set<string>()
  b.intercepter(async (r) => {
    const chemin = new URL(r.url).pathname
    if (r.method === 'LOCK' && !acquis.has(chemin)) {
      acquis.add(chemin)
      const reponse = await b.serveur.fetch(r.clone()), relatif = chemin.slice(b.serveur.racineDav.length + 1)
      b.serveur.poser(relatif, b.serveur.contenuDe(relatif)!)
      return reponse
    }
    return undefined
  })
  await b.service.appliquer(b.commande())
  expect(b.service.lireSuivi()).toBeNull()
  const lectures = b.requetes.filter((r) => r.method === 'GET' && /\/entretiens\//.test(new URL(r.url).pathname))
  expect(lectures).toHaveLength(7)
})

test('sans cache, chaque cible est lue au bilan, sous réservation puis après publication', async () => {
  const b = banc(false, 20)
  await b.service.appliquer(b.commande())
  const lectures = b.requetes.filter((r) => r.method === 'GET' && /\/entretiens\//.test(new URL(r.url).pathname))
  const parCible = Map.groupBy(lectures, r => new URL(r.url).pathname)
  expect(parCible.size).toBe(20)
  for (const demandes of parCible.values()) expect(demandes).toHaveLength(3)
  expect(b.requetes.filter((r) => r.method === 'PUT' && /\/(corpus\.crp|entretiens\/[^/]+\.json)$/.test(new URL(r.url).pathname))).toHaveLength(21)
})

test('la vérification finale détecte une modification extérieure et ne l’installe pas comme notre succès', async () => {
  const b = banc()
  b.intercepter(async (r) => {
    if (r.method === 'PUT' && new URL(r.url).pathname.endsWith('/corpus.crp')) {
      const reponse = await b.serveur.fetch(r.clone()), data = structuredClone(b.fixture.entretiens[0].data)
      data.notes![0].corps = 'Modification extérieure'
      b.serveur.poser('entretiens/A.json', JSON.stringify(data))
      return reponse
    }
    return undefined
  })
  await expect(b.service.appliquer(b.commande())).rejects.toThrow('a changé')
  expect(b.service.lireSuivi()?.etat).toBe('a-reprendre')
  expect(b.miroir.size).toBe(0)
  expect(JSON.parse(b.serveur.contenuDe('entretiens/A.json')!).notes[0].corps).toBe('Modification extérieure')
})

test.each(['session', 'source absente', 'source invalide', 'ETag faible', 'suivi corrompu', 'autre destination'] as const)('%s : aucune publication de données', async (cas) => {
  const b = banc()
  if (cas === 'session') b.sessions.push('A')
  if (cas === 'source absente') b.intercepter(async (r) => r.method === 'GET' && b.cible(r, 'C') ? new Response('absent', { status: 404 }) : undefined)
  if (cas === 'source invalide') b.serveur.poser('entretiens/C.json', '{}')
  if (cas === 'ETag faible') b.intercepter(async (r) => r.method === 'GET' && b.cible(r, 'C') ? new Response(b.serveur.contenuDe('entretiens/C.json'), { headers: { ETag: 'W/"faible"' } }) : undefined)
  if (cas === 'suivi corrompu') writeFileSync(join(b.dir, '.corrections-locuteurs-webdav.json'), '{}')
  if (cas === 'autre destination') {
    await b.service.appliquer(b.commande())
    const j = b.journal(); j.destination = 'ailleurs'; writeFileSync(join(b.dir, '.corrections-locuteurs-webdav.json'), JSON.stringify(j))
    b.requetes.splice(0)
  }
  await expect(b.recreer().appliquer(b.commande())).rejects.toThrow()
  expect(b.puts()).toEqual([])
})

test('une panne passagère du serveur pendant la lecture de la protection du corpus n’arrête pas la correction', async () => {
  const delais = DELAIS_REESSAI_VERROU_MS.splice(0, DELAIS_REESSAI_VERROU_MS.length, 1, 1, 1)
  try {
    const b = banc(); let pannes = 0
    b.intercepter(async (r) => {
      if (r.method === 'GET' && new URL(r.url).pathname.endsWith('/verrous/corpus.lock.json') && pannes++ === 0) return new Response('indisponible', { status: 503 })
      return undefined
    })
    expect(await b.service.appliquer(b.commande())).toBe('a')
    expect(pannes).toBeGreaterThan(1)
    expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).locuteurs.a.nom).toBe('Alice publiée')
    expect(b.service.lireSuivi()).toBeNull()
  } finally { DELAIS_REESSAI_VERROU_MS.splice(0, DELAIS_REESSAI_VERROU_MS.length, ...delais) }
})
