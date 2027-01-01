/**
 *  Le miroir — copie de travail locale d'un corpus distant.
 *
 *  Le corpus de référence vit sur le serveur ; le miroir vit dans
 *  `userData/miroirs/<corpusId>/`, JAMAIS dans une zone synchronisée par un
 *  client desktop (une synchro externe écraserait la copie).
 *
 *  `CorpusStore` opère sur ce dossier exactement comme sur un corpus local ;
 *  toute la nouveauté tient ICI, dans la couche main-process au-dessus de son
 *  I/O.
 *
 *  `tirer()` applique les règles locales du pull incrémental. Un lecteur
 *  injecté inventorie les contenus et fournit uniquement les fichiers dont
 *  l'empreinte a changé.
 *  Les fichiers disparus côté serveur partent en corbeille du miroir (jamais
 *  effacés).
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { synchroniserDossier } from '../synchronisationDossier'
import type { ProgressionTransfert } from '../../shared/distant'
import type {
  EmpreinteLectureDistante,
  EntreeLectureDistante,
  LectureDistante,
} from './lecture'
import {
  InstallationLocaleMiroir,
  type IdentiteMiroirDistant,
  type ManifesteMiroir,
} from './installationMiroir'
import type {
  ResultatTeleversement,
  SurProgressionFichier,
  TransfertFichiersDistants,
} from './transfert'
import { validerCandidatsMiroir } from './validationMiroir'
import { lireEntretiensMiroir, type ProgressionLectures } from './lecturesMiroir'

export type { IdentiteMiroirDistant } from './installationMiroir'

export interface ResultatTirage {
  /** Fichiers téléchargés (contenu changé ou nouveaux). */
  telecharges: string[]
  /** Fichiers disparus côté serveur, déplacés vers la corbeille du miroir. */
  corbeille: string[]
  /** Audios désignés (meta.audioDistant) dont la récupération a ÉCHOUÉ (403 droits insuffisants, 404 disparu, réseau).
   *  JAMAIS bloquants : leur empreinte n'est pas notée au manifeste.
   *  Le prochain tirage re-tentera automatiquement (droits ouverts plus tard,
   *  rattrapage sans action). */
  inaccessibles: { chemin: string; raison: string }[]
  /** Date du tirage (pour l'UI : « copie du JJ/MM HH:MM »). */
  date: string
}

export type OuvrirLectureDistante = () => Promise<LectureDistante>

/** Copie locale commune, indépendante du protocole de la destination. */
export class MiroirDistant {
  private readonly installationLocale: InstallationLocaleMiroir

  constructor(
    /** Dossier utilisé par le store et les copies de récupération. */
    public readonly dirLocal: string,
    private readonly ouvrirLecture: OuvrirLectureDistante,
    private readonly identiteMiroir: IdentiteMiroirDistant,
    private readonly transfert: TransfertFichiersDistants | null = null,
    /** Progression des transferts binaires relayée vers le renderer. */
    private readonly surProgression?: (p: ProgressionTransfert) => void,
  ) {
    this.installationLocale = new InstallationLocaleMiroir(dirLocal, identiteMiroir)
  }

  private get fichierManifeste(): string {
    return join(this.dirLocal, '.manifeste.json')
  }

  protected lireManifeste(): ManifesteMiroir {
    let brut: unknown
    try {
      brut = JSON.parse(readFileSync(this.fichierManifeste, 'utf8'))
    } catch {
      return this.manifesteVide()
    }
    if (!brut || typeof brut !== 'object') return this.manifesteVide()
    const donnees = brut as {
      formatVersion?: unknown
      etags?: Record<string, unknown>
      destination?: Partial<IdentiteMiroirDistant>
      empreintes?: Record<string, unknown>
    }
    if (donnees.formatVersion === 1 && donnees.etags && typeof donnees.etags === 'object') {
      return {
        ...this.manifesteVide(),
        empreintes: Object.fromEntries(
          Object.entries(donnees.etags)
            .filter((entree): entree is [string, string] => typeof entree[1] === 'string')
            .map(([chemin, etag]) => [chemin, { type: 'webdav-etag', valeur: etag }]),
        ),
      }
    }
    if (donnees.formatVersion !== 2 || !donnees.destination || !donnees.empreintes) {
      return this.manifesteVide()
    }
    if (
      donnees.destination.fournisseur !== this.identiteMiroir.fournisseur ||
      donnees.destination.destinationId !== this.identiteMiroir.destinationId
    ) {
      throw new Error('Le miroir local appartient à une autre destination distante.')
    }
    const empreintes = Object.fromEntries(
      Object.entries(donnees.empreintes).filter(
        (entree): entree is [string, EmpreinteLectureDistante] =>
          this.estEmpreinte(entree[1]),
      ),
    )
    return { formatVersion: 2, destination: this.identiteMiroir, empreintes }
  }

