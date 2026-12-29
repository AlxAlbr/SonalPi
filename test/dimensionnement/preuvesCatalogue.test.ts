import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { GardePublicationWebDAV } from '../../src/main/distant/gardePublicationWebDAV'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { corpusReference } from '../fixtures/corpusReference'
import { DepotMemoire } from '../gitlab/depotMemoire'
import { ServeurWebDAVMemoire } from '../webdav/serveurWebdavMemoire'
import { sonderCatalogueGitLab, sonderCatalogueWebDAV } from './cacheCatalogue'

const chemin = 'corpus.crp'

test('GitLab : la version vient du contrôle courant, et un refus ne déclenche pas de lecture de secours', async () => {
  const depot = new DepotMemoire()
  depot.charger(new Map([[chemin, 'original'], ['autre/corpus.crp', 'autre']]))
  sonderCatalogueGitLab(depot, chemin, 'main', () => true)
  const lire = () => depot.lireFichier(chemin, 'main')
  await lire()
  const fichier = depot.fichiers.get(chemin)!
  fichier.commitId = 'nouveau'
  expect(await lire()).toMatchObject({ contenu: 'original', commitId: 'nouveau' })
  expect(depot.lectures.get(chemin)).toBe(1)
  fichier.contenu = 'modifié'
  expect((await lire())?.contenu).toBe('modifié')
  expect(depot.lectures.get(chemin)).toBe(2)
  depot.lireGardeFichier = async () => ({ commitId: 'nouveau', executable: false })
  await lire()
  expect(depot.lectures.get(chemin)).toBe(3)
  depot.lireGardeFichier = async () => { throw new Error('accès refusé') }
  await expect(lire()).rejects.toThrow('accès refusé')
  expect(depot.lectures.get(chemin)).toBe(3)
  expect((await depot.lireFichier('autre/corpus.crp', 'main'))?.contenu).toBe('autre')
})

test('GitLab : la suppression après le contrôle à chaud invalide tout le commit', async () => {
  const depot = new DepotMemoire()
  const { corpus, fichiers } = corpusReference(1)
  const cible = 'entretiens/e001.json'
  depot.charger(fichiers)
  sonderCatalogueGitLab(depot, chemin, 'main', () => true)
  await depot.lireFichier(chemin, 'main')
  const source = (await depot.lireFichier(chemin, 'main'))!
  expect(depot.lectures.get(chemin)).toBe(1)
  delete corpus.reglesAnon.ville
  depot.avantCommit = () => depot.modifierHorsProtocole(chemin, JSON.stringify(corpus))
  await expect(depot.publierCommit('main', 'Correction', [
    { action: 'update', file_path: cible, content: 'candidat', last_commit_id: depot.fichiers.get(cible)!.commitId },
    { action: 'update', file_path: chemin, content: source.contenu, last_commit_id: source.commitId },
  ])).rejects.toThrow('garde périmée')
  expect(depot.commits).toHaveLength(0)
  expect(depot.fichiers.get(cible)!.contenu === fichiers.get(cible)).toBe(true)
  expect((await depot.lireFichier(chemin, 'main'))?.contenu === JSON.stringify(corpus)).toBe(true)
})

for (const cas of ['même version apparente', 'retrait concurrent', 'accès refusé', 'date absente', 'réponse perdue']) {
  test(`WebDAV : ${cas}`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sonal-preuve-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const serveur = new ServeurWebDAVMemoire()
    serveur.creerDossierRelatif('verrous')
    const url = `${serveur.baseUrl}/${chemin}`, cible = 'entretiens/e001.json'
    const { fichiers, corpus } = corpusReference(1)
    const base = fichiers.get(cible)!, original = fichiers.get(chemin)!
    const entretien = JSON.parse(base)
    entretien.notes[0].corps = 'Correction'
    const candidat = JSON.stringify(entretien)
    const config = { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }
    let texte = original, envois = 0
    const lectures: boolean[] = []
    const cache = sonderCatalogueWebDAV(async (entree, init) => {
      if (String(entree) !== url) return serveur.fetch(entree, init)
      const condition = new Headers(init?.headers).has('If-None-Match')
      lectures.push(condition)
      if (condition && cas === 'accès refusé') return new Response(null, { status: 403 })
      const headers = new Headers({ ETag: '"fixe"', Date: new Date(5000).toUTCString() })
      if (cas !== 'date absente') headers.set('Last-Modified', new Date(1000).toUTCString())
      if (condition && cas === 'retrait concurrent') {
        delete corpus.reglesAnon.ville
        texte = JSON.stringify(corpus)
      }
      return condition ? new Response(null, { status: 304, headers }) : new Response(texte, { headers })
    }, url)
    const identite = () => ({ userId: 'max', machineId: 'test', sessionId: 'test' })
    const client = new ClientWebDAV(config, cache.lire)
    const garde = new GardePublicationWebDAV(client, identite, dir)
    cache.commencer(true)
    await client.getTexteAvecEtag(chemin)
    writeFileSync(join(dir, chemin), 'copie de travail illisible')
    if (cas === 'même version apparente') {
      corpus.reglesAnon.ville.pseudos[0] = 'Ville C'
      texte = JSON.stringify(corpus, null, 2)
      expect(Buffer.byteLength(texte)).toBe(Buffer.byteLength(original))
      expect(texte === original).toBe(false)
    }
    cache.commencer(true)
    const publier = garde.publier(candidat, base, async garantir => {
      garantir()
      envois++
      serveur.poser(cible, candidat)
      if (cas === 'réponse perdue') throw new TypeError('réponse perdue')
    }, cible)
    if (cas === 'accès refusé') await expect(publier).rejects.toMatchObject({ statut: 403 })
    if (cas === 'même version apparente' || cas === 'retrait concurrent') await expect(publier).rejects.toThrow(/définitions ont changé/)
    if (cas === 'date absente') await publier
    if (cas === 'réponse perdue') {
      await expect(publier).rejects.toThrow(/réponse perdue/)
      expect(garde.lireEnvoi()).not.toBeNull()
      await garde.reconcilier()
    }
    expect(envois).toBe(cas === 'date absente' || cas === 'réponse perdue' ? 1 : 0)
    expect(lectures).toEqual(cas === 'accès refusé' ? [false, true] : [false, cas !== 'date absente', false])
    expect(garde.lireEnvoi()).toBeNull()
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })
}
