import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { preparerContexteNextcloud } from '../../src/main/distant/contexte'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { corpusReference } from '../fixtures/corpusReference'
import { ServeurWebDAVMemoire } from '../webdav/serveurWebdavMemoire'

const gestes = ['creer', 'renommerLocal', 'rapprocher', 'renommerGlobal'] as const

async function mesurer(nombre: number, geste: typeof gestes[number]) {
  const ref = corpusReference(nombre), serveur = new ServeurWebDAVMemoire()
  const global = geste === 'renommerGlobal', rapprochement = geste === 'rapprocher'
  const entretienId = global || geste === 'renommerLocal' ? 'e002' : 'e001'
  const reference = { entretienId, participationId: 'voix-1' }
  const courant = `entretiens/${entretienId}.json`
  if (geste === 'creer') {
    const data = ref.entretiens.find(e => e.id === entretienId)!.data
    data.participations[1].locuteurRef = null
    ref.fichiers.set(courant, JSON.stringify(data, null, 2))
  }
  const dernierModifie = 'Wed, 01 Jan 2025 12:00:00 GMT'
  serveur.creerDossierRelatif('verrous')
  for (const [chemin, contenu] of ref.fichiers) serveur.poser(chemin, contenu, dernierModifie)
  const lectures: string[] = [], envois: string[] = []
  let listes = 0
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, async (url, init) => {
    const r = await serveur.fetch(url, init)
    if (init?.method === 'GET') r.headers.set('Date', 'Wed, 01 Jan 2025 12:00:02 GMT')
    const chemin = new URL(String(url)).pathname.match(/entretiens\/[^/]+\.json$/)?.[0]
    if (chemin && init?.method === 'GET') lectures.push(chemin)
    if (chemin && init?.method === 'PUT') envois.push(chemin)
    return r
  })
  const dirLocal = mkdtempSync(join(tmpdir(), 'sonal-session-reference-'))
  try {
    const { contexte: c } = await preparerContexteNextcloud({ id: 'reference', dirLocal, client, verrouNatif: false,
      identite: () => ({ userId: 'test', machineId: 'poste', sessionId: 'session' }) })
    try {
      const ouvert = await c.ouvrirEntretienPourEdition(entretienId)
      assert.ok(ouvert.ok && ouvert.acces === 'edition')
      const saisie = structuredClone(ouvert.data)
      saisie.notes![0].corps = 'Saisie en cours'
      c.store.ecrireEntretien(entretienId, saisie); c.sessions.noterSale(entretienId)
      const sauvegarde = c.store.lireEntretien(entretienId)
      assert.ok(sauvegarde.ok)
      const avant = sauvegarde.data
      // Le serveur mémoire ne fournit pas les permissions Nextcloud ni les tailles en octets.
      client.propfind = async (dossier, droits) => {
        assert.equal(dossier, 'entretiens'); assert.equal(droits, true)
        listes++
        return ref.entretiens.map(({ id }) => ({ chemin: `${id}.json`, dossier: false, lectureAutorisee: true,
          dernierModifie, etag: serveur.etagDe(`entretiens/${id}.json`) ?? null }))
      }
      lectures.length = 0; envois.length = 0
      const inventaire = global ? await c.apercuRenommageLocuteurDepuisEntretien(reference)
        : rapprochement ? await c.inventaireLocuteursDepuisEntretien(reference) : undefined
      const apercu = { lectures: lectures.length, listes }
      assert.equal(envois.length, 0)
      assert.equal(serveur.contenuDe(courant), ref.fichiers.get(courant))
      lectures.length = 0; listes = 0
      const attendu = JSON.stringify(inventaire), nom = 'Nouveau nom', debut = performance.now()
      const apres = geste === 'creer' ? await c.identifierParticipationAuNommage({ ...reference, nom: avant.participations[1].nom })
        : geste === 'renommerLocal' ? await c.renommerParticipationDepuisEntretien({ ...reference, nomAvant: avant.participations[1].nom, locuteurId: 'temoin', nom })
          : rapprochement ? await c.rapprocherLocuteurDepuisEntretien({ ...reference, source: { entretienId: 'e002', participationId: 'voix-1' }, attendu })
            : await c.renommerLocuteurDepuisEntretien(reference, { type: 'renommerGlobal', locuteurId: 'temoin', nom, attendu })
      const ms = Math.round(performance.now() - debut)
      const cibles = global ? ref.manifeste.cibles.temoin : [entretienId]
      assert.deepEqual(apercu, inventaire ? { lectures: 1, listes: 1 } : { lectures: 0, listes: 0 })
      assert.equal(listes, rapprochement ? 4 : global ? 2 : 0)
      assert.equal(lectures.filter(p => p === courant).length, rapprochement ? 4 : 3)
      const autres = cibles.filter(id => id !== entretienId).map(id => `entretiens/${id}.json`)
      assert.deepEqual(lectures.filter(p => p !== courant), [...autres, ...autres])
      assert.deepEqual(envois, [courant, ...cibles.map(id => `entretiens/${id}.json`)])
      assert.equal(c.lireSuiviCorrectionLocuteurs(), null)
      const session = c.sessions.etat(entretienId)
      assert.ok(session.etat === 'a-nous' && !session.sale)
      const corpus = JSON.parse(serveur.contenuDe('corpus.crp')!)
      const id = apres.participations[1].locuteurRef!
      if (geste === 'creer') assert.ok(id && !Object.hasOwn(ref.corpus.locuteurs, id) && corpus.locuteurs[id].nom === avant.participations[1].nom)
      else assert.equal(id, 'temoin')
      if (rapprochement) assert.ok(!Object.hasOwn(corpus.locuteurs, 'personne-e001'))
      assert.equal(corpus.locuteurs.temoin.nom, global ? nom : ref.corpus.locuteurs.temoin.nom)
      for (const e of ref.entretiens) {
        const chemin = `entretiens/${e.id}.json`, contenu = serveur.contenuDe(chemin)!
        if (!cibles.includes(e.id)) { assert.ok(contenu === ref.fichiers.get(chemin), chemin); continue }
        const copie = structuredClone(e.id === entretienId ? avant : e.data)
        copie.lastModified = corpus.membership[e.id].lastModified
        if (global || geste === 'renommerLocal') copie.participations[1].nom = nom
        else copie.participations[1].locuteurRef = id
        assert.deepEqual(JSON.parse(contenu), copie)
        if (e.id === entretienId) assert.deepEqual(apres, copie)
      }
      return { geste, apercu, lectures: lectures.length, autres: lectures.filter(p => p !== courant).length, listes, ms }
    } finally { await c.fermer() }
  } finally { rmSync(dirLocal, { recursive: true, force: true }) }
}

test.runIf(import.meta.env.MODE === 'dimensionnement').each([120, 200])('locuteurs en session WebDAV sur %i entretiens', { timeout: 180_000 }, async nombre => {
  const mesures = []
  for (const geste of gestes) mesures.push(await mesurer(nombre, geste))
  const sortie = 'test-results/dimensionnement'
  mkdirSync(sortie, { recursive: true })
  writeFileSync(join(sortie, `locuteurs-session-${nombre}.json`), JSON.stringify(mesures, null, 2))
})
