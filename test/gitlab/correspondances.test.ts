import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { CorpusStore } from '../../src/main/corpusStore'
import { lireTableImport, TablesCorrespondance } from '../../src/main/tablesCorrespondance'
import { BailGitLab, cleRessourceBailGitLab } from '../../src/main/gitlab/bailGitLab'
import { CorrespondancesGitLab, MAX_ENTRETIENS_IMPORT_GITLAB } from '../../src/main/gitlab/correspondances'
import { FileOperationsContexte } from '../../src/main/gitlab/fileOperations'
import { sourcesEstimationGitLab } from '../../src/main/gitlab/bilanGitLab'
import { JournalPublicationGitLab } from '../../src/main/gitlab/journalPublication'
import { PublieurGitLab, RefusLimitePublicationGitLab } from '../../src/main/gitlab/publication'
import { reprendreOperationsGitLab } from '../../src/main/gitlab/reprise'
import { ContexteGitLab } from '../../src/main/gitlab/contexte'
import { ClientGitLab } from '../../src/main/gitlab/client'
import { TransactionsGitLab } from '../../src/main/gitlab/transactions'
import { DepotMemoire } from './depotMemoire'
import { corpusAvecEntretiens, entretienPublie } from './qualificationBanc'
import type { EntretienFichier } from '../../src/shared/format'
import type { CibleImportCorrespondance } from '../../src/shared/corpus/importCorrespondancesEntretiens'

const dossiers: string[] = []
afterEach(() => { for (const dossier of dossiers.splice(0)) rmSync(dossier, { recursive: true, force: true }) })

export function documentsCibles() {
  return [{ nom: 'synthese.json', texte: JSON.stringify({ format: 'sonalpi-correspondances', version: 2, correspondances: [
    { nature: 'texte', portee: 'texte-local', entite: ['Alias sans occurrence', 'Autre graphie'], pseudos: ['Lieu témoin'], categorie: 'LOC', etatLocal: 'declaration' },
    { nature: 'locuteur', nom: 'Karine', pseudo: 'Claire', origines: [{ entretienId: 'etranger', locuteurIndex: 99, pseudoEtat: 'confirme' }] },
  ] }) }]
}
function banc(nombre = 2) {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-correspondances-gitlab-')); dossiers.push(dir)
  const ids = Array.from({ length: nombre }, (_, i) => `e${i + 1}`)
  const corpus = corpusAvecEntretiens(Object.fromEntries(ids.map(id => [id, id])))
  const entretien = JSON.parse(entretienPublie('Texte intact')) as EntretienFichier
  entretien.participations = [{ id: "loc-1", index: 1, nom: 'Karine', valeursLoc: {}, locuteurRef: 'personne-1' }]
  writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(corpus))
  const store = new CorpusStore(dir); store.lectureSeule = true
  const depot = new DepotMemoire()
  depot.charger(new Map([['racine/corpus.crp', JSON.stringify(corpus)], ...ids.map((id) => [`racine/entretiens/${id}.json`, JSON.stringify(entretien)] as [string, string])]))
  const coordination = new BailGitLab({ branche: 'main', depot, identite: () => ({ userId: 'alice', machineId: 'poste', sessionId: 's1' }) })
  const journal = new JournalPublicationGitLab('destination', join(dir, 'operations'))
  const publication = new PublieurGitLab({ branche: 'main', depot, coordination, journal, attendre: async () => {} })
  const sessions: string[] = []
  const options = { destination: { fournisseur: 'gitlab' as const, id: 'destination', compteId: 'alice', projetId: 1, nomProjet: 'Projet', branche: 'main', racine: 'racine' }, store, depot, coordination, publication, journal, file: new FileOperationsContexte(), nouvelleOperation: () => 'import-cible' }
  const service = new CorrespondancesGitLab(options, () => sessions)
  return { dir, store, corpus, entretien, depot, coordination, journal, options, service, sessions }
}
async function preparer(b: ReturnType<typeof banc>, documents = documentsCibles(), inclure: (c: CibleImportCorrespondance) => boolean = () => true) {
  const table = lireTableImport(documents)
  const instantane = await b.service.instantane(table.ciblage)
  const tables = new TablesCorrespondance({ store: () => b.store, lecture: () => 'miroir' })
  const apercu = tables.preparerImportGitLab(table, [], instantane)
  const selection = (apercu.cibles ?? []).filter(inclure).map((c) => ({ cibleId: c.id, action: c.actionsPossibles[0], ...(c.nature === 'locuteur' ? { etat: 'confirme' as const } : {}) }))
  return { tables, apercu, preparation: tables.consommerImport(apercu.token, {}, selection, true) }
}
function commitsDonnees(b: ReturnType<typeof banc>) { return b.depot.commits.filter((c) => c.message === 'Sonal import-cible') }

