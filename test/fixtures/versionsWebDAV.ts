import { vi } from 'vitest'
import type { ClientWebDAV } from '../../src/main/webdav/client'
import type { ServeurWebDAVMemoire } from '../webdav/serveurWebdavMemoire'

/** Simule les dates et les permissions Nextcloud pour vérifier la réutilisation des textes publiés. */
export function simulerVersionsWebDAV(client: ClientWebDAV, serveur: ServeurWebDAVMemoire,
  membres: { id: string }[], lectureImmediate = false) {
  const dernierModifie = 'Wed, 01 Jan 2025 12:00:00 GMT'
  const repondre = serveur.fetch.bind(serveur)
  vi.spyOn(serveur, 'fetch').mockImplementation(async (url, init) => {
    const rep = await repondre(url, init)
    if (init?.method === 'GET' && String(url).includes('/entretiens/')) {
      rep.headers.set('Last-Modified', dernierModifie)
      rep.headers.set('Date', lectureImmediate ? dernierModifie : 'Wed, 01 Jan 2025 12:00:02 GMT')
    }
    return rep
  })
  const versions = () => membres.map(({ id }) => ({ chemin: `${id}.json`, dossier: false,
    etag: serveur.etagDe(`entretiens/${id}.json`) ?? null, dernierModifie, lectureAutorisee: true }))
  const consulter = client.propfind.bind(client)
  const liste = vi.fn<ClientWebDAV['propfind']>(async () => versions())
  vi.spyOn(client, 'propfind').mockImplementation((...args) => args[0] === 'entretiens' ? liste(...args) : consulter(...args))
  return { liste, versions }
}