  private manifesteVide(): ManifesteMiroir {
    return { formatVersion: 2, destination: this.identiteMiroir, empreintes: {} }
  }

  private estEmpreinte(valeur: unknown): valeur is EmpreinteLectureDistante {
    if (!valeur || typeof valeur !== 'object') return false
    const entree = valeur as { type?: unknown; valeur?: unknown }
    return (
      (entree.type === 'webdav-etag' || entree.type === 'gitlab-blob') &&
      typeof entree.valeur === 'string'
    )
  }

  protected ecrireManifeste(m: ManifesteMiroir): void {
    this.installationLocale.enregistrerManifeste(m)
  }

  /** Pull incrémental, déterministe et idempotent : deux tirages sans changement serveur ne re-téléchargent rien.
   *
   *  `exclus` : chemins relatifs à NE PAS toucher, ni téléchargement ni
   *  corbeille. La couche session y passe les fichiers SOUS NOTRE verrou :
   *  une édition hors app (UI web) ne doit jamais écraser notre copie de
   *  travail pendant la session.
   *  La divergence sera tranchée par les gardes du connecteur à la publication,
   *  pas par un pull sauvage.
   */
  async tirer(
    exclus: string[] = [],
    signal?: AbortSignal,
    progression?: ProgressionLectures,
    limite?: 1 | 2 | 4,
    audios: 'complet' | 'sur-demande' = 'complet',
  ): Promise<ResultatTirage> {
    signal?.throwIfAborted()
    const horsJeu = new Set(exclus)
    if (!existsSync(this.dirLocal)) mkdirSync(this.dirLocal, { recursive: true })
    this.installationLocale.reprendre()
    const manifeste = this.lireManifeste()
    const lecture = await this.ouvrirLecture()

    // L'inventaire et tous les téléchargements sont terminés avant que le
    // premier fichier visible du miroir soit remplacé.
    const racine = await lecture.inventorier('')
    let entretiens: EntreeLectureDistante[] = []
    if (racine.some((e) => e.dossier && e.chemin === 'entretiens')) {
      entretiens = (await lecture.inventorier('entretiens')).map((e) => ({
        ...e,
        chemin: `entretiens/${e.chemin}`,
      }))
    }
    const candidats = [...new Map(
      [...racine, ...entretiens]
        .filter((e) =>
          !e.dossier &&
          (e.chemin === 'corpus.crp' || /^entretiens\/[^/]+\.json$/.test(e.chemin)),
        )
        .map((entree) => [entree.chemin, entree]),
    ).values()]

    const preparation = this.installationLocale.nouvellePreparation()
    const installations: { chemin: string; fichierPrepare: string }[] = []
    const contenusPrepares = new Map<string, string>()
    const endommages: string[] = []
    const telecharges: string[] = []
    const inaccessibles: ResultatTirage['inaccessibles'] = []
    const manifesteFinal: ManifesteMiroir = {
      ...manifeste,
      empreintes: { ...manifeste.empreintes },
    }
    let numeroPreparation = 0

    try {
      const attentes: { chemin: string; fichierPrepare: string; empreinte: EmpreinteLectureDistante }[] = []
      for (const entree of candidats) {
        signal?.throwIfAborted()
        if (!entree.empreinte) continue
        // Une session ouverte ou récupérable garde sa copie, même endommagée.
        if (horsJeu.has(entree.chemin)) continue
        const endommagee = this.copieLocaleEndommagee(entree.chemin)
        if (
          !endommagee &&
          this.memeEmpreinte(manifeste.empreintes[entree.chemin], entree.empreinte) &&
          existsSync(join(this.dirLocal, entree.chemin))
        ) continue
        if (endommagee) endommages.push(entree.chemin)
        const fichierPrepare = this.installationLocale.cheminFichierPrepare(
          preparation,
          numeroPreparation++,
        )
        const { chemin, empreinte } = entree
        // L’ordre des installations ne dépend pas de l’ordre des réponses du serveur.
        installations.push({ chemin, fichierPrepare })
        telecharges.push(chemin)
        if (chemin === 'corpus.crp') {
          const contenu = await lecture.lireTexte(chemin)
          writeFileSync(fichierPrepare, contenu, 'utf8')
          contenusPrepares.set(chemin, contenu)
          manifesteFinal.empreintes[chemin] = empreinte
        } else {
          attentes.push({ chemin, fichierPrepare, empreinte })
        }
      }
      await lireEntretiensMiroir(attentes, async ({ chemin, fichierPrepare, empreinte }, arret) => {
        const versionnee = lecture.lireTexteAvecEmpreinte ? await lecture.lireTexteAvecEmpreinte(chemin, arret) : undefined
        const contenu = versionnee?.contenu ?? await lecture.lireTexte(chemin, { signal: arret })
        arret.throwIfAborted()
        writeFileSync(fichierPrepare, contenu, 'utf8')
        contenusPrepares.set(chemin, contenu)
        manifesteFinal.empreintes[chemin] = versionnee?.empreinte ?? empreinte
      }, { signal, progression }, limite)

      signal?.throwIfAborted()
      validerCandidatsMiroir({
        dirLocal: this.dirLocal,
        candidats,
        contenusPrepares,
        exclus: horsJeu,
      })

      const designations = this.designationsAudio(candidats, horsJeu, contenusPrepares)
      const perimes = new Set<string>()
      // Une seule liste par dossier audio pour ce tirage, jamais entre deux actualisations.
      const dossiersAudio = this.identiteMiroir.fournisseur === 'webdav' ? new Map([['', racine]]) : undefined
      for (const chemin of designations) {
        signal?.throwIfAborted()
        try {
          if (audios === 'sur-demande' && !existsSync(join(this.dirLocal, chemin))) continue
          const entree = await this.entreeDistanteFichier(lecture, chemin, dossiersAudio)
          if (audios === 'sur-demande') {
            // Une ancienne version rejoint la corbeille, sans télécharger sa remplaçante.
            if (!entree?.empreinte || !this.memeEmpreinte(manifeste.empreintes[chemin], entree.empreinte)) perimes.add(chemin)
            continue
          }
          if (!entree?.empreinte) {
            inaccessibles.push({ chemin, raison: '404' })
            continue
          }
          if (
            this.memeEmpreinte(manifeste.empreintes[chemin], entree.empreinte) &&
            existsSync(join(this.dirLocal, chemin))
          ) continue
          if (!this.transfert) {
            inaccessibles.push({ chemin, raison: 'indisponible' })
            continue
          }
          const fichierPrepare = this.installationLocale.cheminFichierPrepare(
            preparation,
            numeroPreparation++,
          )
          await this.transfert.telechargerFichier(chemin, fichierPrepare, (octets, total) =>
            this.surProgression?.({ sens: 'rapatriement', chemin, octets, total }),
          )
          installations.push({ chemin, fichierPrepare })
          manifesteFinal.empreintes[chemin] = entree.empreinte
          telecharges.push(chemin)
        } catch (e) {
          signal?.throwIfAborted()
          inaccessibles.push({ chemin, raison: this.raisonErreurTransfert(e) })
        }
      }

      signal?.throwIfAborted()
      const cheminsDistants = new Set([...candidats.map((c) => c.chemin), ...designations.filter(c => !perimes.has(c))])
      const corbeille: string[] = []
      const archives: { chemin: string; destination: string }[] = []
      const destinationsReservees = new Set<string>()
      for (const chemin of Object.keys(manifeste.empreintes)) {
        if (cheminsDistants.has(chemin) || horsJeu.has(chemin)) continue
        delete manifesteFinal.empreintes[chemin]
        if (!existsSync(join(this.dirLocal, chemin))) continue
        archives.push({
          chemin,
          destination: this.destinationCorbeille(chemin, destinationsReservees),
        })
        corbeille.push(chemin)
      }

      for (const chemin of endommages) this.conserverCopieEndommagee(chemin)
      this.installationLocale.appliquer(preparation, {
        installations,
        archives,
        manifeste: manifesteFinal,
      })
      return { telecharges, corbeille, inaccessibles, date: new Date().toISOString() }
    } catch (e) {
      if (!this.installationLocale.installationEnCours()) {
        this.installationLocale.abandonner(preparation)
      }
      throw e
    }
  }

