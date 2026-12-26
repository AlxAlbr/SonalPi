import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, vi } from 'vitest'
import { RenommagesAnon } from '../../src/main/renommagesAnon'
import { JournalRenommageAnonGitLab } from '../../src/main/gitlab/journalRenommageAnon'
import { MAX_ACTIONS_PUBLICATION, MAX_CORPS_PUBLICATION, mesurerCorpsPublication } from '../../src/main/gitlab/publication'
import { DUREE_BAIL_GITLAB_MS } from '../../src/main/gitlab/parametresSession'
import { empreinteBlobMigration } from '../../src/main/gitlab/suiviMigration'
import { corpusReference, type CorpusReference } from '../fixtures/corpusReference'
import { configuration, configurationPresente, definirPrefixeBanc, nettoyer, nouveauDepot, pile, racineDe, type Pile } from '../gitlab/qualificationBanc'

const mode = import.meta.env.MODE
const frequent = mode === 'dimensionnement-pseudo-gitlab-frequent'
const sortie = 'test-results/dimensionnement'

/** Seule la mise en place des données fictives utilise des lots de taille variable. */
async function installer(p: Pile, ref: CorpusReference) {
  const message = 'Dimensionnement : sources synthétiques'
  let actions: { action: 'create'; file_path: string; content: string }[] = []
  for (const [chemin, content] of ref.fichiers) {
    writeFileSync(join(p.dossier, chemin), content)
    const action = { action: 'create' as const, file_path: `${p.racine}/${chemin}`, content }
    if (actions.length && (actions.length >= MAX_ACTIONS_PUBLICATION || mesurerCorpsPublication('main', message, [...actions, action]) > MAX_CORPS_PUBLICATION)) {
      await p.depot.publierCommit('main', message, actions)
      actions = []
    }
    actions.push(action)
  }
  await p.depot.publierCommit('main', message, actions)
}

/** Le transport est chronométré jusqu’aux en-têtes de réponse, hors lecture du corps. */
function phase(p: Pile) {
  const index = p.requetes.length, debut = performance.now()
  return () => {
    const ms = Math.round(performance.now() - debut), requetes = p.requetes.slice(index)
    const commits = p.commitsEnvoyes.filter(c => c.indexRequete >= index)
    const metier = commits.filter(c => c.message.startsWith('Sonal dimensionnement-'))
    const dossier = `${p.racine}/entretiens`, prefixe = `/repository/files/${dossier}/`
    const lectures = requetes.filter(r => r.startsWith('GET ')).map(r => new URL(r.slice(4), configuration.url))
    const arbres = lectures.filter(u => u.pathname.endsWith('/repository/tree') && u.searchParams.get('path') === dossier)
    const fichiers = lectures.map(u => decodeURIComponent(u.pathname))
    const entretiens = fichiers.filter(f => f.includes(prefixe)).map(f => f.split(prefixe)[1]).sort()
    const duree = (i: number) => p.instants[i].fin - p.instants[i].debut
    const tempsCommits = (liste: typeof commits) => Math.round(liste.reduce((n, c) => n + duree(c.indexRequete), 0))
    return { entretiens, mesures: { ms, requetes: requetes.length,
      msHttpCumule: Math.round(requetes.reduce((n, _, i) => n + duree(index + i), 0)),
      msCommits: tempsCommits(commits), msCommitsMetier: tempsCommits(metier),
      pagesArbre: arbres.length, versionsArbre: new Set(arbres.map(u => u.searchParams.get('ref'))).size,
      lecturesCorpus: fichiers.filter(f => f.endsWith(`/repository/files/${p.racine}/corpus.crp`)).length,
      lecturesEntretiens: entretiens.length, commits: commits.length, commitsMetier: metier.length,
      acquisitions: commits.filter(c => c.message.endsWith(' acquisition')).length,
      renouvellements: commits.filter(c => c.message === '[Sonal] Renouvellement du bail').length,
      octetsEnvoyesCommits: commits.reduce((n, c) => n + c.octets, 0) } }
  }
}

/** Contrôle indépendant sur un seul commit, avec le second compte et sans le cache du premier. */
async function verifier(p: Pile, ref: CorpusReference, ids: string[], regleId: string, ancien: string, nouveau: string) {
  const depot = nouveauDepot(configuration.token2!), sha = await depot.resoudreTete('main')
  const corpus = structuredClone(ref.corpus)
  corpus.reglesAnon[regleId].pseudos[0] = nouveau
  const catalogue = await depot.lireFichier(`${p.racine}/corpus.crp`, sha)
  assert.ok(catalogue)
  assert.deepEqual(JSON.parse(catalogue.contenu), corpus)
  assert.deepEqual(p.lireLocal(), corpus)
  const versions = await depot.inventorierBlobs(`${p.racine}/entretiens`, sha)
  assert.equal(versions.size, ref.entretiens.length)
  let annotations = 0
  for (const { id, data } of ref.entretiens) {
    const chemin = `entretiens/${id}.json`, contenu = readFileSync(join(p.dossier, chemin), 'utf8')
    if (ids.includes(id)) {
      const attendu = structuredClone(data), recu = JSON.parse(contenu)
      for (const a of attendu.annotations) {
        if (a.type !== 'anon' || a.regle !== regleId || a.pseudo !== ancien || a.etat === 'exception') continue
        a.pseudo = nouveau; annotations++
      }
      attendu.lastModified = recu.lastModified
      assert.deepEqual(recu, attendu)
    } else assert.ok(contenu === ref.fichiers.get(chemin), chemin)
    assert.equal(versions.get(`${id}.json`), empreinteBlobMigration(contenu), chemin)
  }
  return annotations
}

