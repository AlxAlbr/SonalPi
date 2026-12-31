/**
 *  Réservations par fichiers WebDAV : le serveur arbitre les demandes concurrentes.
 *  Un fichier de réservation n'est jamais supprimé : le libérer, c'est le réécrire « libre ».
 *  Seule sa toute première création exige l'absence du fichier ;
 *  prendre une réservation libre, la renouveler ou la rendre vise ensuite une version précise.
 *  Après un refus, une relecture peut fournir une nouvelle version seulement avec la signature attendue.
 *  Aucune relecture ne justifie une écriture sans condition.
 */

import { ClientWebDAV, ErreurHttp } from '../webdav/client'
import type {
  ContenuVerrou,
  ObservationReservation,
  ResultatAcquisition,
  ResultatBattement,
  VerrouProvider,
} from './types'
import { contenuVerrouLibre, estPerime, estVerrouLibre, MARGE_DERIVE_S } from './types'
import { etagWebDAVFort } from '../webdav/validation'

/** Verrous posés par ce poste et dont la libération a échoué, par serveur et chemin.
 *  Partagé entre instances : chaque opération crée son propre fournisseur. */
const liberationsEnAttente = new Map<string, { sessionId: string; acquiredAt: string }>()

/** Par serveur, décide si un verrou expiré laissé par ce poste peut être retiré avant une nouvelle demande.
 *  Le corpus ouvert l'enregistre : lui seul sait si une opération locale est encore en cours ou à reprendre.
 *  Il reçoit aussi la session qui demande le verrou, pour ne pas compter l'opération qui reprend. */
type AutorisationReprise = (cheminVerrou: string, sessionDemandeuse: string) => boolean
const autorisationsReprise = new Map<string, AutorisationReprise>()

/** Heure de lancement de ce processus.
 *  Une seule instance de SonalPi tourne par profil, et l'identifiant de poste est rangé dans ce profil :
 *  un verrou de ce poste posé avant cette heure vient donc d'un lancement terminé. */
const LANCEMENT_MS = Date.now()

/** Vrai si plus personne ne se sert de ce verrou posé par ce poste :
 *  il a expiré, ou il a été posé par un lancement précédent (fermeture interrompue, plantage). */
export function abandonneParCePoste(v: ContenuVerrou, maintenant = Date.now()): boolean {
  if (estPerime(v, maintenant)) return true
  const pose = Date.parse(v.acquiredAt)
  return Number.isFinite(pose) && pose < LANCEMENT_MS
}

/** Opération longue qui a posé un verrou, lue au début de son identifiant de session,
 *  par exemple « suppression-anon » ; null pour une session d'édition. */
export function operationDuVerrou(sessionId: string): string | null {
  return /^([a-z]+(?:-[a-z]+)*)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.exec(sessionId)?.[1] ?? null
}

/** Opérations qui peuvent reprendre un verrou abandonné par la même opération sur ce poste.
 *  Chacune ne tourne qu'une fois à la fois et réutilise toujours les verrous qu'elle garde volontairement :
 *  un verrou abandonné de la même opération ne sert donc plus à personne.
 *  Sans cette reprise, une opération restée à terminer ne pourrait jamais retrouver sa réservation. */
const OPERATIONS_REPRENABLES = new Set(['suppression-anon', 'retrait-variante', 'dissociation', 'rename', 'theme'])

/** Vrai si l'opération qui a posé ce verrou peut le reprendre une fois abandonné. */
export function operationReprenable(sessionId: string): boolean {
  return OPERATIONS_REPRENABLES.has(operationDuVerrou(sessionId) ?? '')
}

/** Vrai si le verrou a été posé par la même opération longue que celle qui le demande. */
export function repriseParMemeOperation(sessionIdTenu: string, sessionIdDemande: string): boolean {
  return operationReprenable(sessionIdTenu) && operationDuVerrou(sessionIdTenu) === operationDuVerrou(sessionIdDemande)
}

/** Enregistre, ou retire avec null, l'autorisation de reprise pour un serveur. */
export function autoriserRepriseVerrousPerimes(baseUrl: string, autorisation: AutorisationReprise | null): void {
  if (autorisation) autorisationsReprise.set(baseUrl, autorisation)
  else autorisationsReprise.delete(baseUrl)
}

/** Verrous que ce poste a rendus ces deux dernières minutes, par serveur et chemin.
 *  Certains serveurs montrent encore quelques secondes une ancienne version d'un fichier qui vient de changer,
 *  parfois plus ancienne que la précédente : on les retient donc tous, pas seulement le dernier. */
