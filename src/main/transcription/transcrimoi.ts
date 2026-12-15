import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

/**
 *  Dialogue avec la ligne de commande de Transcrimoi (`api`).
 *  La requête est un fichier JSON, les événements arrivent ligne par ligne sur la sortie standard,
 *  et fermer l'entrée standard demande l'arrêt.
 */

const PROTOCOLE = 1
/** Délai laissé à Transcrimoi pour s'arrêter proprement avant d'être interrompu. */
const DELAI_ARRET_MS = 15_000

export interface CapacitesTranscrimoi {
  version: string
  racine: string
  moteur: string
}

export interface AvancementTranscrimoi {
  phase: string
  etape: number
  etapes: number
  fraction: number | null
}

export type IssueTranscrimoi =
  | { issue: 'reussie'; sortie: string }
  | { issue: 'annulee' }
  | { issue: 'echec'; message: string }

export interface TacheTranscrimoi {
  fin: Promise<IssueTranscrimoi>
  annuler: () => void
}

type Objet = Record<string, unknown>
const estObjet = (v: unknown): v is Objet => typeof v === 'object' && v !== null && !Array.isArray(v)

function lireJson(ligne: string): Objet | null {
  try {
    const v: unknown = JSON.parse(ligne)
    return estObjet(v) ? v : null
  } catch {
    return null
  }
}

/** Extrait les capacités de la réponse à `api capabilities` ; null si ce n'est pas un Transcrimoi utilisable. */
export function analyserCapacites(sortie: string): CapacitesTranscrimoi | null {
  for (const ligne of sortie.split(/\r?\n/)) {
    const ev = lireJson(ligne)
    if (ev?.event !== 'capabilities' || !estObjet(ev.capabilities)) continue
    const c = ev.capabilities
    const defauts = estObjet(c.runtime_defaults) ? c.runtime_defaults : {}
    const protocoles = Array.isArray(c.protocol_versions) ? c.protocol_versions : []
    const commandes = Array.isArray(c.commands) ? c.commands : []
    const formats = Array.isArray(c.formats) ? c.formats : []
    if (!protocoles.includes(PROTOCOLE) || !commandes.includes('run')) return null
    if (!formats.some((f) => estObjet(f) && f.id === 'sonal-srt')) return null
    if (typeof defauts.project_root !== 'string' || typeof defauts.engine_build !== 'string') return null
    return {
      version: typeof c.application_version === 'string' ? c.application_version : '',
      racine: defauts.project_root,
      moteur: defauts.engine_build,
    }
  }
  return null
}

/** Interroge l'exécutable ; null s'il ne répond pas comme Transcrimoi. */
export function lireCapacites(executable: string, delaiMs = 60_000): Promise<CapacitesTranscrimoi | null> {
  return new Promise((resolve) => {
    let enfant: ChildProcess
    try {
      enfant = spawn(executable, ['api', '--protocol-version', String(PROTOCOLE), 'capabilities'], {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      })
    } catch {
      resolve(null)
      return
    }
    let sortie = ''
    let fini = false
    const finir = (c: CapacitesTranscrimoi | null): void => {
      if (fini) return
      fini = true
      clearTimeout(minuteur)
      resolve(c)
    }
    const minuteur = setTimeout(() => {
      enfant.kill()
      finir(null)
    }, delaiMs)
    enfant.stdout?.setEncoding('utf8')
    enfant.stdout?.on('data', (d: string) => {
      if (sortie.length < 1_000_000) sortie += d
    })
    enfant.on('error', () => finir(null))
    enfant.on('close', () => finir(analyserCapacites(sortie)))
  })
}

/** Écrit la requête de transcription dans le dossier de travail et renvoie son chemin. */
export function ecrireRequete(dossier: string, source: string, capacites: CapacitesTranscrimoi): { requete: string; sortie: string } {
  const sortie = join(dossier, 'transcription.srt')
  const requete = join(dossier, 'requete.json')
  writeFileSync(requete, JSON.stringify({
    protocol_version: PROTOCOLE,
    run_id: randomBytes(16).toString('hex'),
    source,
    output: sortie,
    work_dir: join(dossier, 'travail'),
    project_root: capacites.racine,
    engine_build: capacites.moteur,
    format: 'sonal-srt',
  }), 'utf8')
  return { requete, sortie }
}

