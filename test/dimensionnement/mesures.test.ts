import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { test, vi } from 'vitest'
import { CorpusStore } from '../../src/main/corpusStore'
import { RenommagesAnon } from '../../src/main/renommagesAnon'
import { ApercusRetraitAliasDistants } from '../../src/main/retraitAliasDistant'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import * as copies from '../../src/main/distant/copieBilan'
import { empreinteBlobMigration } from '../../src/main/gitlab/suiviMigration'
import { inventorierLocuteurs } from '../../src/shared/corpus/inventaireLocuteurs'
import { TransactionsCorpus } from '../../src/main/distant/transactions'
import { ClientWebDAV } from '../../src/main/webdav/client'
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

// Compter les remplacements réels, même si le journal est effacé à la fin de la transaction.
const journaux = vi.hoisted(() => [] as number[])
vi.mock('node:fs', async original => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, renameSync: (...args: Parameters<typeof fs.renameSync>) => {
    fs.renameSync(...args)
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

function bancWebDAV(dir: string, store: CorpusStore, ref: CorpusReference) {
  const serveur = new ServeurWebDAVMemoire()
  serveur.creerDossierRelatif('verrous')
  const dernierModifie = 'Wed, 01 Jan 2025 12:00:00 GMT'
  for (const [chemin, contenu] of ref.fichiers) serveur.poser(chemin, contenu, dernierModifie)
  const envois: string[] = []
  let perdreNumero: number | undefined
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
  const lectures = vi.spyOn(client, 'getTexteAvecEtag')
  // Le serveur mémoire n’envoie pas les permissions Nextcloud dans son inventaire.
  const listes = vi.spyOn(client, 'propfind').mockImplementation(async (dossier, droits) => {
    assert.equal(dossier, 'entretiens'); assert.equal(droits, true)
    return ref.entretiens.map(({ id }) => ({ chemin: `${id}.json`, dossier: false, lectureAutorisee: true,
      dernierModifie, etag: serveur.etagDe(`entretiens/${id}.json`) ?? null }))
  })
  const recreer = () => new TransactionsCorpus(client, new MiroirWebDAV(client, dir), () => store, identite)
  return { tx: recreer(), recreer, serveur, envois, perdre: (numero: number) => { perdreNumero = numero },
    lire: (chemin: string) => serveur.contenuDe(chemin),
    cheminsLus: () => lectures.mock.calls.map(([p]) => p).filter(p => p.startsWith('entretiens/')),
    compteurs: () => ({ lecturesEntretiens: lectures.mock.calls.filter(([p]) => p.startsWith('entretiens/')).length,
      listesVersions: listes.mock.calls.length }) }
}

async function enDossier<T>(ref: CorpusReference, action: (dir: string, store: CorpusStore) => Promise<T>) {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-reference-'))
  try {
    mkdirSync(join(dir, 'entretiens')); mkdirSync(join(dir, 'journal'))
    for (const [chemin, contenu] of ref.fichiers) writeFileSync(join(dir, chemin), contenu)
    return await action(dir, new CorpusStore(dir))
  } finally { vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }) }
}

async function mesurerCorrection(ref: CorpusReference, fournisseur: 'local' | 'gitlab' | 'webdav', locuteurId: Cible, interruption = false) {
  return enDossier(ref, async (dir, store) => {
    const git = fournisseur === 'gitlab' ? bancGitLab(dir, store, ref) : undefined
    const dav = fournisseur === 'webdav' ? bancWebDAV(dir, store, ref) : undefined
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
  return enDossier(ref, async (dir, store) => {
    const b = bancWebDAV(dir, store, ref)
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

async function mesurerMiroir(ref: CorpusReference, fournisseur: 'webdav' | 'gitlab') {
  return enDossier(ref, async (dir, store) => {
    const resultats = [], nombre = ref.manifeste.nombre
    const lireCopie = copies.lireCopieBilan
    let tempsLocal = 0
    const controles = vi.spyOn(copies, 'lireCopieBilan').mockImplementation((...args) => {
      const debut = performance.now()
      try { return lireCopie(...args) } finally { tempsLocal += performance.now() - debut }
    })
    const manifestes = vi.spyOn(MiroirWebDAV.prototype, 'versionsPourBilan')
    const dav = fournisseur === 'webdav' ? bancWebDAV(dir, store, ref) : undefined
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

async function mesurerPseudoGitLab(ref: CorpusReference) {
  return enDossier(ref, async (dir, store) => {
    const git = bancGitLab(dir, store, ref), service = git.tx.creerRenommagesAnon(() => [])
    const apercus = new RenommagesAnon({ store: () => store })
    const demande = { regleId: 'site', ancienPseudo: 'Site A', nouveauPseudo: 'Lieu corrigé' }
    const ids = ref.manifeste.cibles.temoin
    const arbre = vi.fn(async () => new Map(ref.entretiens.map(({ id }) =>
      [`${id}.json`, empreinteBlobMigration(git.lire(`entretiens/${id}.json`)!)])))
    Object.assign(git.depot, { inventorierBlobs: arbre })
    const apercu = apercus.preparerGitLab(demande, await service.instantane(), service.disponible(), service)
    assert.deepEqual(apercu.entretiens.filter(e => e.renommages).map(e => e.id), ids)
    const lecturesApercu = git.compteurs().lecturesEntretiens, debut = performance.now()
    const bilan = await service.appliquer(apercus.consommerGitLab(apercu.token, true, service))
    const msTotal = Math.round(performance.now() - debut), publication = git.compteurs()
    assert.equal(bilan.statut, 'termine'); assert.equal(bilan.entretiens, ids.length)
    assert.equal(service.lireSuivi(), null)
    assert.equal(publication.commitsMetier, ids.length + 1)
    for (const { id, data } of ref.entretiens) {
      const chemin = `entretiens/${id}.json`, contenu = git.lire(chemin)!
      if (!ids.includes(id)) assert.ok(contenu === ref.fichiers.get(chemin), chemin)
      else {
        const recu: EntretienFichier = JSON.parse(contenu), attendu = structuredClone(data)
        for (const a of attendu.annotations) if (a.regle === 'site' && a.etat !== 'exception') a.pseudo = demande.nouveauPseudo
        attendu.lastModified = recu.lastModified
        assert.deepEqual(recu, attendu)
      }
    }
    const suivant = await service.instantane()
    assert.deepEqual(suivant.corpus.reglesAnon.site.pseudos, [demande.nouveauPseudo])
    return { fournisseur: 'gitlab', geste: 'pseudonyme rare', cibles: ids.length, msTotal, lecturesApercu,
      ...publication, lecturesEntretiens: publication.lecturesEntretiens - lecturesApercu,
      lecturesApres: git.compteurs().lecturesEntretiens - publication.lecturesEntretiens, listesVersions: arbre.mock.calls.length }
  })
}

async function mesurerCatalogueEtAlias(ref: CorpusReference, port?: number) {
  return enDossier(ref, async (dir, store) => {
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
      const tx = new TransactionsCorpus(client, new MiroirWebDAV(client, dir), () => store, () => poste, { verrouNatif: port === 8080 })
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

async function mesurerThemes(ref: CorpusReference) {
  return enDossier(ref, async (dir, store) => {
    const b = bancWebDAV(dir, store, ref), mesures = []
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
