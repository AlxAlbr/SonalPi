import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import type { EntretienFichier } from '../../src/shared/format'
import { corpusReference } from '../fixtures/corpusReference'
import { gestesRetrait, preparerRetraitWebDAV, type GesteRetrait } from '../fixtures/retraitsPseudoWebDAV'
import { bancMesurePseudo } from '../fixtures/mesurePseudoWebDAV'

const sortie = 'test-results/dimensionnement'

async function mesurer(geste: GesteRetrait, port?: number) {
  const ref = corpusReference(200), ids = ref.manifeste.cibles.temoin
  ref.corpus.reglesAnon.site.pseudos.push('Site B')
  ref.fichiers.set('corpus.crp', JSON.stringify(ref.corpus, null, 2))
  const dir = mkdtempSync(join(tmpdir(), 'sonal-retrait-'))
  const compteur = () => ({ requetes: 0, lectures: 0, listes: 0, ecrituresVerrouCorpus: 0, ms: 0 })
  const apercu = compteur(), application = compteur(), envois: string[] = []
  let phase = apercu
  const { client, sonde, installer, nettoyer } = bancMesurePseudo(ref, port, (methode, chemin) => {
    phase.requetes++
    if (methode === 'GET' && chemin.startsWith('entretiens/')) phase.lectures++
    if (methode === 'PROPFIND' && chemin === 'entretiens') phase.listes++
    if (methode === 'PUT' && chemin === 'verrous/corpus.lock.json') phase.ecrituresVerrouCorpus++
    if (methode === 'PUT' && (chemin === 'corpus.crp' || chemin.startsWith('entretiens/'))) envois.push(chemin)
  })
  try {
    await installer()
    const miroir = new Map<string, string>()
    const { service, preparer } = preparerRetraitWebDAV(geste, ref.corpus.reglesAnon.site, client, dir, port === 8080,
      (p, contenu) => { miroir.set(p, contenu) })
    const debut = performance.now()
    const p = await preparer()
    assert.deepEqual(p.entretiens.filter(e => e.annotations).map(e => e.id), ids)
    assert.equal(envois.length, 0)
    phase = application
    const confirmation = performance.now(); apercu.ms = Math.round(confirmation - debut)
    const bilan = await service.appliquer(p.token, true)
    application.ms = Math.round(performance.now() - confirmation)
    assert.equal(bilan.statut, 'termine', bilan.motif); assert.equal(bilan.entretiens, 3)
    assert.equal(service.lireSuivi(), null)
    assert.deepEqual(envois, ['corpus.crp', ...ids.map(id => `entretiens/${id}.json`), 'corpus.crp'])
    assert.equal(miroir.size, 4)
    assert.equal(application.lectures, 5 * ids.length)
    assert.equal(application.listes, 4)
    if (!port) assert.equal(application.ecrituresVerrouCorpus, geste === 'retrait' ? 10 : 22)
    for (const [chemin, avant] of ref.fichiers) {
      const distant = await sonde.getTexte(chemin)
      if (!envois.includes(chemin)) { assert.ok(avant === distant, chemin); continue }
      assert.ok(miroir.get(chemin) === distant, chemin)
      if (chemin === 'corpus.crp') {
        const attendu = structuredClone(ref.corpus)
        if (geste === 'retrait') attendu.reglesAnon.site.pseudos = ['Site B']
        else delete attendu.reglesAnon.site
        assert.deepEqual(JSON.parse(distant), attendu)
      } else {
        const attendu: EntretienFichier = JSON.parse(avant), recu: EntretienFichier = JSON.parse(distant)
        if (geste === 'suppression') attendu.annotations = attendu.annotations.filter(a => a.regle !== 'site')
        if (geste === 'dissociation') attendu.definitionsAnonLocales = [{ entite: ['Bellecour'], pseudos: ['Site A', 'Site B'], etat: 'declaration' }]
        for (const a of attendu.annotations.filter(a => a.regle === 'site')) {
          if (geste === 'dissociation') delete a.regle
          else a.pseudo = 'Site B'
        }
        attendu.lastModified = recu.lastModified
        assert.deepEqual(recu, attendu)
      }
    }
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, `${geste}-${port ?? 'simule'}.json`), JSON.stringify({ geste, membres: 200, cibles: 3, apercu, application }, null, 2))
  } finally {
    rmSync(dir, { recursive: true, force: true })
    await nettoyer()
  }
}

test.runIf(import.meta.env.MODE === 'dimensionnement').each(gestesRetrait)(
  'WebDAV simulé, 3 sur 200 : %s', { timeout: 90_000 }, geste => mesurer(geste))
test.runIf(import.meta.env.MODE === 'dimensionnement-retraits-nextcloud').each([8080, 8081])(
  'retraits de pseudonymisation sur Nextcloud réel :%i', { concurrent: true, timeout: 2_400_000 }, async port => {
    for (const geste of gestesRetrait) await mesurer(geste, port)
  })
