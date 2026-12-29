import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, vi } from 'vitest'
import * as fichiersSuivi from '../../src/main/distant/fichiersSuivi'
import type { EntretienFichier } from '../../src/shared/format'
import { corpusRetrait } from '../fixtures/corpusRetrait'
import { gestesRetrait, preparerRetraitWebDAV, type GesteRetrait } from '../fixtures/retraitsPseudoWebDAV'
import { bancMesurePseudo } from '../fixtures/mesurePseudoWebDAV'

const sortie = 'test-results/dimensionnement'
const frequent = import.meta.env.MODE === 'dimensionnement-retraits-frequent'

async function mesurer(geste: GesteRetrait, port?: number) {
  const { ref, ids, regle } = corpusRetrait(200, frequent)
  const dir = mkdtempSync(join(tmpdir(), 'sonal-retrait-'))
  const compteur = () => ({ requetes: 0, lectures: 0, lecturesCorpus: 0, lecturesDroits: 0, listes: 0, ecrituresVerrouCorpus: 0, ms: 0 })
  const apercu = compteur(), application = compteur(), envois: string[] = []
  const sansChangement = !port ? compteur() : undefined
  let phase = apercu, confirmation = 0
  const journal = { octets: 0, plans: 0, progressions: 0, premiereCibleMs: 0, octetsAvantPremiereCible: 0 }
  const ecrire = fichiersSuivi.ecrirePrive
  const sondeJournal = frequent && vi.spyOn(fichiersSuivi, 'ecrirePrive').mockImplementation((chemin, contenu) => {
    ecrire(chemin, contenu)
    if (dirname(chemin) !== dir) return
    journal.octets += Buffer.byteLength(contenu)
    if (chemin.includes('.plan-')) journal.plans++
    else journal.progressions++
  })
  const { client, sonde, installer, nettoyer } = bancMesurePseudo(ref, port, (methode, chemin) => {
    if (frequent && methode === 'PUT' && chemin.startsWith('entretiens/') && !journal.premiereCibleMs) {
      journal.premiereCibleMs = Math.round(performance.now() - confirmation)
      journal.octetsAvantPremiereCible = journal.octets
    }
    phase.requetes++
    if (methode === 'GET' && chemin.startsWith('entretiens/')) phase.lectures++
    if (methode === 'GET' && chemin === 'corpus.crp') phase.lecturesCorpus++
    if ((methode === 'GET' && chemin.startsWith('verrous/')) || (methode === 'PROPFIND' && (chemin === 'verrous' || chemin.startsWith('entretiens/')))) phase.lecturesDroits++
    if (methode === 'PROPFIND' && chemin === 'entretiens') phase.listes++
    if (methode === 'PUT' && chemin === 'verrous/corpus.lock.json') phase.ecrituresVerrouCorpus++
    if (methode === 'PUT' && (chemin === 'corpus.crp' || chemin.startsWith('entretiens/'))) envois.push(chemin)
  })
  try {
    await installer()
    const miroir = new Map<string, string>()
    const { service, preparer } = preparerRetraitWebDAV(geste, regle, client, dir, port === 8080,
      (p, contenu) => { miroir.set(p, contenu) })
    const debut = performance.now()
    let p = await preparer()
    apercu.ms = Math.round(performance.now() - debut)
    if (sansChangement) {
      service.oublierApercu(p.token)
      phase = sansChangement
      const suivant = performance.now()
      p = await preparer()
      sansChangement.ms = Math.round(performance.now() - suivant)
      assert.equal(sansChangement.lectures, 0)
      assert.equal(sansChangement.lecturesDroits, 1)
    }
    assert.deepEqual(p.entretiens.filter(e => e.annotations).map(e => e.id), ids)
    assert.equal(envois.length, 0)
    phase = application
    confirmation = performance.now()
    const bilan = await service.appliquer(p.token, true)
    application.ms = Math.round(performance.now() - confirmation)
    assert.equal(bilan.statut, 'termine', bilan.motif); assert.equal(bilan.entretiens, ids.length)
    assert.equal(service.lireSuivi(), null)
    assert.deepEqual(envois, ['corpus.crp', ...ids.map(id => `entretiens/${id}.json`), 'corpus.crp'])
    assert.equal(miroir.size, ids.length + 1)
    assert.equal(application.lectures, 4 * ids.length)
    assert.equal(application.listes, 4)
    if (frequent) {
      assert.equal(journal.plans, 1)
      assert.equal(journal.progressions, geste === 'dissociation' ? 306 : 457)
    } else if (!port) assert.equal(application.ecrituresVerrouCorpus, { suppression: 2, retrait: 10, dissociation: 2 }[geste])
    for (const [chemin, avant] of ref.fichiers) {
      const distant = await sonde.getTexte(chemin)
      if (!envois.includes(chemin)) { assert.ok(avant === distant, chemin); continue }
      assert.ok(miroir.get(chemin) === distant, chemin)
      if (chemin === 'corpus.crp') {
        const attendu = structuredClone(ref.corpus)
        if (geste === 'retrait') attendu.reglesAnon[regle.id].pseudos = [regle.pseudos[1]]
        else delete attendu.reglesAnon[regle.id]
        assert.deepEqual(JSON.parse(distant), attendu)
      } else {
        const attendu: EntretienFichier = JSON.parse(avant), recu: EntretienFichier = JSON.parse(distant)
        if (geste === 'suppression') attendu.annotations = attendu.annotations.filter(a => a.regle !== regle.id)
        if (geste === 'dissociation') attendu.definitionsAnonLocales = [{ entite: regle.entite, pseudos: regle.pseudos, etat: 'declaration' }]
        for (const a of attendu.annotations.filter(a => a.regle === regle.id)) {
          if (geste === 'dissociation') delete a.regle
          else a.pseudo = regle.pseudos[1]
        }
        attendu.lastModified = recu.lastModified
        assert.deepEqual(recu, attendu)
      }
    }
    mkdirSync(sortie, { recursive: true })
    const suffixe = frequent ? 'frequent' : port ?? 'simule'
    writeFileSync(join(sortie, `${geste}-${suffixe}.json`), JSON.stringify({ geste, membres: 200, cibles: ids.length, apercu, sansChangement, application, journal: frequent ? journal : undefined }, null, 2))
  } finally {
    if (sondeJournal) sondeJournal.mockRestore()
    rmSync(dir, { recursive: true, force: true })
    await nettoyer()
  }
}

test.runIf(frequent).each(gestesRetrait)(
  'WebDAV simulé, 150 sur 200 : %s', { timeout: 1_200_000 }, geste => mesurer(geste))
test.runIf(import.meta.env.MODE === 'dimensionnement').each(gestesRetrait)(
  'WebDAV simulé, 3 sur 200 : %s', { timeout: 90_000 }, geste => mesurer(geste))
test.runIf(import.meta.env.MODE === 'dimensionnement-retraits-nextcloud').each([8080, 8081])(
  'retraits de pseudonymisation sur Nextcloud réel :%i', { concurrent: true, timeout: 2_400_000 }, async port => {
    for (const geste of gestesRetrait) await mesurer(geste, port)
  })