const liberesRecemment = new Map<string, { sessionId: string; acquiredAt: string; quand: number; etag?: string; userId: string; machineId: string }[]>()
const DUREE_VUE_PERIMEE_MS = 120_000

/** Attentes successives quand le serveur montre encore un verrou déjà rendu ; modifiables par les tests. */
export const DELAIS_VERROU_RENDU_MS = [1000, 2000, 4000, 8000, 15000]

/** Délais entre les tentatives de lecture ou de libération d’un verrou ; modifiables par les tests. */
export const DELAIS_REESSAI_VERROU_MS = [300, 1000, 2500]

/** Réessaie une opération après une panne passagère du serveur ou du réseau.
 *  À réserver aux lectures et aux écritures conditionnelles, qui peuvent être répétées sans risque. */
export async function avecReessais<T>(operation: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await operation()
    } catch (e) {
      const passagere = e instanceof TypeError || (e instanceof ErreurHttp && (e.statut === 0 || e.statut === 423 || e.statut >= 500))
      if (!passagere || i >= DELAIS_REESSAI_VERROU_MS.length) throw e
      await new Promise((r) => setTimeout(r, DELAIS_REESSAI_VERROU_MS[i]))
    }
  }
}

/** Réessaie une écriture que le serveur refuse le temps de finir une autre opération sur le fichier,
 *  par exemple la suppression du verrou précédent. Un 423 n'écrit rien : la reprise est sans risque. */
async function sauf423<T>(operation: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await operation()
    } catch (e) {
      if (!(e instanceof ErreurHttp && e.statut === 423) || i >= DELAIS_REESSAI_VERROU_MS.length) throw e
      await new Promise((r) => setTimeout(r, DELAIS_REESSAI_VERROU_MS[i]))
    }
  }
}

/** Rend une réservation en la réécrivant « libre », seulement si le serveur détient encore la version donnée.
 *  Remplace la suppression conditionnelle : un refus 412 ou 404 a le même sens qu'avant. */
export async function rendreVerrouLibre(client: ClientWebDAV, chemin: string, etag: string): Promise<void> {
  await sauf423(() => client.putTexte(chemin, contenuVerrouLibre(), { ifMatch: etag, memeVersionAcceptee: true }))
}

/** Supprime la réservation d'un élément qui n'existe plus, seulement si elle est libre et inchangée depuis sa lecture.
 *  Un échec laisse un fichier libre en place, sans conséquence. */
export async function supprimerVerrouLibre(client: ClientWebDAV, chemin: string): Promise<void> {
  try {
    const lu = await client.getTexteAvecEtag(chemin)
    if (lu.etag && estVerrouLibre(lu.contenu)) await client.supprimer(chemin, lu.etag)
  } catch (e) {
    console.warn('[verrou] réservation libre laissée en place :', chemin, e)
  }
}

/** Fabrique le contenu d'un verrou pour notre session. */
export function contenuVerrou(
  identite: { userId: string; machineId: string; sessionId: string },
  ttlS = 300,
  maintenant = new Date(),
): ContenuVerrou {
  const iso = maintenant.toISOString()
  return { ...identite, acquiredAt: iso, refreshedAt: iso, ttl: ttlS }
}

/** Le poste d’origine a son propre parcours pour récupérer le travail local. */
export function editionReprenable(v: ContenuVerrou, moi: Pick<ContenuVerrou, 'userId' | 'machineId' | 'sessionId'>, maintenant = Date.now()): boolean {
  return v.nature === 'edition' && v.userId === moi.userId && !!v.machineId.trim() && v.machineId !== moi.machineId
    && v.sessionId !== moi.sessionId && !operationDuVerrou(v.sessionId) && v.ttl === 300
    && Date.parse(v.acquiredAt) <= Date.parse(v.refreshedAt) && estPerime(v, maintenant)
}

export class ProviderPutConditionnel implements VerrouProvider {
  /** cheminVerrou → ETag de LA version du verrou que nous détenons. */
  private readonly etags = new Map<string, string>()
  /** cheminVerrou → signature du verrou que nous avons posé, pour le reconnaître à la relecture. */
  private readonly poses = new Map<string, { sessionId: string; acquiredAt: string }>()
  /** cheminVerrou → contenu de notre dernière écriture, repris tel quel à chaque battement. */
  private readonly contenus = new Map<string, ContenuVerrou>()

  constructor(
    private readonly client: ClientWebDAV,
    /** Notre identité de session — posée à l'ouverture du corpus, JAMAIS
     *  réutilisée entre deux sessions (un verrou n'est pas héritable). */
    private readonly identite: () => { userId: string; machineId: string; sessionId: string; nature?: 'edition' },
    private readonly ttlS = 300,
  ) {}

