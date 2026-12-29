/**
 *  Tests des TRANSACTIONS DE DÉFINITIONS
 *  contre le serveur WebDAV embarqué : verrou corpus → GET frais → mutation →
 *  PUT If-Match → libération ; suppression sous DOUBLE verrou (ordre canonique
 *  corpus-avant-entretien, publication corpus puis MOVE) ; refus d'un tiers,
 *  divergence 412, hors ligne.
 */

import { describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { CorpusStore } from '../../src/main/corpusStore'
import { ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { TransactionsCorpus } from '../../src/main/distant/transactions'
import { preparerContexteNextcloud } from '../../src/main/distant/contexte'
import type { IdentiteSession } from '../../src/main/distant/sessions'
import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier } from '../../src/shared/format'
import type { ImplementationFetch } from '../../src/main/webdav/client'
import type { Cas } from '../../src/shared/corpus/cas'
import { casModalite, familleCas, corpusFamille, sourceFamille } from '../fixtures/casFamilles'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const IDENTITE_MAX: () => IdentiteSession = () => ({
  userId: 'max',
  machineId: 'portable-max',
  sessionId: 's-MAX',
})
const IDENTITE_OLIVIER: () => IdentiteSession = () => ({
  userId: 'olivier',
  machineId: 'fixe-olivier',
  sessionId: 's-OLI',
})

function corpusInitial(): string {
  const c: CorpusFichier = {
    formatVersion: FORMAT_VERSION,
    nom: 'Trans',
    codebook: {},
    variables: {},
    reglesAnon: {},
    locuteurs: {},
    membership: {
      e1: { titre: 'Entretien un', date: null, lastModified: '2026-01-01T00:00:00Z' },
    },
  }
  return JSON.stringify(c, null, 2)
}

function entretienE1(): string {
  return JSON.stringify({
    formatVersion: FORMAT_VERSION,
    lastModified: '2026-01-01T00:00:00Z',
    corpsTexte: { type: 'doc', content: [{ type: 'paragraph', attrs: { loc: null } }] },
    annotations: [],
    ancres: [],
    participations: [],
    brouillonsAnon: [],
    meta: { valeursGen: {}, audioRef: null },
  })
}

interface Banc {
  serveur: ServeurWebDAVMemoire
  clientMax: ClientWebDAV
  clientOlivier: ClientWebDAV
  miroir: MiroirWebDAV
  store: CorpusStore
  tx: TransactionsCorpus
}

/** Banc standard : serveur amorcé (corpus + entretien e1), miroir tiré une fois,
 *  store en LECTURE SEULE (comme à l'ouverture distante), transactions branchées dessus.
 *  Deux clients : max (nous) et olivier (tiers). */
async function banc(porteeVille?: 'entretien' | 'participation'): Promise<Banc> {
  const serveur = new ServeurWebDAVMemoire({ olivier: 'pass-oli' })
  const corpus: CorpusFichier = JSON.parse(corpusInitial())
  if (porteeVille) {
    corpus.variables.var_ville = {
      id: 'var_ville', lib: 'Ville', portee: porteeVille, priv: false, ordre: 0, vExport: 1,
      modalites: [{ id: 'mod_lyon', lib: 'Lyon', mExport: 1 }],
    }
  }
  serveur.poser('corpus.crp', JSON.stringify(corpus, null, 2))
  serveur.poser('entretiens/e1.json', entretienE1())
  const clientMax = new ClientWebDAV(
    { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
    serveur.fetch,
  )
  const clientOlivier = new ClientWebDAV(
    { baseUrl: serveur.baseUrl, identifiants: { utilisateur: 'olivier', motDePasse: 'pass-oli' } },
    serveur.fetch,
  )
  const miroir = new MiroirWebDAV(clientMax, mkdtempSync(join(tmpdir(), 'sonal-tx-')))
  await miroir.tirer()
  const store = new CorpusStore(miroir.dirLocal)
  store.lectureSeule = true // garde : levée PAR la transaction seulement
  const tx = new TransactionsCorpus(clientMax, miroir, () => store, IDENTITE_MAX)
  return { serveur, clientMax, clientOlivier, miroir, store, tx }
}

function corpusServeur(serveur: ServeurWebDAVMemoire): CorpusFichier {
  return JSON.parse(serveur.contenuDe('corpus.crp')!) as CorpusFichier
}

describe('Refus des documents distants incompatibles', () => {
  it.each([1, 99])('refuse une version native incompatible %i sans modifier le serveur ni installer les documents', async (formatVersion) => {
    const serveur = new ServeurWebDAVMemoire()
    const corpusIncompatible = JSON.parse(corpusInitial()) as CorpusFichier
    corpusIncompatible.formatVersion = formatVersion
    corpusIncompatible.cas = { c1: {
      id: 'c1', nom: 'Existant', memo: 'Mémo', creeLe: '2026-01-01T00:00:00.000Z', modifieLe: '2026-01-01T00:00:00.000Z',
      regles: [
        { type: "locuteur", locuteurId: 'p1', inclureEnqueteurs: false },
        { type: "locuteur", locuteurId: 'p2', inclureEnqueteurs: true },
      ], rattachements: [{ id: 'r1', creeLe: '2026-01-01T00:00:00.000Z', provenance: 'manuel', source: { entretienId: 'e1', repereId: 'p1' } }],
    } }
    corpusIncompatible.recueils = {
      r1: {
        id: 'r1', nom: 'Synthèse', creeLe: '2026-01-01T00:00:00.000Z',
        modifieLe: '2026-01-01T00:00:00.000Z', modeTexte: 'pseudonymise', items: [],
      },
    }
    const entretienIncompatible = JSON.parse(entretienE1()) as EntretienFichier
    entretienIncompatible.formatVersion = formatVersion
    entretienIncompatible.reperesPassages = [{ id: 'p1', from: 1, to: 1 }]
    serveur.poser('corpus.crp', JSON.stringify(corpusIncompatible))
    serveur.poser('entretiens/e1.json', JSON.stringify(entretienIncompatible))
    const client = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      serveur.fetch,
    )
    const miroir = new MiroirWebDAV(client, mkdtempSync(join(tmpdir(), 'sonal-refus-miroir-')))
    const avant = [serveur.contenuDe('corpus.crp'), serveur.contenuDe('entretiens/e1.json')]
    await expect(miroir.tirer()).rejects.toThrow('non supportée')
    expect([serveur.contenuDe('corpus.crp'), serveur.contenuDe('entretiens/e1.json')]).toEqual(avant)
    expect(existsSync(join(miroir.dirLocal, 'corpus.crp'))).toBe(false)
    expect(existsSync(join(miroir.dirLocal, 'entretiens/e1.json'))).toBe(false)
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(serveur.reservationDe('verrous/entretiens/e1.lock.json')).toBeUndefined()
  })
})

describe('Transaction générique', () => {
  it('renomme le projet sans déplacer le miroir ni les entretiens, puis le second poste récupère le nom', async () => {
    const { serveur, clientOlivier, miroir, store, tx } = await banc()
    const second = new MiroirWebDAV(clientOlivier, mkdtempSync(join(tmpdir(), 'sonal-nom-second-')))
    await second.tirer()
    const dossierInitial = miroir.dirLocal
    const entretienAvant = serveur.contenuDe('entretiens/e1.json')
    await tx.executer(() => store.poserNom('  Projet commun  '))
    expect(corpusServeur(serveur).nom).toBe('Projet commun')
    expect(store.lectureSeule).toBe(true)
    expect(miroir.dirLocal).toBe(dossierInitial)
    expect(serveur.contenuDe('entretiens/e1.json')).toBe(entretienAvant)
    expect(new CorpusStore(second.dirLocal).ouvrir().nom).toBe('Trans')
    expect((await second.tirer()).telecharges).toContain('corpus.crp')
    expect(new CorpusStore(second.dirLocal).ouvrir().nom).toBe('Projet commun')
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('un verrou détenu par un tiers refuse le nouveau nom sans modifier le corpus', async () => {
    const { serveur, clientOlivier, miroir, store, tx } = await banc()
    const avant = readFileSync(join(miroir.dirLocal, 'corpus.crp'))
    const verrou = new ProviderPutConditionnel(clientOlivier, IDENTITE_OLIVIER)
    await verrou.acquerir('verrous/corpus.lock.json')
    try {
      await expect(tx.executer(() => store.poserNom('Interdit'))).rejects.toThrow(/olivier/)
      expect(corpusServeur(serveur).nom).toBe('Trans')
      expect(readFileSync(join(miroir.dirLocal, 'corpus.crp'))).toEqual(avant)
    } finally { await verrou.liberer('verrous/corpus.lock.json') }
  })
  it('chemin heureux : mutation locale publiée sur le serveur, verrou libéré, garde restaurée', async () => {
    const { serveur, store, tx } = await banc()
    const r = await tx.executer(() => store.ajouterCategorie('Thèmes à nous', null))
    expect(r.id).toMatch(/^cat/)
    // Le serveur porte la mutation…
    expect(corpusServeur(serveur).codebook[r.id].nom).toBe('Thèmes à nous')
    // …le miroir local aussi (la mutation a écrit le fichier fraîchement lu).
    expect(store.ouvrir().codebook[r.id]).toBeDefined()
    // Le verrou corpus est LIBÉRÉ (un tiers peut prendre son tour).
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    // Et la garde lecture seule est RESTAURÉE après la transaction.
    expect(store.lectureSeule).toBe(true)
  })

  it('deux gestes rapprochés du même poste passent l’un après l’autre', async () => {
    const { serveur, store, tx } = await banc()
    const [a, b, c] = await Promise.all([
      tx.executer(() => store.ajouterCategorie('Premier', null)),
      tx.executer(() => store.ajouterCategorie('Deuxième', null)),
      tx.executer(() => store.ajouterCategorie('Troisième', null)),
    ])
    const codebook = corpusServeur(serveur).codebook
    expect([a, b, c].map((r) => codebook[r.id].nom)).toEqual(['Premier', 'Deuxième', 'Troisième'])
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('refus de verrou : « définitions en cours de modification par olivier »', async () => {
    const { clientOlivier, tx } = await banc()
    const pOlivier = new ProviderPutConditionnel(clientOlivier, IDENTITE_OLIVIER)
    await pOlivier.acquerir('verrous/corpus.lock.json')
    await expect(tx.executer(() => 0)).rejects.toThrow(/olivier/)
  })

  it('GET frais : une publication concurrente AVANT la transaction est absorbée, pas écrasée', async () => {
    const { serveur, store, tx } = await banc()
    // Un collègue publie directement (autre poste) :
    // notre manifeste périmé ne doit PAS servir de base à la mutation.
    const concurrent = JSON.parse(corpusInitial()) as CorpusFichier
    concurrent.nom = 'Version du collègue'
    serveur.poser('corpus.crp', JSON.stringify(concurrent))
    await tx.executer(() => store.ajouterCategorie('À nous', null))
    const final = corpusServeur(serveur)
    expect(final.nom).toBe('Version du collègue') // la version fraîche était la base…
    expect(Object.values(final.codebook).some((c) => c.nom === 'À nous')).toBe(true) // …et notre mutation l'a complétée
  })

  it('divergence 412 : un PUT concurrent juste avant le nôtre → refus NET, jamais d\u2019écrasement', async () => {
    const { serveur, clientOlivier, miroir, store } = await banc()
    // Middleware : au moment où NOTRE PUT corpus.crp part, un collègue pousse sa version —
    // notre garde If-Match ne correspond plus → 412 garanti.
    const clientInstrumente = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'PUT' && String(entree).endsWith('/corpus.crp')) {
          await clientOlivier.putTexte('corpus.crp', corpusInitial())
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const txDivergente = new TransactionsCorpus(clientInstrumente, miroir, () => store, IDENTITE_MAX)
    await expect(txDivergente.executer(() => store.poserNom('Écrasé ?'))).rejects.toThrow(
      /divergence|changé/i,
    )
    // Rien n'a été écrasé côté serveur ; le verrou est reparti.
    expect(corpusServeur(serveur).nom).toBe('Trans')
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('hors ligne : échec réseau à la publication → message clair, verrou libéré, garde restaurée (politique α)', async () => {
    const { serveur, miroir, store } = await banc()
    const clientMort = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'PUT' && String(entree).endsWith('/corpus.crp')) {
          throw new TypeError('fetch failed') // politique α : refus immédiat
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const txHorsLigne = new TransactionsCorpus(clientMort, miroir, () => store, IDENTITE_MAX)
    await expect(txHorsLigne.executer(() => store.poserNom('X'))).rejects.toThrow(/injoignable/)
    expect(store.ouvrir().nom).toBe('Trans')
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(store.lectureSeule).toBe(true)
  })

  it('réconcilie un PUT appliqué dont la réponse réseau a été perdue', async () => {
    const { serveur, miroir, store } = await banc()
    const clientReponsePerdue = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'PUT' && String(entree).endsWith('/corpus.crp')) {
          await serveur.fetch(entree as URL, init)
          throw new TypeError('réponse perdue')
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const txReponsePerdue = new TransactionsCorpus(
      clientReponsePerdue,
      miroir,
      () => store,
      IDENTITE_MAX,
    )

    await expect(txReponsePerdue.executer(() => store.poserNom('Confirmé'))).resolves.toBeDefined()
    expect(corpusServeur(serveur).nom).toBe('Confirmé')
    expect(store.ouvrir().nom).toBe('Confirmé')
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('restaure le miroir si la mutation locale lève avant publication', async () => {
    const { serveur, store, tx } = await banc()
    await expect(tx.executer(() => {
      store.poserNom('Mutation partielle')
      throw new Error('refus métier')
    })).rejects.toThrow('refus métier')

    expect(store.ouvrir().nom).toBe('Trans')
    expect(corpusServeur(serveur).nom).toBe('Trans')
  })
})

describe('Création et import d’entretien — transaction multi-fichiers', () => {
  it('publie l’entretien avant son membership et met le miroir à jour', async () => {
    const { serveur, miroir, store } = await banc()
    const ordre: string[] = []
    const clientEspion = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        const url = String(entree)
        if (init?.method === 'PUT' && url.includes('/entretiens/')) ordre.push('entretien')
        if (init?.method === 'PUT' && url.endsWith('/corpus.crp')) ordre.push('corpus')
        return serveur.fetch(entree as URL, init)
      },
    )
    const tx = new TransactionsCorpus(clientEspion, miroir, () => store, IDENTITE_MAX)

    const resultat = await tx.creerEntretienVide('Nouvel entretien')

    expect(ordre).toEqual(['entretien', 'corpus'])
    expect(corpusServeur(serveur).membership[resultat.id]).toBeDefined()
    expect(serveur.contenuDe(`entretiens/${resultat.id}.json`)).toBeDefined()
    expect(store.lireEntretien(resultat.id).ok).toBe(true)
    expect(miroir.etagDistant(`entretiens/${resultat.id}.json`)).not.toBeNull()
  })

  it('publie aussi le fichier d’un entretien importé', async () => {
    const { serveur, tx } = await banc()
    const fichier = JSON.parse(entretienE1()) as EntretienFichier
    const { formatVersion: _formatVersion, lastModified: _lastModified, ...payload } = fichier
    payload.corpsTexte = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Importé' }] }],
    }

    const resultat = await tx.importerEntretien('Entretien importé', payload)

    expect(corpusServeur(serveur).membership[resultat.id]?.titre).toBe('Entretien importé')
    expect(serveur.contenuDe(`entretiens/${resultat.id}.json`)).toContain('Importé')
  })

  it('un import ne peut introduire que les thèmes et valeurs couverts par son accord', async () => {
    const { serveur, clientMax, tx } = await banc()
    const { formatVersion, lastModified, ...payload } = JSON.parse(entretienE1()) as EntretienFichier
    const theme = { id: 'accueil', nom: 'Accueil', parent: null, ordre: 1, actif: true, codeExport: 'A' }
    const variable = { id: 'v', portee: 'entretien' as const, lib: 'Ville', priv: false, ordre: 0, vExport: 1,
      modalites: [{ id: 'lyon', lib: 'Lyon', mExport: 1 }] }
    payload.annotations = [{ id: 'a', type: 'codage', code: 'accueil', from: 1, to: 2, auteur: 'test' }]
    payload.meta.valeursGen.v = 'lyon'
    const put = vi.spyOn(clientMax, 'putTexte')
    await expect(tx.importerEntretien('Import', payload)).rejects.toThrow(/thème supprimé/)
    await expect(tx.importerEntretien('Import', payload, [theme])).rejects.toThrow(/variable supprimée/)
    expect(put.mock.calls.filter(([chemin]) => !chemin.startsWith('verrous/'))).toHaveLength(0)
    const { id } = await tx.importerEntretien('Import', payload, [theme], [variable])
    expect(corpusServeur(serveur).variables.v).toEqual(variable)
    expect(corpusServeur(serveur).codebook.accueil).toEqual(theme)
    expect(JSON.parse(serveur.contenuDe(`entretiens/${id}.json`)!)).toMatchObject(payload)
  })

  it('les imports publient leurs identités sans réunir les homonymes et sans nommage supplémentaire', async () => {
    const { serveur, tx, store } = await banc()
    const { formatVersion: _v, lastModified: _d, ...payload } = JSON.parse(entretienE1()) as EntretienFichier
    payload.participations = [1, 2].map((index) => ({ id: `p${index}`, index, nom: 'Alex importé', locuteurRef: null, valeursLoc: {} }))
    const ids: string[] = []
    for (const titre of ['Premier import', 'Second import']) {
      const r = await tx.importerEntretien(titre, payload)
      const data = JSON.parse(serveur.contenuDe(`entretiens/${r.id}.json`)!) as EntretienFichier
      for (const p of data.participations) {
        expect(corpusServeur(serveur).locuteurs[p.locuteurRef!]).toEqual({ id: p.locuteurRef, nom: p.nom })
        ids.push(p.locuteurRef!)
      }
      expect(store.lireEntretien(r.id)).toEqual({ ok: true, data })
    }
    expect(new Set(ids).size).toBe(4)
    expect(store.locuteursInventaire().aVerifier).toEqual([])
  })

  it('récupère une réponse perdue après la création exclusive de l’entretien', async () => {
    const { serveur, miroir, store } = await banc()
    let reponsePerdue = false
    const clientReponsePerdue = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        const url = String(entree)
        if (!reponsePerdue && init?.method === 'PUT' && url.includes('/entretiens/')) {
          reponsePerdue = true
          await serveur.fetch(entree as URL, init)
          throw new TypeError('réponse perdue')
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const tx = new TransactionsCorpus(clientReponsePerdue, miroir, () => store, IDENTITE_MAX)

    const resultat = await tx.creerEntretienVide('Réponse perdue')

    expect(corpusServeur(serveur).membership[resultat.id]).toBeDefined()
    expect(serveur.contenuDe(`entretiens/${resultat.id}.json`)).toBeDefined()
  })

  it('retire l’entretien créé si la publication du membership échoue certainement', async () => {
    const { serveur, miroir, store } = await banc()
    const clientPanne = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'PUT' && String(entree).endsWith('/corpus.crp')) {
          return new Response('panne', { status: 503 })
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const tx = new TransactionsCorpus(clientPanne, miroir, () => store, IDENTITE_MAX)

    await expect(tx.creerEntretienVide('Échec corpus')).rejects.toThrow(/erreur|réessayez/i)

    const fichiers = (await clientPanne.propfind('entretiens'))
      .filter((entree) => !entree.dossier)
      .map((entree) => entree.chemin)
    expect(fichiers).toEqual(['e1.json'])
    expect(Object.keys(corpusServeur(serveur).membership)).toEqual(['e1'])
  })
})

describe('Commandes de cas distantes', () => {
  it('valide le lot sur le corpus frais, refuse tout le lot puis le publie et le rejoue sans toucher aux sources', async () => {
    const { serveur, tx, store } = await banc()
    const date = '2026-01-01T00:00:00.000Z'
    const nouveaux: Cas[] = ['c1', 'c2'].map((id) => ({
      id, nom: id, memo: '', creeLe: date, modifieLe: date,
      regles: [{ type: 'entretiens', entretienIds: [id === 'c1' ? 'e1' : 'absent'] }], rattachements: [],
    }))
    const sourceAvant = serveur.contenuDe('entretiens/e1.json')
    const avant = serveur.contenuDe('corpus.crp')
    await expect(tx.executer(() => store.casCommander({ type: 'creer-lot', cas: nouveaux }))).rejects.toThrow(/partie du corpus/)
    expect(serveur.contenuDe('corpus.crp')).toBe(avant)
    const frais = corpusServeur(serveur)
    frais.nom = 'Modification extérieure'
    serveur.poser('corpus.crp', JSON.stringify(frais))
    nouveaux[1].regles = [{ type: 'entretiens', entretienIds: ['e1'] }]
    await tx.executer(() => store.casCommander({ type: 'creer-lot', cas: nouveaux }))
    await tx.executer(() => store.casCommander({ type: 'creer-lot', cas: nouveaux }))
    expect(corpusServeur(serveur).cas).toEqual({ c1: nouveaux[0], c2: nouveaux[1] })
    expect(corpusServeur(serveur).nom).toBe('Modification extérieure')
    expect(serveur.contenuDe('entretiens/e1.json')).toBe(sourceAvant)
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('publie et rejoue un cas manuel vide sans modifier les entretiens', async () => {
    const { serveur, tx, store } = await banc()
    const entretienAvant = serveur.contenuDe('entretiens/e1.json')
    const cas = {
      id: 'cas-vide', nom: 'Dossier à préparer', memo: 'Préparation.',
      creeLe: '2026-01-01T00:00:00.000Z', modifieLe: '2026-01-01T00:00:00.000Z',
      regles: [], rattachements: [],
    }
    await tx.executer(() => store.casCommander({ type: 'creer', cas }))
    await tx.executer(() => store.casCommander({ type: 'creer', cas }))
    expect(corpusServeur(serveur).cas).toEqual({ 'cas-vide': cas })
    expect(store.ouvrir().cas).toEqual({ 'cas-vide': cas })
    expect(serveur.contenuDe('entretiens/e1.json')).toBe(entretienAvant)
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('vérifie le repère serveur puis publie la commande corpus ciblée', async () => {
    const { serveur, tx, store } = await banc()
    const source = JSON.parse(serveur.contenuDe('entretiens/e1.json')!) as EntretienFichier
    source.reperesPassages = [{ id: 'p1', from: 1, to: 1 }]
    serveur.poser('entretiens/e1.json', JSON.stringify(source, null, 2))

    await tx.verifierReferencesPassagesPubliees([{ entretienId: 'e1', repereId: 'p1' }])
    await tx.executer(() => store.casCommander({
      type: 'creer',
      cas: {
        id: 'cas-1',
        nom: 'Cas manuel',
        memo: '',
        creeLe: '2026-01-01T00:00:00.000Z',
        modifieLe: '2026-01-01T00:00:00.000Z',
        regles: [],
        rattachements: [{
          id: 'r1',
          source: { entretienId: 'e1', repereId: 'p1' },
          provenance: 'manuel',
          creeLe: '2026-01-01T00:00:00.000Z',
        }],
      },
    }))

    expect(corpusServeur(serveur).cas?.['cas-1'].rattachements).toHaveLength(1)
    expect(store.reperePassageExiste('e1', 'p1')).toBe(true)
  })

  it('refuse un repère absent du serveur avant toute commande corpus', async () => {
    const { serveur, tx } = await banc()
    await expect(tx.verifierReferencesPassagesPubliees([
      { entretienId: 'e1', repereId: 'absent' },
    ])).rejects.toThrow(/n'a pas été publié/)
    expect(corpusServeur(serveur).cas).toBeUndefined()
  })
})

describe('Réconciliation des fichiers orphelins', () => {
  it('ne réserve pas le catalogue et ne crée pas de corbeille pour un inventaire propre', async () => {
    const { tx, clientMax } = await banc()
    const publier = vi.spyOn(clientMax, 'putTexte')
    const creer = vi.spyOn(clientMax, 'creerDossier')
    expect(await tx.reconcilierFichiersOrphelins()).toEqual([])
    expect(publier).not.toHaveBeenCalled()
    expect(creer).not.toHaveBeenCalled()
  })

  it('une suppression engagée pendant le téléchargement reste visible, sans archivage concurrent', async () => {
    const { tx, serveur, clientMax, store } = await banc()
    const corpus = corpusServeur(serveur)
    corpus.reglesAnon.ville = { id: 'ville', entite: ['Valmont'], pseudos: ['Ville A'] }
    corpus.suppressionAnon = { regleId: 'ville', operationId: 'suppression-anon-essai' }
    serveur.poser('corpus.crp', JSON.stringify(corpus))
    serveur.poser('entretiens/e2.json', entretienE1())
    const publier = vi.spyOn(clientMax, 'putTexte')
    expect(await tx.reconcilierFichiersOrphelins()).toEqual([])
    expect(store.ouvrir().suppressionAnon).toEqual(corpus.suppressionAnon)
    expect(publier).not.toHaveBeenCalled()
    expect(serveur.contenuDe('entretiens/e2.json')).toBe(entretienE1())
  })

  it('relit sous réservation un candidat inscrit au catalogue après le premier inventaire', async () => {
    const { tx, serveur, clientMax, store } = await banc()
    serveur.poser('entretiens/e2.json', entretienE1())
    const lister = clientMax.propfind.bind(clientMax)
    const listes = vi.spyOn(clientMax, 'propfind').mockImplementationOnce(async chemin => {
      const resultat = await lister(chemin)
      const corpus = corpusServeur(serveur)
      corpus.membership.e2 = { ...corpus.membership.e1, titre: 'Nouveau' }
      serveur.poser('corpus.crp', JSON.stringify(corpus))
      return resultat
    })
    const deplacer = vi.spyOn(clientMax, 'deplacer')
    expect(await tx.reconcilierFichiersOrphelins()).toEqual([])
    expect(listes.mock.calls.filter(([d]) => d === 'entretiens')).toHaveLength(2)
    expect(deplacer).not.toHaveBeenCalled()
    expect(store.ouvrir().membership.e2.titre).toBe('Nouveau')
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('un inventaire incomplet reporte l’archivage, une panne n’autorise aucun déplacement', async () => {
    const { tx, serveur, clientMax } = await banc()
    serveur.poser('entretiens/e2.json', entretienE1())
    vi.spyOn(clientMax, 'propfind').mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('accès refusé'))
    expect(await tx.reconcilierFichiersOrphelins()).toEqual([])
    await expect(tx.reconcilierFichiersOrphelins()).rejects.toThrow('accès refusé')
    expect(serveur.contenuDe('entretiens/e2.json')).toBe(entretienE1())
    expect(await tx.reconcilierFichiersOrphelins()).toEqual(['e2'])
  })

  it('un catalogue disparu après l’inventaire ne permet pas de déplacer une source', async () => {
    const { tx, serveur, clientMax } = await banc()
    serveur.poser('entretiens/e2.json', entretienE1())
    const lister = clientMax.propfind.bind(clientMax)
    vi.spyOn(clientMax, 'propfind').mockImplementationOnce(async chemin => {
      const resultat = await lister(chemin)
      await clientMax.supprimer('corpus.crp')
      return resultat
    })
    expect(await tx.reconcilierFichiersOrphelins()).toEqual([])
    expect(serveur.contenuDe('entretiens/e2.json')).toBe(entretienE1())
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('un suivi de publication illisible interdit de reprendre la réservation du catalogue', async () => {
    const { miroir, tx } = await banc()
    expect(tx.aucuneOperationDefinitionsEnSuspens()).toBe(true)
    writeFileSync(join(miroir.dirLocal, '.publication-pseudos-webdav.json'), '{')
    expect(tx.aucuneOperationDefinitionsEnSuspens()).toBe(false)
    expect(() => tx.exigerPublicationDisponible()).toThrow(/illisible/)
  })

  it.each([true, false])('déplacement interrompu, accepté : %s ; ne déplace la copie locale qu’après confirmation', async accepte => {
    const { serveur, clientMax, miroir, store } = await banc()
    const tx = new TransactionsCorpus(clientMax, miroir, () => store, IDENTITE_MAX, { verrouNatif: true })
    const chemin = 'entretiens/orphelin.json'
    serveur.poser(chemin, entretienE1())
    serveur.poser('corbeille/orphelin.json', 'archive précédente')
    writeFileSync(join(miroir.dirLocal, chemin), 'copie locale')
    const deplacer = clientMax.deplacer.bind(clientMax)
    const envois = vi.spyOn(clientMax, 'deplacer').mockImplementation(async (source, destination) => {
      if (accepte) await deplacer(source, destination)
      throw new TypeError('Connexion interrompue')
    })
    expect(await tx.reconcilierFichiersOrphelins()).toEqual(accepte ? ['orphelin'] : [])
    expect(envois).toHaveBeenCalledTimes(1)
    const destination = envois.mock.calls[0][1]
    expect(destination).toMatch(/^corbeille\/orphelin\.copie-/)
    expect(serveur.contenuDe('corbeille/orphelin.json')).toBe('archive précédente')
    expect(serveur.contenuDe(accepte ? destination : chemin)).toBe(entretienE1())
    expect(serveur.verrouNatifDe(accepte ? destination : chemin)).toBeUndefined()
    expect(existsSync(join(miroir.dirLocal, chemin))).toBe(!accepte)
    const local = accepte ? destination.replace('corbeille/', 'corbeille-miroir/entretiens/') : chemin
    expect(readFileSync(join(miroir.dirLocal, local), 'utf8')).toBe('copie locale')
  })

  it('archive sous verrou un entretien absent du membership', async () => {
    const { serveur, tx } = await banc()
    serveur.poser('entretiens/orphelin.json', entretienE1())

    await expect(tx.reconcilierFichiersOrphelins()).resolves.toEqual(['orphelin'])

    expect(serveur.contenuDe('entretiens/orphelin.json')).toBeUndefined()
    expect(serveur.contenuDe('corbeille/orphelin.json')).toBeDefined()
    expect(serveur.contenuDe('entretiens/e1.json')).toBeDefined()
  })

  it('avec les réservations natives, le fichier archivé n’en garde aucune', async () => {
    const { serveur, clientMax, miroir, store } = await banc()
    const tx = new TransactionsCorpus(clientMax, miroir, () => store, IDENTITE_MAX, { verrouNatif: true })
    serveur.poser('entretiens/orphelin.json', entretienE1())

    await expect(tx.reconcilierFichiersOrphelins()).resolves.toEqual(['orphelin'])

    expect(serveur.contenuDe('corbeille/orphelin.json')).toBeDefined()
    expect(serveur.verrouNatifDe('corbeille/orphelin.json')).toBeUndefined()
  })
})

describe('Suppression d\u2019entretien — double verrou', () => {
  it('chemin heureux : membership publié D\u2019ABORD, MOVE serveur ENSUITE, les deux verrous libérés', async () => {
    const { serveur, tx, store } = await banc()
    await tx.supprimerEntretien('e1')
    const c = corpusServeur(serveur)
    expect(c.membership.e1).toBeUndefined()
    // Le fichier entretien a quitté entretiens/ pour corbeille/ (atomique MOVE).
    expect(serveur.contenuDe('entretiens/e1.json')).toBeUndefined()
    expect(serveur.contenuDe('corbeille/e1.json')).toBeDefined()
    // Les DEUX verrous sont libérés (ordre inverse : entretien puis corpus).
    // Celui de l'entretien supprimé n'a plus d'usage : son fichier disparaît aussi.
    expect(serveur.contenuDe('verrous/e1.lock.json')).toBeUndefined()
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    // Localement, le store a retiré le membership (fichiers en corbeille du miroir).
    expect(store.ouvrir().membership.e1).toBeUndefined()
  })

  it('avec les réservations natives, l’entretien mis à la corbeille n’en garde aucune', async () => {
    const { serveur, clientMax, miroir, store } = await banc()
    const tx = new TransactionsCorpus(clientMax, miroir, () => store, IDENTITE_MAX, { verrouNatif: true })
    await tx.supprimerEntretien('e1')
    expect(serveur.contenuDe('corbeille/e1.json')).toBeDefined()
    expect(serveur.verrouNatifDe('corbeille/e1.json')).toBeUndefined()
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('retire atomiquement les rattachements confirmés et conserve les recueils', async () => {
    const { serveur, miroir, tx, store } = await banc()
    const courant = corpusServeur(serveur)
    courant.cas = {
      'cas-1': {
        id: 'cas-1',
        nom: 'Marie',
        memo: '',
        creeLe: '2026-01-01T00:00:00.000Z',
        modifieLe: '2026-01-01T00:00:00.000Z',
        regles: [{ type: "locuteur", locuteurId: 'personne-1', inclureEnqueteurs: false }],
        rattachements: [{
          id: 'r1',
          source: { entretienId: 'e1', repereId: 'p1' },
          provenance: 'manuel',
          creeLe: '2026-01-01T00:00:00.000Z',
        }],
      },
    }
    courant.recueils = {
      'recueil-1': {
        id: 'recueil-1',
        nom: 'Synthèse',
        creeLe: '2026-01-01T00:00:00.000Z',
        modifieLe: '2026-01-01T00:00:00.000Z',
        modeTexte: 'pseudonymise',
        items: [{
          id: 'i1',
          type: 'passage',
          source: { entretienId: 'e1', repereId: 'p1' },
          commentaireEditorial: '',
        }],
      },
    }
    serveur.poser('corpus.crp', JSON.stringify(courant, null, 2))
    await miroir.tirer()
    const impact = store.analyserSuppressionEntretien('e1')

    await tx.supprimerEntretien('e1', impact)

    const publie = corpusServeur(serveur)
    expect(publie.membership.e1).toBeUndefined()
    expect(publie.cas?.['cas-1'].rattachements).toEqual([])
    expect(publie.cas?.['cas-1'].regles).toHaveLength(1)
    expect(publie.recueils?.['recueil-1'].items).toHaveLength(1)
    expect(serveur.contenuDe('entretiens/e1.json')).toBeUndefined()
    expect(serveur.contenuDe('corbeille/e1.json')).toBeDefined()
  })

  it('refuse un aperçu périmé avant le PUT corpus et le MOVE', async () => {
    const { serveur, tx, store } = await banc()
    const impact = store.analyserSuppressionEntretien('e1')
    const concurrent = corpusServeur(serveur)
    concurrent.cas = {
      'cas-concurrent': {
        id: 'cas-concurrent',
        nom: 'Ajout concurrent',
        memo: '',
        creeLe: '2026-01-01T00:00:00.000Z',
        modifieLe: '2026-01-01T00:00:00.000Z',
        regles: [],
        rattachements: [{
          id: 'r1',
          source: { entretienId: 'e1', repereId: 'p1' },
          provenance: 'manuel',
          creeLe: '2026-01-01T00:00:00.000Z',
        }],
      },
    }
    serveur.poser('corpus.crp', JSON.stringify(concurrent, null, 2))

    await expect(tx.supprimerEntretien('e1', impact)).rejects.toThrow(/ont changé/)

    expect(corpusServeur(serveur).membership.e1).toBeDefined()
    expect(corpusServeur(serveur).cas?.['cas-concurrent'].rattachements).toHaveLength(1)
    expect(serveur.contenuDe('entretiens/e1.json')).toBeDefined()
    expect(serveur.contenuDe('corbeille/e1.json')).toBeUndefined()
    expect(store.ouvrir().membership.e1).toBeDefined()
  })

  it('MOVE appliqué puis réponse perdue : confirme source et destination', async () => {
    const { serveur, miroir, store } = await banc()
    const clientReponsePerdue = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'MOVE' && String(entree).endsWith('/entretiens/e1.json')) {
          await serveur.fetch(entree as URL, init)
          throw new TypeError('réponse perdue')
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const txReponsePerdue = new TransactionsCorpus(
      clientReponsePerdue,
      miroir,
      () => store,
      IDENTITE_MAX,
    )

    await expect(txReponsePerdue.supprimerEntretien('e1')).resolves.toBeDefined()
    expect(corpusServeur(serveur).membership.e1).toBeUndefined()
    expect(serveur.contenuDe('entretiens/e1.json')).toBeUndefined()
    expect(serveur.contenuDe('corbeille/e1.json')).toBeDefined()
  })

  it('refus : l\u2019entretien est verrouillé par olivier → suppression impossible, corpus intact, corpus lock rendu', async () => {
    const { serveur, clientOlivier, tx } = await banc()
    const pOlivier = new ProviderPutConditionnel(clientOlivier, IDENTITE_OLIVIER)
    await pOlivier.acquerir('verrous/e1.lock.json')
    await expect(tx.supprimerEntretien('e1')).rejects.toThrow(/olivier/)
    // Le membership n'a PAS bougé ; notre verrou corpus a été rendu ;
    // le verrou d'olivier est INTACT (on ne force jamais pour supprimer).
    expect(corpusServeur(serveur).membership.e1).toBeDefined()
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(await pOlivier.etat('verrous/e1.lock.json')).not.toBeNull()
  })

  it('échec de publication : restaure membership, entretien, sauvegarde et PNG locaux', async () => {
    const { serveur, miroir, store } = await banc()
    writeFileSync(join(miroir.dirLocal, 'entretiens', 'e1.json.bak1'), 'bak', 'utf8')
    mkdirSync(join(miroir.dirLocal, 'png'), { recursive: true })
    writeFileSync(join(miroir.dirLocal, 'png', 'e1.png'), 'png', 'utf8')
    const clientPanne = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'PUT' && String(entree).endsWith('/corpus.crp')) {
          return new Response('panne', { status: 503 })
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const txPanne = new TransactionsCorpus(clientPanne, miroir, () => store, IDENTITE_MAX)

    await expect(txPanne.supprimerEntretien('e1')).rejects.toThrow(/erreur|réessayez/i)
    expect(store.ouvrir().membership.e1).toBeDefined()
    expect(existsSync(join(miroir.dirLocal, 'entretiens', 'e1.json'))).toBe(true)
    expect(readFileSync(join(miroir.dirLocal, 'entretiens', 'e1.json.bak1'), 'utf8')).toBe('bak')
    expect(readFileSync(join(miroir.dirLocal, 'png', 'e1.png'), 'utf8')).toBe('png')
    expect(corpusServeur(serveur).membership.e1).toBeDefined()
  })

  it('l\u2019ordre canonique tient : le verrou CORPUS est pris avant le verrou ENTRETIEN)', async () => {
    const { serveur, miroir, store } = await banc()
    const ordre: string[] = []
    // Espion : note l'ordre réel des acquisitions de verrou par NOTRE session.
    const fetchEspion: ImplementationFetch = async (entree, init) => {
      if (
        init?.method === 'PUT' &&
        String(entree).endsWith('.lock.json') &&
        typeof init.body === 'string' &&
        init.body.includes('"s-MAX"')
      ) {
        ordre.push(String(entree).includes('corpus.lock.json') ? 'corpus' : 'entretien')
      }
      return serveur.fetch(entree, init)
    }
    const clientEspion = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      fetchEspion,
    )
    const txEspion = new TransactionsCorpus(clientEspion, miroir, () => store, IDENTITE_MAX)
    await txEspion.supprimerEntretien('e1')
    expect(ordre).toEqual(['corpus', 'entretien'])
  })
})

/* ── Lot de valeurs — un verrou court PAR ENTRETIEN */

import { ErreurHttp } from '../../src/main/webdav/client'
import { poserValeurLotLocal, appliquerRegleLotLocal } from '../../src/main/distant/transactions'
import type { CibleRegleAnon } from '../../src/shared/format'
import { empreinteAnon } from '../../src/shared/entretien/anon/classification'
import type { ItemLotValeur } from '../../src/shared/format'

/** Deux items de lot : UNE valeur « Ville = Lyon » pour e1 et e2. */
function lotDeux(): ItemLotValeur[] {
  return [
    { entretienId: 'e1', cible: { type: 'entretien' }, idVar: 'var_ville', idMod: 'mod_lyon' },
    { entretienId: 'e2', cible: { type: 'entretien' }, idVar: 'var_ville', idMod: 'mod_lyon' },
  ]
}

describe('Lot de valeurs — distant (verrou court par entretien)', () => {
  it('une variable absente du catalogue ne peut pas être introduite par un lot court', async () => {
    const { serveur, tx, clientMax } = await banc()
    const publier = vi.spyOn(clientMax, 'putTexte')
    expect(await tx.poserValeurLot([lotDeux()[0]])).toEqual({
      succes: [], echecs: [{ id: 'e1', raison: expect.stringContaining('variable supprimée') }],
    })
    expect(publier.mock.calls.some(([chemin]) => chemin.startsWith('entretiens/'))).toBe(false)
    expect(serveur.contenuDe('entretiens/e1.json')).toBe(entretienE1())
    expect(serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()
  })

  it('lot de 2 libres → 2 succès, fichiers serveur ET miroir à jour, verrous libérés', async () => {
    const { serveur, miroir, tx } = await banc('entretien')
    serveur.poser('entretiens/e2.json', entretienE1())
    await miroir.tirer() // le second entretien rejoint le miroir

    const r = await tx.poserValeurLot(lotDeux())
    expect(r.succes.sort()).toEqual(['e1', 'e2'])
    expect(r.echecs).toEqual([])

    for (const id of ['e1', 'e2']) {
      // Le SERVEUR porte la valeur…
      const cote = JSON.parse(serveur.contenuDe(`entretiens/${id}.json`)!) as {
        meta: { valeursGen: Record<string, string> }
      }
      expect(cote.meta.valeursGen.var_ville).toBe('mod_lyon')
      // …et le MIROIR AUSSI (écriture through → prochain pull no-op).
      const local = JSON.parse(
        readFileSync(join(miroir.dirLocal, `entretiens/${id}.json`), 'utf8'),
      ) as { meta: { valeursGen: Record<string, string> } }
      expect(local.meta.valeursGen.var_ville).toBe('mod_lyon')
      // Le verrou court est LIBÉRÉ (un tiers peut prendre son tour).
      expect(serveur.reservationDe(`verrous/${id}.lock.json`)).toBeUndefined()
    }
  })

  it('lot à UN item de portée LOCUTEUR → serveur ET miroir à jour', async () => {
    const { serveur, miroir, tx } = await banc('participation')
    // Un entretien AVEC un locuteur, posé sur le serveur APRÈS le tirage du miroir :
    // le GET frais post-verrou fait foi — la valeur partira du contenu SERVEUR,
    // pas de la copie miroir périmée.
    const avecLoc = JSON.parse(entretienE1()) as EntretienFichier
    avecLoc.participations.push({ id: 'local-marie', index: 0, nom: 'Marie', locuteurRef: null, valeursLoc: {} })
    serveur.poser('entretiens/e1.json', JSON.stringify(avecLoc))

    const r = await tx.poserValeurLot([
      {
        entretienId: 'e1',
        cible: { type: 'participation', participationId: 'local-marie' },
        idVar: 'var_ville',
        idMod: 'mod_lyon',
      },
    ])
    expect(r.succes).toEqual(['e1'])
    expect(r.echecs).toEqual([])

    // La valeur est chez son PROPRIÉTAIRE (valeursLoc du locuteur), jamais dans valeursGen ;
    // serveur ET miroir à jour ; verrou libéré.
    const attendu = (json: string) => {
      const e = JSON.parse(json) as {
        meta: { valeursGen: Record<string, string> }
        participations: { index: number; valeursLoc: Record<string, string> }[]
      }
      expect(e.participations[0].valeursLoc.var_ville).toBe('mod_lyon')
      expect(e.meta.valeursGen.var_ville).toBeUndefined()
    }
    attendu(serveur.contenuDe('entretiens/e1.json')!)
    attendu(readFileSync(join(miroir.dirLocal, 'entretiens/e1.json'), 'utf8'))
    expect(serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()
  })

  it.each([false, true])('une cible disparue ne laisse aucun lot partiel, avec session=%s', async (session) => {
    const { serveur, clientMax, miroir, store, tx } = await banc('participation')
    const data = JSON.parse(entretienE1()) as EntretienFichier
    data.participations = [
      { id: 'autre', index: 7, nom: 'Marie', locuteurRef: null, valeursLoc: {} },
      { id: '7', index: 11, nom: 'Marie', locuteurRef: null, valeursLoc: {} },
    ]
    serveur.poser('entretiens/e1.json', JSON.stringify(data))
    if (session) await miroir.tirer()
    const sales: string[] = []
    const transactions = session ? new TransactionsCorpus(clientMax, miroir, () => store, IDENTITE_MAX, {
      getSessions: () => ({ idsTenus: () => ['e1'], noterSale: (id) => sales.push(id) }),
    }) : tx
    const avantServeur = serveur.contenuDe('entretiens/e1.json')!
    const fichier = join(miroir.dirLocal, 'entretiens/e1.json')
    const avantLocal = readFileSync(fichier, 'utf8')
    const item: ItemLotValeur = { entretienId: 'e1', cible: { type: 'participation', participationId: '7' },
      idVar: 'var_ville', idMod: 'mod_lyon' }
    const echec = await transactions.poserValeurLot([item, { ...item, cible: { type: 'participation', participationId: 'disparue' } }])
    expect(echec.succes).toEqual([])
    expect(echec.echecs).toHaveLength(1)
    expect(readFileSync(fichier, 'utf8')).toBe(avantLocal)
    expect(serveur.contenuDe('entretiens/e1.json')).toBe(avantServeur)
    expect(sales).toEqual([])
    expect(serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()

    expect(await transactions.poserValeurLot([item])).toEqual({ succes: ['e1'], echecs: [] })
    const apres = JSON.parse(readFileSync(fichier, 'utf8')) as EntretienFichier
    expect(apres.participations.map((p) => p.id)).toEqual(['autre', '7'])
    expect(apres.participations[0]).toEqual(data.participations[0])
    expect(apres.participations[1].valeursLoc.var_ville).toBe('mod_lyon')
    if (session) {
      expect(sales).toEqual(['e1'])
      expect(serveur.contenuDe('entretiens/e1.json')).toBe(avantServeur)
    } else expect(JSON.parse(serveur.contenuDe('entretiens/e1.json')!).participations).toEqual(apres.participations)
    expect(serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()
  })

  it('un entretien tenu par autrui → échec NOMINATIF, l\u2019autre réussit quand même', async () => {
    const { serveur, clientOlivier, miroir, tx } = await banc('entretien')
    serveur.poser('entretiens/e2.json', entretienE1())
    await miroir.tirer()
    const pOlivier = new ProviderPutConditionnel(clientOlivier, IDENTITE_OLIVIER)
    await pOlivier.acquerir('verrous/e1.lock.json')

    const r = await tx.poserValeurLot(lotDeux())
    expect(r.succes).toEqual(['e2']) // l'échec ne bloque PAS le reste du lot
    expect(r.echecs).toHaveLength(1)
    expect(r.echecs[0].id).toBe('e1')
    expect(r.echecs[0].raison).toContain('olivier')

    // e2 est modifié côté serveur ; e1 est INTACT ; le verrou d'olivier tient.
    const e2 = JSON.parse(serveur.contenuDe('entretiens/e2.json')!) as {
      meta: { valeursGen: Record<string, string> }
    }
    expect(e2.meta.valeursGen.var_ville).toBe('mod_lyon')
    const e1 = JSON.parse(serveur.contenuDe('entretiens/e1.json')!) as {
      meta: { valeursGen: Record<string, string> }
    }
    expect(e1.meta.valeursGen.var_ville).toBeUndefined()
    expect(await pOlivier.etat('verrous/e1.lock.json')).not.toBeNull()
  })

  it('divergence 412 → échec « divergence », miroir NON modifié pour cet item, verrou libéré', async () => {
    const { serveur, clientMax, miroir, tx } = await banc('entretien')
    // Simulation déterministe :
    // notre PUT ENTRETIEN échoue en 412 (le serveur a changé sous nos pieds —
    // contournement du verrou). Les autres PUT (verrous…) passent normalement.
    const reel = clientMax.putTexte.bind(clientMax)
    clientMax.putTexte = async (chemin, contenu, options) => {
      if (chemin === 'entretiens/e1.json') throw new ErreurHttp(412, 'simulation divergence')
      return reel(chemin, contenu, options)
    }
    const miroirAvant = readFileSync(join(miroir.dirLocal, 'entretiens/e1.json'), 'utf8')

    const r = await tx.poserValeurLot([
      { entretienId: 'e1', cible: { type: 'entretien' }, idVar: 'var_ville', idMod: 'mod_lyon' },
    ])
    expect(r.succes).toEqual([])
    expect(r.echecs).toHaveLength(1)
    expect(r.echecs[0].raison).toMatch(/divergence/i)
    // Rien n'a été écrasé côté serveur ;
    // le MIROIR n'a pas bougé (il n'est écrit qu'après un PUT réussi) ;
    // le verrou est reparti (finally).
    const e1 = JSON.parse(serveur.contenuDe('entretiens/e1.json')!) as {
      meta: { valeursGen: Record<string, string> }
    }
    expect(e1.meta.valeursGen.var_ville).toBeUndefined()
    expect(readFileSync(join(miroir.dirLocal, 'entretiens/e1.json'), 'utf8')).toBe(miroirAvant)
    expect(serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()
  })

  it('réponse perdue après un PUT de valeur : réconcilie serveur et miroir', async () => {
    const { serveur, miroir, store } = await banc('entretien')
    const clientReponsePerdue = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'PUT' && String(entree).endsWith('/entretiens/e1.json')) {
          await serveur.fetch(entree as URL, init)
          throw new TypeError('réponse perdue')
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const txReponsePerdue = new TransactionsCorpus(
      clientReponsePerdue,
      miroir,
      () => store,
      IDENTITE_MAX,
    )

    const r = await txReponsePerdue.poserValeurLot([
      { entretienId: 'e1', cible: { type: 'entretien' }, idVar: 'var_ville', idMod: 'mod_lyon' },
    ])
    expect(r).toEqual({ succes: ['e1'], echecs: [] })
    const serveurJson = JSON.parse(serveur.contenuDe('entretiens/e1.json')!)
    const miroirJson = JSON.parse(readFileSync(join(miroir.dirLocal, 'entretiens/e1.json'), 'utf8'))
    expect(serveurJson.meta.valeursGen.var_ville).toBe('mod_lyon')
    expect(miroirJson.meta.valeursGen.var_ville).toBe('mod_lyon')
  })

  it('session à nous (défense en profondeur) : chemin store + noterSale, pas de verrou parallèle', async () => {
    const { serveur, clientMax, miroir, store, tx } = await banc('entretien')
    const tenus: string[] = []
    const sales: string[] = []
    const txSessions = new TransactionsCorpus(clientMax, miroir, () => store, IDENTITE_MAX, {
      getSessions: () => ({
        idsTenus: () => tenus,
        noterSale: (id) => sales.push(id),
      }),
    })
    void tx // la banc standard n'a pas de getSessions : on n'utilise qu'elle pour l'infra
    tenus.push('e1') // comme si l'entretien était OUVERT CHEZ NOUS

    const r = await txSessions.poserValeurLot([
      { entretienId: 'e1', cible: { type: 'entretien' }, idVar: 'var_ville', idMod: 'mod_lyon' },
    ])
    expect(r.succes).toEqual(['e1'])
    expect(sales).toEqual(['e1']) // la publication suivra la session existante
    // Chemin STORE : la copie locale (= miroir) porte la valeur…
    const local = JSON.parse(
      readFileSync(join(miroir.dirLocal, 'entretiens/e1.json'), 'utf8'),
    ) as { meta: { valeursGen: Record<string, string> } }
    expect(local.meta.valeursGen.var_ville).toBe('mod_lyon')
    // …mais RIEN n'est parti au serveur par le lot (la session publiera),
    // et aucun verrou d'entretien n'a été pris en parallèle.
    const e1 = JSON.parse(serveur.contenuDe('entretiens/e1.json')!) as {
      meta: { valeursGen: Record<string, string> }
    }
    expect(e1.meta.valeursGen.var_ville).toBeUndefined()
    expect(serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()
  })
})

/* ── Lot d'anonymisation en masse (verrou court par entretien) ───────────────*/

/** Un entretien dont le texte contient « Karine » deux fois. */
function entretienKarine(): string {
  return JSON.stringify({
    formatVersion: FORMAT_VERSION,
    lastModified: '2026-01-01T00:00:00Z',
    corpsTexte: {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { loc: null }, content: [{ type: 'text', text: 'Bonjour Karine ici.' }] },
        { type: 'paragraph', attrs: { loc: null }, content: [{ type: 'text', text: 'Et Karine encore.' }] },
      ],
    },
    annotations: [],
    ancres: [],
    participations: [],
    brouillonsAnon: [],
    meta: { valeursGen: {}, audioRef: null },
  })
}

/** Banc standard + une règle corpus « Karine → Marie » + e2 posé sur serveur,
 *  miroir re-tiré (l'état que verrait le panneau Pseudos). */
async function bancAnon() {
  const b = await banc()
  const c = JSON.parse(b.serveur.contenuDe('corpus.crp')!) as CorpusFichier
  c.reglesAnon['reg-1'] = { id: 'reg-1', entite: ['Karine'], pseudos: ['Marie'] }
  c.membership.e2 = { titre: 'Entretien deux', date: null, lastModified: '2026-01-01T00:00:00Z' }
  b.serveur.poser('corpus.crp', JSON.stringify(c, null, 2))
  b.serveur.poser('entretiens/e2.json', entretienKarine())
  await b.miroir.tirer()
  return b
}

const LOT_ANON: CibleRegleAnon[] = [
  { entretienId: 'e1', regleId: 'reg-1', toutes: true },
  { entretienId: 'e2', regleId: 'reg-1', toutes: true },
]

describe("Lot d'anonymisation en masse — distant (verrou court par entretien)", () => {
  it('refuse les positions d’un miroir périmé après la lecture fraîche sous verrou', async () => {
    const { serveur, miroir, tx } = await bancAnon()
    const source = readFileSync(join(miroir.dirLocal, 'entretiens/e2.json'), 'utf8')
    const data = JSON.parse(source) as EntretienFichier
    const regle = { id: 'reg-1', entite: ['Karine'], pseudos: ['Marie'] }
    const empreinte = empreinteAnon(data, regle)
    data.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texte synthétique révisé.' }] }] }
    const revision = JSON.stringify(data)
    serveur.poser('entretiens/e2.json', revision)
    const resultat = await tx.appliquerRegleLot([{ entretienId: 'e2', regleId: regle.id, plages: [{ from: 9, to: 15 }], empreinte }])
    expect(resultat.succes).toEqual([])
    expect(resultat.echecs[0].raison).toContain('périmé')
    expect(serveur.contenuDe('entretiens/e2.json')).toBe(revision)
    expect(readFileSync(join(miroir.dirLocal, 'entretiens/e2.json'), 'utf8')).toBe(source)
    expect(serveur.reservationDe('verrous/e2.lock.json')).toBeUndefined()
  })

  it('relit la règle sous verrou corpus et refuse un aperçu basé sur son ancien pseudo', async () => {
    const { serveur, miroir, tx } = await bancAnon()
    const source = serveur.contenuDe('entretiens/e2.json')!
    const data = JSON.parse(source) as EntretienFichier
    const regle = { id: 'reg-1', entite: ['Karine'], pseudos: ['Marie'] }
    const empreinte = empreinteAnon(data, regle)
    const corpus = JSON.parse(serveur.contenuDe('corpus.crp')!) as CorpusFichier
    corpus.reglesAnon['reg-1'].pseudos = ['Autre variante']
    serveur.poser('corpus.crp', JSON.stringify(corpus))
    const resultat = await tx.appliquerRegleLot([{ entretienId: 'e2', regleId: regle.id, empreinte, plages: [{ from: 9, to: 15 }] }])
    expect(resultat.succes).toEqual([])
    expect(resultat.echecs[0].raison).toContain('périmé')
    expect(serveur.contenuDe('entretiens/e2.json')).toBe(source)
    expect(JSON.parse(readFileSync(join(miroir.dirLocal, 'corpus.crp'), 'utf8')).reglesAnon['reg-1'].pseudos).toEqual(['Autre variante'])
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(serveur.reservationDe('verrous/e2.lock.json')).toBeUndefined()
  })

  it('applique la définition distante fraîche et garde corpus puis entretien jusqu’à la publication', async () => {
    const { serveur, clientMax, tx } = await bancAnon()
    const corpus = JSON.parse(serveur.contenuDe('corpus.crp')!) as CorpusFichier
    corpus.reglesAnon['reg-1'].pseudos = ['Pseudo actuel']
    serveur.poser('corpus.crp', JSON.stringify(corpus))
    const publier = clientMax.putTexte.bind(clientMax)
    const ordre: string[] = []
    clientMax.putTexte = async (chemin, contenu, options) => {
      ordre.push(chemin)
      if (chemin === 'entretiens/e2.json') {
        expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeDefined()
        expect(serveur.reservationDe('verrous/e2.lock.json')).toBeDefined()
      }
      return publier(chemin, contenu, options)
    }
    const resultat = await tx.appliquerRegleLot([{ entretienId: 'e2', regleId: 'reg-1', toutes: true }])
    expect(resultat.echecs).toEqual([])
    expect(resultat.succes[0].actions.poses).toBe(2)
    expect(ordre.indexOf('verrous/corpus.lock.json')).toBeLessThan(ordre.indexOf('verrous/e2.lock.json'))
    const publie = JSON.parse(serveur.contenuDe('entretiens/e2.json')!) as EntretienFichier
    expect(publie.annotations.every((a) => a.pseudo === 'Pseudo actuel')).toBe(true)
  })

  it('une définition modifiée hors protocole entre les lectures interdit le PUT d’entretien', async () => {
    const { serveur, clientMax, tx } = await bancAnon()
    const source = serveur.contenuDe('entretiens/e2.json')!
    const lire = clientMax.getTexte.bind(clientMax)
    clientMax.getTexte = async (chemin) => {
      const contenu = await lire(chemin)
      if (chemin === 'entretiens/e2.json') {
        const corpus = JSON.parse(serveur.contenuDe('corpus.crp')!) as CorpusFichier
        corpus.reglesAnon['reg-1'].pseudos = ['Modification concurrente']
        serveur.poser('corpus.crp', JSON.stringify(corpus))
      }
      return contenu
    }
    const resultat = await tx.appliquerRegleLot([{ entretienId: 'e2', regleId: 'reg-1', toutes: true }])
    expect(resultat.succes).toEqual([])
    expect(resultat.echecs[0].raison).toContain('définition corpus a changé')
    expect(serveur.contenuDe('entretiens/e2.json')).toBe(source)
  })

  it('un diff vide ne demande pas une application entière', async () => {
    const { serveur, tx } = await bancAnon()
    const source = serveur.contenuDe('entretiens/e2.json')
    const resultat = await tx.appliquerRegleLot([{ entretienId: 'e2', regleId: 'reg-1', plages: [] }])
    expect(resultat.succes[0].nb).toBe(0)
    expect(serveur.contenuDe('entretiens/e2.json')).toBe(source)
  })

  it('lot de 2 libres → occurrences posées côté serveur ET miroir, verrous libérés', async () => {
    // e1 (baseline) n'a pas de texte « Karine » → 0 occurrence mais succès ;
    // e2 en porte deux → les deux sont couvertes.
    const { serveur, miroir, tx } = await bancAnon()

    const r = await tx.appliquerRegleLot(LOT_ANON)
    expect(r.echecs).toEqual([])
    expect(r.succes.map((x) => [x.id, x.nb]).sort()).toEqual([
      ['e1', 0],
      ['e2', 2],
    ])

    const cote = JSON.parse(serveur.contenuDe('entretiens/e2.json')!) as {
      annotations: { type: string; pseudo?: string; regle?: string }[]
    }
    expect(cote.annotations.filter((a) => a.type === 'anon')).toHaveLength(2)
    expect(cote.annotations.every((a) => a.pseudo === 'Marie' && a.regle === 'reg-1')).toBe(true)
    const local = JSON.parse(
      readFileSync(join(miroir.dirLocal, 'entretiens/e2.json'), 'utf8'),
    ) as { annotations: unknown[] }
    expect(local.annotations).toHaveLength(2) // écriture THROUGH.
    expect(serveur.reservationDe('verrous/e2.lock.json')).toBeUndefined()
  })

  it("un entretien tenu par autrui → échec NOMINATIF, l'autre réussit", async () => {
    const { serveur, clientOlivier, tx } = await bancAnon()
    const pOlivier = new ProviderPutConditionnel(clientOlivier, IDENTITE_OLIVIER)
    await pOlivier.acquerir('verrous/e2.lock.json')

    const r = await tx.appliquerRegleLot(LOT_ANON)
    expect(r.succes.map((x) => x.id)).toEqual(['e1'])
    expect(r.echecs).toHaveLength(1)
    expect(r.echecs[0].id).toBe('e2')
    expect(r.echecs[0].raison).toContain('olivier')
    // e2 intact côté serveur ; le verrou d'olivier tient toujours.
    const e2 = JSON.parse(serveur.contenuDe('entretiens/e2.json')!) as { annotations: unknown[] }
    expect(e2.annotations).toHaveLength(0)
    expect(await pOlivier.etat('verrous/e2.lock.json')).not.toBeNull()
  })

  it('divergence 412 → échec « divergence », miroir NON modifié, verrou libéré', async () => {
    const { clientMax, miroir, tx } = await bancAnon()
    const reel = clientMax.putTexte.bind(clientMax)
    clientMax.putTexte = async (chemin, contenu, options) => {
      if (chemin === 'entretiens/e2.json') throw new ErreurHttp(412, 'simulation divergence')
      return reel(chemin, contenu, options)
    }
    const avant = readFileSync(join(miroir.dirLocal, 'entretiens/e2.json'), 'utf8')

    const r = await tx.appliquerRegleLot([{ entretienId: 'e2', regleId: 'reg-1', toutes: true }])
    expect(r.succes).toEqual([])
    expect(r.echecs[0].raison).toMatch(/divergence/i)
    expect(readFileSync(join(miroir.dirLocal, 'entretiens/e2.json'), 'utf8')).toBe(avant)
  })

  it('session à nous : chemin store + noterSale, pas de verrou parallèle', async () => {
    const { serveur, clientMax, miroir, store, tx } = await bancAnon()
    const tenus: string[] = ['e2']
    const sales: string[] = []
    const txSessions = new TransactionsCorpus(clientMax, miroir, () => store, IDENTITE_MAX, {
      getSessions: () => ({ idsTenus: () => tenus, noterSale: (id) => sales.push(id) }),
    })

    const r = await txSessions.appliquerRegleLot([{ entretienId: 'e2', regleId: 'reg-1', toutes: true }])
    expect(r.succes.map((x) => [x.id, x.nb])).toEqual([['e2', 2]])
    expect(sales).toEqual(['e2']) // la publication suivra la session existante.
    // Chemin STORE : le fichier local porte les annotations…
    const local = JSON.parse(readFileSync(join(miroir.dirLocal, 'entretiens/e2.json'), 'utf8')) as {
      annotations: unknown[]
    }
    expect(local.annotations).toHaveLength(2)
    // …mais RIEN n'est parti au serveur par le lot, aucun verrou parallèle.
    const e2 = JSON.parse(serveur.contenuDe('entretiens/e2.json')!) as { annotations: unknown[] }
    expect(e2.annotations).toHaveLength(0)
    expect(serveur.reservationDe('verrous/e2.lock.json')).toBeUndefined()
  })
})

describe('Correction courte d’un entretien distant', () => {
  function avecLocuteur(pseudo?: string): string {
    const data = JSON.parse(entretienE1()) as EntretienFichier
    data.participations = [{
      id: 'loc-1', index: 0, nom: 'Marie locale', interviewer: false,
      valeursLoc: {}, locuteurRef: null, ...(pseudo ? { pseudo } : {}),
    }]
    return JSON.stringify(data, null, 2)
  }

  function changerPseudo(b: Banc) {
    const lecture = b.store.lireEntretien('e1')
    if (!lecture.ok) throw new Error('Source indisponible')
    lecture.data.participations[0].pseudo = 'Pseudo choisi'
    b.store.ecrireEntretien('e1', lecture.data)
  }

  it('GET frais puis PUT conditionnel conserve les autres modifications', async () => {
    const b = await banc(), frais = JSON.parse(avecLocuteur()) as EntretienFichier
    frais.meta.valeursGen.exterieur = 'conservé'; b.serveur.poser('entretiens/e1.json', JSON.stringify(frais))
    await b.tx.executerEntretien('e1', () => changerPseudo(b))
    const data = JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!) as EntretienFichier
    expect(data.meta.valeursGen.exterieur).toBe('conservé')
    expect(data.participations[0].pseudo).toBe('Pseudo choisi')
    expect(b.store.lectureSeule).toBe(true)
    expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(b.serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()
  })

  it('nomme depuis la session courante, sans conserver l’ancien créateur en deux transactions', async () => {
    const b = await banc()
    b.serveur.poser('entretiens/e1.json', avecLocuteur())
    const { contexte } = await preparerContexteNextcloud({ id: 'nommage', dirLocal: join(b.miroir.dirLocal, 'session-nommage'), client: b.clientMax, identite: IDENTITE_MAX, verrouNatif: false })
    try {
      expect('creerPersonneDepuisLocuteur' in contexte.transactions).toBe(false)
      await contexte.ouvrirEntretienPourEdition('e1')
      const apres = await contexte.identifierParticipationAuNommage({ entretienId: 'e1', participationId: 'loc-1', nom: 'Marie locale' })
      const id = apres.participations[0].locuteurRef!
      expect(corpusServeur(b.serveur).locuteurs[id]).toEqual({ id, nom: 'Marie locale' })
      expect(JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!).participations[0].locuteurRef).toBe(id)
      expect(contexte.sessions.etat('e1').etat).toBe('a-nous')
    } finally { await contexte.fermer() }
  })

  it('un entretien courant tenu par un tiers interdit le nommage sans créer de définition vide', async () => {
    const b = await banc()
    b.serveur.poser('entretiens/e1.json', avecLocuteur())
    const olivier = new ProviderPutConditionnel(b.clientOlivier, IDENTITE_OLIVIER)
    await olivier.acquerir('verrous/e1.lock.json')
    const { contexte } = await preparerContexteNextcloud({ id: 'nommage', dirLocal: join(b.miroir.dirLocal, 'session-nommage'), client: b.clientMax, identite: IDENTITE_MAX, verrouNatif: false })
    try {
      const ouverture = await contexte.ouvrirEntretienPourEdition('e1')
      expect(ouverture.ok && ouverture.acces).not.toBe('edition')
      await expect(contexte.identifierParticipationAuNommage({ entretienId: 'e1', participationId: 'loc-1', nom: 'Marie locale' })).rejects.toThrow()
      expect(Object.values(corpusServeur(b.serveur).locuteurs)).toEqual([])
      expect(JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!).participations[0].locuteurRef).toBeNull()
      expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    } finally { await contexte.fermer(); await olivier.liberer('verrous/e1.lock.json') }
  })

  it('un verrou tiers refuse nominativement la correction et libère le verrou corpus', async () => {
    const b = await banc()
    b.serveur.poser('entretiens/e1.json', avecLocuteur())
    const olivier = new ProviderPutConditionnel(b.clientOlivier, IDENTITE_OLIVIER)
    await olivier.acquerir('verrous/e1.lock.json')

    await expect(b.tx.executerEntretien('e1', () => changerPseudo(b))).rejects.toThrow(/olivier/)

    expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(await olivier.etat('verrous/e1.lock.json')).not.toBeNull()
  })

  it('une divergence ne laisse ni pseudo local anticipé ni verrou', async () => {
    const b = await banc()
    b.serveur.poser('entretiens/e1.json', avecLocuteur())
    const reel = b.clientMax.putTexte.bind(b.clientMax)
    b.clientMax.putTexte = async (chemin, contenu, options) => {
      if (chemin === 'entretiens/e1.json') throw new ErreurHttp(412, 'simulation divergence')
      return reel(chemin, contenu, options)
    }

    await expect(b.tx.executerEntretien('e1', () => changerPseudo(b))).rejects.toThrow(/divergence/i)

    const serveur = JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!) as EntretienFichier
    const miroir = JSON.parse(readFileSync(join(b.miroir.dirLocal, 'entretiens/e1.json'), 'utf8')) as EntretienFichier
    expect(serveur.participations[0].pseudo).toBeUndefined()
    expect(miroir.participations[0].pseudo).toBeUndefined()
    expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(b.serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()
  })

  it('une session déjà tenue réutilise le store et diffère sa publication', async () => {
    const b = await banc()
    const contenu = avecLocuteur()
    b.serveur.poser('entretiens/e1.json', contenu)
    writeFileSync(join(b.miroir.dirLocal, 'entretiens/e1.json'), contenu, 'utf8')
    const sales: string[] = []
    const txSession = new TransactionsCorpus(b.clientMax, b.miroir, () => b.store, IDENTITE_MAX, {
      getSessions: () => ({ idsTenus: () => ['e1'], noterSale: (id) => sales.push(id) }),
    })

    await txSession.executerEntretien('e1', () => changerPseudo(b))

    const serveur = JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!) as EntretienFichier
    const miroir = JSON.parse(readFileSync(join(b.miroir.dirLocal, 'entretiens/e1.json'), 'utf8')) as EntretienFichier
    expect(serveur.participations[0].pseudo).toBeUndefined()
    expect(miroir.participations[0].pseudo).toBe('Pseudo choisi')
    expect(sales).toEqual(['e1'])
    expect(b.serveur.reservationDe('verrous/e1.lock.json')).toBeUndefined()
  })
})

describe("Lot d'anonymisation en masse — corpus LOCAL (boucle directe du store)", () => {
  it('occurrences posées ; doublons dédupliqués ; rien à traiter → succès à 0', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sonal-anon-local-'))
    const store = new CorpusStore(dir)
    const corpus = store.ouvrir()
    corpus.reglesAnon['reg-1'] = { id: 'reg-1', entite: ['Karine'], pseudos: ['Marie'] }
    writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(corpus, null, 2), 'utf8')
    writeFileSync(join(dir, 'entretiens', 'e1.json'), entretienKarine(), 'utf8')

    const r = await appliquerRegleLotLocal(store, [
      { entretienId: 'e1', regleId: 'reg-1', toutes: true },
      { entretienId: 'e1', regleId: 'reg-1', toutes: true }, // Doublon : un seul cycle.
      { entretienId: 'e9', regleId: 'reg-inconnu', toutes: true }, // absent : succès à 0 (contrat store)
    ])
    expect(r.succes).toEqual([
      { id: 'e1', nb: 2, titre: expect.any(String), actions: { poses: 2, retraits: 0, variantes: 0, exceptionsAjoutees: 0, exceptionsRetirees: 0 } },
      { id: 'e9', nb: 0, titre: 'e9', actions: { poses: 0, retraits: 0, variantes: 0, exceptionsAjoutees: 0, exceptionsRetirees: 0 } },
    ])
    expect(r.echecs).toEqual([])
    const data = JSON.parse(readFileSync(join(dir, 'entretiens', 'e1.json'), 'utf8')) as {
      annotations: { type: string; pseudo?: string }[]
    }
    expect(data.annotations.filter((a) => a.type === 'anon')).toHaveLength(2)
  })
})

describe('Lot de valeurs — corpus LOCAL (boucle directe du store)', () => {
  it('valeurs posées chez leur propriétaire ; introuvable signalé sans bloquer les autres', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sonal-lot-local-'))
    const store = new CorpusStore(dir)
    store.ouvrir() // amorce corpus vide
    writeFileSync(join(dir, 'entretiens', 'e1.json'), entretienE1(), 'utf8')

    const r = await poserValeurLotLocal(store, [
      { entretienId: 'e1', cible: { type: 'entretien' }, idVar: 'var_ville', idMod: 'mod_lyon' },
      { entretienId: 'e9', cible: { type: 'entretien' }, idVar: 'var_ville', idMod: 'mod_lyon' },
    ])
    expect(r.succes).toEqual(['e1']) // l'inconnu ne bloque pas le connu
    expect(r.echecs.map((e) => e.id)).toEqual(['e9'])
    const data = JSON.parse(readFileSync(join(dir, 'entretiens', 'e1.json'), 'utf8')) as {
      meta: { valeursGen: Record<string, string> }
    }
    expect(data.meta.valeursGen.var_ville).toBe('mod_lyon')
  })
})


describe('Familles de cas — transactions fraîches', () => {
  it('création et complément rejouables, conflit concurrent sans lot partiel et suppressions protégées', async () => {
    const { serveur, tx, store } = await banc()
    const courant = corpusServeur(serveur)
    courant.variables = corpusFamille().variables
    serveur.poser('corpus.crp', JSON.stringify(courant))
    const sourceAvant = serveur.contenuDe('entretiens/e1.json')
    const famille = familleCas()
    const creation = { type: 'creer-famille' as const, famille, cas: [casModalite('a')] }
    await tx.executer(() => store.casCommander(creation))
    await tx.executer(() => store.casCommander(creation))
    const complement = { type: 'completer-famille' as const, famille, cas: [casModalite('b')] }
    await tx.executer(() => store.casCommander(complement))
    const avant = serveur.contenuDe('corpus.crp')
    await expect(tx.executer(() => store.casCommander({ type: 'completer-famille', famille,
      cas: [casModalite('c'), casModalite('b', famille, 'concurrent')] }))).rejects.toThrow(/déjà/)
    expect(serveur.contenuDe('corpus.crp')).toBe(avant)
    await tx.executer(() => store.casCommander(complement))
    expect(Object.keys(corpusServeur(serveur).cas!)).toHaveLength(2)
    expect(await tx.executer(() => store.supprimerModalite('v', 'a'))).toEqual({ ok: false, usages: 1 })
    expect((await tx.executer(() => store.supprimerVariable('v'))).ok).toBe(false)
    await expect(tx.executer(() => store.casCommander({ type: 'dissoudre-famille', famille,
      membresAttendus: [casModalite().id] }))).rejects.toThrow(/membres/)
    await tx.executer(() => store.casCommander({ type: 'dissoudre-famille', famille,
      membresAttendus: [casModalite().id, casModalite('b').id] }))
    expect(corpusServeur(serveur).famillesCas).toEqual({})
    expect(Object.values(corpusServeur(serveur).cas!).every((cas) => !cas.familleId)).toBe(true)
    expect(serveur.contenuDe('entretiens/e1.json')).toBe(sourceAvant)
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('refuse une modalité supprimée sur le serveur après l’aperçu, sans famille partielle', async () => {
    const { serveur, tx, store } = await banc()
    const courant = corpusServeur(serveur)
    courant.variables = corpusFamille().variables
    courant.variables.v.modalites = courant.variables.v.modalites.filter((m) => m.id !== 'b')
    serveur.poser('corpus.crp', JSON.stringify(courant))
    const avant = serveur.contenuDe('corpus.crp')
    await expect(tx.executer(() => store.casCommander({ type: 'creer-famille', famille: familleCas(),
      cas: [casModalite(), casModalite('b')] }))).rejects.toThrow(/modalité/)
    expect(serveur.contenuDe('corpus.crp')).toBe(avant)
  })

  it('relit les sources serveur avant une dérivation et protège la confidentialité contre une édition concurrente', async () => {
    const { serveur, tx, store } = await banc()
    const courant = corpusServeur(serveur)
    courant.variables = corpusFamille().variables
    courant.variables.taille = {
      id: 'taille', lib: 'Taille', portee: "participation", priv: true, ordre: 1, vExport: 2,
      modalites: [
        { id: 'petit', lib: 'Moins de 10', mExport: 1 },
        { id: 'grand', lib: '10 à 100', mExport: 2 },
      ],
    }
    courant.famillesCas = { f: familleCas() }
    courant.cas = { 'cas-f-a': casModalite('a') }
    courant.attributsCas = {}
    serveur.poser('corpus.crp', JSON.stringify(courant))

    const source = sourceFamille()
    for (const locuteur of source.participations) {
      if (locuteur.index === 2 || locuteur.index === 6) locuteur.valeursLoc.taille = 'petit'
      if (locuteur.index === 3) locuteur.valeursLoc.taille = 'grand'
    }
    serveur.poser('entretiens/e1.json', JSON.stringify(source))
    const contenuSourceConflictuel = serveur.contenuDe('entretiens/e1.json')
    const definition = {
      id: 'attr-taille', lib: 'Taille du cas', type: 'modalites' as const,
      priv: true, ordre: 0, modalites: [],
    }
    const commande = {
      type: 'ajouter-derivation-famille' as const,
      familleId: 'f', membresAttendus: ['cas-f-a'],
      derivation: { attributId: definition.id, variableSourceId: 'taille', porteeSource: "participation" as const },
      definition,
    }
    const executer = () => tx.executerDefinitionsAvecSources(
      () => Object.keys(store.ouvrir().membership),
      () => store.casCommander(commande),
    )

    await expect(executer()).rejects.toThrow(/recette ne peut pas être enregistrée/i)
    expect(corpusServeur(serveur).attributsCas).toEqual({})
    expect(serveur.contenuDe('entretiens/e1.json')).toBe(contenuSourceConflictuel)

    source.participations.find((locuteur) => locuteur.index === 3)!.valeursLoc.taille = 'petit'
    serveur.poser('entretiens/e1.json', JSON.stringify(source))
    const contenuSourceCorrige = serveur.contenuDe('entretiens/e1.json')
    await executer()
    await executer()
    const apres = corpusServeur(serveur)
    expect(apres.attributsCas?.[definition.id]).toEqual(definition)
    expect(apres.famillesCas?.f.derivationsAttributs).toEqual([commande.derivation])
    expect(serveur.contenuDe('entretiens/e1.json')).toBe(contenuSourceCorrige)

    const concurrent = corpusServeur(serveur)
    concurrent.attributsCas![definition.id].priv = false
    serveur.poser('corpus.crp', JSON.stringify(concurrent))
    await expect(tx.executerDefinitionsAvecSources(
      () => Object.keys(store.ouvrir().membership),
      () => store.casCommander({
        type: 'modifier-attribut', attributId: definition.id,
        attendu: definition, patch: { lib: 'Taille renommée' },
      }),
    )).rejects.toThrow(/attribut a changé/i)
    expect(corpusServeur(serveur).attributsCas?.[definition.id]).toMatchObject({
      lib: 'Taille du cas', priv: false,
    })
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(serveur.reservationDe('verrous/entretiens/e1.lock.json')).toBeUndefined()
  })
})


describe('Tri distant des entretiens', () => {
  it('alpha ne télécharge aucun entretien', async () => {
    const { serveur, miroir, store } = await banc()
    let lecturesEntretiens = 0
    const client = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if ((init?.method ?? 'GET') === 'GET' && String(entree).includes('/entretiens/')) {
          lecturesEntretiens += 1
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const tx = new TransactionsCorpus(client, miroir, () => store, IDENTITE_MAX)

    await tx.executer(() => store.trierEntretiens('alpha'))

    expect(lecturesEntretiens).toBe(0)
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })

  it('longueur utilise les versions serveur sans remplacer les entretiens locaux', async () => {
    const { serveur, tx, miroir, store } = await banc()
    const corpus = corpusServeur(serveur)
    corpus.membership.e1.rangAjout = 0
    corpus.membership.e2 = {
      titre: 'Entretien deux',
      date: null,
      lastModified: '2026-01-02T00:00:00Z',
      rangAjout: 1,
    }
    corpus.ordreEntretiens = ['e1', 'e2']
    serveur.poser('corpus.crp', JSON.stringify(corpus, null, 2))

    const e1 = JSON.parse(entretienE1()) as EntretienFichier
    e1.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'court' }] }] }
    const e2 = JSON.parse(entretienE1()) as EntretienFichier
    e2.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'beaucoup plus long' }] }] }
    serveur.poser('entretiens/e1.json', JSON.stringify(e1))
    serveur.poser('entretiens/e2.json', JSON.stringify(e2))

    const cheminLocalE1 = join(miroir.dirLocal, 'entretiens', 'e1.json')
    const local = JSON.parse(readFileSync(cheminLocalE1, 'utf8')) as EntretienFichier
    local.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'VERSION LOCALE OUVERTE' }] }] }
    writeFileSync(cheminLocalE1, JSON.stringify(local, null, 2), 'utf8')

    const resultat = await tx.trierEntretiens('longueur')

    expect(resultat.ordreEntretiens).toEqual(['e2', 'e1'])
    expect(corpusServeur(serveur).ordreEntretiens).toEqual(['e2', 'e1'])
    expect(readFileSync(cheminLocalE1, 'utf8')).toContain('VERSION LOCALE OUVERTE')
    expect(existsSync(join(miroir.dirLocal, 'entretiens', 'e2.json'))).toBe(false)
    expect(store.lectureSeule).toBe(true)
  })

  it('une lecture distante absente interdit tout PUT corpus et libère le verrou', async () => {
    const { serveur, miroir, store } = await banc()
    const corpus = corpusServeur(serveur)
    corpus.membership.absent = {
      titre: 'Absent',
      date: null,
      lastModified: '2026-01-02T00:00:00Z',
      rangAjout: 1,
    }
    corpus.ordreEntretiens = ['e1', 'absent']
    serveur.poser('corpus.crp', JSON.stringify(corpus, null, 2))
    const avant = serveur.contenuDe('corpus.crp')
    let publicationsCorpus = 0
    const client = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'PUT' && String(entree).endsWith('/corpus.crp')) {
          publicationsCorpus += 1
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const tx = new TransactionsCorpus(client, miroir, () => store, IDENTITE_MAX)

    await expect(tx.trierEntretiens('modif')).rejects.toThrow()

    expect(publicationsCorpus).toBe(0)
    expect(serveur.contenuDe('corpus.crp')).toBe(avant)
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
  })
})

describe('Tri distant — publication conditionnelle', () => {
  it('refuse une divergence 412 et restaure le miroir depuis le serveur', async () => {
    const { serveur, clientOlivier, miroir, store } = await banc()
    const client = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'PUT' && String(entree).endsWith('/corpus.crp')) {
          const concurrent = JSON.parse(corpusInitial()) as CorpusFichier
          concurrent.nom = 'Version concurrente'
          await clientOlivier.putTexte('corpus.crp', JSON.stringify(concurrent))
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const tx = new TransactionsCorpus(client, miroir, () => store, IDENTITE_MAX)

    await expect(tx.trierEntretiens('modif')).rejects.toThrow(/divergence|changé/i)

    expect(corpusServeur(serveur).nom).toBe('Version concurrente')
    expect(store.ouvrir().nom).toBe('Version concurrente')
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(store.lectureSeule).toBe(true)
  })

  it('confirme un tri publié quand seule la réponse du PUT est perdue', async () => {
    const { serveur, miroir, store } = await banc()
    let reponsePerdue = false
    const client = new ClientWebDAV(
      { baseUrl: serveur.baseUrl, identifiants: serveur.identifiants },
      async (entree, init) => {
        if (init?.method === 'PUT' && String(entree).endsWith('/corpus.crp') && !reponsePerdue) {
          reponsePerdue = true
          await serveur.fetch(entree as URL, init)
          throw new TypeError('réponse perdue')
        }
        return serveur.fetch(entree as URL, init)
      },
    )
    const tx = new TransactionsCorpus(client, miroir, () => store, IDENTITE_MAX)

    await expect(tx.trierEntretiens('longueur')).resolves.toMatchObject({
      ordreEntretiens: ['e1'],
    })

    expect(corpusServeur(serveur).ordreEntretiens).toEqual(['e1'])
    expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    expect(store.lectureSeule).toBe(true)
  })
})
