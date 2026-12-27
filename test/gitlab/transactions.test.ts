import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { CorpusStore, ErreurCorpusSeul } from '../../src/main/corpusStore'
import type { ConfigDestinationGitLab } from '../../src/main/distant/coffre'
import {
  BailGitLab,
  cleRessourceBailGitLab,
  type FichierGitLab,
} from '../../src/main/gitlab/bailGitLab'
import { FileOperationsContexte } from '../../src/main/gitlab/fileOperations'
import { JournalPublicationGitLab } from '../../src/main/gitlab/journalPublication'
import { PublieurGitLab } from '../../src/main/gitlab/publication'
import { TransactionsGitLab } from '../../src/main/gitlab/transactions'
import { squeletteCorpus } from '../../src/shared/corpus/squelette'
import { FORMAT_VERSION, type CorpusFichier, type EntretienFichier, type PayloadEntretien } from '../../src/shared/format'
import { DepotMemoire } from './depotMemoire'
import { decoderCorrespondances, preparerImportCorrespondances } from '../../src/shared/corpus/importCorrespondances'
import { empreinteDefinitionsCorrespondance } from '../../src/main/tablesCorrespondance'
import { empreinteAnon } from '../../src/shared/entretien/anon/classification'
import { gesteAutorise } from '../../src/main/politiqueGestes'

const destination: ConfigDestinationGitLab = {
  fournisseur: 'gitlab',
  id: 'destination-test',
  compteId: 'compte-test',
  projetId: 42,
  nomProjet: 'Corpus test',
  branche: 'main',
  racine: 'donnees',
}

const RACINE = 'donnees'

function corpusAvecTheme(nom = 'Thème serveur'): CorpusFichier {
  const corpus = squeletteCorpus('Corpus partagé')
  corpus.codebook.cat_theme = {
    id: 'cat_theme',
    nom,
    couleur: '#ff0000',
    ordre: 4,
    parent: null,
    actif: true,
    codeExport: 'cat_005',
  }
  return corpus
}

const ID_THEME = 'cat_theme'

function nomDuTheme(corpus: CorpusFichier): string {
  return corpus.codebook[ID_THEME]?.nom
}

function entretien(texte = 'Alice'): EntretienFichier {
  return {
    formatVersion: 2,
    lastModified: '2026-01-01T00:00:00.000Z',
    corpsTexte: {
      type: 'doc',
      content: [{
        type: 'paragraph',
        attrs: { loc: null },
        content: [{ type: 'text', text: texte }],
      }],
    },
    annotations: [],
    ancres: [],
    participations: [],
    meta: { valeursGen: {}, audioRef: null },
  }
}

function corpusAvecValeurs(): CorpusFichier {
  const corpus = squeletteCorpus('Corpus partagé')
  corpus.membership.e1 = {
    titre: 'Entretien un',
    date: null,
    lastModified: '2026-01-01T00:00:00.000Z',
  }
  corpus.ordreEntretiens = ['e1']
  corpus.variables.v1 = {
    id: 'v1',
    lib: 'Statut',
    portee: 'entretien',
    priv: false,
    ordre: 0,
    vExport: 1,
    modalites: [{ id: 'm1', lib: 'Oui', mExport: 1 }],
  }
  corpus.reglesAnon.r1 = { id: 'r1', entite: ['Alice'], pseudos: ['A.'] }
  return corpus
}

function payload(texte: string): PayloadEntretien {
  return {
    corpsTexte: {
      type: 'doc',
      content: [{
        type: 'paragraph',
        attrs: { loc: null },
        content: [{ type: 'text', text: texte }],
      }],
    },
    annotations: [],
    ancres: [],
    participations: [],
    meta: { valeursGen: {}, audioRef: null },
  }
}

interface Banc {
  dirLocal: string
  dirJournal: string
  store: CorpusStore
  depot: DepotMemoire
  journal: JournalPublicationGitLab
  transactions: TransactionsGitLab
  file: FileOperationsContexte
  lireLocal(): CorpusFichier
}

/** Miroir local, dépôt mémoire et transaction : le store du miroir reste en
 *  lecture seule et ne reçoit rien avant confirmation. */
function banc(options: { serveur?: CorpusFichier; local?: CorpusFichier | null } = {}): Banc {
  const dirLocal = mkdtempSync(join(tmpdir(), 'sonal-gitlab-transactions-'))
  mkdirSync(join(dirLocal, 'entretiens'), { recursive: true })
  const local = options.local === undefined ? squeletteCorpus('copie périmée')
    : options.local
  if (local) {
    writeFileSync(join(dirLocal, 'corpus.crp'), JSON.stringify(local, null, 2), 'utf8')
  }
  const store = new CorpusStore(dirLocal)
  store.lectureSeule = true
  const dirJournal = mkdtempSync(join(tmpdir(), 'sonal-gitlab-journal-'))
  const journal = new JournalPublicationGitLab(destination.id, dirJournal, undefined, {
    chemin: `${RACINE}/corpus.crp`,
    resourceHash: cleRessourceBailGitLab(destination.branche, `${RACINE}/corpus.crp`),
  })
  const depot = new DepotMemoire()
  const serveur = options.serveur ?? squeletteCorpus('Corpus partagé')
  depot.charger(new Map([[`${RACINE}/corpus.crp`, JSON.stringify(serveur, null, 2)]]))
  const coordination = new BailGitLab({
    branche: destination.branche,
    depot,
    identite: () => ({ userId: 'max', machineId: 'poste-1', sessionId: 'session-1' }),
  })
  const file = new FileOperationsContexte()
  const transactions = new TransactionsGitLab({
    destination,
    store,
    depot,
    coordination,
    publication: new PublieurGitLab({ branche: destination.branche, depot, coordination, journal }),
    file,
    journal,
    nouvelleOperation: () => `operation-${Math.random().toString(36).slice(2, 10)}`,
  })
  return {
    dirLocal,
    dirJournal,
    store,
    depot,
    journal,
    transactions,
    file,
    lireLocal: () => JSON.parse(readFileSync(join(dirLocal, 'corpus.crp'), 'utf8')) as CorpusFichier,
  }
}

