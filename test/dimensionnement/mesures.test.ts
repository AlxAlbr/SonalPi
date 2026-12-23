import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { test, vi } from 'vitest'
import { CorpusStore } from '../../src/main/corpusStore'
import { RenommagesAnon } from '../../src/main/renommagesAnon'
import { TablesCorrespondance } from '../../src/main/tablesCorrespondance'
import { ApercusRetraitAliasDistants } from '../../src/main/retraitAliasDistant'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import * as copies from '../../src/main/distant/copieBilan'
import { empreinteBlobMigration } from '../../src/main/gitlab/suiviMigration'
import { inventorierLocuteurs } from '../../src/shared/corpus/inventaireLocuteurs'
import type { CommandeCorrectionLocuteurs } from '../../src/shared/corpus/contratsLocuteurs'
import type { DemandeOperationTheme } from '../../src/shared/corpus/themes'
import { TransactionsCorpus } from '../../src/main/distant/transactions'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { BailGitLab, cleRessourceBailGitLab } from '../../src/main/gitlab/bailGitLab'
import { FileOperationsContexte } from '../../src/main/gitlab/fileOperations'
import { JournalPublicationGitLab } from '../../src/main/gitlab/journalPublication'
import { mesurerCorpsPublication, PublieurGitLab, RefusLimitePublicationGitLab } from '../../src/main/gitlab/publication'
import { TransactionsGitLab } from '../../src/main/gitlab/transactions'
import type { EntretienFichier } from '../../src/shared/format'
import { DepotMemoire } from '../gitlab/depotMemoire'
import { ServeurWebDAVMemoire } from '../webdav/serveurWebdavMemoire'
import { corpusReference, type CorpusReference } from '../fixtures/corpusReference'
import { bancMesurePseudo } from '../fixtures/mesurePseudoWebDAV'
import { simulerVersionsWebDAV } from '../fixtures/versionsWebDAV'

// Compter les remplacements réels, même si le journal est effacé à la fin de la transaction.
const journaux = vi.hoisted(() => [] as number[])
const journauxParChemin = vi.hoisted(() => new Map<string, number[]>())
vi.mock('node:fs', async original => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, renameSync: (...args: Parameters<typeof fs.renameSync>) => {
    fs.renameSync(...args)
    const chemin = String(args[1]).replace(/\.plan-[a-f0-9]{64}\.json$/, '.plan.json')
    journauxParChemin.get(chemin)?.push(fs.statSync(args[1]).size)
    if (/\.(transaction-fichiers|corrections-locuteurs-webdav(?:\.plan-[a-f0-9]{64})?)\.json$/.test(String(args[1]))) {
      journaux.push(fs.statSync(args[1]).size)
    }
  } }
})

const sortie = 'test-results/dimensionnement'
const identite = () => ({ userId: 'test', machineId: 'poste', sessionId: 'session' })
const nom = 'Nom corrigé'
type Cible = keyof CorpusReference['manifeste']['cibles']

function bancGitLab(dir: string, store: CorpusStore, ref: CorpusReference) {
  const depot = new DepotMemoire()
  depot.charger(ref.fichiers)
  const coordination = new BailGitLab({ branche: 'main', depot, identite })
  const droits = vi.spyOn(coordination, 'acquireRessource')
  const journal = new JournalPublicationGitLab('reference', join(dir, 'journal'), undefined,
    { chemin: 'corpus.crp', resourceHash: cleRessourceBailGitLab('main', 'corpus.crp') })
  const publication = new PublieurGitLab({ branche: 'main', depot, coordination, journal })
  const tx = new TransactionsGitLab({ store, depot, coordination, publication, journal, file: new FileOperationsContexte(),
    destination: { fournisseur: 'gitlab', id: 'reference', projetId: 1, compteId: 'test', nomProjet: 'Mesure', branche: 'main', racine: '' } })
  return { tx, depot, lire: (chemin: string) => depot.fichiers.get(chemin)?.contenu,
    cheminsLus: () => [...depot.lectures.keys()].filter(p => p.startsWith('entretiens/')),
    compteurs() {
      const commits = depot.commits.filter(c => c.actions.some(a => !a.file_path.startsWith('.sonal/')))
      return { lecturesEntretiens: [...depot.lectures].reduce((n, [p, count]) => n + (p.startsWith('entretiens/') ? count : 0), 0),
        demandesDroits: droits.mock.calls.length, commitsMetier: commits.length,
        actions: commits.reduce((n, c) => n + c.actions.length, 0),
        octetsCommits: commits.reduce((n, c) => n + mesurerCorpsPublication('main', c.message, c.actions), 0) }
    } }
}

type OuvrirWebDAV = (client: ClientWebDAV, poste?: ReturnType<typeof identite>, natif?: boolean) => TransactionsCorpus

function bancWebDAV(ref: CorpusReference, ouvrir: OuvrirWebDAV) {
  const serveur = new ServeurWebDAVMemoire()
  serveur.creerDossierRelatif('verrous')
  const dernierModifie = 'Wed, 01 Jan 2025 12:00:00 GMT'
  for (const [chemin, contenu] of ref.fichiers) serveur.poser(chemin, contenu, dernierModifie)
  const envois: string[] = [], lectures: string[] = []
  let perdreNumero: number | undefined, listesVersions = 0
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, async (input, init) => {
    const reponse = await serveur.fetch(input, init)
    const chemin = new URL(String(input)).pathname
    if (init?.method === 'GET') reponse.headers.set('Date', 'Wed, 01 Jan 2025 12:00:02 GMT')
    if (init?.method === 'PUT' && chemin.includes('/entretiens/')) {
      envois.push(chemin)
      if (envois.length === perdreNumero && reponse.ok) throw new Error('Retour perdu après publication')
    }
    return reponse
  })
  // Ne pas garder les réponses complètes en mémoire pendant les campagnes de mesure.
  const lire = client.getTexteAvecEtag.bind(client)
  client.getTexteAvecEtag = (...args) => {
    if (args[0].startsWith('entretiens/')) lectures.push(args[0])
    return lire(...args)
  }
  // Le serveur mémoire n’envoie pas les permissions Nextcloud dans son inventaire.
  client.propfind = async (dossier, droits) => {
    assert.equal(dossier, 'entretiens'); assert.equal(droits, true)
    listesVersions++
    return ref.entretiens.map(({ id }) => ({ chemin: `${id}.json`, dossier: false, lectureAutorisee: true,
      dernierModifie, etag: serveur.etagDe(`entretiens/${id}.json`) ?? null }))
  }
  const recreer = () => ouvrir(client)
  return { tx: recreer(), recreer, client, serveur, envois, perdre: (numero: number) => { perdreNumero = numero },
    lire: (chemin: string) => serveur.contenuDe(chemin),
    cheminsLus: () => lectures,
    compteurs: () => ({ lecturesEntretiens: lectures.length, listesVersions }) }
}

async function enDossier<T>(ref: CorpusReference, action: (dir: string, store: CorpusStore, ouvrir: OuvrirWebDAV) => Promise<T>) {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-reference-'))
  let tx: TransactionsCorpus | undefined
  try {
    mkdirSync(join(dir, 'entretiens')); mkdirSync(join(dir, 'journal'))
    for (const [chemin, contenu] of ref.fichiers) writeFileSync(join(dir, chemin), contenu)
    const store = new CorpusStore(dir)
    return await action(dir, store, (client, poste = identite(), natif = false) => {
      tx?.arreterRepriseVerrousPerimes()
      tx = new TransactionsCorpus(client, new MiroirWebDAV(client, dir), () => store, () => poste, { verrouNatif: natif })
      return tx
    })
  } finally {
    // L’autorisation de reprise retient le corpus en mémoire tant qu’il reste ouvert.
    tx?.arreterRepriseVerrousPerimes()
    vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true })
  }
}

