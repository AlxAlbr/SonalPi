import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ClientWebDAV, type ImplementationFetch } from '../../src/main/webdav/client'
import { ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { ProviderFilesLock } from '../../src/main/verrous/providerFilesLock'
import { JournalCorrespondancesWebDAV, MAX_OCTETS_JOURNAL_CORRESPONDANCES } from '../../src/main/distant/journalCorrespondancesWebDAV'
import * as fichiersSuivi from '../../src/main/distant/fichiersSuiviWebDAV'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'
import { corpusDistantValide } from './fixturesCorpusDistant'
import { corpusImportWebDAV, entretienImportWebDAV, serviceImportWebDAV, preparationImportWebDAV, documentsImportWebDAV } from '../fixtures/correspondancesWebDAV'

const dossiers: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true })
})
function banc(natif = false) {
  const serveur = new ServeurWebDAVMemoire({ olivier: 'pass-oli' })
  serveur.creerDossierRelatif('verrous')
  serveur.poser('corpus.crp', corpusImportWebDAV())
  for (const id of ['e1', 'e2']) serveur.poser(`entretiens/${id}.json`, entretienImportWebDAV())
  const dir = mkdtempSync(join(tmpdir(), 'sonal-correspondances-dav-')); dossiers.push(dir)
  const puts: string[] = []
  const pistes: string[] = []
  const pieges = { avant: async (_chemin: string, _init?: RequestInit) => {}, apres: async (_chemin: string, _init?: RequestInit) => {} }
  const fetch: ImplementationFetch = async (url, init) => {
    const chemin = new URL(String(url)).pathname.replace(`${serveur.racineDav}/`, '')
    pistes.push(`${init?.method ?? 'GET'} ${chemin}`)
    await pieges.avant(chemin, init)
    const r = await serveur.fetch(url, init)
    if (init?.method === 'PUT' && (chemin === 'corpus.crp' || chemin.startsWith('entretiens/')) && r.ok) puts.push(chemin)
    await pieges.apres(chemin, init)
    return r
  }
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, fetch)
  const sessions: string[] = []
  const miroirs: string[] = []
  const options = serviceImportWebDAV(client, dir, natif, sessions, (chemin) => { miroirs.push(chemin) })
  const preparer = async (documents = documentsImportWebDAV) => preparationImportWebDAV(options.store, await options.service.instantane(), documents)
  return { serveur, client, dir, puts, pistes, pieges, sessions, miroirs, preparer, ...options }
}

