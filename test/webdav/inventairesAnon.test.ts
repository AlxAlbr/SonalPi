import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { JournalDissociationAnonWebDAV } from '../../src/main/distant/journalDissociationAnonWebDAV'
import { JournalSuppressionAnonWebDAV } from '../../src/main/distant/journalSuppressionAnonWebDAV'
import { JournalRetraitVarianteAnonWebDAV } from '../../src/main/distant/journalRetraitVarianteAnonWebDAV'
import * as fichiersSuivi from '../../src/main/distant/fichiersSuiviWebDAV'
import { fixtureDissociationAnon } from '../fixtures/dissociationAnon'
import { gestesRetrait, preparerRetraitWebDAV, type GesteRetrait } from '../fixtures/retraitsPseudoWebDAV'
import { simulerVersionsWebDAV } from '../fixtures/versionsWebDAV'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const dossiers: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function banc(geste: GesteRetrait, natif: boolean, lectureImmediate = false) {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-inventaire-')); dossiers.push(dir)
  const serveur = new ServeurWebDAVMemoire(), f = fixtureDissociationAnon()
  serveur.creerDossierRelatif('verrous'); serveur.poser('corpus.crp', JSON.stringify(f.corpus))
  for (const s of f.sources) serveur.poser(`entretiens/${s.id}.json`, JSON.stringify(s.data))
  const lectures: string[] = [], envois: string[] = [], miroirs: string[] = []
  const piege = { lecture: (_chemin: string) => {} }
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, async (url, init) => {
    const chemin = String(url).slice(serveur.baseUrl.length + 1)
    if (init?.method === 'GET' && chemin.startsWith('entretiens/')) { lectures.push(chemin); piege.lecture(chemin) }
    if (init?.method === 'PUT' && !chemin.startsWith('verrous/')) envois.push(chemin)
    return serveur.fetch(url, init)
  })
  const { liste, versions } = simulerVersionsWebDAV(client, serveur, f.sources, lectureImmediate)
  const { service, preparer } = preparerRetraitWebDAV(geste, f.corpus.reglesAnon.personne, client, dir, natif, p => miroirs.push(p))
  const apercu = await preparer()
  lectures.length = 0
  const ajouterUsage = () => serveur.poser('entretiens/e3.json', JSON.stringify(f.sources[0].data))
  const corpus = () => JSON.parse(serveur.contenuDe('corpus.crp')!)
  return { dir, liste, versions, ajouterUsage, service, appliquer: () => service.appliquer(apercu.token, true),
    lectures, envois, miroirs, piege, corpus, serveur }
}

async function suiviPartiel(geste: GesteRetrait) {
  const b = await banc(geste, false)
  b.piege.lecture = chemin => {
    if (chemin === 'entretiens/e2.json' && b.liste.mock.calls.length === 3) b.ajouterUsage()
  }
  const resultat = await b.appliquer()
  b.piege.lecture = () => {}
  expect(resultat).toMatchObject({ statut: 'partiel', nouvellesCibles: ['e3'] })
  const fichiers = readdirSync(b.dir)
  const plan = join(b.dir, fichiers.find(n => n.includes('.plan-'))!)
  const fichier = join(b.dir, fichiers.find(n => n.endsWith('-webdav.json'))!)
  const etat = JSON.parse(readFileSync(fichier, 'utf8'))
  const Journal = { dissociation: JournalDissociationAnonWebDAV, suppression: JournalSuppressionAnonWebDAV, retrait: JournalRetraitVarianteAnonWebDAV }[geste]
  const journal = new Journal(b.dir, etat.destination)
  return { ...b, plan, fichier, etat, journal, operationId: resultat.operationId }
}

test.each(gestesRetrait)('%s : reprise d’un ancien suivi sans republier les acquis', async geste => {
  const b = await suiviPartiel(geste)
  const ancien = b.journal.lire()!
  writeFileSync(b.fichier, JSON.stringify(ancien)); rmSync(b.plan)
  const reprise = await b.service.preparerReprise(b.operationId)
  expect(JSON.parse(readFileSync(b.fichier, 'utf8')).version).toBe(1)
  expect((await b.service.appliquer(reprise.token, true)).statut).toBe('termine')
  expect(b.envois.filter(p => p.startsWith('entretiens/'))).toEqual(['entretiens/e1.json', 'entretiens/e2.json', 'entretiens/e3.json'])
  expect(JSON.parse(readFileSync(b.fichier, 'utf8'))).toMatchObject({ version: 2, termine: true, plan: '' })
  expect(readdirSync(b.dir).some(n => n.includes('.plan-'))).toBe(false)
})

test.each(gestesRetrait)('%s : plan absent ou altéré et progression altérée bloquent la reprise sans réseau', async geste => {
  const b = await suiviPartiel(geste)
  expect(b.etat.cibles[0]).not.toHaveProperty('apres')
  if (process.platform !== 'win32') expect(statSync(b.plan).mode & 0o777).toBe(0o600)
  b.lectures.length = 0
  writeFileSync(b.fichier, JSON.stringify({ ...b.etat, nouvellesCibles: [] }))
  await expect(b.service.preparerReprise(b.operationId)).rejects.toThrow('invalide')
  writeFileSync(b.fichier, JSON.stringify(b.etat))
  writeFileSync(b.plan, readFileSync(b.plan, 'utf8') + ' ')
  await expect(b.service.preparerReprise(b.operationId)).rejects.toThrow('invalide')
  rmSync(b.plan)
  await expect(b.service.preparerReprise(b.operationId)).rejects.toThrow('invalide')
  expect(b.lectures).toEqual([])
  expect(b.envois).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
})

