import { describe, expect, test } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { LecteurWebDAV } from '../../src/main/distant/lecteurWebDAV'
import type { LectureDistante } from '../../src/main/distant/lecture'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'
import { corpusDistantValide, entretienDistantValide } from './fixturesCorpusDistant'

const CHEMIN = 'entretiens/e1.json'
const BASE = entretienDistantValide({ texte: 'version initiale' })
const DISTANT = entretienDistantValide({ texte: 'version distante' })
const LOCAL = entretienDistantValide({ texte: 'travail local non publié' })

function banc() {
  const serveur = new ServeurWebDAVMemoire()
  serveur.poser('corpus.crp', corpusDistantValide(['e1']))
  serveur.poser(CHEMIN, BASE)
  const requetes: { methode: string; chemin: string }[] = []
  const panne = { inventaireEntretiens: null as number | null }
  const client = new ClientWebDAV(
    { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
    async (entree, init) => {
      const requete = new Request(entree, init)
      const chemin = decodeURIComponent(new URL(requete.url).pathname)
        .slice(serveur.racineDav.length + 1)
      requetes.push({ methode: requete.method, chemin })
      if (
        requete.method === 'PROPFIND' &&
        chemin === 'entretiens' &&
        panne.inventaireEntretiens !== null
      ) {
        return new Response('Inventaire indisponible', { status: panne.inventaireEntretiens })
      }
      return serveur.fetch(entree, init)
    },
  )
  const dir = mkdtempSync(join(tmpdir(), 'sonal-miroir-contrat-'))
  const miroir = new MiroirWebDAV(client, dir)
  const fichier = join(dir, CHEMIN)
  const manifeste = join(dir, '.manifeste.json')
  return { serveur, client, miroir, dir, fichier, manifeste, requetes, panne }
}

describe('miroir distant — protection du travail local', () => {
  test('un tirage ne publie pas le contenu local et ne prend aucun verrou', async () => {
    const b = banc()
    await b.miroir.tirer()
    writeFileSync(b.fichier, LOCAL)
    b.requetes.length = 0

    expect((await b.miroir.tirer([CHEMIN])).telecharges).toEqual([])

    expect(b.requetes.length).toBeGreaterThan(0)
    expect(b.requetes.every(({ methode }) => methode === 'GET' || methode === 'PROPFIND'))
      .toBe(true)
    expect(b.serveur.contenuDe(CHEMIN)).toBe(BASE)
    expect(b.serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()
    expect(readFileSync(b.fichier, 'utf8')).toBe(LOCAL)
  })

  test('un fichier exclu garde son contenu et sa version, les autres sont actualisés', async () => {
    const b = banc()
    await b.miroir.tirer()
    const versionInitiale = b.miroir.etagDistant(CHEMIN)
    writeFileSync(b.fichier, LOCAL)
    b.serveur.poser(CHEMIN, DISTANT)
    b.serveur.poser('entretiens/e2.json', DISTANT)
    b.requetes.length = 0

    const tirage = await b.miroir.tirer([CHEMIN])

    expect(tirage.telecharges).toEqual(['entretiens/e2.json'])
    expect(readFileSync(b.fichier, 'utf8')).toBe(LOCAL)
    expect(b.miroir.etagDistant(CHEMIN)).toBe(versionInitiale)
    expect(b.miroir.etagDistant(CHEMIN)).not.toBe(b.serveur.etagDe(CHEMIN))
    expect(b.requetes).not.toContainEqual({ methode: 'GET', chemin: CHEMIN })
    expect(readFileSync(join(b.dir, 'entretiens/e2.json'), 'utf8')).toBe(DISTANT)
  })

  test('une copie endommagée exclue reste protégée, avec sa version initiale', async () => {
    const b = banc()
    await b.miroir.tirer()
    const octets = Buffer.alloc(BASE.length)
    writeFileSync(b.fichier, octets)
    const versionInitiale = b.miroir.etagDistant(CHEMIN)
    b.serveur.poser(CHEMIN, DISTANT)

    const tirage = await b.miroir.tirer([CHEMIN])

    expect(tirage.telecharges).toEqual([])
    expect(readFileSync(b.fichier)).toEqual(octets)
    expect(b.miroir.etagDistant(CHEMIN)).toBe(versionInitiale)
    expect(existsSync(join(b.dir, 'recuperation-miroir'))).toBe(false)
  })

  test('une copie locale remplie de zéros est reprise même si le serveur n’a pas changé', async () => {
    const b = banc()
    await b.miroir.tirer()
    writeFileSync(b.fichier, Buffer.alloc(BASE.length))

    expect((await b.miroir.tirer()).telecharges).toEqual([CHEMIN])
    expect(readFileSync(b.fichier, 'utf8')).toBe(BASE)
  })

  test.each([Buffer.alloc(0), Buffer.alloc(50), Buffer.from(`${LOCAL}\0`)])(
    'une copie endommagée est conservée octet pour octet avant remplacement (%#)', async (octets) => {
      const b = banc()
      await b.miroir.tirer()
      for (let i = 0; i < 2; i++) {
        writeFileSync(b.fichier, octets)
        expect((await b.miroir.tirer()).telecharges).toEqual([CHEMIN])
        expect(readFileSync(b.fichier, 'utf8')).toBe(BASE)
      }
      const dossier = join(b.dir, 'recuperation-miroir', 'entretiens')
      const sauvegardes = readdirSync(dossier)
      expect(sauvegardes).toHaveLength(2)
      for (const nom of sauvegardes) expect(readFileSync(join(dossier, nom))).toEqual(octets)
    },
  )

  test('une sauvegarde impossible empêche de remplacer la copie endommagée', async () => {
    const b = banc()
    await b.miroir.tirer()
    const manifeste = readFileSync(b.manifeste)
    const octets = Buffer.from(`${LOCAL}\0`)
    writeFileSync(b.fichier, octets)
    writeFileSync(join(b.dir, 'recuperation-miroir'), 'obstacle')
    await expect(b.miroir.tirer()).rejects.toThrow()
    expect(readFileSync(b.fichier)).toEqual(octets)
    expect(readFileSync(b.manifeste)).toEqual(manifeste)
  })

  test('un fichier exclu dès le premier tirage ne reçoit ni contenu ni version', async () => {
    const b = banc()

    const tirage = await b.miroir.tirer([CHEMIN])

    expect(tirage.telecharges).toEqual(['corpus.crp'])
    expect(existsSync(b.fichier)).toBe(false)
    expect(b.miroir.etagDistant(CHEMIN)).toBeNull()
  })

  test('la disparition distante d’un fichier exclu ne déplace pas le travail local', async () => {
    const b = banc()
    await b.miroir.tirer()
    const versionInitiale = b.miroir.etagDistant(CHEMIN)
    writeFileSync(b.fichier, LOCAL)
    await b.client.supprimer(CHEMIN)

    expect((await b.miroir.tirer([CHEMIN])).corbeille).toEqual([])
    expect(readFileSync(b.fichier, 'utf8')).toBe(LOCAL)
    expect(b.miroir.etagDistant(CHEMIN)).toBe(versionInitiale)
    expect(existsSync(join(b.dir, 'corbeille-miroir', CHEMIN))).toBe(false)

    b.serveur.poser('corpus.crp', corpusDistantValide())
    const tirageSansExclusion = await b.miroir.tirer()
    expect(tirageSansExclusion.corbeille).toEqual([CHEMIN])
    expect(readFileSync(join(b.dir, 'corbeille-miroir', CHEMIN), 'utf8')).toBe(LOCAL)
    expect(b.miroir.etagDistant(CHEMIN)).toBeNull()
  })

  test('un téléchargement incomplet ne remplace aucun fichier du miroir', async () => {
    const b = banc()
    b.serveur.poser('entretiens/e2.json', BASE)
    await b.miroir.tirer()
    const manifesteInitial = readFileSync(b.manifeste, 'utf8')
    b.serveur.poser(CHEMIN, DISTANT)
    b.serveur.poser('entretiens/e2.json', DISTANT)
    const lecteur = new LecteurWebDAV(b.client)
    const lectureEnPanne: LectureDistante = {
      inventorier: (dossier) => lecteur.inventorier(dossier),
      lireTexte: async (chemin) => {
        if (chemin === 'entretiens/e2.json') throw new Error('réseau interrompu')
        return lecteur.lireTexte(chemin)
      },
    }
    const miroirEnPanne = new MiroirWebDAV(b.client, b.dir, undefined, lectureEnPanne)

    await expect(miroirEnPanne.tirer()).rejects.toThrow('réseau interrompu')

    expect(readFileSync(b.fichier, 'utf8')).toBe(BASE)
    expect(readFileSync(join(b.dir, 'entretiens/e2.json'), 'utf8')).toBe(BASE)
    expect(readFileSync(b.manifeste, 'utf8')).toBe(manifesteInitial)
    expect(existsSync(join(b.dir, '.installation-miroir.json'))).toBe(false)
    expect(existsSync(join(b.dir, '.installation-miroir'))).toBe(false)
  })

  test('un candidat métier invalide ne remplace aucun fichier du miroir', async () => {
    const b = banc()
    await b.miroir.tirer()
    const manifesteInitial = readFileSync(b.manifeste, 'utf8')
    b.serveur.poser(CHEMIN, '{json incomplet')

    await expect(b.miroir.tirer()).rejects.toThrow('JSON valide')

    expect(readFileSync(b.fichier, 'utf8')).toBe(BASE)
    expect(readFileSync(b.manifeste, 'utf8')).toBe(manifesteInitial)
    expect(existsSync(join(b.dir, '.installation-miroir.json'))).toBe(false)
    expect(existsSync(join(b.dir, '.installation-miroir'))).toBe(false)
  })

  test('un membership incomplet ne peut pas amorcer un miroir vide', async () => {
    const serveur = new ServeurWebDAVMemoire()
    serveur.poser('corpus.crp', corpusDistantValide(['absent']))
    const dir = mkdtempSync(join(tmpdir(), 'sonal-miroir-membership-'))
    const miroir = new MiroirWebDAV(
      new ClientWebDAV(
        { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
        serveur.fetch,
      ),
      dir,
    )

    await expect(miroir.tirer()).rejects.toThrow('entretien distant absent')

    expect(existsSync(join(dir, 'corpus.crp'))).toBe(false)
    expect(existsSync(join(dir, '.manifeste.json'))).toBe(false)
  })

  test('deux chemins incompatibles sous Windows sont refusés avant installation', async () => {
    const serveur = new ServeurWebDAVMemoire()
    serveur.poser('corpus.crp', corpusDistantValide())
    serveur.poser('entretiens/e1.json', entretienDistantValide())
    serveur.poser('entretiens/E1.json', entretienDistantValide())
    const dir = mkdtempSync(join(tmpdir(), 'sonal-miroir-collision-'))
    const miroir = new MiroirWebDAV(
      new ClientWebDAV(
        { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
        serveur.fetch,
      ),
      dir,
    )

    await expect(miroir.tirer()).rejects.toThrow('chemins incompatibles')

    expect(existsSync(join(dir, 'corpus.crp'))).toBe(false)
    expect(existsSync(join(dir, '.manifeste.json'))).toBe(false)
  })

  test('une version métier inconnue est refusée avant installation', async () => {
    const b = banc()
    const corpus = JSON.parse(b.serveur.contenuDe('corpus.crp')!) as { formatVersion: number }
    corpus.formatVersion = 999
    b.serveur.poser('corpus.crp', JSON.stringify(corpus))

    await expect(b.miroir.tirer()).rejects.toThrow('non supportée')

    expect(existsSync(join(b.dir, 'corpus.crp'))).toBe(false)
    expect(existsSync(b.manifeste)).toBe(false)
  })

  test.each([403, 503])('un inventaire refusé (%i) ne vaut pas suppression', async (statut) => {
    const b = banc()
    await b.miroir.tirer()
    const manifesteInitial = readFileSync(b.manifeste, 'utf8')
    await b.client.supprimer(CHEMIN)
    b.panne.inventaireEntretiens = statut

    await expect(b.miroir.tirer()).rejects.toMatchObject({ statut })

    expect(readFileSync(b.fichier, 'utf8')).toBe(BASE)
    expect(readFileSync(b.manifeste, 'utf8')).toBe(manifesteInitial)
    expect(existsSync(join(b.dir, 'corbeille-miroir', CHEMIN))).toBe(false)
    expect(b.requetes.some(({ methode }) => methode === 'PUT')).toBe(false)
  })

  test('un manifeste WebDAV historique est migré sans retélécharger les fichiers inchangés', async () => {
    const b = banc()
    await b.miroir.tirer()
    const etagCorpus = b.miroir.etagDistant('corpus.crp')!
    const etagEntretien = b.miroir.etagDistant(CHEMIN)!
    writeFileSync(b.manifeste, JSON.stringify({
      formatVersion: 1,
      etags: { 'corpus.crp': etagCorpus, [CHEMIN]: etagEntretien },
    }), 'utf8')
    b.requetes.length = 0

    await b.miroir.tirer()

    expect(b.requetes.filter(({ methode }) => methode === 'GET')).toEqual([])
    expect(JSON.parse(readFileSync(b.manifeste, 'utf8'))).toMatchObject({
      formatVersion: 2,
      destination: { fournisseur: 'webdav' },
      empreintes: {
        'corpus.crp': { type: 'webdav-etag', valeur: etagCorpus },
        [CHEMIN]: { type: 'webdav-etag', valeur: etagEntretien },
      },
    })
  })

  test('un manifeste appartenant à une autre destination est refusé sans toucher au miroir', async () => {
    const b = banc()
    await b.miroir.tirer()
    const contenuInitial = readFileSync(b.fichier, 'utf8')
    const manifeste = JSON.parse(readFileSync(b.manifeste, 'utf8')) as {
      destination: { destinationId: string }
    }
    manifeste.destination.destinationId = 'autre-destination'
    writeFileSync(b.manifeste, JSON.stringify(manifeste), 'utf8')
    b.serveur.poser(CHEMIN, DISTANT)

    await expect(b.miroir.tirer()).rejects.toThrow('autre destination')

    expect(readFileSync(b.fichier, 'utf8')).toBe(contenuInitial)
    expect(existsSync(join(b.dir, 'corbeille-miroir', CHEMIN))).toBe(false)
  })

  test('un nouveau miroir conserve les exclusions explicites et les fichiers de récupération', async () => {
    const b = banc()
    await b.miroir.tirer()
    const versionInitiale = b.miroir.etagDistant(CHEMIN)
    writeFileSync(b.fichier, LOCAL)
    mkdirSync(join(b.dir, 'sessions'))
    const copie = join(b.dir, 'sessions', 'e1.divergence-session.json')
    writeFileSync(copie, LOCAL)
    b.serveur.poser(CHEMIN, DISTANT)
    const miroirReouvert = new MiroirWebDAV(b.client, b.dir)

    await miroirReouvert.tirer([CHEMIN])

    expect(readFileSync(b.fichier, 'utf8')).toBe(LOCAL)
    expect(readFileSync(copie, 'utf8')).toBe(LOCAL)
    expect(miroirReouvert.etagDistant(CHEMIN)).toBe(versionInitiale)
  })
})