function commitsDeDonnees(depot: DepotMemoire): string[] {
  return depot.commits
    .filter((commit) => commit.actions.some((action) => !action.file_path.startsWith('.sonal/')))
    .map((commit) => commit.message)
}

function actionsDeDonnees(depot: DepotMemoire) {
  return depot.commits.flatMap((commit) => commit.actions)
    .filter((action) => !action.file_path.startsWith('.sonal/'))
}

describe('définitions du corpus GitLab', () => {
  test('renomme le corpus sous droit sans modifier les autres définitions ni les entretiens', async () => {
    const serveur = corpusAvecTheme()
    const { transactions, lireLocal, depot } = banc({ serveur })
    expect(gesteAutorise('gitlab', 'corpus.renommer')).toBe(true)
    const resultat = await transactions.executerDefinitions((store) => store.poserNom('  Nouveau nom  '))
    expect(resultat.corpus).toEqual({ ...serveur, nom: 'Nouveau nom' })
    expect(lireLocal().nom).toBe('Nouveau nom')
    expect(JSON.parse(depot.fichiers.get(`${RACINE}/corpus.crp`)!.contenu).nom).toBe('Nouveau nom')
    expect(actionsDeDonnees(depot).map((action) => action.file_path)).toEqual([`${RACINE}/corpus.crp`])
  })
  test('calcule sur la base fraîche du serveur et n’écrit le miroir qu’après confirmation', async () => {
    const serveur = corpusAvecTheme('Thème du serveur')
    const { transactions, lireLocal, depot } = banc({ serveur })

    const resultat = await transactions.executerDefinitions(
      (store) => store.ajouterCategorie('Thème ajouté', null),
    )

    expect(resultat.corpus.codebook[ID_THEME]).toBeDefined()
    expect(Object.values(resultat.corpus.codebook).map((c) => c.nom)).toContain('Thème ajouté')
    expect(Object.keys(lireLocal().codebook)).toEqual(Object.keys(resultat.corpus.codebook))
    const publie = JSON.parse(depot.fichiers.get(`${RACINE}/corpus.crp`)!.contenu) as CorpusFichier
    expect(Object.values(publie.codebook).map((c) => c.nom)).toContain('Thème ajouté')
    expect(commitsDeDonnees(depot)).toHaveLength(1)
    // Le bail est pris puis libéré : deux commits de coordination.
    expect(depot.commits).toHaveLength(3)
    expect([...depot.fichiers.keys()].some((chemin) => chemin.startsWith('.sonal/verrous/')))
      .toBe(false)
  })

  test('publie les réglages Lexico avec les définitions du corpus', async () => {
    const serveur = corpusAvecTheme()
    const { transactions, lireLocal, depot } = banc({ serveur })
    const attendu = serveur.lexico!

    const resultat = await transactions.executerDefinitions((store) =>
      store.traitementsLexicoCommander({
        type: 'remplacer',
        attendu,
        traitements: { ...attendu, motsOutils: ['le', 'la'] },
      }),
    )

    expect(resultat.corpus.lexico?.motsOutils).toEqual(['le', 'la'])
    expect(lireLocal().lexico?.motsOutils).toEqual(['le', 'la'])
    const publie = JSON.parse(depot.fichiers.get(`${RACINE}/corpus.crp`)!.contenu) as CorpusFichier
    expect(publie.lexico?.motsOutils).toEqual(['le', 'la'])
    expect(commitsDeDonnees(depot)).toHaveLength(1)
  })

  test('un refus métier ne modifie ni le serveur ni le miroir', async () => {
    const { transactions, lireLocal, depot } = banc({ serveur: corpusAvecTheme() })
    const avant = lireLocal()

    await expect(transactions.executerDefinitions(
      (store) => store.tableaubordCommander({ type: 'ajouter-colonne', id: '', nom: '' }),
    )).rejects.toThrow(/nom est obligatoire/)
    expect(lireLocal()).toEqual(avant)
    const publie = JSON.parse(depot.fichiers.get(`${RACINE}/corpus.crp`)!.contenu) as CorpusFichier
    expect(nomDuTheme(publie)).toBe('Thème serveur')
    expect(commitsDeDonnees(depot)).toHaveLength(0)
  })

  test('une commande sans changement ne publie aucun commit de données', async () => {
    const serveur = corpusAvecTheme()
    const { transactions, depot, lireLocal } = banc({ serveur, local: structuredClone(serveur) })

    const resultat = await transactions.executerDefinitions(
      (store) => store.modifierCategorie(ID_THEME, { nom: nomDuTheme(store.ouvrir()) as string }),
    )

    expect(resultat.corpus.codebook[ID_THEME].nom).toBe('Thème serveur')
    expect(commitsDeDonnees(depot)).toHaveLength(0)
    expect(depot.commits).toHaveLength(2)
    expect(lireLocal().codebook[ID_THEME].nom).toBe('Thème serveur')
  })

  test('un miroir périmé est remis à niveau même quand la commande ne change rien', async () => {
    const serveur = corpusAvecTheme()
    const { transactions, lireLocal, depot } = banc({ serveur })

    const resultat = await transactions.executerDefinitions(
      (store) => store.migrerCategorie(ID_THEME, 'cat_001'),
    )

    expect(commitsDeDonnees(depot)).toHaveLength(1)
    expect(nomDuTheme(lireLocal())).toBe('Thème serveur')
    expect(resultat.corpus.codebook[ID_THEME].parent).toBe('cat_001')
    expect(depot.commits).toHaveLength(3)
  })

  test('une garde périmée sur corpus.crp est refusée par GitLab', async () => {
    const { transactions, depot, lireLocal } = banc()
    // Un tiers modifie corpus.crp entre la lecture et la publication.
    const verifier = { valide: true }
    const lireOriginal = depot.lireFichier.bind(depot)
    depot.lireFichier = async (chemin: string): Promise<FichierGitLab | null> => {
      const fichier = await lireOriginal(chemin)
      if (verifier.valide && chemin === `${RACINE}/corpus.crp`) {
        verifier.valide = false
        depot.modifierHorsProtocole(chemin, JSON.stringify(corpusAvecTheme('Concurrent')))
      }
      return fichier
    }

    await expect(transactions.executerDefinitions(
      (store) => store.ajouterCategorie('Thème ajouté', null),
    )).rejects.toThrow(/a changé pendant l’opération/)
    expect(nomDuTheme(lireLocal())).toBeUndefined()
  })

  test('un bail de corpus détenu par un tiers refuse la commande par son nom', async () => {
    const { transactions, depot } = banc()
    const coordination = new BailGitLab({
      branche: destination.branche,
      depot,
      identite: () => ({ userId: 'collegue', machineId: 'poste-2', sessionId: 'session-2' }),
      dureeBailMs: 600_000,
    })
    const acquisition = await coordination.acquireRessource(
      cleRessourceBailGitLab(destination.branche, `${RACINE}/corpus.crp`),
    )
    expect(acquisition.ok).toBe(true)

    await expect(transactions.executerDefinitions(
      (store) => store.ajouterCategorie('Thème ajouté', null),
    )).rejects.toThrow(/en cours de modification par collegue/)
    expect(commitsDeDonnees(depot)).toHaveLength(0)
  })

  test('un bail resté par ce poste ne se nomme pas comme un autre compte', async () => {
    const { transactions, depot } = banc()
    // Même compte, autre session : le refus doit dire ce qu'on peut faire, pas
    // désigner l'utilisateur comme un tiers.
    const autre = new BailGitLab({
      branche: destination.branche,
      depot,
      identite: () => ({ userId: 'max', machineId: 'poste-2', sessionId: 'session-2' }),
      dureeBailMs: 600_000,
    })
    const acquisition = await autre.acquireRessource(
      cleRessourceBailGitLab(destination.branche, `${RACINE}/corpus.crp`),
    )
    expect(acquisition.ok).toBe(true)

    await expect(transactions.executerDefinitions(
      (store) => store.ajouterCategorie('Thème ajouté', null),
    )).rejects.toThrow(/retenu par ce poste/)
    await expect(transactions.executerDefinitions(
      (store) => store.ajouterCategorie('Thème ajouté', null),
    )).rejects.not.toThrow(/en cours de modification par max/)
  })

  test('le store de préparation refuse toute lecture d’entretien', async () => {
    const serveur = corpusAvecTheme()
    serveur.membership.e1 = { titre: 'E1', date: null, lastModified: '2026-01-01T00:00:00.000Z', rangAjout: 0 }
    const serveurOrd = { ...serveur, ordreEntretiens: ['e1'] } as CorpusFichier
    const { transactions } = banc({ serveur: serveurOrd })

    await expect(transactions.executerDefinitions(
      (store) => store.supprimerCategorie(ID_THEME),
    )).rejects.toBeInstanceOf(ErreurCorpusSeul)
    await expect(transactions.executerDefinitions(
      (store) => store.trierEntretiens('modif'),
    )).rejects.toBeInstanceOf(ErreurCorpusSeul)
    await expect(transactions.executerDefinitions(
      (store) => store.usagesParCategorie(),
    )).rejects.toBeInstanceOf(ErreurCorpusSeul)
    await expect(transactions.executerDefinitions(
      (store) => store.notesInventaire(),
    )).rejects.toBeInstanceOf(ErreurCorpusSeul)
  })

  test('une commande dépendante des entretiens échoue même quand le fichier manque', async () => {
    const serveur = corpusAvecTheme()
    serveur.membership.e1 = { titre: 'E1', date: null, lastModified: '2026-01-01T00:00:00.000Z', rangAjout: 0 }
    serveur.ordreEntretiens = ['e1']
    const { transactions } = banc({ serveur })

    await expect(transactions.executerDefinitions(
      (store) => store.compterUsagesVariable('var-1'),
    )).rejects.toBeInstanceOf(ErreurCorpusSeul)
    await expect(transactions.executerDefinitions(
      (store) => store.casCommander({
        type: 'creer',
        cas: {
          id: 'cas-1',
          nom: 'Cas',
          memo: '',
          creeLe: '2026-01-01T00:00:00.000Z',
          modifieLe: '2026-01-01T00:00:00.000Z',
          regles: [],
          rattachements: [{
            id: 'r-1',
            provenance: 'manuel',
            creeLe: '2026-01-01T00:00:00.000Z',
            source: { entretienId: 'e1', repereId: 'rep-1' },
          }],
        },
      }),
    )).rejects.toBeInstanceOf(ErreurCorpusSeul)
  })
})