const fichier = (id: string) => `racine/entretiens/${id}.json`
const seulementLocuteur = (c: CibleImportCorrespondance) => c.nature === 'locuteur'

function agrandir(b: ReturnType<typeof banc>, id: string, taille: number, dejaConforme = false) {
  const data = structuredClone(b.entretien)
  data.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(taille) }] }] }
  if (dejaConforme) Object.assign(data.participations[0], { pseudo: 'Claire', pseudoEtat: 'confirme' })
  b.depot.deposerHorsProtocole(fichier(id), JSON.stringify(data), true)
}

describe('import ciblé GitLab gardé', () => {
  test.each([
    ['V1', [{ entite_init: 'Vienne', entite_pseudo: 'Lieu' }]],
    ['V2', { format: 'sonalpi-correspondances', version: 2, correspondances: [{ nature: 'texte', portee: 'corpus', entite: ['Vienne'], pseudos: ['Lieu'] }] }],
  ] as const)('une table %s de règles communes ne lit que le catalogue publié', async (_version, contenu) => {
    const b = banc()
    const texte = JSON.stringify(contenu)
    const { apercu } = await preparer(b, [{ nom: 'communes.json', texte }])
    expect(apercu.cibles).toBeUndefined()
    expect(apercu.lignes).toMatchObject([{ etat: 'ajout' }])
    expect([...b.depot.lectures]).toEqual([['racine/corpus.crp', 1]])
    expect(b.depot.commits).toHaveLength(0)
  })

  test('ne vérifie que la sélection confirmée, même si les choix ou les autres entretiens changent ensuite', async () => {
    const b = banc(), { preparation } = await preparer(b, documentsCibles(), c => c.entretienId === 'e1' && seulementLocuteur(c))
    const autre = JSON.stringify({ ...b.entretien, lastModified: 'ailleurs' })
    b.depot.modifierHorsProtocole(fichier('e2'), autre)
    b.sessions.push('e2')
    b.depot.lectures.clear()
    const gardes = vi.spyOn(b.depot, 'lireGardeFichier'), lectures = vi.spyOn(b.depot, 'lireFichier')
    const resultat = b.service.appliquer(preparation)
    preparation.choixCibles[0].etat = 'refuse'
    preparation.choixCibles.push({ cibleId: preparation.cibles.find(c => c.nature === 'texte')!.id, action: 'ajouter' })
    expect((await resultat).entretiens).toEqual({ locuteurs: 1, definitionsLocales: 0, entretiens: 1 })
    const sha = lectures.mock.calls.find(([p]) => p.endsWith('/corpus.crp'))![1]
    expect(gardes.mock.calls).toEqual([[fichier('e1'), sha]])
    expect([...b.depot.lectures.keys()].filter(p => p.includes('/entretiens/'))).toEqual([])
    expect(JSON.parse(b.depot.fichiers.get(fichier('e1'))!.contenu).participations[0].pseudoEtat).toBe('confirme')
    expect(b.depot.fichiers.get(fichier('e2'))!.contenu).toBe(autre)
    expect(commitsDonnees(b)[0].actions).toHaveLength(4)
  })

  test('sans empreinte, télécharge seulement la cible non vérifiable au même commit', async () => {
    const b = banc(), { preparation } = await preparer(b)
    const garde = b.depot.lireGardeFichier.bind(b.depot)
    const gardes = vi.spyOn(b.depot, 'lireGardeFichier').mockImplementation(async (p, sha) => {
      const g = await garde(p, sha)
      return g && p === fichier('e1') ? { ...g, sha256: undefined } : g
    })
    const lectures = vi.spyOn(b.depot, 'lireFichier')
    await b.service.appliquer(preparation)
    expect(lectures.mock.calls.filter(([p]) => p.includes('/entretiens/'))).toEqual([[fichier('e1'), gardes.mock.calls[0][1]]])
    expect(commitsDonnees(b)).toHaveLength(1)
  })

  test('un refus de métadonnées bloque tout le groupe sans repli sur la copie locale', async () => {
    const b = banc(), { preparation } = await preparer(b)
    b.depot.lectures.clear()
    vi.spyOn(b.depot, 'lireGardeFichier').mockRejectedValueOnce(new Error('Accès refusé'))
    await expect(b.service.appliquer(preparation)).rejects.toThrow('Accès refusé')
    expect(b.depot.lectures.has(fichier('e1'))).toBe(false)
    expect(commitsDonnees(b)).toHaveLength(0)
    expect([...b.depot.fichiers.keys()].some(p => p.startsWith('.sonal/'))).toBe(false)
  })

  test('écarte un volume impossible sans réservation ni lecture', async () => {
    const b = banc()
    for (const id of ['e1', 'e2']) agrandir(b, id, 1_040_000)
    const { preparation } = await preparer(b, documentsCibles(), seulementLocuteur)
    b.depot.lectures.clear()
    const gardes = vi.spyOn(b.depot, 'lireGardeFichier')
    await expect(b.service.appliquer(preparation)).rejects.toBeInstanceOf(RefusLimitePublicationGitLab)
    expect(b.depot.lectures.size).toBe(0); expect(gardes).not.toHaveBeenCalled(); expect(b.depot.commits).toHaveLength(0)
  })

  test('une cible déjà conforme reste protégée sans compter son contenu dans le volume à envoyer', async () => {
    const b = banc()
    agrandir(b, 'e1', 1_040_000)
    agrandir(b, 'e2', 1_040_000, true)
    const { preparation } = await preparer(b, documentsCibles(), seulementLocuteur)
    expect((await b.service.appliquer(preparation)).entretiens.entretiens).toBe(1)
    expect(commitsDonnees(b)[0].actions).toContainEqual(expect.objectContaining({ action: 'chmod', file_path: fichier('e2'), execute_filemode: true }))
  })

  test('si le bilan manque, le contrôle du plan réel refuse toujours un groupe trop volumineux', async () => {
    const b = banc()
    for (const id of ['e1', 'e2']) agrandir(b, id, 1_040_000)
    const { preparation } = await preparer(b, documentsCibles(), seulementLocuteur)
    const nouveau = new CorrespondancesGitLab({ ...b.options }, () => [])
    b.depot.lectures.clear()
    await expect(nouveau.appliquer(preparation)).rejects.toBeInstanceOf(RefusLimitePublicationGitLab)
    expect(b.depot.lectures.get(fichier('e1'))).toBe(1); expect(b.depot.lectures.get(fichier('e2'))).toBe(1)
    expect(commitsDonnees(b)).toHaveLength(0)
    expect([...b.depot.fichiers.keys()].some(p => p.startsWith('.sonal/'))).toBe(false)
  })

  test('un aperçu partiel permet de choisir une cible disponible sans faire confiance au miroir', async () => {
    const b = banc()
    b.depot.fichiers.delete(fichier('e2'))
    const { preparation, apercu } = await preparer(b)
    expect(apercu.indisponibles).toMatchObject([{ id: 'e2' }])
    expect(sourcesEstimationGitLab(b.options)).toBeUndefined()
    b.depot.lectures.clear()
    const bilan = await b.service.appliquer(preparation)
    expect(bilan.entretiens.entretiens).toBe(1)
    expect(b.depot.lectures.get(fichier('e1'))).toBe(1)
    expect(b.depot.lectures.has(fichier('e2'))).toBe(false)
  })

  test('lit le serveur et publie deux entretiens avec trois baux dans un seul commit', async () => {
    const b = banc()
    const { preparation } = await preparer(b)
    const bilan = await b.service.appliquer(preparation)
    expect(bilan.entretiens).toEqual({ definitionsLocales: 2, locuteurs: 2, entretiens: 2 })
    expect(commitsDonnees(b)).toHaveLength(1)
    expect(commitsDonnees(b)[0].actions).toHaveLength(6)
    const apres = JSON.parse(b.depot.fichiers.get('racine/entretiens/e1.json')!.contenu)
    expect(apres.corpsTexte).toEqual(b.entretien.corpsTexte)
    expect(apres.annotations).toEqual(b.entretien.annotations)
    expect(apres.participations[0]).toMatchObject({ id: "loc-1", index: 1, nom: 'Karine', locuteurRef: 'personne-1', pseudo: 'Claire', pseudoEtat: 'confirme' })
    expect(apres.definitionsAnonLocales[0]).toMatchObject({ entite: ['Alias sans occurrence', 'Autre graphie'], categorie: 'LOC' })
    expect(b.journal.lister()).toEqual([])
    const reprise = await preparer(b)
    expect((await b.service.appliquer(reprise.preparation)).entretiens.entretiens).toBe(0)
    expect(commitsDonnees(b)).toHaveLength(1)
  })
  test('définitions partagées et cibles sont préparées avant le même commit', async () => {
    const b = banc(); const docs = documentsCibles()
    const table = JSON.parse(docs[0].texte)
    table.correspondances.push({ nature: 'texte', portee: 'corpus', entite: ['Définition partagée'], pseudos: ['Pseudo partagé'] })
    docs[0].texte = JSON.stringify(table)
    const { preparation } = await preparer(b, docs)
    const bilan = await b.service.appliquer(preparation)
    expect(bilan.ajouts).toBe(1); expect(bilan.ignores).toBe(0)
    expect(commitsDonnees(b)).toHaveLength(1)
    expect(commitsDonnees(b)[0].actions[0].action).toBe('update')
    expect(Object.values(JSON.parse(b.depot.fichiers.get('racine/corpus.crp')!.contenu).reglesAnon)).toEqual([expect.objectContaining({ entite: ['Définition partagée'] })])
    const autre = banc()
    table.correspondances[2].entite = ['Alias sans occurrence', 'Autre graphie']
    docs[0].texte = JSON.stringify(table)
    await expect(autre.service.appliquer((await preparer(autre, docs)).preparation)).rejects.toThrow('une seule portée')
    expect(commitsDonnees(autre)).toHaveLength(0)
  })
  test('cache GitLab : confirmation explicite, copie publique sans autorité et cible forgée refusée', async () => {
    const b = banc(); const { tables } = await preparer(b)
    const suivant = tables.preparerImportGitLab(lireTableImport(documentsCibles()), [], await b.service.instantane())
    expect(() => tables.consommerImport(suivant.token, {}, [{ cibleId: suivant.cibles![0].id, action: 'ajouter' }], false)).toThrow('Confirmez explicitement')
    const { apercu, preparation } = await preparer(b)
    apercu.lignes[0].pseudos = ['Altération publique']
    await b.service.appliquer(preparation)
    expect(JSON.parse(b.depot.fichiers.get('racine/entretiens/e1.json')!.contenu).definitionsAnonLocales[0].pseudos).toEqual(['Lieu témoin'])
    const n = b.depot.commits.length
    const forge = (await preparer(b)).preparation
    forge.choixCibles.push({ cibleId: 'forgee', action: 'ajouter' })
    await expect(b.service.appliquer(forge)).rejects.toThrow('Cible inconnue')
    expect(b.depot.commits).toHaveLength(n)
  })
  test('refuse une session locale et récupérable avant toute acquisition', async () => {
    const b = banc(); const { preparation } = await preparer(b)
    b.sessions.push('e1')
    await expect(b.service.appliquer(preparation)).rejects.toThrow('sessions locales ou récupérables')
    expect(b.depot.commits).toHaveLength(0)
  })
  test('refuse le bail tiers et rend les droits déjà acquis sans publication', async () => {
    const b = banc(); const { preparation } = await preparer(b)
    const bob = new BailGitLab({ branche: 'main', depot: b.depot, identite: () => ({ userId: 'bob', machineId: 'autre', sessionId: 's2' }) })
    await bob.acquireRessource(cleRessourceBailGitLab('main', 'racine/entretiens/e2.json'))
    await expect(b.service.appliquer(preparation)).rejects.toThrow('tenu par un autre poste')
    expect(commitsDonnees(b)).toHaveLength(0)
    expect((await bob.acquireRessource(cleRessourceBailGitLab('main', 'racine/corpus.crp'))).ok).toBe(true)
  })
  test.each(['racine/corpus.crp', 'racine/entretiens/e2.json'])('refuse la version modifiée après aperçu : %s', async (chemin) => {
    const b = banc(); const { preparation } = await preparer(b)
    const data = JSON.parse(b.depot.fichiers.get(chemin)!.contenu); data.lastModified = 'nouvelle-version'
    b.depot.modifierHorsProtocole(chemin, JSON.stringify(data))
    await expect(b.service.appliquer(preparation)).rejects.toThrow('a changé depuis l’aperçu')
    expect(commitsDonnees(b)).toHaveLength(0)
  })
  test('une garde perdue juste avant envoi refuse tout le groupe', async () => {
    const b = banc(); const { preparation } = await preparer(b)
    b.depot.avantCommit = (actions) => {
      if (actions.some((a) => a.file_path === 'racine/entretiens/e2.json')) {
        b.depot.modifierHorsProtocole('racine/entretiens/e2.json', JSON.stringify({ ...b.entretien, lastModified: 'autre' }))
      }
    }
    await expect(b.service.appliquer(preparation)).rejects.toThrow('refusée')
    expect(commitsDonnees(b)).toHaveLength(0)
    expect(JSON.parse(b.depot.fichiers.get('racine/entretiens/e1.json')!.contenu)).toEqual(b.entretien)
  })
  test('réponse perdue réconciliée sans second commit', async () => {
    const b = banc(); const { preparation } = await preparer(b)
    b.depot.avantCommit = (actions) => { if (actions.some((a) => a.file_path === 'racine/entretiens/e1.json')) b.depot.echouerApresAccepter(new Error('réponse perdue')) }
    await b.service.appliquer(preparation)
    expect(commitsDonnees(b)).toHaveLength(1)
    expect(b.journal.lister()).toEqual([])
  })
  test('résultat inconnu conservé en journal privé ; reprise sans rejeu après redémarrage', async () => {
    const b = banc(); const { preparation } = await preparer(b)
    b.depot.avantCommit = (actions) => { if (actions.some((a) => a.file_path === 'racine/entretiens/e1.json')) { b.depot.echouerApresAccepter(new Error('réponse perdue')); b.depot.rendreCommitsIllisibles() } }
    await expect(b.service.appliquer(preparation)).rejects.toThrow('indéterminée')
    expect(b.journal.lister()).toHaveLength(1)
    expect(sourcesEstimationGitLab(b.options)?.entretien('e1')).toBe(JSON.stringify(b.entretien))
    const entree = b.journal.lister()[0]
    expect(entree.version).toBe(5); expect(entree.droits).toHaveLength(3)
    if (process.platform !== 'win32') expect(statSync(join(b.dir, 'operations', 'candidates', entree.candidat)).mode & 0o777).toBe(0o600)
    await expect(b.service.appliquer(preparation)).rejects.toThrow('reste à réconcilier')
    const contexte = new ContexteGitLab('destination', b.store, { dirLocal: b.dir } as never, vi.fn(), new TransactionsGitLab(b.options))
    await expect(contexte.ouvrirSessionEntretien('e1')).rejects.toThrow('reste à réconcilier')
    b.depot.rendreCommits()
    const coordination = new BailGitLab({ branche: 'main', depot: b.depot, identite: () => ({ userId: 'alice', machineId: 'poste', sessionId: 'relance' }) })
    await reprendreOperationsGitLab({ depot: b.depot, coordination, journal: b.journal, dirMiroir: b.dir })
    expect(b.journal.lister()).toEqual([]); expect(commitsDonnees(b)).toHaveLength(1)
    expect(readFileSync(join(b.dir, 'corpus.crp'), 'utf8')).not.toContain('Alias sans occurrence')
  })
  test('le contexte empêche une ouverture pendant le ciblage et conserve les candidats récupérables', async () => {
    const b = banc(); const { preparation } = await preparer(b)
    const ouvrirSession = vi.fn()
    const recuperables: string[] = []
    const contexte = new ContexteGitLab('destination', b.store, { dirLocal: b.dir } as never, ouvrirSession,
      new TransactionsGitLab(b.options), undefined, undefined, {
        client: new ClientGitLab({ urlInstance: 'https://gitlab.example.org', projetId: 1, autorisation: { type: 'jeton-prive', jeton: 'test' } }),
        branche: 'main', racine: 'racine', cheminsRecuperables: recuperables,
      })
    const publication = contexte.importerCorrespondances(preparation)
    await expect(contexte.ouvrirSessionEntretien('e1')).rejects.toThrow('import ciblé est en cours')
    await expect(contexte.ouvrirSession('directe', 'entretiens/e2.json')).rejects.toThrow('import ciblé est en cours')
    expect(ouvrirSession).not.toHaveBeenCalled()
    await publication
    const suivante = await preparer(b)
    recuperables.push('entretiens/e2.json')
    await expect(contexte.importerCorrespondances(suivante.preparation)).rejects.toThrow('récupérables')
  })
  test('124 petits entretiens tiennent dans un seul commit de 250 actions', async () => {
    const b = banc(124), { preparation } = await preparer(b, documentsCibles(), seulementLocuteur)
    const resultat = await b.service.appliquer(preparation)
    expect(resultat.entretiens).toMatchObject({ locuteurs: 124, entretiens: 124 })
    expect(commitsDonnees(b)).toHaveLength(1)
    expect(commitsDonnees(b)[0].actions).toHaveLength(250)
    expect(b.journal.lister()).toEqual([])
  })
  test('limite annoncée refuse avant acquisition', async () => {
    const b = banc(); const { preparation } = await preparer(b)
    for (let i = 0; i < MAX_ENTRETIENS_IMPORT_GITLAB; i++) {
      const cible = { ...preparation.cibles[0], id: `c-${i}`, entretienId: `e-${i}` }
      preparation.cibles.push(cible); preparation.choixCibles.push({ cibleId: cible.id, action: 'ajouter' })
    }
    await expect(b.service.appliquer(preparation)).rejects.toThrow('limité à')
    expect(b.depot.commits).toHaveLength(0)
  })
})