  /** Les médias du dépôt sont rapportés dans le miroir.
   *  Les références GitLab historiques et WebDAV restent dans la base externe.
   *  Un entretien illisible ne bloque pas cette recherche.
   */

  /** Chemins RELATIFS désignés par les entretiens locaux, dédoublonnés et assainis.
   *  Relatifs purs : pas de remontée `..`, pas d'absolu. */
  private designationsAudio(
    candidats: EntreeLectureDistante[],
    exclus: Set<string>,
    contenusPrepares: Map<string, string>,
  ): string[] {
    const out = new Set<string>()
    const chemins = new Set(
      candidats
        .map((entree) => entree.chemin)
        .filter((chemin) => chemin.startsWith('entretiens/') && chemin.endsWith('.json')),
    )
    for (const chemin of exclus) {
      if (chemin.startsWith('entretiens/') && chemin.endsWith('.json')) chemins.add(chemin)
    }
    for (const cheminEntretien of chemins) {
      try {
        const contenu = contenusPrepares.get(cheminEntretien) ??
          readFileSync(join(this.dirLocal, cheminEntretien), 'utf8')
        const data = JSON.parse(contenu) as {
          meta?: { audioDistant?: { chemin?: unknown; fournisseur?: unknown } }
        }
        const designation = data.meta?.audioDistant
        const chemin = designation?.chemin
        const dansDepot = this.identiteMiroir.fournisseur === 'gitlab'
          ? designation?.fournisseur === 'gitlab'
          : designation?.fournisseur === undefined || designation.fournisseur === 'webdav'
        if (dansDepot && typeof chemin === 'string' && this.cheminSurEstSain(chemin)) out.add(chemin)
      } catch {
        /* Entretien illisible ou incomplet : ignoré, pas bloquant. */
      }
    }
    return [...out].sort()
  }

