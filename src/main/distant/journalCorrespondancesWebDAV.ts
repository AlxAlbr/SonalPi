import { JournalAvecPlanWebDAV } from './journalAvecPlanWebDAV'
import { validerCorpusNatif, validerEntretienNatif } from '../../shared/natif/validation'
import type { BilanImportCorrespondance } from '../../shared/corpus/importCorrespondances'

export interface FichierImportWebDAV {
  chemin: string
  avant: string
  apres: string
  etagAvant: string
  etat: 'a-faire' | 'envoi' | 'confirme' | 'garde'
}
export interface JournalImportWebDAV {
  version: 1
  destination: string
  operationId: string
  fichiers: FichierImportWebDAV[]
  bilan: BilanImportCorrespondance
  termine: boolean
}
export const MAX_OCTETS_JOURNAL_CORRESPONDANCES = 64 * 1024 * 1024
export const idImportWebDAVSain = (id: string): boolean => !!id && id !== '.' && id !== '..' && !/[/\\\0]/.test(id)
export const etagImportWebDAVFort = (etag: unknown): etag is string => typeof etag === 'string' && !!etag && !/^W\//i.test(etag) && !/["\r\n]/.test(etag)
const compte = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0

type PlanImport = Pick<JournalImportWebDAV, 'destination' | 'operationId' | 'bilan'> & {
  fichiers: Pick<FichierImportWebDAV, 'chemin' | 'avant' | 'apres'>[]
}
type ProgressionImport = Pick<JournalImportWebDAV, 'destination' | 'operationId' | 'termine'> & {
  version: 2; plan: string; bilan?: BilanImportCorrespondance
  fichiers: Pick<FichierImportWebDAV, 'chemin' | 'etat' | 'etagAvant'>[]
}

function bilanValide(b: BilanImportCorrespondance | undefined): b is BilanImportCorrespondance {
  return !!b && [b.ajouts, b.variantes, b.remplacements, b.ignores].every(compte)
    && !!b.entretiens && [b.entretiens.definitionsLocales, b.entretiens.locuteurs, b.entretiens.entretiens].every(compte)
}

/** Les copies sont fixes. À la reprise, seules les versions et les confirmations peuvent changer. */
export class JournalCorrespondancesWebDAV extends JournalAvecPlanWebDAV<JournalImportWebDAV, PlanImport, ProgressionImport> {
  constructor(dir: string, destination: string) {
    super(dir, destination, '.correspondances-webdav', 'des correspondances', MAX_OCTETS_JOURNAL_CORRESPONDANCES)
  }
  protected termine(j: JournalImportWebDAV) { return j.termine }
  protected envoiEnAttente(j: JournalImportWebDAV) { return j.fichiers.some(f => f.etat === 'envoi') }
  protected creerPlan(j: JournalImportWebDAV): PlanImport {
    return { destination: j.destination, operationId: j.operationId, bilan: structuredClone(j.bilan),
      fichiers: j.fichiers.map(({ chemin, avant, apres }) => ({ chemin, avant, apres })) }
  }
  protected verifierChoix(j: JournalImportWebDAV, plan: PlanImport) {
    if (j.operationId !== plan.operationId || j.destination !== plan.destination || JSON.stringify(j.bilan) !== JSON.stringify(plan.bilan)
      || j.fichiers.length !== plan.fichiers.length || j.fichiers.some((f, i) => {
        const source = plan.fichiers[i]
        return f.chemin !== source.chemin || f.avant !== source.avant || f.apres !== source.apres
      })) throw new Error('Le plan d’import a changé. Aucun nouvel envoi autorisé.')
  }
  protected progression(j: JournalImportWebDAV, plan: string): ProgressionImport {
    const { destination, operationId, termine } = j
    return { version: 2, destination, operationId, plan, termine, ...(termine && { bilan: j.bilan }),
      fichiers: termine ? [] : j.fichiers.map(({ chemin, etat, etagAvant }) => ({ chemin, etat, etagAvant })) }
  }
  protected restaurer(plan: PlanImport, etat: ProgressionImport): JournalImportWebDAV {
    if (etat.termine !== false || plan.destination !== etat.destination || plan.operationId !== etat.operationId
      || !Array.isArray(plan.fichiers) || !Array.isArray(etat.fichiers) || plan.fichiers.length !== etat.fichiers.length) {
      throw new Error('Plan d’import incompatible.')
    }
    const fichiers = plan.fichiers.map(({ chemin, avant, apres }, i) => {
      const ligne = etat.fichiers[i]
      if (ligne.chemin !== chemin) throw new Error('Cible d’import incompatible.')
      return { chemin, avant, apres, etat: ligne.etat, etagAvant: ligne.etagAvant }
    })
    return { version: 1, destination: plan.destination, operationId: plan.operationId,
      bilan: structuredClone(plan.bilan), fichiers, termine: false }
  }
  bilanCloture(operationId: string) {
    const fin = this.etatFinal
    if (fin?.operationId === operationId && bilanValide(fin.bilan)) return structuredClone(fin.bilan)
  }
  protected valider(j: JournalImportWebDAV, verifierCopies: boolean): void {
    const bilan = j?.bilan
    const fichiers = j?.fichiers
    if (!j || j.version !== 1 || j.destination !== this.destination || typeof j.operationId !== 'string' || !/^[a-zA-Z0-9._:-]{1,120}$/.test(j.operationId)
      || typeof j.termine !== 'boolean' || !bilanValide(bilan)
      || !Array.isArray(fichiers) || !fichiers.length || fichiers.length > 101 || fichiers[0]?.chemin !== 'corpus.crp'
      || new Set(fichiers.map((f) => f?.chemin)).size !== fichiers.length) throw new Error('Le journal des correspondances est invalide ou appartient à une autre destination.')
    let envois = 0
    for (const [index, f] of fichiers.entries()) {
      const id = /^entretiens\/([^/]+)\.json$/.exec(f?.chemin)?.[1]
      if (!f || (index > 0 && (!id || !idImportWebDAVSain(id))) || !etagImportWebDAVFort(f.etagAvant)
        || typeof f.avant !== 'string' || typeof f.apres !== 'string' || !['a-faire', 'envoi', 'confirme', 'garde'].includes(f.etat)
        || (f.etat === 'garde' ? f.avant !== f.apres : f.avant === f.apres)) throw new Error('Une intention du journal des correspondances est invalide.')
      if (verifierCopies) {
        try {
          for (const contenu of [f.avant, f.apres]) {
            const data = JSON.parse(contenu)
            if (index === 0) validerCorpusNatif(data)
            else validerEntretienNatif(data)
          }
        } catch { throw new Error('Une copie du journal des correspondances est illisible.') }
      }
      if (f.etat === 'envoi') envois++
    }
    if (envois > 1 || (j.termine && fichiers.some((f) => f.etat !== 'garde' && f.etat !== 'confirme'))) throw new Error('La progression du journal des correspondances est invalide.')
  }
}
