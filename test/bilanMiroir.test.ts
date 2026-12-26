import { afterEach, expect, test, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../src/main/webdav/client'
import { MiroirWebDAV } from '../src/main/distant/miroirWebDAV'
import { ouvrirBilanWebDAV, verifierVersionsPublieesWebDAV } from '../src/main/distant/bilanAnonWebDAV'
import { MAX_OCTETS_BILAN, noterEntretienConfirmeGitLab, ouvrirBilanGitLab } from '../src/main/gitlab/bilanGitLab'
import { empreinteBlobMigration } from '../src/main/gitlab/suiviMigration'
import { ServeurWebDAVMemoire } from './webdav/serveurWebdavMemoire'
import { corpusDistantValide, entretienDistantValide } from './webdav/fixturesCorpusDistant'
import { DepotMemoire } from './gitlab/depotMemoire'

const chemin = 'entretiens/e1.json'
const publie = entretienDistantValide({ texte: 'Alice' }), saisie = publie.replace('Alice', 'Aline')
const dossiers: string[] = []
function dossier() {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-bilan-miroir-'))
  dossiers.push(dir)
  return dir
}
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function banc(changerPendantTirage = false) {
  const dir = dossier(), serveur = new ServeurWebDAVMemoire()
  serveur.poser('corpus.crp', corpusDistantValide(['e1']))
  serveur.poser(chemin, changerPendantTirage ? saisie : publie)
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, serveur.fetch)
  const miroir = new MiroirWebDAV(client, dir)
  if (changerPendantTirage) {
    const lire = client.getTexteAvecEtag.bind(client)
    vi.spyOn(client, 'getTexteAvecEtag').mockImplementationOnce(p => {
      serveur.poser(chemin, publie)
      return lire(p)
    })
  }
  await miroir.tirer()
  const version = { chemin: 'e1.json', dossier: false, etag: serveur.etagDe(chemin)!, lectureAutorisee: true, taille: Buffer.byteLength(publie) }
  const liste = vi.spyOn(client, 'propfind').mockResolvedValue([version])
  return { dir, client, miroir, version, liste, fichier: join(dir, chemin), manifeste: join(dir, '.manifeste.json') }
}

test('WebDAV : la preuve vient de la réponse du fichier, pas de l’inventaire précédent', async () => {
  const b = await banc(true)
  expect(b.miroir.etagDistant(chemin)).toBe(b.version.etag)
  const bilan = await ouvrirBilanWebDAV(b.client)
  const source = bilan.retrouver('e1')!
  expect(source).toEqual({ contenu: publie, etag: b.version.etag })
  bilan.noter('e1', source); bilan.terminer(1)
  writeFileSync(b.fichier, saisie)
  const lire = vi.spyOn(b.miroir, 'versionsPourBilan')
  expect((await ouvrirBilanWebDAV(b.client)).retrouver('e1')).toEqual(source)
  expect(lire).not.toHaveBeenCalled()
  expect(b.liste).toHaveBeenCalledTimes(2)
})

test.each(['droits absents', 'doublon', 'taille', 'autre version', 'erreur', 'saisie', 'autre destination', 'fichier absent'])(
  'WebDAV : imposer une lecture serveur si %s', async motif => {
    const b = await banc()
    if (motif === 'droits absents') b.liste.mockResolvedValue([{ ...b.version, lectureAutorisee: false }])
    if (motif === 'doublon') b.liste.mockResolvedValue([b.version, b.version])
    if (motif === 'taille') b.liste.mockResolvedValue([{ ...b.version, taille: 1 }])
    if (motif === 'autre version') b.liste.mockResolvedValue([{ ...b.version, etag: 'nouvelle' }])
    if (motif === 'erreur') b.liste.mockRejectedValue(new Error('Hors ligne'))
    if (motif === 'saisie') writeFileSync(b.fichier, saisie)
    if (motif === 'fichier absent') rmSync(b.fichier)
    if (motif === 'autre destination') {
      const m = JSON.parse(readFileSync(b.manifeste, 'utf8'))
      m.destination.destinationId = 'ailleurs'
      writeFileSync(b.manifeste, JSON.stringify(m))
    }
    expect((await ouvrirBilanWebDAV(b.client)).retrouver('e1')).toBeUndefined()
  })

test('WebDAV : une preuve ancienne suffit pour l’aperçu, pas pour préparer une écriture', async () => {
  const b = await banc()
  const dernierModifie = 'Wed, 01 Jan 2025 12:00:00 GMT'
  b.liste.mockResolvedValue([{ ...b.version, dernierModifie }])
  const bilan = await ouvrirBilanWebDAV(b.client)
  const source = bilan.retrouver('e1')!
  expect(source.contenu).toBe(publie)
  bilan.noter('e1', source); bilan.terminer(1)
  expect((await verifierVersionsPublieesWebDAV(b.client))?.('e1')).toBeUndefined()
  const m = JSON.parse(readFileSync(b.manifeste, 'utf8'))
  m.empreintes[chemin].dateStable = dernierModifie
  writeFileSync(b.manifeste, JSON.stringify(m))
  new MiroirWebDAV(b.client, b.dir)
  expect((await ouvrirBilanWebDAV(b.client)).retrouver('e1')).toBeUndefined()
})

