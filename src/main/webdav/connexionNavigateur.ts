/**
 *  Connexion à un Nextcloud par le navigateur.
 *
 *  Sonal demande une adresse de connexion au serveur, la fait ouvrir dans le
 *  navigateur du poste, puis attend que la personne autorise l'accès.
 *  Le serveur remet alors un mot de passe d'application : personne n'a à le
 *  créer ni à le copier.
 */

import { verifierTransportWebDAV } from './client'

const DELAI_TENTATIVE_MS = 20 * 60_000
const INTERVALLE_SONDAGE_MS = 1_000
const DELAI_REQUETE_MS = 15_000
const ECHECS_RESEAU_TOLERES = 5
const NOM_APPLICATION = 'Sonal'

export type MotifConnexionNextcloud =
  | 'indisponible'
  | 'incompatible'
  | 'delai'
  | 'annulee'

export class ErreurConnexionNextcloud extends Error {
  constructor(
    public readonly motif: MotifConnexionNextcloud,
    message: string,
  ) {
    super(message)
    this.name = 'ErreurConnexionNextcloud'
  }
}

/** Accès remis par le serveur une fois la connexion autorisée. */
export interface AccesNextcloud {
  /** Adresse du site, sans chemin technique. */
  urlServeur: string
  /** Nom de connexion : il peut différer de l'identifiant des fichiers. */
  identifiantConnexion: string
  motDePasseApplication: string
}

export interface TentativeConnexionNextcloud {
  /** Adresse à ouvrir dans le navigateur. */
  lien: string
  attendre(): Promise<AccesNextcloud>
  annuler(): void
}

export interface OptionsConnexionNextcloud {
  fetchImpl?: typeof fetch
  delaiMs?: number
  intervalleMs?: number
}

/**
 *  Adresse du site déduite d'une saisie libre.
 *  « nuage.exemple.org », une adresse complète ou une page de l'interface web
 *  donnent toutes l'adresse du site, sans les chemins techniques.
 */
export function normaliserAdresseServeur(saisie: string): string | null {
  const brute = saisie.trim()
  if (!brute) return null
  const hoteLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(brute)
  const avecProtocole = /^[a-z][a-z0-9+.-]*:\/\//i.test(brute)
    ? brute
    : `${hoteLocal ? 'http' : 'https'}://${brute}`
  let url: URL
  try {
    url = new URL(avecProtocole)
  } catch {
    return null
  }
  if (!url.hostname || url.username || url.password) return null
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const chemin = url.pathname.replace(
    /\/(index\.php|apps|remote\.php|login|ocs|s|f|status\.php)(\/.*)?$/i,
    '',
  ).replace(/\/+$/, '')
  return `${url.origin}${chemin}`
}

/** Débute la connexion : le serveur renvoie l'adresse à ouvrir et de quoi suivre la réponse. */
export async function demarrerConnexionNextcloud(
  urlServeur: string,
  options: OptionsConnexionNextcloud = {},
): Promise<TentativeConnexionNextcloud> {
  const fetchImpl = options.fetchImpl ?? fetch
  const site = urlServeur.replace(/\/+$/, '')
  verifierTransportNextcloud(site)
  const demarrage = await postJson(fetchImpl, `${site}/index.php/login/v2`, undefined, 'indisponible')
  const poll = objet(demarrage.poll)
  const jeton = texte(poll?.token)
  const point = texte(poll?.endpoint)
  const lien = texte(demarrage.login)
  if (!jeton || !point || !lien) {
    throw new ErreurConnexionNextcloud(
      'incompatible',
      'Ce serveur ne propose pas la connexion par le navigateur.',
    )
  }
  const origine = new URL(site).origin
  verifierMeme(origine, point)
  verifierMeme(origine, lien)

  const controleur = new AbortController()
  let enAttente: Promise<AccesNextcloud> | null = null
  return {
    lien,
    attendre: () => {
      enAttente ??= sonderReponse({
        fetchImpl,
        site,
        point,
        jeton,
        delaiMs: options.delaiMs ?? DELAI_TENTATIVE_MS,
        intervalleMs: options.intervalleMs ?? INTERVALLE_SONDAGE_MS,
        signal: controleur.signal,
      })
      return enAttente
    },
    annuler: () => controleur.abort(),
  }
}

/** Identifiant sous lequel le serveur range les fichiers de la personne. */
export async function lireIdentifiantFichiers(
  acces: AccesNextcloud,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  verifierTransportNextcloud(acces.urlServeur)
  const reponse = await fetchImpl(`${acces.urlServeur}/ocs/v2.php/cloud/user?format=json`, {
    headers: {
      'OCS-APIRequest': 'true',
      Accept: 'application/json',
      'User-Agent': NOM_APPLICATION,
      Authorization: 'Basic ' + Buffer.from(
        `${acces.identifiantConnexion}:${acces.motDePasseApplication}`,
      ).toString('base64'),
    },
    redirect: 'error',
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  }).catch(() => null)
  if (!reponse?.ok) {
    throw new ErreurConnexionNextcloud('indisponible', 'Le serveur n’a pas identifié le compte connecté.')
  }
  const corps = objet(await reponse.json().catch(() => null))
  const identifiant = texte(objet(objet(corps?.ocs)?.data)?.id)
  if (!identifiant) {
    throw new ErreurConnexionNextcloud('incompatible', 'Le serveur n’a pas identifié le compte connecté.')
  }
  return identifiant
}

