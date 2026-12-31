import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { ReferencesDefinitionsInvalidesError } from '../src/shared/corpus/referencesDefinitions'
import { CorpusStore } from '../src/main/corpusStore'
import { preparerContexteNextcloud } from '../src/main/distant/contexte'
import { assemblerSessionGitLab } from '../src/main/gitlab/assemblageSession'
import { BailGitLab } from '../src/main/gitlab/bailGitLab'
import { ClientGitLab } from '../src/main/gitlab/client'
import { FileOperationsContexte } from '../src/main/gitlab/fileOperations'
import { JournalPublicationGitLab } from '../src/main/gitlab/journalPublication'
import { PublieurGitLab } from '../src/main/gitlab/publication'
import { TransactionsGitLab } from '../src/main/gitlab/transactions'
import { ClientWebDAV } from '../src/main/webdav/client'
import type { CorpusFichier, EntretienFichier, ResultatSuppression } from '../src/shared/format'
import { corpusReference } from './fixtures/corpusReference'
import { DepotMemoire } from './gitlab/depotMemoire'
import { ServeurWebDAVMemoire } from './webdav/serveurWebdavMemoire'

const id = 'e001'
const cible = `entretiens/${id}.json`
const catalogue = 'corpus.crp'
const auteur = () => ({ userId: 'max', machineId: 'poste-a', sessionId: 'session-a' })
const tiers = () => ({ userId: 'alice', machineId: 'poste-b', sessionId: 'session-b' })
type Suppression = (store: CorpusStore) => ResultatSuppression
type Modification = (entretien: EntretienFichier) => void

function fichiersInitiaux() {
  const { corpus, fichiers } = corpusReference(1)
  corpus.categoriesNote = [
    { id: 'ncat_generale', nom: 'Générale', couleur: '#010101' },
    { id: 'essai', nom: 'Essai', couleur: '#121212' },
  ]
  corpus.variables.equipe.modalites.push({ id: 'soir', lib: 'Soir', mExport: 3 })
  corpus.variables.horaire = { ...corpus.variables.equipe, id: 'horaire', lib: 'Horaire', portee: 'entretien', ordre: 2, vExport: 2 }
  fichiers.set(catalogue, JSON.stringify(corpus, null, 2))
  return fichiers
}

async function bancWebDAV(dir: string, fichiers: Map<string, string>, verrouNatif: boolean) {
  const serveur = new ServeurWebDAVMemoire({ alice: 'test' })
  serveur.variantes.identifierPriseNative = verrouNatif
  serveur.creerDossierRelatif('verrous')
  for (const [chemin, contenu] of fichiers) serveur.poser(chemin, contenu)
  const requetes: string[] = []
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, (url, init) => {
    const chemin = new URL(String(url)).pathname.slice(serveur.racineDav.length + 1)
    requetes.push(`${init?.method} ${chemin}`)
    return serveur.fetch(url, init)
  })
  const { contexte: a } = await preparerContexteNextcloud({
    id: 'a', dirLocal: dir, client, identite: auteur, verrouNatif,
  })
  onTestFinished(() => a.fermer())
  const { contexte: b } = await preparerContexteNextcloud({
    id: 'b', dirLocal: join(dir, 'tiers'), client: serveur.client({ utilisateur: 'alice', motDePasse: 'test' }),
    identite: tiers, verrouNatif,
  })
  onTestFinished(() => b.fermer())
  return {
    store: a.store,
    serveur: (chemin: string) => serveur.contenuDe(chemin)!,
    ouvrir: async () => {
      expect(await a.ouvrirEntretienPourEdition(id)).toMatchObject({ ok: true, acces: 'edition' })
    },
    supprimer: (mutation: Suppression) => b.executerSuppressionDefinitions(() => mutation(b.store)),
    renommer: () => b.executerDefinitions(() => b.store.modifierCategorie('theme30', { nom: 'Nouveau nom' })),
    marquer: () => a.sessions.noterSale(id),
    publier: async () => {
      try { return await a.publierEntretien(id) }
      catch (erreur) {
        if (!(erreur instanceof ReferencesDefinitionsInvalidesError)) throw erreur
        return { ok: false, raison: 'references', message: erreur.message }
      }
    },
    periodique: () => a.sessions.tic(),
    fermer: () => a.fermerEntretien(id),
    verifierEdition: (sale: boolean) => expect(a.sessions.etat(id)).toMatchObject({ etat: 'a-nous', sale }),
    mesurer(independante = false, annonce = false) {
      requetes.length = 0
      return (envoi: boolean, controleAttendu = false) => {
        if (controleAttendu) expect(requetes).toContain(`GET ${catalogue}`)
        expect(requetes.filter(r => r === `PUT ${cible}`)).toHaveLength(envoi ? 1 : 0)
        expect(requetes).not.toContain(`PUT ${catalogue}`)
        expect(serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
        expect(a.transactions.lirePublicationEntretien()).toBeNull()
        if (!envoi) return
        const droit = verrouNatif ? `PROPFIND ${cible}` : `GET verrous/${id}.lock.json`
        if (independante) {
          const edition = [`GET ${catalogue}`, droit, `GET ${cible}`, `PUT ${cible}`]
          if (annonce) {
            expect(requetes[0]).toMatch(/^PUT verrous\/usage-regle-/)
            expect(requetes).toEqual([requetes[0], 'GET verrous/corpus.lock.json', ...edition, requetes[0].replace('PUT ', 'DELETE ')])
          } else expect(requetes).toEqual(edition)
          return
        }
        const attendues = [
          'GET verrous/corpus.lock.json', 'PUT verrous/corpus.lock.json', 'PUT verrous/corpus.lock.json',
          `GET ${catalogue}`, `GET ${catalogue}`, `PUT ${cible}`,
        ]
        attendues.push(droit)
        expect([...requetes].sort()).toEqual(attendues.sort())
      }
    },
  }
}

