import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, vi } from 'vitest'
import { RenommagesAnon } from '../../src/main/renommagesAnon'
import type { EntretienFichier } from '../../src/shared/format'
import { corpusReference } from '../fixtures/corpusReference'
import { bancMesurePseudo } from '../fixtures/mesurePseudoWebDAV'
import { profilerJournalRenommage } from '../fixtures/profilJournalRenommage'
import { serviceRenommageWebDAV } from '../fixtures/renommageAnonWebDAV'

const journaux = vi.hoisted(() => new Map<string, { plans: number[]; etats: number[] }>())
vi.mock('node:fs', async original => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, renameSync: (...args: Parameters<typeof fs.renameSync>) => {
    fs.renameSync(...args)
    const chemin = String(args[1]), principal = chemin.replace(/\.plan-[a-f0-9]{64}\.json$/, '.json')
    const journal = journaux.get(principal)
    if (journal) (principal === chemin ? journal.etats : journal.plans).push(fs.statSync(args[1]).size)
  } }
})

const sortie = 'test-results/dimensionnement'
const mode = import.meta.env.MODE
function compteurs(phase: string) {
  return { phase, ms: 0, requetes: 0, lecturesCorpus: 0, lecturesEntretiens: 0, listesVersions: 0,
    ecrituresVerrouCorpus: 0, envoisEntretiens: 0, envoisCorpus: 0 }
}

async function mesurer(regleId: 'site' | 'ville', port?: number) {
  const ref = corpusReference(200), rare = regleId === 'site'
  const ids = rare ? ref.manifeste.cibles.temoin : ref.manifeste.cibles.enqueteur
  const demande = { regleId, ancienPseudo: rare ? 'Site A' : 'Ville A', nouveauPseudo: 'Lieu corrigé' }
  const dir = mkdtempSync(join(tmpdir(), 'sonal-mesures-pseudo-')), journal = join(dir, '.renommage-anon-webdav.json')
  const plans: number[] = [], etats: number[] = [], envois: string[] = [], miroir = new Map<string, string>()
  journaux.set(journal, { plans, etats })
  const phases = ['aperçu', 'avant la définition', 'publication', 'contrôle final', 'aperçu suivant'].map(compteurs)
  let phase = phases[0], debut = 0
  const passer = (i: number) => {
    const fin = performance.now()
    phase.ms = Math.round(fin - debut); debut = fin; phase = phases[i]
  }
  const { client, sonde, installer, nettoyer } = bancMesurePseudo(ref, port, (methode, chemin) => {
    if (methode === 'PUT' && chemin === 'corpus.crp') passer(2)
    phase.requetes++
    if (methode === 'GET' && chemin === 'corpus.crp') phase.lecturesCorpus++
    if (methode === 'GET' && chemin.startsWith('entretiens/')) phase.lecturesEntretiens++
    if (methode === 'PROPFIND' && chemin === 'entretiens') phase.listesVersions++
    if (methode === 'PUT' && chemin === 'verrous/corpus.lock.json') phase.ecrituresVerrouCorpus++
    if (methode === 'PUT' && chemin === 'corpus.crp') phase.envoisCorpus++
    if (methode === 'PUT' && chemin.startsWith('entretiens/')) { phase.envoisEntretiens++; envois.push(chemin) }
  })
  try {
    await installer()
    const { service, store } = serviceRenommageWebDAV(client, dir, port === 8080, [], (p, contenu) => {
      miroir.set(p, contenu)
      if (miroir.size === ids.length + 1) passer(3)
    })
    const apercus = new RenommagesAnon({ store: () => store })
    debut = performance.now()
    const apercu = apercus.preparerWebDAV(demande, await service.instantane(), true, service)
    assert.deepEqual(apercu.obstacles, [])
    assert.deepEqual(apercu.entretiens.filter(e => e.renommages).map(e => e.id), ids)
    passer(1)
    const preparation = apercus.consommerWebDAV(apercu.token, true, service)
    const profil = port ? undefined : profilerJournalRenommage()
    const bilan = await service.appliquer(preparation).finally(() => profil?.restaurer())
    passer(4)
    assert.equal(bilan.statut, 'termine'); assert.equal(bilan.entretiens, ids.length)
    assert.deepEqual(envois, ids.map(id => `entretiens/${id}.json`))
    assert.equal(service.lireSuivi(), null)
    const suivant = apercus.preparerWebDAV({ ...demande, ancienPseudo: demande.nouveauPseudo, nouveauPseudo: demande.ancienPseudo },
      await service.instantane(), true, service)
    phase.ms = Math.round(performance.now() - debut)
    assert.equal(suivant.renommages, apercu.renommages); assert.deepEqual(suivant.obstacles, [])
    let annotations = 0
    for (const [chemin, avant] of ref.fichiers) {
      const distant = await sonde.getTexte(chemin)
      if (miroir.has(chemin)) assert.ok(miroir.get(chemin) === distant, chemin)
      if (chemin === 'corpus.crp') {
        const attendu = structuredClone(ref.corpus)
        attendu.reglesAnon[regleId].pseudos[0] = demande.nouveauPseudo
        assert.deepEqual(JSON.parse(distant), attendu)
      } else if (envois.includes(chemin)) {
        const attendu: EntretienFichier = JSON.parse(avant), recu: EntretienFichier = JSON.parse(distant)
        for (const a of attendu.annotations) {
          if (a.type !== 'anon' || a.regle !== regleId || a.pseudo !== demande.ancienPseudo || a.etat === 'exception') continue
          a.pseudo = demande.nouveauPseudo; annotations++
        }
        attendu.lastModified = recu.lastModified
        assert.deepEqual(recu, attendu)
      } else assert.ok(avant === distant, chemin)
    }
    assert.equal(bilan.annotations, annotations)
    assert.equal(plans.length, 1); assert.equal(etats.length, 2 * ids.length + 4)
    const tailles = [...plans, ...etats]
    const rapport = { serveur: port ?? 'mémoire', membres: 200, cibles: ids.length, annotations, phases, tempsExclusifsJournal: profil?.mesures,
      octetsPlan: plans[0], picProgression: Math.max(...etats),
      ecrituresJournal: tailles.length, picJournal: Math.max(...tailles), cumulJournal: tailles.reduce((a, b) => a + b, 0) }
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, `pseudo-${port ?? 'simule'}-${regleId}.json`), JSON.stringify(rapport, null, 2))
  } finally {
    journaux.delete(journal); rmSync(dir, { recursive: true, force: true })
    await nettoyer()
  }
}

// Le grand lot sollicite fortement le journal local. Ne pas le lancer avec la suite ordinaire.
test.runIf(mode === 'dimensionnement-pseudo').each(['site', 'ville'] as const)(
  'renommage WebDAV simulé : %s', { timeout: 1_800_000 }, id => mesurer(id))
test.runIf(mode === 'dimensionnement-pseudo-nextcloud').each([8080, 8081])(
  'renommage de pseudonyme sur Nextcloud réel :%i', { concurrent: true, timeout: 1_200_000 }, port => mesurer('site', port))
test.runIf(mode === 'dimensionnement-pseudo-frequent-nextcloud').each([8080, 8081])(
  'renommage fréquent sur Nextcloud réel :%i', { concurrent: true, timeout: 2_400_000 }, port => mesurer('ville', port))