async function mesurerCorrection(ref: CorpusReference, fournisseur: 'local' | 'gitlab' | 'webdav', locuteurId: Cible, interruption = false) {
  return enDossier(ref, async (dir, store, ouvrir) => {
    const git = fournisseur === 'gitlab' ? bancGitLab(dir, store, ref) : undefined
    const dav = fournisseur === 'webdav' ? bancWebDAV(ref, ouvrir) : undefined
    const lire = git?.lire ?? dav?.lire ?? ((chemin: string) => readFileSync(join(dir, chemin), 'utf8'))
    const cibles = ref.manifeste.cibles[locuteurId]
    let phase = 'aperçu', resultat = 'réussi', msApercu: number | undefined, msReprise: number | undefined
    journaux.length = 0
    const debut = performance.now()
    try {
      const details = git ? await git.tx.lireDetailsLocuteurs() : dav ? await dav.tx.lireDetailsLocuteursCorrection() : store.detailsLocuteursInventaire()
      msApercu = Math.round(performance.now() - debut)
      phase = 'publication'
      const commande = { type: 'renommerGlobal' as const, locuteurId, nom, attendu: JSON.stringify(details.inventaire) }
      if (git) await git.tx.corrigerLocuteurs(commande, () => {})
      else if (dav && interruption) {
        const milieu = Math.floor(cibles.length / 2)
        dav.perdre(milieu)
        await assert.rejects(dav.tx.corrigerLocuteurs(commande), /doit être vérifié/)
        phase = 'reprise après réponse perdue'
        const debutReprise = performance.now(), reprise = dav.recreer()
        const suivi = reprise.lireSuiviCorrectionLocuteurs()!
        assert.equal(suivi.etat, 'a-verifier')
        await reprise.reconcilierCorrectionLocuteurs(suivi.operationId)
        assert.equal(dav.envois.length, milieu)
        await reprise.reprendreCorrectionLocuteurs(suivi.operationId)
        assert.equal(reprise.lireSuiviCorrectionLocuteurs(), null)
        msReprise = Math.round(performance.now() - debutReprise)
      } else if (dav) await dav.tx.corrigerLocuteurs(commande)
      else store.corrigerLocuteurs(commande)
    } catch (e) {
      if (git && e instanceof RefusLimitePublicationGitLab) resultat = 'limite de publication'
      else if (git && e instanceof Error && e.message.includes('trop d’entretiens pour un seul envoi')) resultat = 'limite d’actions'
      else throw e
    }
    const msTotal = Math.round(performance.now() - debut)
    const mesures = { fournisseur, geste: `renommer ${locuteurId}`, cibles: cibles.length, phase, resultat, msApercu, msTotal, msReprise,
      ...git?.compteurs(), ...dav?.compteurs(), ...(!git && { journaux: journaux.length,
        picJournal: Math.max(0, ...journaux), cumulJournal: journaux.reduce((a, b) => a + b, 0) }) }
    const succes = resultat === 'réussi'
    if (git && !succes) {
      assert.equal(git.compteurs().demandesDroits, 1, 'Seul le corpus est réservé avant un refus prévisible.')
      assert.equal(git.compteurs().commitsMetier, 0)
    }
    if (git && locuteurId === 'temoin') assert.ok(succes, 'Les trois cibles doivent tenir dans un commit.')
    if (dav) {
      assert.ok(succes && journaux.length > 0)
      assert.equal(dav.envois.length, cibles.length)
      assert.equal(new Set(dav.envois).size, cibles.length)
      assert.equal(dav.compteurs().listesVersions, 2)
      if (!interruption) assert.equal(dav.compteurs().lecturesEntretiens, ref.manifeste.nombre + 2 * cibles.length)
      assert.ok(journaux.reduce((a, b) => a + b, 0) < ref.manifeste.octets * (locuteurId === 'temoin' ? 0.25 : 3))
    }
    if (!succes) assert.equal(lire('corpus.crp'), ref.fichiers.get('corpus.crp'))
    else assert.equal(JSON.parse(lire('corpus.crp')!).locuteurs[locuteurId].nom, nom)
    for (const { id } of ref.entretiens) {
      const chemin = `entretiens/${id}.json`, avant = ref.fichiers.get(chemin)!, apres = lire(chemin)!
      if (!succes || !cibles.includes(id)) assert.ok(avant === apres, `Modification inattendue : ${id}`)
      else {
        const data = JSON.parse(apres) as EntretienFichier
        assert.equal(data.participations.find(p => p.locuteurRef === locuteurId)?.nom, nom)
      }
    }
    return mesures
  })
}

async function mesurerRetraitIdentite(ref: CorpusReference, absorber: Cible | 'vide') {
  const conserverId = absorber === 'enqueteur' ? 'second' : 'personne-e001'
  const cibles = absorber === 'vide' ? [] : ref.manifeste.cibles[absorber]
  if (absorber === 'vide') ref.corpus.locuteurs.vide = { id: 'vide', nom: 'Sans entretien' }
  ref.fichiers.set('corpus.crp', JSON.stringify(ref.corpus, null, 2))
  return enDossier(ref, async (dir, _store, ouvrir) => {
    const b = bancWebDAV(ref, ouvrir)
    const attendu = JSON.stringify((await b.tx.lireDetailsLocuteursCorrection()).inventaire)
    const avant = b.compteurs(), debut = performance.now()
    if (absorber === 'vide') await b.tx.corrigerLocuteurs({ type: 'supprimerVide', locuteurId: absorber, attendu })
    else await b.tx.corrigerLocuteurs({ type: 'regrouperSelection', locuteurIds: [conserverId, absorber], conserverId, nom, uniformiserNoms: false, attendu })
    const ms = Math.round(performance.now() - debut), apres = b.compteurs()
    const lectures = apres.lecturesEntretiens - avant.lecturesEntretiens, listes = apres.listesVersions - avant.listesVersions
    assert.equal(b.tx.lireSuiviCorrectionLocuteurs(), null)
    assert.equal(b.envois.length, cibles.length)
    assert.equal(lectures, 3 * cibles.length)
    assert.equal(listes, absorber === 'vide' ? 3 : 4)
    const corpus = JSON.parse(b.lire('corpus.crp')!), resultat = structuredClone(ref.corpus)
    delete resultat.locuteurs[absorber]
    if (absorber !== 'vide') resultat.locuteurs[conserverId].nom = nom
    if (absorber === 'temoin') {
      resultat.cas!.suivi.regles = [{ type: 'locuteurs', membres: [{ locuteurId: conserverId, inclureEnqueteurs: false }] }]
      resultat.cas!.suivi.modifieLe = corpus.cas.suivi.modifieLe
    }
    for (const id of cibles) resultat.membership[id].lastModified = corpus.membership[id].lastModified
    assert.deepEqual(corpus, resultat)
    for (const { id, data } of ref.entretiens) {
      const chemin = `entretiens/${id}.json`, distant = b.lire(chemin)!
      if (!cibles.includes(id)) { assert.ok(distant === ref.fichiers.get(chemin), chemin); continue }
      const recu = JSON.parse(distant), cible = structuredClone(data)
      cible.participations.find(p => p.locuteurRef === absorber)!.locuteurRef = conserverId
      cible.lastModified = corpus.membership[id].lastModified
      assert.deepEqual(recu, cible)
      assert.ok(readFileSync(join(dir, chemin), 'utf8') === distant)
    }
    return { absorber, cibles: cibles.length, lectures, listes, ms }
  })
}

test.runIf(import.meta.env.MODE === 'dimensionnement').each([120, 200])('retraits d’identités WebDAV sur %i entretiens', { timeout: 180_000 }, async nombre => {
  const mesures = []
  for (const cible of ['vide', 'temoin', 'enqueteur'] as const) mesures.push(await mesurerRetraitIdentite(corpusReference(nombre), cible))
  mkdirSync(sortie, { recursive: true })
  writeFileSync(join(sortie, `identites-${nombre}.json`), JSON.stringify(mesures, null, 2))
})

