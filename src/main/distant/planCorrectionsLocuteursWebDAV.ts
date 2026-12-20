import type { EntretienFichier } from '../../shared/format'
import type { JournalCorrectionLocuteursWebDAV as Journal } from './journalCorrectionsLocuteursWebDAV'

/** Un entretien inchangé ne sera jamais publié. Seuls ses liens peuvent empêcher un retrait. */
export interface TemoinLocuteurs {
  id: string
  references: string[]
}

export interface PlanLocuteurs extends Pick<Journal,
  'operationId' | 'destination' | 'commande' | 'locuteurId' | 'sessionLocale' | 'corpusAvant' | 'corpusApres'> {
  sources: { id: string; avant: string; apres?: string }[]
  temoins: TemoinLocuteurs[]
  etapes: string[]
  corpusIntermediaire?: string
}

export type ProgressionLocuteurs = Pick<Journal,
  'position' | 'envoi' | 'neutralisation' | 'verrouCorpus' | 'termine' | 'abandonne'> & { retours: number[] }

export function referencesLocuteurs(data: EntretienFichier): string[] {
  const ids = new Set<string>()
  for (const p of data.participations) {
    if (p.locuteurRef) ids.add(p.locuteurRef)
    for (const refus of p.rapprochementsRefuses ?? []) if (refus.type === 'locuteur') ids.add(refus.locuteurId)
  }
  return [...ids]
}

/** Le retrait d’alias doit pouvoir recalculer la transformation à partir de toutes les sources. */
export function construirePlanLocuteurs(j: Journal): PlanLocuteurs {
  const { operationId, destination, commande, locuteurId, sessionLocale, corpusAvant, corpusApres } = j
  const sources: PlanLocuteurs['sources'] = [], temoins: TemoinLocuteurs[] = []
  for (const { id, avant, apres } of j.sources) {
    if (avant !== apres) sources.push({ id, avant, apres })
    else if (commande.type === 'retirerAlias' || id === sessionLocale?.entretienId) sources.push({ id, avant })
    else temoins.push({ id, references: referencesLocuteurs(JSON.parse(avant)) })
  }
  const corpus = j.etapes.filter(e => e.chemin === 'corpus.crp')
  const corpusIntermediaire = corpus.length === 2 ? corpus[0].apres : undefined
  const plan = { operationId, destination, commande, locuteurId, sessionLocale, corpusAvant, corpusApres,
    sources, temoins, etapes: j.etapes.map(e => e.chemin), corpusIntermediaire }
  // Refuser une conversion qui ne permettrait pas de reproduire chaque envoi à l’identique.
  const relu = restaurerPlanLocuteurs(plan, progressionLocuteurs(j))
  if (relu.etapes.some((e, i) => e.avant !== j.etapes[i].avant || e.apres !== j.etapes[i].apres)) {
    throw new Error('Les étapes de cette correction ne peuvent pas être conservées en sécurité.')
  }
  return plan
}

export function progressionLocuteurs(j: Journal): ProgressionLocuteurs {
  const { position, envoi, neutralisation, verrouCorpus, termine, abandonne } = j
  return { position, envoi, neutralisation, verrouCorpus, termine, abandonne, retours: j.etapes.map(e => e.retoursReprise ?? 0) }
}

/** Reconstitue les étapes avec les octets d’origine, sans jamais sérialiser à nouveau un candidat. */
export function restaurerPlanLocuteurs(plan: PlanLocuteurs, progression: ProgressionLocuteurs): Journal {
  const { retours, position, envoi, neutralisation, verrouCorpus, termine, abandonne } = progression
  const { operationId, destination, commande, locuteurId, sessionLocale, corpusAvant, corpusApres, corpusIntermediaire } = plan
  if (!Array.isArray(plan.sources) || !Array.isArray(plan.etapes) || !Array.isArray(plan.temoins)
    || !Array.isArray(retours) || retours.length !== plan.etapes.length) throw new Error('Plan de correction invalide.')
  const sources = plan.sources.map(({ id, avant, apres = avant }) => ({ id, avant, apres }))
  const fichiers = new Map(sources.filter(s => s.avant !== s.apres).map(s => [`entretiens/${s.id}.json`, s]))
  const corpus = corpusIntermediaire !== undefined ? [corpusIntermediaire, corpusApres] : corpusAvant === corpusApres ? [] : [corpusApres]
  let courant = corpusAvant
  const etapes = plan.etapes.map((chemin, i) => {
    const reprise = retours[i] === 0 ? {} : { retoursReprise: retours[i] }
    if (chemin === 'corpus.crp') {
      const avant = courant, apres = corpus.shift()
      if (typeof apres !== 'string') throw new Error('Étape du corpus invalide.')
      courant = apres
      return { chemin, avant, apres, ...reprise }
    }
    const source = fichiers.get(chemin)
    if (!source) throw new Error('Entretien absent du plan de correction.')
    fichiers.delete(chemin)
    return { chemin, avant: source.avant, apres: source.apres, ...reprise }
  })
  if (fichiers.size || corpus.length) throw new Error('Étape de correction manquante.')
  return { version: 1, destination, operationId, commande, locuteurId, sessionLocale, corpusAvant, corpusApres,
    sources, etapes, position, envoi, neutralisation, verrouCorpus, termine, abandonne }
}
