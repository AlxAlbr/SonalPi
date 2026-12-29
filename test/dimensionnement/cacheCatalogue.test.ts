import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as attendre } from 'node:timers/promises'
import { test } from 'vitest'
import { GardePublicationWebDAV } from '../../src/main/distant/gardePublicationWebDAV'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { SessionsDEntretien } from '../../src/main/distant/sessions'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { ReferencesDefinitionsInvalidesError } from '../../src/shared/corpus/referencesDefinitions'
import type { EntretienFichier } from '../../src/shared/format'
import { corpusReference } from '../fixtures/corpusReference'
import { parentNextcloudLocal } from '../fixtures/nextcloudLocal'
import { sonderCatalogueGitLab, sonderCatalogueWebDAV } from './cacheCatalogue'

const mode = import.meta.env.MODE
const id = 'e001', cible = `entretiens/${id}.json`, catalogue = 'corpus.crp'
const sortie = 'test-results/dimensionnement'

/** Le catalogue a 200 membres. Seul l’entretien édité est installé dans la racine isolée. */
function sources() {
  const { corpus, fichiers } = corpusReference(200)
  const initial = fichiers.get(cible)!
  return { corpus, initial, texte: () => JSON.stringify(corpus, null, 2) }
}

function compteurs() {
  return { requetes: 0, contenus: 0, controles: 0, recus: 0, recusCatalogue: 0, envoyes: 0,
    msCatalogue: 0, msReservation: 0, publications: 0 }
}

/** Ne conserver que les tailles des corps HTTP décodés et les durées, jamais les contenus. */
function instrumenter() {
  let courante = compteurs(), prise = 0
  const transport: typeof fetch = async (entree, init) => {
    const chemin = decodeURIComponent(new URL(String(entree)).pathname)
    const methode = init?.method ?? 'GET'
    const debut = performance.now()
    const reponse = await fetch(entree, init)
    const octets = (await reponse.clone().arrayBuffer()).byteLength
    const fin = performance.now()
    courante.requetes++
    courante.recus += octets
    courante.envoyes += Buffer.byteLength(String(init?.body ?? ''))
    if (chemin.endsWith('/corpus.crp') && ['HEAD', 'GET'].includes(methode)) {
      if (methode === 'HEAD' || reponse.status === 304) courante.controles++
      else courante.contenus++
      courante.recusCatalogue += octets
      courante.msCatalogue += Math.round(fin - debut)
    }
    if (chemin.endsWith('/verrous/corpus.lock.json') && methode === 'PUT' && reponse.ok) {
      if (JSON.parse(String(init?.body)).libre) courante.msReservation = Math.round(fin - prise)
      else prise = fin
    }
    if ((methode === 'PUT' && chemin.endsWith(`/${cible}`)) || (methode === 'POST' && chemin.endsWith('/repository/commits'))) {
      courante.publications++
    }
    return reponse
  }
  return { transport, debut: () => { prise = 0; return courante = compteurs() } }
}

async function comparer(banc: string, source: ReturnType<typeof sources>, sonde: ReturnType<typeof instrumenter>,
  publier: (contenu: string, cache: boolean) => Promise<boolean>, modifier: (contenu: string) => Promise<void>,
  lire: () => Promise<string>) {
  const mesures = []
  const entretien: EntretienFichier = JSON.parse(source.initial)
  const codage = entretien.annotations.find(a => a.type === 'codage')!
  const code = codage.code
  let confirme = source.initial
  for (const [phase, cache] of [
    ['initial', false], ['froid', true],
    ['stable', false], ['stable', true], ['stable', true], ['stable', false],
    ['stable', true], ['stable', false], ['stable', false], ['stable', true],
    ['renommage', false], ['renommage', true], ['retrait', false], ['retrait', true], ['correction', true],
  ] as const) {
    if (phase === 'renommage' || (phase === 'retrait' && !cache)) {
      if (phase === 'renommage') source.corpus.codebook.theme30.nom = cache ? 'Libellé B' : 'Libellé A'
      else delete source.corpus.codebook.theme30
      await modifier(source.texte())
    }
    codage.code = phase === 'retrait' ? 'theme30' : code
    entretien.notes![0].corps = `Correction ${String(mesures.length).padStart(2, '0')}`
    const candidat = JSON.stringify(entretien, null, 2)
    const compte = sonde.debut(), debut = performance.now()
    const ok = await publier(candidat, cache)
    const ms = Math.round(performance.now() - debut)
    assert.equal(ok, phase !== 'retrait')
    assert.equal(compte.publications, ok ? 1 : 0)
    // WebDAV distingue deux versions successives de même taille par un saut de ligne.
    if (ok) confirme = banc !== 'gitlab' && Buffer.byteLength(confirme) === Buffer.byteLength(candidat) ? candidat + '\n' : candidat
    mesures.push({ phase, cache, ok, ms, ...compte })
    assert.ok(await lire() === confirme)
  }
  mkdirSync(sortie, { recursive: true })
  writeFileSync(join(sortie, `catalogue-${banc}.json`), JSON.stringify(mesures, null, 2))
}

