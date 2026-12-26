import { afterEach, expect, test, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CorpusStore } from '../../src/main/corpusStore'
import { BailGitLab, cheminBailRessourceGitLab, cleRessourceBailGitLab } from '../../src/main/gitlab/bailGitLab'
import { FileOperationsContexte } from '../../src/main/gitlab/fileOperations'
import { JournalPublicationGitLab } from '../../src/main/gitlab/journalPublication'
import { PublieurGitLab } from '../../src/main/gitlab/publication'
import { TransactionsGitLab } from '../../src/main/gitlab/transactions'
import { empreinteBlobMigration } from '../../src/main/gitlab/suiviMigration'
import type { ConfigDestinationGitLab } from '../../src/main/distant/coffre'
import { squeletteCorpus } from '../../src/shared/corpus/squelette'
import { fixtureLocuteursDistants } from '../fixtures/locuteursDistants'
import { DepotMemoire } from './depotMemoire'

const dossiers: string[] = []
afterEach(() => { vi.restoreAllMocks(); for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true }) })
function banc(nombre = 3) {
  const fixture = fixtureLocuteursDistants()
  for (let i = 3; i < nombre; i++) {
    const id = `e${i}`, source = structuredClone(fixture.entretiens[0])
    source.id = id; source.titre = `Entretien ${i}`
    fixture.entretiens.push(source); fixture.corpus.membership[id] = { ...fixture.corpus.membership.A, titre: source.titre }
  }
  const dir = mkdtempSync(join(tmpdir(), 'sonal-gitlab-locuteurs-'))
  dossiers.push(dir); mkdirSync(join(dir, 'entretiens')); mkdirSync(join(dir, 'journal'))
  writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(squeletteCorpus('Miroir périmé')))
  const store = new CorpusStore(dir); store.lectureSeule = true
  const destination: ConfigDestinationGitLab = { fournisseur: 'gitlab', id: 'dest-locuteurs', compteId: 'compte', projetId: 42, nomProjet: 'Test', branche: 'main', racine: '' }
  const depot = new DepotMemoire()
  depot.charger(new Map([['corpus.crp', JSON.stringify(fixture.corpus)], ...fixture.sources().map((s): [string, string] => [`entretiens/${s.id}.json`, s.contenu])]))
  const coordination = new BailGitLab({ branche: 'main', depot, identite: () => ({ userId: 'alice', machineId: 'poste-a', sessionId: 'session-a' }) })
  const journal = new JournalPublicationGitLab(destination.id, join(dir, 'journal'), undefined, { chemin: 'corpus.crp', resourceHash: cleRessourceBailGitLab('main', 'corpus.crp') })
  const publication = new PublieurGitLab({ branche: 'main', depot, coordination, journal, attendre: async () => {} })
  const transactions = new TransactionsGitLab({ destination, store, depot, coordination, journal, publication, file: new FileOperationsContexte() })
  const commande = () => ({ type: 'renommerGlobal' as const, locuteurId: 'a', nom: 'Alice publiée', attendu: fixture.attendu() })
  const donnees = () => depot.commits.filter((c) => c.actions.some((a) => !a.file_path.startsWith('.sonal/')))
  return { fixture, dir, destination, store, depot, coordination, journal, publication, transactions, commande, donnees }
}

async function bancAvecBilan() {
  const b = banc(), { depot, transactions } = b
  const lire = depot.lireFichier.bind(depot)
  const lectures = vi.spyOn(depot, 'lireFichier').mockImplementation(async (chemin, sha) => {
    const fichier = await lire(chemin, sha)
    return fichier && { ...fichier, blobId: empreinteBlobMigration(fichier.contenu) }
  })
  const arbre = vi.fn(async (_dossier: string, _sha: string) => new Map(b.fixture.entretiens.map(({ id }) => {
    const chemin = `entretiens/${id}.json`
    return [`${id}.json`, empreinteBlobMigration(depot.fichiers.get(chemin)!.contenu)]
  })))
  Object.assign(depot, { inventorierBlobs: arbre })
  const attendu = JSON.stringify((await transactions.lireDetailsLocuteurs()).inventaire)
  expect(attendu).toBe(b.fixture.attendu())
  arbre.mockClear(); lectures.mockClear(); depot.lectures.clear()
  const gardes = vi.spyOn(depot, 'lireGardeFichier')
  const textes = () => lectures.mock.calls.filter(([p]) => p.startsWith('entretiens/'))
  const renommer = () => transactions.corrigerLocuteurs({ ...b.commande(), attendu }, () => {})
  return { ...b, arbre, gardes, lectures, textes, renommer, attendu }
}

