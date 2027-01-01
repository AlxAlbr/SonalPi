/**
 *  Client WebDAV minimal — zéro dépendance lourde (fetch Node, présent dans
 *  le main process Electron ≥ 28). Périmètre strict :
 *   PROPFIND / GET / PUT / DELETE / MOVE + préconditions (`If-Match`,
 *   `If-None-Match: *`) — rien de plus. Toute la couche miroir et les sondes
 *   passent par ici ; le renderer ne voit jamais cet objet (le domaine ignore
 *   le backend).
 *
 *  L'implémentation de `fetch` est INJECTABLE : les tests branchent un serveur
 *  WebDAV embarqué (ou un double) sans connaître l'identité du backend
 *  (banc de conformité).
 */

import {
  createReadStream,
  createWriteStream,
  existsSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** Callback de progression d'un transfert binaire (B3) :
 *  octets cumulés et total connu (null sinon), appelé au plus toutes les
 *  ~100 ms, puis à la fin. */
export type SurProgression = (octets: number, total: number | null) => void

/** Transform qui compte les octets traversants et signale la progression,
 *  sans ralentir le pipe (throttle temporel — les chunks peuvent être nombreux). */
function compteurProgression(surProgression: SurProgression, total: number | null): Transform {
  let cumul = 0
  let dernierEnvoi = 0
  return new Transform({
    transform(chunk, _enc, suite) {
      cumul += chunk.length
      const maintenant = Date.now()
      if (maintenant - dernierEnvoi >= 100) {
        dernierEnvoi = maintenant
        surProgression(cumul, total)
      }
      suite(null, chunk)
    },
    flush(suite) {
      surProgression(cumul, total) // 100 % — l'appelant ferme sa barre dessus
      suite()
    },
  })
}

/** Identifiants d'un compte distant ;
 *  le mot de passe est un mot de passe d'application Nextcloud, jamais le
 *  principal (seul accepté en Basic auth quand la 2FA est active). */
export interface Identifiants {
  utilisateur: string
  motDePasse: string
}

/** Configuration d'un client : racine DAV du corpus (ex.
 *  `https://nuage.exemple.org/remote.php/dav/files/max/MonCorpus`). */
export interface ConfigWebDAV {
  /** URL de base, SANS barre finale ;
   *  tous les chemins passés aux méthodes sont RELATIFS à cette racine
   *  (« corpus.crp », « entretiens/e1.json »…). */
  baseUrl: string
  identifiants: Identifiants
}

export interface DelaisWebDAV {
  /** Requêtes JSON, verrous et inventaires WebDAV. */
  requeteMs: number
  /** Transferts de fichiers potentiellement volumineux. */
  transfertMs: number
}

const DELAIS_PAR_DEFAUT: DelaisWebDAV = {
  requeteMs: 30_000,
  transfertMs: 30 * 60_000,
}

/** Entrée d'un PROPFIND Depth:1 : chemin relatif + ETag (+ indicateur dossier,
 *  pour que le miroir distingue `entretiens/` d'un fichier homonyme). */
export interface EntreePropfind {
  lectureAutorisee?: boolean
  ecritureAutorisee?: boolean
  reservationNative?: { detenteur: string; resteMs: number }
  chemin: string // relatif à la racine du corpus, sans barre initiale
  etag: string | null // null = le serveur n'expose pas d'ETag (anomalie signalable)
  dossier: boolean
  /** Taille en octets (`getcontentlength`) ;
   *  undefined si absente (dossier ou serveur avare) ;
   *  sert à la progression des transferts (voir `compteurProgression`). */
  taille?: number
  /** Type MIME annoncé (`getcontenttype`), quand le serveur le publie. */
  typeMime?: string
  /** Date de dernière modification (`getlastmodified`), au format HTTP. */
  dernierModifie?: string
}

/** Observation d'un fichier distant, relue à chaque usage.
 *  Aucun de ces champs n'est une identité : ils servent à piloter une lecture,
 *  pas à reconnaître un média. */
export interface InformationFichier {
  taille: number | null
  typeMime: string | null
  etag: string | null
  dernierModifie: string | null
}

/** Erreur HTTP typée par statut ;
 *  les décisions du protocole (412 = verrou contourné / test-and-set perdu,
 *  423 = tenu, 404 = absent…) portent sur CE nombre, jamais sur un message. */
export class ErreurHttp extends Error {
  constructor(
    public readonly statut: number,
    message: string,
    public readonly retryAfter?: string | null,
  ) {
    super(message)
    this.name = 'ErreurHttp'
  }
}

export class ErreurDelaiWebDAV extends Error {
  constructor(
    public readonly methode: string,
    public readonly chemin: string,
    public readonly delaiMs: number,
  ) {
    super(`${methode} ${chemin} a dépassé le délai de ${delaiMs} ms`)
    this.name = 'ErreurDelaiWebDAV'
  }
}

/** Options de PUT conditionnel : exactement les deux préconditions du protocole,
 *  test-and-set à la création et garde de publication. */
export interface OptionsPut {
  ifMatch?: string // garde de publication : publier SEUL si la version serveur est celle-ci
  ifNoneMatch?: '*' // test-and-set : ne créer que si la ressource N'EXISTE pas
  contentType?: string
  /** Accepte que la nouvelle version porte le même numéro que la précédente.
   *  À réserver aux écritures dont personne n'a besoin de distinguer le résultat. */
  memeVersionAcceptee?: boolean
}

/** Attente avant de réécrire un fichier dont le numéro de version n'a pas changé ; modifiable par les tests. */
export const DELAI_VERSION_DISTINCTE = { ms: 1100, essais: 3 }

export type ImplementationFetch = typeof fetch

/** Plage demandée par le lecteur, exprimable par l'API du contrat de lecture :
 *  une borne de début, et une borne de fin facultative (jusqu'à la fin). */
export interface PlageDemandee {
  debut: number
  fin?: number
}

/** État du verrou NATIF d'un fichier (props files_lock) ;
 *  c'est la forme brute du serveur, le provider la traduit en `ContenuVerrou`. */
export interface EtatVerrouNatif {
  /** Identité de la prise, uniquement pour distinguer deux éditions du même compte. */
  empreintePrise?: string
  etagFichier?: string
  verrouille: boolean
  /** Identifiant Nextcloud du détenteur ('' si libre). */
  owner: string
  displayname: string
  /** Unix SECONDES (convention files_lock), null si inconnu. */
  time: number | null
  /** Durée annoncée en secondes (0 = n'expire jamais). */
  timeout: number | null
}

/** Vérifie le transport avant toute construction d'en-tête Basic. */
export function verifierTransportWebDAV(baseUrl: string): void {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    throw new Error('L’adresse WebDAV est invalide.')
  }
  if (url.username || url.password) {
    throw new Error('L’adresse WebDAV ne doit pas contenir d’identifiants.')
  }
  if (url.hash) throw new Error('L’adresse WebDAV ne doit pas contenir de fragment.')
  const hoteLocal = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname.toLowerCase())
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && hoteLocal)) {
    throw new Error(
      'Une connexion WebDAV HTTPS est obligatoire. HTTP est accepté uniquement sur localhost.',
    )
  }
}