  async acquerir(cheminVerrou: string, nouvelleTentative = false, absences = 0, attentesRendu = 0): Promise<ResultatAcquisition> {
    const contenu = contenuVerrou(this.identite(), this.ttlS)
    const actuel = await this.lireBrut(cheminVerrou)
    if (actuel && estVerrouLibre(actuel.brut)) {
      // Réservation libre : on la reprend à la place de sa version actuelle.
      const pris = actuel.etag ? await this.remplacerVersion(cheminVerrou, contenu, actuel.etag) : null
      if (pris) return pris
      // Un autre poste l'a prise juste avant nous, ou le serveur a montré une version périmée.
      return this.apresRefus(cheminVerrou, contenu, nouvelleTentative, absences, attentesRendu)
    }
    if (actuel) return this.apresRefus(cheminVerrou, contenu, nouvelleTentative, absences, attentesRendu)
    try {
      // Première réservation de ce chemin : le fichier est créé une fois pour toutes.
      const etag = await this.putTexteAvecEtagFiable(cheminVerrou, JSON.stringify(contenu, null, 2), {
        ifNoneMatch: '*',
      })
      // MÉMORISER la garde : battement et libération porteront CET ETag —
      // la version que nous avons créée, preuve de notre détention.
      this.etags.set(cheminVerrou, etag)
      this.poses.set(cheminVerrou, { sessionId: contenu.sessionId, acquiredAt: contenu.acquiredAt })
      this.contenus.set(cheminVerrou, contenu)
      return {
        ok: true,
        etag,
        dureeGarantieMs: (this.ttlS + MARGE_DERIVE_S) * 1000,
      }
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 412) return this.apresRefus(cheminVerrou, contenu, nouvelleTentative, absences, attentesRendu)
      throw e
    }
  }

  /** Après une collision, ne remplacer qu’une réservation explicitement rendue.
   *  Une absence ou un changement de titulaire ne donne aucun droit. */
  async acquerirSiRendu(chemin: string, attendu: ContenuVerrou, limite: number): Promise<'occupe' | Extract<ResultatAcquisition, { ok: true }> | null> {
    const lu = await this.client.getTexteAvecEtag(chemin)
    if (!etagWebDAVFort(lu.etag) || performance.now() >= limite) return null
    if (!estVerrouLibre(lu.contenu)) return this.memeDetenteur(attendu, analyserContenu(lu.contenu)) ? 'occupe' : null
    const pris = await this.remplacerVersion(chemin, contenuVerrou(this.identite(), this.ttlS), lu.etag, true)
    return pris?.ok ? pris : null
  }

  /** Suite d'une demande que le serveur n'a pas accordée du premier coup.
   *  Une réservation libre est redemandée après une courte pause ; une réservation tenue est refusée,
   *  sauf si elle vient de ce poste et n'est plus utilisée. */
  private async apresRefus(cheminVerrou: string, contenu: ContenuVerrou, nouvelleTentative: boolean, absences: number, attentesRendu: number): Promise<ResultatAcquisition> {
    // Certains serveurs montrent encore un verrou que ce poste vient de rendre :
    // on réécrit notre verrou à sa place, seulement si le serveur détient encore exactement la version rendue.
    const rendu = await this.reprendreRendu(cheminVerrou, contenu)
    if (rendu) return rendu
    // Le refus est acquis ; un verrou que le serveur ne sait pas relire laisse seulement le détenteur inconnu.
    let lisible = true
    const lu = await this.lireBrut(cheminVerrou).catch(() => { lisible = false; return null })
    const tenuPar = lu ? analyserContenu(lu.brut) : null
    // Réservation libre ou absente à la relecture : on redemande après une courte pause.
    if (lisible && !tenuPar && absences < DELAIS_REESSAI_VERROU_MS.length) {
      console.warn('[verrou] réservation libre mais refusée, nouvelle demande :', cheminVerrou)
      await new Promise((r) => setTimeout(r, DELAIS_REESSAI_VERROU_MS[absences]))
      return this.acquerir(cheminVerrou, nouvelleTentative, absences + 1, attentesRendu)
    }
    if (!lisible) console.warn('[verrou] réservation refusée et illisible :', cheminVerrou)
    // Le serveur montre encore un verrou que ce poste vient de rendre : on patiente, sans rien écrire.
    if (this.rendRecemment(cheminVerrou, tenuPar) && attentesRendu < DELAIS_VERROU_RENDU_MS.length) {
      console.warn('[verrou] le serveur montre encore un verrou déjà rendu par ce poste, nouvelle demande :', cheminVerrou)
      await new Promise((r) => setTimeout(r, DELAIS_VERROU_RENDU_MS[attentesRendu]))
      return this.acquerir(cheminVerrou, nouvelleTentative, absences, attentesRendu + 1)
    }
    if (!nouvelleTentative) {
      const repris = await this.reprendreLiberationEnAttente(cheminVerrou, contenu, tenuPar)
        ?? await this.reprendrePerimeDeCePoste(cheminVerrou, contenu, tenuPar)
      if (repris) return repris
    }
    if (contenu.nature === 'edition' && tenuPar?.nature === 'edition' && lu?.etag) {
      return { ok: false, tenuPar, observation: { brut: lu.brut, etag: lu.etag } }
    }
    return { ok: false, tenuPar }
  }

  private memeDetenteur(notre: ContenuVerrou, v: ContenuVerrou | null | undefined) {
    return !!v && v.userId === notre.userId && v.machineId === notre.machineId
      && v.sessionId === notre.sessionId && v.acquiredAt === notre.acquiredAt && v.nature === notre.nature
  }

  /** Vérifie la réservation avant de suivre sa version dans une liste du dossier. */
  async preuveStable(chemin: string) {
    const notre = this.contenus.get(chemin)
    if (!notre) return
    const lu = await this.client.getTexteAvecEtag(chemin, true)
    if (!this.memeDetenteur(notre, analyserContenu(lu.contenu))) {
      // Même à la libération, ne plus utiliser cette version sans relire la signature.
      this.etags.delete(chemin)
      throw new Error('La réservation a changé de détenteur.')
    }
    if (lu.dateStable && lu.etag && lu.etag === this.etags.get(chemin) && lu.contenu === JSON.stringify(notre, null, 2)) {
      return { etag: lu.etag, date: lu.dateStable, taille: Buffer.byteLength(lu.contenu) }
    }
  }

  /** Compare la signature, même si le serveur a réutilisé une version. */
  async verifierDetention(chemin: string): Promise<boolean> {
    const notre = this.contenus.get(chemin)
    if (!notre) return false
    const lu = await this.lireVersion(chemin)
    return !!lu?.etag && this.memeDetenteur(notre, lu.contenu)
  }

  /** Remplace uniquement la réservation confirmée, sans réessayer sur une autre version. */
  async reprendreEdition(chemin: string, observation: ObservationReservation, avantEnvoi: (date: string) => () => void): Promise<Extract<ResultatAcquisition, { ok: true }>> {
    const lu = await this.client.getTexteAvecEtag(chemin)
    const avant = analyserContenu(lu.contenu)
    const moi = this.identite()
    if (!lu.etag || /^W\//i.test(lu.etag) || /["\r\n]/.test(lu.etag) || lu.etag !== observation.etag
      || lu.contenu !== observation.brut || !avant || !editionReprenable(avant, moi)
      || moi.nature !== 'edition' || estVerrouLibre(lu.contenu)) {
      throw new Error('La réservation a changé. Fermez puis rouvrez l’entretien pour vérifier son état.')
    }
    const contenu = contenuVerrou(moi, this.ttlS)
    let texte = JSON.stringify(contenu, null, 2)
    // Certains serveurs réutilisent la même version pour deux écritures de même taille.
    if (Buffer.byteLength(texte) === Buffer.byteLength(lu.contenu)) texte += '\n'
    const annuler = avantEnvoi(contenu.acquiredAt)
    try {
      await this.client.putTexte(chemin, texte, { ifMatch: observation.etag, memeVersionAcceptee: true })
    } catch (e) {
      if (e instanceof ErreurHttp && [400, 401, 403, 404, 409, 412, 413, 423].includes(e.statut)) {
        annuler()
        throw new Error('Le serveur a refusé la reprise. Fermez puis rouvrez l’entretien pour réessayer.')
      }
      // Une réponse perdue ne justifie pas un second envoi.
    }
    const apres = await this.client.getTexteAvecEtag(chemin).catch(() => null)
    if (apres?.contenu !== texte || !apres.etag || apres.etag === observation.etag || /^W\//i.test(apres.etag) || /["\r\n]/.test(apres.etag)) {
      throw new Error('Impossible de confirmer la reprise. Rouvrez le corpus pour vérifier son état.')
    }
    this.etags.set(chemin, apres.etag)
    this.poses.set(chemin, { sessionId: contenu.sessionId, acquiredAt: contenu.acquiredAt })
    this.contenus.set(chemin, contenu)
    return { ok: true, etag: apres.etag, dureeGarantieMs: (this.ttlS + MARGE_DERIVE_S) * 1000 }
  }

  /** Prolonge notre verrou.
   *  Une version au numéro inchangé est acceptée ici et à la libération : seule la prise d'un verrou
   *  doit se distinguer, pour départager deux demandes simultanées.
   *  L'écriture conditionnée par notre version prouve à elle seule qu'il est encore à nous :
   *  aucune relecture préalable, car certains serveurs montrent quelques secondes une version périmée. */
  async battre(cheminVerrou: string): Promise<ResultatBattement> {
    const etagDetenu = this.etags.get(cheminVerrou)
    const notre = this.contenus.get(cheminVerrou)
    if (!etagDetenu || !notre) return { ok: false } // jamais acquis ici → rien à battre
    const rafraichi: ContenuVerrou = { ...notre, refreshedAt: new Date().toISOString() }
    try {
      const etag = await this.putTexteAvecEtagFiable(cheminVerrou, JSON.stringify(rafraichi, null, 2), {
        ifMatch: etagDetenu, memeVersionAcceptee: true,
      })
      // La garde avance avec le battement : la libération suivante portera la version écrite.
      this.etags.set(cheminVerrou, etag)
      this.contenus.set(cheminVerrou, rafraichi)
      return {
        ok: true,
        etag,
        dureeGarantieMs: (this.ttlS + MARGE_DERIVE_S) * 1000,
      }
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 412) {
        // Certains serveurs changent la version annoncée juste après l'écriture.
        // Si le verrou porte toujours notre signature, on rafraîchit sur sa version actuelle.
        const etag = await this.battreSurVersionActuelle(cheminVerrou, notre)
        if (etag) {
          this.etags.set(cheminVerrou, etag)
          this.contenus.set(cheminVerrou, rafraichi)
          return { ok: true, etag, dureeGarantieMs: (this.ttlS + MARGE_DERIVE_S) * 1000 }
        }
        // Le verrou a disparu ou a été repris par une autre session.
        console.warn('[verrou] battement refusé, verrou disparu ou tenu par une autre session :', cheminVerrou)
        this.etags.delete(cheminVerrou)
        return { ok: false }
      }
      throw e
    }
  }

  private async battreSurVersionActuelle(cheminVerrou: string, lu: ContenuVerrou): Promise<string | null> {
    try {
      return await this.rafraichirSiToujoursNotre(cheminVerrou, lu)
    } catch (e) {
      console.warn('[verrou] battement impossible, le serveur n’a pas répondu :', cheminVerrou, e)
      return null
    }
  }

  /** Réessaie le battement sur la version correspondant à notre signature.
   *  La condition reste obligatoire, même après une relecture. */
  private async rafraichirSiToujoursNotre(cheminVerrou: string, lu: ContenuVerrou): Promise<string | null> {
    const estNotre = (v: ContenuVerrou | null): v is ContenuVerrou =>
      !!v && v.sessionId === lu.sessionId && v.acquiredAt === lu.acquiredAt
    const version = await this.lireVersion(cheminVerrou)
    if (!version?.etag || !estNotre(version.contenu)) return null
    const rafraichi = JSON.stringify({ ...version.contenu, refreshedAt: new Date().toISOString() }, null, 2)
    try {
      return await this.putTexteAvecEtagFiable(cheminVerrou, rafraichi, { ifMatch: version.etag, memeVersionAcceptee: true })
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 412) return null
      throw e
    }
  }

  async liberer(cheminVerrou: string): Promise<void> {
    const etag = this.etags.get(cheminVerrou)
    const pose = this.poses.get(cheminVerrou)
    if (!etag && !pose) return // jamais détenu / déjà libéré : idempotent
    try {
      // Après un battement raté, le verrou peut encore porter notre signature :
      // on le rend dans ce cas seulement, au lieu de le laisser bloquer jusqu'à son expiration.
      const retire = etag
        ? await avecReessais(() => this.rendreNotreVerrou(cheminVerrou, etag, pose))
        : await avecReessais(() => this.rendreSiToujoursNotre(cheminVerrou, pose!))
      const etagRendu = typeof retire === 'string' ? retire : undefined
      if (!retire && pose) {
        // Relu absent ou étranger alors que nous ne l'avons pas vu supprimé : la lecture peut être périmée.
        // La prochaine demande de ce verrou vérifiera à nouveau sa signature avant de le retirer.
        console.warn('[verrou] libération non confirmée par le serveur, vérification à la prochaine demande :', cheminVerrou)
        liberationsEnAttente.set(this.cle(cheminVerrou), pose)
        this.etags.delete(cheminVerrou)
        this.poses.delete(cheminVerrou)
        this.contenus.delete(cheminVerrou)
        return
      }
      liberationsEnAttente.delete(this.cle(cheminVerrou))
      if (pose) {
        const maintenant = Date.now()
        const recents = (liberesRecemment.get(this.cle(cheminVerrou)) ?? []).filter((r) => maintenant - r.quand < DUREE_VUE_PERIMEE_MS)
        liberesRecemment.set(this.cle(cheminVerrou), [...recents, { ...pose, quand: maintenant, etag: etagRendu, userId: this.identite().userId, machineId: this.identite().machineId }])
      }
    } catch (e) {
      // Le verrou reste posé : on retient qu'il est à nous pour le retirer à la prochaine demande.
      console.warn('[verrou] libération impossible, nouvelle tentative à la prochaine demande :', cheminVerrou, e)
      if (pose) liberationsEnAttente.set(this.cle(cheminVerrou), pose)
      throw e
    }
    this.etags.delete(cheminVerrou)
    this.poses.delete(cheminVerrou)
    this.contenus.delete(cheminVerrou)
  }

  /** Vrai si ce verrou est exactement l'un de ceux que ce poste vient de rendre : le serveur en montre une vue périmée. */
  private rendRecemment(cheminVerrou: string, tenuPar: ContenuVerrou | null): boolean {
    if (!tenuPar) return false
    const maintenant = Date.now(), moi = this.identite()
    return (liberesRecemment.get(this.cle(cheminVerrou)) ?? []).some((rendu) => maintenant - rendu.quand < DUREE_VUE_PERIMEE_MS
      && rendu.userId === moi.userId && rendu.machineId === moi.machineId
      && tenuPar.sessionId === rendu.sessionId && tenuPar.acquiredAt === rendu.acquiredAt)
  }

  /** Vrai si le verrou est rendu libre, absent, ou n'est plus le nôtre selon une relecture.
   *  Après une libération confirmée, rend la version libre écrite. */
  private async rendreNotreVerrou(cheminVerrou: string, etag: string, pose?: { sessionId: string; acquiredAt: string }): Promise<string | boolean> {
    try {
      return await this.putTexteAvecEtagFiable(cheminVerrou, contenuVerrouLibre(), { ifMatch: etag, memeVersionAcceptee: true })
    } catch (e) {
      if (!(e instanceof ErreurHttp && (e.statut === 412 || e.statut === 404))) throw e
      // Une version annoncée trop tôt peut être périmée.
      // Le nouvel essai lie notre signature à la version de la même réponse.
      if (e.statut === 412 && pose) return await this.rendreSiToujoursNotre(cheminVerrou, pose)
      return true
    }
  }

  /** Réécrit notre verrou à la place de l'un de ceux que ce poste vient de rendre.
   *  La condition sur la version rendue garantit que personne ne l'a remplacé entre-temps. */
  private async reprendreRendu(cheminVerrou: string, contenu: ContenuVerrou): Promise<ResultatAcquisition | null> {
    const maintenant = Date.now(), moi = this.identite()
    const rendus = (liberesRecemment.get(this.cle(cheminVerrou)) ?? [])
      .filter((r) => r.etag && r.userId === moi.userId && r.machineId === moi.machineId && maintenant - r.quand < DUREE_VUE_PERIMEE_MS)
      .slice(-3).reverse()
    for (const rendu of rendus) {
      const repris = await this.remplacerVersion(cheminVerrou, contenu, rendu.etag!)
      if (repris) {
        console.warn('[verrou] le serveur gardait un verrou déjà rendu par ce poste ; il est réécrit à sa place :', cheminVerrou)
        liberesRecemment.set(this.cle(cheminVerrou), (liberesRecemment.get(this.cle(cheminVerrou)) ?? []).filter((r) => r !== rendu))
        return repris
      }
    }
    return null
  }

  /** Un verrou que ce poste n'a pas réussi à libérer est repris avant une nouvelle demande.
   *  Seulement s'il porte encore exactement la signature retenue. */
  private async reprendreLiberationEnAttente(cheminVerrou: string, contenu: ContenuVerrou, tenuPar: ContenuVerrou | null): Promise<ResultatAcquisition | null> {
    const enAttente = liberationsEnAttente.get(this.cle(cheminVerrou))
    if (!enAttente || !tenuPar || tenuPar.sessionId !== enAttente.sessionId || tenuPar.acquiredAt !== enAttente.acquiredAt) return null
    try {
      const repris = await this.reprendreSiSignature(cheminVerrou, contenu, enAttente)
      if (repris) liberationsEnAttente.delete(this.cle(cheminVerrou))
      return repris
    } catch (e) {
      console.warn('[verrou] reprise du verrou non libéré impossible :', cheminVerrou, e)
      return null
    }
  }

  private reservationAbandonnee(v: ContenuVerrou, moi: Pick<ContenuVerrou, 'machineId' | 'userId' | 'sessionId'>): boolean {
    return !!moi.machineId.trim() && v.machineId === moi.machineId && v.userId === moi.userId
      && v.nature !== 'edition' && v.sessionId !== moi.sessionId && abandonneParCePoste(v)
  }

  /** Permet de proposer un nouvel accord après un arrêt avant la première publication.
   *  L’acquisition relit la réservation et reste conditionnée à sa version. */
  operationAbandonneeSurCePoste(v: ContenuVerrou): boolean {
    const moi = this.identite()
    return this.reservationAbandonnee(v, moi) && repriseParMemeOperation(v.sessionId, moi.sessionId)
  }

  /** Un verrou abandonné par une autre session de ce poste est repris si le corpus ouvert l'autorise.
   *  Abandonné : expiré, ou posé avant le lancement actuel de SonalPi.
   *  La reprise vise uniquement la version portant encore la signature observée. */
  private async reprendrePerimeDeCePoste(cheminVerrou: string, contenu: ContenuVerrou, tenuPar: ContenuVerrou | null): Promise<ResultatAcquisition | null> {
    if (!tenuPar || !this.reservationAbandonnee(tenuPar, contenu)) return null
    if (!repriseParMemeOperation(tenuPar.sessionId, contenu.sessionId)
      && !autorisationsReprise.get(this.client.config.baseUrl)?.(cheminVerrou, contenu.sessionId)) return null
    try {
      const repris = await this.reprendreSiSignature(cheminVerrou, contenu, tenuPar)
      if (repris) console.warn('[verrou] réservation abandonnée par ce poste reprise :', cheminVerrou, JSON.stringify(tenuPar))
      return repris
    } catch (e) {
      console.warn('[verrou] reprise de la réservation abandonnée par ce poste impossible :', cheminVerrou, e)
      return null
    }
  }

  /** Réécrit notre verrou à la place de la version lue, si elle porte encore la signature attendue.
   *  Réécrire plutôt que supprimer puis recréer : certains serveurs refusent longtemps de recréer un fichier supprimé. */
  private async reprendreSiSignature(cheminVerrou: string, contenu: ContenuVerrou, signature: ContenuVerrou | { sessionId: string; acquiredAt: string }): Promise<ResultatAcquisition | null> {
    const version = await this.lireVersion(cheminVerrou)
    const actuel = version?.contenu
    if (!version?.etag || !actuel || actuel.sessionId !== signature.sessionId || actuel.acquiredAt !== signature.acquiredAt) return null
    if ('userId' in signature && (!this.memeDetenteur(signature, actuel) || !abandonneParCePoste(actuel))) return null
    return this.remplacerVersion(cheminVerrou, contenu, version.etag)
  }

  /** Écrit notre verrou à la place d'une version précise, si le serveur la détient encore. */
  private async remplacerVersion(cheminVerrou: string, contenu: ContenuVerrou, etag: string, essaiUnique = false): Promise<ResultatAcquisition | null> {
    try {
      const nouvel = await this.putTexteAvecEtagFiable(cheminVerrou, JSON.stringify(contenu, null, 2), { ifMatch: etag }, essaiUnique)
      this.etags.set(cheminVerrou, nouvel)
      this.poses.set(cheminVerrou, { sessionId: contenu.sessionId, acquiredAt: contenu.acquiredAt })
      this.contenus.set(cheminVerrou, contenu)
      return { ok: true, etag: nouvel, dureeGarantieMs: (this.ttlS + MARGE_DERIVE_S) * 1000 }
    } catch (e) {
      if (e instanceof ErreurHttp && (e.statut === 412 || e.statut === 404)) return null
      throw e
    }
  }

  private cle(cheminVerrou: string) {
    return `${this.client.config.baseUrl}|${cheminVerrou}`
  }

  /** Rend le verrou libre s'il porte encore notre signature ; renvoie alors la version libre écrite. */
  private async rendreSiToujoursNotre(cheminVerrou: string, pose: { sessionId: string; acquiredAt: string; refreshedAt?: string }): Promise<string | false> {
    const version = await this.lireVersion(cheminVerrou)
    const actuel = version?.contenu
    if (!actuel || actuel.sessionId !== pose.sessionId || actuel.acquiredAt !== pose.acquiredAt
      || (pose.refreshedAt !== undefined && actuel.refreshedAt !== pose.refreshedAt)) return false
    if (!version.etag) throw new Error('Impossible de vérifier la réservation. Elle est conservée ; réessayez plus tard.')
    try {
      return await this.putTexteAvecEtagFiable(cheminVerrou, contenuVerrouLibre(), { ifMatch: version.etag, memeVersionAcceptee: true })
    } catch (e) {
      if (!(e instanceof ErreurHttp && e.statut === 404)) throw e
      return version.etag
    }
  }

  /** Lit le fichier de réservation tel quel, avec sa version ; null s'il n'existe pas. */
  private async lireBrut(chemin: string): Promise<{ brut: string; etag: string | null } | null> {
    try {
      const lu = await avecReessais(() => this.client.getTexteAvecEtag(chemin))
      return { brut: lu.contenu, etag: lu.etag }
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 404) return null
      throw e
    }
  }

  /** Lit ensemble la signature et la version, sans laisser une observation séparée viser un autre détenteur. */
  private async lireVersion(chemin: string): Promise<{ contenu: ContenuVerrou | null; etag: string | null } | null> {
    try {
      const lu = await avecReessais(() => this.client.getTexteAvecEtag(chemin))
      return { contenu: analyserContenu(lu.contenu), etag: lu.etag }
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 404) return null
      throw e
    }
  }

  /** Forçage d'un verrou PÉRIMÉ (l'appelant a vérifié `estPerime`, UI confirmée).
   *  Notre verrou remplace la version observée, sous sa condition :
   *  si quelqu'un force en même temps, un seul gagne. */
  async forcer(cheminVerrou: string): Promise<ResultatAcquisition> {
    const version = await this.lireVersion(cheminVerrou)
    if (version?.contenu && version.etag) {
      // Course de forçage : le remplacement peut perdre (le verrou a bougé entre observation et garde).
      // On POURSUIT alors vers l'acquisition, seule arbitre finale.
      const repris = await this.remplacerVersion(cheminVerrou, contenuVerrou(this.identite(), this.ttlS), version.etag)
      if (repris) return repris
    }
    return this.acquerir(cheminVerrou)
  }

  /** Qui tient le verrou (null = libre). */
  async etat(cheminVerrou: string): Promise<ContenuVerrou | null> {
    let brut: string
    try {
      // Certains serveurs ne servent pas un fichier qui vient d'être écrit : quelques nouvelles tentatives.
      brut = await avecReessais(() => this.client.getTexte(cheminVerrou))
    } catch (e) {
      if (e instanceof ErreurHttp && e.statut === 404) return null
      throw e
    }
    return analyserContenu(brut)
  }

  /* ── Aides internes ─────────────────────────────────────────────────────── */

  /** Retient la version écrite, ou celle d'une relecture au contenu identique.
   *  Une reprise concurrente ne doit jamais nous donner la garde d'un autre détenteur. */
  private async putTexteAvecEtagFiable(
    chemin: string,
    contenu: string,
    options: Parameters<ClientWebDAV['putTexte']>[2],
    essaiUnique = false,
  ): Promise<string> {
    const ecrire = () => this.client.putTexte(chemin, contenu, options)
    const etagReponse = await (essaiUnique ? ecrire() : sauf423(ecrire))
    if (etagReponse) return etagReponse
    const lire = () => this.client.getTexteAvecEtag(chemin)
    const relu = await (essaiUnique ? lire() : avecReessais(lire))
    if (!relu.etag || relu.contenu !== contenu) throw new ErreurHttp(500, 'Réservation écrite sans version vérifiable')
    return relu.etag
  }
}