async function mesurerCreationIdentites(ref: CorpusReference, locuteurId: Cible, geste: 'dissocierSelection' | 'individualiserSelection') {
  const ids = ref.manifeste.cibles[locuteurId], dissocier = geste === 'dissocierSelection'
  const index = locuteurId === 'temoin' ? 1 : 0
  const participations = (dissocier ? ids.slice(0, 1) : ids).map(entretienId => ({ entretienId, participationId: `voix-${index}` }))
  if (!dissocier) {
    for (const { id, data } of ref.entretiens) {
      if (!ids.includes(id)) continue
      const p = data.participations[index]
      p.locuteurRef = null; p.associationRetiree = true
      ref.fichiers.set(`entretiens/${id}.json`, JSON.stringify(data, null, 2))
    }
  }
  return enDossier(ref, async (dir, _store, ouvrir) => {
    const b = bancWebDAV(ref, ouvrir)
    const attendu = JSON.stringify((await b.tx.lireDetailsLocuteursCorrection()).inventaire)
    const avant = b.compteurs(), debut = performance.now()
    const selection = await b.tx.corrigerLocuteurs(dissocier ? { type: 'dissocierSelection', locuteurId, participations, attendu }
      : { type: 'individualiserSelection', participations, attendu })
    const ms = Math.round(performance.now() - debut), apres = b.compteurs()
    const lectures = apres.lecturesEntretiens - avant.lecturesEntretiens, listes = apres.listesVersions - avant.listesVersions
    assert.equal(b.tx.lireSuiviCorrectionLocuteurs(), null)
    assert.equal(b.envois.length, ids.length)
    assert.equal(lectures, 2 * ids.length)
    assert.equal(listes, 2)
    const corpus = JSON.parse(b.lire('corpus.crp')!), resultat = structuredClone(ref.corpus)
    const crees = new Set<string>()
    const premier = JSON.parse(b.lire(`entretiens/${ids[0]}.json`)!).participations[index].locuteurRef
    assert.equal(selection, dissocier ? locuteurId : premier)
    for (const { id, data } of ref.entretiens) {
      const chemin = `entretiens/${id}.json`, distant = b.lire(chemin)!
      if (!ids.includes(id)) { assert.ok(distant === ref.fichiers.get(chemin), chemin); continue }
      const recu = JSON.parse(distant), cible = structuredClone(data), p = cible.participations[index]
      if (id === ids[0] || !dissocier) {
        const nouveau = recu.participations[index].locuteurRef
        assert.ok(nouveau && !Object.hasOwn(resultat.locuteurs, nouveau))
        crees.add(nouveau); resultat.locuteurs[nouveau] = { id: nouveau, nom: p.nom }
        p.locuteurRef = nouveau; delete p.associationRetiree
      }
      if (dissocier) p.rapprochementsRefuses = [{ type: 'locuteur', locuteurId: id === ids[0] ? locuteurId : premier }]
      resultat.membership[id].lastModified = cible.lastModified = recu.lastModified
      assert.deepEqual(recu, cible)
      assert.ok(readFileSync(join(dir, chemin), 'utf8') === distant)
    }
    assert.equal(crees.size, participations.length)
    assert.deepEqual(corpus, resultat)
    return { geste, selection: participations.length, cibles: ids.length, lectures, listes, ms }
  })
}

test.runIf(import.meta.env.MODE === 'dimensionnement').each([120, 200])('créations d’identités WebDAV sur %i entretiens', { timeout: 180_000 }, async nombre => {
  const mesures = []
  for (const cible of ['temoin', 'enqueteur'] as const) {
    for (const geste of ['dissocierSelection', 'individualiserSelection'] as const) {
      mesures.push(await mesurerCreationIdentites(corpusReference(nombre), cible, geste))
    }
  }
  mkdirSync(sortie, { recursive: true })
  writeFileSync(join(sortie, `creations-${nombre}.json`), JSON.stringify(mesures, null, 2))
})

const gestesDetails = ['ecarter', 'retablir', 'retablir-groupe', 'reprendre'] as const
async function mesurerDetailsLocuteurs(ref: CorpusReference, geste: typeof gestesDetails[number]) {
  const groupe = geste === 'retablir-groupe', index = groupe ? 0 : 1
  const reference = { entretienId: groupe ? 'e001' : 'e002', participationId: `voix-${index}` }
  const autre = { entretienId: groupe ? 'e004' : 'e001', participationId: reference.participationId }
  const cible = { type: 'locuteur' as const, locuteurId: groupe ? 'second' : 'personne-e001' }
  const origine = { type: 'locuteur' as const, locuteurId: groupe ? 'enqueteur' : 'temoin' }
  const tiers = { type: 'locuteur' as const, locuteurId: 'personne-e003' }
  const source = { entretienId: 'e017', participationId: 'voix-1' }
  const cibles = new Set(groupe ? [...ref.manifeste.cibles.enqueteur.slice(0, -1), autre.entretienId]
    : geste === 'reprendre' ? [reference.entretienId] : [reference.entretienId, autre.entretienId])
  for (const { id, data } of ref.entretiens) {
    const p = data.participations[index]
    if (geste === 'reprendre') {
      if (id === reference.entretienId) p.valeursLoc.equipe = 'jour'
      else if (id === source.entretienId) {
        p.pseudo = 'Pseudonyme source'; p.interviewer = true; p.valeursLoc.equipe = 'nuit'
      } else continue
    } else {
      if (!cibles.has(id)) continue
      p.rapprochementsRefuses = geste === 'ecarter' ? [tiers] : [tiers, id === autre.entretienId ? origine : cible]
    }
    ref.fichiers.set(`entretiens/${id}.json`, JSON.stringify(data, null, 2))
  }
  return enDossier(ref, async (dir, _store, ouvrir) => {
    const b = bancWebDAV(ref, ouvrir)
    const attendu = JSON.stringify((await b.tx.lireDetailsLocuteursCorrection()).inventaire)
    const commande: CommandeCorrectionLocuteurs = geste === 'reprendre'
      ? { type: 'reprendreInformations', reference, source, choix: { pseudo: true, variables: ['equipe'], remplacer: true }, attendu }
      : geste === 'ecarter' ? { type: 'ecarterRapprochement', reference, cible: autre, attendu }
        : { type: 'retablirRapprochement', reference, cible, attendu }
    const avant = b.compteurs(), debut = performance.now()
    await b.tx.corrigerLocuteurs(commande)
    const ms = Math.round(performance.now() - debut), apres = b.compteurs()
    const lectures = apres.lecturesEntretiens - avant.lecturesEntretiens, listes = apres.listesVersions - avant.listesVersions
    assert.equal(b.tx.lireSuiviCorrectionLocuteurs(), null)
    assert.equal(b.envois.length, cibles.size)
    assert.equal(lectures, 2 * cibles.size)
    assert.equal(listes, 2)
    const chemins = [...cibles].map(id => `entretiens/${id}.json`)
    assert.deepEqual(b.cheminsLus().slice(avant.lecturesEntretiens).sort(), [...chemins, ...chemins].sort())
    const resultat = structuredClone(ref.corpus)
    for (const { id, data } of ref.entretiens) {
      const chemin = `entretiens/${id}.json`, distant = b.lire(chemin)!
      if (!cibles.has(id)) { assert.ok(distant === ref.fichiers.get(chemin), chemin); continue }
      const recu = JSON.parse(distant), copie = structuredClone(data), p = copie.participations[index]
      if (geste === 'reprendre') {
        p.pseudo = 'Pseudonyme source'; p.pseudoEtat = 'confirme'; p.valeursLoc.equipe = 'nuit'
      } else p.rapprochementsRefuses = geste === 'ecarter' ? [tiers, id === autre.entretienId ? origine : cible] : [tiers]
      resultat.membership[id].lastModified = copie.lastModified = recu.lastModified
      assert.deepEqual(recu, copie)
      assert.ok(readFileSync(join(dir, chemin), 'utf8') === distant)
    }
    assert.deepEqual(JSON.parse(b.lire('corpus.crp')!), resultat)
    return { geste, cibles: cibles.size, lectures, listes, ms }
  })
}