describe('ajout et import GitLab', () => {
  test('un fichier importé ne sert jamais de base pour tolérer ses propres références invalides', async () => {
    const { transactions, depot } = banc()
    const source = payload('Source')
    source.meta.valeursGen.v = 'lyon'
    await expect(transactions.importerEntretien('Import', source)).rejects.toThrow(/variable supprimée/)
    expect(commitsDeDonnees(depot)).toHaveLength(0)
    const variable = { id: 'v', portee: 'entretien' as const, lib: 'Ville', priv: false, ordre: 0, vExport: 1,
      modalites: [{ id: 'lyon', lib: 'Lyon', mExport: 1 }] }
    const { corpus } = await transactions.importerEntretien('Import', source, [], [variable])
    expect(corpus.variables.v).toEqual(variable)
    expect(commitsDeDonnees(depot)).toHaveLength(1)
  })

  test('importe depuis la base serveur fraîche, sans écriture locale avant confirmation', async () => {
    const serveur = corpusAvecTheme()
    serveur.membership.existant = {
      titre: 'Déjà présent',
      date: null,
      lastModified: '2026-01-01T00:00:00.000Z',
      rangAjout: 0,
    }
    serveur.ordreEntretiens = ['existant']
    const { transactions, store, depot, lireLocal, dirLocal } = banc({ serveur })

    const resultat = await transactions.importerEntretien('Nouvel entretien', payload('Texte'))

    expect(resultat.corpus.membership).toHaveProperty('existant')
    expect(resultat.corpus.membership).toHaveProperty(resultat.id)
    expect(lireLocal().membership).toEqual(resultat.corpus.membership)
    expect(JSON.parse(readFileSync(join(dirLocal, 'entretiens', `${resultat.id}.json`), 'utf8')))
      .toMatchObject({ corpsTexte: payload('Texte').corpsTexte })
    expect(JSON.parse(depot.fichiers.get(`${RACINE}/entretiens/${resultat.id}.json`)!.contenu))
      .toMatchObject({ corpsTexte: payload('Texte').corpsTexte })
    // Un seul commit de données : création et membership dans la même publication.
    expect(commitsDeDonnees(depot)).toHaveLength(1)
    expect(actionsDeDonnees(depot)).toHaveLength(2)
    expect(store.ouvrir().membership).toEqual(resultat.corpus.membership)
  })

  test('les imports créent leurs identités dans le même commit, sans réunir les homonymes', async () => {
    const { transactions, store, depot } = banc()
    const source = payload('Texte importé')
    source.participations = [1, 2].map((index) => ({ id: `p${index}`, index, nom: 'Alex importé', locuteurRef: null, valeursLoc: {} }))
    const ids: string[] = []
    for (const titre of ['Premier import', 'Second import']) {
      const r = await transactions.importerEntretien(titre, source)
      const data = JSON.parse(depot.fichiers.get(`${RACINE}/entretiens/${r.id}.json`)!.contenu) as EntretienFichier
      for (const p of data.participations) {
        expect(r.corpus.locuteurs[p.locuteurRef!]).toEqual({ id: p.locuteurRef, nom: p.nom })
        ids.push(p.locuteurRef!)
      }
      expect(store.lireEntretien(r.id)).toEqual({ ok: true, data })
    }
    expect(new Set(ids).size).toBe(4)
    expect(commitsDeDonnees(depot)).toHaveLength(2)
    expect(store.locuteursInventaire().aVerifier).toEqual([])
  })

  test('un miroir en retard accepte l’installation du plan local', async () => {
    const serveur = squeletteCorpus('Corpus partagé')
    const { transactions } = banc({ serveur, local: squeletteCorpus('copie très périmée') })

    const resultat = await transactions.creerEntretienVide('Entretien vide')

    expect(resultat.corpus.membership).toHaveProperty(resultat.id)
  })
})

