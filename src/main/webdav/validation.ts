/** Un identifiant ne doit pas permettre de sortir de son dossier WebDAV. */
export function idWebDAVSain(id: string): boolean {
  return !!id && id !== '.' && id !== '..' && !/[/\\\0]/.test(id)
}

/** Vérifie le format de la version sans guillemets renvoyée par le client.
 *  Ce contrôle seul ne prouve pas l’identité du contenu. */
export function etagWebDAVFort(etag: unknown): etag is string {
  return typeof etag === 'string' && !!etag && !/^W\//i.test(etag) && !/["\r\n]/.test(etag)
}