test.runIf(frequent || mode === 'dimensionnement-pseudo-gitlab-reel').each([120, 200])(
  'renommage GitLab réel sur %i membres', { timeout: 3_600_000 }, async nombre => {
    assert.ok(configurationPresente, 'Chargez qualification.env et le certificat du banc GitLab local.')
    assert.equal(configuration.url, 'https://127.0.0.1:8443')
    definirPrefixeBanc('dimensionnement-pseudo')
    const ref = corpusReference(nombre), cas = `${nombre}-${frequent ? 'frequent' : 'rare'}`
    const ids = frequent ? ref.manifeste.cibles.enqueteur : ref.manifeste.cibles.temoin
    const demande = { regleId: frequent ? 'ville' : 'site', ancienPseudo: frequent ? 'Ville A' : 'Site A', nouveauPseudo: 'Lieu corrigé' }
    const p = pile({ racine: racineDe(cas), jeton: configuration.token1!, userId: 'user1', sessionId: cas,
      corpusLocal: ref.corpus, operation: `dimensionnement-${cas}`, dureeBailMs: DUREE_BAIL_GITLAB_MS })
    try {
      const finInstallation = phase(p)
      await installer(p, ref)
      const installation = finInstallation().mesures
      const service = p.transactions.creerRenommagesAnon(() => [])
      const cache = new RenommagesAnon({ store: () => p.store, local: () => false })
      const finApercu = phase(p)
      const apercu = cache.preparerGitLab(demande, await service.instantane(), service.disponible(), service)
      const avant = finApercu().mesures
      assert.deepEqual(apercu.entretiens.filter(e => e.renommages).map(e => e.id), ids)
      assert.equal(avant.lecturesEntretiens, 0)
      const proto = JournalRenommageAnonGitLab.prototype, ecrire = proto.ecrire
      let msJournal = 0
      const suivi = vi.spyOn(proto, 'ecrire').mockImplementation(function (this: JournalRenommageAnonGitLab, ...args) {
        const debut = performance.now()
        try { ecrire.apply(this, args) } finally { msJournal += performance.now() - debut }
      })
      let liberations = 0
      const rendre = p.coordination.rendreBailNotre.bind(p.coordination)
      const droits = vi.spyOn(p.coordination, 'rendreBailNotre').mockImplementation(async (...args) => {
        const resultat = await rendre(...args)
        if (resultat === 'libere') liberations++
        return resultat
      })
      const finPublication = phase(p)
      const bilan = await service.appliquer(cache.consommerGitLab(apercu.token, true, service)).finally(() => {
        suivi.mockRestore(); droits.mockRestore()
      })
      const { entretiens, mesures: publication } = finPublication()
      assert.equal(bilan.statut, 'termine'); assert.equal(bilan.entretiens, ids.length)
      assert.equal(service.lireSuivi(), null); assert.equal(p.journal.lister().length, 0)
      assert.equal(publication.versionsArbre, 2)
      assert.deepEqual(entretiens, ids.flatMap(id => [`${id}.json`, `${id}.json`]).sort())
      assert.equal(publication.lecturesCorpus, ids.length + 3)
      assert.equal(publication.commitsMetier, ids.length + 1)
      assert.equal(publication.acquisitions, ids.length + 1); assert.equal(liberations, ids.length + 1)
      const finSuivant = phase(p)
      const suivant = await service.instantane()
      const apres = finSuivant().mesures
      assert.equal(suivant.entretiens.length, nombre); assert.ok(suivant.entretiens.every(e => e.ok))
      assert.equal(apres.lecturesEntretiens, 0)
      const annotations = await verifier(p, ref, ids, demande.regleId, demande.ancienPseudo, demande.nouveauPseudo)
      assert.equal(bilan.annotations, annotations)
      mkdirSync(sortie, { recursive: true })
      const rapport = { membres: nombre, cibles: ids.length, annotations, dureeBailMs: DUREE_BAIL_GITLAB_MS, installation, apercu: avant,
        publication: { ...publication, liberations, msJournal: Math.round(msJournal) }, bilanSuivant: apres }
      writeFileSync(join(sortie, `renommage-gitlab-reel-${cas}.json`), JSON.stringify(rapport, null, 2))
    } finally { nettoyer(p) }
  })