test.runIf(import.meta.env.MODE === 'dimensionnement').each([120, 200])('détails des locuteurs WebDAV sur %i entretiens', { timeout: 180_000 }, async nombre => {
  const mesures = []
  for (const geste of gestesDetails) mesures.push(await mesurerDetailsLocuteurs(corpusReference(nombre), geste))
  mkdirSync(sortie, { recursive: true })
  writeFileSync(join(sortie, `details-locuteurs-${nombre}.json`), JSON.stringify(mesures, null, 2))
})

async function mesurerMiroir(ref: CorpusReference, fournisseur: 'webdav' | 'gitlab') {
  return enDossier(ref, async (dir, store, ouvrir) => {
    const resultats = [], nombre = ref.manifeste.nombre
    const lireCopie = copies.lireCopieBilan
    let tempsLocal = 0
    const controles = vi.spyOn(copies, 'lireCopieBilan').mockImplementation((...args) => {
      const debut = performance.now()
      try { return lireCopie(...args) } finally { tempsLocal += performance.now() - debut }
    })
    const manifestes = vi.spyOn(MiroirWebDAV.prototype, 'versionsPourBilan')
    const dav = fournisseur === 'webdav' ? bancWebDAV(ref, ouvrir) : undefined
    for (const phase of ['serveur seul', 'miroir à jour', 'modifications locale et distante']) {
      const git = fournisseur === 'gitlab' ? bancGitLab(dir, store, ref) : undefined
      const banc = git ?? dav!
      const mixte = phase === 'modifications locale et distante', sansMiroir = phase === 'serveur seul'
      if (dav && phase === 'miroir à jour') {
        const s = dav.serveur
        const client = new ClientWebDAV({ baseUrl: s.baseUrl, identifiants: s.identifiants }, s.fetch)
        await new MiroirWebDAV(client, dir).tirer()
      }
      const publies = [...ref.entretiens]
      if (mixte) {
        const chemin = 'entretiens/e001.json'
        publies[0] = structuredClone(publies[0])
        publies[0].data.participations[0].nom = 'Nom publié ailleurs'
        const distant = JSON.stringify(publies[0].data, null, 2)
        if (git) git.depot.modifierHorsProtocole(chemin, distant)
        else dav!.serveur.poser(chemin, distant)
        const local = 'entretiens/e002.json'
        writeFileSync(join(dir, local), ref.fichiers.get(local)!.replace('Camille', 'Corinne'))
      }
      if (git && !sansMiroir) {
        const blobs = new Map(publies.map(e => [`${e.id}.json`, empreinteBlobMigration(git.lire(`entretiens/${e.id}.json`)!)]))
        Object.assign(git.depot, { inventorierBlobs: async () => blobs })
      }
      const txDav = dav?.recreer()
      const attendu = { ...inventorierLocuteurs(ref.corpus, publies), indisponibles: [] }
      for (const chaud of [false, true]) {
        controles.mockClear(); manifestes.mockClear(); tempsLocal = 0
        const avant = banc.compteurs().lecturesEntretiens, debut = performance.now()
        const details = git ? await git.tx.lireDetailsLocuteurs() : await txDav!.lireDetailsLocuteursCorrection()
        const msTotal = Math.round(performance.now() - debut), lecturesEntretiens = banc.compteurs().lecturesEntretiens - avant
        assert.deepEqual(details.inventaire, attendu)
        assert.equal(lecturesEntretiens, chaud ? 0 : sansMiroir ? nombre : mixte ? 2 : 0)
        assert.equal(controles.mock.calls.length, chaud || sansMiroir ? 0 : nombre - (mixte && dav ? 1 : 0))
        assert.equal(manifestes.mock.calls.length, dav && !chaud ? 1 : 0)
        const chemins = banc.cheminsLus().slice(avant)
        if (mixte && !chaud) assert.deepEqual(chemins, ['entretiens/e001.json', 'entretiens/e002.json'])
        const octetsEntretiens = chemins.reduce((n, chemin) => n + Buffer.byteLength(banc.lire(chemin)!), 0)
        resultats.push({ fournisseur, geste: 'aperçu locuteurs', phase, chaud, msTotal, lecturesEntretiens, octetsEntretiens,
          manifestes: manifestes.mock.calls.length, controlesLocaux: controles.mock.calls.length, msControlesLocaux: Math.round(tempsLocal) })
      }
      // Passer des locuteurs aux pseudonymes ne doit ni télécharger les mêmes textes ni intégrer une saisie locale.
      const avantPseudo = banc.compteurs().lecturesEntretiens
      const pseudo = git ? await git.tx.creerRenommagesAnon(() => []).instantane() : await txDav!.instantaneRenommageAnon()
      assert.equal(banc.compteurs().lecturesEntretiens, avantPseudo)
      assert.equal(pseudo.entretiens.length, nombre)
      for (const e of pseudo.entretiens) {
        assert.ok(e.ok)
        assert.deepEqual(e.avant, publies.find(p => p.id === e.id)!.data)
      }
    }
    return resultats
  })
}

async function mesurerPseudoGitLab(ref: CorpusReference, frequent = false) {
  return enDossier(ref, async (dir, store) => {
    const git = bancGitLab(dir, store, ref), service = git.tx.creerRenommagesAnon(() => [])
    const apercus = new RenommagesAnon({ store: () => store })
    const demande = { regleId: frequent ? 'ville' : 'site', ancienPseudo: frequent ? 'Ville A' : 'Site A', nouveauPseudo: 'Lieu corrigé' }
    const ids = frequent ? ref.manifeste.cibles.enqueteur : ref.manifeste.cibles.temoin
    const arbre = vi.fn(async () => new Map(ref.entretiens.map(({ id }) =>
      [`${id}.json`, empreinteBlobMigration(git.lire(`entretiens/${id}.json`)!)])))
    Object.assign(git.depot, { inventorierBlobs: arbre })
    const lire = git.depot.lireFichier.bind(git.depot)
    let lecturesCorpus = 0
    git.depot.lireFichier = async (chemin, sha) => {
      if (chemin === 'corpus.crp') lecturesCorpus++
      const fichier = await lire(chemin, sha)
      return fichier && chemin.startsWith('entretiens/') ? { ...fichier, blobId: empreinteBlobMigration(fichier.contenu) } : fichier
    }
    const journal = join(dir, '.renommage-anon-gitlab.json'), tailles: number[] = []
    const debutApercu = performance.now()
    const apercu = apercus.preparerGitLab(demande, await service.instantane(), service.disponible(), service)
    const msApercu = Math.round(performance.now() - debutApercu)
    assert.deepEqual(apercu.entretiens.filter(e => e.renommages).map(e => e.id), ids)
    const lecturesApercu = git.compteurs().lecturesEntretiens, debut = performance.now()
    const corpusAvant = lecturesCorpus, listesAvant = arbre.mock.calls.length
    journauxParChemin.set(journal, tailles)
    const bilan = await service.appliquer(apercus.consommerGitLab(apercu.token, true, service)).finally(() => journauxParChemin.delete(journal))
    const msTotal = Math.round(performance.now() - debut), publication = git.compteurs()
    const corpusPublication = lecturesCorpus - corpusAvant, listesPublication = arbre.mock.calls.length - listesAvant
    assert.equal(bilan.statut, 'termine'); assert.equal(bilan.entretiens, ids.length)
    assert.equal(service.lireSuivi(), null)
    assert.equal(publication.commitsMetier, ids.length + 1)
    for (const { id, data } of ref.entretiens) {
      const chemin = `entretiens/${id}.json`, contenu = git.lire(chemin)!
      if (!ids.includes(id)) assert.ok(contenu === ref.fichiers.get(chemin), chemin)
      else {
        const recu: EntretienFichier = JSON.parse(contenu), attendu = structuredClone(data)
        for (const a of attendu.annotations) if (a.regle === demande.regleId && a.pseudo === demande.ancienPseudo && a.etat !== 'exception') a.pseudo = demande.nouveauPseudo
        attendu.lastModified = recu.lastModified
        assert.deepEqual(recu, attendu)
        assert.deepEqual(JSON.parse(readFileSync(join(dir, chemin), 'utf8')), attendu)
      }
    }
    const debutSuivant = performance.now(), suivant = await service.instantane()
    const msApres = Math.round(performance.now() - debutSuivant)
    assert.deepEqual(suivant.corpus.reglesAnon[demande.regleId].pseudos, frequent ? [demande.nouveauPseudo, 'Ville B'] : [demande.nouveauPseudo])
    for (const e of suivant.entretiens) {
      assert.ok(e.ok)
      assert.deepEqual(e.avant, JSON.parse(git.lire(`entretiens/${e.id}.json`)!))
    }
    assert.equal(lecturesApercu, 0)
    assert.equal(listesPublication, 2)
    assert.equal(corpusPublication, ids.length + 3)
    assert.equal(publication.lecturesEntretiens, ids.length * 2)
    assert.equal(git.compteurs().lecturesEntretiens, publication.lecturesEntretiens)
    return { fournisseur: 'gitlab', geste: frequent ? 'pseudonyme fréquent' : 'pseudonyme rare', cibles: ids.length,
      msApercu, msTotal, msApres, lecturesApercu, corpusPublication, listesPublication,
      ...publication, lecturesEntretiens: publication.lecturesEntretiens - lecturesApercu,
      lecturesApres: git.compteurs().lecturesEntretiens - publication.lecturesEntretiens, listesVersions: arbre.mock.calls.length,
      journal: { ecritures: tailles.length, cumul: tailles.reduce((a, b) => a + b, 0), maximum: Math.max(...tailles) } }
  })
}

