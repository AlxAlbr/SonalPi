import { afterEach, describe, expect, test, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ClientWebDAV, ErreurHttp } from '../../src/main/webdav/client'
import { SessionsDEntretien } from '../../src/main/distant/sessions'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { GardePublicationWebDAV } from '../../src/main/distant/gardePublicationWebDAV'
import { empreinteCorrespondance } from '../../src/main/tablesCorrespondance'
import { preparerContexteNextcloud } from '../../src/main/distant/contexte'
import { JournalSessionsWebDAV } from '../../src/main/distant/journalSessionsWebDAV'
import { contenuVerrou, editionReprenable } from '../../src/main/verrous/providerPutConditionnel'
import { corpusSuppressionDefinitions, entretienSuppressionDefinitions } from '../fixtures/suppressionDefinitions'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const chemin = 'entretiens/e1.json', reservation = 'verrous/e1.lock.json'
const depart = Date.parse('2026-03-01T10:00:00Z')
const moi = { userId: 'max', machineId: 'poste-B', sessionId: 'session-B' }
const ancien = { ...contenuVerrou({ userId: 'max', machineId: 'poste-A', sessionId: 'session-A' }, 300, new Date(depart)), nature: 'edition' as const }
const base = JSON.stringify(entretienSuppressionDefinitions())
const dossiers: string[] = []
const ouvertes: SessionsDEntretien[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  for (const s of ouvertes.splice(0)) await s.fermerToutes()
  vi.useRealTimers()
  for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function banc(verrouNatif = false) {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(depart + 421_000)
  const serveur = new ServeurWebDAVMemoire()
  serveur.creerDossierRelatif('verrous')
  serveur.poser('corpus.crp', JSON.stringify(corpusSuppressionDefinitions()))
  serveur.poser(chemin, base)
  serveur.poser('entretiens/e2.json', base)
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, serveur.fetch)
  const identifierCompte = vi.fn(async () => 'max')
  const droits = vi.spyOn(client, 'verifierEdition').mockImplementation(async cible => ({ etag: serveur.etagDe(cible)!, heureServeur: Date.now() }))
  function poste(identite = moi, dir = mkdtempSync(join(tmpdir(), 'sonal-reprise-'))) {
    dossiers.push(dir)
    const miroir = new MiroirWebDAV(client, dir, undefined, undefined, { fournisseur: 'webdav', destinationId: 'compte' })
    const gardePublication = new GardePublicationWebDAV(client, () => identite, dir, (chemin, contenu, etag) => sessions.confirmerSource(chemin, contenu, etag))
    const sessions = new SessionsDEntretien(client, miroir, () => identite, undefined, undefined, { identifierCompte, gardePublication, verrouNatif })
    ouvertes.push(sessions)
    return { sessions, dir, miroir, gardePublication }
  }
  const b = poste()
  async function proposer() {
    const identifications = identifierCompte.mock.calls.length, verifications = droits.mock.calls.length
    const acces = await b.sessions.ouvrir('e1')
    if (acces.etat !== 'tenu-par-autrui' || !acces.reprise) throw new Error('Proposition attendue')
    expect(identifierCompte.mock.calls.length).toBe(identifications)
    expect(droits.mock.calls.length).toBe(verifications)
    return acces.reprise
  }
  return { ...b, poste, client, serveur, proposer, identifierCompte, droits }
}

