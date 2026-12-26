import { afterEach, expect, test, vi } from 'vitest'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ApercusRetraitAliasDistants } from '../../src/main/retraitAliasDistant'
import { TransactionsGitLab } from '../../src/main/gitlab/transactions'
import { fixtureSuppressionAnonGitLab } from '../fixtures/suppressionAnonGitLab'

const dossiers: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const chemin = (id: string) => `racine/entretiens/${id}.json`
async function banc(mode: 'retirer' | 'conserver' = 'retirer', membres = 3) {
  const b = fixtureSuppressionAnonGitLab(dossiers, membres)
  b.changerCorpus(c => {
    c.reglesAnon.personne.entite.push('Karin')
    c.reglesAnon.personne.pseudos = ['Claire']
  })
  for (const id of ['e1', 'e2']) b.changer(id, e => {
    for (const a of e.annotations) if (a.regle === 'personne') a.pseudo = 'Claire'
  })
  const tx = new TransactionsGitLab(b.options), apercus = new ApercusRetraitAliasDistants<TransactionsGitLab>()
  const apercu = apercus.preparer(tx, await tx.creerCorrespondances(() => []).instantane(), {
    regleAvant: b.cp().reglesAnon.personne, alias: 'Karine', mode,
  })
  expect(apercu.obstacles).toEqual([]); expect(apercu.entretiens.map(e => e.id)).toEqual(['e1', 'e2'])
  const { commande } = apercus.consommer(tx, apercu.token, true)
  b.depot.lectures.clear()
  const lectures = () => [...b.depot.lectures.keys()].filter(p => p.startsWith('racine/entretiens/'))
  const commits = () => b.depot.commits.filter(c => c.message.startsWith('Sonal retrait-alias-'))
  const publier = () => tx.retirerAlias(commande, () => {})
  return { ...b, tx, commande, publier, lectures, commits }
}

test.each(['retirer', 'conserver'] as const)('alias : %s avec gardes du commit courant, sans lire les brouillons', async mode => {
  const b = await banc(mode), source = chemin('e3')
  b.depot.deposerHorsProtocole(source, JSON.stringify(b.lire('e3')), true)
  const commitId = b.depot.fichiers.get(source)!.commitId
  writeFileSync(join(b.dir, 'entretiens/e1.json'), 'brouillon sans rapport')
  const gardes = vi.spyOn(b.depot, 'lireGardeFichier'), lectures = vi.spyOn(b.depot, 'lireFichier')
  await b.publier()
  expect(b.lectures()).toEqual([])
  const sha = lectures.mock.calls.find(([p]) => p === 'racine/corpus.crp')![1]
  expect(sha).toMatch(/^[a-f0-9]{40}$/)
  expect(gardes.mock.calls).toEqual(['e1', 'e2', 'e3'].map(id => [chemin(id), sha]))
  expect(b.commits()).toHaveLength(1)
  expect(b.commits()[0].actions).toContainEqual({ action: 'chmod', file_path: source, last_commit_id: commitId, execute_filemode: true })
  expect(b.cp().reglesAnon.personne.entite).toEqual(['Karin'])
  for (const id of ['e1', 'e2']) {
    const e = b.lire(id)
    expect(e.annotations.some(a => a.regle === 'personne')).toBe(false)
    expect(e.annotations.some(a => a.id === 'a0')).toBe(mode === 'conserver')
    expect(e.annotations.some(a => a.id === 'a3')).toBe(true)
    expect(e.definitionsAnonLocales?.some(d => d.entite.includes('Karine'))).toBe(mode === 'conserver')
  }
})

test.each(['e1', 'e3'])('modification de %s depuis le bilan : seule cette source est relue, aucun retrait', async id => {
  const b = await banc()
  b.changer(id, e => { e.participations[0].nom = 'Modification concurrente' })
  await expect(b.publier()).rejects.toThrow('a changé depuis le bilan')
  expect(b.lectures()).toEqual([chemin(id)])
  expect(b.commits()).toEqual([]); expect(b.cp().reglesAnon.personne.entite).toContain('Karine')
})

test('empreinte absente : lecture directe de la source au même commit', async () => {
  const b = await banc(), garde = vi.spyOn(b.depot, 'lireGardeFichier')
  garde.mockResolvedValueOnce({ commitId: b.depot.fichiers.get(chemin('e1'))!.commitId, executable: false })
  const lecture = vi.spyOn(b.depot, 'lireFichier')
  await b.publier()
  expect(b.lectures()).toEqual([chemin('e1')])
  expect(lecture).toHaveBeenCalledWith(chemin('e1'), garde.mock.calls[0][1])
})

test('lecture refusée après le bilan : aucune utilisation de la copie en mémoire', async () => {
  const b = await banc()
  vi.spyOn(b.depot, 'lireGardeFichier').mockRejectedValueOnce(new Error('Accès refusé'))
  await expect(b.publier()).rejects.toThrow('Accès refusé')
  expect(b.lectures()).toEqual([]); expect(b.commits()).toEqual([])
})

test('sans bilan en mémoire ni estimation, toutes les sources sont lues directement', async () => {
  const b = await banc()
  delete b.commande.tailleBilan
  const tx = new TransactionsGitLab({ ...b.options })
  await tx.retirerAlias(b.commande, () => {})
  expect(b.lectures()).toEqual(['e1', 'e2', 'e3'].map(chemin)); expect(b.commits()).toHaveLength(1)
})

test('250 actions : le retrait reste possible, toutes les non-cibles sont protégées', async () => {
  const b = await banc('retirer', 246)
  await b.publier()
  const [commit] = b.commits()
  expect(commit.actions).toHaveLength(250)
  expect(commit.actions.filter(a => a.action === 'chmod')).toHaveLength(244)
})

test('251 actions : refus sans réseau, puis contrôle du plan même si le bilan sous-estime le lot', async () => {
  const b = await banc('retirer', 247)
  await expect(b.publier()).rejects.toThrow('trop d’entretiens')
  expect(b.depot.lectures.size).toBe(0); expect(b.depot.commits).toEqual([])
  b.commande.tailleBilan = { membres: 247, cibles: 1 }
  await expect(b.publier()).rejects.toThrow('251 actions')
  expect(b.commits()).toEqual([])
})

test('un nouvel usage hors cible entre la vérification et le commit empêche tout le retrait', async () => {
  const b = await banc(), avant = b.lire('e1')
  b.depot.avantCommit = actions => {
    if (actions.some(a => a.file_path === 'racine/corpus.crp')) b.changer('e3', e => { e.annotations = avant.annotations })
  }
  await expect(b.publier()).rejects.toThrow('a changé')
  expect(b.commits()).toEqual([]); expect(b.lire('e1')).toEqual(avant)
  expect(b.cp().reglesAnon.personne.entite).toContain('Karine')
})

test('réponse perdue : la reprise vérifie les fichiers publiés sans second commit', async () => {
  const b = await banc()
  b.depot.avantCommit = actions => {
    if (actions.some(a => a.file_path === 'racine/corpus.crp')) {
      b.depot.rendreCommitsIllisibles(); b.depot.echouerApresAccepter(new Error('Réponse perdue'))
    }
  }
  await expect(b.publier()).rejects.toThrow('confirmée')
  expect(b.journal.lister()).toHaveLength(1)
  b.depot.rendreCommits(); b.depot.lectures.clear()
  await b.tx.relireCorrectionsLocuteursDansFile()
  expect(b.lectures()).toEqual([chemin('e1'), chemin('e2')])
  expect(b.journal.lister()).toEqual([]); expect(b.commits()).toHaveLength(1)
})
