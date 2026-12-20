import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { preparerContexteNextcloud, type ContexteCorpusDistant } from '../../src/main/distant/contexte'
import { estVerrouLibre } from '../../src/main/verrous/types'
import { ClientWebDAV } from '../../src/main/webdav/client'
import type { EntretienFichier } from '../../src/shared/format'
import { corpusReference } from '../fixtures/corpusReference'
import { parentNextcloudLocal } from '../fixtures/nextcloudLocal'

const sortie = 'test-results/dimensionnement'
const cibleSeule = import.meta.env.MODE === 'dimensionnement-nextcloud-cible'
const cheminCorpus = 'verrous/corpus.lock.json'
const maintenant = () => Math.round(performance.now())

/** Les mesures ne conservent ni contenu métier, ni adresse du dossier, ni en-têtes. */
function compteurs(phase: string) {
  return { phase, debut: maintenant(), ms: 0, requetes: 0, lecturesEntretiens: 0, lecturesCorpus: 0, inventaires: 0,
    envoisEntretiens: 0, envoisCorpus: 0, reservations: 0, rendus: 0, requetesVerrous: 0,
    msPremierEnvoi: 0, msDernierEnvoi: 0, msCorpus: 0, msEntretienMax: 0, msSansRenouvellementMax: 0 }
}