describe('reprise explicite d’une édition WebDAV', () => {
  test('seuil strict, autre poste du même compte, aucune opération technique', () => {
    expect(editionReprenable(ancien, moi, depart + 420_000)).toBe(false)
    expect(editionReprenable(ancien, moi, depart + 420_001)).toBe(true)
    for (const ecart of [{ userId: 'olivier' }, { machineId: '' }, { machineId: moi.machineId }, { nature: undefined },
      { sessionId: moi.sessionId }, { sessionId: `theme-${randomUUID()}` }, { ttl: 1 }]) {
      expect(editionReprenable({ ...ancien, ...ecart }, moi, depart + 421_000)).toBe(false)
    }
  })

  test('deux profils : le réveil de A protège son brouillon, sans renouveler ni libérer la réservation de B', async () => {
    const b = banc()
    const a = b.poste({ ...moi, machineId: 'poste-A', sessionId: 'session-A' })
    vi.setSystemTime(depart)
    await a.sessions.ouvrir('e1')
    writeFileSync(join(a.dir, chemin), base.replace('Texte conservé.', 'Brouillon de A'))
    a.sessions.noterSale('e1')
    vi.setSystemTime(depart + 421_000)
    const cle = await b.proposer()
    const version = base.replace('Texte conservé.', 'Publication la plus récente')
    b.serveur.poser(chemin, version)
    expect(await b.sessions.ouvrir('e1', cle)).toMatchObject({ etat: 'a-nous', sale: false })
    expect(readFileSync(join(b.dir, chemin), 'utf8')).toBe(version + '\n')
    const prise = b.serveur.contenuDe(reservation)
    expect(JSON.parse(prise!)).toMatchObject(moi)
    const put = vi.spyOn(b.client, 'putTexte')
    await a.sessions.tic()
    expect(put).not.toHaveBeenCalled()
    expect(a.sessions.etat('e1').etat).toBe('degrade')
    const copies = a.sessions.listerDivergences()
    expect(copies).toHaveLength(1)
    expect(JSON.stringify(a.sessions.lireDivergence(copies[0].chemin))).toContain('Brouillon de A')
    expect(b.serveur.contenuDe(reservation)).toBe(prise)
    expect(b.serveur.contenuDe(chemin)).toBe(version + '\n')
    await expect(b.sessions.ouvrir('e1', cle)).rejects.toThrow('plus valable')
  })

  test.each([depart + 420_000, depart + 600_000, Number.NaN])('expiration non confirmée par l’heure du serveur : %s', async heureServeur => {
    const b = banc()
    b.serveur.poser(reservation, JSON.stringify(ancien))
    const cle = await b.proposer()
    b.droits.mockResolvedValue({ heureServeur, etag: b.serveur.etagDe(chemin)! })
    const put = vi.spyOn(b.client, 'putTexte')
    await expect(b.sessions.ouvrir('e1', cle)).rejects.toThrow(/heure|expiré/)
    expect(put).not.toHaveBeenCalled()
  })

  test('deux reprises sans saisie invalident chacune la version précédente, sans publication métier', async () => {
    const b = banc(), c = b.poste({ ...moi, machineId: 'poste-C', sessionId: 'session-C' })
    b.serveur.poser(reservation, JSON.stringify(ancien))
    const versions = [b.serveur.etagDe(chemin)!]
    expect(await b.sessions.ouvrir('e1', await b.proposer())).toMatchObject({ etat: 'a-nous', sale: false })
    versions.push(b.serveur.etagDe(chemin)!)
    vi.setSystemTime(Date.now() + 421_000)
    const acces = await c.sessions.ouvrir('e1')
    if (acces.etat !== 'tenu-par-autrui' || !acces.reprise) throw new Error('Deuxième reprise attendue.')
    expect(await c.sessions.ouvrir('e1', acces.reprise)).toMatchObject({ etat: 'a-nous', sale: false })
    expect(await c.sessions.fermer('e1')).toEqual({ fermee: true })
    expect(new Set([...versions, b.serveur.etagDe(chemin)]).size).toBe(3)
    for (const version of versions) {
      await expect(b.client.putTexte(chemin, JSON.stringify(entretienSuppressionDefinitions('thème')), { ifMatch: version })).rejects.toMatchObject({ statut: 412 })
    }
    expect(b.serveur.contenuDe(chemin)).toBe(base + '\n\n')
    expect(b.serveur.reservationDe(reservation)).toBeUndefined()
  })

  test.each(['publication', 'réveil'])('retour de l’horloge avant l’acquisition : %s suspendue, copie conservée', async cas => {
    const b = banc()
    await b.sessions.ouvrir('e1')
    writeFileSync(join(b.dir, chemin), base.replace('Texte conservé.', 'Brouillon privé'))
    b.sessions.noterSale('e1')
    vi.setSystemTime(depart)
    if (cas === 'publication') await expect(b.sessions.publier('e1')).resolves.toMatchObject({ ok: false, raison: 'droit-expire' })
    else await b.sessions.tic()
    expect(b.sessions.etat('e1').etat).toBe('degrade')
    expect(b.serveur.contenuDe(chemin)).toBe(base)
    expect(JSON.stringify(b.sessions.lireDivergence(b.sessions.listerDivergences()[0].chemin))).toContain('Brouillon privé')
  })

  test.each(['avant', 'après'])('ajout retardé : arrivée de A %s la publication du poste qui a repris l’édition', async ordre => {
    const b = banc(), a = b.poste({ ...moi, machineId: 'poste-A', sessionId: 'session-A' })
    vi.setSystemTime(depart)
    await a.sessions.ouvrir('e1')
    const saisir = (poste: typeof a, texte: string) => {
      writeFileSync(join(poste.dir, chemin), base.replace('Texte conservé.', `Texte conservé. ${texte}`))
      poste.sessions.noterSale('e1')
    }
    saisir(a, 'Suite A')
    const envoyer = b.client.putTexte.bind(b.client)
    const arrivee = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    const envois = vi.spyOn(b.client, 'putTexte').mockImplementation(async (...args) => {
      if (args[0] === chemin && args[1].includes('Suite A')) { arrivee.resolve(); await suite.promise }
      return envoyer(...args)
    })
    const publication = a.sessions.publier('e1')
    try {
      await Promise.race([arrivee.promise, publication.then(() => { throw new Error('Envoi non observé.') })])
      vi.setSystemTime(depart + 421_000)
      expect(await b.sessions.ouvrir('e1', await b.proposer())).toMatchObject({ etat: 'a-nous' })
      saisir(b, 'Suite B')
      if (ordre === 'après') expect(await b.sessions.publier('e1')).toEqual({ ok: true })
    } finally { suite.resolve() }
    const resultat = await publication
    expect(resultat.ok).toBe(false)
    if (ordre === 'avant') {
      expect(b.serveur.contenuDe(chemin)).toBe(base + '\n')
      expect(await b.sessions.publier('e1')).toEqual({ ok: true })
    }
    await a.sessions.tic()
    expect(b.serveur.contenuDe(chemin)).toContain('Suite B')
    const [copie] = a.sessions.listerDivergences()
    expect(JSON.stringify(a.sessions.lireDivergence(copie.chemin))).toContain('Suite A')
    expect(JSON.parse(b.serveur.contenuDe(reservation)!)).toMatchObject(moi)
    expect(envois.mock.calls.filter(([nom, contenu]) => nom === chemin && contenu.includes('Suite A'))).toHaveLength(1)
  })

  test('réponse retardée après acceptation : la reprise part de la correction et la saisie suivante reste sur A', async () => {
    const b = banc(), a = b.poste({ ...moi, machineId: 'poste-A', sessionId: 'session-A' })
    vi.setSystemTime(depart)
    await a.sessions.ouvrir('e1')
    const premier = base.replace('Texte conservé.', 'Texte conservé. Suite A.')
    const suivant = premier.replace('Suite A.', 'Suite A. Brouillon A.')
    const second = premier.replace('Suite A.', 'Suite A. Suite B.')
    writeFileSync(join(a.dir, chemin), premier)
    a.sessions.noterSale('e1')
    const envoyer = b.client.putTexte.bind(b.client)
    const accepte = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    const envois = vi.spyOn(b.client, 'putTexte').mockImplementation(async (...args) => {
      const resultat = await envoyer(...args)
      if (args[0] === chemin && args[1] === premier) { accepte.resolve(); await suite.promise }
      return resultat
    })
    const publication = a.sessions.publier('e1')
    try {
      await Promise.race([accepte.promise, publication.then(() => { throw new Error('Envoi non observé.') })])
      writeFileSync(join(a.dir, chemin), suivant)
      a.sessions.noterSale('e1')
      vi.setSystemTime(depart + 421_000)
      expect(await b.sessions.ouvrir('e1', await b.proposer())).toMatchObject({ etat: 'a-nous' })
      expect(readFileSync(join(b.dir, chemin), 'utf8')).toBe(premier + '\n')
      writeFileSync(join(b.dir, chemin), second)
      b.sessions.noterSale('e1')
      expect(await b.sessions.publier('e1')).toEqual({ ok: true })
    } finally { suite.resolve(); await publication }
    await a.sessions.tic()
    const [copie] = a.sessions.listerDivergences()
    expect(a.sessions.lireDivergence(copie.chemin)).toEqual(JSON.parse(suivant))
    expect(b.serveur.contenuDe(chemin)).toBe(second)
    expect(JSON.parse(b.serveur.contenuDe(reservation)!)).toMatchObject(moi)
    expect(envois.mock.calls.filter(([nom]) => nom === chemin).map(([, contenu]) => contenu)).toEqual([premier, premier + '\n', second])
  })

  test('après reprise sans saisie puis suppression du thème, le serveur refuse le premier codage retardé', async () => {
    const b = banc(), a = b.poste({ ...moi, machineId: 'poste-A', sessionId: 'session-A' })
    vi.setSystemTime(depart)
    await a.sessions.ouvrir('e1')
    const version = b.serveur.etagDe(chemin)!
    const codage = entretienSuppressionDefinitions('thème')
    writeFileSync(join(a.dir, chemin), JSON.stringify(codage))
    a.sessions.noterSale('e1')
    const arrivee = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    const envoyer = b.client.putTexte.bind(b.client)
    const put = vi.spyOn(b.client, 'putTexte').mockImplementation(async (nom, contenu, options) => {
      if (nom === chemin && contenu === JSON.stringify(codage)) { arrivee.resolve(); await suite.promise }
      return envoyer(nom, contenu, options)
    })
    const publication = a.sessions.publier('e1')
    try {
      await Promise.race([arrivee.promise, publication.then(() => { throw new Error('Envoi non observé.') })])
      expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
      vi.setSystemTime(depart + 421_000)
      expect(await b.sessions.ouvrir('e1', await b.proposer())).toMatchObject({ etat: 'a-nous' })
      expect(await b.sessions.fermer('e1')).toEqual({ fermee: true })
      await supprimerTheme(b)
      expect(b.serveur.etagDe(chemin)).not.toBe(version)
    } finally { suite.resolve(); await publication }
    expect(await publication).toMatchObject({ ok: false })
    await a.sessions.tic()
    const [copie] = a.sessions.listerDivergences()
    expect(a.sessions.lireDivergence(copie.chemin)).toEqual(codage)
    expect(put.mock.calls.filter(([nom]) => nom === chemin).map(([, contenu]) => contenu)).toEqual([JSON.stringify(codage), base + '\n'])
    expect(b.serveur.contenuDe(chemin)).toBe(base + '\n')
  })

  async function supprimerTheme(b: ReturnType<typeof banc>) {
    const dirLocal = mkdtempSync(join(tmpdir(), 'sonal-retrait-theme-'))
    dossiers.push(dirLocal)
    const { contexte } = await preparerContexteNextcloud({ id: 'compte', dirLocal, client: b.client,
      identite: () => ({ ...moi, sessionId: 'suppression' }), verrouNatif: false })
    try {
      const resultat = await contexte.executerSuppressionDefinitions(() => contexte.store.supprimerCategorie('theme'))
      expect(resultat.ok).toBe(true)
      expect(JSON.parse(b.serveur.contenuDe('corpus.crp')!).codebook.theme).toBeUndefined()
    } finally { await contexte.fermer() }
  }

  test('expiration après résultat inconnu : pas de restitution laissant passer un ancien premier usage', async () => {
    const b = banc()
    await b.sessions.ouvrir('e1')
    const codage = entretienSuppressionDefinitions('thème')
    writeFileSync(join(b.dir, chemin), JSON.stringify(codage))
    b.sessions.noterSale('e1')
    const envoyer = b.client.putTexte.bind(b.client)
    const put = vi.spyOn(b.client, 'putTexte').mockImplementation(async (nom, ...args) => {
      if (nom === chemin) throw new TypeError('Hors ligne')
      return envoyer(nom, ...args)
    })
    await expect(b.sessions.publier('e1')).rejects.toThrow('Hors ligne')
    expect(b.gardePublication.lireEnvoi()?.editionSeule).toBeDefined()
    vi.setSystemTime(Date.now() + 421_000)
    await b.sessions.tic()
    expect(b.sessions.etat('e1').etat).toBe('degrade')
    expect((await b.sessions.fermer('e1')).fermee).toBe(false)
    expect(b.serveur.reservationDe(reservation)).toBeDefined()
    expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeUndefined()
    const [copie] = b.sessions.listerDivergences()
    expect(b.sessions.lireDivergence(copie.chemin)).toEqual(codage)
    b.serveur.poser(chemin, JSON.stringify(codage))
    expect((await b.sessions.fermer('e1')).fermee).toBe(true)
    expect(b.serveur.reservationDe(reservation)).toBeUndefined()
    expect(b.gardePublication.lireEnvoi()).toBeNull()
    expect(put.mock.calls.filter(([nom]) => nom === chemin)).toHaveLength(1)
  })

  test.each(['requête', 'réponse'])('la reprise attend la fin d’une publication protégée dont la %s est retardée', async cas => {
    const b = banc()
    const a = b.poste({ ...moi, machineId: 'poste-A', sessionId: 'session-A' })
    vi.setSystemTime(depart)
    await a.sessions.ouvrir('e1')
    // Une nouvelle voix, contrairement à une correction de transcription, réserve le catalogue.
    const candidat = entretienSuppressionDefinitions()
    candidat.participations.push({ id: 'voix', nom: 'Envoi en attente de A', index: 1, locuteurRef: null, valeursLoc: {} })
    writeFileSync(join(a.dir, chemin), JSON.stringify(candidat))
    a.sessions.noterSale('e1')
    const envoyer = b.client.putTexte.bind(b.client)
    let signaler!: () => void, debloquer!: () => void
    const arrivee = new Promise<void>(resolve => { signaler = resolve })
    const attente = new Promise<void>(resolve => { debloquer = resolve })
    const put = vi.spyOn(b.client, 'putTexte').mockImplementation(async (...args) => {
      if (args[0] !== chemin) return envoyer(...args)
      if (cas === 'requête') { signaler(); await attente }
      const resultat = await envoyer(...args)
      if (cas === 'réponse') { signaler(); await attente }
      return resultat
    })
    const publication = a.sessions.publier('e1')
    try {
      await Promise.race([arrivee, publication.then(() => { throw new Error('Envoi non observé.') })])
      expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeDefined()
      vi.setSystemTime(depart + 421_000)
      const cle = await b.proposer()
      await expect(b.sessions.ouvrir('e1', cle)).rejects.toThrow('en cours')
      expect(JSON.parse(b.serveur.contenuDe(reservation)!)).toMatchObject({ machineId: 'poste-A' })
      expect(b.serveur.contenuDe(chemin)?.includes('Envoi en attente de A')).toBe(cas === 'réponse')
    } finally { debloquer() }
    expect(await publication).toEqual({ ok: true })
    expect(await b.sessions.ouvrir('e1', await b.proposer())).toMatchObject({ etat: 'a-nous' })
    expect(readFileSync(join(b.dir, chemin), 'utf8')).toContain('Envoi en attente de A')
    const contenus = put.mock.calls.filter(([cible]) => cible === chemin).map(([, texte]) => texte)
    expect(contenus).toEqual([contenus[0], contenus[0] + '\n'])
    await a.sessions.tic()
    expect(a.sessions.listerDivergences()).toEqual([])
  })

  test.each(['renouvellement', 'autre compte', 'droits', 'hors corpus', 'publication', 'copie locale', 'fermeture'])('refus sans transfert : %s', async motif => {
    const b = banc()
    b.serveur.variantes.etagParSeconde = true
    b.serveur.poser(reservation, JSON.stringify(ancien))
    const cle = await b.proposer()
    if (motif === 'renouvellement') {
      const etag = b.serveur.etagDe(reservation)
      b.serveur.poser(reservation, JSON.stringify({ ...ancien, refreshedAt: new Date().toISOString() }))
      expect(b.serveur.etagDe(reservation)).toBe(etag)
    }
    if (motif === 'autre compte') b.identifierCompte.mockResolvedValue('olivier')
    if (motif === 'droits') b.droits.mockRejectedValue(new Error('Accès refusé'))
    if (motif === 'hors corpus') b.serveur.poser('corpus.crp', JSON.stringify({ ...corpusSuppressionDefinitions(), membership: {}, ordreEntretiens: [] }))
    if (motif === 'publication') b.serveur.poser('verrous/corpus.lock.json', JSON.stringify({ ...ancien, nature: undefined, sessionId: `garde-${randomUUID()}` }))
    if (motif === 'copie locale') new JournalSessionsWebDAV(b.dir, b.client.config.baseUrl).ajouter('e1', 'interrompue', base, 'etag')
    if (motif === 'fermeture') await b.sessions.fermer('e1')
    const avant = b.serveur.contenuDe(reservation)
    const put = vi.spyOn(b.client, 'putTexte')
    await expect(b.sessions.ouvrir('e1', cle)).rejects.toThrow()
    expect(put.mock.calls.some(([chemin]) => chemin === reservation)).toBe(false)
    expect(b.serveur.contenuDe(reservation)).toBe(avant)
    expect(b.serveur.contenuDe(chemin)).toBe(base)
    expect(b.sessions.idsTenus()).toEqual([])
  })

  test('reconnaît le journal historique de publication sans renvoyer le fichier', async () => {
    const b = banc()
    const garde = 'verrous/corpus.lock.json'
    const sessionGarde = `garde-${randomUUID()}`
    const contenu = base.replace('Texte conservé.', 'Envoyé par A')
    b.serveur.poser(chemin, contenu)
    b.serveur.poser(garde, JSON.stringify(contenuVerrou({ ...moi, sessionId: sessionGarde })))
    // Écrire le format historique indépendamment du service de publication actuel.
    const fichier = join(b.dir, '.publication-pseudos-webdav.json')
    writeFileSync(fichier, JSON.stringify({
      version: 1, destination: empreinteCorrespondance(b.client.config.baseUrl), chemin, contenu,
      gardeEdition: { sessionEdition: 'ancienne-session', sessionGarde, etag: b.serveur.etagDe(garde) },
    }))
    const put = vi.spyOn(b.client, 'putTexte')
    await b.gardePublication.reconcilier()
    expect(b.serveur.reservationDe(garde)).toBeUndefined()
    expect(put.mock.calls.some(([cible]) => cible === chemin)).toBe(false)
    expect(b.gardePublication.lireEnvoi()).toBeNull()
    expect(b.serveur.contenuDe(chemin)).toBe(contenu)
  })

  const interruptions = ['acceptée', 'non arrivée', 'saisie ultérieure', 'version différente', 'natif expiré', 'natif maintenu']
  test.each(interruptions)('correction indépendante interrompue puis relance : %s', async cas => {
    const natif = cas.startsWith('natif')
    const b = banc(natif)
    await b.miroir.tirer()
    await b.sessions.ouvrir('e1')
    const fichier = join(b.dir, chemin), catalogue = 'verrous/corpus.lock.json'
    const candidat = base.replace('Texte conservé.', 'Texte conservé. Ajout.')
    const local = cas === 'saisie ultérieure' || cas === 'natif expiré' ? candidat.replace('Ajout.', 'Ajout. Suite.') : candidat
    writeFileSync(fichier, candidat)
    b.sessions.noterSale('e1')
    const envoyer = b.client.putTexte.bind(b.client)
    const put = vi.spyOn(b.client, 'putTexte').mockImplementation(async (...args) => {
      if (args[0] !== chemin) return envoyer(...args)
      if (cas !== 'non arrivée') await envoyer(...args)
      vi.spyOn(b.client, 'getTexteAvecEtag').mockRejectedValueOnce(new TypeError('Hors ligne'))
      throw new TypeError('Réponse perdue')
    })
    await expect(b.sessions.publier('e1')).rejects.toThrow('Réponse perdue')
    expect(b.gardePublication.lireEnvoi()?.editionSeule?.sessionEdition).toBe(moi.sessionId)
    writeFileSync(fichier, local)
    if (cas === 'version différente') b.serveur.poser(chemin, candidat.replace('Ajout.', 'Autre.'))
    // Simuler l’arrêt sans réexécuter la fermeture de l’ancienne session.
    vi.clearAllTimers()
    ouvertes.splice(ouvertes.indexOf(b.sessions), 1)
    if (cas === 'natif expiré') b.serveur.oterVerrouDirect(chemin)
    const { contexte } = await preparerContexteNextcloud({ id: 'compte', dirLocal: b.dir, client: b.client,
      identite: () => ({ ...moi, sessionId: 'relance' }), verrouNatif: natif })
    try {
      if (cas === 'natif expiré') {
        const copies = contexte.sessions.listerDivergences()
        expect(copies).toHaveLength(1)
        expect(contexte.sessions.lireDivergence(copies[0].chemin)).toEqual(JSON.parse(local))
        expect(await contexte.listerOrphelins()).toEqual([])
      } else expect(readFileSync(fichier, 'utf8')).toBe(local)
      if (cas === 'natif maintenu') {
        expect((await contexte.listerOrphelins()).map(o => o.id)).toEqual(['e1'])
        expect(await contexte.reprendreOrphelin(chemin)).toEqual({ ok: true })
        expect(b.serveur.verrouNatifDe(chemin)).toBeUndefined()
      }
      if (cas === 'non arrivée' || cas === 'version différente') {
        expect(contexte.transactions.lirePublicationEntretien()?.contenu).toBe(candidat)
        await expect(contexte.actualiser()).rejects.toThrow(/reste à vérifier/)
        expect(b.serveur.reservationDe(reservation)).toBeDefined()
      } else {
        expect(contexte.transactions.lirePublicationEntretien()).toBeNull()
        expect(b.serveur.contenuDe(chemin)).toBe(candidat)
        if (cas === 'saisie ultérieure') expect((await contexte.listerOrphelins()).map(o => o.id)).toEqual(['e1'])
        else expect(b.serveur.reservationDe(reservation)).toBeUndefined()
      }
      expect(put.mock.calls.filter(([nom]) => nom === chemin)).toHaveLength(1)
      expect(put.mock.calls.some(([nom]) => nom === catalogue)).toBe(false)
    } finally { await contexte.fermer() }
  })

  test.each(['garde remplacée', 'envoi non arrivé', 'saisie ultérieure'])('publication interrompue au redémarrage : %s', async cas => {
    const b = banc()
    await b.miroir.tirer()
    const cible = join(b.dir, chemin), garde = 'verrous/corpus.lock.json'
    const candidat = base.replace('Texte conservé.', 'Envoyé par A')
    const local = cas === 'saisie ultérieure' ? base.replace('Texte conservé.', 'Saisie après envoi') : candidat
    const journal = new JournalSessionsWebDAV(b.dir, b.client.config.baseUrl)
    journal.ajouter('e1', moi.sessionId, base, b.serveur.etagDe(chemin)!)
    b.serveur.poser(reservation, JSON.stringify({ ...contenuVerrou(moi), nature: 'edition' }))
    writeFileSync(cible, local)
    await expect(b.gardePublication.publier(candidat, base, async garantir => {
      garantir()
      if (cas !== 'envoi non arrivé') b.serveur.poser(chemin, candidat)
      throw new Error('Transport interrompu')
    }, chemin, { cooperative: true, correctionLocale: false, revalider: async () => { throw new Error('Attente inattendue') } })).rejects.toThrow('Transport interrompu')
    if (cas === 'garde remplacée') b.serveur.poser(garde, JSON.stringify(contenuVerrou({ ...moi, sessionId: `garde-${randomUUID()}` })))
    const avant = b.serveur.contenuDe(garde)
    const put = vi.spyOn(b.client, 'putTexte')
    const { contexte } = await preparerContexteNextcloud({ id: 'compte', dirLocal: b.dir, client: b.client,
      identite: () => ({ ...moi, sessionId: 'relance' }), verrouNatif: false })
    try {
      expect(readFileSync(cible, 'utf8')).toBe(local)
      expect(b.serveur.contenuDe(chemin)).toBe(cas === 'envoi non arrivé' ? base : candidat)
      expect(put.mock.calls.some(([cible]) => cible === chemin)).toBe(false)
      expect(journal.date('e1')).toBeTruthy()
      if (cas === 'saisie ultérieure') {
        expect(contexte.transactions.lirePublicationEntretien()).toBeNull()
        expect(b.serveur.reservationDe(garde)).toBeUndefined()
        expect((await contexte.listerOrphelins()).map(o => o.id)).toEqual(['e1'])
      } else {
        expect(contexte.transactions.lirePublicationEntretien()?.contenu).toBe(candidat)
        expect(b.serveur.contenuDe(garde)).toBe(avant)
        expect(put).not.toHaveBeenCalled()
      }
    } finally { await contexte.fermer() }
  })

  test.each(['ancien envoi', 'en cours', 'perdue avant', 'perdue après', 'illisible', 'inchangée', 'faible', 'droit repris', 'catalogue perdu'])(
    'avant le transfert, changer une seule fois la version de l’entretien : %s', async motif => {
      const b = banc()
      await b.miroir.tirer()
      const brut = JSON.stringify(ancien), garde = 'verrous/corpus.lock.json'
      b.serveur.poser(reservation, brut)
      const cle = await b.proposer()
      const version = b.serveur.etagDe(chemin)!
      const concurrent = base.replace('Texte conservé.', 'Texte conservé. Ajout.')
      const autre = JSON.stringify({ ...ancien, sessionId: 'ailleurs', userId: 'tiers' })
      const envoyer = b.client.putTexte.bind(b.client)
      const put = vi.spyOn(b.client, 'putTexte').mockImplementation(async (nom, contenu, options) => {
        if (nom !== chemin) return envoyer(nom, contenu, options)
        expect(b.serveur.contenuDe(reservation)).toBe(brut)
        expect(options).toMatchObject({ ifMatch: version, memeVersionAcceptee: true })
        expect(contenu).toBe(base + '\n')
        if (motif === 'ancien envoi') b.serveur.poser(chemin, concurrent)
        if (motif === 'en cours') throw new ErreurHttp(423, 'Occupé')
        if (motif === 'perdue avant') throw new TypeError('Hors ligne')
        const etag = await envoyer(nom, contenu, options)
        if (motif === 'perdue après') throw new TypeError('Hors ligne')
        if (motif === 'illisible') vi.spyOn(b.client, 'getTexteAvecEtag').mockRejectedValueOnce(new TypeError('Hors ligne'))
        if (motif === 'faible' || motif === 'inchangée') {
          vi.spyOn(b.client, 'getTexteAvecEtag').mockResolvedValueOnce({ contenu, etag: motif === 'faible' ? 'W/faible' : version })
        }
        if (motif === 'droit repris') b.serveur.poser(reservation, autre)
        if (motif === 'catalogue perdu') b.serveur.poser(garde, autre)
        return etag
      })
      if (motif === 'perdue après') {
        expect(await b.sessions.ouvrir('e1', cle)).toMatchObject({ etat: 'a-nous', sale: false })
        expect(readFileSync(join(b.dir, chemin), 'utf8')).toBe(base + '\n')
        expect(await b.sessions.fermer('e1')).toEqual({ fermee: true })
      } else {
        await expect(b.sessions.ouvrir('e1', cle)).rejects.toThrow()
        expect(b.sessions.idsTenus()).toEqual([])
        expect(b.sessions.idsRecuperablesLocalement()).toEqual([])
        expect(b.serveur.contenuDe(reservation)).toBe(motif === 'droit repris' ? autre : brut)
        expect(put.mock.calls.some(([nom]) => nom === reservation)).toBe(false)
        if (motif === 'catalogue perdu') expect(b.serveur.contenuDe(garde)).toBe(autre)
        if (motif === 'ancien envoi') expect(b.serveur.contenuDe(chemin)).toBe(concurrent)
        await expect(b.sessions.ouvrir('e1', cle)).rejects.toThrow('plus valable')
      }
      expect(put.mock.calls.filter(([nom]) => nom === chemin)).toHaveLength(1)
    })

  test.each(['réponse perdue', 'relecture impossible', 'données modifiées', 'condition refusée'])('une seule tentative : %s', async motif => {
    const b = banc()
    await b.miroir.tirer()
    b.serveur.poser(reservation, JSON.stringify(ancien))
    const cle = await b.proposer()
    const envoyer = b.client.putTexte.bind(b.client)
    const concurrent = JSON.stringify({ ...ancien, userId: 'olivier', sessionId: 'tiers' })
    let prises = 0
    vi.spyOn(b.client, 'putTexte').mockImplementation(async (cible, texte, options) => {
      if (cible !== reservation || JSON.parse(texte).libre) return envoyer(cible, texte, options)
      prises++
      expect(options?.ifMatch).toBe(b.serveur.etagDe(cible))
      if (motif === 'condition refusée') b.serveur.poser(cible, concurrent)
      const etag = await envoyer(cible, texte, options)
      if (motif === 'réponse perdue') throw new TypeError('Déconnexion')
      if (motif === 'relecture impossible') vi.spyOn(b.client, 'getTexteAvecEtag').mockRejectedValueOnce(new TypeError('Déconnexion'))
      if (motif === 'données modifiées') b.serveur.poser(chemin, base.replace('Texte conservé.', 'Envoi tardif'))
      return etag
    })
    if (motif === 'réponse perdue') {
      expect(await b.sessions.ouvrir('e1', cle)).toMatchObject({ etat: 'a-nous' })
    } else {
      await expect(b.sessions.ouvrir('e1', cle)).rejects.toThrow()
      expect(b.sessions.idsTenus()).toEqual([])
      if (motif === 'condition refusée') expect(b.serveur.contenuDe(reservation)).toBe(concurrent)
      if (motif === 'données modifiées') expect(b.serveur.contenuDe(chemin)).toContain('Envoi tardif')
      if (motif === 'relecture impossible') {
        expect(b.sessions.idsRecuperablesLocalement()).toEqual(['e1'])
        const relance = b.poste({ ...moi, sessionId: 'relance' }, b.dir)
        await relance.sessions.isolerCopiesSansReservation()
        expect(relance.sessions.idsRecuperablesLocalement()).toEqual([])
        expect(b.serveur.reservationDe(reservation)).toBeUndefined()
        expect(b.serveur.contenuDe(chemin)).toBe(base + '\n')
      }
    }
    expect(prises).toBe(1)
  })
})