describe('file du contexte GitLab', () => {
  test('sérialise deux transactions de corpus et le tirage', async () => {
    const serveur = corpusAvecTheme()
    const { transactions, file, lireLocal } = banc({ serveur })
    const ordre: string[] = []

    const premiere = transactions.executerDefinitions((store) => {
      ordre.push('prepare-1')
      return store.ajouterCategorie('Premier', null)
    })
    const seconde = file.executer(async () => {
      ordre.push('tirage')
    })
    const troisieme = transactions.executerDefinitions((store) =>
      store.ajouterCategorie('Second', null))

    await Promise.all([premiere, seconde, troisieme])

    expect(ordre).toEqual(['prepare-1', 'tirage'])
    expect(Object.values(lireLocal().codebook).map((c) => c.nom))
      .toEqual(expect.arrayContaining(['Premier', 'Second']))
  })

  test('une fermeture attend l’opération engagée puis refuse les suivantes', async () => {
    const { transactions, file } = banc()
    let finie = false
    const engagement = file.executer(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      finie = true
    })
    const fermeture = file.fermer()

    await fermeture
    expect(finie).toBe(true)
    await expect(transactions.executerDefinitions(
      (store) => store.ajouterCategorie('Trop tard', null),
    )).rejects.toThrow(/fermé/)
  })
})

