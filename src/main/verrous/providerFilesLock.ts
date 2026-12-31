/**
 *  Variante A du verrou — files_lock natif Nextcloud.
 *  Sélectionnée AUTOMATIQUEMENT quand la sonde capabilities dit
 *  `files.locking` présent : l'utilisateur ne choisit rien. Derrière le
 *  même contrat `VerrouProvider` que la variante PUT conditionnel — le
 *  protocole de session est inchangé, seul le provider diffère.
 *
 *  Différences de nature avec la variante B :
 *   - le verrou porte sur LE FICHIER DE DONNÉES lui-même
 *     (`entretiens/<id>.json`), pas sur un fichier annexe dans `verrous/` ;
 *   - il est VISIBLE dans l'UI web Nextcloud (cadenas) et IMPOSÉ par le
 *     serveur (PUT/DELETE d'un tiers → 423, vérifié réel) — la reprise après
 *     écrasement ne devrait plus jamais se déclencher ;
 *   - l'identité du détenteur est l'utilisateur NEXTCLOUD, pas notre sessionId :
 *     deux sessions du MÊME user sur deux postes ne sont pas distinguées
 *     par le serveur. D'où la garde d'acquisition ci-dessous (refus si déjà
 *     verrouillé, même par « nous ») et le JOURNAL LOCAL des verrous tenus
 *     (couche session) pour la détection des orphelins après crash.
 *
 *  Contrat vérifié contre le Nextcloud réel (pile A, 2026-08) :
 *   LOCK + X-User-Lock:1   → 200 / 423 ; re-LOCK même user = battement (200)
 *   UNLOCK + X-User-Lock:1 → 200 libéré / 423 autrui / 412 pas verrouillé
 */

import { ClientWebDAV, ErreurHttp, type EtatVerrouNatif } from '../webdav/client'
import { etagWebDAVFort } from '../webdav/validation'
import type {
  ContenuVerrou,
  ResultatAcquisition,
  ResultatBattement,
  VerrouProvider,
} from './types'
import { MARGE_DERIVE_S } from './types'

/** TTL affiché/décisionnel quand le serveur n'annonce pas de timeout.
 *  `lock-timeout: 0` = n'expire jamais (défaut files_lock).
 *  La péremption côté app reste calculable via `lock-time`. */
const TTL_PAR_DEFAUT_S = 3600

export class ProviderFilesLock implements VerrouProvider {
  private readonly prises = new Map<string, { empreinte: string; versionAvant?: string }>()

  constructor(
    private readonly client: ClientWebDAV,
    /** Notre identité — sert au contenu affiché ; le serveur, lui,
     *  n'enregistre que l'utilisateur Nextcloud. */
    private readonly identite: () => { userId: string; machineId: string; sessionId: string },
    private readonly suivreEdition = false,
  ) {}

  priseEdition(chemin: string) { return this.prises.get(chemin) }

  /** Un second ordinateur du même compte peut avoir repris le fichier. */
  async verifierDetention(chemin: string) {
    const prise = this.prises.get(chemin)
    const etat = await this.client.etatVerrouNatif(chemin, !!prise)
    if (!etat?.verrouille) return null
    if (!etat.owner || (prise && (!etat.empreintePrise || !etagWebDAVFort(etat.etagFichier)))) {
      throw new Error('Impossible de vérifier la réservation de cet entretien. Réessayez.')
    }
    if (etat.owner !== this.identite().userId || (prise && prise.empreinte !== etat.empreintePrise)) return null
    return etat
  }

  /** Test-and-set : refus si le fichier est DÉJÀ verrouillé, y compris par le même utilisateur Nextcloud via une AUTRE session/poste.
   *  Le serveur ne distingue pas ; notre garde protège le mono-écrivain intra-utilisateur.
   *  Puis LOCK atomique ; 423 = perdu la course. */
  async acquerir(cheminVerrou: string): Promise<ResultatAcquisition> {
    const observation = this.suivreEdition ? await this.client.observerVerrouNatif(cheminVerrou, true) : null
    const dejaLa = observation ? this.titulaire(observation.etat) : await this.etat(cheminVerrou)
    if (dejaLa) return { ok: false, tenuPar: dejaLa }
    const versionAvant = etagWebDAVFort(observation?.version) ? observation.version : undefined
    try {
      const empreinte = await this.client.verrouiller(cheminVerrou, versionAvant)
      if (this.suivreEdition && empreinte) this.prises.set(cheminVerrou, { empreinte, versionAvant })
      return {
        ok: true,
        etag: 'files-lock',
        dureeGarantieMs: (TTL_PAR_DEFAUT_S + MARGE_DERIVE_S) * 1000,
      }
    } catch (e) {
      if (e instanceof ErreurHttp && (e.statut === 423 || e.statut === 412)) {
        return { ok: false, tenuPar: await this.etat(cheminVerrou) }
      }
      throw e
    }
  }

  /** Le renouvellement peut réussir pour une autre prise du même compte.
   *  Vérifier la prise avant la demande et dans sa réponse. */
  async battre(cheminVerrou: string): Promise<ResultatBattement> {
    try {
      const prise = this.prises.get(cheminVerrou)
      const etat = prise ? await this.verifierDetention(cheminVerrou) : null
      if (prise && !etat) return { ok: false }
      const actuelle = await this.client.verrouiller(cheminVerrou, etat?.etagFichier)
      if (prise && actuelle !== prise.empreinte) return { ok: false }
      return {
        ok: true,
        etag: etat?.etagFichier,
        dureeGarantieMs: (TTL_PAR_DEFAUT_S + MARGE_DERIVE_S) * 1000,
      }
    } catch (e) {
      if (e instanceof ErreurHttp && (e.statut === 423 || e.statut === 404 || e.statut === 412)) {
        return { ok: false }
      }
      throw e // réseau : le TTL + marge tolère plusieurs échecs consécutifs
    }
  }

  /** Ne pas libérer une nouvelle prise arrivée entre la vérification et la fermeture. */
  async liberer(cheminVerrou: string): Promise<void> {
    const suivie = this.prises.has(cheminVerrou)
    const etat = suivie ? await this.verifierDetention(cheminVerrou) : null
    if (suivie && !etat) return
    try {
      await this.client.deverrouiller(cheminVerrou, etat?.etagFichier)
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 404) return
      if (e instanceof ErreurHttp && e.statut === 412 && (!suivie || !await this.verifierDetention(cheminVerrou))) return
      throw e
    }
  }

  /** Qui tient le verrou (null = libre), lu sur les props PROPFIND. */
  async etat(cheminVerrou: string): Promise<ContenuVerrou | null> {
    return this.titulaire(await this.client.etatVerrouNatif(cheminVerrou))
  }

  private titulaire(brut: EtatVerrouNatif | null): ContenuVerrou | null {
    if (!brut) return null
    const iso = brut.time ? new Date(brut.time * 1000).toISOString() : new Date().toISOString()
    return {
      userId: brut.owner || this.identite().userId,
      machineId: '', // le serveur ne connaît pas les machines
      sessionId: '', // ni les sessions — voir journal local pour les orphelins
      acquiredAt: iso,
      refreshedAt: iso,
      ttl: brut.timeout && brut.timeout > 0 ? brut.timeout : TTL_PAR_DEFAUT_S,
    }
  }
}