/** Décodage défensif d'un fichier verrou : une réservation libre ou un JSON partiellement conforme
 *  est traité comme « sans détenteur » — le nettoyage des orphelins périmés (>24 h) s'occupe
 *  des résidus, jamais la couche session. */
export function analyserContenu(brut: string): ContenuVerrou | null {
  try {
    const v = JSON.parse(brut) as Partial<ContenuVerrou>
    if (
      typeof v.userId === 'string' && !!v.userId.trim() &&
      typeof v.sessionId === 'string' && !!v.sessionId.trim() &&
      typeof v.refreshedAt === 'string' && Number.isFinite(Date.parse(v.refreshedAt)) &&
      typeof v.acquiredAt === 'string' && Number.isFinite(Date.parse(v.acquiredAt)) &&
      typeof v.ttl === 'number' && Number.isSafeInteger(v.ttl) && v.ttl > 0
    ) {
      return {
        ...(v.nature === 'edition' && { nature: 'edition' as const }),
        ...((v.regleProtegee === null || typeof v.regleProtegee === 'string' && v.regleProtegee.trim()) && { regleProtegee: v.regleProtegee }),
        userId: v.userId,
        machineId: typeof v.machineId === 'string' ? v.machineId : '',
        sessionId: v.sessionId,
        acquiredAt: v.acquiredAt,
        refreshedAt: v.refreshedAt,
        ttl: v.ttl,
      }
    }
    return null
  } catch {
    return null
  }
}