/** En-tête d'authentification Basic : seule forme acceptée en WebDAV,
 *  quand la 2FA est active, avec un mot de passe d'application. */
function enteteAuth(identifiants: Identifiants): string {
  return 'Basic ' + Buffer.from(`${identifiants.utilisateur}:${identifiants.motDePasse}`).toString('base64')
}

export class ClientWebDAV {
  private readonly delais: DelaisWebDAV

  constructor(
    /** Public en lecture : les sondes remontent l'URL racine du site,
     *  pour interroger les capabilities sans dupliquer la config. */
    public readonly config: ConfigWebDAV,
    private readonly faireRequete: ImplementationFetch = fetch,
    delais: Partial<DelaisWebDAV> = {},
  ) {
    verifierTransportWebDAV(config.baseUrl)
    this.delais = { ...DELAIS_PAR_DEFAUT, ...delais }
    if (this.delais.requeteMs <= 0 || this.delais.transfertMs <= 0) {
      throw new Error('Les délais WebDAV doivent être strictement positifs.')
    }
  }

  /** URL absolue d'un chemin relatif (encodage des segments préservé). */
  private url(chemin: string): string {
    const segments = chemin.split('/').map(encodeURIComponent).join('/')
    return `${this.config.baseUrl}/${segments}`
  }

  private async requete<T = Response>(
    methode: string,
    chemin: string,
    options: {
      entetes?: Record<string, string>
      corps?: BodyInit | null
      /** Requis par fetch quand le corps est un flux (PUT streamé). */
      duplex?: 'half'
      /** Statuts considérés normaux (pas d'exception). */
      statutsOk?: number[]
      /** Un transfert garde un délai plus long que les échanges JSON. */
      transfert?: boolean
      /** Annulation décidée par l'appelant (seek, fermeture, remplacement) :
       *  elle remonte jusqu'au `fetch`, corps compris. */
      signal?: AbortSignal
      /** Le traitement reste sous le même délai que la réception des en-têtes. */
      traiter?: (reponse: Response) => Promise<T> | T
    } = {},
  ): Promise<T> {
    const delaiMs = options.transfert ? this.delais.transfertMs : this.delais.requeteMs
    const controleurDelai = new AbortController()
    let delaiDepasse = false
    const minuterie = setTimeout(() => {
      delaiDepasse = true
      controleurDelai.abort()
    }, delaiMs)
    ;(minuterie as unknown as { unref?: () => void }).unref?.()
    // Le signal composé conserve l'annulation de l'appelant après les
    // en-têtes, pendant que le lecteur consomme encore le corps.
    const signal = options.signal
      ? AbortSignal.any([controleurDelai.signal, options.signal])
      : controleurDelai.signal
    try {
      const reponse = await this.faireRequete(this.url(chemin), {
        method: methode,
        headers: {
          Authorization: enteteAuth(this.config.identifiants),
          ...options.entetes,
        },
        body: options.corps ?? undefined,
        signal,
        redirect: 'error',
        ...(options.duplex ? { duplex: options.duplex } : {}),
      })
      // Trace des échanges sur les verrous, pour l'assistance : méthode, condition, réponse et version.
      if (chemin.startsWith('verrous')) {
        const condition = options.entetes?.['If-Match'] ? `If-Match ${options.entetes['If-Match']}`
          : options.entetes?.['If-None-Match'] ? `If-None-Match ${options.entetes['If-None-Match']}` : ''
        console.info('[webdav verrous]', methode, chemin, condition, '→', reponse.status, reponse.headers.get('etag') ?? '')
      }
      const ok = options.statutsOk ?? [200, 201, 204]
      if (!ok.includes(reponse.status)) {
        if (methode === 'GET' && (reponse.status === 429 || reponse.status === 503)) {
          await reponse.body?.cancel().catch(() => undefined)
        }
        throw new ErreurHttp(reponse.status, `${methode} ${chemin} → ${reponse.status}`, reponse.headers.get('retry-after'))
      }
      return options.traiter
        ? await options.traiter(reponse)
        : reponse as T
    } catch (e) {
      if (delaiDepasse) throw new ErreurDelaiWebDAV(methode, chemin, delaiMs)
      throw e
    } finally {
      clearTimeout(minuterie)
    }
  }

