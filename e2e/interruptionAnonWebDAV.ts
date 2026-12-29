import { expect } from '@playwright/test'
import type { ClientWebDAV } from '../src/main/webdav/client'
import { lireIdentifiantFichiers } from '../src/main/webdav/connexionNavigateur'
import { estVerrouLibre, type ContenuVerrou } from '../src/main/verrous/types'

/** Conserve les preuves du premier enregistrement avant l’arrêt du processus de test. */
export async function observerInterruption(client: ClientWebDAV, port: number, operation: RegExp, id = 'e1') {
  const natif = port === 8080
  const entretien = `entretiens/${id}.json`
  const lireCorpus = () => client.getTexteAvecEtag('verrous/corpus.lock.json')
  const lireCible = () => natif ? client.etatVerrouNatif(entretien) : client.getTexteAvecEtag(`verrous/${id}.lock.json`)
  const acquis = await client.getTexte(entretien)
  const corpus = await lireCorpus(), cible = await lireCible()
  const initial: ContenuVerrou = JSON.parse(corpus.contenu)
  const userId = client.config.identifiants.utilisateur
  expect(initial).toMatchObject({ userId, sessionId: expect.stringMatching(operation), machineId: expect.any(String) })
  if (cible && 'contenu' in cible) {
    expect(JSON.parse(cible.contenu)).toMatchObject({ userId, machineId: initial.machineId, sessionId: expect.stringMatching(operation) })
  } else {
    expect(cible).toMatchObject({ owner: userId, verrouille: true })
  }
  return {
    acquis,
    async verifierInchanges() {
      expect(await lireCorpus()).toEqual(corpus)
      expect(await lireCible()).toEqual(cible)
    },
    /** Sur le banc natif, le serveur ne distingue pas deux postes du même compte.
     *  Après l’arrêt prouvé, seul le banc rend le verrou d’entretien resté intact.
     */
    async rendreCibleNative() {
      expect(natif).toBe(true)
      const compte = await lireIdentifiantFichiers({
        urlServeur: new URL(client.config.baseUrl).origin,
        identifiantConnexion: userId,
        motDePasseApplication: client.config.identifiants.motDePasse,
      })
      expect(compte).toBe(initial.userId)
      expect(await client.getTexte(entretien)).toBe(acquis)
      expect(await lireCible()).toEqual(cible)
      await client.deverrouiller(entretien)
    },
    async verifierRepriseCorpus() {
      const actuel: ContenuVerrou = JSON.parse((await lireCorpus()).contenu)
      expect(actuel).toMatchObject({ userId, machineId: initial.machineId, sessionId: expect.stringMatching(operation) })
      expect(actuel.sessionId).not.toBe(initial.sessionId)
    },
    async verifierLiberation() {
      expect(estVerrouLibre((await lireCorpus()).contenu)).toBe(true)
      if (natif) expect(await lireCible()).toBeNull()
      else expect(estVerrouLibre(await client.getTexte(`verrous/${id}.lock.json`))).toBe(true)
    },
  }
}
