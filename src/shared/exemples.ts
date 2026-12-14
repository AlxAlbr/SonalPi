import type { MarqueurDemo, MarqueurExemple, ParcoursId } from './format'

export type ExempleId = 'synth' | 'synth-annote'
export type UsageExemple = 'apprentissage' | 'libre'
export type DossierFichiersExercice = 'audio' | 'transcriptions' | 'documents'

export const EXEMPLES_PAR_PARCOURS: Record<ParcoursId, ExempleId> = {
  preparation: 'synth', traitement: 'synth', analyse: 'synth-annote', organisation: 'synth-annote',
}

export const EXEMPLES = [
  { id: 'synth' as const, titre: 'Entretiens déjà importés', resume: 'Quatre entretiens transcrits et leurs audios, sans codage thématique initial.' },
  { id: 'synth-annote' as const, titre: 'Corpus annoté', resume: 'Le même terrain avec ses thèmes, ses extraits codés et ses variables, pour essayer les outils d’analyse.' },
]
export const CLEFS_SOURCES = ['1Coordinatrice', '2RetraiteAnticipee', '3Cuisinier', '4Etudiants'] as const

/** Un corpus téléchargeable : un par parcours pas à pas et un par exploration libre. */
export type PaquetExempleId = ParcoursId | ExempleId

/** Adresse des archives téléchargeables, à compléter par le nom de fichier. */
export const ADRESSE_EXEMPLES = 'https://github.com/AlxAlbr/SonalPi/releases/download/exemples-v1/'

/** Nom de l'archive ZIP de chaque corpus téléchargeable. */
export const FICHIERS_PAQUETS: Record<PaquetExempleId, string> = {
  preparation: 'Sonal-parcours-preparer-et-suivre.zip',
  traitement: 'Sonal-parcours-importer-et-traiter.zip',
  analyse: 'Sonal-parcours-analyser-et-interpreter.zip',
  organisation: 'Sonal-parcours-organiser-et-exporter.zip',
  synth: 'Sonal-exemple-entretiens-importes.zip',
  'synth-annote': 'Sonal-exemple-corpus-annote.zip',
}

/** Nom affiché de chaque corpus téléchargeable. */
export const TITRES_PAQUETS: Record<PaquetExempleId, string> = {
  preparation: 'Préparer et suivre',
  traitement: 'Importer et traiter',
  analyse: 'Analyser et interpréter',
  organisation: 'Organiser et exporter',
  synth: 'Entretiens déjà importés',
  'synth-annote': 'Corpus annoté',
}

export function adressePaquet(id: PaquetExempleId): string {
  return `${ADRESSE_EXEMPLES}${FICHIERS_PAQUETS[id]}`
}

/** Marqueur attendu dans le corpus téléchargé de ce paquet. */
export function marqueurPaquet(id: PaquetExempleId): MarqueurExemple {
  return id === 'synth' || id === 'synth-annote'
    ? { version: 1, contenu: id }
    : { version: 1, contenu: EXEMPLES_PAR_PARCOURS[id], parcours: id }
}

export function estPaquetExemple(id: unknown): id is PaquetExempleId {
  return typeof id === 'string' && Object.hasOwn(FICHIERS_PAQUETS, id)
}

/** Relit le marqueur d'un corpus téléchargé et renvoie son paquet, ou null s'il n'est pas reconnu. */
export function paquetDuMarqueur(marqueur: unknown): PaquetExempleId | null {
  if (!marqueur || typeof marqueur !== 'object' || Array.isArray(marqueur)) return null
  const { version, contenu, parcours } = marqueur as Record<string, unknown>
  if (version !== 1 || (contenu !== 'synth' && contenu !== 'synth-annote')) return null
  if (parcours === undefined) return contenu
  if (typeof parcours !== 'string' || !Object.hasOwn(EXEMPLES_PAR_PARCOURS, parcours)) return null
  return EXEMPLES_PAR_PARCOURS[parcours as ParcoursId] === contenu ? parcours as ParcoursId : null
}

export interface TravailExemple {
  id: string
  dir: string
  nom: string
  exemple: ExempleId
  usage: UsageExemple
  parcoursApprentissage?: ParcoursId
}
export interface MemoireExemples {
  travaux: TravailExemple[]
  apprentissages: Partial<Record<ParcoursId, string>>
  libres: Partial<Record<ExempleId, string>>
}
export interface ResumeTravailExemple extends TravailExemple {
  etat: 'pret' | 'absent' | 'illisible'
  marqueur?: MarqueurDemo
}
export interface EtatExemples {
  travaux: ResumeTravailExemple[]
  apprentissages: Partial<Record<ParcoursId, string>>
  libres: Partial<Record<ExempleId, string>>
}

/** Vérifie l'identité d'un exemple sans se fier au nom du dossier. */
export function identiteExemple(marqueur: MarqueurDemo | undefined): { exemple: ExempleId; usage: UsageExemple } | null {
  if (!marqueur || typeof marqueur.id !== 'string' || !marqueur.id
    || typeof marqueur.racineSources !== 'string') return null
  if (!marqueur.parcours || typeof marqueur.parcours !== 'object' || Array.isArray(marqueur.parcours)
    || Object.values(marqueur.parcours).some((p) => !p || !Array.isArray(p.validees))) return null
  if (marqueur.usage === 'apprentissage' && (!marqueur.parcoursApprentissage
    || marqueur.exemple !== EXEMPLES_PAR_PARCOURS[marqueur.parcoursApprentissage])) return null
  if ((marqueur.exemple === 'synth' || marqueur.exemple === 'synth-annote')
    && (marqueur.usage === 'apprentissage' || marqueur.usage === 'libre')) {
    return { exemple: marqueur.exemple, usage: marqueur.usage }
  }
  return null
}