function bancGitLab(dir: string, fichiers: Map<string, string>) {
  const depot = new DepotMemoire()
  depot.charger(fichiers)
  const branche = 'main'
  const { session, depot: port } = assemblerSessionGitLab({
    destinationId: 'a', dirLocal: dir, branche, ressource: `entretien:${id}`, cheminRelatif: cible,
    journalRepertoire: join(dir, 'suivi'), identite: auteur,
    client: new ClientGitLab({ urlInstance: 'https://test.invalid', projetId: 1,
      autorisation: { type: 'jeton-prive', jeton: 'test' } }, async () => { throw new Error('Réseau inattendu') }),
  })
  // Garder les contrôles de la session assemblée et remplacer seulement son accès au dépôt.
  port.lireFichier = depot.lireFichier.bind(depot)
  port.lireGardeFichier = depot.lireGardeFichier.bind(depot)
  port.lireContenuBrut = depot.lireContenuBrut.bind(depot)
  port.resoudreTete = depot.resoudreTete.bind(depot)
  port.publierCommit = depot.publierCommit.bind(depot)
  port.rechercherCommits = depot.rechercherCommits.bind(depot)
  writeFileSync(join(dir, catalogue), fichiers.get(catalogue)!)
  const store = new CorpusStore(dir)
  store.lectureSeule = true
  const autre = join(dir, 'tiers')
  mkdirSync(autre)
  const coordination = new BailGitLab({ branche, depot, identite: tiers })
  const journal = new JournalPublicationGitLab('b', join(autre, 'suivi'))
  const b = new TransactionsGitLab({
    destination: { fournisseur: 'gitlab', id: 'b', compteId: 'alice', projetId: 1, nomProjet: 'Test', branche, racine: '' },
    store: new CorpusStore(autre), depot, coordination, journal, file: new FileOperationsContexte(),
    publication: new PublieurGitLab({ branche, depot, coordination, journal }),
  })
  return {
    store,
    serveur: (chemin: string) => depot.fichiers.get(chemin)!.contenu,
    ouvrir: async () => {
      expect(await session.ouvrir()).toMatchObject({ etat: 'edition' })
      store.autoriserEcritureEntretien(id)
    },
    supprimer: async (mutation: Suppression) => (await b.executerSuppressionDefinitions(mutation)).valeur,
    renommer: () => b.executerDefinitions(s => s.modifierCategorie('theme30', { nom: 'Nouveau nom' })),
    marquer: () => session.marquerSale(),
    periodique: () => session.publierPeriodique(),
    fermer: () => session.fermer(),
    publier: async () => {
      const resultat = await session.publier()
      return resultat.statut === 'confirme' ? { ok: true } : { ok: false, ...resultat }
    },
    verifierEdition(sale: boolean) {
      const etat = session.etat()
      expect(etat.etat).toBe('edition')
      if (etat.etat === 'edition') expect(etat.revision > etat.revisionPubliee).toBe(sale)
    },
    mesurer() {
      depot.lectures.clear()
      const debut = depot.commits.length
      return (envoi: boolean, controleAttendu = false) => {
        if (controleAttendu) expect(depot.lectures.get(catalogue)).toBeGreaterThan(0)
        const commits = depot.commits.slice(debut)
        expect(commits).toHaveLength(envoi ? 1 : 0)
        if (!envoi) return
        expect(depot.lectures.get(catalogue)).toBe(1)
        expect(commits[0].actions.map(a => a.file_path).sort()).toEqual([
          expect.stringMatching(/^\.sonal\/verrous\//), catalogue, cible,
        ])
      }
    },
  }
}

const retraits: { nom: string; retirer: Suppression; utiliser: Modification; existe: (c: CorpusFichier) => boolean }[] = [
  { nom: 'thème', retirer: s => s.supprimerCategorie('theme30'), existe: c => !!c.codebook.theme30,
    utiliser: e => { e.annotations.find(a => a.type === 'codage')!.code = 'theme30' } },
  { nom: 'catégorie de note', retirer: s => s.supprimerCategorieNote('essai'), existe: c => !!c.categoriesNote?.some(n => n.id === 'essai'),
    utiliser: e => { e.notes![0].categorieId = 'essai' } },
  { nom: 'variable', retirer: s => s.supprimerVariable('horaire'), existe: c => !!c.variables.horaire,
    utiliser: e => { e.meta.valeursGen.horaire = 'jour' } },
  { nom: 'modalité', retirer: s => s.supprimerModalite('equipe', 'soir'), existe: c => c.variables.equipe.modalites.some(m => m.id === 'soir'),
    utiliser: e => { e.participations[1].valeursLoc.equipe = 'soir' } },
]
const note: Modification = e => { e.notes![0].corps = 'Texte corrigé' }
const variante: Modification = e => {
  e.annotations.find(a => a.type === 'anon' && a.regle === 'ville' && a.etat === 'anonymise')!.pseudo = 'Ville B'
}

for (const mode of ['WebDAV coopératif', 'WebDAV natif', 'GitLab']) describe(mode, () => {
  async function banc(anomaliePubliee?: Modification) {
    const dir = mkdtempSync(join(tmpdir(), 'sonal-publication-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const fichiers = fichiersInitiaux()
    if (anomaliePubliee) {
      const entretien: EntretienFichier = JSON.parse(fichiers.get(cible)!)
      // Le store écrit la liste vide à la première sauvegarde. Isoler la correction de note.
      entretien.reperesPassages ??= []
      anomaliePubliee(entretien)
      fichiers.set(cible, JSON.stringify(entretien, null, 2))
    }
    const b = mode === 'GitLab' ? bancGitLab(dir, fichiers) : await bancWebDAV(dir, fichiers, mode === 'WebDAV natif')
    const fichier = join(dir, cible)
    const local = () => readFileSync(fichier, 'utf8')
    async function saisir(modifier: Modification) {
      const avant = local()
      const e: EntretienFichier = JSON.parse(avant)
      modifier(e)
      expect(e).not.toEqual(JSON.parse(avant))
      const { lastModified, formatVersion, ...payload } = e
      b.store.ecrireEntretien(id, payload)
      await b.marquer()
      b.verifierEdition(true)
    }
    return { ...b, local, saisir, fichier }
  }

  const gestes: [string, Modification][] = [
    ['note', note], ['codage', retraits[0].utiliser], ['choix lié', variante],
    ['note et choix lié', e => { note(e); variante(e) }],
  ]
  test.each(gestes)('%s : un seul envoi, catalogue inchangé', async (geste, modifier) => {
    const b = await banc()
    await b.ouvrir()
    const avant = b.serveur(catalogue)
    const verifier = b.mesurer(true, geste.includes('choix lié'))
    await b.saisir(modifier)
    const candidat = b.local()
    expect(await b.publier()).toMatchObject({ ok: true })
    verifier(true)
    expect(b.serveur(cible)).toBe(candidat)
    expect(b.serveur(catalogue)).toBe(avant)
    b.verifierEdition(false)
  })

  test('retour exact à la base publiée : aucun nouvel envoi', async () => {
    const b = await banc()
    await b.ouvrir()
    const base = b.local()
    await b.saisir(note)
    writeFileSync(b.fichier, base)
    await b.marquer()
    const verifier = b.mesurer()
    expect(await b.publier()).toMatchObject({ ok: true })
    verifier(false)
    expect(b.serveur(cible)).toBe(base)
    b.verifierEdition(false)
  })

  test('un libellé modifié par un tiers reste compatible avec un nouveau codage', async () => {
    const b = await banc()
    await b.ouvrir()
    await b.saisir(retraits[0].utiliser)
    await b.renommer()
    expect(await b.publier()).toMatchObject({ ok: true })
    expect(JSON.parse(b.serveur(catalogue)).codebook.theme30.nom).toBe('Nouveau nom')
    expect(b.serveur(cible)).toBe(b.local())
    b.verifierEdition(false)
  })

  test.each(retraits)('$nom : une édition tierce empêche la suppression', async ({ retirer }) => {
    const b = await banc()
    await b.ouvrir()
    await b.saisir(note)
    const avant = b.serveur(catalogue)
    const base = b.serveur(cible)
    const candidat = b.local()
    await expect(b.supprimer(retirer)).rejects.toThrow(/ouvert/)
    expect(b.serveur(catalogue)).toBe(avant)
    expect(b.serveur(cible)).toBe(base)
    expect(b.local()).toBe(candidat)
    b.verifierEdition(true)
  })

  const anomalies: [string, Modification, Modification][] = [
    ['thème', e => { e.annotations.find(a => a.type === 'codage')!.code = 'absent' }, retraits[0].utiliser],
    ['catégorie d’une autre note', e => {
      e.notes!.push({ ...e.notes![0], id: 'autre', rang: 2, categorieId: 'absente' })
    }, e => { e.notes![1].categorieId = 'ncat_generale' }],
    ['variable', e => { e.meta.valeursGen.absente = 'jour' }, e => { delete e.meta.valeursGen.absente }],
    ['modalité', e => { e.participations[1].valeursLoc.equipe = 'absente' }, retraits[3].utiliser],
  ]
  test.each(anomalies)('%s déjà invalide sur le serveur : correction de note puis réparation', async (reference, introduire, reparer) => {
    const b = await banc(introduire)
    await b.ouvrir()
    const avant = b.serveur(cible)
    await b.saisir(note)
    const candidat = b.local()
    const attendu: EntretienFichier = JSON.parse(avant)
    note(attendu)
    attendu.lastModified = JSON.parse(candidat).lastModified
    expect(JSON.parse(candidat)).toEqual(attendu)
    const verifier = b.mesurer(true)
    expect(await b.publier()).toMatchObject({ ok: true })
    verifier(true)
    expect(b.serveur(cible)).toBe(candidat)
    expect(b.local()).toBe(candidat)
    b.verifierEdition(false)

    await b.saisir(reparer)
    const verifierReparation = b.mesurer(true)
    expect(await b.publier()).toMatchObject({ ok: true })
    verifierReparation(true)
    expect(JSON.parse(b.serveur(cible))).toEqual(JSON.parse(b.local()))
    expect(JSON.parse(b.serveur(cible)).notes[0].corps).toBe('Texte corrigé')
    b.verifierEdition(false)

    const repare = b.serveur(cible)
    writeFileSync(b.fichier, candidat)
    await b.marquer()
    const verifierReintroduction = b.mesurer()
    expect(await b.publier()).toMatchObject({ ok: false, raison: 'references' })
    verifierReintroduction(false)
    expect(b.serveur(cible)).toBe(repare)
    expect(b.local()).toBe(candidat)
    b.verifierEdition(true)
    writeFileSync(b.fichier, repare)
    await b.marquer()
    expect(await b.fermer()).toMatchObject({ fermee: true })
  })

  test.each(retraits)('$nom : suppression avant ouverture sur un catalogue périmé', async ({ nom, retirer, utiliser, existe }) => {
    const b = await banc()
    expect(await b.supprimer(retirer)).toMatchObject({ ok: true })
    await b.ouvrir()
    const catalogueRetire = b.serveur(catalogue)
    expect(existe(JSON.parse(catalogueRetire))).toBe(false)
    expect(existe(b.store.ouvrir())).toBe(true)
    const base = b.serveur(cible)
    await b.saisir(e => { note(e); utiliser(e) })
    const candidat = b.local()
    const verifier = b.mesurer()
    expect(await b.publier()).toMatchObject({ ok: false, raison: 'references', message: expect.stringContaining(nom) })
    verifier(false)
    expect(b.serveur(cible)).toBe(base)
    expect(b.serveur(catalogue)).toBe(catalogueRetire)
    expect(b.local()).toBe(candidat)
    b.verifierEdition(true)

    await b.saisir(e => {
      const corrige: EntretienFichier = JSON.parse(base)
      corrige.notes![0].corps = e.notes![0].corps
      Object.assign(e, corrige)
    })
    const verifierCorrection = b.mesurer(true)
    expect(await b.publier()).toMatchObject({ ok: true })
    verifierCorrection(true)
    expect(b.serveur(cible)).toBe(b.local())
    expect(JSON.parse(b.serveur(cible)).notes[0].corps).toBe('Texte corrigé')
    b.verifierEdition(false)
  })

  if (mode !== 'GitLab') test.each(['catégorie supprimée', 'voix absente', 'ancien lien recopié'] as const)(
    'nouvelle note : %s, conserver la saisie et ne publier qu’après correction', async cas => {
      const b = await banc(e => {
        if (cas === 'ancien lien recopié') e.notes![0].participationIds = ['absente']
      })
      if (cas === 'catégorie supprimée') expect(await b.supprimer(retraits[1].retirer)).toMatchObject({ ok: true })
      await b.ouvrir()
      const base = b.serveur(cible)
      await b.saisir(e => {
        const nouvelle = { ...e.notes![0], id: 'nouvelle', corps: 'Saisie à conserver', rang: 1 }
        if (cas === 'catégorie supprimée') nouvelle.categorieId = 'essai'
        else nouvelle.participationIds = ['absente']
        e.notes!.push(nouvelle)
      })
      const candidat = b.local(), refus = b.mesurer()
      expect(await b.publier()).toMatchObject({ ok: false, raison: 'references',
        message: expect.stringContaining(cas === 'catégorie supprimée' ? 'catégorie de note' : 'locuteur introuvable') })
      refus(false, true)
      expect(b.serveur(cible)).toBe(base)
      expect(b.local()).toBe(candidat)
      b.verifierEdition(true)
      await b.saisir(e => Object.assign(e.notes![1], { categorieId: 'ncat_generale', participationIds: ['voix-0'] }))
      const verifier = b.mesurer(true)
      expect(await b.publier()).toMatchObject({ ok: true })
      verifier(true)
      expect(b.serveur(cible)).toBe(b.local())
      expect(JSON.parse(b.serveur(cible)).notes[1].corps).toBe('Saisie à conserver')
    })

  test('publication périodique et fermeture : aucune partie du candidat invalide ne part', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    onTestFinished(() => { vi.useRealTimers() })
    const b = await banc()
    await b.supprimer(retraits[1].retirer)
    await b.ouvrir()
    const base = b.serveur(cible)
    await b.saisir(e => { note(e); retraits[1].utiliser(e) })
    const candidat = b.local()
    const verifier = b.mesurer()
    vi.setSystemTime(Date.now() + 299_000)
    await b.periodique()
    verifier(false, true)
    const verifierFermeture = b.mesurer()
    expect(await b.fermer()).toMatchObject({ fermee: false, raison: 'publication' })
    verifierFermeture(false, true)
    expect(b.local()).toBe(candidat)
    expect(b.serveur(cible)).toBe(base)
    b.verifierEdition(true)
    await b.saisir(e => { e.notes![0].categorieId = 'ncat_generale' })
    const verifierCorrection = b.mesurer(true)
    expect(await b.publier()).toMatchObject({ ok: true })
    verifierCorrection(true)
    expect(await b.fermer()).toMatchObject({ fermee: true })
    expect(JSON.parse(b.serveur(cible)).notes[0].corps).toBe('Texte corrigé')
  })
})