describe('reprise après coupure', () => {
  test('une réponse perdue reste journalisée et bloque toute nouvelle transaction', async () => {
    const { transactions, journal, lireLocal } = banc()
    journal.preparer({
      operationId: 'operation-indetermine',
      nature: 'transaction-corpus',
      branche: destination.branche,
      droits: [{ resourceHash: hashRessourceCorpus(), generation: 'generation-test', leaseCommitId: 'a'.repeat(40) }],
      etat: 'indetermine',
      actions: [{
        action: 'update',
        file_path: `${RACINE}/corpus.crp`,
        content: '{}',
        last_commit_id: 'b'.repeat(40),
      }],
    })

    expect(transactions.transactionReconciliee()).toBe(false)
    await expect(transactions.executerDefinitions(
      (store) => store.ajouterCategorie('Thème ajouté', null),
    )).rejects.toThrow(/résultat connu/)
    await expect(transactions.creerEntretienVide('Bloqué')).rejects.toThrow(/résultat connu/)
    expect(nomDuTheme(lireLocal())).toBeUndefined()
  })

  test('le commit est réconcilié sur place, et le miroir suit enfin la publication', async () => {
    const { transactions, journal, depot, lireLocal } = banc()

    // La réponse se perd APRÈS l'acceptation : le commit a donc bien eu lieu.
    // La réconciliation immédiate le retrouve, et l'appelant n'installe plus
    // un candidat sous un sort inconnu.
    const resultat = await transactions.executerDefinitions((store) => {
      depot.echouerApresAccepter(new Error('réponse perdue'))
      return store.ajouterCategorie('Thème ajouté', null)
    })

    const nomsLocaux = Object.values(lireLocal().codebook).map((c) => c.nom)
    expect(Object.values(resultat.corpus.codebook).map((c) => c.nom)).toContain('Thème ajouté')
    expect(nomsLocaux).toContain('Thème ajouté')
    expect(journal.transactionsCorpusJournalisees()).toHaveLength(0)
    const publie = JSON.parse(depot.fichiers.get(`${RACINE}/corpus.crp`)!.contenu) as CorpusFichier
    expect(Object.values(publie.codebook).map((c) => c.nom)).toContain('Thème ajouté')
    // Le bail a pu être rendu : la garde porte bien sur le commit publié.
    expect([...depot.commits].at(-1)?.actions.some(
      (action) => action.action === 'delete' && action.file_path.startsWith('.sonal/verrous/'),
    )).toBe(true)
  })

  test('un sort impossible à trancher reste journalisé pour le démarrage', async () => {
    const { transactions, journal, depot, lireLocal } = banc()

    // L'historique est illisible au moment de la publication : personne ne peut
    // conclure, et l'application ne peut donc rien affirmer à l'utilisateur.
    await expect(transactions.executerDefinitions((store) => {
      depot.echouerApresAccepter(new Error('réponse perdue'))
      depot.rendreCommitsIllisibles()
      return store.ajouterCategorie('Thème ajouté', null)
    })).rejects.toThrow(/n’a pas été confirmée/)

    expect(journal.transactionsCorpusJournalisees()).toHaveLength(1)
    // Le miroir, lui, n'a pas bougé : c'est le tirage suivant qui le remettra.
    expect(Object.values(lireLocal().codebook).map((c) => c.nom)).not.toContain('Thème ajouté')
    const publie = JSON.parse(depot.fichiers.get(`${RACINE}/corpus.crp`)!.contenu) as CorpusFichier
    expect(Object.values(publie.codebook).map((c) => c.nom)).toContain('Thème ajouté')
    const [entree] = journal.lister()
    expect(entree.nature).toBe('transaction-corpus')
    expect(entree.etat).toBe('indetermine')
  })

  test('importe des définitions sous publication corpus, sans lire ni modifier les entretiens', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    const lignes = preparerImportCorrespondances(decoderCorrespondances([{ nom: 'regles.json', texte: '[{"entite_init":"Nouvelle","entite_pseudo":"Remplacement"}]' }]), Object.values(serveur.reglesAnon))
    const resultat = await b.transactions.executerDefinitions((store) => store.importerDefinitionsAnon(lignes, {}, empreinteDefinitionsCorrespondance(serveur.reglesAnon)))
    expect(resultat.valeur.ajouts).toBe(1)
    expect(Object.values(b.store.ouvrir().reglesAnon).some((r) => r.entite.includes('Nouvelle'))).toBe(true)
    expect(actionsDeDonnees(b.depot).every((a) => !a.file_path.includes('/entretiens/'))).toBe(true)
  })

  test('l’import refuse une règle changée sur le serveur après l’aperçu du miroir', async () => {
    const serveur = corpusAvecValeurs()
    const local = structuredClone(serveur)
    serveur.reglesAnon.r1.pseudos = ['Modifié ailleurs']
    const b = banc({ serveur, local })
    const lignes = preparerImportCorrespondances(decoderCorrespondances([{ nom: 'regles.json', texte: '[{"entite_init":"Nouvelle","entite_pseudo":"Remplacement"}]' }]), Object.values(local.reglesAnon))
    await expect(b.transactions.executerDefinitions((store) => store.importerDefinitionsAnon(lignes, {}, empreinteDefinitionsCorrespondance(local.reglesAnon)))).rejects.toThrow('ont changé')
    expect(actionsDeDonnees(b.depot)).toEqual([])
    expect(Object.values(b.store.ouvrir().reglesAnon).some((r) => r.entite.includes('Nouvelle'))).toBe(false)
  })

  test('réappliquer un plan déjà installé est sans effet', async () => {
    const serveur = corpusAvecTheme()
    const { transactions, store, lireLocal } = banc({ serveur, local: structuredClone(serveur) })
    await transactions.executerDefinitions((store) => store.ajouterCategorie('Thème ajouté', null))
    const installe = lireLocal()

    // Un plan rejoué sur un état déjà installé ne doit rien casser.
    store.appliquerTransactionFichiers({
      operation: 'remplacement',
      id: 'rejeu',
      corpusAvant: { ...structuredClone(installe), nom: 'état précédent' },
      corpusApres: installe,
      entretiens: [],
    })
    expect(lireLocal()).toEqual(installe)
  })

  test('le journal local termine une installation interrompue', () => {
    const serveur = corpusAvecTheme()
    const { store, lireLocal, dirLocal } = banc({ serveur, local: structuredClone(serveur) })
    const avant = store.ouvrir()
    const apres = { ...structuredClone(avant), nom: 'Renommé après coup' }
    // Arrêt entre l'écriture du plan et son application.
    writeFileSync(join(dirLocal, '.transaction-fichiers.json'), JSON.stringify({
      formatVersion: 1,
      plan: { operation: 'remplacement', id: 'installation', corpusAvant: avant, corpusApres: apres, entretiens: [] },
    }), 'utf8')

    expect(lireLocal().nom).toBe(avant.nom)
    expect(store.reprendreTransactionFichiers()).toBe(true)
    expect(lireLocal().nom).toBe('Renommé après coup')
    expect(existsSync(join(dirLocal, '.transaction-fichiers.json'))).toBe(false)
  })
})

