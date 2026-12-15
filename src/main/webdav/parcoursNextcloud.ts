/**
 *  Parcours des dossiers d'un Nextcloud après connexion par le navigateur.
 *
 *  Le mot de passe d'application reste dans le process principal :
 *  l'interface ne manipule qu'un identifiant de connexion.
 */

import { randomUUID } from 'node:crypto'
import type { ContenuDossierNextcloud } from '../../shared/webdav'
import { ClientWebDAV, type ImplementationFetch } from './client'

const DUREE_SESSION_MS = 30 * 60_000
const NOM_FICHIER_CORPUS = 'corpus.crp'

/** Accès d'une personne à son Nextcloud, tant que Sonal reste ouvert. */
export interface SessionNextcloud {
  id: string
  /** Adresse du site, sans chemin technique. */
  urlServeur: string
  /** Identifiant des fichiers, utilisé dans l'adresse WebDAV. */
  identifiantFichiers: string
  /** Nom de connexion, utilisé pour s'authentifier. */
  utilisateur: string
  motDePasse: string
}

export class SessionsNextcloud {
  private readonly sessions = new Map<string, { session: SessionNextcloud; expireLe: number }>()

  constructor(private readonly maintenant: () => number = Date.now) {}

  creer(acces: Omit<SessionNextcloud, 'id'>): SessionNextcloud {
    this.purger()
    const session = { ...acces, id: randomUUID() }
    this.sessions.set(session.id, { session, expireLe: this.maintenant() + DUREE_SESSION_MS })
    return session
  }

  obtenir(id: string): SessionNextcloud {
    this.purger()
    const trouvee = this.sessions.get(id)
    if (!trouvee) throw new Error('La connexion a expiré : connectez-vous de nouveau.')
    trouvee.expireLe = this.maintenant() + DUREE_SESSION_MS
    return trouvee.session
  }

  private purger(): void {
    const maintenant = this.maintenant()
    for (const [id, { expireLe }] of this.sessions) {
      if (expireLe <= maintenant) this.sessions.delete(id)
    }
  }
}

/** Chemin relatif au dossier personnel, sans barre ni segment ambigu. */
export function normaliserCheminNextcloud(chemin: string): string {
  const propre = chemin.trim().replace(/^\/+|\/+$/g, '')
  if (propre === '') return ''
  const segments = propre.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.includes('\\'))) {
    throw new Error('Ce dossier est invalide.')
  }
  return propre
}

/** Nom de dossier à partir du nom du corpus : les caractères refusés par Nextcloud sont retirés. */
export function nomDossierDepuisCorpus(nomCorpus: string): string {
  const nom = nomCorpus
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .trim()
  if (!nom) throw new Error('Le nom du corpus est invalide.')
  return nom
}

/** Adresse WebDAV d'un dossier de la personne connectée. */
export function adresseDossier(session: SessionNextcloud, chemin: string): string {
  const base = `${session.urlServeur}/remote.php/dav/files/${encodeURIComponent(session.identifiantFichiers)}`
  const propre = normaliserCheminNextcloud(chemin)
  return propre ? `${base}/${propre.split('/').map(encodeURIComponent).join('/')}` : base
}

/** Dossiers d'un dossier, et présence d'un corpus Sonal à cet endroit. */
export async function listerContenuNextcloud(
  session: SessionNextcloud,
  chemin: string,
  faireRequete: ImplementationFetch = fetch,
): Promise<ContenuDossierNextcloud> {
  const propre = normaliserCheminNextcloud(chemin)
  const client = new ClientWebDAV(
    {
      baseUrl: adresseDossier(session, propre),
      identifiants: { utilisateur: session.utilisateur, motDePasse: session.motDePasse },
    },
    faireRequete,
  )
  const entrees = await client.propfind('')
  const dossiers = entrees
    .filter((entree) => entree.dossier && !entree.chemin.includes('/') && !entree.chemin.startsWith('.'))
    .map((entree) => ({
      nom: entree.chemin,
      chemin: propre ? `${propre}/${entree.chemin}` : entree.chemin,
    }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }))
  const contientCorpus = entrees.some((entree) => !entree.dossier && entree.chemin === NOM_FICHIER_CORPUS)
  return { chemin: propre, dossiers, contientCorpus }
}