test('renommage : seuls les fichiers modifiés sont gardés au commit du catalogue', async () => {
  const b = await bancAvecBilan(), chemin = 'entretiens/A.json'
  const contenu = b.depot.fichiers.get(chemin)!.contenu
  b.depot.deposerHorsProtocole(chemin, contenu, true)
  const dernier = b.depot.fichiers.get(chemin)!.commitId
  writeFileSync(join(b.dir, 'entretiens/C.json'), 'Brouillon local')
  await b.renommer()
  const sha = b.lectures.mock.calls.find(([p]) => p === 'corpus.crp')![1]
  expect(b.arbre.mock.calls).toEqual([['entretiens', sha]])
  expect(b.textes()).toEqual([])
  expect(b.gardes.mock.calls).toEqual([[chemin, sha], ['entretiens/B.json', sha]])
  expect(b.donnees()[0].actions.find(a => a.file_path === chemin)?.last_commit_id).toBe(dernier)
  expect(readFileSync(join(b.dir, 'entretiens/C.json'), 'utf8')).toBe('Brouillon local')
})

test.each(['ajout', 'retrait'])('participation après aperçu : %s, seule la nouvelle version est téléchargée', async cas => {
  const b = await bancAvecBilan(), e = b.fixture.entretiens[cas === 'ajout' ? 2 : 0]
  const chemin = `entretiens/${e.id}.json`
  e.data.participations[0].locuteurRef = cas === 'ajout' ? 'a' : 'b'
  b.depot.modifierHorsProtocole(chemin, JSON.stringify(e.data))
  await expect(b.renommer()).rejects.toThrow('ont changé')
  expect(b.textes()).toEqual([[chemin, b.arbre.mock.calls[0][1]]])
  expect(b.gardes).not.toHaveBeenCalled(); expect(b.donnees()).toEqual([])
})

test('arbre incomplet : relire la cible manquante et réutiliser sa garde directe', async () => {
  const b = await bancAvecBilan(), chemin = 'entretiens/B.json'
  b.arbre.mockResolvedValueOnce(new Map(b.fixture.sources().filter(s => s.id !== 'B').map(s => [`${s.id}.json`, empreinteBlobMigration(s.contenu)])))
  await b.renommer()
  const sha = b.arbre.mock.calls[0][1]
  expect(b.textes()).toEqual([[chemin, sha]])
  expect(b.gardes.mock.calls).toEqual([['entretiens/A.json', sha]])
})

test('arbre inaccessible : contrôle complet par lectures directes, sans seconde demande de garde', async () => {
  const b = await bancAvecBilan()
  b.arbre.mockRejectedValueOnce(new Error('Arbre indisponible'))
  await b.renommer()
  expect(b.textes()).toHaveLength(3); expect(b.gardes).not.toHaveBeenCalled()
})

test.each(['absente', 'refusée'])('garde %s après le bilan : aucune réservation de cible', async cas => {
  const b = await bancAvecBilan(), demander = vi.spyOn(b.coordination, 'acquireRessource')
  if (cas === 'absente') b.gardes.mockResolvedValueOnce(null)
  else b.gardes.mockRejectedValueOnce(new Error('Accès refusé'))
  await expect(b.renommer()).rejects.toThrow(cas === 'absente' ? 'n’existe plus' : 'Accès refusé')
  expect(demander).toHaveBeenCalledExactlyOnceWith(cleRessourceBailGitLab('main', 'corpus.crp'))
  expect(b.donnees()).toEqual([])
})

test('un désaccord entre l’arbre et les métadonnées de la cible interdit l’envoi', async () => {
  const b = await bancAvecBilan()
  b.gardes.mockResolvedValueOnce({ commitId: 'a'.repeat(40), executable: false, sha256: '0'.repeat(64) })
  await expect(b.renommer()).rejects.toThrow('ne correspondent pas')
  expect(b.donnees()).toEqual([])
})