test.runIf(import.meta.env.MODE === 'dimensionnement-pseudo-gitlab').each([120, 200])(
  'renommages de pseudonyme GitLab sur %i membres', { timeout: 1_800_000 }, async nombre => {
    mkdirSync(sortie, { recursive: true })
    for (const frequent of [false, true]) {
      const mesure = await mesurerPseudoGitLab(corpusReference(nombre), frequent)
      writeFileSync(join(sortie, `renommage-gitlab-${nombre}-${frequent ? 'frequent' : 'rare'}.json`), JSON.stringify(mesure, null, 2))
    }
  })

async function mesurerCatalogueEtAlias(ref: CorpusReference, port?: number) {
  return enDossier(ref, async (dir, _store, ouvrir) => {
    const compteur = (geste: string) => ({ fournisseur: 'webdav', geste, lecturesEntretiens: 0, listesVersions: 0, requetes: 0, ms: 0 })
    const ajout = compteur('ajouter un alias'), bilan = compteur('aperçu du retrait'), retrait = compteur('retirer un alias'), variante = compteur('ajouter une variante')
    let phase = ajout
    const envois: string[] = []
    const { client, sonde, installer, nettoyer } = bancMesurePseudo(ref, port, (methode, chemin) => {
      phase.requetes++
      if (methode === 'GET' && chemin.startsWith('entretiens/')) phase.lecturesEntretiens++
      if (methode === 'PROPFIND' && chemin === 'entretiens') phase.listesVersions++
      if (methode === 'PUT' && (chemin === 'corpus.crp' || chemin.startsWith('entretiens/'))) envois.push(chemin)
    })
    try {
      await installer()
      const poste = { ...identite(), userId: client.config.identifiants.utilisateur }
      const tx = ouvrir(client, poste, port === 8080)
      const apercus = new ApercusRetraitAliasDistants<TransactionsCorpus>(), ids = ref.manifeste.cibles.temoin
      let debut = performance.now()
      const passer = (suivante: typeof phase) => {
        const fin = performance.now()
        phase.ms = Math.round(fin - debut); debut = fin; phase = suivante
      }
      const { regle } = await tx.ajouterVarianteAnon({ regleAvant: ref.corpus.reglesAnon.site, alias: 'Belle-Cour' })
      passer(bilan)
      const apercu = apercus.preparer(tx, await tx.instantaneCorrespondances(), { regleAvant: regle, alias: 'Bellecour', mode: 'retirer' })
      assert.deepEqual(apercu.obstacles, [])
      assert.deepEqual(apercu.entretiens.map(e => e.id), ids)
      if (!port) journaux.length = 0
      passer(retrait)
      await tx.retirerAlias(apercus.consommer(tx, apercu.token, true).commande)
      passer(variante)
      assert.equal(tx.lireSuiviCorrectionLocuteurs(), null)
      const restante = JSON.parse(readFileSync(join(dir, 'corpus.crp'), 'utf8')).reglesAnon.site
      assert.deepEqual(restante.entite, ['Belle-Cour'])
      await tx.ajouterVarianteAnon({ regleAvant: restante, pseudo: 'Site B' })
      variante.ms = Math.round(performance.now() - debut)
      for (const geste of [ajout, variante]) assert.equal(geste.lecturesEntretiens + geste.listesVersions, 0)
      assert.equal(retrait.lecturesEntretiens, 3 * ids.length); assert.equal(retrait.listesVersions, 4)
      assert.deepEqual(envois, ['corpus.crp', ...ids.map(id => `entretiens/${id}.json`), 'corpus.crp', 'corpus.crp'])
      const corpus = structuredClone(ref.corpus)
      corpus.reglesAnon.site.entite = ['Belle-Cour']; corpus.reglesAnon.site.pseudos.push('Site B')
      for (const { id } of ref.entretiens) {
        const chemin = `entretiens/${id}.json`, original = ref.fichiers.get(chemin)!, recu = await sonde.getTexte(chemin)
        assert.ok(readFileSync(join(dir, chemin), 'utf8') === recu, chemin)
        if (!ids.includes(id)) { assert.ok(original === recu, chemin); continue }
        const attendu: EntretienFichier = JSON.parse(original), apres = JSON.parse(recu)
        attendu.annotations = attendu.annotations.filter(a => a.regle !== 'site')
        attendu.lastModified = corpus.membership[id].lastModified = apres.lastModified
        assert.deepEqual(apres, attendu)
      }
      const publie = await sonde.getTexte('corpus.crp')
      assert.ok(readFileSync(join(dir, 'corpus.crp'), 'utf8') === publie)
      assert.deepEqual(JSON.parse(publie), corpus)
      return [ajout, bilan, { ...retrait, cibles: ids.length, cumulJournal: port ? undefined : journaux.reduce((a, b) => a + b, 0) }, variante]
    } finally { await nettoyer() }
  })
}

test.runIf(import.meta.env.MODE === 'dimensionnement-alias-nextcloud').each([8080, 8081])(
  'catalogue et retrait d’alias sur Nextcloud réel :%i', { concurrent: true, timeout: 900_000 }, async port => {
    const mesures = await mesurerCatalogueEtAlias(corpusReference(200), port)
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, `alias-${port}.json`), JSON.stringify(mesures, null, 2))
  })

