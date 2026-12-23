import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { CorpusStore } from '../../src/main/corpusStore'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { TransactionsCorpus } from '../../src/main/distant/transactions'
import { TablesCorrespondance } from '../../src/main/tablesCorrespondance'
import type { ClientWebDAV } from '../../src/main/webdav/client'
import { corpusReference } from '../fixtures/corpusReference'
import { bancMesurePseudo } from '../fixtures/mesurePseudoWebDAV'

const documents = [{ nom: 'voix.json', texte: JSON.stringify({ format: 'sonalpi-correspondances', version: 2,
  correspondances: ['Camille', 'Claude', 'Enquête'].map(nom => ({ nature: 'locuteur', nom, pseudo: 'Intervenant' })) }) }]
const chemin = (id: string) => `entretiens/${id}.json`
const transfert = { type: 'transfert', source: 'theme1', conserverSource: true, cible: { type: 'existante', id: 'theme3' } } as const

async function mesurer(nombre: number, port?: number) {
  const ref = corpusReference(nombre), ids = ref.manifeste.cibles.temoin
  const dir = mkdtempSync(join(tmpdir(), 'sonal-enchainement-'))
  const compteur = (geste: string) => ({ geste, ms: 0, requetes: 0, listes: 0, lectures: [] as string[], envois: [] as string[] })
  let phase = compteur('installation')
  const mesures: (typeof phase)[] = []
  async function mesurerGeste<T>(geste: string, action: () => Promise<T>) {
    phase = compteur(geste)
    mesures.push(phase)
    const debut = performance.now(), resultat = await action()
    phase.ms = Math.round(performance.now() - debut)
    return resultat
  }
  const banc = bancMesurePseudo(ref, port, (methode, fichier) => {
    phase.requetes++
    if (methode === 'PROPFIND' && fichier === 'entretiens') phase.listes++
    if (methode === 'GET' && fichier.startsWith('entretiens/')) phase.lectures.push(fichier)
    if (methode === 'PUT' && (fichier === 'corpus.crp' || fichier.startsWith('entretiens/'))) phase.envois.push(fichier)
  })
  let store: CorpusStore, tx: TransactionsCorpus | undefined
  // Un tirage lent ne doit pas faire passer une expiration pour un refus lié au compte.
  const tables = new TablesCorrespondance({ store: () => store, lecture: () => 'miroir', maintenant: () => 0 })
  function ouvrir(client: ClientWebDAV, miroir: MiroirWebDAV) {
    tx?.arreterRepriseVerrousPerimes()
    const userId = client.config.identifiants.utilisateur, magasin = new CorpusStore(miroir.dirLocal)
    magasin.lectureSeule = true
    store = magasin
    tx = new TransactionsCorpus(client, miroir, () => magasin, () => ({ userId, machineId: 'poste', sessionId: 'session' }), { verrouNatif: port === 8080 })
    return tx
  }
  const attendus = new Map(ref.entretiens.map(({ id, data }) => [id, data]))
  const catalogue = structuredClone(ref.corpus)
  async function apercu(contexte: TransactionsCorpus, geste: string, relus: string[]) {
    const { instantane, propositions } = await mesurerGeste(geste, async () => {
      const instantane = await contexte.instantaneCorrespondances()
      return { instantane, propositions: tables.preparerImportWebDAV(documents, [], instantane) }
    })
    assert.deepEqual(phase.lectures, relus.map(chemin))
    assert.equal(phase.listes, 1)
    assert.deepEqual(phase.envois, [])
    assert.deepEqual(instantane.corpus, catalogue)
    assert.equal(instantane.entretiens.length, nombre)
    for (const e of instantane.entretiens) {
      assert.ok(e.ok, e.id)
      assert.deepEqual(e.avant, attendus.get(e.id), e.id)
    }
    assert.deepEqual(propositions.indisponibles, [])
    const choix = propositions.cibles!.filter(c => ids.includes(c.entretienId))
      .map(c => ({ cibleId: c.id, action: 'remplacer' as const, etat: 'confirme' as const }))
    return () => tables.consommerImport(propositions.token, {}, choix, true)
  }
  try {
    await banc.installer()
    const premier = join(dir, 'premier'), second = join(dir, 'second')
    mkdirSync(join(premier, 'entretiens'), { recursive: true })
    for (const [p, contenu] of ref.fichiers) writeFileSync(join(premier, p), contenu)
    const a = ouvrir(banc.client, new MiroirWebDAV(banc.client, premier))
    const initial = await mesurerGeste('thème à froid', () => a.analyserOperationTheme(transfert))
    assert.deepEqual(initial.obstacles, [])
    assert.deepEqual(phase.lectures, [...attendus.keys()].map(chemin))
    const nom = 'Thème renommé'
    await mesurerGeste('catalogue', () => a.executer(() => store.modifierCategorie('theme1', { nom })))
    catalogue.codebook.theme1.nom = nom
    assert.deepEqual(phase.envois, ['corpus.crp'])
    assert.deepEqual(phase.lectures, [])
    const brouillon = ref.fichiers.get(chemin('e001'))!.replace('Camille', 'Corinne')
    writeFileSync(join(premier, chemin('e001')), brouillon)
    await apercu(a, 'import après catalogue', [])
    const analyse = await mesurerGeste('transfert après import prévisualisé', () => a.analyserOperationTheme(transfert))
    assert.deepEqual(phase.lectures, [])
    assert.deepEqual(analyse.parEntretien.filter(e => e.aModifier).map(e => e.id), ids)
    const resultat = await mesurerGeste('transfert', () => a.executerOperationTheme(analyse.operationId, transfert, { entretiens: 'tous-prevus' }))
    assert.equal(resultat.statut, 'appliquee')
    assert.deepEqual(phase.envois, ids.map(chemin))
    for (const id of ids) {
      const attendu = structuredClone(attendus.get(id)!)
      for (const annotation of attendu.annotations) if (annotation.code === 'theme1') annotation.code = 'theme3'
      attendu.lastModified = JSON.parse(readFileSync(join(premier, chemin(id)), 'utf8')).lastModified
      attendus.set(id, attendu)
    }
    const choisir = await apercu(a, 'import après transfert', ids)
    const selection = choisir()
    assert.equal(selection.choixCibles.length, ids.length)
    await mesurerGeste('import ciblé', () => a.importerCorrespondances(selection))
    assert.deepEqual(phase.envois, ids.map(chemin))
    for (const id of ids) {
      const attendu = attendus.get(id)!
      Object.assign(attendu.participations[0], { pseudo: 'Intervenant', pseudoEtat: 'confirme' })
      attendu.lastModified = JSON.parse(readFileSync(join(premier, chemin(id)), 'utf8')).lastModified
    }
    await apercu(a, 'après import', ids)
    const externe = structuredClone(attendus.get('e003')!)
    externe.participations[0].nom = 'Nom publié ailleurs'
    const avant = await banc.sonde.getTexteAvecEtag(chemin('e003'))
    await banc.sonde.putTexte(chemin('e003'), JSON.stringify(externe, null, 2), { ifMatch: avant.etag! })
    attendus.set('e003', externe)
    const ancienChoix = await apercu(a, 'après modification extérieure', ['e003'])
    assert.ok(readFileSync(join(premier, chemin('e001')), 'utf8') === brouillon)

    // Le second compte reçoit son propre miroir du dossier partagé, sans les choix du premier.
    const partage = banc.autreCompte(), miroir = new MiroirWebDAV(partage, second)
    await mesurerGeste('premier tirage du second compte', () => miroir.tirer())
    assert.deepEqual(phase.lectures.slice().sort(), [...attendus.keys()].map(chemin).sort())
    const b = ouvrir(partage, miroir)
    assert.throws(ancienChoix, /corpus a changé/)
    await mesurerGeste('refus de la sélection précédente', () => assert.rejects(b.importerCorrespondances(selection), /corpus a changé/))
    assert.equal(phase.requetes, 0)
    await apercu(b, 'import du second compte', [])
    assert.deepEqual(JSON.parse(readFileSync(join(second, 'corpus.crp'), 'utf8')), catalogue)
    for (const [id, attendu] of attendus) {
      const recu = readFileSync(join(second, chemin(id)), 'utf8')
      if (!ids.includes(id) && id !== 'e003') assert.ok(recu === ref.fichiers.get(chemin(id)), id)
      else assert.deepEqual(JSON.parse(recu), attendu, id)
    }
    mkdirSync('test-results/dimensionnement', { recursive: true })
    writeFileSync(`test-results/dimensionnement/enchainement-${nombre}-${port ?? 'simule'}.json`, JSON.stringify(mesures, null, 2))
  } finally {
    tx?.arreterRepriseVerrousPerimes()
    rmSync(dir, { recursive: true, force: true })
    await banc.nettoyer()
  }
}

test.runIf(import.meta.env.MODE === 'dimensionnement').each([120, 200])(
  'enchaînement thématiques et correspondances WebDAV sur %i membres', { timeout: 120_000 }, nombre => mesurer(nombre))

test.runIf(import.meta.env.MODE === 'dimensionnement-enchainement-nextcloud').each([8080, 8081])(
  'enchaînement avec deux comptes Nextcloud :%i', { concurrent: true, timeout: 600_000 }, port => mesurer(40, port))