test('suppression vide : le mode des non-cibles et leur version sont revérifiés sans les réserver', async () => {
  const b = await bancAvecBilan(), chemin = 'entretiens/C.json'
  b.depot.deposerHorsProtocole(chemin, b.depot.fichiers.get(chemin)!.contenu, true)
  const dernier = b.depot.fichiers.get(chemin)!.commitId, demander = vi.spyOn(b.coordination, 'acquireRessource')
  await b.transactions.corrigerLocuteurs({ type: 'supprimerVide', locuteurId: 'vide', attendu: b.attendu }, () => {})
  expect(b.textes()).toEqual([]); expect(b.gardes).toHaveBeenCalledTimes(3)
  expect(demander).toHaveBeenCalledExactlyOnceWith(cleRessourceBailGitLab('main', 'corpus.crp'))
  expect(b.donnees()[0].actions).toContainEqual({ action: 'chmod', file_path: chemin, last_commit_id: dernier, execute_filemode: true })
})

test('sans suivi durable ou au-delà de la borne du commit : aucune correction publiée', async () => {
  const b = banc()
  const sansJournal = new TransactionsGitLab({ destination: b.destination, store: b.store, depot: b.depot, coordination: b.coordination, publication: b.publication, file: new FileOperationsContexte() })
  await expect(sansJournal.corrigerLocuteurs(b.commande(), () => {})).rejects.toThrow('suivi')
  expect(b.depot.commits).toEqual([])
  const gros = banc(126)
  await expect(gros.transactions.corrigerLocuteurs(gros.commande(), () => {})).rejects.toThrow('trop d’entretiens')
  expect(gros.donnees()).toEqual([])
})

test('une publication trop volumineuse ne réserve aucun entretien', async () => {
  const b = banc(), demandes = vi.spyOn(b.coordination, 'acquireRessource')
  const fichier = structuredClone(b.fixture.entretiens[0].data)
  fichier.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(1_100_000) }] }] }
  for (const id of ['A', 'B']) b.depot.modifierHorsProtocole(`entretiens/${id}.json`, JSON.stringify(fichier))
  const attendu = JSON.stringify((await b.transactions.lireDetailsLocuteurs()).inventaire)
  await expect(b.transactions.corrigerLocuteurs({ ...b.commande(), attendu }, () => {})).rejects.toThrow('Kio')
  expect(demandes).toHaveBeenCalledExactlyOnceWith(cleRessourceBailGitLab('main', 'corpus.crp'))
  expect(b.donnees()).toEqual([])
})

test('la borne inclut les gardes des non-cibles avant de réserver les entretiens', async () => {
  const b = banc(248), demandes = vi.spyOn(b.coordination, 'acquireRessource')
  await expect(b.transactions.corrigerLocuteurs({ type: 'regrouperSelection', locuteurIds: ['a', 'b'],
    conserverId: 'a', nom: 'Réunis', uniformiserNoms: false, attendu: b.fixture.attendu() }, () => {})).rejects.toThrow('251 actions')
  expect(demandes).toHaveBeenCalledExactlyOnceWith(cleRessourceBailGitLab('main', 'corpus.crp'))
  expect(b.donnees()).toEqual([])
})

test('aperçu : toutes les sources publiées sans bail ni écriture du miroir', async () => {
  const b = banc(), avant = readFileSync(join(b.dir, 'corpus.crp'), 'utf8')
  const details = await b.transactions.lireDetailsLocuteurs()
  expect(JSON.stringify(details.inventaire)).toBe(b.fixture.attendu())
  expect(details.inventaire.notes).toHaveLength(3)
  expect(b.depot.commits).toEqual([])
  expect(readFileSync(join(b.dir, 'corpus.crp'), 'utf8')).toBe(avant)
  const chemin = 'entretiens/C.json'
  await b.depot.publierCommit('main', 'Source invalide', [{ action: 'update', file_path: chemin,
    last_commit_id: b.depot.fichiers.get(chemin)!.commitId, content: '{}' }])
  await expect(b.transactions.lireDetailsLocuteurs()).rejects.toThrow()
  expect(b.depot.commits).toHaveLength(1)
})