async function mesurerCatalogueThemes(nombre: number, port?: number) {
  const ref = corpusReference(nombre)
  return enDossier(ref, async (dir, store, ouvrir) => {
    const requetes: string[] = [], mesures = []
    const { client, sonde, installer, nettoyer } = bancMesurePseudo(ref, port, (methode, chemin) => requetes.push(`${methode} ${chemin}`))
    try {
      await installer()
      store.lectureSeule = true
      const tx = ouvrir(client, { ...identite(), userId: client.config.identifiants.utilisateur }, port === 8080)
      const attendu = structuredClone(ref.corpus)
      // Une modification d’un autre poste doit survivre même si le miroir n’est pas à jour.
      attendu.nom = 'Titre publié par un autre poste'
      const version = await sonde.getTexteAvecEtag('corpus.crp')
      await sonde.putTexte('corpus.crp', JSON.stringify(attendu), { ifMatch: version.etag! })
      const tous = Array.from({ length: 30 }, (_, i) => `theme${i + 1}`)
      for (const [geste, ids, patch] of [
        ['renommer', 'theme1', { nom: 'Nouveau libellé' }],
        ['recolorer', 'theme2', { couleur: '#102030' }],
        ['recolorer en lot', tous, { couleur: '#abcdef' }],
      ] as const) {
        const selection = typeof ids === 'string' ? [ids] : ids
        const entretiensCodes = ref.entretiens.filter(e => e.data.annotations.some(a =>
          a.type === 'codage' && a.code && selection.includes(a.code))).length
        assert.ok(entretiensCodes > 0)
        requetes.length = 0
        const debut = performance.now()
        const resultat = await tx.executer(() => store.modifierCategorie(ids, patch))
        const ms = Math.round(performance.now() - debut)
        for (const id of selection) Object.assign(attendu.codebook[id], patch)
        assert.deepEqual(resultat, attendu)
        assert.equal(store.lectureSeule, true)
        assert.ok(requetes.every(r => r.endsWith(' corpus.crp') || r.endsWith(' verrous/corpus.lock.json')), requetes.join(', '))
        assert.equal(requetes.filter(r => r === 'PUT corpus.crp').length, 1)
        const publie = await sonde.getTexte('corpus.crp')
        assert.deepEqual(JSON.parse(publie), attendu)
        assert.equal(readFileSync(join(dir, 'corpus.crp'), 'utf8'), publie)
        mesures.push({ geste, themes: selection.length, entretiensCodes, ms, requetes: [...requetes] })
      }
      for (const { id } of ref.entretiens) {
        const chemin = `entretiens/${id}.json`, original = ref.fichiers.get(chemin)!
        assert.ok(readFileSync(join(dir, chemin), 'utf8') === original, chemin)
        assert.ok(await sonde.getTexte(chemin) === original, chemin)
      }
      mkdirSync(sortie, { recursive: true })
      writeFileSync(join(sortie, `catalogue-themes-${nombre}-${port ?? 'simule'}.json`), JSON.stringify(mesures, null, 2))
    } finally { await nettoyer() }
  })
}

test.runIf(import.meta.env.MODE === 'dimensionnement').each([120, 200])(
  'catalogue des thèmes WebDAV sur %i entretiens', { timeout: 60_000 }, nombre => mesurerCatalogueThemes(nombre))

test.runIf(import.meta.env.MODE === 'dimensionnement-themes-nextcloud').each([8080, 8081])(
  'catalogue des thèmes sur Nextcloud réel :%i', { concurrent: true, timeout: 900_000 }, port => mesurerCatalogueThemes(200, port))

async function mesurerImport(ref: CorpusReference, nombre: number, interruption = false, port?: number) {
  return enDossier(ref, async (dir, store, ouvrir) => {
    const compteur = () => ({ entretiens: 0, corpus: 0, listes: 0, verrous: 0, envois: 0, ms: 0 })
    const apercu = compteur(), publication = compteur(), reprise = compteur()
    let phase = apercu
    const envois: string[] = [], tailles: number[] = []
    const journal = join(dir, '.correspondances-webdav.json')
    const plan = join(dir, '.correspondances-webdav.plan.json'), plans: number[] = []
    const { client, sonde, installer, nettoyer } = bancMesurePseudo(ref, port, (methode, chemin) => {
      if (chemin === 'verrous' || chemin.startsWith('verrous/') || ['LOCK', 'UNLOCK'].includes(methode)
        || (methode === 'PROPFIND' && chemin.startsWith('entretiens/'))) phase.verrous++
      else if (methode === 'GET' && chemin.startsWith('entretiens/')) phase.entretiens++
      else if (methode === 'GET' && chemin === 'corpus.crp') phase.corpus++
      else if (methode === 'PROPFIND' && chemin === 'entretiens') phase.listes++
      else if (methode === 'PUT') { phase.envois++; envois.push(chemin) }
    })
    try {
      await installer()
      store.lectureSeule = true
      const poste = { ...identite(), userId: client.config.identifiants.utilisateur }
      const tx = ouvrir(client, poste, port === 8080), tables = new TablesCorrespondance({ store: () => store, lecture: () => 'miroir' })
      const documents = [{ nom: 'voix.json', texte: JSON.stringify({ format: 'sonalpi-correspondances', version: 2,
        correspondances: ['Camille', 'Claude', 'Enquête'].map(nom => ({ nature: 'locuteur', nom, pseudo: 'Intervenant' })) }) }]
      let debut = performance.now()
      const a = tables.preparerImportWebDAV(documents, [], await tx.instantaneCorrespondances())
      apercu.ms = Math.round(performance.now() - debut)
      assert.deepEqual(a.indisponibles, [])
      assert.equal(a.cibles?.length, ref.entretiens.length)
      assert.equal(apercu.entretiens, ref.entretiens.length)
      const ids = new Set(ref.entretiens.slice(0, nombre).map(e => e.id))
      const choix = a.cibles!.filter(c => ids.has(c.entretienId))
        .map(c => ({ cibleId: c.id, action: 'remplacer' as const, etat: 'confirme' as const }))
      assert.equal(choix.length, nombre)
      const selection = tables.consommerImport(a.token, {}, choix, true)
      phase = publication
      journauxParChemin.set(journal, tailles)
      journauxParChemin.set(plan, plans)
      if (nombre === 101) {
        await assert.rejects(tx.importerCorrespondances(selection), /1 à 100 entretiens/)
        assert.deepEqual(publication, compteur()); assert.deepEqual(tailles, []); assert.deepEqual(plans, [])
        assert.equal(tx.lireSuiviImportCorrespondances(), null)
        return { nombre, apercu, refus: 'sélection' }
      }
      const chemins = [...ids].map(id => `entretiens/${id}.json`)
      if (interruption) {
        // Le serveur a accepté l’avant-dernier fichier, mais le poste perd la réponse et ne peut plus le relire.
        const envoyer = client.putTexte.bind(client), lire = client.getTexteAvecEtag.bind(client)
        const perte = chemins.at(-2)!
        let coupe = false
        client.putTexte = async (...args) => {
          const retour = await envoyer(...args)
          if (args[0] === perte) { coupe = true; throw new Error('Réponse perdue') }
          return retour
        }
        client.getTexteAvecEtag = (...args) => coupe && args[0] === perte ? Promise.reject(new Error('Hors ligne')) : lire(...args)
        debut = performance.now()
        await assert.rejects(tx.importerCorrespondances(selection), /incomplet/)
        publication.ms = Math.round(performance.now() - debut)
        client.putTexte = envoyer; client.getTexteAvecEtag = lire
        phase = reprise; debut = performance.now()
        const nouveau = ouvrir(client, poste, port === 8080), suivi = nouveau.lireSuiviImportCorrespondances()!
        assert.ok(suivi.indeterminee); assert.equal(suivi.confirmes, nombre - 2)
        const bilan = await nouveau.reprendreImportCorrespondances(suivi.operationId, true)
        reprise.ms = Math.round(performance.now() - debut)
        assert.equal(bilan.entretiens?.locuteurs, nombre)
        assert.equal(nouveau.lireSuiviImportCorrespondances(), null)
        assert.equal(reprise.envois, 1)
        assert.equal(reprise.entretiens, 2 * nombre + 1)
      } else {
        debut = performance.now()
        const bilan = await tx.importerCorrespondances(selection)
        publication.ms = Math.round(performance.now() - debut)
        assert.equal(bilan.entretiens?.locuteurs, nombre)
        assert.equal(tx.lireSuiviImportCorrespondances(), null)
        if (!port) {
          assert.ok(publication.entretiens <= 4 * nombre + 1)
          assert.equal(publication.corpus, nombre + 3)
          assert.ok(publication.verrous <= 9 * nombre)
        }
      }
      assert.deepEqual(envois, chemins)
      assert.equal(plans.length, 1)
      assert.equal(tailles.length, 2 * nombre + 2)
      const progression = tailles.reduce((a, b) => a + b, 0)
      assert.ok(progression < plans[0] / 10)
      assert.equal(await sonde.getTexte('corpus.crp'), ref.fichiers.get('corpus.crp'))
      for (const { id, data } of ref.entretiens) {
        const chemin = `entretiens/${id}.json`, recu = await sonde.getTexte(chemin)
        assert.ok(readFileSync(join(dir, chemin), 'utf8') === recu, chemin)
        if (!ids.has(id)) { assert.ok(recu === ref.fichiers.get(chemin), chemin); continue }
        const attendu = structuredClone(data), publie = JSON.parse(recu)
        Object.assign(attendu.participations[0], { pseudo: 'Intervenant', pseudoEtat: 'confirme' })
        attendu.lastModified = publie.lastModified
        assert.deepEqual(publie, attendu)
      }
      return { nombre, apercu, publication, ...(interruption && { reprise }),
        journal: { plan: plans[0], ecrituresProgression: tailles.length, maximumProgression: Math.max(...tailles),
          progression, cumul: plans[0] + progression } }
    } finally { journauxParChemin.delete(journal); journauxParChemin.delete(plan); await nettoyer() }
  })
}

