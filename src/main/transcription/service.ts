import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import {
  LIBELLES_ETAPES,
  type EtatTranscrimoi,
  type FinTranscription,
  type ProgressionTranscription,
} from '../../shared/transcription'
import {
  ecrireRequete,
  executerTranscrimoi,
  lireCapacites,
  type CapacitesTranscrimoi,
  type IssueTranscrimoi,
  type TacheTranscrimoi,
} from './transcrimoi'

export interface EmetteurTranscription {
  progression: (p: ProgressionTranscription) => void
  fin: (f: FinTranscription) => void
}

interface DependancesTranscription {
  /** Chemin de Transcrimoi mémorisé dans le profil. */
  lireChemin: () => string | undefined
  memoriserChemin: (chemin: string) => void
  /** Dossier où chaque transcription travaille ; vidé à la fin. */
  dossierTravail: string
  lireCapacites?: typeof lireCapacites
  executer?: typeof executerTranscrimoi
}

/** Si l'utilisateur désigne l'application graphique, on prend sa ligne de commande voisine. */
export function versionLigneDeCommande(chemin: string, plateforme = process.platform): string {
  const nom = basename(chemin).toLowerCase()
  if (nom !== 'transcrimoi.exe' && nom !== 'transcrimoi') return chemin
  const voisine = join(dirname(chemin), plateforme === 'win32' ? 'transcrimoi-cli.exe' : 'transcrimoi-cli')
  return existsSync(voisine) ? voisine : chemin
}

/** Transcriptions automatiques lancées depuis ce poste, une au plus par entretien. */
export class ServiceTranscription {
  private readonly taches = new Map<string, TacheTranscrimoi>()
  private verifie: { chemin: string; capacites: CapacitesTranscrimoi } | null = null

  constructor(private readonly deps: DependancesTranscription) {}

  async etat(): Promise<EtatTranscrimoi> {
    const chemin = this.deps.lireChemin()
    if (!chemin) return { etat: 'absent' }
    return (await this.verifier(chemin)).etat
  }

  /** Vérifie le fichier désigné par l'utilisateur et le mémorise s'il convient. */
  async adopter(cheminChoisi: string): Promise<EtatTranscrimoi> {
    const chemin = versionLigneDeCommande(cheminChoisi)
    const { etat } = await this.verifier(chemin)
    if (etat.etat === 'pret') this.deps.memoriserChemin(chemin)
    return etat
  }

  private async verifier(chemin: string): Promise<{ etat: EtatTranscrimoi; capacites?: CapacitesTranscrimoi }> {
    if (!existsSync(chemin)) return { etat: { etat: 'introuvable', chemin } }
    if (this.verifie?.chemin === chemin) {
      return { etat: { etat: 'pret', chemin, version: this.verifie.capacites.version }, capacites: this.verifie.capacites }
    }
    const capacites = await (this.deps.lireCapacites ?? lireCapacites)(chemin)
    if (!capacites) return { etat: { etat: 'incompatible', chemin } }
    this.verifie = { chemin, capacites }
    return { etat: { etat: 'pret', chemin, version: capacites.version }, capacites }
  }

  enCours(entretienId: string): boolean {
    return this.taches.has(entretienId)
  }

  /** Démarre la transcription ; l'avancement et l'issue arrivent par l'émetteur. */
  async lancer(entretienId: string, source: string, emettre: EmetteurTranscription): Promise<void> {
    if (this.taches.has(entretienId)) throw new Error('Cet entretien est déjà en cours de transcription.')
    if (!existsSync(source)) throw new Error('Le fichier audio est introuvable.')
    const chemin = this.deps.lireChemin()
    const verification = chemin ? await this.verifier(chemin) : null
    if (!chemin || !verification?.capacites) throw new Error('Transcrimoi n’est pas disponible sur ce poste.')
    if (this.taches.has(entretienId)) throw new Error('Cet entretien est déjà en cours de transcription.')

    const dossier = join(this.deps.dossierTravail, createHash('sha256').update(entretienId).digest('hex').slice(0, 32))
    rmSync(dossier, { recursive: true, force: true })
    mkdirSync(dossier, { recursive: true })
    const { requete } = ecrireRequete(dossier, source, verification.capacites)
    const tache = (this.deps.executer ?? executerTranscrimoi)(chemin, requete, (a) => {
      emettre.progression({
        entretienId,
        etape: a.etape,
        etapes: a.etapes,
        libelle: LIBELLES_ETAPES[a.phase] ?? 'Transcription',
        fraction: a.fraction,
      })
    })
    this.taches.set(entretienId, tache)
    void tache.fin.then((issue) => {
      const fin = conclure(entretienId, issue)
      // Le dossier contient une copie de l'audio : il ne reste pas sur le poste.
      try {
        rmSync(dossier, { recursive: true, force: true, maxRetries: 3 })
      } catch {
        // Un fichier encore ouvert sera retiré au prochain lancement pour cet entretien.
      }
      this.taches.delete(entretienId)
      emettre.fin(fin)
    })
  }

  annuler(entretienId: string): void {
    this.taches.get(entretienId)?.annuler()
  }

  /** Arrête toutes les transcriptions, par exemple à la fermeture de l'application. */
  async toutAnnuler(delaiMs = 5_000): Promise<void> {
    const fins = [...this.taches.values()].map((tache) => {
      tache.annuler()
      return tache.fin
    })
    if (fins.length === 0) return
    await Promise.race([Promise.all(fins), new Promise((r) => setTimeout(r, delaiMs))])
  }
}

function conclure(entretienId: string, issue: IssueTranscrimoi): FinTranscription {
  if (issue.issue === 'annulee') return { entretienId, issue: 'annulee' }
  if (issue.issue === 'echec') return { entretienId, issue: 'echec', message: issue.message }
  try {
    return { entretienId, issue: 'reussie', srt: { nom: 'transcription.srt', contenu: readFileSync(issue.sortie, 'utf8') } }
  } catch {
    return { entretienId, issue: 'echec', message: 'Le texte produit par Transcrimoi est illisible.' }
  }
}