test('aperçus : aucun téléchargement au même commit, puis seulement le nouvel entretien et le corpus', async () => {
  const { transactions, depot, fixture, commande } = banc()
  const lire = depot.lireFichier.bind(depot)
  vi.spyOn(depot, 'lireFichier').mockImplementation(async (chemin, ref) => {
    const fichier = await lire(chemin, ref)
    return fichier && { ...fichier, blobId: fichier.commitId }
  })
  const inventorierBlobs = vi.fn(async () => new Map([...depot.fichiers].map(([p, f]) => [p.split('/').at(-1)!, f.commitId])))
  Object.assign(depot, { inventorierBlobs })
  const avant = fixture.sources()[0].contenu, local = JSON.parse(avant)
  local.participations[0].nom = 'Saisie locale'
  const session = await transactions.lireDetailsLocuteurs({ entretienId: 'A', avant, candidat: JSON.stringify(local) })
  expect(JSON.stringify(session.inventaire)).toContain('Saisie locale')
  expect(depot.lectures.size).toBe(4)
  expect(inventorierBlobs).toHaveBeenCalledTimes(1)
  inventorierBlobs.mockClear()
  depot.lectures.clear()
  expect(JSON.stringify((await transactions.lireDetailsLocuteurs()).inventaire)).toBe(fixture.attendu())
  expect(depot.lectures.size).toBe(0)
  expect(inventorierBlobs).not.toHaveBeenCalled()

  const perimee = commande(), chemin = 'entretiens/C.json'
  fixture.entretiens[2].data.participations[0].nom = 'Nouveau nom'
  const { id } = await depot.publierCommit('main', 'Nouveau nom local', [{ action: 'update', file_path: chemin,
    last_commit_id: depot.fichiers.get(chemin)!.commitId, content: fixture.sources()[2].contenu }])
  expect(JSON.stringify((await transactions.lireDetailsLocuteurs()).inventaire)).toBe(fixture.attendu())
  expect(inventorierBlobs).toHaveBeenCalledWith('entretiens', id)
  expect([...depot.lectures.keys()]).toEqual(['corpus.crp', chemin])
  depot.lectures.clear()
  await expect(transactions.corrigerLocuteurs(perimee, () => {})).rejects.toThrow('ont changé')
  // Ces identifiants de commit ne prouvent pas le contenu des fichiers.
  expect([...depot.lectures.keys()].filter(p => p.startsWith('entretiens/'))).toEqual(['entretiens/A.json', 'entretiens/B.json', chemin])
  expect(inventorierBlobs).toHaveBeenCalledTimes(2)
})

test('un accès GitLab perdu ne peut pas être remplacé par le dernier aperçu', async () => {
  const { transactions, depot } = banc()
  await transactions.lireDetailsLocuteurs()
  vi.spyOn(depot, 'resoudreTete').mockRejectedValueOnce(new Error('Accès refusé'))
  await expect(transactions.lireDetailsLocuteurs()).rejects.toThrow('Accès refusé')
})

test('renommage gardé : un seul commit, sources serveur et miroir installé seulement après confirmation', async () => {
  const b = banc(), avant = readFileSync(join(b.dir, 'corpus.crp'), 'utf8')
  b.depot.avantCommit = (actions) => { if (actions.some((a) => !a.file_path.startsWith('.sonal/'))) expect(readFileSync(join(b.dir, 'corpus.crp'), 'utf8')).toBe(avant) }
  expect(await b.transactions.corrigerLocuteurs(b.commande(), () => {})).toBe('a')
  expect(b.donnees()).toHaveLength(1)
  const actions = b.donnees()[0].actions
  expect(actions.filter((a) => a.action === 'update' && !a.file_path.startsWith('.sonal/')).map((a) => a.file_path)).toEqual(['corpus.crp', 'entretiens/A.json', 'entretiens/B.json'])
  expect(actions.some((a) => a.file_path === 'entretiens/C.json')).toBe(false)
  expect(b.depot.commits.flatMap((c) => c.actions).some((a) => a.file_path === cheminBailRessourceGitLab(cleRessourceBailGitLab('main', 'entretiens/C.json')))).toBe(false)
  expect(b.store.ouvrir().locuteurs.a.nom).toBe('Alice publiée')
  const lecture = b.store.lireEntretien('A'); expect(lecture.ok).toBe(true)
  if (!lecture.ok) throw new Error('Miroir absent')
  expect(lecture.data.participations[0].nom).toBe('Alice publiée')
  expect(lecture.data.corpsTexte).toEqual(b.fixture.entretiens[0].data.corpsTexte)
  expect(lecture.data.annotations).toEqual(b.fixture.entretiens[0].data.annotations)
  expect(b.store.lectureSeule).toBe(true)
})

