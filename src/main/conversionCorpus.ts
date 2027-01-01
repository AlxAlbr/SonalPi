/**
 *  Conversion d'un corpus entre le poste et Nextcloud.
 *
 *  Convertir, c'est créer une copie indépendante dans un nouveau dossier :
 *  le corpus d'origine n'est jamais modifié.
 *  La copie reprend le corpus, ses entretiens, leurs audios et les documents du projet.
 */

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, join } from 'node:path'
import type { CorpusStore } from './corpusStore'
import { ErreurHttp, type ClientWebDAV } from './webdav/client'
import { ErreurDejaCorpus } from './distant/publication'
import { ecrireFichierDurable } from './synchronisationDossier'
import { NOM_FICHIER_CORPUS } from '../shared/fichiersCorpus'
import { DOSSIER_DOCS_PROJET, estListable, estNomSain } from '../shared/docsCadre'
import { estMedia } from '../shared/media'
import { validerCorpusV2 } from '../shared/ouvertureFichier'
import { validerEntretienNatif } from '../shared/natif/validation'
import { referenceMediaDistant, type CorpusFichier, type EntretienFichier, type ReferenceMediaDistant } from '../shared/format'
import type { BilanConversion } from '../shared/conversionCorpus'

/** Dossier des audios dans un corpus distant, comme pour un audio importé. */
const DOSSIER_MEDIAS = 'medias'

/** Le dossier du nouveau corpus existe déjà : rien n'a été créé. */
export class ErreurDossierExistant extends Error {
  constructor(readonly dossier: string) {
    super(`Un dossier « ${dossier} » existe déjà à cet emplacement.`)
    this.name = 'ErreurDossierExistant'
  }
}

/** Ce qui est copié, lu une seule fois avant toute écriture. */
export interface SourceConversion {
  corpus: CorpusFichier
  entretiens: { id: string; entretien: EntretienFichier }[]
  /** Fichier audio de chaque entretien présent sur ce poste. */
  audios: Record<string, string>
}

/** Lit le corpus ouvert et vérifie qu'il peut être copié tel quel. */
export function lireSourceConversion(store: CorpusStore, dir: string): SourceConversion {
  const corpus = JSON.parse(readFileSync(join(dir, NOM_FICHIER_CORPUS), 'utf8')) as CorpusFichier
  validerCorpusV2(corpus)
  if (corpus.dissociationAnon || corpus.suppressionAnon || corpus.retraitVarianteAnon) {
    throw new Error('Une opération sur les pseudonymes n’est pas terminée. Terminez-la avant de convertir le corpus.')
  }
  const entretiens: SourceConversion['entretiens'] = []
  const illisibles: string[] = []
  for (const [id, ref] of Object.entries(corpus.membership)) {
    const lecture = store.lireEntretien(id)
    if (lecture.ok) entretiens.push({ id, entretien: lecture.data })
    else illisibles.push(`« ${ref.titre} »`)
  }
  if (illisibles.length) {
    throw new Error(`Ces entretiens ne peuvent pas être lus : ${illisibles.join(', ')}. Le corpus n’a pas été converti.`)
  }
  const audios: Record<string, string> = {}
  for (const [id, { audio }] of Object.entries(store.audios())) {
    if (audio && estFichier(audio)) audios[id] = audio
  }
  return { corpus, entretiens, audios }
}

/** Corpus de la copie : même contenu, sous le nouveau nom.
 *  Le suivi d'un corpus exemple reste attaché à l'original. */
export function preparerCorpusCopie(corpus: CorpusFichier, nom: string): CorpusFichier {
  const copie = structuredClone(corpus)
  copie.nom = nom.trim()
  delete copie.demo
  return copie
}

function estFichier(chemin: string): boolean {
  try {
    return statSync(chemin).isFile()
  } catch {
    return false
  }
}

