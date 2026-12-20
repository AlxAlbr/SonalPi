import { ClientWebDAV } from '../../src/main/webdav/client'

/** Compte de démonstration des deux bancs Nextcloud locaux. */
export function parentNextcloudLocal(port: number) {
  if (port !== 8080 && port !== 8081) throw new Error('Banc Nextcloud local inconnu.')
  return new ClientWebDAV({ baseUrl: `http://localhost:${port}/remote.php/dav/files/max/MonCorpus`,
    identifiants: { utilisateur: 'max', motDePasse: 'max-max-1234' } })
}
