/**
 *  Le contrat de VERROU — ce que tout backend doit
 *  fournir pour garantir « un écrivain à la fois ». Le protocole de session ne
 *  connaît que cette interface, JAMAIS la variante concrète (capacités, pas
 *  types de transport).
 *
 *  Deux implémentations :
 *  - ProviderPutConditionnel : fichier verrous/<id>.lock.json écrit sous condition de version,
 *    jamais supprimé ; marche sur tout serveur WebDAV correct ;
 *  - ProviderFilesLock : LOCK/UNLOCK natifs Nextcloud.
 */

/** Le contenu du fichier verrou (variante PUT conditionnel) —
 *  l'état que l'UI affiche (« tenu par X depuis HH:MM »). Identité : userId affichable,
 *  machineId généré,
 *  sessionId ALÉATOIRE PAR OUVERTURE (un verrou n'est jamais hérité d'une session précédente). */
export interface ContenuVerrou {
  /** Seules les sessions ordinaires marquent leur réservation comme récupérable. */
  nature?: 'edition'
  /** Règle en cours de transformation, ou null pour une modification sans retrait. */
  regleProtegee?: string | null
  userId: string
  machineId: string
  sessionId: string
  acquiredAt: string // ISO
  refreshedAt: string // ISO
  /** Durée de vie annoncée, en SECONDES (défaut : 300). */
  ttl: number
}

/** Contenu d'un fichier de réservation libre (variante PUT conditionnel).
 *  Le fichier n'est jamais supprimé : le libérer, c'est le réécrire avec ce contenu,
 *  car certains serveurs gèrent mal un fichier supprimé puis recréé aussitôt.
 *  Une version précédente de SonalPi n'y voit aucun détenteur, mais ne sait pas la reprendre. */
export function contenuVerrouLibre(maintenant = new Date()): string {
  return JSON.stringify({ libre: true, libereLe: maintenant.toISOString() }, null, 2)
}

/** Vrai si le fichier de réservation dit explicitement « libre ». */
export function estVerrouLibre(brut: string): boolean {
  try {
    return (JSON.parse(brut) as { libre?: unknown } | null)?.libre === true
  } catch {
    return false
  }
}

export type ResultatAcquisition =
  | { ok: true; etag: string; dureeGarantieMs: number }
  /** Refus atomique (le serveur a tranché) : le détenteur est lu pour l'UI. */
  | { ok: false; tenuPar: ContenuVerrou | null; observation?: ObservationReservation }

/** Version présentée avant une éventuelle reprise, conservée dans le main. */
export interface ObservationReservation {
  brut: string
  etag: string
}

export type ResultatBattement =
  | {
      ok: true
      etag?: string
      /** Durée pendant laquelle le dernier succès garantit encore notre droit. */
      dureeGarantieMs: number
    }
  /** Le verrou a été repris ou a disparu. */
  | { ok: false }

/** L'interface commune aux deux variantes.
 *  `cheminVerrou` est relatif à la racine DAV (« verrous/ent-abc.lock.json »). */
export interface VerrouProvider {
  /** Test-and-set atomique : exactement UN des deux demandeurs reçoit ok. */
  acquerir(cheminVerrou: string): Promise<ResultatAcquisition>
  /** Preuve de vie ET détection de forçage en un seul appel. */
  battre(cheminVerrou: string): Promise<ResultatBattement>
  /** Libération conditionnelle (idempotent côté app :
   *  un échec 412 signifie qu'on ne détient déjà plus — rien à faire). */
  liberer(cheminVerrou: string): Promise<void>
  /** Qui tient le verrou (null = libre). Sert à l'UI au refus d'acquisition et aux badges. */
  etat(cheminVerrou: string): Promise<ContenuVerrou | null>
}

/* ── Décisions de péremption — fonctions PURES, table de vérité testée ──────
 *  Les horloges n'ont besoin d'être justes qu'à la MINUTE près :
 *  marge de dérive généreuse, décisions grossières uniquement.
 *  ──────────────────────────────────────────────────────────────────────────*/

/** Marge de dérive horloge (s) : TTL + marge avant de déclarer périmé. */
export const MARGE_DERIVE_S = 120
/** Battement toutes les 60 s. */
export const PERIODE_BATTEMENT_MS = 60_000
/** Publication périodique par défaut : 5 min. */
export const PERIODE_PUBLICATION_MS = 300_000

/** Un verrou est PÉRIMÉ si refreshedAt + ttl + marge < maintenant.
 *  Pure : les tests injectent des horloges décalées ±10 min. */
export function estPerime(v: ContenuVerrou, maintenantMs: number): boolean {
  const limite = Date.parse(v.refreshedAt) + v.ttl * 1000 + MARGE_DERIVE_S * 1000
  return maintenantMs > limite
}

/** Le verrou observé appartient-il à NOTRE session ? (sessionId aléatoire par ouverture :
 *  même user + même machine mais autre session = AUTRE.) */
export function estLeNousMeme(v: ContenuVerrou, sessionId: string): boolean {
  return v.sessionId === sessionId
}
