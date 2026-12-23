import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { ServeurWebDAVMemoire } from '../webdav/serveurWebdavMemoire'
import type { CorpusReference } from './corpusReference'
import { parentNextcloudLocal } from './nextcloudLocal'

/** La sonde installe et contrôle les données sans compter ses propres requêtes dans la mesure. */
export function bancMesurePseudo(ref: CorpusReference, port: number | undefined, observer: (methode: string, chemin: string) => void) {
  const partage = { utilisateur: 'olivier', motDePasse: 'olivier-olivier-5678' }
  const parent = port ? parentNextcloudLocal(port) : undefined, memoire = new ServeurWebDAVMemoire({ olivier: partage.motDePasse })
  const dossier = `sonde/pseudo-${randomUUID()}`
  const config = parent ? { ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` }
    : { baseUrl: memoire.baseUrl, identifiants: memoire.identifiants }
  const transport = parent ? fetch : memoire.fetch
  const sonde = new ClientWebDAV(config, transport)
  const observerClient = (connexion: typeof config) => new ClientWebDAV(connexion, async (url, init) => {
    observer(init?.method ?? 'GET', String(url).slice(connexion.baseUrl.length + 1))
    const rep = await transport(url, init)
    if (!parent && init?.method === 'GET') {
      rep.headers.set('Date', 'Wed, 01 Jan 2025 12:00:02 GMT')
      if (rep.ok && !rep.headers.has('Last-Modified')) rep.headers.set('Last-Modified', 'Wed, 01 Jan 2025 12:00:00 GMT')
    }
    return rep
  })
  const client = observerClient(config)
  const dernierModifie = 'Wed, 01 Jan 2025 12:00:00 GMT'
  function autreCompte() {
    const baseUrl = parent ? config.baseUrl.replace('/files/max/', '/files/olivier/') : config.baseUrl
    const autre = observerClient({ baseUrl, identifiants: partage })
    if (!parent) simulerPermissions(autre)
    return autre
  }
  async function installer() {
    if (parent) {
      await parent.creerDossier('sonde'); await parent.creerDossier(dossier)
      await sonde.creerDossier('verrous'); await sonde.creerDossier('entretiens')
      const fichiers = [...ref.fichiers]
      for (let i = 0; i < fichiers.length; i += 4) {
        await Promise.all(fichiers.slice(i, i + 4).map(([p, contenu]) => sonde.putTexte(p, contenu, { ifNoneMatch: '*' })))
      }
      return
    }
    memoire.creerDossierRelatif('verrous')
    for (const [p, contenu] of ref.fichiers) memoire.poser(p, contenu, dernierModifie)
    simulerPermissions(client)
  }
  function simulerPermissions(compte: ClientWebDAV) {
    const lister = compte.propfind.bind(compte)
    compte.propfind = async (chemin, droits, reservations) => {
      if (!droits) return lister(chemin, droits, reservations)
      observer('PROPFIND', chemin)
      if (chemin === 'verrous' && reservations) {
        return ref.entretiens.flatMap(({ id }) => {
          const nom = `${id}.lock.json`, fichier = `verrous/${nom}`, contenu = memoire.contenuDe(fichier)
          return contenu ? [{ chemin: nom, dossier: false, lectureAutorisee: true, ecritureAutorisee: true,
            dernierModifie, taille: Buffer.byteLength(contenu), etag: memoire.etagDe(fichier) ?? null }] : []
        })
      }
      assert.equal(chemin, 'entretiens')
      return ref.entretiens.map(({ id }) => ({ chemin: `${id}.json`, dossier: false, lectureAutorisee: true,
        dernierModifie, taille: Buffer.byteLength(memoire.contenuDe(`entretiens/${id}.json`) ?? ''),
        etag: memoire.etagDe(`entretiens/${id}.json`) ?? null }))
    }
  }
  return { client, sonde, installer, autreCompte, nettoyer: () => parent?.supprimer(dossier) }
}
