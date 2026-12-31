import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { GardePublicationWebDAV } from '../../src/main/distant/gardePublicationWebDAV'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { SessionsDEntretien } from '../../src/main/distant/sessions'
import { contenuVerrou, ProviderPutConditionnel } from '../../src/main/verrous/providerPutConditionnel'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { corpusReference } from '../fixtures/corpusReference'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const catalogue = 'verrous/corpus.lock.json'
const chemin = (id: string) => `entretiens/${id}.json`
const tiers = { userId: 'alice', machineId: 'autre', sessionId: 'alice' }
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

async function banc(natif: boolean) {
  const serveur = new ServeurWebDAVMemoire({ alice: 'test' })
  serveur.creerDossierRelatif('verrous')
  const { fichiers, corpus } = corpusReference(2)
  for (const [nom, contenu] of fichiers) serveur.poser(nom, contenu)
  async function ouvrir(id: string) {
    const dir = mkdtempSync(join(tmpdir(), 'sonal-notes-'))
    const identite = () => id === 'e001' ? tiers : { userId: 'max', machineId: 'ici', sessionId: 'max' }
    const identifiants = id === 'e001' ? { utilisateur: 'alice', motDePasse: 'test' } : serveur.identifiants
    const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants }, serveur.fetch)
    const garde = new GardePublicationWebDAV(client, identite, dir)
    const sessions = new SessionsDEntretien(client, new MiroirWebDAV(client, dir), identite, undefined, undefined,
      { verrouNatif: natif, gardePublication: garde })
    const fichier = join(dir, chemin(id))
    onTestFinished(async () => {
      if (sessions.versionServeurEnConflit(id)) await sessions.prendreVersionServeur(id)
      else if (sessions.etat(id).etat === 'a-nous') {
        writeFileSync(fichier, serveur.contenuDe(chemin(id))!)
        sessions.noterSale(id)
      }
      await sessions.fermer(id)
      sessions.dispose()
      rmSync(dir, { recursive: true, force: true })
    })
    expect(await sessions.ouvrir(id)).toMatchObject({ etat: 'a-nous' })
    const saisir = (texte: string) => {
      const entretien = JSON.parse(readFileSync(fichier, 'utf8'))
      // Le changement de rôle maintient le parcours protégé pour éprouver l’attente.
      entretien.participations[1].interviewer = !entretien.participations[1].interviewer
      entretien.notes[0].corps = texte
      entretien.notes[0].modifieLe = entretien.lastModified = new Date().toISOString()
      writeFileSync(fichier, JSON.stringify(entretien))
      sessions.noterSale(id)
    }
    saisir('Première correction')
    return { client, garde, sessions, saisir, fichier, publier: () => sessions.publier(id) }
  }
  const b = await ouvrir('e002')
  const envois = vi.spyOn(b.client, 'putTexte')
  const publications = () => envois.mock.calls.filter(([nom]) => nom === chemin('e002')).length
  const reserver = async (operation = 'garde') => {
    const identite = { ...tiers, sessionId: `${operation}-${randomUUID()}` }
    const provider = new ProviderPutConditionnel(serveur.client(), () => identite)
    expect((await provider.acquerir(catalogue)).ok).toBe(true)
    return () => provider.liberer(catalogue)
  }
  return { serveur, corpus, ouvrir, b, publications, reserver }
}

/** Contrôler le moment de la restitution, sans supposer la durée des requêtes. */
function pendantAttente(action: () => Promise<void>) {
  const prendre = ProviderPutConditionnel.prototype.acquerirSiRendu
  return vi.spyOn(ProviderPutConditionnel.prototype, 'acquerirSiRendu').mockImplementationOnce(async function (this: ProviderPutConditionnel, ...args) {
    await action()
    return prendre.apply(this, args)
  })
}