/** Nom de fichier utilisable dans un chemin de média partagé. */
export function nomMedia(source: string): string {
  const nom = basename(source).replace(/[\\/:*?"<>|#%\u0000-\u001f\u007f]/g, '_').trim()
  return nom.startsWith('.') ? `_${nom}` : nom
}

/** Attribue des noms distincts, sans tenir compte de la casse. */
export class NomsLibres {
  private readonly pris = new Set<string>()

  reserver(nom: string): string {
    const extension = extname(nom)
    const base = nom.slice(0, nom.length - extension.length)
    let candidat = nom
    for (let suffixe = 2; this.pris.has(candidat.toLowerCase()); suffixe++) {
      candidat = `${base}-${suffixe}${extension}`
    }
    this.pris.add(candidat.toLowerCase())
    return candidat
  }
}

export function bilanVide(): BilanConversion {
  return { entretiens: 0, audios: 0, audiosNonCopies: [], documents: 0, documentsNonCopies: 0 }
}

/** Titre d'un entretien pour le bilan. */
export function titre(source: SourceConversion, id: string): string {
  return source.corpus.membership[id]?.titre ?? id
}

/** Un entretien fait-il référence à un audio, sur ce poste ou sur le serveur ? */
export function aUnAudio(entretien: EntretienFichier): boolean {
  return !!entretien.meta.audioRef || !!entretien.meta.audioDistant
}

/* ── Du poste vers Nextcloud ─────────────────────────────────────────────── */

/** Copie un corpus dans un dossier Nextcloud déjà créé et vide.
 *  `corpus.crp` est envoyé en dernier : tant qu'il manque, le dossier n'est pas un corpus.
 *  Aucun fichier existant n'est remplacé. */
export async function copierVersNextcloud(p: {
  source: SourceConversion
  /** Dossier local des documents du projet, s'il existe. */
  dossierDocs: string | null
  client: ClientWebDAV
  nom: string
  signaler?: (message: string) => void
}): Promise<BilanConversion> {
  const { source, client } = p
  const bilan = bilanVide()
  for (const dossier of ['entretiens', 'verrous', 'corbeille', DOSSIER_DOCS_PROJET]) {
    await client.mkcol(dossier)
  }

  // Un même fichier audio partagé par plusieurs entretiens n'est envoyé qu'une fois.
  const envoyes = new Map<string, string>()
  const noms = new NomsLibres()
  const aEnvoyer = source.entretiens.filter(({ id }) => source.audios[id])
  const copies = new Map<string, EntretienFichier>()
  let rang = 0
  for (const { id, entretien } of source.entretiens) {
    const copie = structuredClone(entretien)
    copies.set(id, copie)
    const audio = source.audios[id]
    if (!audio) {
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
      if (envoyes.size === 0) await client.mkcol(DOSSIER_MEDIAS)
      p.signaler?.(`Envoi des audios : ${rang} sur ${aEnvoyer.length}…`)
      chemin = `${DOSSIER_MEDIAS}/${noms.reserver(nom)}`
      await client.putFichier(chemin, audio, { ifNoneMatch: '*' })
      envoyes.set(audio, chemin)
      bilan.audios += 1
    }
    // Le chemin de l'audio sur ce poste n'est pas publié : seul le fichier du serveur fait foi.
    copie.meta.audioRef = null
    copie.meta.audioDistant = referenceMediaDistant(chemin, 'webdav', statSync(audio).size)
  }

  if (p.dossierDocs && estDossierReel(p.dossierDocs)) {
    p.signaler?.('Envoi des documents du projet…')
    bilan.documents = await envoyerDocuments(client, p.dossierDocs, DOSSIER_DOCS_PROJET)
  }

  p.signaler?.('Envoi des entretiens…')
  for (const [id, copie] of copies) {
    validerEntretienNatif(copie)
    await client.putTexte(`entretiens/${id}.json`, JSON.stringify(copie, null, 2), { ifNoneMatch: '*' })
    bilan.entretiens += 1
  }

  const corpus = preparerCorpusCopie(source.corpus, p.nom)
  validerCorpusV2(corpus)
  try {
    await client.putTexte(NOM_FICHIER_CORPUS, JSON.stringify(corpus, null, 2), { ifNoneMatch: '*' })
  } catch (e) {
    if (e instanceof ErreurHttp && e.statut === 412) throw new ErreurDejaCorpus()
    throw e
  }
  return bilan
}

function estDossierReel(chemin: string): boolean {
  try {
    const st = lstatSync(chemin)
    return st.isDirectory() && !st.isSymbolicLink()
  } catch {
    return false
  }
}

/** Nombre de documents d'un dossier local et de ses sous-dossiers, comptés comme à l'envoi. */
export function compterDocuments(local: string): number {
  if (!estDossierReel(local)) return 0
  let total = 0
  for (const entree of readdirSync(local, { withFileTypes: true })) {
    if (entree.isSymbolicLink()) continue
    if (entree.isDirectory() && estNomSain(entree.name) && !entree.name.startsWith('.')) {
      total += compterDocuments(join(local, entree.name))
    } else if (entree.isFile() && estListable(entree.name)) {
      total += 1
    }
  }
  return total
}

/** Envoie un dossier de documents et ses sous-dossiers ; renvoie le nombre de fichiers. */
async function envoyerDocuments(client: ClientWebDAV, local: string, distant: string): Promise<number> {
  let total = 0
  for (const entree of readdirSync(local, { withFileTypes: true })) {
    if (entree.isSymbolicLink()) continue
    const chemin = `${distant}/${entree.name}`
    if (entree.isDirectory() && estNomSain(entree.name) && !entree.name.startsWith('.')) {
      await client.mkcol(chemin)
      total += await envoyerDocuments(client, join(local, entree.name), chemin)
    } else if (entree.isFile() && estListable(entree.name)) {
      await client.putFichier(chemin, join(local, entree.name), { ifNoneMatch: '*' })
      total += 1
    }
  }
  return total
}

/* ── D'un corpus distant vers le poste ───────────────────────────────────── */

/** Accès au corpus d'origine sur le serveur, pour ce qui n'est pas déjà sur le poste. */
export interface AccesCorpusDistant {
  /** Télécharge l'audio désigné par un entretien ; échoue s'il est inaccessible. */
  telechargerAudio?: (reference: ReferenceMediaDistant, destination: string) => Promise<void>
  /** Dossier Nextcloud du corpus, dont on copie les documents du projet. */
  documents?: ClientWebDAV
}

/** Copie un corpus distant dans un nouveau dossier du poste.
 *  La copie est préparée à côté de la destination, puis renommée d'un coup :
 *  en cas d'échec, aucun dossier incomplet ne reste à l'emplacement choisi. */
export async function copierVersLocal(p: {
  source: SourceConversion
  acces: AccesCorpusDistant
  dirCible: string
  nom: string
  signaler?: (message: string) => void
}): Promise<BilanConversion> {
  const { source, acces, dirCible } = p
  if (existsSync(dirCible)) throw new ErreurDossierExistant(basename(dirCible))
  const temporaire = join(dirname(dirCible), `.${basename(dirCible)}.copie-${randomUUID().slice(0, 8)}`)
  const bilan = bilanVide()
  try {
    mkdirSync(join(temporaire, 'entretiens'), { recursive: true })

    const copies = new Map<string, string>()
    const noms = new NomsLibres()
    const avecAudio = source.entretiens.filter(({ id, entretien }) => source.audios[id] || entretien.meta.audioDistant)
    let rang = 0
    for (const { id, entretien } of source.entretiens) {
      const copie = structuredClone(entretien)
      const designation = copie.meta.audioDistant
      // La référence au serveur n'a pas de sens dans un corpus local.
      delete copie.meta.audioDistant
      const audio = source.audios[id]
      const cle = audio ?? (designation ? `${designation.fournisseur ?? ''}:${designation.chemin}` : null)
      if (cle) {
        rang += 1
        p.signaler?.(`Copie des audios : ${rang} sur ${avecAudio.length}…`)
        let nom = copies.get(cle)
        if (!nom) {
          const candidat = noms.reserver(nomMedia(audio ?? designation!.chemin))
          if (await copierAudio(audio, designation, acces, join(temporaire, DOSSIER_MEDIAS, candidat))) {
            nom = candidat
            copies.set(cle, nom)
            bilan.audios += 1
          }
        }
        if (nom) copie.meta.audioRef = join(dirCible, DOSSIER_MEDIAS, nom)
        else bilan.audiosNonCopies.push(titre(source, id))
      } else if (aUnAudio(entretien)) {
        bilan.audiosNonCopies.push(titre(source, id))
      }
      validerEntretienNatif(copie)
      ecrireFichierDurable(join(temporaire, 'entretiens', `${id}.json`), JSON.stringify(copie, null, 2))
      bilan.entretiens += 1
    }

    if (acces.documents) {
      p.signaler?.('Copie des documents du projet…')
      bilan.documents = await recevoirDocuments(acces.documents, DOSSIER_DOCS_PROJET, join(temporaire, DOSSIER_DOCS_PROJET))
    }

    const corpus = preparerCorpusCopie(source.corpus, p.nom)
    validerCorpusV2(corpus)
    ecrireFichierDurable(join(temporaire, NOM_FICHIER_CORPUS), JSON.stringify(corpus, null, 2))

    if (existsSync(dirCible)) throw new ErreurDossierExistant(basename(dirCible))
    renameSync(temporaire, dirCible)
    return bilan
  } catch (e) {
    rmSync(temporaire, { recursive: true, force: true })
    throw e
  }
}

/** Copie l'audio présent sur le poste, sinon le télécharge depuis le serveur.
 *  Un échec n'interrompt pas la conversion : l'audio pourra être associé plus tard. */
async function copierAudio(
  local: string | undefined,
  designation: ReferenceMediaDistant | undefined,
  acces: AccesCorpusDistant,
  destination: string,
): Promise<boolean> {
  try {
    mkdirSync(dirname(destination), { recursive: true })
    if (local) await copyFile(local, destination)
    else if (designation && acces.telechargerAudio) await acces.telechargerAudio(designation, destination)
    else return false
    return true
  } catch {
    rmSync(destination, { force: true })
    return false
  }
}

/** Télécharge les documents du projet et leurs sous-dossiers ; renvoie le nombre de fichiers.
 *  Un dossier absent du serveur ne contient simplement aucun document. */
async function recevoirDocuments(client: ClientWebDAV, distant: string, local: string): Promise<number> {
  let entrees
  try {
    entrees = await client.propfind(distant)
  } catch (e) {
    if (e instanceof ErreurHttp && e.statut === 404) return 0
    throw e
  }
  let total = 0
  for (const entree of entrees) {
    const nom = entree.chemin
    if (nom.includes('/')) continue
    if (entree.dossier && estNomSain(nom) && !nom.startsWith('.')) {
      total += await recevoirDocuments(client, `${distant}/${nom}`, join(local, nom))
    } else if (!entree.dossier && estListable(nom)) {
      mkdirSync(local, { recursive: true })
      await client.getBinaireFichier(`${distant}/${nom}`, join(local, nom))
      total += 1
    }
  }
  return total
}

/** Le dossier `nom` existe-t-il déjà dans le dossier distant lu par ce client ? */
export async function dossierDistantExiste(clientParent: ClientWebDAV, nom: string): Promise<boolean> {
  const cible = nom.toLowerCase()
  return (await clientParent.propfind('')).some((entree) => entree.chemin.toLowerCase() === cible)
}
