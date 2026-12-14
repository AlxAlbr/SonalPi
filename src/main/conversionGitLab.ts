/**
 *  Conversion d'un corpus local vers un projet GitLab vierge.
 *
 *  Les entretiens puis le corpus sont publiés par commits, `corpus.crp` en dernier :
 *  tant qu'il manque, le projet ne contient pas de corpus.
 *  Les audios sont copiés dans un dossier Nextcloud, qui devient le dossier des médias du corpus.
 *  Les documents du projet ne sont pas copiés : un corpus GitLab ne les gère pas encore.
 */

import type { ClientWebDAV } from './webdav/client'
import { ErreurGitLab, type ClientGitLab } from './gitlab/client'
import type { ActionCommitGitLab, DepotCommitsGitLab } from './gitlab/bailGitLab'
import { LecteurGitLab } from './gitlab/lecture'
import { fichiersDepot } from './gitlab/preparationMigration'
import { verifierBornesAnticipees } from './gitlab/publication'
import { NOM_FICHIER_CORPUS } from '../shared/fichiersCorpus'
import { estMedia } from '../shared/media'
import { validerCorpusV2 } from '../shared/ouvertureFichier'
import { validerEntretienNatif } from '../shared/natif/validation'
import { referenceMediaDistant, type EntretienFichier } from '../shared/format'
import type { BilanConversion } from '../shared/conversionCorpus'
import {
  NomsLibres,
  aUnAudio,
  bilanVide,
  compterDocuments,
  nomMedia,
  preparerCorpusCopie,
  titre,
  type SourceConversion,
} from './conversionCorpus'

/** Fichiers d'initialisation admis dans un projet vierge. */
const FICHIER_INITIAL = /^(?:(?:README|LICEN[CS]E|COPYING)(?:\.(?:md|markdown|txt|rst|adoc))?|\.gitignore|\.gitattributes)$/i

const MESSAGE_COMMIT = 'Sonal conversion du corpus'

/** Le projet contient déjà des données : rien n'a été envoyé. */
export class ErreurProjetNonVierge extends Error {
  constructor(readonly fichier: string) {
    super(`Ce projet GitLab contient déjà « ${fichier} ». Choisissez un projet vierge : seuls un README, une licence ou un .gitignore y sont admis.`)
    this.name = 'ErreurProjetNonVierge'
  }
}

/** Refuse un projet qui contient autre chose que ses fichiers d'initialisation. */
export async function verifierProjetVierge(client: ClientGitLab, branche: string): Promise<void> {
  let lecteur: LecteurGitLab
  try {
    lecteur = await LecteurGitLab.depuisBranche(client, branche)
  } catch (e) {
    // Un dépôt sans aucun commit n'a pas encore de branche : il est vierge.
    if (!(e instanceof ErreurGitLab && e.statut === 404)) throw e
    const { corps } = await client.lireJson<{ empty_repo?: boolean }>(client.cheminProjet(''))
    if (corps.empty_repo === true) return
    throw e
  }
  for (const chemin of await fichiersDepot(lecteur)) {
    if (!FICHIER_INITIAL.test(chemin)) throw new ErreurProjetNonVierge(chemin)
  }
}

/** Dossier Nextcloud qui reçoit les audios du corpus. */
export interface DossierMediasConversion {
  /** Client ouvert sur le dossier des médias du corpus. */
  client: ClientWebDAV
  /** Sous-dossier créé pour ce corpus, relatif au dossier des médias. */
  sousDossier: string
}

/** Fichiers créés pendant la conversion, à retirer si elle échoue. */
export interface TraceConversionGitLab {
  /** Fichiers du dépôt dont le commit a pu aboutir. */
  fichiers: string[]
  /** Audios déposés dans le dossier des médias. */
  medias: string[]
}

/** Répartit les créations en commits acceptés par GitLab, `corpus.crp` seul dans le dernier. */
export function repartirEnCommits(branche: string, fichiers: { chemin: string; contenu: string }[]): ActionCommitGitLab[][] {
  const lots: ActionCommitGitLab[][] = []
  let lot: ActionCommitGitLab[] = []
  for (const { chemin, contenu } of fichiers) {
    const action: ActionCommitGitLab = { action: 'create', file_path: chemin, content: contenu }
    // Un fichier trop volumineux pour un commit à lui seul refuse la conversion.
    verifierBornesAnticipees(branche, MESSAGE_COMMIT, [action])
    try {
      verifierBornesAnticipees(branche, MESSAGE_COMMIT, [...lot, action])
      lot.push(action)
    } catch {
      lots.push(lot)
      lot = [action]
    }
  }
  if (lot.length) lots.push(lot)
  return lots
}

/** Copie un corpus local dans un projet GitLab dont la vacuité a été vérifiée.
 *  `trace` reçoit au fil de l'eau ce qui a été créé, pour un nettoyage en cas d'échec. */