test.each(gestesRetrait)('%s : un nouvel accord non enregistré laisse l’ancien plan utilisable', async geste => {
  const b = await suiviPartiel(geste), reprise = await b.service.preparerReprise(b.operationId)
  const ecrire = fichiersSuivi.ecrirePrive
  const panne = vi.spyOn(fichiersSuivi, 'ecrirePrive').mockImplementation((chemin, contenu) => {
    if (chemin === b.fichier) throw new Error('Disque plein')
    ecrire(chemin, contenu)
  })
  await expect(b.service.appliquer(reprise.token, true)).rejects.toThrow('Disque plein')
  panne.mockRestore()
  expect(b.journal.lire()?.nouvellesCibles).toEqual(['e3'])
  expect(readdirSync(b.dir).filter(n => n.includes('.plan-'))).toHaveLength(1)
  const nouveau = await b.service.preparerReprise(b.operationId)
  expect((await b.service.appliquer(nouveau.token, true)).statut).toBe('termine')
  expect(b.envois.filter(p => p.startsWith('entretiens/'))).toEqual(['entretiens/e1.json', 'entretiens/e2.json', 'entretiens/e3.json'])
})

for (const geste of gestesRetrait) describe.each([false, true])(`${geste}, verrous natifs : %s`, natif => {
  test('un usage apparu pendant la préparation interdit la première écriture', async () => {
    const b = await banc(geste, natif)
    b.piege.lecture = chemin => { if (chemin === 'entretiens/e2.json') b.ajouterUsage() }
    await expect(b.appliquer()).rejects.toThrow('nouveaux usages')
    expect(b.envois).toEqual([]); expect(b.service.lireSuivi()).toBeNull()
    expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  test('usage apparu au contrôle final : conserver la règle et reprendre uniquement la nouvelle cible', async () => {
    const b = await banc(geste, natif)
    b.piege.lecture = chemin => {
      if (chemin === 'entretiens/e2.json' && b.liste.mock.calls.length === 3) b.ajouterUsage()
    }
    const resultat = await b.appliquer()
    expect(resultat).toMatchObject({ statut: 'partiel', nouvellesCibles: ['e3'] })
    expect(b.corpus().reglesAnon.personne.pseudos).toEqual(['Claire', 'Rebecca'])
    expect(b.envois).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json'])
    expect(b.miroirs).not.toContain('entretiens/e3.json')
    b.piege.lecture = () => {}; b.liste.mockClear(); b.lectures.length = 0
    const reprise = await b.service.preparerReprise(resultat.operationId)
    expect((await b.service.appliquer(reprise.token, true)).statut).toBe('termine')
    expect(b.liste).not.toHaveBeenCalled()
    expect(b.lectures.filter(p => p === 'entretiens/e1.json')).toHaveLength(3)
    expect(b.envois.filter(p => p.startsWith('entretiens/'))).toEqual(['entretiens/e1.json', 'entretiens/e2.json', 'entretiens/e3.json'])
  })

  test('une non-cible devenue illisible au dernier contrôle interdit de retirer la définition', async () => {
    const b = await banc(geste, natif)
    const sansAcces = b.versions(); sansAcces[2].lectureAutorisee = false
    b.liste.mockImplementation(async () => b.liste.mock.calls.length === 4 ? sansAcces : b.versions())
    b.piege.lecture = chemin => { if (chemin === 'entretiens/e3.json') throw new Error('Lecture interdite') }
    expect((await b.appliquer()).statut).toBe('partiel')
    expect(b.lectures).toContain('entretiens/e3.json')
    expect(b.corpus().reglesAnon.personne.pseudos).toEqual(['Claire', 'Rebecca'])
    expect(b.envois.filter(p => p === 'corpus.crp')).toHaveLength(1)
  })

  test('dossier inaccessible : une lecture directe de chaque membre reste nécessaire aux deux contrôles', async () => {
    const b = await banc(geste, natif)
    b.liste.mockRejectedValue(new Error('Dossier inaccessible'))
    expect((await b.appliquer()).statut).toBe('termine')
    expect(b.lectures.filter(p => p === 'entretiens/e3.json')).toHaveLength(2)
    expect(b.envois).not.toContain('entretiens/e3.json')
  })

  test('une modification sans lien avec le retrait est relue et préservée', async () => {
    const b = await banc(geste, natif), chemin = 'entretiens/e3.json'
    const tiers = JSON.parse(b.serveur.contenuDe(chemin)!)
    tiers.participations[0].nom = 'Nom actualisé'
    b.serveur.poser(chemin, JSON.stringify(tiers))
    expect((await b.appliquer()).statut).toBe('termine')
    expect(b.lectures).toContain(chemin)
    expect(b.envois).not.toContain(chemin)
    expect(b.serveur.contenuDe(chemin)).toBe(JSON.stringify(tiers))
  })

  test('une version obtenue dans la seconde de modification ne suffit pas pour autoriser le retrait', async () => {
    const b = await banc(geste, natif, true)
    b.liste.mockResolvedValue(b.versions()); b.ajouterUsage()
    await expect(b.appliquer()).rejects.toThrow('nouveaux usages')
    expect(b.envois).toEqual([])
  })
})