test('WebDAV : un ancien manifeste apprend le texte publié, jamais le contenu en cours de saisie', async () => {
  const b = await banc()
  const m = JSON.parse(readFileSync(b.manifeste, 'utf8'))
  delete m.empreintes[chemin].preuve
  writeFileSync(b.manifeste, JSON.stringify(m))
  writeFileSync(b.fichier, saisie)
  const bilan = await ouvrirBilanWebDAV(b.client)
  expect(bilan.retrouver('e1')).toBeUndefined()
  bilan.noter('e1', { contenu: publie, etag: b.version.etag }); bilan.terminer(1)
  expect(readFileSync(b.fichier, 'utf8')).toBe(saisie)
  new MiroirWebDAV(b.client, b.dir)
  expect((await ouvrirBilanWebDAV(b.client)).retrouver('e1')).toBeUndefined()
  writeFileSync(b.fichier, publie)
  expect((await ouvrirBilanWebDAV(b.client)).retrouver('e1')?.contenu).toBe(publie)
})

test('WebDAV : compléter un ancien manifeste ne doit pas annuler une publication entre-temps', async () => {
  const b = await banc()
  b.miroir.noterEtagPublie(chemin, 'ancienne')
  const bilan = await ouvrirBilanWebDAV(b.client)
  bilan.noter('e1', { contenu: publie, etag: 'ancienne' })
  b.miroir.noterEtagPublie(chemin, 'nouvelle')
  bilan.terminer(1)
  expect(b.miroir.empreinteDistante(chemin)).toEqual({ type: 'webdav-etag', valeur: 'nouvelle' })
})

test('GitLab : le contrôle ignore le miroir et revérifie l’arbre même au même commit', async () => {
  const dir = dossier(), fichier = join(dir, chemin)
  mkdirSync(join(dir, 'entretiens'))
  writeFileSync(fichier, publie)
  const blobId = empreinteBlobMigration(publie)
  const inventorierBlobs = vi.fn(async () => new Map([['e1.json', blobId]]))
  const options = { depot: Object.assign(new DepotMemoire(), { inventorierBlobs }), store: { repertoire: dir } }
  const controle = () => ouvrirBilanGitLab(options, 'commit', 'entretiens', 'controle')
  expect((await controle()).retrouver('e1')).toBeUndefined()
  const bilan = await ouvrirBilanGitLab(options, 'commit', 'entretiens')
  bilan.noter('e1', bilan.retrouver('e1')!)
  bilan.terminer({ chemin: 'corpus.crp', contenu: '{}', commitId: 'commit', executable: false }, 1, Buffer.byteLength(publie))
  writeFileSync(fichier, saisie)
  const verifie = await controle()
  expect(verifie.sourceCorpus).toBeUndefined()
  expect(verifie.retrouver('e1')).toEqual({ contenu: publie, blobId })
  inventorierBlobs.mockRejectedValueOnce(new Error('Accès refusé'))
  expect((await controle()).retrouver('e1')).toBeUndefined()
  expect(readFileSync(fichier, 'utf8')).toBe(saisie)
})

test('GitLab : une publication confirmée ne change pas un bilan ouvert et ne vaut pas preuve pour le suivant', async () => {
  const versions = new Map([['e1.json', empreinteBlobMigration(publie)]])
  const options = { depot: Object.assign(new DepotMemoire(), { inventorierBlobs: async () => versions }) }
  const ouvrir = () => ouvrirBilanGitLab(options, 'depart', 'entretiens')
  const initial = await ouvrir()
  initial.noter('e1', { contenu: publie, blobId: versions.get('e1.json') })
  initial.terminer({ chemin: 'corpus.crp', contenu: '{}', commitId: 'depart', executable: false }, 1, Buffer.byteLength(publie) + 2)
  const enCours = await ouvrir(), nouveau = `${publie} `
  noterEntretienConfirmeGitLab(options, 'e1', nouveau)
  expect(enCours.retrouver('e1')?.contenu).toBe(publie)
  const retour = await ouvrir()
  expect(retour.sourceCorpus).toBeUndefined()
  expect(retour.retrouver('e1')).toBeUndefined()
  versions.set('e1.json', empreinteBlobMigration(nouveau))
  expect((await ouvrir()).retrouver('e1')?.contenu).toBe(nouveau)
  versions.clear()
  expect((await ouvrir()).retrouver('e1')).toBeUndefined()
})

test('GitLab : une publication confirmée ne fait pas dépasser la borne du bilan', async () => {
  const options = { depot: new DepotMemoire() }
  const bilan = await ouvrirBilanGitLab(options, 'depart', 'entretiens')
  bilan.noter('e1', { contenu: publie })
  bilan.terminer({ chemin: 'corpus.crp', contenu: '{}', commitId: 'depart', executable: false }, 1, MAX_OCTETS_BILAN)
  noterEntretienConfirmeGitLab(options, 'e1', `${publie} `)
  expect((await ouvrirBilanGitLab(options, 'depart', 'entretiens')).retrouver('e1')?.contenu).toBe(publie)
})

test('GitLab : seul le contenu exact confirmé par l’arbre du commit peut remplacer une lecture', async () => {
  const dir = dossier(), fichier = join(dir, chemin)
  mkdirSync(join(dir, 'entretiens'))
  const blobId = empreinteBlobMigration(publie)
  const inventorierBlobs = vi.fn(async () => new Map([['e1.json', blobId]]))
  const options = { depot: Object.assign(new DepotMemoire(), { inventorierBlobs }), store: { repertoire: dir } }
  const ouvrir = () => ouvrirBilanGitLab(options, 'commit', 'racine/entretiens')
  writeFileSync(fichier, publie)
  expect((await ouvrir()).retrouver('e1')).toEqual({ contenu: publie, blobId })
  expect(inventorierBlobs).toHaveBeenCalledWith('racine/entretiens', 'commit')
  inventorierBlobs.mockRejectedValueOnce(new Error('Accès refusé'))
  expect((await ouvrir()).retrouver('e1')).toBeUndefined()
  writeFileSync(fichier, saisie)
  expect((await ouvrir()).retrouver('e1')).toBeUndefined()
  expect(readFileSync(fichier, 'utf8')).toBe(saisie)
})