  /** PROPFIND Depth:1 sur un dossier relatif (« », « entretiens »).
   *  Renvoie les entrées ENFANTS (la collection interrogée elle-même est
   *  exclue), triées par chemin pour un diff déterministe. */
  async propfind(dossierRelatif: string, verifierLecture = false, verifierReservations = false): Promise<EntreePropfind[]> {
    const corps = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    ${verifierLecture ? '<oc:permissions xmlns:oc="http://owncloud.org/ns"/>' : ''}
    ${verifierReservations && dossierRelatif === 'entretiens' ? `
    <nc:lock xmlns:nc="http://nextcloud.org/ns"/>
    <nc:lock-owner xmlns:nc="http://nextcloud.org/ns"/>
    <nc:lock-time xmlns:nc="http://nextcloud.org/ns"/>
    <nc:lock-timeout xmlns:nc="http://nextcloud.org/ns"/>` : ''}
    <d:getetag/>
    <d:resourcetype/>
    <d:getcontentlength/>
    <d:getlastmodified/>
  </d:prop>
</d:propfind>`
    const { xml, heureServeur } = await this.requete<{ xml: string; heureServeur: number }>('PROPFIND', dossierRelatif, {
      entetes: { Depth: '1', 'Content-Type': 'application/xml', ...(verifierLecture ? { 'Cache-Control': 'no-cache' } : {}) },
      corps,
      statutsOk: [207],
      traiter: async reponse => ({ xml: await reponse.text(), heureServeur: Date.parse(reponse.headers.get('date') ?? '') }),
    })
    // Les `href` du multistatus sont des chemins SERVEUR absolus ;
    // on les relativise contre le chemin de la collection interrogée (baseUrl + dossier),
    // décodés tous les deux pour une comparaison stable.
    const cheminRacine = decodeURIComponent(new URL(this.config.baseUrl).pathname).replace(
      /^\/+|\/+$/g,
      '',
    )
    const cible = [cheminRacine, dossierRelatif].filter(Boolean).join('/')
    const reponses = analyserMultistatus(xml, verifierLecture, verifierReservations, heureServeur)
    // Une liste tronquée pourrait masquer un envoi de pseudonymisation en cours.
    if (dossierRelatif === 'verrous' && verifierLecture && (!/<\/(?:[\w.-]+:)?multistatus>\s*$/i.test(xml)
      || reponses.length !== (xml.match(/<(?:[\w.-]+:)?response\b/gi) ?? []).length
      || reponses.some(e => e.chemin !== cible && !e.chemin.startsWith(`${cible}/`)))) {
      throw new Error('La liste des modifications en cours est incomplète. Réessayez dans un instant.')
    }
    return reponses
      .filter((e) => e.chemin === cible || e.chemin.startsWith(`${cible}/`))
      // La collection interrogée elle-même est exclue ;
      // seules ses entrées enfants reviennent, en chemins relatifs à la racine du corpus.
      .filter((e) => e.chemin !== cible)
      .map((e) => ({ ...e, chemin: e.chemin.slice(cible.length + 1) }))
      .sort((a, b) => (a.chemin < b.chemin ? -1 : 1))
  }

  /** Vérifie le droit de modifier ce fichier précis avant de reprendre une édition. */
  async verifierEdition(chemin: string): Promise<{ etag: string; heureServeur: number }> {
    const { xml, heureServeur } = await this.requete<{ xml: string; heureServeur: number }>('PROPFIND', chemin, {
      entetes: { Depth: '0', 'Content-Type': 'application/xml', 'Cache-Control': 'no-cache' },
      corps: '<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><d:getetag/><oc:permissions/></d:prop></d:propfind>',
      statutsOk: [207],
      traiter: async reponse => ({ xml: await reponse.text(), heureServeur: Date.parse(reponse.headers.get('date') ?? '') }),
    })
    const [entree, autre] = analyserMultistatus(xml, true)
    const cible = decodeURIComponent(new URL(this.url(chemin)).pathname).replace(/^\//, '')
    if (!entree?.lectureAutorisee || autre || entree.chemin !== cible || !entree.etag || !proprietesConfirmees(xml, valeurBalise(xml, 'getetag'), 'W')) {
      throw new Error('Nextcloud n’a pas confirmé votre droit de modifier cet entretien.')
    }
    return { etag: entree.etag, heureServeur }
  }

  /** GET d'un fichier (texte). 404 → exception typée (l'appelant décide :
   *  corpus absent à l'amorce, fichier disparu entre deux pulls…). */
  async getTexte(chemin: string): Promise<string> {
    return this.requete<string>('GET', chemin, {
      traiter: (reponse) => reponse.text(),
    })
  }

  /** Retourne le texte et l’ETag de la même réponse, sans observation séparée. */
  async getTexteAvecEtag(chemin: string, dater = false, signal?: AbortSignal): Promise<{ contenu: string; etag: string | null; dateStable?: string }> {
    return this.requete('GET', chemin, {
      signal,
      // L’ETag d’une représentation gzip ne convient pas au PUT du fichier original.
      entetes: { 'Cache-Control': 'no-cache', 'Accept-Encoding': 'identity' },
      traiter: async (reponse) => {
        const etag = reponse.headers.get('etag')
        // Deux écritures de même taille dans la même seconde peuvent partager un ETag Nextcloud.
        const modification = dater && reponse.headers.get('last-modified')
        const stable = modification && Date.parse(modification) < Date.parse(reponse.headers.get('date') ?? '')
        return { contenu: await reponse.text(), etag: etag ? retirerGuillemets(etag) : null,
          ...(stable ? { dateStable: modification } : {}) }
      },
    })
  }

  /* ── Lecture d'un média ────────────────────────────────────────────────
   *  Deux primitives seulement : l'information sur le fichier et la lecture
   *  d'une plage. Elles rendent la réponse TELLE QUELLE — c'est le contrat
   *  de lecture (`webdav/lectureMedia.ts`) qui décide si elle est
   *  acceptable. Aucune ne lit le corps en mémoire.
   *  ──────────────────────────────────────────────────────────────────────*/

  /** Information sur un fichier : `HEAD` d'abord, `PROPFIND` Depth:0 en repli
   *  lorsque le serveur refuse le `HEAD` (405/501) ou n'envoie aucun
   *  en-tête exploitable. Une valeur absente n'est pas une erreur : un champ
   *  manque, pas le fichier. */
  async informationFichier(
    chemin: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<InformationFichier> {
    const vide: InformationFichier = {
      taille: null,
      typeMime: null,
      etag: null,
      dernierModifie: null,
    }
    let informationHead = vide
    try {
      const reponse = await this.requete('HEAD', chemin, {
        statutsOk: [200],
        signal: options.signal,
      })
      informationHead = informationDeEntetes(reponse.headers)
      if (Object.values(informationHead).some((valeur) => valeur !== null)) {
        return informationHead
      }
    } catch (e) {
      if (!(e instanceof ErreurHttp) || (e.statut !== 405 && e.statut !== 501)) throw e
    }
    try {
      const xml = await this.requete<string>('PROPFIND', chemin, {
        entetes: { Depth: '0', 'Content-Type': 'application/xml' },
        corps: CORPS_PROPFIND_FICHIER,
        statutsOk: [207],
        signal: options.signal,
        traiter: (reponse) => reponse.text(),
      })
      const proprietes = analyserProprietesFichier(xml)
      return { ...informationHead, ...proprietes }
    } catch (e) {
      // Certains serveurs savent répondre à HEAD sans exposer de propriété
      // DAV. Les autres refus restent des erreurs à présenter à l'appelant.
      if (e instanceof ErreurHttp && (e.statut === 405 || e.statut === 501)) {
        return informationHead
      }
      throw e
    }
  }

  /** GET d'une plage, corps rendu en flux.
   *  Le `200` d'un serveur qui ignore la plage est volontairement rendu au
   *  contrat de lecture : c'est lui qui l'annule et qui tranche.
   *  Le délai porte sur l'obtention des en-têtes, pas sur la lecture du
   *  média — une vidéo longue n'est pas une requête qui traîne. */
  async getPlage(
    chemin: string,
    plage: PlageDemandee,
    options: { signal?: AbortSignal; validateur?: string } = {},
  ): Promise<Response> {
    const entetes: Record<string, string> = {
      Range: `bytes=${plage.debut}-${plage.fin ?? ''}`,
    }
    if (options.validateur) entetes['If-Range'] = options.validateur
    return this.requete('GET', chemin, {
      entetes,
      statutsOk: [200, 206, 416],
      signal: options.signal,
    })
  }

  /** GET d'un fichier binaire EN MÉMOIRE (réservé aux petits fichiers ;
   *  les gros passent par `getBinaireFichier`, streamé vers le disque). */
  async getBinaire(chemin: string): Promise<Uint8Array> {
    return this.requete<Uint8Array>('GET', chemin, {
      traiter: async (reponse) => new Uint8Array(await reponse.arrayBuffer()),
    })
  }

  /** GET en mémoire avec une limite vérifiée pendant la lecture du flux.
   *  Renvoie null et interrompt la réponse dès que la limite est dépassée. */
  async getBinaireBorne(chemin: string, limite: number): Promise<Uint8Array | null> {
    return this.requete<Uint8Array | null>('GET', chemin, {
      traiter: async (reponse) => {
        if (!reponse.body) throw new ErreurHttp(0, `GET ${chemin} → corps vide`)
        const lecteur = reponse.body.getReader()
        const morceaux: Uint8Array[] = []
        let taille = 0
        try {
          while (true) {
            const { done, value } = await lecteur.read()
            if (done) break
            taille += value.byteLength
            if (taille > limite) {
              await lecteur.cancel()
              return null
            }
            morceaux.push(value)
          }
        } finally {
          lecteur.releaseLock()
        }
        const resultat = new Uint8Array(taille)
        let position = 0
        for (const morceau of morceaux) {
          resultat.set(morceau, position)
          position += morceau.byteLength
        }
        return resultat
      },
    })
  }

  /** GET d'un fichier binaire ÉCRIT EN FLUX vers un chemin local ABSOLU :
   *  le corps HTTP est pipé sur disque par chunks — la mémoire du poste ne
   *  porte JAMAIS le fichier entier, quelle que soit sa taille (vidéos).
   *  Écriture atomique (`<destination>.tmp` puis rename), même discipline que
   *  le store ; le `.tmp` est nettoyé si le transfert échoue en cours de route. */
  async getBinaireFichier(
    chemin: string,
    destination: string,
    surProgression?: SurProgression,
    attendu?: { etag: string; taille?: number; signal: AbortSignal },
  ): Promise<void> {
    const tmp = `${destination}.${randomUUID()}.tmp`
    try {
      await this.requete<void>('GET', chemin, {
        transfert: true,
        signal: attendu?.signal,
        entetes: attendu ? { 'If-Match': `"${attendu.etag}"`, 'Accept-Encoding': 'identity' } : undefined,
        traiter: async (reponse) => {
          if (!reponse.body) throw new ErreurHttp(0, `GET ${chemin} → corps vide`)
          // Total si le serveur l'expose (Nextcloud le fait) ;
          // sinon progression indéterminée : l'UI affiche les octets seuls.
          const tailleBrute = Number(reponse.headers.get('content-length') ?? '')
          const total = Number.isFinite(tailleBrute) && tailleBrute > 0 ? tailleBrute : null
          const fluxCompteur = surProgression ? compteurProgression(surProgression, total) : null
          await pipeline(
            Readable.fromWeb(reponse.body as unknown as import('node:stream/web').ReadableStream),
            ...(fluxCompteur ? [fluxCompteur] : []),
            createWriteStream(tmp, { flags: 'wx' }),
            { signal: attendu?.signal },
          )
          if (attendu) {
            attendu.signal.throwIfAborted()
            const version = reponse.headers.get('etag')
            const taille = attendu.taille ?? total
            if ((version && retirerGuillemets(version) !== attendu.etag) || (taille !== null && statSync(tmp).size !== taille)) {
              throw new Error('L’enregistrement a changé ou le téléchargement est incomplet.')
            }
          }
          renameSync(tmp, destination)
        },
      })
    } catch (e) {
      if (existsSync(tmp)) rmSync(tmp)
      throw e
    }
  }

  /** PUT avec préconditions optionnelles.
   *  Renvoie l'ETag de la nouvelle version si le serveur en expose un
   *  (Nextcloud le fait sur les PUT), sinon null — l'appelant doit alors
   *  re-PROPFIND.
   *  Après une écriture sur une version précise, le numéro rendu est différent de cette version. */
  async putTexte(chemin: string, contenu: string, options: OptionsPut = {}): Promise<string | null> {
    const etag = await this.envoyerTexte(chemin, contenu, options)
    if (!etag || !options.ifMatch || options.memeVersionAcceptee || etag !== retirerGuillemets(options.ifMatch)) return etag
    return this.distinguerVersion(chemin, contenu, options, etag)
  }

  /** Certains serveurs donnent le même numéro à deux versions écrites dans la même seconde.
   *  Un autre poste ne verrait pas la seconde, et pourrait l'écraser sans alerte.
   *  On réécrit donc le même contenu à la seconde suivante.
   *  Si un autre poste a écrit entre-temps, le refus 412 le signale comme d'habitude. */
  private async distinguerVersion(chemin: string, contenu: string, options: OptionsPut, etag: string): Promise<string> {
    for (let i = 0; i < DELAI_VERSION_DISTINCTE.essais; i++) {
      await new Promise((r) => setTimeout(r, DELAI_VERSION_DISTINCTE.ms))
      try {
        return await this.envoyerTexte(chemin, contenu, options) ?? etag
      } catch (e) {
        if (e instanceof ErreurHttp && e.statut === 412) {
          // Le numéro a pu changer sans autre écriture : seul un contenu différent est un conflit.
          const relu = await this.getTexteAvecEtag(chemin).catch(() => null)
          if (relu?.contenu === contenu) return relu.etag ?? etag
          throw e
        }
        // Panne passagère : la première écriture est acquise, seule sa réécriture est à retenter.
      }
    }
    console.warn('[webdav] fichier enregistré, mais son numéro de version n’a pas changé :', chemin)
    return etag
  }

  private async envoyerTexte(chemin: string, contenu: string, options: OptionsPut): Promise<string | null> {
    const entetes: Record<string, string> = {}
    if (options.ifMatch) entetes['If-Match'] = `"${retirerGuillemets(options.ifMatch)}"`
    if (options.ifNoneMatch === '*') entetes['If-None-Match'] = '*'
    entetes['Content-Type'] = options.contentType ?? 'application/json; charset=utf-8'
    const reponse = await this.requete('PUT', chemin, { entetes, corps: contenu })
    const etag = reponse.headers.get('etag') ?? reponse.headers.get('ETag')
    return etag ? retirerGuillemets(etag) : null
  }

  /** PUT binaire — miroir exact de `putTexte` :
   *  les audios téléversés ne sont pas du texte. Mêmes préconditions, même
   *  contrat de retour (ETag de la nouvelle version ou null). */
  async putBinaire(
    chemin: string,
    contenu: Uint8Array,
    options: OptionsPut = {},
  ): Promise<string | null> {
    const entetes: Record<string, string> = {}
    if (options.ifMatch) entetes['If-Match'] = `"${retirerGuillemets(options.ifMatch)}"`
    if (options.ifNoneMatch === '*') entetes['If-None-Match'] = '*'
    entetes['Content-Type'] = options.contentType ?? 'application/octet-stream'
    const reponse = await this.requete('PUT', chemin, {
      entetes,
      // Vue typée sur le buffer : évite une copie, satisfait BodyInit.
      corps: contenu as unknown as BodyInit,
    })
    const etag = reponse.headers.get('etag') ?? reponse.headers.get('ETag')
    return etag ? retirerGuillemets(etag) : null
  }

  /** PUT d'un fichier LOCAL lu EN FLUX : miroir de `getBinaireFichier` ;
   *  le fichier source est pipé vers le corps HTTP par chunks, jamais chargé en
   *  mémoire entière (téléversement de vidéos). Mêmes préconditions et même
   *  contrat de retour que `putBinaire`. */
  async putFichier(
    chemin: string,
    sourceLocale: string,
    options: OptionsPut = {},
    surProgression?: SurProgression,
  ): Promise<string | null> {
    const entetes: Record<string, string> = {}
    if (options.ifMatch) entetes['If-Match'] = `"${retirerGuillemets(options.ifMatch)}"`
    if (options.ifNoneMatch === '*') entetes['If-None-Match'] = '*'
    entetes['Content-Type'] = options.contentType ?? 'application/octet-stream'
    // Total connu d'avance : c'est la taille du fichier source.
    let total: number | null = null
    try {
      total = statSync(sourceLocale).size
    } catch {
      /* l'échec de lecture remontera par le flux */
    }
    const fluxLecture = createReadStream(sourceLocale)
    const fluxCompteur = surProgression ? compteurProgression(surProgression, total) : null
    const corps = Readable.toWeb(
      fluxCompteur ? fluxLecture.pipe(fluxCompteur) : fluxLecture,
    ) as unknown as BodyInit
    const reponse = await this.requete('PUT', chemin, {
      entetes,
      // Readable Node → ReadableStream web ;
      // `duplex: 'half'` est exigé par fetch quand le corps est un flux,
      // le client écrivant sans lire la réponse en même temps.
      corps,
      duplex: 'half',
      transfert: true,
    })
    const etag = reponse.headers.get('etag') ?? reponse.headers.get('ETag')
    return etag ? retirerGuillemets(etag) : null
  }

  /** DELETE conditionnel (libération de verrou : idempotent côté app). */
  async supprimer(chemin: string, ifMatch?: string): Promise<void> {
    const entetes: Record<string, string> = {}
    if (ifMatch) entetes['If-Match'] = `"${retirerGuillemets(ifMatch)}"`
    await this.requete('DELETE', chemin, { entetes })
  }

  /** MOVE vers une destination RELATIVE à la même racine (ex. mise à la corbeille :
   *  `MOVE entretiens/<id>.json → corbeille/<id>.json`, atomique). */
  async deplacer(source: string, destination: string, ecraser = false): Promise<void> {
    await this.requete('MOVE', source, {
      entetes: {
        Destination: this.url(destination),
        Overwrite: ecraser ? 'T' : 'F',
      },
      statutsOk: [201, 204],
    })
  }

  /** MKCOL (création de dossier) — sert à l'amorce distante du corpus,
   *  et au dossier `verrous/`. 405 (existe déjà) est toléré : l'appel crée ce
   *  dont il a besoin sans vérifier avant. */
  async creerDossier(chemin: string): Promise<void> {
    try {
      await this.requete('MKCOL', chemin, { statutsOk: [201] })
    } catch (e) {
      if (!(e instanceof ErreurHttp && e.statut === 405)) throw e
    }
  }

  /* ── Verrou natif files_lock ─────────────────────────────────────────────
   * Contrat vérifié contre Nextcloud réel (pile A) :
   *   LOCK + X-User-Lock:1   → 200 obtenu (re-LOCK même user = battement,
   *                             renouvelle) / 423 tenu par un autre user
   *   UNLOCK + X-User-Lock:1 → 200 libéré / 423 tenu par autrui / 412 pas
   *                             verrouillé
   *   Le serveur IMPOSE le verrou : PUT/DELETE d'un tiers → 423.
   *   La lecture d'un tiers reste libre (GET 200) ; le détenteur publie
   *   normalement (PUT même user → 2xx).
   * ─────────────────────────────────────────────────────────────────────────*/

  /** LOCK « user owned manual lock » (type 0). 423 → ErreurHttp typée. */
  async verrouiller(chemin: string, version?: string): Promise<string | null> {
    const corps = `<?xml version="1.0" encoding="utf-8"?>
<d:lockinfo xmlns:d="DAV:">
  <d:lockscope><d:exclusive/></d:lockscope>
  <d:locktype><d:write/></d:locktype>
</d:lockinfo>`
    return this.requete<string | null>('LOCK', chemin, {
      entetes: { 'X-User-Lock': '1', Depth: '0', 'Content-Type': 'application/xml', ...(version && { 'If-Match': `"${version}"` }) },
      corps,
      statutsOk: [200],
      traiter: async reponse => empreintePriseNative(await reponse.text()),
    })
  }

  /** UNLOCK du verrou de L'UTILISATEUR authentifié (pas besoin de token avec X-User-Lock,
   *  vérifié réel). Tolérant : 412 (pas verrouillé) est ok. */
  async deverrouiller(chemin: string, version?: string): Promise<void> {
    await this.requete('UNLOCK', chemin, {
      entetes: { 'X-User-Lock': '1', ...(version && { 'If-Match': `"${version}"` }) },
      statutsOk: [200, 204],
    })
  }

  /** MKCOL : crée une COLLECTION (dossier).
   *  Un PUT WebDAV ne crée jamais les parents (409 Conflict sur serveur réel) —
   *  les dossiers techniques (`verrous/`…) doivent être créés explicitement.
   *  405 = existe déjà. */
  async mkcol(cheminRelatif: string): Promise<void> {
    await this.requete('MKCOL', cheminRelatif, { statutsOk: [201, 405] })
  }

  /** État du verrou natif d'une ressource, observé par PROPFIND Depth:0 ;
   *  propriétés ns `http://nextcloud.org/ns`. null = libre/absent. */
  async etatVerrouNatif(chemin: string, suivrePrise = false): Promise<EtatVerrouNatif | null> {
    return (await this.observerVerrouNatif(chemin, suivrePrise)).etat
  }

  /** À l’ouverture, relever aussi la version du fichier libre avant de le réserver. */
  async observerVerrouNatif(chemin: string, suivrePrise: boolean): Promise<{ etat: EtatVerrouNatif | null; version?: string }> {
    const corps = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:nc="http://nextcloud.org/ns">
  <d:prop>
    ${suivrePrise ? '<nc:lock-token/><d:getetag/>' : ''}
    <nc:lock/>
    <nc:lock-owner/>
    <nc:lock-owner-displayname/>
    <nc:lock-time/>
    <nc:lock-timeout/>
  </d:prop>
</d:propfind>`
    let xml: string
    try {
      xml = await this.requete<string>('PROPFIND', chemin, {
        entetes: { Depth: '0', 'Content-Type': 'application/xml' },
        corps,
        statutsOk: [207],
        traiter: (reponse) => reponse.text(),
      })
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 404) return { etat: null }
      throw e
    }
    const etat = analyserEtatVerrouNatif(xml)
    if (!suivrePrise) return { etat }
    const [fichier, autre] = analyserMultistatus(xml)
    const cible = decodeURIComponent(new URL(this.url(chemin)).pathname).replace(/^\//, '')
    if (!fichier || autre || fichier.chemin !== cible) throw new Error('Impossible de vérifier la réservation de cet entretien.')
    const version = fichier.etag ?? undefined
    if (etat) {
      etat.empreintePrise = empreintePriseNative(xml) ?? undefined
      etat.etagFichier = version
    }
    return { etat, version }
  }

  /** État verrou natif de TOUT UN DOSSIER (Depth:1) ;
   *  matière des badges en variante A : une seule requête pour tous les
   *  entretiens. Retourne un chemin relatif → état, les fichiers libres ne
   *  figurent PAS dans la carte. Les entrées dossiers sont exclues.
   */
  async etatsVerrouxDossier(dossierRelatif: string): Promise<Record<string, EtatVerrouNatif>> {
    const corps = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:nc="http://nextcloud.org/ns">
  <d:prop>
    <nc:lock/>
    <nc:lock-owner/>
    <nc:lock-owner-displayname/>
    <nc:lock-time/>
    <nc:lock-timeout/>
  </d:prop>
</d:propfind>`
    const xml = await this.requete<string>('PROPFIND', dossierRelatif, {
      entetes: { Depth: '1', 'Content-Type': 'application/xml' },
      corps,
      statutsOk: [207],
      traiter: (reponse) => reponse.text(),
    })
    // Même relativisation que `propfind` : hrefs absolus → chemins relatifs,
    // alignés sur la racine du corpus.
    const cheminRacine = decodeURIComponent(new URL(this.config.baseUrl).pathname).replace(
      /^\/+|\/+$/g,
      '',
    )
    const cible = [cheminRacine, dossierRelatif].filter(Boolean).join('/')
    const sorties: Record<string, EtatVerrouNatif> = {}
    for (const bloc of xml.match(/<(?:[\w.-]+:)?response\b[\s\S]*?<\/(?:[\w.-]+:)?response>/gi) ?? []) {
      const hrefBrut = /<(?:[\w.-]+:)?href(?:\s[^>]*)?>([^<]*)<\/(?:[\w.-]+:)?href>/i.exec(bloc)?.[1]
      if (!hrefBrut) continue
      let chemin = decodeURIComponent(hrefBrut.split('?')[0]).replace(/\/+$/, '')
      chemin = chemin.replace(/^\//, '')
      if (!chemin.startsWith(`${cible}/`)) continue // la collection elle-même
      const relatif = chemin.slice(cible.length + 1)
      const etat = analyserEtatVerrouNatif(bloc)
      if (etat) sorties[relatif] = etat // les libres ne sont pas retenus
    }
    return sorties
  }
}

/** Normalise un ETag ;
 *  Nextcloud (comme beaucoup de serveurs) encadre la valeur entre guillemets
 *  doubles dans les en-têtes ; les comparaisons de manifeste exigent une forme
 *  canonique sans guillemets.
 *  Un serveur Apache qui compresse sa réponse ajoute « -gzip » ou « -br » à l'ETag du fichier,
 *  puis refuse cette forme dans une condition : on rend l'ETag du fichier lui-même. */
export function retirerGuillemets(etag: string): string {
  return etag.replace(/^"|"$/g, '').replace(/-(?:gzip|br)$/, '')
}

/** En-têtes d'un `HEAD` : ce que le serveur dit du fichier, sans le lire. */
function informationDeEntetes(entetes: Headers): InformationFichier {
  const tailleTexte = entetes.get('content-length')
  const tailleBrute = tailleTexte !== null && /^\d+$/.test(tailleTexte.trim())
    ? Number(tailleTexte.trim())
    : null
  const etag = entetes.get('etag')
  return {
    taille: tailleBrute !== null && Number.isSafeInteger(tailleBrute) ? tailleBrute : null,
    typeMime: entetes.get('content-type'),
    etag: etag ? retirerGuillemets(etag) : null,
    dernierModifie: entetes.get('last-modified'),
  }
}

const CORPS_PROPFIND_FICHIER = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:getetag/>
    <d:getcontentlength/>
    <d:getcontenttype/>
    <d:getlastmodified/>
  </d:prop>
</d:propfind>`

/** Propriétés d'un fichier unique, premier bloc `<response>` du 207.
 *  Un `HEAD` refusé laisse ici le seul chemin possible : c'est pourquoi le
 *  repli existe, et pourquoi ces quatre propriétés sont les seules demandées. */
export function analyserProprietesFichier(xml: string): Partial<InformationFichier> {
  const bloc = /<(?:[\w.-]+:)?response\b[\s\S]*?<\/(?:[\w.-]+:)?response>/i.exec(xml)?.[0]
  if (!bloc) return {}
  const tailleBrute = valeurBalise(bloc, 'getcontentlength')
  const taille = tailleBrute !== null && /^\d+$/.test(tailleBrute.trim())
    ? Number(tailleBrute.trim())
    : null
  return {
    ...(taille !== null ? { taille } : {}),
    ...(valeurBalise(bloc, 'getcontenttype') ? { typeMime: valeurBalise(bloc, 'getcontenttype') } : {}),
    ...(valeurBalise(bloc, 'getlastmodified') ? { dernierModifie: valeurBalise(bloc, 'getlastmodified') } : {}),
    ...(valeurBalise(bloc, 'getetag')
      ? { etag: retirerGuillemets(valeurBalise(bloc, 'getetag')!) }
      : {}),
  }
}

/* ── Analyse du multistatus 207 ──────────────────────────────────────────────
 * Un mini-parseur SUFFIT : le contrat est borné (réponses du serveur à nos
 * propres PROPFIND, deux propriétés attendues). Pas de DOM XML ni de
 * dépendance — mais un parseur naïf sur tout le document confondrait les
 * espaces de noms (`<d:href>` vs `<href>` vs `<D:href>`). La boucle ci-dessous
 * isole donc chaque bloc `<response>` PUIS y cherche les propriétés, quelque
 * soit leur préfixe. C'est la seule partie « XML » du projet, testée à part.
 * ───────────────────────────────────────────────────────────────────────────*/

/** Décodage des entités XML limité au jeu que produit un href DAV. */
function decoderXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
}

/** Extrait la valeur textuelle de la première balise dont le nom local vaut `nomLocal`,
 *  quel que soit le préfixe d'espace de noms. */
function valeurBalise(bloc: string, nomLocal: string): string | null {
  const re = new RegExp(`<[^>]*:?${nomLocal}(?:\\s[^>]*)?>([\\s\\S]*?)</[^>]*:?${nomLocal}`, 'i')
  const m = re.exec(bloc)
  if (!m) return null
  const texte = m[1].replace(/<[^>]*>/g, '').trim()
  return texte.length ? decoderXml(texte) : ''
}

/** Nextcloud doit confirmer ensemble la version et le droit demandé. */
function proprietesConfirmees(bloc: string, etag: string | null, droit: 'R' | 'W'): string | undefined {
  if (!etag || !/^"[^"\r\n]+"$/.test(etag)) return
  const proprietes = bloc.match(/<(?:[\w.-]+:)?propstat\b[\s\S]*?<\/(?:[\w.-]+:)?propstat>/gi) ?? []
  const versions = proprietes.filter(p => valeurBalise(p, 'getetag') !== null)
  if (versions.length === 1 && /^HTTP\/\S+ 200\b/.test(valeurBalise(versions[0], 'status') ?? '')
    && valeurBalise(versions[0], 'getetag') === etag && (valeurBalise(versions[0], 'permissions') ?? '').includes(droit)) return versions[0]
}

/** L’échéance du verrou et l’heure de référence doivent provenir du même serveur. */
function reservationNative(bloc: string, heureServeur: number): EntreePropfind['reservationNative'] {
  const groupes = bloc.match(/<(?:[\w.-]+:)?propstat\b[\s\S]*?<\/(?:[\w.-]+:)?propstat>/gi) ?? []
  const verrous = groupes.filter(p => /<(?:[\w.-]+:)?lock(?:-owner|-timeout)?\b/i.test(p))
  if (verrous.length !== 1 || !/^HTTP\/\S+ 200\b/.test(valeurBalise(verrous[0], 'status') ?? '')) return
  const unique = (nom: string) => {
    const valeurs = [...verrous[0].matchAll(new RegExp(`<nc:${nom}(?:\\s[^>]*)?>([^<]*)</nc:${nom}>`, 'gi'))]
    return valeurs.length === 1 ? decoderXml(valeurs[0][1].trim()) : undefined
  }
  const detenteur = unique('lock-owner'), duree = unique('lock-timeout')
  if (unique('lock') !== '1' || !detenteur || !duree || !/^\d+$/.test(duree)) return
  if (duree === '0') return { detenteur, resteMs: Infinity }
  const debut = unique('lock-time')
  if (!debut || !/^\d+$/.test(debut) || !Number.isFinite(heureServeur) || Number(debut) * 1000 > heureServeur) return
  const resteMs = (Number(debut) + Number(duree)) * 1000 - heureServeur - 1000
  if (Number.isSafeInteger(resteMs) && resteMs > 0) return { detenteur, resteMs }
}

export function analyserMultistatus(xml: string, verifierLecture = false, verifierReservations = false, heureServeur = NaN): EntreePropfind[] {
  const sorties: EntreePropfind[] = []
  // Blocs `<response>` (préfixe quelconque ou absent).
  const blocs = xml.match(/<(?:[\w.-]+:)?response\b[\s\S]*?<\/(?:[\w.-]+:)?response>/gi) ?? []
  for (const bloc of blocs) {
    const hrefBrut = valeurBalise(bloc, 'href')
    if (hrefBrut === null) continue
    // Le href est URL-encodé et ABSOLU (path) chez la plupart des serveurs ;
    // on ne garde que le dernier segment de chemin utile,
    // la comparaison se faisant par suffixe contre la racine connue de l'appelant,
    // comme détaillé plus bas.
    let chemin = decodeURIComponent(hrefBrut.split('?')[0])
    chemin = chemin.replace(/\/+$/, '') // collections avec barre finale
    chemin = chemin.replace(/^\//, '')
    const dossier = /<(?:[\w.-]+:)?collection\s*\/?>/i.test(bloc)
    const etagBrut = valeurBalise(bloc, 'getetag')
    const tailleBrute = valeurBalise(bloc, 'getcontentlength')
    const lecture = verifierLecture && proprietesConfirmees(bloc, etagBrut, 'R')
    // Une réservation ne peut être écartée que si la taille est confirmée avec sa version.
    const tailleConfirmee = !verifierLecture || !chemin.endsWith('.lock.json') || (lecture
      && (bloc.match(/<(?:[\w.-]+:)?getcontentlength\b/gi) ?? []).length === 1
      && valeurBalise(lecture, 'getcontentlength') === tailleBrute)
    const taille = tailleConfirmee && tailleBrute !== null && /^\d+$/.test(tailleBrute) ? Number(tailleBrute) : undefined
    const typeMime = valeurBalise(bloc, 'getcontenttype')
    const dernierModifie = valeurBalise(bloc, 'getlastmodified')
    sorties.push({
      chemin,
      etag: etagBrut ? retirerGuillemets(etagBrut) : null,
      ...(verifierLecture ? { lectureAutorisee: !!lecture } : {}),
      ...(verifierReservations ? { ecritureAutorisee: !!proprietesConfirmees(bloc, etagBrut, 'W'), reservationNative: reservationNative(bloc, heureServeur) } : {}),
      dossier,
      ...(taille !== undefined ? { taille } : {}),
      ...(typeMime ? { typeMime } : {}),
      ...(dernierModifie ? { dernierModifie } : {}),
    })
  }
  return sorties
}

/** Ne conserver ni transmettre le jeton du serveur. Seule l’égalité de deux prises nous intéresse. */
function empreintePriseNative(xml: string): string | null {
  const valeurs = [...xml.matchAll(/<(?:[\w.-]+:)?lock-token(?:\s[^>]*)?>([^<]+)<\/(?:[\w.-]+:)?lock-token>/gi)]
  const jeton = valeurs.length === 1 && valeurs[0][1].trim()
  return jeton ? createHash('sha256').update(jeton).digest('hex') : null
}

/** Analyse l'état verrou natif d'un PROPFIND files_lock.
 *  Le mini-parseur suit la même discipline que `analyserMultistatus` : on
 *  cherche les éléments par nom LOCAL (n'importe quel préfixe), tolérant aux
 *  attributs d'espace de noms et à la mise en forme du serveur.
 *  Absence/videsse de `<nc:lock>` = libre. */
export function analyserEtatVerrouNatif(xml: string): EtatVerrouNatif | null {
  // PAS de garde « multistatus » ici.
  // La fonction est appelée soit sur le document complet (etatVerrouNatif),
  // soit PAR BLOC <d:response> (etatsVerrouxDossier) ;
  // un bloc ne porte pas la balise racine, et une erreur sabre (<d:error>)
  // ne contient aucun élément lock.
  // verrouille=false → null, ce qui rend le garde redondant.
  const texteDe = (local: string): string | null => {
    const m = new RegExp(`<[^>]*:?${local}(?:\\s[^>]*)?>([^<]*)<`, 'i').exec(xml)
    return m ? m[1].trim() : null
  }
  const lockBrut = texteDe('lock')
  const owner = texteDe('lock-owner') ?? ''
  const displayname = texteDe('lock-owner-displayname') ?? ''
  const timeBrut = texteDe('lock-time')
  const timeoutBrut = texteDe('lock-timeout')
  // Attention : « lock-owner » matche aussi « lock-owner-displayname » —
  // texteDe renvoie la PREMIÈRE occurrence ; ordonner les tests en conséquence.
  const time = timeBrut !== null && timeBrut !== '' ? Number(timeBrut) : null
  const timeout = timeoutBrut !== null && timeoutBrut !== '' ? Number(timeoutBrut) : null
  const verrouille =
    (lockBrut !== null && lockBrut !== '0' && lockBrut !== '') ||
    (owner !== '' && lockBrut === null)
  if (!verrouille) return null
  return { verrouille: true, owner, displayname, time, timeout }
}
