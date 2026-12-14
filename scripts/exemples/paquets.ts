/**
 *  Construction des corpus exemples téléchargeables.
 *  Chaque paquet est un dossier autonome, avec son corpus et ses fichiers d'exercice.
 *  Les audios y sont référencés relativement au corpus,
 *  pour rester lisibles quel que soit l'endroit où l'archive est décompressée.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import JSZip from 'jszip'
import { Window } from 'happy-dom'
import { CorpusStore } from '../../src/main/corpusStore'
import { importerFichier } from '../../src/renderer/formatSonal/sas'
import { NOM_FICHIER_CORPUS } from '../../src/shared/fichiersCorpus'
import type { CorpusFichier } from '../../src/shared/format'
import { CLEFS_SOURCES, FICHIERS_PAQUETS, TITRES_PAQUETS, marqueurPaquet, type PaquetExempleId } from '../../src/shared/exemples'
import { preparerModeleExempleNatif } from './modeleExempleNatif'

export const PAQUETS: PaquetExempleId[] = ['preparation', 'traitement', 'analyse', 'organisation', 'synth', 'synth-annote']

/** Dossiers créés par l'application pendant le travail, sans place dans un paquet. */
const EXCLUS = new Set(['verrous', 'presence', 'sessions', 'sonde', '.manifeste.json', 'audio-locaux.json'])

function lireJson<T>(chemin: string): T {
  return JSON.parse(readFileSync(chemin, 'utf8')) as T
}

/** Copie les transcriptions, les audios et le guide d'entretien à côté du corpus. */
function copierSources(ressources: string, destination: string, dossiers: string[]): void {
  for (const dossier of dossiers) {
    cpSync(join(ressources, 'CorpusSynth', dossier), join(destination, dossier), { recursive: true })
  }
}

/** Construit le corpus d'un paquet dans un dossier vide ou absent. */
export function construirePaquet(id: PaquetExempleId, destination: string, ressources: string): void {
  if (existsSync(destination) && readdirSync(destination).length) {
    throw new Error(`Le dossier ${destination} doit être vide.`)
  }
  mkdirSync(destination, { recursive: true })
  const marqueur = marqueurPaquet(id)
  if (marqueur.contenu === 'synth-annote') {
    const modele = preparerModeleExempleNatif(ressources)
    for (const element of [NOM_FICHIER_CORPUS, 'entretiens', 'png']) {
      cpSync(join(ressources, 'CorpusSynthAnnot', element), join(destination, element), { recursive: true })
    }
    for (const entretienId of Object.keys(modele.corpus.membership)) {
      const chemin = join(destination, 'entretiens', `${entretienId}.json`)
      const entretien = lireJson<{ meta: { audioRef: string | null } }>(chemin)
      const fichier = entretien.meta.audioRef?.replace(/\\/g, '/').split('/').at(-1)
      if (!fichier || !CLEFS_SOURCES.some((cle) => `${cle}.mp3` === fichier)) {
        throw new Error(`L'audio de l'entretien ${entretienId} est introuvable.`)
      }
      entretien.meta.audioRef = `audio/${fichier}`
      writeFileSync(chemin, JSON.stringify(entretien, null, 2))
    }
    copierSources(ressources, destination, ['audio'])
  } else {
    copierSources(ressources, destination, id === 'synth' ? ['audio'] : ['audio', 'srt', 'docs'])
  }
  const store = new CorpusStore(destination)
  store.ouvrir()
  store.poserNom(TITRES_PAQUETS[id])
  if (id === 'traitement') store.ajouterVariable('Ville', 'participation')
  if (id === 'synth') {
    const { DOMParser } = new Window()
    for (const cle of CLEFS_SOURCES) {
      const contenu = readFileSync(join(ressources, 'CorpusSynth', 'srt', `${cle}.srt`), 'utf8')
      const resultat = importerFichier(`${cle}.srt`, contenu, (html) => new DOMParser().parseFromString(html, 'text/html') as unknown as Document)
      store.importerEntretien(cle,
        { ...resultat.payload, meta: { ...resultat.payload.meta, audioRef: `audio/${cle}.mp3` } },
        resultat.codebook, resultat.variables)
    }
  }
  const chemin = join(destination, NOM_FICHIER_CORPUS)
  const corpus = lireJson<CorpusFichier>(chemin)
  delete corpus.demo
  corpus.exemple = marqueur
  writeFileSync(chemin, JSON.stringify(corpus, null, 2))
}

/** Archive un paquet ; le ZIP contient un dossier portant le nom de l'archive. */
export async function archiverPaquet(dossier: string, archive: string): Promise<void> {
  const zip = new JSZip()
  const racine = basename(archive, '.zip')
  const visiter = (courant: string): void => {
    for (const entree of readdirSync(courant, { withFileTypes: true })) {
      if (EXCLUS.has(entree.name) || entree.name.endsWith('.tmp')) continue
      const absolu = join(courant, entree.name)
      if (entree.isDirectory()) visiter(absolu)
      else if (entree.isFile()) zip.file(`${racine}/${relative(dossier, absolu).split(sep).join('/')}`, readFileSync(absolu))
    }
  }
  visiter(dossier)
  writeFileSync(archive, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}

/** Construit et archive tous les paquets dans le dossier de sortie. */
export async function construireTousLesPaquets(sortie: string, ressources: string): Promise<string[]> {
  const archives: string[] = []
  for (const id of PAQUETS) {
    const archive = join(sortie, FICHIERS_PAQUETS[id])
    const dossier = join(sortie, basename(archive, '.zip'))
    construirePaquet(id, dossier, ressources)
    await archiverPaquet(dossier, archive)
    archives.push(archive)
  }
  return archives
}
