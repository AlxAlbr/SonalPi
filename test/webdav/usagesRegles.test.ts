import { expect, test, vi } from 'vitest'
import { annoncerUsages, verifierUsagesEnCours } from '../../src/main/distant/usagesReglesWebDAV'
import { ErreurHttp } from '../../src/main/webdav/client'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const chemin = 'entretiens/e1.json'
const catalogue = 'verrous/corpus.lock.json'

function banc() {
  const serveur = new ServeurWebDAVMemoire()
  serveur.creerDossierRelatif('verrous')
  serveur.poser(chemin, '{}')
  const client = serveur.client()
  const annoncer = () => annoncerUsages(client, chemin, { regles: ['ville', 'prenom'], etag: serveur.etagDe(chemin)! })
  const verifier = (regle = 'ville') => verifierUsagesEnCours(serveur.client(), regle)
  const annonces = async () => (await client.propfind('verrous')).filter(f => f.chemin.startsWith('usage-regle-'))
  return { serveur, client, annoncer, verifier, annonces }
}

test('la réponse de création se perd : une seule annonce, sans le texte ni les choix de l’auteur', async () => {
  const { serveur, client, annoncer, verifier, annonces } = banc()
  const envoyer = client.putTexte.bind(client)
  const ecritures = vi.spyOn(client, 'putTexte').mockImplementation(async (...args) => {
    await envoyer(...args)
    throw new TypeError('Réponse perdue')
  })
  const annonce = await annoncer()
  await annonce.verifier()
  expect(ecritures).toHaveBeenCalledTimes(1)
  const [nom, contenu, conditions] = ecritures.mock.calls[0]
  expect(nom).toMatch(/^verrous\/usage-regle-/)
  expect(conditions).toEqual({ ifNoneMatch: '*' })
  expect(JSON.parse(contenu)).toEqual({ id: 'e1', regles: ['ville', 'prenom'], etag: serveur.etagDe(chemin) })
  serveur.poser(catalogue, '{}')
  await verifier('autre')
  for (const id of ['ville', 'prenom']) await expect(verifier(id)).rejects.toThrow(/en train d’utiliser/)
  await annonce.terminer()
  expect(await annonces()).toEqual([])
})

test('une annonce remplacée n’est jamais supprimée par le premier auteur', async () => {
  const { serveur, annoncer, annonces } = banc()
  const annonce = await annoncer()
  const nom = `verrous/${(await annonces())[0].chemin}`
  serveur.poser(nom, 'remplacée')
  await annonce.terminer()
  expect(serveur.contenuDe(nom)).toBe('remplacée')
})

test('un refus certain de création ne donne aucun droit sur l’annonce préexistante', async () => {
  const { serveur, client, annoncer } = banc()
  const lire = vi.spyOn(client, 'getTexteAvecEtag')
  vi.spyOn(client, 'putTexte').mockImplementation(async (nom, contenu) => {
    serveur.poser(nom, contenu)
    throw new ErreurHttp(412, 'Existe déjà')
  })
  await expect(annoncer()).rejects.toThrow(/Impossible de vérifier/)
  expect(lire).not.toHaveBeenCalled()
})

test.each(['dossier incomplet', 'réponse tronquée', 'contenu illisible', 'identifiant invalide'] as const)(
  'ne pas autoriser un retrait sur une preuve insuffisante : %s', async motif => {
    const { serveur, annoncer, verifier, annonces } = banc()
    await annoncer()
    const nom = `verrous/${(await annonces())[0].chemin}`
    if (motif !== 'dossier incomplet') serveur.poser(catalogue, '{}')
    if (motif === 'contenu illisible') serveur.poser(nom, '{')
    if (motif === 'identifiant invalide') serveur.poser(nom, JSON.stringify({ id: '../e1', regles: ['ville'], etag: 'ancienne' }))
    if (motif === 'réponse tronquée') {
      const repondre = serveur.fetch.bind(serveur)
      vi.spyOn(serveur, 'fetch').mockImplementation(async (...args) => {
        const reponse = await repondre(...args)
        const xml = await reponse.text()
        return new Response(xml.slice(0, xml.lastIndexOf('<d:response>')), { status: 207 })
      })
    }
    await expect(verifier()).rejects.toThrow(/Impossible de vérifier|incomplète/)
    expect(serveur.contenuDe(nom)).toBeDefined()
  },
)