async function campagne(port: number) {
  const ref = corpusReference(200), natif = port === 8080, parent = parentNextcloudLocal(port)
  const id = randomUUID(), dossier = `sonde/dimensionnement-${id}`
  const dir = mkdtempSync(join(tmpdir(), 'sonal-mesures-nc-'))
  const config = { ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` }
  const sonde = new ClientWebDAV(config)
  const rapport = { port, natif, date: new Date().toISOString(), membres: ref.manifeste.nombre, octets: ref.manifeste.octets,
    termine: false, phases: [] as ReturnType<typeof compteurs>[] }
  mkdirSync(sortie, { recursive: true })
  const sauver = () => writeFileSync(join(sortie, `nextcloud-${port}${cibleSeule ? '-cible' : ''}.json`), JSON.stringify(rapport, null, 2))
  let m = compteurs('préparation'), perdre = 0, contexte: ContexteCorpusDistant | undefined
  const envois: string[] = [], verrous = new Map<string, { debut: number; dernier: number }>()
  const phase = async <T>(nom: string, action: () => Promise<T>) => {
    m = compteurs(nom); rapport.phases.push(m); sauver()
    try { return await action() }
    finally { m.ms = maintenant() - m.debut; sauver() }
  }
  const observer = (chemin: string, libre: boolean) => {
    const t = maintenant(), precedent = verrous.get(chemin)
    if (precedent) m.msSansRenouvellementMax = Math.max(m.msSansRenouvellementMax, t - precedent.dernier)
    if (!libre) {
      if (!precedent && chemin !== cheminCorpus) m.reservations++
      verrous.set(chemin, { debut: precedent?.debut ?? t, dernier: t })
    } else if (precedent) {
      if (chemin === cheminCorpus) m.msCorpus = Math.max(m.msCorpus, t - precedent.debut)
      else { m.rendus++; m.msEntretienMax = Math.max(m.msEntretienMax, t - precedent.debut) }
      verrous.delete(chemin)
    }
  }
  const ouvrir = async () => {
    const client = new ClientWebDAV(config, async (input, init) => {
      const methode = init?.method, chemin = String(input).slice(config.baseUrl.length + 1)
      const entretien = chemin.startsWith('entretiens/') && chemin.endsWith('.json')
      const verrou = chemin.startsWith('verrous/') || methode === 'LOCK' || methode === 'UNLOCK'
      m.requetes++
      if (verrou) m.requetesVerrous++
      if (methode === 'PROPFIND' && !entretien) m.inventaires++
      if (methode === 'GET' && entretien) m.lecturesEntretiens++
      if (methode === 'GET' && chemin === 'corpus.crp') m.lecturesCorpus++
      if (m.requetes % 100 === 0) sauver()
      const rep = await fetch(input, init)
      if (!rep.ok) return rep
      if (verrou && methode === 'PUT') observer(chemin, estVerrouLibre(String(init?.body)))
      if (methode === 'LOCK' || methode === 'UNLOCK') observer(chemin, methode === 'UNLOCK')
      if (methode === 'PUT' && chemin === 'corpus.crp') m.envoisCorpus++
      if (methode === 'PUT' && entretien) {
        m.envoisEntretiens++; envois.push(chemin)
        m.msDernierEnvoi = maintenant() - m.debut
        if (!m.msPremierEnvoi) m.msPremierEnvoi = m.msDernierEnvoi
        if (perdre && envois.length === perdre) {
          perdre = 0
          await rep.body?.cancel()
          throw new Error('Retour perdu après acceptation de l’entretien')
        }
      }
      return rep
    })
    const identite = { userId: 'max', machineId: 'dimensionnement', sessionId: randomUUID() }
    const p = await preparerContexteNextcloud({ id, dirLocal: dir, client, identite: () => identite, verrouNatif: natif })
    contexte = p.contexte
    assert.equal(Object.keys(p.corpus.membership).length, 200)
    return p.contexte
  }
  const verifier = (locuteur: 'temoin' | 'enqueteur', nom: string) => {
    const cibles = ref.manifeste.cibles[locuteur]
    assert.deepEqual([...envois].sort(), cibles.map(id => `entretiens/${id}.json`).sort())
    assert.equal(contexte!.lireSuiviCorrectionLocuteurs(), null)
    assert.equal(verrous.size, 0)
    assert.equal(JSON.parse(readFileSync(join(dir, 'corpus.crp'), 'utf8')).locuteurs[locuteur].nom, nom)
    for (const id of cibles) {
      const fichier: EntretienFichier = JSON.parse(readFileSync(join(dir, `entretiens/${id}.json`), 'utf8'))
      assert.equal(fichier.participations.find(p => p.locuteurRef === locuteur)?.nom, nom)
    }
    envois.length = 0
  }
  const verifierServeur = async () => {
    for (const [chemin, avant] of ref.fichiers) {
      const distant = await sonde.getTexte(chemin)
      assert.ok(distant === readFileSync(join(dir, chemin), 'utf8'), `Divergence du miroir : ${chemin}`)
      if (chemin === 'corpus.crp') continue
      const attendu: EntretienFichier = JSON.parse(avant), recu: EntretienFichier = JSON.parse(distant)
      let modifie = false
      for (const p of attendu.participations) {
        if (p.locuteurRef === 'temoin') { p.nom = cibleSeule ? 'Témoin final' : 'Témoin corrigé'; modifie = true }
        if (!cibleSeule && p.locuteurRef === 'enqueteur') { p.nom = 'Enquêteur final'; modifie = true }
      }
      if (modifie) attendu.lastModified = recu.lastModified
      else assert.ok(avant === distant, `Non-cible modifiée : ${chemin}`)
      assert.deepEqual(recu, attendu)
    }
    assert.ok(estVerrouLibre(await sonde.getTexte(cheminCorpus)))
  }
  try {
    await parent.creerDossier('sonde'); await parent.creerDossier(dossier)
    await phase('installation du corpus synthétique', async () => {
      await sonde.creerDossier('entretiens'); await sonde.creerDossier('verrous')
      const fichiers = [...ref.fichiers]
      for (let i = 0; i < fichiers.length; i += 4) {
        await Promise.all(fichiers.slice(i, i + 4).map(([p, contenu]) => sonde.putTexte(p, contenu, { ifNoneMatch: '*' })))
      }
    })
    const initial = await phase('ouverture', ouvrir)
    assert.equal(m.lecturesEntretiens, 200)
    await initial.fermer()
    const c = await phase('réouverture', ouvrir)
    assert.equal(m.lecturesEntretiens, 0)
    const bilan = await phase('premier aperçu', () => c.lireDetailsLocuteursCorrection())
    assert.equal(m.lecturesEntretiens, 0)
    assert.deepEqual(await phase('aperçu identique', () => c.lireDetailsLocuteursCorrection()), bilan)
    assert.equal(m.lecturesEntretiens, 0)
    await phase('3 sur 200', () => c.corrigerLocuteurs({ type: 'renommerGlobal', locuteurId: 'temoin',
      nom: 'Témoin corrigé', attendu: JSON.stringify(bilan.inventaire) }))
    verifier('temoin', 'Témoin corrigé')
    assert.equal(m.lecturesEntretiens, 6)
    if (cibleSeule) {
      for (const nom of ['Témoin renommé', 'Témoin final']) {
        const details = await phase('aperçu après 3 corrections', () => c.lireDetailsLocuteursCorrection())
        await phase('3 sur 200', () => c.corrigerLocuteurs({ type: 'renommerGlobal', locuteurId: 'temoin',
          nom, attendu: JSON.stringify(details.inventaire) }))
        verifier('temoin', nom)
        assert.equal(m.lecturesEntretiens, 6)
      }
      await phase('contrôle final indépendant', verifierServeur)
      rapport.termine = true
      return
    }
    const suivant = await phase('aperçu après 3 corrections', () => c.lireDetailsLocuteursCorrection())
    await phase('150 sur 200', () => c.corrigerLocuteurs({ type: 'renommerGlobal', locuteurId: 'enqueteur',
      nom: 'Enquêteur corrigé', attendu: JSON.stringify(suivant.inventaire) }))
    verifier('enqueteur', 'Enquêteur corrigé')
    const dernier = await phase('aperçu après 150 corrections', () => c.lireDetailsLocuteursCorrection())
    perdre = 75
    await phase('perte de réponse au 75e envoi', () => assert.rejects(c.corrigerLocuteurs({ type: 'renommerGlobal',
      locuteurId: 'enqueteur', nom: 'Enquêteur final', attendu: JSON.stringify(dernier.inventaire) }), /doit être vérifié/))
    assert.equal(envois.length, 75)
    assert.equal(verrous.size, 1); assert.ok(verrous.has(cheminCorpus))
    await c.fermer()
    const reprise = await phase('réouverture après coupure', ouvrir)
    const suivi = reprise.lireSuiviCorrectionLocuteurs()!
    assert.equal(suivi.etat, 'a-verifier'); assert.equal(suivi.termines, 74)
    await phase('vérification', () => reprise.reconcilierCorrectionLocuteurs(suivi.operationId))
    assert.equal(envois.length, 75); assert.equal(reprise.lireSuiviCorrectionLocuteurs()?.termines, 75)
    await phase('reprise', () => reprise.reprendreCorrectionLocuteurs(suivi.operationId))
    verifier('enqueteur', 'Enquêteur final')
    await phase('contrôle final indépendant', verifierServeur)
    rapport.termine = true
  } finally {
    sauver()
    try { await contexte?.fermer() }
    finally {
      rmSync(dir, { recursive: true, force: true })
      await parent.supprimer(dossier)
    }
  }
}

// Les deux serveurs sont indépendants. Chaque essai dispose de sa propre destination.
test.runIf(cibleSeule || import.meta.env.MODE === 'dimensionnement-nextcloud').each([8080, 8081])(
  '200 entretiens sur Nextcloud réel :%i', { concurrent: true, timeout: 3_600_000 }, campagne)
