import type { ConfigurationPredetection, PropositionVerifiee, ProgressionPredetection } from './types'

export interface ReglagesPredetectionPublics {
  configuration: ConfigurationPredetection
  clePresente: boolean
  stockageSecurise: boolean
  revision: string
}

export interface PreparationPredetection {
  id: string
  entretiens: Array<{ id: string; titre: string; disponible: boolean }>
}

export interface DemandePredetection {
  preparationId: string
  revisionReglages: string
  entretiens: string[]
  confirme: boolean
}

export interface ElementBilanPredetection {
  id: string
  classement: 'a-remplacer' | 'a-examiner' | 'non-retenu'
  extraits: string[]
  remplacement?: string
  raison: string
  origines: Array<{ entretienId: string; preuves: PropositionVerifiee['preuves'] }>
  statut: 'cree' | 'existante' | 'signalement' | 'non-retenu' | 'obstacle'
  motif?: string
}

export interface BilanPredetection {
  etat: 'complete' | 'partielle' | 'annulee'
  reglesCreees: number
  enregistrementNonConfirme: boolean
  entretiensAnalyses: number
  entretiensSelectionnes: number
  fragmentsAnalyses: number
  fragmentsTotal: number
  entretiensVides: number
  echecsAnalyse: number
  erreursAnalyse: string[]
  elements: ElementBilanPredetection[]
}

export interface EvenementPredetection extends Partial<ProgressionPredetection> {
  operationId: string
  phase: 'preparation' | 'analyse' | 'enregistrement'
}

export interface ApiPredetection {
  reglages(): Promise<ReglagesPredetectionPublics>
  enregistrer(configuration: ConfigurationPredetection, nouvelleCle?: string): Promise<ReglagesPredetectionPublics>
  tester(): Promise<void>
  preparer(): Promise<PreparationPredetection>
  lancer(demande: DemandePredetection): Promise<BilanPredetection>
  annuler(operationId: string): Promise<void>
  surProgression(cb: (etat: EvenementPredetection) => void): () => void
}