for (const natif of [false, true]) describe(`correspondances WebDAV — ${natif ? 'verrou natif' : 'PUT conditionnel'}`, () => {
  test('lit le serveur, prépare toutes les cibles et n’altère ni texte ni Personne', async () => {
    const b = banc(natif)
    const preparation = await b.preparer()
    expect(b.pistes.every((p) => p.startsWith('GET'))).toBe(true)
    expect(b.store.ouvrir().membership).toEqual({})
    const bilan = await b.service.appliquer(preparation)
    expect(bilan.entretiens).toEqual({ definitionsLocales: 2, locuteurs: 2, entretiens: 2 })
    expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
    const doc = JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!)
    expect(doc.corpsTexte).toEqual(JSON.parse(entretienImportWebDAV()).corpsTexte)
    expect(doc.annotations).toEqual(JSON.parse(entretienImportWebDAV()).annotations)
    expect(doc.participations[0]).toMatchObject({ id: "loc-1", index: 1, nom: 'Karine', locuteurRef: 'personne-synthetique', pseudo: 'Claire', pseudoEtat: 'confirme' })
    expect(doc.definitionsAnonLocales[0].entite).toEqual(['Alias sans occurrence', 'Autre graphie'])
    expect(b.service.lireSuivi()).toBeNull()
    const avant = b.puts.length
    expect((await b.service.appliquer(await b.preparer())).entretiens?.entretiens).toBe(0)
    expect(b.puts).toHaveLength(avant)
  })
  test('refuse la session récupérable ou le verrou tiers avant publication', async () => {
    const b = banc(natif); const p = await b.preparer()
    b.sessions.push('e1')
    await expect(b.service.appliquer(p)).rejects.toThrow('avant publication')
    b.sessions.splice(0)
    const tiers = b.serveur.client({ utilisateur: 'olivier', motDePasse: 'pass-oli' })
    const id = { userId: 'olivier', machineId: 'autre', sessionId: 'autre' }
    const provider = natif ? new ProviderFilesLock(tiers, () => id) : new ProviderPutConditionnel(tiers, () => id)
    const chemin = natif ? 'entretiens/e2.json' : 'verrous/e2.lock.json'
    expect((await provider.acquerir(chemin)).ok).toBe(true)
    await expect(b.service.appliquer(p)).rejects.toThrow('avant publication')
    expect(b.puts).toEqual([])
    const corpus = new ProviderPutConditionnel(b.client, () => ({ ...id, userId: 'max', sessionId: 'apres' }))
    expect((await corpus.acquerir('verrous/corpus.lock.json')).ok).toBe(true)
    await corpus.liberer('verrous/corpus.lock.json'); await provider.liberer(chemin)
  })
  test('interruption au deuxième entretien : reprise confirmée, sans rejouer le premier', async () => {
    const b = banc(natif); const p = await b.preparer()
    b.pieges.avant = async (chemin, init) => { if (chemin === 'entretiens/e2.json' && init?.method === 'PUT') throw new Error('coupure') }
    await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
    expect(b.service.lireSuivi()).toMatchObject({ confirmes: 1, restants: 1, indeterminee: true })
    if (process.platform !== 'win32') expect(statSync(join(b.dir, '.correspondances-webdav.json')).mode & 0o777).toBe(0o600)
    const suivi = b.service.lireSuivi()!
    expect(JSON.stringify(suivi)).not.toContain('Alias sans occurrence')
    expect(JSON.stringify(suivi)).not.toContain('personne-synthetique')
    suivi.bilanPrevu.ignores = 99
    suivi.cibles[0].entretienId = '../faux'
    expect(b.service.lireSuivi()!.bilanPrevu.ignores).toBe(0)
    expect(b.service.lireSuivi()!.cibles[0].entretienId).toBe('e1')
    await expect(b.service.instantane()).rejects.toThrow('reste à reprendre')
    await expect(b.creer().reprendre(suivi.operationId, false)).rejects.toThrow('Confirmez explicitement')
    b.pieges.avant = async () => {}
    const relance = b.creer()
    expect((await relance.reprendre(suivi.operationId, true)).entretiens?.entretiens).toBe(2)
    expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
    expect(relance.lireSuivi()).toBeNull()
  })
  test('réponse perdue après acceptation : relit sans nouveau PUT', async () => {
    const b = banc(natif)
    b.pieges.apres = async (chemin, init) => { if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') throw new Error('réponse perdue') }
    expect((await b.service.appliquer(await b.preparer())).entretiens?.entretiens).toBe(2)
    expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
  })
  test('réponse et relecture perdues : redémarrage reconnaît le succès sans rejeu', async () => {
    const b = banc(natif); const p = await b.preparer(); let disparu = false
    b.pieges.apres = async (chemin, init) => { if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') { disparu = true; throw new Error('réponse perdue') } }
    b.pieges.avant = async (chemin, init) => { if (disparu && chemin === 'entretiens/e1.json' && init?.method === 'GET') throw new Error('lecture perdue') }
    await expect(b.service.appliquer(p)).rejects.toThrow('indéterminée')
    const suivi = b.service.lireSuivi()!
    b.pieges.avant = async () => {}; b.pieges.apres = async () => {}
    expect((await b.creer().reprendre(suivi.operationId, true)).entretiens?.entretiens).toBe(2)
    expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
  })
  test('reprise refuse une modification concurrente, y compris d’un succès confirmé', async () => {
    for (const id of ['e1', 'e2']) {
      const b = banc(natif); const p = await b.preparer()
      b.pieges.avant = async (chemin, init) => { if (chemin === 'entretiens/e2.json' && init?.method === 'PUT') throw new Error('coupure') }
      await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
      const autre = JSON.stringify({ ...JSON.parse(b.serveur.contenuDe(`entretiens/${id}.json`)!), lastModified: 'autre' })
      b.serveur.poser(`entretiens/${id}.json`, autre)
      b.pieges.avant = async () => {}
      await expect(b.creer().reprendre(b.service.lireSuivi()!.operationId, true)).rejects.toThrow('incomplet')
      expect(b.serveur.contenuDe(`entretiens/${id}.json`)).toBe(autre)
      expect(b.puts).toEqual(['entretiens/e1.json'])
    }
  })
})

function lot(natif: boolean) {
  const b = banc(natif), ids = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6']
  b.serveur.poser('corpus.crp', corpusDistantValide(ids))
  for (const id of ids) b.serveur.poser(`entretiens/${id}.json`, entretienImportWebDAV())
  const date = 'Wed, 01 Jan 2025 12:00:00 GMT'
  const repondre = b.serveur.fetch.bind(b.serveur)
  const options = { recente: false, listeAbsente: false, doute: false, resteMs: 300_000 }
  vi.spyOn(b.serveur, 'fetch').mockImplementation(async (url, init) => {
    const rep = await repondre(url, init)
    if (init?.method === 'GET') {
      rep.headers.set('Last-Modified', date)
      rep.headers.set('Date', options.recente ? date : 'Wed, 01 Jan 2025 12:00:02 GMT')
    }
    return rep
  })
  const liste = vi.spyOn(b.client, 'propfind').mockImplementation(async dossier => {
    if (options.listeAbsente) throw new Error('Dossier indisponible')
    return ids.map(id => {
      const nom = dossier === 'verrous' ? `${id}.lock.json` : `${id}.json`, chemin = `${dossier}/${nom}`
      const detenteur = b.serveur.verrouNatifDe(chemin)?.utilisateur
      return { chemin: nom, dossier: false, lectureAutorisee: !options.doute, ecritureAutorisee: !options.doute,
        dernierModifie: date, taille: Buffer.byteLength(b.serveur.contenuDe(chemin) ?? ''), etag: b.serveur.etagDe(chemin) ?? null,
        reservationNative: detenteur ? { detenteur, resteMs: options.resteMs } : undefined }
    })
  })
  return { ...b, options, liste }
}

for (const natif of [false, true]) describe(`contrôle du lot avec réservation ${natif ? 'native' : 'conditionnelle'}`, () => {
  test('relit les cibles sous réservation, avant envoi et au contrôle final', async () => {
    const b = lot(natif), p = await b.preparer()
    b.pistes.length = 0
    await b.service.appliquer(p)
    const lectures = b.pistes.filter(r => r.startsWith('GET entretiens/'))
    expect(lectures).toHaveLength(23)
    expect(lectures.slice(0, 6)).toEqual(b.puts.map(c => `GET ${c}`))
    expect(lectures.slice(-6)).toEqual(b.puts.map(c => `GET ${c}`))
    for (const fichier of b.puts) expect(b.pistes[b.pistes.indexOf(`PUT ${fichier}`) - 1]).toBe(`GET ${fichier}`)
    expect(b.liste.mock.calls.filter(([, , reservations]) => reservations)).toHaveLength(5)
    const battements = b.pistes.filter(r => r === (natif ? 'LOCK entretiens/e6.json' : 'PUT verrous/e6.lock.json'))
    expect(battements).toHaveLength(natif ? 3 : 4)
  })
  test('renouvelle même les autres droits à l’approche de l’échéance', async () => {
    const b = lot(natif), p = await b.preparer()
    b.options.resteMs = 70_000
    if (!natif) {
      const debut = Date.now(), horloge = vi.spyOn(Date, 'now').mockReturnValue(debut)
      b.pieges.apres = async (c, init) => {
        if (c.startsWith('entretiens/') && init?.method === 'PUT') horloge.mockReturnValue(debut + b.puts.length * 250_000)
      }
    }
    await b.service.appliquer(p)
    const battements = b.pistes.filter(r => r === (natif ? 'LOCK entretiens/e6.json' : 'PUT verrous/e6.lock.json'))
    expect(battements).toHaveLength(natif ? 7 : 8)
  })
  test.each(['listeAbsente', 'doute', 'recente'] as const)('sans preuve de version (%s), relit les fichiers', async cas => {
    const b = lot(natif), p = await b.preparer()
    b.options[cas] = true; b.pistes.length = 0
    await b.service.appliquer(p)
    expect(b.pistes.filter(r => r.startsWith('GET entretiens/'))).toHaveLength(54)
    expect(b.puts).toHaveLength(6)
  })
  test.each(['e1', 'e6'])('une modification concurrente de %s bloque le troisième envoi', async id => {
    const b = lot(natif), p = await b.preparer()
    const chemin = `entretiens/${id}.json`
    b.pieges.apres = async (c, init) => {
      if (c === 'entretiens/e2.json' && init?.method === 'PUT') b.serveur.poser(chemin, b.serveur.contenuDe(chemin)!.replace('Karine', 'Karina'))
    }
    await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
    expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
    expect(b.serveur.contenuDe(chemin)).toContain('Karina')
  })
  test('un tiers reprend un autre entretien du lot après deux succès', async () => {
    const b = lot(natif), p = await b.preparer()
    b.pieges.apres = async (c, init) => {
      if (c !== 'entretiens/e2.json' || init?.method !== 'PUT') return
      if (natif) b.serveur.poserVerrouDirect('entretiens/e6.json', 'olivier')
      else b.serveur.poser('verrous/e6.lock.json', '{"sessionId":"tiers"}')
    }
    await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
    expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
    if (natif) expect(b.serveur.verrouNatifDe('entretiens/e6.json')?.utilisateur).toBe('olivier')
    else expect(b.serveur.contenuDe('verrous/e6.lock.json')).toContain('tiers')
  })
})

test('un même ETag ne suffit pas à reconnaître la cible avant publication', async () => {
  const b = lot(false), p = await b.preparer()
  const lire = b.client.getTexteAvecEtag.bind(b.client)
  vi.spyOn(b.client, 'getTexteAvecEtag').mockImplementation(async (chemin, dater) => {
    const lu = await lire(chemin, dater)
    if (chemin === 'entretiens/e3.json' && b.puts.length === 2) lu.contenu = lu.contenu.replace('Karine', 'Karina')
    return lu
  })
  await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
  expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
})

test('la version de la réservation ne suffit pas si sa signature a changé', async () => {
  const b = lot(false), p = await b.preparer()
  const lire = b.client.getTexteAvecEtag.bind(b.client)
  vi.spyOn(b.client, 'getTexteAvecEtag').mockImplementation(async (chemin, dater) => {
    const lu = await lire(chemin, dater)
    if (chemin === 'verrous/e6.lock.json' && b.puts.length) {
      lu.contenu = JSON.stringify({ ...JSON.parse(lu.contenu), sessionId: 'autre-poste' })
    }
    return lu
  })
  await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
  expect(b.puts).toEqual(['entretiens/e1.json'])
  expect(b.pistes.filter(r => r === 'PUT verrous/e6.lock.json')).toHaveLength(2)
})

describe('journal privé des correspondances', () => {
  async function interrompre() {
    const b = banc(), preparation = await b.preparer()
    b.pieges.avant = async (chemin, init) => {
      if (chemin === 'entretiens/e2.json' && init?.method === 'PUT') throw new Error('Coupure')
    }
    await expect(b.service.appliquer(preparation)).rejects.toThrow('indéterminée')
    b.pieges.avant = async () => {}
    const suivi = join(b.dir, '.correspondances-webdav.json')
    const etat = JSON.parse(readFileSync(suivi, 'utf8'))
    const plan = join(b.dir, `.correspondances-webdav.plan-${etat.plan}.json`)
    const journal = new JournalCorrespondancesWebDAV(b.dir, etat.destination)
    return { ...b, journal, suivi, etat, plan }
  }
  test('un seul plan privé, puis le bilan seul après clôture, même après réouverture', async () => {
    const b = await interrompre()
    expect(b.etat).toMatchObject({ version: 2, termine: false, plan: expect.stringMatching(/^[a-f0-9]{64}$/) })
    expect(b.etat.fichiers.map((f: { etat: string }) => f.etat)).toEqual(['garde', 'confirme', 'envoi'])
    expect(JSON.stringify(b.etat)).not.toContain('Alias sans occurrence')
    expect(readFileSync(b.plan, 'utf8')).toContain('Alias sans occurrence')
    if (process.platform !== 'win32') expect(statSync(b.plan).mode & 0o777).toBe(0o600)
    const version = fichiersSuivi.versionFichier(b.plan)
    b.pieges.avant = async (chemin, init) => {
      if (chemin === 'entretiens/e2.json' && init?.method === 'PUT') expect(fichiersSuivi.versionFichier(b.plan)).toBe(version)
    }
    const bilan = await b.creer().reprendre(b.etat.operationId, true)
    expect(readdirSync(b.dir).some(n => n.includes('.plan-'))).toBe(false)
    expect(JSON.parse(readFileSync(b.suivi, 'utf8'))).toMatchObject({ termine: true, plan: '', fichiers: [], bilan })
    expect(await b.creer().reprendre(b.etat.operationId, true)).toEqual(bilan)
    await expect(b.creer().reprendre('autre', true)).rejects.toThrow('absent')
    expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
  })
  test('si le dernier succès manque au miroir, la reprise répare le miroir sans republier', async () => {
    const b = banc(), preparation = await b.preparer()
    const installer = b.miroirs.push.bind(b.miroirs)
    const panne = vi.spyOn(b.miroirs, 'push').mockImplementation(chemin => {
      if (chemin === 'entretiens/e2.json') throw new Error('Disque plein')
      return installer(chemin)
    })
    await expect(b.service.appliquer(preparation)).rejects.toThrow('incomplet')
    const suivi = b.service.lireSuivi()!
    expect(suivi).toMatchObject({ confirmes: 2, restants: 0, indeterminee: false })
    expect(readdirSync(b.dir).filter(n => n.includes('.plan-'))).toHaveLength(1)
    panne.mockRestore()
    await b.creer().reprendre(suivi.operationId, true)
    expect(b.miroirs.at(-1)).toBe('entretiens/e2.json')
    expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
    expect(readdirSync(b.dir).some(n => n.includes('.plan-'))).toBe(false)
  })
  test('migration v1 : une panne en remplaçant le suivi conserve la reprise précédente', async () => {
    const b = await interrompre()
    const ancien = JSON.stringify(b.journal.lire())
    writeFileSync(b.suivi, ancien); rmSync(b.plan)
    const ecrire = fichiersSuivi.ecrirePrive
    const panne = vi.spyOn(fichiersSuivi, 'ecrirePrive').mockImplementation((chemin, contenu) => {
      if (chemin === b.suivi) throw new Error('Disque plein')
      ecrire(chemin, contenu)
    })
    await expect(b.creer().reprendre(b.etat.operationId, true)).rejects.toThrow('incomplet')
    expect(readFileSync(b.suivi, 'utf8')).toBe(ancien)
    expect(readdirSync(b.dir).some(n => n.includes('.plan-'))).toBe(false)
    expect(b.puts).toEqual(['entretiens/e1.json'])
    panne.mockRestore()
    await b.creer().reprendre(b.etat.operationId, true)
    expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
    expect(JSON.parse(readFileSync(b.suivi, 'utf8'))).toMatchObject({ version: 2, termine: true })
  })
  test.each(['manquant', 'altéré', 'progression altérée', 'autre destination'])('refuse la reprise : plan %s', async cas => {
    const b = await interrompre()
    if (cas === 'manquant') rmSync(b.plan)
    if (cas === 'altéré') writeFileSync(b.plan, readFileSync(b.plan, 'utf8').replace('Claire', 'Jeanne'))
    if (cas === 'progression altérée') {
      b.etat.fichiers[2].etat = 'confirme'
      writeFileSync(b.suivi, JSON.stringify(b.etat))
    }
    if (cas === 'autre destination') expect(() => new JournalCorrespondancesWebDAV(b.dir, 'autre').lire()).toThrow('invalide')
    else await expect(b.creer().reprendre(b.etat.operationId, true)).rejects.toThrow('invalide')
    expect(b.puts).toEqual(['entretiens/e1.json'])
  })
  test('une progression ne peut ni changer une copie ni écraser un suivi plus récent', async () => {
    const b = await interrompre(), lot = b.journal.lire()!
    const copie = lot.fichiers[2].apres
    lot.fichiers[2].apres = copie.replace('Claire', 'Jeanne')
    expect(() => b.journal.ecrire(lot)).toThrow('plan d’import a changé')
    lot.fichiers[2].apres = copie
    const autre = new JournalCorrespondancesWebDAV(b.dir, b.etat.destination)
    autre.ecrire(autre.lire()!)
    expect(() => b.journal.ecrire(lot)).toThrow('suivi des correspondances a changé')
    expect(b.service.lireSuivi()).toMatchObject({ indeterminee: true, confirmes: 1 })
  })
  test('le plan et la progression se partagent les 64 Mio avant le premier envoi', async () => {
    const b = banc(), preparation = await b.preparer()
    const taille = Buffer.byteLength
    // Simuler un plan juste sous la limite sans allouer un fichier de 64 Mio.
    vi.spyOn(Buffer, 'byteLength').mockImplementation((valeur, encodage) =>
      typeof valeur === 'string' && valeur.includes('"avant":') && valeur.includes('"operationId":')
        ? MAX_OCTETS_JOURNAL_CORRESPONDANCES - 1 : taille(valeur, encodage))
    await expect(b.service.appliquer(preparation)).rejects.toThrow('avant publication')
    expect(readdirSync(b.dir).some(n => n.startsWith('.correspondances-webdav'))).toBe(false)
    expect(b.puts).toEqual([])
  })
})

describe('garanties du plan WebDAV', () => {
  test('toutes les mutations sont préparées avant publication des définitions et entretiens', async () => {
    const b = banc()
    const docs = structuredClone(documentsImportWebDAV)
    const table = JSON.parse(docs[0].texte)
    table.correspondances.push({ nature: 'texte', portee: 'corpus', entite: ['Règle partagée'], pseudos: ['Autre pseudo'] })
    docs[0].texte = JSON.stringify(table)
    const bilan = await b.service.appliquer(await b.preparer(docs))
    expect(bilan.ajouts).toBe(1)
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
    const autre = banc()
    table.correspondances[2].entite = ['Alias sans occurrence', 'Autre graphie']
    docs[0].texte = JSON.stringify(table)
    await expect(autre.service.appliquer(await autre.preparer(docs))).rejects.toThrow('avant publication')
    expect(autre.puts).toEqual([])
  })
  test('arrêt après le PUT mais avant confirmation du journal : reprise reconnaît le succès', async () => {
    const b = banc(); const p = await b.preparer()
    const original = JournalCorrespondancesWebDAV.prototype.ecrire
    let arret = false
    const ecrire = vi.spyOn(JournalCorrespondancesWebDAV.prototype, 'ecrire').mockImplementation(function (this: JournalCorrespondancesWebDAV, j) {
      if (!arret && j.fichiers[1].etat === 'confirme') { arret = true; throw new Error('arrêt de processus simulé') }
      return original.call(this, j)
    })
    try {
      await expect(b.service.appliquer(p)).rejects.toThrow('indéterminée')
      expect(b.puts).toEqual(['entretiens/e1.json'])
      ecrire.mockRestore()
      const suivi = b.service.lireSuivi()!
      await b.creer().reprendre(suivi.operationId, true)
      expect(b.puts).toEqual(['entretiens/e1.json', 'entretiens/e2.json'])
    } finally { ecrire.mockRestore() }
  })
  test('un aperçu périmé refuse toutes les écritures', async () => {
    const b = banc(); const p = await b.preparer()
    b.serveur.poser('entretiens/e2.json', JSON.stringify({ ...JSON.parse(entretienImportWebDAV()), lastModified: 'changé' }))
    await expect(b.service.appliquer(p)).rejects.toThrow('avant publication')
    expect(b.puts).toEqual([])
  })
  test('412 à l’envoi conserve le tiers et ne compense aucun succès', async () => {
    const b = banc(); const p = await b.preparer(); let course = false
    b.pieges.avant = async (chemin, init) => {
      if (!course && chemin === 'entretiens/e2.json' && init?.method === 'PUT') {
        course = true; b.serveur.poser(chemin, JSON.stringify({ ...JSON.parse(entretienImportWebDAV()), lastModified: 'tiers' }))
      }
    }
    await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
    expect(b.service.lireSuivi()).toMatchObject({ confirmes: 1, restants: 1, indeterminee: false })
    expect(JSON.parse(b.serveur.contenuDe('entretiens/e2.json')!).lastModified).toBe('tiers')
    expect(b.puts).toEqual(['entretiens/e1.json'])
  })
  test('corpus changé pendant l’inventaire ou avant un PUT : refus sans compensation', async () => {
    const b = banc(); let lu = false
    b.pieges.apres = async (chemin, init) => { if (!lu && chemin.startsWith('entretiens/') && init?.method === 'GET') { lu = true; b.serveur.poser('corpus.crp', JSON.stringify({ ...JSON.parse(corpusImportWebDAV()), nom: 'Autre' })) } }
    await expect(b.service.instantane()).rejects.toThrow('pendant l’inventaire')
    expect(b.puts).toEqual([])
  })
  test('corpus modifié après un premier succès : arrêt, tiers conservé et reprise refusée', async () => {
    const b = banc(); const p = await b.preparer()
    const corpusTiers = JSON.stringify({ ...JSON.parse(corpusImportWebDAV()), nom: 'Corpus concurrent' })
    b.pieges.apres = async (chemin, init) => { if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') b.serveur.poser('corpus.crp', corpusTiers) }
    await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
    expect(b.puts).toEqual(['entretiens/e1.json'])
    expect(b.serveur.contenuDe('corpus.crp')).toBe(corpusTiers)
    b.pieges.apres = async () => {}
    await expect(b.creer().reprendre(b.service.lireSuivi()!.operationId, true)).rejects.toThrow('incomplet')
    expect(b.puts).toEqual(['entretiens/e1.json'])
  })
  test('perte du verrou au battement interdit tout PUT de données', async () => {
    const b = banc(); const p = await b.preparer()
    b.pieges.avant = async (chemin, init) => {
      if (chemin === 'verrous/e2.lock.json' && init?.method === 'PUT' && new Headers(init.headers).has('If-Match')) b.serveur.poser(chemin, '{"sessionId":"tiers"}')
    }
    await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
    expect(b.puts).toEqual([])
    expect(b.service.lireSuivi()).toMatchObject({ confirmes: 0, restants: 2, indeterminee: false })
  })
  test('ETag faible : aperçu refusé sans publication', async () => {
    const b = banc()
    const client = new ClientWebDAV({ baseUrl: b.serveur.baseUrl, identifiants: b.serveur.identifiants }, async (url, init) => {
      const r = await b.serveur.fetch(url, init)
      const headers = new Headers(r.headers); headers.set('ETag', 'W/"faible"')
      return new Response(r.body, { status: r.status, headers })
    })
    const service = serviceImportWebDAV(client, b.dir, false).service
    await expect(service.instantane()).rejects.toThrow('ETag fort')
    expect(b.puts).toEqual([])
  })
  test('un journal malformé ne permet jamais de reprendre une écriture', async () => {
    const b = banc(); const p = await b.preparer()
    b.pieges.avant = async (chemin, init) => { if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') throw new Error('coupure') }
    await expect(b.service.appliquer(p)).rejects.toThrow('incomplet')
    const fichier = join(b.dir, '.correspondances-webdav.json')
    const brut = JSON.parse(readFileSync(fichier, 'utf8'))
    brut.fichiers[1].chemin = 'entretiens/../autre.json'
    writeFileSync(fichier, JSON.stringify(brut))
    await expect(b.creer().reprendre(brut.operationId, true)).rejects.toThrow('invalide')
    expect(b.puts).toEqual([])
  })
})