test('réunion et suppression vide passent par le même commit complet sans copier les données locales', async () => {
  const b = banc()
  await b.transactions.corrigerLocuteurs({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Réunis', uniformiserNoms: false, attendu: b.fixture.attendu() }, () => {})
  expect(b.donnees()).toHaveLength(1)
  expect(b.store.ouvrir().locuteurs.b).toBeUndefined()
  const c = b.store.lireEntretien('C'); if (!c.ok) throw new Error('Source absente')
  expect(c.data.participations[0]).toEqual({ ...b.fixture.entretiens[2].data.participations[0], locuteurRef: 'a' })
  await b.transactions.corrigerLocuteurs({ type: 'supprimerVide', locuteurId: 'vide', attendu: JSON.stringify((await b.transactions.lireDetailsLocuteurs()).inventaire) }, () => {})
  expect(b.donnees()).toHaveLength(2); expect(b.store.ouvrir().locuteurs.vide).toBeUndefined()
})

test.each(['session locale', 'bail étranger', 'aperçu périmé', 'source invalide', 'source changée pendant la publication'] as const)('%s : pas de candidat installé ni de correction publiée', async (cas) => {
  const b = banc(), avant = readFileSync(join(b.dir, 'corpus.crp'), 'utf8'), commande = b.commande()
  const verifier = () => { if (cas === 'session locale') throw new Error('Fermez les entretiens') }
  if (cas === 'bail étranger') {
    const autre = new BailGitLab({ branche: 'main', depot: b.depot, identite: () => ({ userId: 'bob', machineId: 'poste-b', sessionId: 'session-b' }) })
    expect((await autre.acquireRessource(cleRessourceBailGitLab('main', 'entretiens/A.json'))).ok).toBe(true)
  }
  if (cas === 'aperçu périmé') commande.attendu = '{}'
  if (cas === 'source invalide') b.depot.modifierHorsProtocole('entretiens/C.json', '{}')
  if (cas === 'source changée pendant la publication') b.depot.avantCommit = (actions) => {
    if (actions.some((a) => !a.file_path.startsWith('.sonal/'))) b.depot.modifierHorsProtocole('entretiens/A.json', JSON.stringify({ ...b.fixture.entretiens[0].data, lastModified: '2026-11-20T00:00:00.000Z' }))
  }
  await expect(b.transactions.corrigerLocuteurs(commande, verifier)).rejects.toThrow()
  expect(b.donnees()).toEqual([])
  expect(readFileSync(join(b.dir, 'corpus.crp'), 'utf8')).toBe(avant)
})

test('un entretien sans rapport reste éditable et sa modification ne bloque pas la correction', async () => {
  const b = banc(), autre = new BailGitLab({ branche: 'main', depot: b.depot,
    identite: () => ({ userId: 'bob', machineId: 'poste-b', sessionId: 'session-b' }) })
  expect((await autre.acquireRessource(cleRessourceBailGitLab('main', 'entretiens/C.json'))).ok).toBe(true)
  const data = structuredClone(b.fixture.entretiens[2].data)
  data.notes![0].corps = 'Modification d’un collègue'
  b.depot.avantCommit = (actions) => {
    if (actions.some((a) => a.file_path === 'entretiens/A.json')) b.depot.modifierHorsProtocole('entretiens/C.json', JSON.stringify(data))
  }
  expect(await b.transactions.corrigerLocuteurs(b.commande(), () => {})).toBe('a')
  expect(JSON.parse((await b.depot.lireFichier('entretiens/C.json'))!.contenu)).toEqual(data)
  expect(b.donnees()[0].actions.some((a) => a.file_path === 'entretiens/C.json')).toBe(false)
})

test('retirer une identité vérifie les autres sources dans le commit, sans prendre leurs droits', async () => {
  const b = banc(), autre = new BailGitLab({ branche: 'main', depot: b.depot,
    identite: () => ({ userId: 'bob', machineId: 'poste-b', sessionId: 'session-b' }) })
  expect((await autre.acquireRessource(cleRessourceBailGitLab('main', 'entretiens/A.json'))).ok).toBe(true)
  await b.transactions.corrigerLocuteurs({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Réunis', uniformiserNoms: false, attendu: b.fixture.attendu() }, () => {})
  expect(b.donnees()).toHaveLength(1)
  expect(b.donnees()[0].actions.find((a) => a.file_path === 'entretiens/A.json')?.action).toBe('chmod')
  expect(b.store.ouvrir().locuteurs.b).toBeUndefined()
})

test('une nouvelle référence concurrente empêche un retrait sans écraser cette publication', async () => {
  const b = await bancAvecBilan(), data = structuredClone(b.fixture.entretiens[0].data)
  data.participations[0].rapprochementsRefuses = [{ type: 'locuteur', locuteurId: 'b' }]
  b.depot.avantCommit = (actions) => {
    if (actions.some((a) => a.file_path === 'entretiens/C.json')) b.depot.modifierHorsProtocole('entretiens/A.json', JSON.stringify(data))
  }
  await expect(b.transactions.corrigerLocuteurs({ type: 'regrouperSelection', locuteurIds: ['a', 'b'], conserverId: 'a', nom: 'Réunis', uniformiserNoms: false, attendu: b.fixture.attendu() }, () => {})).rejects.toThrow()
  expect(b.donnees()).toEqual([])
  expect(JSON.parse((await b.depot.lireFichier('corpus.crp'))!.contenu).locuteurs.b).toBeDefined()
  expect(JSON.parse((await b.depot.lireFichier('entretiens/A.json'))!.contenu)).toEqual(data)
})

test('la borne porte sur les entretiens modifiés, pas sur la taille totale du corpus', async () => {
  const b = banc(130)
  await b.transactions.corrigerLocuteurs({ type: 'supprimerVide', locuteurId: 'vide', attendu: b.fixture.attendu() }, () => {})
  expect(b.donnees()).toHaveLength(1)
  expect(b.donnees()[0].actions.filter((a) => a.action === 'update' && !a.file_path.startsWith('.sonal/')).map((a) => a.file_path)).toEqual(['corpus.crp'])
})

test('réponse perdue : publication journalisée, aucun miroir candidat et aucune nouvelle tentative aveugle', async () => {
  const b = await bancAvecBilan(), avant = readFileSync(join(b.dir, 'corpus.crp'), 'utf8')
  b.depot.avantCommit = (actions) => {
    if (actions.some((a) => !a.file_path.startsWith('.sonal/'))) {
      b.depot.echouerApresAccepter(new Error('Réponse perdue')); b.depot.rendreCommitsIllisibles()
    }
  }
  await expect(b.transactions.corrigerLocuteurs(b.commande(), () => {})).rejects.toThrow('confirmée')
  expect(b.donnees()).toHaveLength(1)
  expect(readFileSync(join(b.dir, 'corpus.crp'), 'utf8')).toBe(avant)
  expect(b.transactions.transactionReconciliee()).toBe(false)
  await expect(b.transactions.corrigerLocuteurs(b.commande(), () => {})).rejects.toThrow('résultat connu')
  expect(b.donnees()).toHaveLength(1)
  b.depot.rendreCommits(); b.lectures.mockClear()
  await b.transactions.relireCorrectionsLocuteursDansFile()
  expect(b.textes().map(([p]) => p)).toEqual(['entretiens/A.json', 'entretiens/B.json'])
  expect(b.transactions.transactionReconciliee()).toBe(true)
  expect(b.donnees()).toHaveLength(1)
})