/** Avancement à l'intérieur d'une étape ; l'encodage occupe l'essentiel de la transcription. */
function fractionEtape(phase: string, ev: Objet): number | null {
  const fait = Number(ev.completed)
  const total = Number(ev.total)
  if (ev.unit === 'activity' || !Number.isFinite(fait) || !Number.isFinite(total) || total <= 0) return null
  const part = Math.min(1, Math.max(0, fait / total))
  if (phase === 'asr' && ev.stage === 'encoding') return part * 0.9
  if (phase === 'asr' && ev.stage === 'decoding') return 0.9 + part * 0.1
  return part
}

export interface LectureEvenement {
  avancement?: AvancementTranscrimoi
  sortie?: string
  erreur?: string
}

/** Traduit un événement de Transcrimoi en avancement, résultat ou erreur. */
export function interpreterEvenement(ev: Objet, courant: AvancementTranscrimoi | null): LectureEvenement {
  if (ev.event === 'phase' && typeof ev.phase === 'string') {
    const etape = Number(ev.step)
    const etapes = Number(ev.steps)
    if (!Number.isInteger(etape) || !Number.isInteger(etapes)) return {}
    const terminee = ev.status === 'completed' || ev.status === 'reused'
    return { avancement: { phase: ev.phase, etape, etapes, fraction: terminee ? 1 : null } }
  }
  if (ev.event === 'progress' && courant && ev.phase === courant.phase) {
    const fraction = fractionEtape(courant.phase, ev)
    return fraction === null ? {} : { avancement: { ...courant, fraction } }
  }
  if (ev.event === 'completed' && estObjet(ev.output) && typeof ev.output.path === 'string') {
    return { sortie: ev.output.path }
  }
  if (ev.event === 'error' && estObjet(ev.error)) {
    return { erreur: typeof ev.error.message === 'string' ? ev.error.message : 'Erreur inconnue.' }
  }
  return {}
}

/** Arrête Transcrimoi et le moteur qu'il a lancé. */
function interrompre(enfant: ChildProcess): void {
  if (enfant.exitCode !== null || enfant.signalCode !== null) return
  if (process.platform === 'win32' && enfant.pid) {
    spawn('taskkill', ['/PID', String(enfant.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      .on('error', () => enfant.kill())
  } else {
    enfant.kill()
  }
}

/** Lance une transcription décrite par un fichier de requête. */
export function executerTranscrimoi(
  executable: string,
  requete: string,
  surAvancement: (a: AvancementTranscrimoi) => void,
): TacheTranscrimoi {
  let annulationDemandee = false
  let enfant: ChildProcess | null = null
  let minuteurArret: ReturnType<typeof setTimeout> | null = null

  const fin = new Promise<IssueTranscrimoi>((resolve) => {
    try {
      enfant = spawn(executable, ['api', '--protocol-version', String(PROTOCOLE), 'run', '--request', requete], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (e) {
      resolve({ issue: 'echec', message: e instanceof Error ? e.message : String(e) })
      return
    }
    const processus = enfant
    let courant: AvancementTranscrimoi | null = null
    let sortie: string | null = null
    let erreur: string | null = null
    let finJournal = ''
    let lancementEchoue: string | null = null

    // L'entrée reste ouverte pendant tout le travail : la fermer vaut demande d'arrêt.
    processus.stdin?.on('error', () => undefined)
    processus.stderr?.setEncoding('utf8')
    processus.stderr?.on('data', (d: string) => {
      finJournal = (finJournal + d).slice(-2000)
    })
    if (processus.stdout) {
      createInterface({ input: processus.stdout }).on('line', (ligne) => {
        const ev = lireJson(ligne)
        if (!ev) return
        const lu = interpreterEvenement(ev, courant)
        if (lu.avancement) {
          courant = lu.avancement
          surAvancement(lu.avancement)
        }
        if (lu.sortie) sortie = lu.sortie
        if (lu.erreur) erreur = lu.erreur
      })
    }
    processus.on('error', (e) => {
      lancementEchoue = e.message
    })
    processus.on('close', (code) => {
      if (minuteurArret) clearTimeout(minuteurArret)
      if (code === 0 && sortie) resolve({ issue: 'reussie', sortie })
      else if (annulationDemandee || code === 130) resolve({ issue: 'annulee' })
      else {
        const message = erreur ?? lancementEchoue ?? (finJournal.trim().split(/\r?\n/).pop() || `Arrêt inattendu (code ${code}).`)
        resolve({ issue: 'echec', message })
      }
    })
  })

  return {
    fin,
    annuler: () => {
      const processus = enfant as ChildProcess | null
      if (!processus || annulationDemandee) return
      annulationDemandee = true
      processus.stdin?.end()
      minuteurArret = setTimeout(() => interrompre(processus), DELAI_ARRET_MS)
    },
  }
}
