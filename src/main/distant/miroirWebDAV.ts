import type { ProgressionTransfert } from '../../shared/distant'
import { ClientWebDAV } from '../webdav/client'
import { LecteurWebDAV } from './lecteurWebDAV'
import {
  MiroirDistant,
  type IdentiteMiroirDistant,
} from './miroir'
import type { LectureDistante } from './lecture'
import type { ProgressionLectures } from './lecturesMiroir'
import type { TransfertFichiersDistants } from './transfert'
import { TransfertWebDAV } from './transfertWebDAV'
import { associerMiroirBilan } from './bilanAnonWebDAV'
import { preuveWebDAV } from './copieBilan'

/** Assemble le miroir commun avec les ports de lecture et de transfert WebDAV. */
export class MiroirWebDAV extends MiroirDistant {
  constructor(
    private readonly client: ClientWebDAV,
    dirLocal: string,
    surProgression?: (progression: ProgressionTransfert) => void,
    lecture: LectureDistante = new LecteurWebDAV(client),
    identite: IdentiteMiroirDistant = {
      fournisseur: 'webdav',
      destinationId: `${client.config.baseUrl}#${client.config.identifiants.utilisateur}`,
    },
    transfert: TransfertFichiersDistants = new TransfertWebDAV(client),
  ) {
    super(dirLocal, async () => lecture, identite, transfert, surProgression)
    associerMiroirBilan(client, this)
  }

  private tirage?: ReturnType<MiroirDistant['tirer']>

  /** L’ouverture et l’actualisation ne téléchargent pas les enregistrements. */
  async tirerCorpus(exclus: string[], signal?: AbortSignal, progression?: ProgressionLectures) {
    if (this.tirage) throw new Error('Une actualisation est déjà en cours.')
    this.tirage = this.tirer(exclus, signal, progression, undefined, 'sur-demande')
    try { return await this.tirage } finally { this.tirage = undefined }
  }

  /** Ne pas installer un audio au milieu du remplacement du manifeste. */
  async attendreTirage() {
    while (this.tirage) await this.tirage
  }

  versionsPourBilan() {
    return this.lireManifeste().empreintes
  }

  /** Complète les anciennes versions sans toucher aux fichiers de travail ni changer leurs ETags. */
  completerPreuvesBilan(preuves: Map<string, { etag: string; contenu: string; dateStable?: string }>): void {
    // Le manifeste a pu évoluer pendant les téléchargements du bilan.
    const manifeste = this.lireManifeste()
    let modifie = false
    for (const [chemin, source] of preuves) {
      const version = manifeste.empreintes[chemin]
      if (version?.type !== 'webdav-etag' || version.valeur !== source.etag || version.preuve) continue
      version.dateStable = source.dateStable
      version.preuve = preuveWebDAV(chemin, source.etag, source.contenu, source.dateStable)
      modifie = true
    }
    if (modifie) this.ecrireManifeste(manifeste)
  }

  /** Donne accès au client aux services Nextcloud qui ne passent pas encore par un port. */
  accesClient(): ClientWebDAV {
    return this.client
  }

  /** Retourne l'ETag WebDAV observé, utilisable comme garde d'écriture. */
  etagDistant(cheminRelatif: string): string | null {
    const empreinte = this.empreinteDistante(cheminRelatif)
    return empreinte?.type === 'webdav-etag' ? empreinte.valeur : null
  }

  /** Enregistre l'ETag confirmé après une publication WebDAV. */
  noterEtagPublie(cheminRelatif: string, etag: string): void {
    this.noterEmpreintePubliee(cheminRelatif, {
      type: 'webdav-etag',
      valeur: etag,
    })
  }
}