export async function copierVersGitLab(p: {
  source: SourceConversion
  depot: Pick<DepotCommitsGitLab, 'publierCommit'>
  branche: string
  medias: DossierMediasConversion | null
  /** Dossier local des documents du projet, pour les signaler comme non copiés. */
  dossierDocs: string | null
  nom: string
  trace: TraceConversionGitLab
  signaler?: (message: string) => void
}): Promise<BilanConversion> {
  const { source, medias } = p
  const bilan = bilanVide()
  const aEnvoyer = source.entretiens.filter(({ id }) => source.audios[id])
  if (aEnvoyer.length && !medias) {
    throw new Error('Ce corpus contient des audios : choisissez le dossier Nextcloud qui les recevra.')
  }

  const copies: { id: string; copie: EntretienFichier }[] = []
  const envoyes = new Map<string, string>()
  const noms = new NomsLibres()
  if (medias && aEnvoyer.length) {
    await medias.client.mkcol(medias.sousDossier)
    // Les fichiers déjà présents dans le sous-dossier ne sont jamais remplacés.
    for (const entree of await medias.client.propfind(medias.sousDossier)) noms.reserver(entree.chemin)
  }
  let rang = 0
  for (const { id, entretien } of source.entretiens) {
    const copie = structuredClone(entretien)
    copies.push({ id, copie })
    const audio = source.audios[id]
    if (!audio || !medias) {
      if (aUnAudio(entretien)) bilan.audiosNonCopies.push(titre(source, id))
      continue
    }
    rang += 1
    let chemin = envoyes.get(audio)
    if (!chemin) {
      const nom = nomMedia(audio)
      if (!estMedia(nom)) {
        bilan.audiosNonCopies.push(titre(source, id))
        continue
      }
      p.signaler?.(`Envoi des audios : ${rang} sur ${aEnvoyer.length}…`)
      chemin = `${medias.sousDossier}/${noms.reserver(nom)}`
      await medias.client.putFichier(chemin, audio, { ifNoneMatch: '*' })
      p.trace.medias.push(chemin)
      envoyes.set(audio, chemin)
      bilan.audios += 1
    }
    // Sur un corpus GitLab, une référence « webdav » désigne le dossier des médias.
    copie.meta.audioRef = null
    copie.meta.audioDistant = referenceMediaDistant(chemin, 'webdav')
  }

  if (p.dossierDocs) bilan.documentsNonCopies = compterDocuments(p.dossierDocs)

  const corpus = preparerCorpusCopie(source.corpus, p.nom)
  validerCorpusV2(corpus)
  const fichiers = copies.map(({ id, copie }) => {
    validerEntretienNatif(copie)
    bilan.entretiens += 1
    return { chemin: `entretiens/${id}.json`, contenu: JSON.stringify(copie, null, 2) }
  })
  const lots = [
    ...repartirEnCommits(p.branche, fichiers),
    ...repartirEnCommits(p.branche, [{ chemin: NOM_FICHIER_CORPUS, contenu: JSON.stringify(corpus, null, 2) }]),
  ]
  for (const [index, lot] of lots.entries()) {
    p.signaler?.(lots.length > 1 ? `Envoi sur GitLab : ${index + 1} sur ${lots.length}…` : 'Envoi sur GitLab…')
    // Une réponse perdue ne prouve pas l'échec : ces fichiers sont à vérifier lors d'un nettoyage.
    p.trace.fichiers.push(...lot.map((action) => action.file_path))
    await p.depot.publierCommit(p.branche, MESSAGE_COMMIT, lot)
  }
  return bilan
}

/** Retire ce qu'une conversion interrompue a créé, sans toucher au reste.
 *  Le nettoyage est fait au mieux : un fichier qui resterait est sans danger sans `corpus.crp`. */
export async function nettoyerConversionGitLab(p: {
  depot: Pick<DepotCommitsGitLab, 'publierCommit' | 'lireFichier'>
  branche: string
  medias: ClientWebDAV | null
  trace: TraceConversionGitLab
}): Promise<void> {
  const presents: { chemin: string; commitId: string }[] = []
  for (const chemin of p.trace.fichiers) {
    try {
      const fichier = await p.depot.lireFichier(chemin, p.branche)
      if (fichier) presents.push({ chemin, commitId: fichier.commitId })
    } catch {
      /* fichier non vérifiable : laissé en place */
    }
  }
  // `corpus.crp` d'abord : le projet cesse d'être un corpus avant que ses entretiens disparaissent.
  presents.sort((a, b) => Number(b.chemin === NOM_FICHIER_CORPUS) - Number(a.chemin === NOM_FICHIER_CORPUS))
  const commits = new Map(presents.map(({ chemin, commitId }) => [chemin, commitId]))
  try {
    for (const lot of repartirEnCommits(p.branche, presents.map(({ chemin }) => ({ chemin, contenu: '' })))) {
      // Un fichier modifié depuis la conversion fait échouer sa suppression : il est conservé.
      await p.depot.publierCommit(p.branche, `${MESSAGE_COMMIT} interrompue`, lot.map((action) => ({
        action: 'delete',
        file_path: action.file_path,
        last_commit_id: commits.get(action.file_path),
      })))
    }
  } catch {
    /* au mieux */
  }
  for (const chemin of p.trace.medias) {
    await p.medias?.supprimer(chemin).catch(() => undefined)
  }
}

