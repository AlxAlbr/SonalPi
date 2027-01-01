import { expect, onTestFinished, test, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preparerContexteNextcloud } from '../../src/main/distant/contexte'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'
import { corpusDistantValide, entretienDistantValide } from './fixturesCorpusDistant'

const audio = (chemin: string, audioRef: string | null = null) => entretienDistantValide({
  meta: { valeursGen: {}, audioRef, audioDistant: { chemin } },
})

async function banc(verrouNatif = false) {
  const serveur = new ServeurWebDAVMemoire()
  serveur.variantes.proprietesNextcloud = true
  serveur.creerDossierRelatif('verrous')
  serveur.creerDossierRelatif('medias')
  serveur.poser('corpus.crp', corpusDistantValide(['a', 'b', 'c', 'd', 'e']))
  serveur.poser('entretiens/a.json', audio('medias/a.mp3'))
  serveur.poser('entretiens/b.json', audio('medias/b.mp3', '/autre-poste/b.mp3'))
  serveur.poser('entretiens/c.json', audio('medias/a.mp3'))
  serveur.poser('entretiens/d.json', audio('absent.mp3'))
  serveur.poser('entretiens/e.json', entretienDistantValide())
  serveur.poser('medias/a.mp3', 'aaa')
  serveur.poser('medias/b.mp3', 'bbbb')
  serveur.poser('medias/inutilise.mp3', 'autre')
  const dirLocal = mkdtempSync(join(tmpdir(), 'sonal-audios-'))
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, serveur.fetch)
  const lectures = vi.spyOn(client, 'getBinaireFichier')
  const { contexte } = await preparerContexteNextcloud({ id: 'test', dirLocal, client, verrouNatif,
    identite: () => ({ sessionId: 'session', machineId: 'poste', userId: 'max' }) })
  onTestFinished(async () => { await contexte.fermer(); rmSync(dirLocal, { recursive: true, force: true }) })
  return { serveur, dirLocal, client, lectures, contexte, audios: contexte.audios, store: contexte.store }
}

test.each([false, true])('seul le choix explicite déclenche un téléchargement, courant en premier (natif : %s)', async natif => {
  const { contexte, audios, client, lectures, store, dirLocal } = await banc(natif)
  await contexte.actualiser()
  const listes = vi.spyOn(client, 'propfind')
  expect(await audios.bilan('e', false)).toBeNull()
  const bilan = (await audios.bilan('b', true))!
  expect(bilan).toMatchObject({ total: 3, disponibles: 0, aTelecharger: 2, indisponibles: 1, tailleEntretien: 4, tailleLot: 7 })
  expect(listes.mock.calls.filter(([d]) => d === 'medias')).toHaveLength(1)
  expect(lectures).not.toHaveBeenCalled()
  audios.annuler(bilan.demande)
  expect(await audios.telecharger(bilan.demande, 0, vi.fn())).toBe(false)
  listes.mockClear()
  const catalogue = vi.spyOn(store, 'ouvrir')
  const info = vi.spyOn(client, 'informationFichier')
  const un = (await audios.bilan('b', false))!
  expect(info).toHaveBeenCalledExactlyOnceWith('medias/b.mp3', expect.anything())
  expect(un.tailleEntretien).toBe(4)
  expect(await audios.telecharger(un.demande, 0, vi.fn())).toBe(true)
  expect(listes).not.toHaveBeenCalled()
  expect(catalogue).not.toHaveBeenCalled()
  expect(store.audios().b.audio).toBe(join(dirLocal, 'medias/b.mp3'))
  expect(readFileSync(store.audios().b.audio!, 'utf8')).toBe('bbbb')
  expect(store.audios().a).toBeUndefined()
  await contexte.actualiser()
  expect(lectures).toHaveBeenCalledTimes(1)
  expect(await audios.bilan('b', false)).toBeNull()
  const tous = (await audios.bilan('a', true))!
  expect(tous).toMatchObject({ disponibles: 1, aTelecharger: 1, tailleLot: 3 })
  expect(await audios.telecharger(tous.demande, 0, vi.fn())).toBe(true)
  expect(store.audios().a.audio).toBe(store.audios().c.audio)
  expect(await audios.telecharger(tous.demande, 0, vi.fn())).toBe(false)
  expect(lectures).toHaveBeenCalledTimes(2)
  expect(readdirSync(join(dirLocal, 'medias')).sort()).toEqual(['a.mp3', 'b.mp3'])
})

test('remplacement distant : ancienne copie écartée, nouveau choix requis et forme d’onde invalidée', async () => {
  const { contexte, audios, serveur, store, lectures } = await banc()
  const premier = (await audios.bilan('a', false))!
  expect(await audios.telecharger(premier.demande, 0, vi.fn())).toBe(true)
  store.ecrireWaveform('a', Buffer.from('onde'))
  serveur.poser('medias/a.mp3', 'nouveau')
  await contexte.actualiser()
  expect(store.audios().a?.audio).toBeFalsy()
  expect(lectures).toHaveBeenCalledTimes(1)
  const second = (await audios.bilan('a', false))!
  expect(second.tailleEntretien).toBe(7)
  expect(await audios.telecharger(second.demande, 0, vi.fn())).toBe(true)
  expect(store.audios().a.waveform).toBeNull()
})

test('lot : un fichier changé depuis le bilan est refusé sans perdre les autres', async () => {
  const { audios, serveur, store, dirLocal } = await banc()
  const { demande } = (await audios.bilan('a', true))!
  serveur.poser('medias/a.mp3', 'xxx')
  expect(await audios.telecharger(demande, 0, vi.fn())).toBe(false)
  expect(await audios.telecharger(demande, 1, vi.fn())).toBe(true)
  expect(store.audios().b.audio).toBeTruthy()
  expect(existsSync(join(dirLocal, 'medias/a.mp3'))).toBe(false)
  expect(readdirSync(dirLocal).some(n => n.endsWith('.audio') || n.endsWith('.tmp'))).toBe(false)
})

test('une association locale utilisable évite la proposition, même sans ancienne référence absolue', async () => {
  const { audios, store, dirLocal } = await banc()
  const fichier = join(dirLocal, 'mon-audio.mp3')
  writeFileSync(fichier, 'son')
  store.associerAudioLocal('a', fichier)
  expect(await audios.bilan('a', true)).toBeNull()
  expect(store.audios().a.audio).toBe(fichier)
})

test('annulation pendant le transfert : aucun fichier installé, la demande suivante reste utilisable', async () => {
  const { audios, lectures, dirLocal } = await banc()
  const { demande } = (await audios.bilan('a', false))!
  const terminer = Promise.withResolvers<void>()
  lectures.mockImplementationOnce(async (_chemin, destination) => {
    writeFileSync(destination, 'partiel')
    await terminer.promise
  })
  const enCours = audios.telecharger(demande, 0, vi.fn())
  audios.annuler(demande)
  terminer.resolve()
  expect(await enCours).toBe(false)
  expect(existsSync(join(dirLocal, 'medias/a.mp3'))).toBe(false)
  const apres = (await audios.bilan('a', false))!
  expect(await audios.telecharger(apres.demande, 0, vi.fn())).toBe(true)
})
