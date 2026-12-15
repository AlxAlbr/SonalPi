import type { MarqueurDemo, MarqueurExemple, ParcoursId } from './format'

export type ExempleId = 'synth' | 'synth-annote'
export type UsageExemple = 'apprentissage' | 'libre'
export type DossierFichiersExercice = 'audio' | 'transcriptions' | 'documents'

export const EXEMPLES_PAR_PARCOURS: Record<ParcoursId, ExempleId> = {
  preparation: 'synth', traitement: 'synth', analyse: 'synth-annote', organisation: 'synth-annote',
}

/** Exemple à télécharger avant un parcours ; null pour un parcours sans entretien. */
export function exempleRequis(parcours: ParcoursId): ExempleId | null {
  return parcours === 'preparation' ? null : EXEMPLES_PAR_PARCOURS[parcours]
}

export const EXEMPLES = [
  { id: 'synth' as const, objectif: 'Pour essayer le codage', titre: 'Entretiens à coder', resume: 'Quatre entretiens transcrits, avec leurs audios.' },
  { id: 'synth-annote' as const, objectif: 'Pour essayer l’analyse', titre: 'Entretiens déjà codés', resume: 'Quatre entretiens avec leurs thèmes, leurs passages codés et leurs variables.' },
]
export const CLEFS_SOURCES = ['1Coordinatrice', '2RetraiteAnticipee', '3Cuisinier', '4Etudiants'] as const

/** Adresse des archives téléchargeables, à compléter par le nom de fichier. */
export const ADRESSE_EXEMPLES = 'https://github.com/AlxAlbr/SonalPi/releases/download/exemples-v1/'

/** Nom de l'archive ZIP de chaque exemple téléchargeable. */
export const FICHIERS_PAQUETS: Record<ExempleId, string> = {
  synth: 'Sonal-exemple-entretiens-importes.zip',
  'synth-annote': 'Sonal-exemple-corpus-annote.zip',
}

/** Nom affiché de chaque exemple. */
export const TITRES_PAQUETS: Record<ExempleId, string> = {
  synth: 'Entretiens à coder',
  'synth-annote': 'Entretiens déjà codés',
}

/** Nom affiché de chaque parcours, repris comme nom de son corpus. */
export const TITRES_PARCOURS: Record<ParcoursId, string> = {
  preparation: 'Préparer et suivre',
  traitement: 'Importer et traiter',
  analyse: 'Analyser et interpréter',
  organisation: 'Organiser et exporter',
}

export function adressePaquet(id: ExempleId): string {
  return `${ADRESSE_EXEMPLES}${FICHIERS_PAQUETS[id]}`
}

/** Marqueur écrit dans le corpus téléchargé de cet exemple. */
export function marqueurPaquet(id: ExempleId): MarqueurExemple {
  return { version: 1, contenu: id }
}

export function estPaquetExemple(id: unknown): id is ExempleId {
  return typeof id === 'string' && Object.hasOwn(FICHIERS_PAQUETS, id)
}

export function estParcours(id: unknown): id is ParcoursId {
  return typeof id === 'string' && Object.hasOwn(EXEMPLES_PAR_PARCOURS, id)
}

/** Relit le marqueur d'un corpus téléchargé et renvoie son exemple, ou null s'il n'est pas reconnu. */
export function paquetDuMarqueur(marqueur: unknown): ExempleId | null {
  if (!marqueur || typeof marqueur !== 'object' || Array.isArray(marqueur)) return null
  const { version, contenu } = marqueur as Record<string, unknown>
  return version === 1 && (contenu === 'synth' || contenu === 'synth-annote') ? contenu : null
}

/** Copie d'exploration servant de point de départ aux parcours de cet exemple :
 *  la dernière utilisée si elle est disponible, sinon la plus récente. */
export function copieSource(etat: Pick<EtatExemples, 'travaux' | 'libres'>, exemple: ExempleId): ResumeTravailExemple | undefined {
  const pretes = etat.travaux.filter((t) => t.usage === 'libre' && t.exemple === exemple && t.etat === 'pret')
  return pretes.find((t) => t.id === etat.libres[exemple]) ?? pretes.at(-1)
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
  /** Dossiers proposés pour la démo de chaque parcours. */
  emplacementsApprentissage: Record<ParcoursId, string>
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