describe('écritures courtes d’entretien GitLab', () => {
  test('publie seulement la référence du média WebDAV et l’installe dans le miroir', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    b.depot.deposerHorsProtocole(`${RACINE}/entretiens/e1.json`, JSON.stringify(entretien(), null, 2))

    await b.transactions.designerAudio('e1', 'audio/entretien-1.m4a')

    const publie = JSON.parse(
      b.depot.fichiers.get(`${RACINE}/entretiens/e1.json`)!.contenu,
    ) as EntretienFichier
    const local = JSON.parse(
      readFileSync(join(b.dirLocal, 'entretiens/e1.json'), 'utf8'),
    ) as EntretienFichier
    expect(publie.meta.audioDistant).toEqual({
      chemin: 'audio/entretien-1.m4a',
      fournisseur: 'webdav',
    })
    expect(local.meta.audioDistant).toEqual(publie.meta.audioDistant)
    expect(b.depot.fichiers.has(`${RACINE}/audio/entretien-1.m4a`)).toBe(false)
  })

  test('pose une valeur sous bail entretien et garde le corpus inchangé', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    b.depot.deposerHorsProtocole(`${RACINE}/entretiens/e1.json`, JSON.stringify(entretien(), null, 2))

    await b.transactions.poserValeursEntretien('e1', [{
      entretienId: 'e1',
      cible: { type: 'entretien' },
      idVar: 'v1',
      idMod: 'm1',
    }])

    const publie = JSON.parse(
      b.depot.fichiers.get(`${RACINE}/entretiens/e1.json`)!.contenu,
    ) as EntretienFichier
    const local = JSON.parse(
      readFileSync(join(b.dirLocal, 'entretiens/e1.json'), 'utf8'),
    ) as EntretienFichier
    expect(publie.meta.valeursGen).toEqual({ v1: 'm1' })
    expect(local.meta.valeursGen).toEqual({ v1: 'm1' })
    const actions = b.depot.commits.find((commit) =>
      commit.actions.some((action) => action.file_path === `${RACINE}/entretiens/e1.json`))!.actions
    expect(actions.map((action) => action.file_path)).toContain(`${RACINE}/corpus.crp`)
    expect(JSON.parse(b.depot.fichiers.get(`${RACINE}/corpus.crp`)!.contenu)).toEqual(serveur)
    expect(b.journal.lister()).toHaveLength(0)
  })

  test('résout les ids locaux sur la source fraîche et refuse un lot incomplet sans publication', async () => {
    const serveur = corpusAvecValeurs()
    serveur.variables.v1.portee = "participation"
    const b = banc({ serveur, local: structuredClone(serveur) })
    const data = entretien()
    data.formatVersion = FORMAT_VERSION
    data.participations = [
      { id: 'autre', index: 7, nom: 'Même nom', valeursLoc: {}, locuteurRef: null },
      { id: '7', index: 11, nom: 'Même nom', valeursLoc: {}, locuteurRef: null },
    ]
    const chemin = `${RACINE}/entretiens/e1.json`
    const brut = JSON.stringify(data)
    b.depot.deposerHorsProtocole(chemin, brut)
    const fichierLocal = join(b.dirLocal, 'entretiens/e1.json')
    const perime = structuredClone(data)
    perime.participations[0].index = 11
    perime.participations[1].index = 7
    const avantLocal = JSON.stringify(perime)
    writeFileSync(fichierLocal, avantLocal)
    const item = { entretienId: 'e1', cible: { type: 'participation' as const, participationId: '7' }, idVar: 'v1', idMod: 'm1' }
    await expect(b.transactions.poserValeursEntretien('e1', [item,
      { ...item, cible: { type: 'participation', participationId: 'disparue' } },
    ])).rejects.toThrow('Actualisez')
    expect(b.depot.fichiers.get(chemin)!.contenu).toBe(brut)
    expect(readFileSync(fichierLocal, 'utf8')).toBe(avantLocal)
    expect(actionsDeDonnees(b.depot)).toEqual([])

    await b.transactions.poserValeursEntretien('e1', [item])
    const publie = JSON.parse(b.depot.fichiers.get(chemin)!.contenu) as EntretienFichier
    expect(publie.participations.map((p) => [p.id, p.index])).toEqual([['autre', 7], ['7', 11]])
    expect(publie.participations[0]).toEqual(data.participations[0])
    expect(publie.participations[1].valeursLoc).toEqual({ v1: 'm1' })
    expect(JSON.parse(readFileSync(fichierLocal, 'utf8'))).toEqual(publie)
    expect(JSON.parse(b.depot.fichiers.get(`${RACINE}/corpus.crp`)!.contenu)).toEqual(serveur)
    expect(b.journal.lister()).toEqual([])
  })

  test('relit le corpus et refuse une modalité supprimée pendant la préparation', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    b.depot.deposerHorsProtocole(`${RACINE}/entretiens/e1.json`, JSON.stringify(entretien(), null, 2))
    let suppressionFaite = false
    b.depot.avantCommit = (actions) => {
      if (
        suppressionFaite
        || !actions.some((action) => action.file_path === `${RACINE}/entretiens/e1.json`)
      ) return
      suppressionFaite = true
      const concurrent = corpusAvecValeurs()
      concurrent.variables.v1.modalites = []
      b.depot.modifierHorsProtocole(`${RACINE}/corpus.crp`, JSON.stringify(concurrent, null, 2))
    }

    await expect(b.transactions.poserValeursEntretien('e1', [{
      entretienId: 'e1',
      cible: { type: 'entretien' },
      idVar: 'v1',
      idMod: 'm1',
    }])).rejects.toThrow(/modalité.*n’existe plus/)

    const publie = JSON.parse(
      b.depot.fichiers.get(`${RACINE}/entretiens/e1.json`)!.contenu,
    ) as EntretienFichier
    expect(publie.meta.valeursGen).toEqual({})
    expect(existsSync(join(b.dirLocal, 'entretiens/e1.json'))).toBe(false)
  })

  test('retrouve une réponse perdue et n’envoie pas une seconde fois le candidat', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    b.depot.deposerHorsProtocole(`${RACINE}/entretiens/e1.json`, JSON.stringify(entretien(), null, 2))
    b.depot.avantCommit = (actions) => {
      if (actions.some((action) => action.file_path === `${RACINE}/entretiens/e1.json`)) {
        b.depot.echouerApresAccepter(new Error('réponse perdue'))
      }
    }

    await b.transactions.poserValeursEntretien('e1', [{
      entretienId: 'e1',
      cible: { type: 'entretien' },
      idVar: 'v1',
      idMod: 'm1',
    }])

    expect(actionsDeDonnees(b.depot).filter(
      (action) => action.file_path === `${RACINE}/entretiens/e1.json`,
    )).toHaveLength(1)
    expect(b.journal.lister()).toHaveLength(0)
    expect(JSON.parse(
      readFileSync(join(b.dirLocal, 'entretiens/e1.json'), 'utf8'),
    ).meta.valeursGen).toEqual({ v1: 'm1' })
  })

  test('garde une réponse indéterminée sans bloquer les transactions de corpus', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    b.depot.deposerHorsProtocole(`${RACINE}/entretiens/e1.json`, JSON.stringify(entretien(), null, 2))
    b.depot.rendreCommitsIllisibles()
    b.depot.avantCommit = (actions) => {
      if (actions.some((action) => action.file_path === `${RACINE}/entretiens/e1.json`)) {
        b.depot.echouerApresAccepter(new Error('réponse perdue'))
      }
    }

    await expect(b.transactions.poserValeursEntretien('e1', [{
      entretienId: 'e1',
      cible: { type: 'entretien' },
      idVar: 'v1',
      idMod: 'm1',
    }])).rejects.toThrow(/n’a pas été confirmée/)

    expect(b.journal.lister()).toHaveLength(1)
    expect(b.journal.lister()[0].nature).toBe('transaction-entretien')
    expect(b.journal.transactionsCorpusJournalisees()).toHaveLength(0)
    expect(existsSync(join(b.dirLocal, 'entretiens/e1.json'))).toBe(false)
  })

  test('une session refuse une définition distante modifiée avant de toucher son miroir', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    const fraiche = structuredClone(serveur)
    fraiche.reglesAnon.r1.pseudos = ['Autre variante']
    b.depot.modifierHorsProtocole(`${RACINE}/corpus.crp`, JSON.stringify(fraiche))
    await expect(b.transactions.verifierRegleAnonSession(serveur.reglesAnon.r1)).rejects.toThrow('La règle distante a changé')
    expect(b.store.ouvrir().reglesAnon.r1.pseudos).toEqual(serveur.reglesAnon.r1.pseudos)
    expect(b.depot.commits).toHaveLength(0)
  })

  test('une simple catégorie distante n’invalide pas la définition textuelle d’une session', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    const fraiche = structuredClone(serveur)
    fraiche.reglesAnon.r1.categorie = 'LOC'
    b.depot.modifierHorsProtocole(`${RACINE}/corpus.crp`, JSON.stringify(fraiche))
    await expect(b.transactions.verifierRegleAnonSession(serveur.reglesAnon.r1)).resolves.toBeUndefined()
    expect(b.depot.commits).toHaveLength(0)
  })

  test('refuse un diff dont l’empreinte ne correspond plus au fichier distant', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    const source = entretien()
    const empreinte = empreinteAnon(source, serveur.reglesAnon.r1)
    source.annotations.push({ id: 'decision-concurrente', type: 'anon', from: 1, to: 2, auteur: 'autre', pseudo: 'Autre', etat: 'anonymise' })
    b.depot.deposerHorsProtocole(`${RACINE}/entretiens/e1.json`, JSON.stringify(source, null, 2))
    await expect(b.transactions.appliquerRegleEntretien('e1', {
      entretienId: 'e1', regleId: 'r1', plages: [], exception: [{ from: 1, to: 2 }], empreinte,
    })).rejects.toThrow('périmé')
    expect(existsSync(join(b.dirLocal, 'entretiens/e1.json'))).toBe(false)
  })

  test('applique une règle et installe seulement le candidat confirmé', async () => {
    const serveur = corpusAvecValeurs()
    const b = banc({ serveur, local: structuredClone(serveur) })
    b.depot.deposerHorsProtocole(`${RACINE}/entretiens/e1.json`, JSON.stringify(entretien(), null, 2))

    const resultat = await b.transactions.appliquerRegleEntretien('e1', {
      entretienId: 'e1',
      regleId: 'r1',
      empreinte: empreinteAnon(entretien(), serveur.reglesAnon.r1),
      exception: [{ from: 1, to: 6 }],
    })

    expect(resultat).toMatchObject({ nb: 1, titre: 'Entretien un' })
    const local = JSON.parse(
      readFileSync(join(b.dirLocal, 'entretiens/e1.json'), 'utf8'),
    ) as EntretienFichier
    expect(local.annotations).toEqual([
      expect.objectContaining({ type: 'anon', regle: 'r1', etat: 'exception' }),
    ])
  })
})