test.runIf(import.meta.env.MODE === 'dimensionnement').each([120, 200, 250])(
  'import de correspondances WebDAV sur %i entretiens', { timeout: 180_000 }, async nombre => {
    const ref = corpusReference(nombre)
    if (nombre === 250) {
      assert.ok(ref.manifeste.octets > 32 * 1024 * 1024)
      await assert.rejects(mesurerImport(ref, 3), /inventaire des correspondances dépasse 32 Mio/)
      return
    }
    const mesures = [await mesurerImport(ref, 3), await mesurerImport(ref, 20)]
    if (nombre === 200) mesures.push(await mesurerImport(ref, 20, true), await mesurerImport(ref, 101))
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, `import-correspondances-${nombre}.json`), JSON.stringify(mesures, null, 2))
  })

test.runIf(import.meta.env.MODE === 'dimensionnement-import-nextcloud').each([8080, 8081])(
  'import de correspondances WebDAV sur Nextcloud réel :%i', { concurrent: true, timeout: 600_000 }, async port => {
    const mesure = await mesurerImport(corpusReference(20), 8, false, port)
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, `import-correspondances-${port}.json`), JSON.stringify(mesure, null, 2))
  })

test.runIf(import.meta.env.MODE === 'dimensionnement-import-maximum')(
  'import de correspondances WebDAV au plafond de 100 cibles sur 200', { timeout: 300_000 }, async () => {
    const mesure = await mesurerImport(corpusReference(200), 100)
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, 'import-correspondances-maximum.json'), JSON.stringify(mesure, null, 2))
  })

async function mesurerReaffectation(ref: CorpusReference, source: 'theme1' | 'theme2', geste: 'transfert' | 'division', port?: number) {
  return enDossier(ref, async (dir, store, ouvrir) => {
    const ids = source === 'theme1' ? ref.manifeste.cibles.temoin : ref.manifeste.cibles.enqueteur
    const demande: DemandeOperationTheme = geste === 'transfert'
      ? { type: 'transfert', source, conserverSource: true, cible: { type: 'existante', id: 'theme3' } }
      : { type: 'division', source, effacerSource: false, cibles: ['theme3', 'theme30'], choix: [] }
    const compteur = () => ({ requetes: 0, entretiens: 0, corpus: 0, listes: 0, ms: 0 })
    const apercu = compteur(), extraits = compteur(), repartition = compteur(), publication = compteur()
    let phase = apercu, debut = 0
    const passer = (suite: typeof phase) => {
      const fin = performance.now()
      phase.ms = Math.round(fin - debut); debut = fin; phase = suite
    }
    const envois: string[] = [], tailles: number[] = []
    const journal = join(dir, '.themes-webdav.json')
    const { client, sonde, installer, nettoyer } = bancMesurePseudo(ref, port, (methode, chemin) => {
      phase.requetes++
      if (methode === 'GET' && chemin.startsWith('entretiens/')) phase.entretiens++
      if (methode === 'GET' && chemin === 'corpus.crp') phase.corpus++
      if (methode === 'PROPFIND' && chemin === 'entretiens') phase.listes++
      if (methode === 'PUT' && (chemin === 'corpus.crp' || chemin.startsWith('entretiens/'))) envois.push(chemin)
    })
    try {
      await installer()
      store.lectureSeule = true
      const tx = ouvrir(client, { ...identite(), userId: client.config.identifiants.utilisateur }, port === 8080)
      journauxParChemin.set(journal, tailles)
      debut = performance.now()
      let a = await tx.analyserOperationTheme(demande)
      assert.deepEqual(a.parEntretien.filter(e => e.passages).map(e => e.id), ids)
      const destinations = new Map<string, string>()
      if (demande.type === 'division') {
        passer(extraits)
        for (const id of ids) {
          const detail = tx.detailsOperationTheme(a.operationId, id)
          for (const { codage } of detail.codages) {
            const destination = demande.choix.length % 2 ? 'theme30' : 'theme3'
            demande.choix.push({ codage, destination })
            destinations.set(`${id}:${codage.annotationId}`, destination)
          }
        }
        passer(repartition)
        a = await tx.analyserOperationTheme(demande, a.operationId)
      }
      assert.deepEqual(a.obstacles, [])
      assert.deepEqual(a.parEntretien.filter(e => e.aModifier).map(e => e.id), ids)
      assert.equal(extraits.requetes, 0); assert.equal(repartition.entretiens, 0)
      assert.equal(envois.length, 0)
      passer(publication)
      const resultat = await tx.executerOperationTheme(a.operationId, demande, { entretiens: 'tous-prevus' })
      publication.ms = Math.round(performance.now() - debut)
      if (resultat.statut !== 'appliquee') assert.fail(JSON.stringify(resultat).slice(-600))
      if (!port) {
        assert.equal(publication.entretiens, ids.length * 2)
        assert.equal(publication.corpus, 1 + ids.length * 3)
        assert.ok(publication.requetes <= 4 + ids.length * 13)
      }
      assert.equal(resultat.entretiens, ids.length)
      assert.equal(resultat.reaffectes, a.totaux.passages)
      assert.equal(tx.lireSuiviOperationTheme(), null)
      assert.deepEqual(envois, ids.map(id => `entretiens/${id}.json`))
      assert.equal(await sonde.getTexte('corpus.crp'), ref.fichiers.get('corpus.crp'))
      for (const { id, data } of ref.entretiens) {
        const chemin = `entretiens/${id}.json`, recu = await sonde.getTexte(chemin)
        assert.ok(readFileSync(join(dir, chemin), 'utf8') === recu, chemin)
        if (!ids.includes(id)) { assert.ok(recu === ref.fichiers.get(chemin), chemin); continue }
        const copie = structuredClone(data), publie = JSON.parse(recu)
        for (const annotation of copie.annotations) if (annotation.type === 'codage' && annotation.code === source) {
          annotation.code = geste === 'division' ? destinations.get(`${id}:${annotation.id}`) : 'theme3'
        }
        copie.lastModified = publie.lastModified
        assert.deepEqual(publie, copie)
      }
      assert.ok(tailles.length > 0)
      return { geste, cibles: ids.length, passages: a.totaux.passages, apercu, extraits, repartition, publication,
        journal: { ecritures: tailles.length, maximum: Math.max(...tailles), cumul: tailles.reduce((a, b) => a + b, 0) } }
    } finally { journauxParChemin.delete(journal); await nettoyer() }
  })
}

test.runIf(import.meta.env.MODE === 'dimensionnement').each([120, 200])(
  'réaffectations thématiques WebDAV sur %i entretiens', { timeout: 240_000 }, async nombre => {
    const mesures = []
    for (const source of ['theme1', 'theme2'] as const) {
      const transfert = await mesurerReaffectation(corpusReference(nombre), source, 'transfert')
      const division = await mesurerReaffectation(corpusReference(nombre), source, 'division')
      // Les choix de répartition ne doivent pas être recopiés dans chaque mise à jour du suivi.
      assert.ok(division.journal.cumul < transfert.journal.cumul * 1.1)
      mesures.push(transfert, division)
    }
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, `reaffectations-${nombre}.json`), JSON.stringify(mesures, null, 2))
  })