/** Reconnaît un Nextcloud : le serveur annonce sa nature sur une adresse publique. */
export async function estNextcloud(
  urlServeur: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const reponse = await fetchImpl(`${urlServeur.replace(/\/+$/, '')}/status.php`, {
      headers: { Accept: 'application/json', 'User-Agent': NOM_APPLICATION },
      redirect: 'error',
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    })
    if (!reponse.ok) return false
    const corps = objet(await reponse.json())
    return corps?.installed === true && typeof corps.version === 'string'
  } catch {
    return false
  }
}

async function sonderReponse(params: {
  fetchImpl: typeof fetch
  site: string
  point: string
  jeton: string
  delaiMs: number
  intervalleMs: number
  signal: AbortSignal
}): Promise<AccesNextcloud> {
  const fin = Date.now() + params.delaiMs
  let echecs = 0
  while (Date.now() < fin) {
    if (params.signal.aborted) {
      throw new ErreurConnexionNextcloud('annulee', 'Connexion annulée.')
    }
    try {
      const reponse = await params.fetchImpl(params.point, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': NOM_APPLICATION,
        },
        body: new URLSearchParams({ token: params.jeton }).toString(),
        redirect: 'error',
        signal: AbortSignal.any([params.signal, AbortSignal.timeout(DELAI_REQUETE_MS)]),
      })
      echecs = 0
      if (reponse.status === 200) return lireAcces(await reponse.json().catch(() => null), params.site)
      if (reponse.status !== 404) {
        throw new ErreurConnexionNextcloud('indisponible', 'Le serveur a interrompu la connexion.')
      }
    } catch (e) {
      if (e instanceof ErreurConnexionNextcloud) throw e
      if (params.signal.aborted) {
        throw new ErreurConnexionNextcloud('annulee', 'Connexion annulée.')
      }
      echecs += 1
      if (echecs >= ECHECS_RESEAU_TOLERES) {
        throw new ErreurConnexionNextcloud('indisponible', 'Le serveur ne répond plus.')
      }
    }
    await attendre(params.intervalleMs, params.signal)
  }
  throw new ErreurConnexionNextcloud(
    'delai',
    'La connexion n’a pas été autorisée à temps. Recommencez.',
  )
}

function lireAcces(corps: unknown, site: string): AccesNextcloud {
  const donnees = objet(corps)
  const identifiantConnexion = texte(donnees?.loginName)
  const motDePasseApplication = texte(donnees?.appPassword)
  if (!identifiantConnexion || !motDePasseApplication) {
    throw new ErreurConnexionNextcloud('incompatible', 'La réponse du serveur est incomplète.')
  }
  return { urlServeur: site, identifiantConnexion, motDePasseApplication }
}

async function postJson(
  fetchImpl: typeof fetch,
  url: string,
  corps: string | undefined,
  motif: MotifConnexionNextcloud,
): Promise<Record<string, unknown>> {
  let reponse: Response
  try {
    reponse = await fetchImpl(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'User-Agent': NOM_APPLICATION },
      ...(corps === undefined ? {} : { body: corps }),
      redirect: 'error',
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    })
  } catch {
    throw new ErreurConnexionNextcloud(motif, 'Le serveur est injoignable.')
  }
  const donnees = reponse.ok ? objet(await reponse.json().catch(() => null)) : null
  if (!donnees) {
    throw new ErreurConnexionNextcloud(
      'incompatible',
      'Ce serveur ne propose pas la connexion par le navigateur.',
    )
  }
  return donnees
}

/** Les adresses renvoyées par le serveur doivent rester sur le site demandé. */
function verifierMeme(origine: string, adresse: string): void {
  let url: URL
  try {
    url = new URL(adresse)
  } catch {
    throw new ErreurConnexionNextcloud('incompatible', 'Le serveur a renvoyé une adresse invalide.')
  }
  if (url.origin !== origine) {
    throw new ErreurConnexionNextcloud(
      'incompatible',
      'Le serveur redirige la connexion vers une autre adresse.',
    )
  }
}

function verifierTransportNextcloud(site: string): void {
  try {
    verifierTransportWebDAV(site)
  } catch (e) {
    throw new ErreurConnexionNextcloud(
      'incompatible',
      e instanceof Error ? e.message : 'Adresse de serveur invalide.',
    )
  }
}

function attendre(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const minuterie = setTimeout(done, ms)
    function done(): void {
      clearTimeout(minuterie)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done, { once: true })
  })
}

function objet(valeur: unknown): Record<string, unknown> | null {
  return valeur && typeof valeur === 'object' && !Array.isArray(valeur)
    ? valeur as Record<string, unknown>
    : null
}

function texte(valeur: unknown): string {
  return typeof valeur === 'string' ? valeur.trim() : ''
}