for (const natif of [false, true]) describe(`publications de notes avec changement de rôle : ${natif ? 'natif' : 'coopératif'}`, () => {
  test('un seul clic par auteur et aucune saisie plus récente déclarée publiée à tort', async () => {
    const { serveur, b, ouvrir, publications } = await banc(natif)
    const a = await ouvrir('e001')
    const arrive = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    const envoyer = a.client.putTexte.bind(a.client)
    vi.spyOn(a.client, 'putTexte').mockImplementation(async (nom, contenu, conditions) => {
      if (nom === chemin('e001')) { arrive.resolve(); await suite.promise }
      return envoyer(nom, contenu, conditions)
    })
    const premiere = a.publier()
    try {
      await arrive.promise
      const reprise = pendantAttente(async () => {
        expect(publications()).toBe(0)
        b.saisir('Nouvelle saisie')
        suite.resolve()
        expect(await premiere).toEqual({ ok: true })
      })
      expect(await b.publier()).toEqual({ ok: true })
      expect(reprise).toHaveBeenCalledTimes(1)
      for (const id of ['e001', 'e002']) expect(JSON.parse(serveur.contenuDe(chemin(id))!).notes[0].corps).toBe('Première correction')
      expect(publications()).toBe(1)
      expect(b.sessions.etat('e002')).toMatchObject({ etat: 'a-nous', sale: true })
      expect(await b.sessions.fermer('e002')).toEqual({ fermee: true })
      expect(publications()).toBe(2)
      expect(JSON.parse(serveur.contenuDe(chemin('e002'))!).notes[0].corps).toBe('Nouvelle saisie')
      expect(serveur.reservationDe(catalogue)).toBeUndefined()
    } finally { suite.resolve(); await premiere }
  })

  test('publication périodique, clic et fermeture se partagent la même révision', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { b, publications, reserver } = await banc(natif)
    vi.setSystemTime(Date.now() + 299_000)
    const rendre = await reserver()
    const reprise = pendantAttente(async () => { await rendre() })
    const tic = b.sessions.tic()
    const clic = b.publier()
    const fermeture = b.sessions.fermer('e002')
    await tic
    expect(await clic).toEqual({ ok: true })
    expect(await fermeture).toEqual({ fermee: true })
    expect(reprise).toHaveBeenCalledTimes(1)
    expect(publications()).toBe(1)
  })

  test('une transaction sur un entretien fermé ne fait pas attendre les autres opérations', async () => {
    const { b, reserver, serveur } = await banc(natif)
    const rendre = await reserver()
    const attente = vi.spyOn(ProviderPutConditionnel.prototype, 'acquerirSiRendu')
    const avant = serveur.contenuDe(chemin('e001'))
    try {
      await expect(b.sessions.modifierEntretienFerme('e001', e => { e.notes![0].corps = 'Correction' })).rejects.toThrow(/en cours de modification/)
      expect(attente).not.toHaveBeenCalled()
      expect(serveur.contenuDe(chemin('e001')) === avant).toBe(true)
    } finally { await rendre() }
  })

  test.each(['droit', 'base', 'suppression', 'panne', 'réponse perdue'] as const)('pendant l’attente : %s', async cas => {
    const { serveur, b, publications, reserver, corpus } = await banc(natif)
    const rendre = await reserver()
    const cible = chemin('e002')
    pendantAttente(async () => {
      await rendre()
      if (cas === 'droit') {
        if (natif) serveur.poserVerrouDirect(cible, 'alice')
        else serveur.poser('verrous/e002.lock.json', JSON.stringify(contenuVerrou(tiers)))
      }
      if (cas === 'base') serveur.poser(cible, serveur.contenuDe(cible)! + '\n')
      if (cas === 'suppression') {
        const regleId = JSON.parse(serveur.contenuDe(cible)!).annotations.find((a: { regle?: string }) => a.regle).regle
        serveur.poser('corpus.crp', JSON.stringify({ ...corpus, suppressionAnon: {
          operationId: 'suppression-anon-essai', fournisseur: 'webdav', regleId,
        } }))
      }
      if (cas === 'panne') vi.spyOn(b.client, 'getTexteAvecEtag').mockRejectedValueOnce(new Error('hors ligne'))
    })
    if (cas === 'réponse perdue') {
      let recus = 0
      vi.spyOn(b.client, 'putTexte').mockImplementation(async (nom, contenu, options) => {
        const etag = await ClientWebDAV.prototype.putTexte.call(b.client, nom, contenu, options)
        if (nom === cible) { recus++; throw new TypeError('réponse perdue') }
        return etag
      })
      expect(await b.publier()).toEqual({ ok: true })
      expect(recus).toBe(1)
      expect(b.garde.lireEnvoi()).toBeNull()
    } else {
      const motif = { droit: /droit de modifier/, base: /changé en ligne/, suppression: /en cours de suppression/, panne: /hors ligne/ }
      await expect(b.publier()).rejects.toThrow(motif[cas])
      expect(publications()).toBe(0)
      if (cas === 'droit') {
        if (natif) expect(serveur.verrouNatifDe(cible)?.utilisateur).toBe('alice')
        else expect(JSON.parse(serveur.reservationDe('verrous/e002.lock.json')!).userId).toBe('alice')
        expect(b.sessions.etat('e002').etat).toBe('degrade')
        const [copie] = b.sessions.listerDivergences()
        expect(b.sessions.lireDivergence(copie.chemin)?.notes?.[0].corps).toBe('Première correction')
      } else {
        expect(b.sessions.etat('e002')).toMatchObject({ etat: 'a-nous', sale: true })
        expect(JSON.parse(readFileSync(b.fichier, 'utf8')).notes[0].corps).toBe('Première correction')
      }
    }
    expect(serveur.reservationDe(catalogue)).toBeUndefined()
  })
})

test.each(['garde', 'suppression-anon'])('occupation durable : %s, attente limitée aux gardes courtes', async operation => {
  const { b, publications, reserver } = await banc(false)
  const rendre = await reserver(operation)
  const demande = vi.spyOn(ProviderPutConditionnel.prototype, 'acquerirSiRendu')
  try {
    await expect(b.publier()).rejects.toThrow(/en cours de modification/)
    expect(demande).toHaveBeenCalledTimes(operation === 'garde' ? 3 : 0)
    expect(publications()).toBe(0)
    expect(b.sessions.etat('e002')).toMatchObject({ etat: 'a-nous', sale: true })
  } finally { await rendre() }
})
