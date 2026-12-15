/**
 *  Serveurs Nextcloud proposés à la connexion.
 *
 *  La liste réunit les serveurs fournis avec Sonal, ceux déjà utilisés sur ce
 *  poste (comptes enregistrés) et ceux saisis puis retenus par la personne.
 */

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { ServeurNextcloud } from '../../shared/webdav'
import { normaliserAdresseServeur } from './connexionNavigateur'

/**
 *  Serveurs fournis avec Sonal, par exemple celui d'un établissement.
 *  Chaque entrée est une adresse de site, sans chemin technique.
 */
export const SERVEURS_NEXTCLOUD_DISTRIBUTION: readonly { nom: string; urlServeur: string }[] = [
  // { nom: 'Nextcloud de l\'université', urlServeur: 'https://nuage.exemple.org' },
]

interface FichierServeurs {
  formatVersion: 1
  serveurs: { nom: string; urlServeur: string }[]
}

/** Adresse du site d'un compte WebDAV enregistré, ou null si elle n'est pas reconnaissable. */
export function siteDepuisAdresseDav(urlDav: string): string | null {
  try {
    const url = new URL(urlDav)
    const i = url.pathname.indexOf('/remote.php/')
    if (i < 0) return null
    return `${url.origin}${url.pathname.slice(0, i)}`.replace(/\/+$/, '')
  } catch {
    return null
  }
}

/** Identifiant des fichiers lu dans l'adresse WebDAV d'un compte enregistré. */
export function identifiantFichiersDepuisAdresseDav(urlDav: string): string | null {
  try {
    const m = /\/remote\.php\/dav\/files\/([^/]+)/.exec(new URL(urlDav).pathname)
    return m ? decodeURIComponent(m[1]) : null
  } catch {
    return null
  }
}

export class ServeursNextcloud {
  constructor(
    private readonly fichier: string,
    /** Adresses WebDAV des comptes déjà enregistrés. */
    private readonly adressesComptes: () => string[],
  ) {}

  lister(): ServeurNextcloud[] {
    const vus = new Set<string>()
    const serveurs: ServeurNextcloud[] = []
    const ajouter = (urlServeur: string, nom: string, origine: ServeurNextcloud['origine']): void => {
      const cle = urlServeur.toLowerCase()
      if (vus.has(cle)) return
      vus.add(cle)
      serveurs.push({ urlServeur, nom, origine })
    }
    for (const serveur of SERVEURS_NEXTCLOUD_DISTRIBUTION) {
      const url = normaliserAdresseServeur(serveur.urlServeur)
      if (url) ajouter(url, serveur.nom, 'distribution')
    }
    for (const adresse of this.adressesComptes()) {
      const site = siteDepuisAdresseDav(adresse)
      if (site) ajouter(site, new URL(site).host, 'poste')
    }
    for (const serveur of this.lireRetenus()) ajouter(serveur.urlServeur, serveur.nom, 'poste')
    return serveurs
  }

  /** Retient un serveur saisi par la personne pour les prochaines connexions. */
  retenir(urlServeur: string): void {
    const lus = this.lireRetenus()
    if (lus.some((serveur) => serveur.urlServeur.toLowerCase() === urlServeur.toLowerCase())) return
    lus.push({ urlServeur, nom: new URL(urlServeur).host })
    const temporaire = `${this.fichier}.tmp`
    const contenu: FichierServeurs = { formatVersion: 1, serveurs: lus }
    writeFileSync(temporaire, JSON.stringify(contenu, null, 2), 'utf8')
    renameSync(temporaire, this.fichier)
  }

  private lireRetenus(): { nom: string; urlServeur: string }[] {
    if (!existsSync(this.fichier)) return []
    try {
      const lu = JSON.parse(readFileSync(this.fichier, 'utf8')) as Partial<FichierServeurs>
      if (!Array.isArray(lu.serveurs)) return []
      return lu.serveurs.filter(
        (serveur): serveur is { nom: string; urlServeur: string } =>
          typeof serveur?.nom === 'string' && typeof serveur.urlServeur === 'string',
      )
    } catch {
      return []
    }
  }
}
