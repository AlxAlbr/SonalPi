import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as attendre } from 'node:timers/promises'
import { test } from 'vitest'
import { LecteurWebDAV } from '../../src/main/distant/lecteurWebDAV'
import { MiroirDistant, type OuvrirLectureDistante } from '../../src/main/distant/miroir'
import { LecteurGitLab } from '../../src/main/gitlab/lecture'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { corpusReference, type CorpusReference } from '../fixtures/corpusReference'
import { parentNextcloudLocal } from '../fixtures/nextcloudLocal'
import { ServeurWebDAVMemoire } from '../webdav/serveurWebdavMemoire'
import { installerReferenceGitLab } from './installerReferenceGitLab'

const mode = import.meta.env.MODE
const sortie = 'test-results/dimensionnement'

/** Chaque limite part d’un dossier vide. Le deuxième tirage réutilise le manifeste sur disque. */
async function comparer(ref: CorpusReference, fournisseur: 'webdav' | 'gitlab', ouvrir: OuvrirLectureDistante, compter: () => number, port?: number) {
  const mesures: { limite: number; froid: boolean; ms: number; requetes: number; entretiens: number }[] = []
  mkdirSync(sortie, { recursive: true })
  const rapport = { fournisseur, port, membres: ref.manifeste.nombre, octets: ref.manifeste.octets, mesures }
  const fichier = join(sortie, `miroir-${port ? `nextcloud-${port}` : fournisseur}.json`)
  // Chaque limite occupe une fois chaque position dans la série.
  for (const limite of [4, 2, 1, 2, 1, 4, 1, 4, 2] as const) {
    const dir = mkdtempSync(join(tmpdir(), 'sonal-miroir-'))
    try {
      for (const froid of [true, false]) {
        const miroir = new MiroirDistant(dir, ouvrir, { fournisseur, destinationId: 'mesure' })
        const avant = compter(), debut = performance.now()
        let dernier = -1
        const resultat = await miroir.tirer([], undefined, (termines, total) => {
          assert.equal(total, ref.manifeste.nombre)
          assert.equal(termines, ++dernier)
        }, limite)
        const ms = Math.round(performance.now() - debut)
        assert.equal(dernier, froid ? ref.manifeste.nombre : -1)
        assert.equal(resultat.telecharges.length, froid ? ref.fichiers.size : 0)
        for (const [chemin, contenu] of ref.fichiers) assert.ok(readFileSync(join(dir, chemin), 'utf8') === contenu)
        mesures.push({ limite, froid, ms, requetes: compter() - avant, entretiens: froid ? dernier : 0 })
        writeFileSync(fichier, JSON.stringify(rapport, null, 2))
      }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
}

test.runIf(mode === 'dimensionnement-miroir')('WebDAV simulé, 200 entretiens, 25 ms par requête', { timeout: 90_000 }, async () => {
  const ref = corpusReference(200), serveur = new ServeurWebDAVMemoire()
  for (const [chemin, contenu] of ref.fichiers) serveur.poser(chemin, contenu)
  let requetes = 0
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, async (url, init) => {
    requetes++
    await attendre(25)
    return serveur.fetch(url, init)
  })
  await comparer(ref, 'webdav', async () => new LecteurWebDAV(client), () => requetes)
})

for (const [banc, port] of [['a', 8080], ['b', 8081]] as const) {
  test.runIf(mode === `dimensionnement-miroir-nextcloud-${banc}`)(`Nextcloud ${banc}, 200 entretiens`, { timeout: 1_800_000 }, async () => {
    const ref = corpusReference(200), parent = parentNextcloudLocal(port)
    const dossier = `sonde/miroir-${randomUUID()}`
    const config = { ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` }
    const installation = new ClientWebDAV(config)
    await parent.creerDossier('sonde')
    await parent.creerDossier(dossier)
    try {
      await installation.creerDossier('entretiens')
      const fichiers = [...ref.fichiers]
      for (let i = 0; i < fichiers.length; i += 2) {
        const lot = await Promise.allSettled(fichiers.slice(i, i + 2).map(([chemin, contenu]) =>
          installation.putTexte(chemin, contenu, { ifNoneMatch: '*' })))
        for (const resultat of lot) if (resultat.status === 'rejected') throw resultat.reason
      }
      let requetes = 0, entretiens = 0
      const client = new ClientWebDAV(config, async (url, init) => {
        assert.ok(init?.method === 'GET' || init?.method === 'PROPFIND')
        requetes++
        if (init.method === 'GET' && new URL(String(url)).pathname.includes('/entretiens/')) entretiens++
        return fetch(url, init)
      })
      await comparer(ref, 'webdav', async () => new LecteurWebDAV(client), () => requetes, port)
      assert.equal(entretiens, 9 * ref.manifeste.nombre)
    } finally { await parent.supprimer(dossier) }
  })
}

test.runIf(mode === 'dimensionnement-miroir-gitlab')('GitLab local, 120 entretiens', { timeout: 480_000 }, async () => {
  const { configuration, configurationPresente, definirPrefixeBanc, nettoyer, pile, racineDe } = await import('../gitlab/qualificationBanc')
  assert.ok(configurationPresente)
  assert.equal(configuration.url, 'https://127.0.0.1:8443')
  definirPrefixeBanc('dimensionnement-miroir')
  const ref = corpusReference(120)
  const existante = process.env.SONAL_MIROIR_RACINE
  if (existante) assert.match(existante, /^qualification\/dimensionnement-miroir-[a-z0-9]+-[a-z0-9]+-120$/)
  const p = pile({ racine: existante || racineDe('120'), jeton: configuration.token1!, userId: 'user1', sessionId: 'miroir' })
  try {
    if (!existante) await installerReferenceGitLab(p, ref)
    const avant = p.commitsEnvoyes.length
    await comparer(ref, 'gitlab', () => LecteurGitLab.depuisBranche(p.client, 'main', p.racine), () => p.requetes.length)
    assert.equal(p.commitsEnvoyes.length, avant)
  } finally { nettoyer(p) }
})