function hashRessourceCorpus(): string {
  return createHash('sha256')
    .update(cleRessourceBailGitLab(destination.branche, `${RACINE}/corpus.crp`), 'utf8')
    .digest('hex')
}

describe('store de préparation', () => {
  test('le dossier temporaire est supprimé même après un refus', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'sonal-preparation-'))
    const store = new CorpusStore(dossier)
    store.activerModePreparation()
    writeFileSync(join(dossier, 'corpus.crp'), JSON.stringify(corpusAvecTheme()), 'utf8')
    expect(() => store.avecEcritureCorpus(() => { throw new Error('refus métier') }))
      .toThrow('refus métier')
    expect(store.avecEcritureCorpus(() => store.ouvrir().codebook)).toBeDefined()
  })

  test('une continuation asynchrone est refusée', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'sonal-preparation-'))
    const store = new CorpusStore(dossier)
    store.activerModePreparation()
    writeFileSync(join(dossier, 'corpus.crp'), JSON.stringify(corpusAvecTheme()), 'utf8')
    expect(() => store.avecEcritureCorpus(async () => 'trop tard'))
      .toThrow(/doit être synchrone/)
    // L'autorisation est révoquée quoi qu'il arrive.
    expect(() => store.ouvrir().codebook && store.marquerDemo({
      id: 'exercice', exemple: 'synth', usage: 'apprentissage', racineSources: dossier, parcours: {},
    })).toThrow(/transaction sous droit/)
  })

  test('le dossier de préparation laisse des dossiers techniques vides', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'sonal-preparation-'))
    const store = new CorpusStore(dossier)
    store.activerModePreparation()
    writeFileSync(join(dossier, 'corpus.crp'), JSON.stringify(corpusAvecTheme()), 'utf8')
    store.ouvrir()
    expect(existsSync(join(dossier, 'entretiens'))).toBe(true)
    expect(existsSync(join(dossier, 'entretiens', 'e1.json'))).toBe(false)
  })
})
