import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { SessionsDEntretien } from '../../src/main/distant/sessions'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { GardePublicationWebDAV } from '../../src/main/distant/gardePublicationWebDAV'
import { ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'
import { fixtureRenommageAnon } from '../fixtures/renommageAnon'

const dossiers: string[] = []; const nettoyeurs: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const nettoyer of nettoyeurs.splice(0)) await nettoyer()
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true })
})
for (const natif of [false, true]) describe(`garde des nouveaux choix WebDAV — ${natif ? 'natif' : 'conditionnel'}`, () => {
  async function banc(maintenant?: () => number) {
    const f = fixtureRenommageAnon(['e1'])
    const serveur = new ServeurWebDAVMemoire(); serveur.creerDossierRelatif('verrous')
    serveur.poser('corpus.crp', JSON.stringify(f.corpus)); serveur.poser('entretiens/e1.json', JSON.stringify(f.sources[0].data))
    const pieges = { corpus: () => {} }
    const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, async (url, init) => {
      const r = await serveur.fetch(url, init)
      if (String(url).endsWith('/corpus.crp') && init?.method === 'GET') pieges.corpus()
      return r
    })
    const dir = mkdtempSync(join(tmpdir(), 'sonal-garde-pseudo-')); dossiers.push(dir)
    const identite = () => ({ userId: 'max', machineId: 'garde', sessionId: 'session-test' })
    const garde = new GardePublicationWebDAV(client, identite, dir, (chemin, contenu, etag) => sessions.confirmerSource(chemin, contenu, etag))
    const sessions = new SessionsDEntretien(client, new MiroirWebDAV(client, dir), identite, undefined, undefined, { verrouNatif: natif, gardePublication: garde, maintenant })
    await sessions.ouvrir('e1')
    const fichier = join(dir, 'entretiens/e1.json')
    nettoyeurs.push(async () => {
      if (sessions.etat('e1').etat === 'a-nous') {
        writeFileSync(fichier, serveur.contenuDe('entretiens/e1.json')!)
        sessions.noterSale('e1')
      }
      await sessions.fermer('e1')
      sessions.dispose()
    })
    f.corpus.reglesAnon.personne.pseudos = ['Nouvelle', 'Rebecca']
    serveur.poser('corpus.crp', JSON.stringify(f.corpus))
    const ecrire = (data = structuredClone(f.sources[0].data)) => { writeFileSync(fichier, JSON.stringify(data)); sessions.noterSale('e1'); return data }
    return { f, serveur, client, garde, sessions, ecrire, identite, dir, pieges }
  }
  test('une transaction commencée pendant la vérification garde son suivi exclusif sur ce poste', async () => {
    const b = await banc()
    const fournisseur = new ProviderPutConditionnel(b.client, b.identite)
    const catalogue = 'verrous/corpus.lock.json', chemin = 'entretiens/e1.json'
    const base = b.serveur.contenuDe(chemin)!
    const correction = JSON.stringify({ ...b.f.sources[0].data, annotations: [] })
    const envoyer = vi.fn(async () => {})
    const debut = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    expect((await fournisseur.acquerir(catalogue)).ok).toBe(true)
    let transaction: Promise<void> | undefined
    try {
      const publication = b.garde.publier(correction, base, envoyer, chemin, {
        cooperative: !natif, correctionLocale: true, revalider: async () => {
          transaction = b.garde.publierSousVerrou(base, base, async () => {
            debut.resolve(); await suite.promise
          }, fournisseur, 'entretiens/e2.json')
          await Promise.race([debut.promise, transaction])
          return b.serveur.etagDe(chemin)!
        },
      })
      await expect(publication).rejects.toThrow(/publication est en cours sur ce poste/)
      expect(envoyer).not.toHaveBeenCalled()
      expect(b.garde.lireEnvoi()?.chemin).toBe('entretiens/e2.json')
    } finally {
      suite.resolve(); await transaction
      await fournisseur.liberer(catalogue)
    }
    expect(b.garde.lireEnvoi()).toBeNull()
  })
  if (!natif) test('l’envoi périodique réutilise le battement sans relire ni réécrire la réservation', async () => {
    let maintenant = Date.now()
    const b = await banc(() => maintenant)
    const data = b.ecrire(); data.participations[0].nom = 'Publication périodique'; b.ecrire(data)
    const lecture = vi.spyOn(b.client, 'getTexteAvecEtag')
    const ecriture = vi.spyOn(b.client, 'putTexte')
    maintenant = Date.parse((b.sessions.etat('e1') as { dernierPubli: string }).dernierPubli) + 299_000
    await b.sessions.tic()
    expect(b.serveur.contenuDe('entretiens/e1.json')).toContain('Publication périodique')
    expect(lecture.mock.calls.filter(([chemin]) => chemin === 'verrous/e1.lock.json')).toHaveLength(0)
    expect(ecriture.mock.calls.filter(([chemin]) => chemin === 'verrous/e1.lock.json')).toHaveLength(1)
  })
  test.each(['normale', 'perdue'])('fermeture pendant un envoi, réponse %s : publie ensuite la saisie suivante une seule fois', async reponse => {
    const b = await banc()
    const chemin = 'entretiens/e1.json'
    const envoyer = b.client.putTexte.bind(b.client)
    const recus: string[] = []
    const premierRecu = Promise.withResolvers<void>()
    const repondre = Promise.withResolvers<void>()
    const secondRecu = Promise.withResolvers<void>()
    const terminer = Promise.withResolvers<void>()
    vi.spyOn(b.client, 'putTexte').mockImplementation(async (destination, contenu, conditions) => {
      const etag = await envoyer(destination, contenu, conditions)
      if (destination !== chemin) return etag
      recus.push(JSON.parse(contenu).participations[0].nom)
      if (recus.length === 1) {
        premierRecu.resolve()
        await repondre.promise
        if (reponse === 'perdue') throw new TypeError('Réponse perdue')
      } else {
        secondRecu.resolve()
        await terminer.promise
      }
      return etag
    })
    const copie = structuredClone(b.f.sources[0].data)
    copie.participations[0].nom = 'Première saisie'
    b.ecrire(copie)
    const publication = b.sessions.publier('e1')
    try {
      await premierRecu.promise
      copie.participations[0].nom = 'Nouvelle saisie'
      b.ecrire(copie)
      const fermeture = b.sessions.fermer('e1')
      expect(recus).toEqual(['Première saisie'])
      repondre.resolve()
      expect(await publication).toEqual({ ok: true })
      await Promise.race([secondRecu.promise, fermeture])
      expect(b.sessions.etat('e1')).toMatchObject({ etat: 'a-nous', sale: true })
      terminer.resolve()
      expect(await fermeture).toEqual({ fermee: true })
      expect(recus).toEqual(['Première saisie', 'Nouvelle saisie'])
      expect(JSON.parse(b.serveur.contenuDe(chemin)!).participations[0].nom).toBe('Nouvelle saisie')
      expect(b.sessions.idsTenus()).toEqual([])
      expect(b.garde.lireEnvoi()).toBeNull()
    } finally {
      repondre.resolve()
      terminer.resolve()
    }
  })
  test.each(['expire', 'marge'])('échéance entretien %s atteinte pendant la lecture des définitions : aucun PUT', async (cas) => {
    const depart = Date.now(); let horloge = depart
    const b = await banc(() => horloge)
    const limite = (b.sessions as unknown as { sessions: Map<string, { droitValideJusqua: number }> }).sessions.get('e1')!.droitValideJusqua
    const original = b.serveur.contenuDe('entretiens/e1.json')
    const data = b.ecrire(); data.participations[0].nom = 'Champ modifié'; b.ecrire(data)
    b.pieges.corpus = () => { horloge = limite + (cas === 'expire' ? 1 : -1_000) }
    try {
      expect(await b.sessions.publier('e1')).toMatchObject({ ok: false })
      expect(b.serveur.contenuDe('entretiens/e1.json')).toBe(original)
      expect(b.garde.lireEnvoi()).toBeNull()
      expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeFalsy()
    } finally { horloge = depart; b.pieges.corpus = () => {} }
  })
  test('expiration corpus après journal mais avant transport : intention effacée, pas de faux PUT indéterminé', async () => {
    const b = await banc(); const depart = Date.now(); let transports = 0
    const horloge = vi.spyOn(Date, 'now').mockReturnValue(depart)
    try {
      await expect(b.garde.publier(JSON.stringify(b.f.sources[0].data), JSON.stringify(b.f.sources[0].data), async (garantir) => {
        horloge.mockReturnValue(depart + 400_000); garantir(); transports++
      }, 'entretiens/e1.json')).rejects.toThrow('va expirer')
      expect(transports).toBe(0)
      expect(b.garde.lireEnvoi()).toBeNull()
      expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeFalsy()
    } finally { horloge.mockRestore() }
  })
  test('choix anciens inchangés, indépendants et exception restent publiables', async () => {
    const b = await banc(); const d = b.ecrire(); d.participations[0].nom = 'Autre champ'; b.ecrire(d)
    expect(await b.sessions.publier('e1')).toEqual({ ok: true })
    expect(JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!).annotations).toEqual(b.f.sources[0].data.annotations)
    await b.sessions.fermer('e1')
  })
  test.each(['nouvelle', 'reactivee', 'rattachee', 'modifiee'])('ancienne variante %s refusée ; correction reste possible dans la même session', async (cas) => {
    const b = await banc(); const d = structuredClone(b.f.sources[0].data)
    let a = d.annotations[0]
    if (cas === 'nouvelle') { a = { ...a, id: 'nouvelle' }; d.annotations.push(a) }
    if (cas === 'reactivee') { a = d.annotations.find((a) => a.id === 'a2')!; a.etat = 'anonymise' }
    if (cas === 'rattachee') { a = d.annotations.find((a) => a.id === 'a3')!; a.regle = "personne" }
    if (cas === 'modifiee') { a = d.annotations.find((a) => a.id === 'a1')!; a.pseudo = 'Claire' }
    b.ecrire(d)
    await expect(b.sessions.publier('e1')).rejects.toThrow('variante choisie n’est plus déclarée')
    expect(b.sessions.etat('e1')).toMatchObject({ etat: 'a-nous', sale: true })
    expect(JSON.parse(b.serveur.contenuDe('entretiens/e1.json')!).annotations).toEqual(b.f.sources[0].data.annotations)
    a.pseudo = 'Nouvelle'; b.ecrire(d)
    expect(await b.sessions.publier('e1')).toEqual({ ok: true })
    await b.sessions.fermer('e1')
  })
  test('la base avance après publication ; réintroduire l’ancien choix n’est pas un choix conservé', async () => {
    const b = await banc(); const d = b.ecrire(); d.annotations[0].pseudo = 'Nouvelle'; b.ecrire(d)
    expect(await b.sessions.publier('e1')).toEqual({ ok: true })
    d.annotations[0].pseudo = 'Claire'; b.ecrire(d)
    await expect(b.sessions.publier('e1')).rejects.toThrow('variante choisie')
  })
  test('verrou corpus tenu pendant l’envoi : aucune modification concurrente des règles', async () => {
    const b = await banc()
    const provider = new ProviderPutConditionnel(b.client, () => ({ ...b.identite(), sessionId: 'concurrente' }))
    let acquisitions = 0
    await b.garde.publier(JSON.stringify(b.f.sources[0].data), JSON.stringify(b.f.sources[0].data), async () => {
      expect((await provider.acquerir('verrous/corpus.lock.json')).ok).toBe(false); acquisitions++
    }, 'entretiens/e1.json')
    expect(acquisitions).toBe(1)
    expect((await provider.acquerir('verrous/corpus.lock.json')).ok).toBe(true)
    await provider.liberer('verrous/corpus.lock.json')
  })
  test('deux envois simultanés de ce poste passent l’un après l’autre, sans se refuser', async () => {
    const b = await banc(); const ordre: string[] = []
    const contenu = JSON.stringify(b.f.sources[0].data)
    const debut = Promise.withResolvers<void>()
    const fin = Promise.withResolvers<void>()
    const premier = b.garde.publier(contenu, contenu, async () => {
      ordre.push('premier-debut')
      debut.resolve()
      await fin.promise
      ordre.push('premier-fin')
    }, 'entretiens/e1.json')
    const second = b.garde.publier(contenu, contenu, async () => { ordre.push('second') }, 'entretiens/e1.json')
    await debut.promise
    expect(ordre).toEqual(['premier-debut'])
    fin.resolve()
    await expect(premier).resolves.toBeUndefined()
    await expect(second).resolves.toBeUndefined()
    expect(ordre).toEqual(['premier-debut', 'premier-fin', 'second'])
    expect(b.serveur.reservationDe('verrous/corpus.lock.json')).toBeFalsy()
  })
  test('contournement direct : changement de définition entre validation et garde finale refuse', async () => {
    const b = await banc(); let lectures = 0; let envois = 0
    const client = new ClientWebDAV(b.client.config, async (url, init) => {
      if (init?.method === 'GET' && String(url).endsWith('corpus.crp') && ++lectures === 2) {
        const corpus = structuredClone(b.f.corpus); corpus.reglesAnon.personne.pseudos = ['Autre']
        b.serveur.poser('corpus.crp', JSON.stringify(corpus))
      }
      return b.serveur.fetch(url, init)
    })
    await expect(new GardePublicationWebDAV(client, b.identite, b.dir).publier(JSON.stringify(b.f.sources[0].data), JSON.stringify(b.f.sources[0].data), async () => { envois++ }, 'entretiens/e1.json')).rejects.toThrow('définitions ont changé')
    expect(envois).toBe(0)
  })
})