test.runIf(import.meta.env.MODE === 'dimensionnement')('réaffectations thématiques : reprise de la division après 149 succès', { timeout: 180_000 }, async () => {
  const ref = corpusReference(200), ids = ref.manifeste.cibles.enqueteur, restant = ids.at(-1)!
  await enDossier(ref, async (_dir, _store, ouvrir) => {
    const b = bancWebDAV(ref, ouvrir)
    const client = new ClientWebDAV({ baseUrl: b.serveur.baseUrl, identifiants: b.serveur.identifiants }, b.serveur.fetch)
    const tiers = new ProviderPutConditionnel(client, () => ({ ...identite(), sessionId: 'autre-poste' }))
    const chemin = `verrous/${restant}.lock.json`, options = { entretiens: 'tous-prevus' as const }
    const demande: DemandeOperationTheme = { type: 'division', source: 'theme2', effacerSource: false,
      cibles: ['theme3', 'theme30'], choix: ref.entretiens.flatMap(({ id, data }) => data.annotations
        .filter(a => a.type === 'codage' && a.code === 'theme2')
        .map(a => ({ codage: { entretienId: id, annotationId: a.id }, destination: 'theme3' }))) }
    const initial = await b.tx.analyserOperationTheme(demande)
    assert.ok((await tiers.acquerir(chemin)).ok)
    const partiel = await b.tx.executerOperationTheme(initial.operationId, demande, options)
    assert.ok(partiel.statut === 'partielle')
    assert.deepEqual(partiel.bilan.echecs.map(e => e.id), [restant])
    assert.equal(b.envois.length, 149)
    await tiers.liberer(chemin)
    // Lors de la réouverture, les publications précédentes ont toutes une date stable.
    const { liste } = simulerVersionsWebDAV(b.client, b.serveur, ref.entretiens)
    const tx = b.recreer(), avant = b.compteurs().lecturesEntretiens, debut = performance.now()
    const reprise = await tx.preparerRepriseOperationTheme(initial.operationId)
    const inventaire = b.compteurs().lecturesEntretiens - avant
    assert.equal(inventaire, 200)
    assert.ok(reprise.demande.type === 'division')
    assert.deepEqual(reprise.demande.choix, [])
    assert.deepEqual(reprise.apercu.parEntretien.filter(e => e.passages).map(e => e.id), [restant])
    const details = tx.detailsOperationTheme(reprise.apercu.operationId, restant)
    reprise.demande.choix = details.codages.map(({ codage }) => ({ codage, destination: 'theme30' }))
    const a = await tx.analyserOperationTheme(reprise.demande, reprise.apercu.operationId)
    const repartition = b.compteurs().lecturesEntretiens - avant - inventaire
    assert.equal(repartition, 0)
    assert.equal(liste.mock.calls.length, 1)
    const resultat = await tx.executerOperationTheme(a.operationId, reprise.demande, options)
    const ms = Math.round(performance.now() - debut)
    const publication = b.compteurs().lecturesEntretiens - avant - inventaire - repartition
    assert.equal(publication, 2)
    assert.ok(resultat.statut === 'appliquee' && resultat.entretiens === ids.length)
    assert.equal(resultat.reaffectes, demande.choix.length)
    assert.equal(tx.lireSuiviOperationTheme(), null)
    assert.deepEqual(b.envois.map(p => p.split('/').at(-1)), ids.map(id => `${id}.json`))
    for (const id of ids) {
      const recu: EntretienFichier = JSON.parse(b.lire(`entretiens/${id}.json`)!)
      const destination = id === restant ? 'theme30' : 'theme3'
      assert.equal(recu.annotations.filter(a => a.code === destination).length, demande.choix.filter(c => c.codage.entretienId === id).length)
    }
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, 'reaffectations-reprise-200.json'), JSON.stringify({ inventaire, repartition, publication, ms }, null, 2))
  })
})

test.runIf(import.meta.env.MODE === 'dimensionnement-reaffectations-nextcloud').each([8080, 8081])(
  'réaffectations thématiques sur Nextcloud réel :%i', { concurrent: true, timeout: 1_800_000 }, async port => {
    const mesures = []
    for (const geste of ['transfert', 'division'] as const) mesures.push(await mesurerReaffectation(corpusReference(200), 'theme1', geste, port))
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, `reaffectations-200-${port}.json`), JSON.stringify(mesures, null, 2))
  })

async function mesurerThemes(ref: CorpusReference) {
  return enDossier(ref, async (_dir, _store, ouvrir) => {
    const b = bancWebDAV(ref, ouvrir), mesures = []
    for (const phase of ['à froid', 'identique', 'un changement']) {
      const attendus = [...ref.manifeste.cibles.temoin]
      if (phase === 'un changement') {
        const chemin = 'entretiens/e001.json'
        const data = JSON.parse(b.lire(chemin)!) as EntretienFichier
        data.annotations.push({ id: 'ajout', type: 'codage', code: 'theme1', auteur: 'Équipe', from: 1, to: 8 })
        b.serveur.poser(chemin, JSON.stringify(data, null, 2))
        attendus.unshift('e001')
      }
      const avant = b.compteurs(), debut = performance.now()
      const apercu = await b.tx.analyserOperationTheme({ type: 'transfert', source: 'theme1', conserverSource: true, cible: { type: 'existante', id: 'theme3' } })
      const msTotal = Math.round(performance.now() - debut), apres = b.compteurs()
      assert.deepEqual(apercu.obstacles, [])
      assert.deepEqual(apercu.parEntretien.filter(e => e.aModifier).map(e => e.id), attendus)
      assert.equal(apres.lecturesEntretiens - avant.lecturesEntretiens, phase === 'à froid' ? ref.manifeste.nombre : phase === 'identique' ? 0 : 1)
      mesures.push({ fournisseur: 'webdav', geste: 'aperçu transfert', phase, msTotal,
        lecturesEntretiens: apres.lecturesEntretiens - avant.lecturesEntretiens, listesVersions: apres.listesVersions - avant.listesVersions })
    }
    return mesures
  })
}

// Les grands lots écrivent des fichiers durables ; ils ne font pas partie de la suite ordinaire.
test.runIf(import.meta.env.MODE === 'dimensionnement').each([100, 120, 150, 200, 250])('mesures sur %i entretiens', { timeout: 180_000 }, async nombre => {
  const ref = corpusReference(nombre)
  const mesures = []
  if (nombre === 120 || nombre === 200) {
    mesures.push(...await mesurerCatalogueEtAlias(ref))
    mesures.push(...await mesurerThemes(ref))
    mesures.push(await mesurerPseudoGitLab(ref))
    for (const fournisseur of ['webdav', 'gitlab'] as const) mesures.push(...await mesurerMiroir(ref, fournisseur))
  }
  const cibles: Cible[] = nombre === 120 || nombre === 200 ? ['temoin', 'enqueteur'] : ['temoin']
  for (const cible of cibles) {
    if (nombre === 120 || nombre === 200) mesures.push(await mesurerCorrection(ref, 'local', cible))
    if (nombre !== 100) mesures.push(await mesurerCorrection(ref, 'gitlab', cible))
    mesures.push(await mesurerCorrection(ref, 'webdav', cible))
  }
  if (nombre === 200) mesures.push(await mesurerCorrection(ref, 'webdav', 'enqueteur', true))
  mkdirSync(sortie, { recursive: true })
  const contexte = { date: new Date().toISOString(), node: process.version, plateforme: process.platform, distants: 'simulés' }
  writeFileSync(join(sortie, `${nombre}.json`), JSON.stringify({ contexte, manifeste: ref.manifeste, mesures }, null, 2))
  console.log(`${nombre} entretiens, ${(ref.manifeste.octets / 2 ** 20).toFixed(1)} Mio`)
  for (const mesure of mesures) console.log(JSON.stringify(mesure))
})
