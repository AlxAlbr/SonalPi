import { describe, expect, test } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { preparerContexteNextcloud } from '../../src/main/distant/contexte'
import { JournalSessionsWebDAV } from '../../src/main/distant/journalSessionsWebDAV'
import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier } from '../../src/shared/format'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const ID = 'e1'
const identite = () => ({
  userId: 'max',
  machineId: 'poste-max',
  sessionId: 'session-courante',
})

function corpus(): CorpusFichier {
  return {
    formatVersion: FORMAT_VERSION,
    nom: 'Corpus distant',
    codebook: {},
    variables: {},
    reglesAnon: {},
    locuteurs: {},
    membership: {
      [ID]: {
        titre: 'Entretien un',
        date: null,
        lastModified: '2026-01-01T00:00:00.000Z',
      },
    },
  }
}

function entretien(texte: string): EntretienFichier {
  return {
    formatVersion: FORMAT_VERSION,
    lastModified: '2026-01-01T00:00:00.000Z',
    corpsTexte: { type: 'doc', content: [{ type: 'paragraph', text: texte }] },
    annotations: [],
    ancres: [],
    participations: [],
    meta: { valeursGen: {}, audioRef: null },
  }
}

function banc() {
  const serveur = new ServeurWebDAVMemoire()
  serveur.poser('corpus.crp', JSON.stringify(corpus()))
  serveur.poser(`entretiens/${ID}.json`, JSON.stringify(entretien('serveur')))
  const requetes: string[] = []
  const client = new ClientWebDAV(
    { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
    (url, init) => {
      requetes.push(`${init?.method} ${new URL(String(url)).pathname.slice(serveur.racineDav.length + 1)}`)
      return serveur.fetch(url, init)
    },
  )
  const dirLocal = mkdtempSync(join(tmpdir(), 'sonal-contexte-distant-'))
  return { serveur, client, dirLocal, requetes }
}

describe('contexte de corpus distant', () => {
  test('ignore les anciens fichiers de présence à l’ouverture, à l’actualisation et à la fermeture', async () => {
    const b = banc()
    b.serveur.poser('presence/autre.json', 'ancien')

    const preparation = await preparerContexteNextcloud({
      id: 'compte-1',
      dirLocal: b.dirLocal,
      client: b.client,
      identite,
      verrouNatif: false,
    })

    expect(preparation.corpus.nom).toBe('Corpus distant')
    expect(preparation.contexte.id).toBe('compte-1')
    expect(preparation.contexte.store.lectureSeule).toBe(true)
    expect(preparation.contexte.sessions.idsTenus()).toEqual([])
    expect(b.serveur.contenuDe('presence/max-poste-max.json')).toBeUndefined()

    await expect(preparation.contexte.actualiser()).resolves.toMatchObject({
      telecharges: [],
      corbeille: [],
      verrous: [],
    })

    await preparation.contexte.fermer()
    expect(b.requetes.filter(r => r.includes('presence'))).toEqual([])
    expect(b.serveur.contenuDe('presence/autre.json')).toBe('ancien')
    await expect(preparation.contexte.actualiser()).rejects.toThrow('fermé')
  })

  test.each([false, true])('partage sans réservation : vérifie la règle publiée et refuse sa disparition (natif : %s)', async verrouNatif => {
    const b = banc(), regle = { id: 'r', entite: ['Valmont'], pseudos: ['Belleville', 'Montfleury'] }
    const initial = { ...corpus(), reglesAnon: { r: regle } }
    b.serveur.poser('corpus.crp', JSON.stringify(initial))
    const { contexte } = await preparerContexteNextcloud({ id: 'test', dirLocal: b.dirLocal, client: b.client, identite, verrouNatif })
    try {
      expect(contexte.store.lireParamsAnon().prioriteValidation).toBe('entretien')
      expect(b.serveur.contenuDe('corpus.crp')).toBe(JSON.stringify(initial))
      b.requetes.length = 0
      await expect(contexte.transactions.reglePourPartage('Valmont')).resolves.toEqual(regle)
      b.serveur.poser('corpus.crp', JSON.stringify({ ...initial, reglesAnon: { r: { ...regle, pseudos: ['Belleville'] } } }))
      await expect(contexte.transactions.reglePourPartage('Valmont')).rejects.toThrow('changé')
      b.serveur.poser('corpus.crp', JSON.stringify(corpus()))
      await expect(contexte.transactions.reglePourPartage('Valmont')).rejects.toThrow('changé')
      expect(b.requetes).toEqual(Array(3).fill('GET corpus.crp'))
      expect(contexte.store.regleAnonParEntite('Valmont')).toEqual(regle)
    } finally { await contexte.fermer() }
  })

  test('un inventaire de verrous en panne n’empêche pas le tirage', async () => {
    const b = banc()
    const client = new ClientWebDAV(
      { baseUrl: b.serveur.baseUrl, identifiants: b.serveur.identifiants },
      async (requete, init) => {
        const methode = init?.method ?? (requete instanceof Request ? requete.method : 'GET')
        const url = requete instanceof Request ? requete.url : String(requete)
        return methode === 'PROPFIND' && new URL(url).pathname.endsWith('/verrous')
          ? new Response(null, { status: 503 })
          : b.serveur.fetch(requete, init)
      },
    )
    const preparation = await preparerContexteNextcloud({
      id: 'compte-1',
      dirLocal: b.dirLocal,
      client,
      identite,
      verrouNatif: false,
    })

    // Le contenu est consultable, et l'interface est prévenue que les badges
    // ne disent rien.
    expect(preparation.verrousIndisponibles).toBe(true)
    await expect(preparation.contexte.actualiser()).resolves.toMatchObject({
      verrous: [],
      verrousIndisponibles: true,
    })
    expect(preparation.contexte.store.lireEntretien(ID)).toMatchObject({ ok: true })
  })

  test('porte les intentions de session et de définitions', async () => {
    const b = banc()
    const preparation = await preparerContexteNextcloud({
      id: 'compte-1',
      dirLocal: b.dirLocal,
      client: b.client,
      identite,
      verrouNatif: false,
    })

    await expect(preparation.contexte.ouvrirEntretienPourEdition(ID))
      .resolves.toMatchObject({ ok: true, acces: 'edition' })
    await expect(preparation.contexte.fermerEntretien(ID))
      .resolves.toEqual({ fermee: true })

    await preparation.contexte.executerDefinitions(() =>
      preparation.contexte.store.renommerEntretien(ID, 'Titre modifié'))
    expect(preparation.contexte.store.ouvrir().membership[ID].titre).toBe('Titre modifié')

    const attendu = preparation.contexte.store.ouvrir().lexico!
    await preparation.contexte.executerDefinitions(() =>
      preparation.contexte.store.traitementsLexicoCommander({
        type: 'remplacer',
        attendu,
        traitements: { ...attendu, motsOutils: ['le'] },
      }))
    expect(preparation.contexte.store.ouvrir().lexico?.motsOutils).toEqual(['le'])
    const distant = JSON.parse(b.serveur.contenuDe('corpus.crp')!) as CorpusFichier
    expect(distant.lexico?.motsOutils).toEqual(['le'])

    await preparation.contexte.fermer()
  })

  test('un redémarrage sans réservation préserve le brouillon avant de restaurer la version publiée', async () => {
    const b = banc()
    const chemin = `entretiens/${ID}.json`
    const base = await b.client.getTexteAvecEtag(chemin)
    mkdirSync(join(b.dirLocal, 'entretiens'), { recursive: true })
    writeFileSync(join(b.dirLocal, chemin), JSON.stringify(entretien('brouillon du poste A')))
    new JournalSessionsWebDAV(b.dirLocal, b.client.config.baseUrl).ajouter(ID, 'session-A', base.contenu, base.etag!)
    b.serveur.poser(chemin, JSON.stringify(entretien('publication de B')))
    const { contexte } = await preparerContexteNextcloud({ id: 'compte-1', dirLocal: b.dirLocal, client: b.client, identite, verrouNatif: false })
    const copies = contexte.sessions.listerDivergences()
    expect(copies).toHaveLength(1)
    expect(contexte.sessions.lireDivergence(copies[0].chemin)).toEqual(entretien('brouillon du poste A'))
    expect(readFileSync(join(b.dirLocal, chemin), 'utf8')).toBe(JSON.stringify(entretien('publication de B')))
    expect(contexte.sessions.idsRecuperablesLocalement()).toEqual([])
    await contexte.fermer()
  })

  test('une publication manuelle après perte de la réservation ne modifie pas les données en ligne', async () => {
    const b = banc()
    const { contexte } = await preparerContexteNextcloud({ id: 'compte-1', dirLocal: b.dirLocal, client: b.client, identite, verrouNatif: false })
    const chemin = `entretiens/${ID}.json`
    const reservation = `verrous/${ID}.lock.json`
    await contexte.ouvrirEntretienPourEdition(ID)
    writeFileSync(join(b.dirLocal, chemin), JSON.stringify(entretien('saisie non publiée')))
    contexte.sessions.noterSale(ID)
    const autre = JSON.stringify({ ...JSON.parse(b.serveur.contenuDe(reservation)!), sessionId: 'session-B', machineId: 'poste-B' })
    b.serveur.poser(reservation, autre)
    await expect(contexte.publierEntretien(ID)).resolves.toMatchObject({ ok: false })
    expect(b.serveur.contenuDe(chemin)).toBe(JSON.stringify(entretien('serveur')))
    expect(b.serveur.contenuDe(reservation)).toBe(autre)
    expect(contexte.sessions.listerDivergences()).toHaveLength(1)
    await contexte.fermer()
  })

  test('protège une copie journalisée avant le premier tirage complet', async () => {
    const b = banc()
    mkdirSync(join(b.dirLocal, 'entretiens'), { recursive: true })
    mkdirSync(join(b.dirLocal, 'sessions'), { recursive: true })
    writeFileSync(join(b.dirLocal, 'corpus.crp'), JSON.stringify(corpus()), 'utf8')
    writeFileSync(
      join(b.dirLocal, 'entretiens', `${ID}.json`),
      JSON.stringify(entretien('travail local à récupérer')),
      'utf8',
    )
    writeFileSync(
      join(b.dirLocal, 'sessions', '.verrous-natifs.json'),
      JSON.stringify({ [ID]: '2026-01-01T00:00:00.000Z' }),
      'utf8',
    )

    const preparation = await preparerContexteNextcloud({
      id: 'compte-1',
      dirLocal: b.dirLocal,
      client: b.client,
      identite,
      verrouNatif: false,
    })

    const local = JSON.parse(
      readFileSync(join(b.dirLocal, 'entretiens', `${ID}.json`), 'utf8'),
    ) as EntretienFichier
    expect(local.corpsTexte).toMatchObject({
      content: [expect.objectContaining({ text: 'travail local à récupérer' })],
    })
    expect(preparation.contexte.sessions.idsRecuperablesLocalement()).toEqual([ID])

    await preparation.contexte.fermer()
  })
})