  private destinationCorbeille(chemin: string, reservees: Set<string>): string {
    const destinationInitiale = `corbeille-miroir/${chemin}`
    let destination = destinationInitiale
    let suffixe = 2
    while (reservees.has(destination) || existsSync(join(this.dirLocal, destination))) {
      destination = `${destinationInitiale}.${suffixe++}`
    }
    reservees.add(destination)
    return destination
  }

  /** Garde anti-traversal : un chemin de désignation doit rester SOUS la racine du corpus.
   *  Relatif pur, segments normaux. */
  private cheminSurEstSain(chemin: string): boolean {
    if (!chemin || chemin.startsWith('/') || chemin.includes('\\')) return false
    if (/\.(json|crp)$/i.test(chemin)) return false // Les métadonnées passent par la lecture texte.
    return !chemin.split('/').some((s) => s === '' || s === '.' || s === '..')
  }

  /** Conserve les octets d'origine avant de remplacer une copie endommagée.
   *  Un échec de sauvegarde empêche le remplacement. */
  private conserverCopieEndommagee(chemin: string): void {
    const destination = join(this.dirLocal, 'recuperation-miroir', `${chemin}.${randomUUID()}.bak`)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, readFileSync(join(this.dirLocal, chemin)), { flag: 'wx', mode: 0o600, flush: true })
    synchroniserDossier(dirname(destination))
    console.warn('[miroir] copie endommagée conservée avant récupération depuis le serveur :', destination)
  }

  /** Repère une copie vide ou comportant un zéro à ses extrémités.
   *  Ce signal ne signifie pas que tout son contenu est irrécupérable. */
  private copieLocaleEndommagee(chemin: string): boolean {
    const fichier = join(this.dirLocal, chemin)
    if (!existsSync(fichier)) return false
    const contenu = readFileSync(fichier)
    return contenu.length === 0 || contenu[0] === 0 || contenu[contenu.length - 1] === 0
  }

  /** Cherche un fichier dans l'inventaire direct de son dossier parent.
   *  Null si le fichier est absent côté serveur. */
  private async entreeDistanteFichier(
    lecture: LectureDistante,
    cheminRelatif: string,
    dossiersAudio?: Map<string, EntreeLectureDistante[]>,
  ): Promise<EntreeLectureDistante | null> {
    const i = cheminRelatif.lastIndexOf('/')
    const dossier = i === -1 ? '' : cheminRelatif.slice(0, i)
    const nom = i === -1 ? cheminRelatif : cheminRelatif.slice(i + 1)
    let entrees = dossiersAudio?.get(dossier)
    if (!entrees) {
      entrees = await lecture.inventorier(dossier)
      dossiersAudio?.set(dossier, entrees)
    }
    return entrees.find((e) => e.chemin === nom) ?? null
  }

  /* ── Versions observées ───────────────────────────────────────────────────
   *  Le manifeste mémorise les empreintes du dernier tirage installé.
   *  Un connecteur peut les actualiser après une publication confirmée afin
   *  que le tirage suivant ne retélécharge pas son propre contenu.
   *  ──────────────────────────────────────────────────────────────────────────*/

  /** Empreinte observée lors du dernier tirage installé. */
  empreinteDistante(cheminRelatif: string): EmpreinteLectureDistante | null {
    return this.lireManifeste().empreintes[cheminRelatif] ?? null
  }

  /** Note l'empreinte confirmée par une publication du connecteur. */
  noterEmpreintePubliee(
    cheminRelatif: string,
    empreinte: EmpreinteLectureDistante,
  ): void {
    const manifeste = this.lireManifeste()
    manifeste.empreintes[cheminRelatif] = empreinte
    this.ecrireManifeste(manifeste)
  }

  /** Chemin local du miroir pour un chemin relatif du corpus.
   *  C'est là que `CorpusStore` sera pointé (lecture ; écriture sous verrou). */
  cheminLocal(cheminRelatif: string): string {
    return join(this.dirLocal, cheminRelatif)
  }

  /** Navigation du sélecteur de fichiers : entrées ENFANTS d'un dossier,
   *  dossiers d'abord puis fichiers, tri alphabétique.
   *  Le garde anti-traversal est le même que pour les désignations — on ne
   *  liste jamais au-dessus de la racine du corpus. */
  async listerDossier(
    dossierRelatif: string,
  ): Promise<{ nom: string; dossier: boolean; taille?: number }[]> {
    if (!this.cheminSurEstSain(dossierRelatif) && dossierRelatif !== '') {
      throw new Error(`Chemin de navigation distant invalide : ${dossierRelatif}.`)
    }
    const lecture = await this.ouvrirLecture()
    const entrees = await lecture.inventorier(dossierRelatif)
    return entrees
      .map((e) => ({ nom: e.chemin.split('/').pop() ?? e.chemin, dossier: e.dossier, taille: e.taille }))
      .sort((a, b) =>
        a.dossier !== b.dossier ? (a.dossier ? -1 : 1) : a.nom < b.nom ? -1 : 1,
      )
  }

  private memeEmpreinte(
    gauche: EmpreinteLectureDistante | undefined,
    droite: EmpreinteLectureDistante,
  ): boolean {
    return gauche?.type === droite.type && gauche.valeur === droite.valeur
  }

  private raisonErreurTransfert(erreur: unknown): string {
    if (erreur && typeof erreur === 'object' && 'statut' in erreur) {
      const statut = (erreur as { statut?: unknown }).statut
      if (typeof statut === 'number') return String(statut)
    }
    return erreur instanceof Error ? 'réseau' : 'erreur'
  }

  /** Téléverse un fichier par le connecteur de la destination.
   *  Un fichier local envoyé avec succès est aussi placé dans le miroir :
   *  ce poste lit aussitôt la copie du serveur, sans la retélécharger. */
  async televerserFichier(
    cheminCible: string,
    contenu: Uint8Array | string,
    contentType?: string,
    surProgression?: SurProgressionFichier,
  ): Promise<ResultatTeleversement> {
    if (!this.transfert) return { ok: false, raison: 'indisponible' }
    const resultat = await this.transfert.televerserFichier(
      cheminCible,
      contenu,
      contentType,
      surProgression,
    )
    if (resultat.ok && typeof contenu === 'string') await this.installerCopieTeleversee(cheminCible, contenu)
    return resultat
  }

  /** Copie le fichier envoyé à son emplacement dans le miroir et note l'empreinte du serveur.
   *  Un échec ici n'annule pas l'envoi : le prochain tirage téléchargera le fichier. */
  private async installerCopieTeleversee(cheminCible: string, sourceLocale: string): Promise<void> {
    if (!this.cheminSurEstSain(cheminCible)) return
    const destination = join(this.dirLocal, cheminCible)
    const temporaire = `${destination}.${randomUUID()}.tmp`
    try {
      mkdirSync(dirname(destination), { recursive: true })
      copyFileSync(sourceLocale, temporaire)
      renameSync(temporaire, destination)
      synchroniserDossier(dirname(destination))
    } catch (e) {
      rmSync(temporaire, { force: true })
      console.warn('[miroir] copie locale du fichier envoyé impossible :', e)
      return
    }
    try {
      const entree = await this.entreeDistanteFichier(await this.ouvrirLecture(), cheminCible)
      if (entree?.empreinte) this.noterEmpreintePubliee(cheminCible, entree.empreinte)
    } catch (e) {
      console.warn('[miroir] empreinte du fichier envoyé non lue :', e)
    }
  }
}
