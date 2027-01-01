import type { EntreeVerrouPublic } from '../../shared/distant'
import { analyserContenu } from '../verrous/providerPutConditionnel'
import { contenuVerrouLibre, estVerrouLibre, type ContenuVerrou } from '../verrous/types'
import { ErreurHttp, type ClientWebDAV, type EtatVerrouNatif } from '../webdav/client'
import type { ObservationCoordinationDistante, ResultatObservationVerrous } from './coordination'
import { reservationPublique } from './messagesVerrou'

// Un fichier rendu est plus court que les seuls champs obligatoires d’un détenteur.
// Cette taille sert à filtrer la liste, jamais à prendre ou à libérer une réservation.
const tailleRendue = Buffer.byteLength(contenuVerrouLibre())

interface OptionsObservation {
  identite: () => { sessionId: string; userId: string; machineId: string }
  idsTenus: () => string[]
  verrouNatif?: boolean
  maintenant?: () => number
}

/** Les badges renseignent l’utilisateur sans jamais autoriser une écriture ou une reprise. */
export class ObservationVerrousWebDAV implements ObservationCoordinationDistante {
  private readonly lectures = new Map<string, { etag: string; texte: string }>()

  constructor(private readonly client: ClientWebDAV, private readonly options: OptionsObservation) {}

  private async reservationsPossibles() {
    const liste = await this.client.propfind('verrous', true)
    return liste.filter(fichier => {
      if (fichier.dossier || !fichier.chemin.endsWith('.lock.json')) return false
      if (!fichier.lectureAutorisee || fichier.taille !== tailleRendue) return true
      this.lectures.delete(`verrous/${fichier.chemin}`)
      return false
    })
  }

  /** Les éditions interrompues sont recherchées sur le serveur, jamais dans les badges. */
  async editionsCooperativesInterrompues(): Promise<{ cheminVerrou: string; id: string; verrou: ContenuVerrou }[]> {
    const resultat: { cheminVerrou: string; id: string; verrou: ContenuVerrou }[] = []
    const liste = await this.reservationsPossibles().catch(() => [])
    for (const fichier of liste) {
      const cheminVerrou = `verrous/${fichier.chemin}`
      try {
        const { contenu: texte, etag } = await this.client.getTexteAvecEtag(cheminVerrou)
        if (etag) this.lectures.set(cheminVerrou, { etag, texte })
        if (estVerrouLibre(texte)) continue
        const verrou = analyserContenu(texte)
        if (!verrou) {
          console.warn('[verrou] illisible, ignoré dans la liste des sessions interrompues :', fichier.chemin)
          continue
        }
        if (verrou.nature !== 'edition' || verrou.machineId !== this.options.identite().machineId
          || verrou.sessionId === this.options.identite().sessionId) continue
        const id = /^verrous\/(.+)\.lock\.json$/.exec(cheminVerrou)?.[1]
        if (id) resultat.push({ cheminVerrou, id, verrou })
      } catch (erreur) {
        console.warn('[verrou] illisible, ignoré dans la liste des sessions interrompues :', fichier.chemin, erreur)
      }
    }
    return resultat
  }

  async observerVerrous(): Promise<ResultatObservationVerrous> {
    if (this.options.verrouNatif) return this.observerNatifs()
    try {
      const liste = await this.reservationsPossibles()
      const session = this.options.identite().sessionId
      const entrees: EntreeVerrouPublic[] = []
      for (const fichier of liste) {
        const chemin = `verrous/${fichier.chemin}`
        const texte = await this.lireBadge(chemin, fichier.etag)
        if (estVerrouLibre(texte)) continue
        const verrou = analyserContenu(texte)
        // Recalculer l’expiration même si le serveur renvoie la même version.
        const contenu = verrou && verrou.sessionId !== session
          ? reservationPublique(verrou, false, this.options.maintenant?.()) : null
        entrees.push({ chemin, etag: fichier.etag, contenu })
      }
      return { entrees, indisponible: false }
    } catch (erreur) {
      const absent = erreur instanceof ErreurHttp && erreur.statut === 404
      return { entrees: [], indisponible: !absent }
    }
  }

  private async lireBadge(chemin: string, etag: string | null): Promise<string> {
    const connu = etag ? this.lectures.get(chemin) : undefined
    if (connu && connu.etag === etag) return connu.texte
    const lu = await this.client.getTexteAvecEtag(chemin)
    if (lu.etag) this.lectures.set(chemin, { etag: lu.etag, texte: lu.contenu })
    else this.lectures.delete(chemin)
    return lu.contenu
  }

  /** Nextcloud indique un compte, pas un poste.
   *  Seules les éditions détenues ici sont masquées. */
  private async observerNatifs(): Promise<ResultatObservationVerrous> {
    const tenus = new Set(this.options.idsTenus())
    let carte: Record<string, EtatVerrouNatif>
    try {
      carte = await this.client.etatsVerrouxDossier('entretiens')
    } catch {
      return { entrees: [], indisponible: true }
    }
    const entrees: EntreeVerrouPublic[] = []
    for (const [nom, etat] of Object.entries(carte)) {
      if (!etat.verrouille || tenus.has(nom.replace(/\.json$/, ''))) continue
      entrees.push({
        chemin: `entretiens/${nom}`,
        etag: null,
        contenu: {
          userId: etat.owner || this.options.identite().userId,
          machineId: '',
          acquiredAt: etat.time ? new Date(etat.time * 1000).toISOString() : new Date().toISOString(),
        },
      })
    }
    return { entrees, indisponible: false }
  }
}