test.runIf(mode === 'catalogue-gitlab')('Catalogue : GitLab local', { timeout: 180_000 }, async () => {
  const { configuration, configurationPresente, nettoyer, ouvrirSession, pile, racineDe } = await import('../gitlab/qualificationBanc')
  assert.ok(configurationPresente)
  assert.equal(configuration.url, 'https://127.0.0.1:8443')
  const source = sources(), racine = racineDe('catalogue'), sonde = instrumenter()
  const p = pile({ racine, jeton: configuration.token1!, userId: 'user1', sessionId: 'catalogue', fetchImpl: sonde.transport })
  const chemin = `${racine}/${catalogue}`, fichier = `${racine}/${cible}`
  const session = ouvrirSession(p, fichier, id)
  let actif = false
  sonderCatalogueGitLab(p.depot, chemin, 'main', () => actif)
  try {
    await p.depot.publierCommit('main', 'Catalogue de mesure', [
      { action: 'create', file_path: chemin, content: source.texte() },
      { action: 'create', file_path: fichier, content: source.initial },
    ])
    assert.equal((await session.ouvrir()).etat, 'edition')
    await comparer('gitlab', source, sonde, async (contenu, cache) => {
      actif = cache
      await session.ecrire(contenu)
      await session.marquerSale()
      const resultat = await session.publier()
      if (resultat.statut === 'refuse' && resultat.raison === 'references') return false
      assert.equal(resultat.statut, 'confirme')
      return true
    }, async content => {
      const garde = await p.depot.lireGardeFichier(chemin, 'main')
      assert.ok(garde)
      await p.depot.publierCommit('main', 'Modification du catalogue de mesure', [
        { action: 'update', file_path: chemin, content, last_commit_id: garde.commitId },
      ])
    }, async () => (await p.depot.lireFichier(fichier, 'main'))!.contenu)
    assert.ok((await session.fermer()).fermee)
    const retraits = []
    for (const file_path of [fichier, chemin]) {
      const garde = await p.depot.lireGardeFichier(file_path, 'main')
      assert.ok(garde)
      retraits.push({ action: 'delete' as const, file_path, last_commit_id: garde.commitId })
    }
    await p.depot.publierCommit('main', 'Retrait des fichiers de mesure', retraits)
  } finally {
    await session.fermer().catch(() => {})
    nettoyer(p)
  }
})

for (const port of [8080, 8081]) test.runIf(mode === `catalogue-${port}`)(`Catalogue : Nextcloud ${port}`, { timeout: 180_000 }, async () => {
  const source = sources(), sonde = instrumenter(), parent = parentNextcloudLocal(port)
  const dir = mkdtempSync(join(tmpdir(), 'sonal-catalogue-'))
  const dossier = `sonde/catalogue-${randomUUID()}`
  const config = { ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` }
  const installation = new ClientWebDAV(config)
  const cache = sonderCatalogueWebDAV(sonde.transport, `${config.baseUrl}/${catalogue}`)
  const client = new ClientWebDAV(config, cache.lire)
  const identite = () => ({ userId: config.identifiants.utilisateur, machineId: 'mesure', sessionId: 'catalogue' })
  const gardePublication = new GardePublicationWebDAV(client, identite, dir)
  const sessions = new SessionsDEntretien(client, new MiroirWebDAV(client, dir), identite, undefined, undefined,
    { verrouNatif: port === 8080, gardePublication })
  await parent.creerDossier('sonde')
  await parent.creerDossier(dossier)
  try {
    await installation.creerDossier('verrous')
    await installation.creerDossier('entretiens')
    await installation.putTexte(catalogue, source.texte(), { ifNoneMatch: '*' })
    await installation.putTexte(cible, source.initial, { ifNoneMatch: '*' })
    assert.equal((await sessions.ouvrir(id)).etat, 'a-nous')
    await attendre(1100)
    await comparer(`nextcloud-${port}`, source, sonde, async (contenu, actif) => {
      writeFileSync(join(dir, cible), contenu)
      sessions.noterSale(id)
      cache.commencer(actif)
      try { assert.ok((await sessions.publier(id)).ok); return true }
      catch (e) { if (e instanceof ReferencesDefinitionsInvalidesError) return false; throw e }
    }, async contenu => {
      const version = await installation.getTexteAvecEtag(catalogue)
      assert.ok(version.etag)
      await installation.putTexte(catalogue, contenu, { ifMatch: version.etag })
      await attendre(1100)
    }, () => installation.getTexte(cible))
    assert.ok((await sessions.fermer(id)).fermee)
  } finally {
    try {
      if (sessions.etat(id).etat === 'a-nous' && !gardePublication.lireEnvoi()) {
        writeFileSync(join(dir, cible), await installation.getTexte(cible))
        sessions.noterSale(id)
        await sessions.fermer(id)
      }
      if (!sessions.idsTenus().length) sessions.dispose()
    } finally {
      rmSync(dir, { recursive: true, force: true })
      await parent.supprimer(dossier)
    }
  }
})
