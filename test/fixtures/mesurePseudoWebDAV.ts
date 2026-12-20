import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { ServeurWebDAVMemoire } from '../webdav/serveurWebdavMemoire'
import type { CorpusReference } from './corpusReference'
import { parentNextcloudLocal } from './nextcloudLocal'

/** La sonde installe et contrôle les données sans compter ses propres requêtes dans la mesure. */
export function bancMesurePseudo(ref: CorpusReference, port: number | undefined, observer: (methode: string, chemin: string) => void) {
  const parent = port ? parentNextcloudLocal(port) : undefined, memoire = new ServeurWebDAVMemoire()
  const dossier = `sonde/pseudo-${randomUUID()}`
  const config = parent ? { ...parent.config, baseUrl: `${parent.config.baseUrl}/${dossier}` }
    : { baseUrl: memoire.baseUrl, identifiants: memoire.identifiants }
  const transport = parent ? fetch : memoire.fetch
  const sonde = new ClientWebDAV(config, transport)
  const client = new ClientWebDAV(config, async (url, init) => {
    observer(init?.method ?? 'GET', String(url).slice(config.baseUrl.length + 1))
    const rep = await transport(url, init)
    if (!parent && init?.method === 'GET') rep.headers.set('Date', 'Wed, 01 Jan 2025 12:00:02 GMT')
    return rep
  })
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
    const dernierModifie = 'Wed, 01 Jan 2025 12:00:00 GMT'
    memoire.creerDossierRelatif('verrous')
    for (const [p, contenu] of ref.fichiers) memoire.poser(p, contenu, dernierModifie)
    client.propfind = async (chemin, droits) => {
      assert.equal(chemin, 'entretiens'); assert.equal(droits, true)
      observer('PROPFIND', chemin)
      return ref.entretiens.map(({ id }) => ({ chemin: `${id}.json`, dossier: false, lectureAutorisee: true,
        dernierModifie, etag: memoire.etagDe(`entretiens/${id}.json`) ?? null }))
    }
  }
  return { client, sonde, installer, nettoyer: () => parent?.supprimer(dossier) }
}
