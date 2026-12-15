import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { rename, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ProgressionInstallation, VersionProposee } from '../../shared/transcription'
import type { PaquetTranscrimoi, VersionTranscrimoi } from './versions'

/** Sans aucune donnée reçue pendant ce délai, le téléchargement est considéré comme coupé. */
const DELAI_SILENCE_MS = 60_000

const MESSAGE_COUPURE =
  'Le téléchargement a été interrompu. Vérifiez votre connexion, puis réessayez : il reprendra où il s’est arrêté.'

interface DependancesInstallation {
  /** Dossier qui reçoit les versions installées, une par sous-dossier. */
  dossier: string
  versions: VersionTranscrimoi[]
  telecharger: (url: string, options: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>
  systeme?: string
  extraire?: typeof extraireArchive
  octetsLibres?: (dossier: string) => Promise<number>
}

/** Décompresse l'archive avec l'outil `tar` fourni par le système, qui lit aussi les zip sous Windows et macOS. */
export function extraireArchive(dossier: string, archive: string, cible: string, signal: AbortSignal): Promise<void> {
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  return new Promise((resolve, reject) => {
    // Des noms relatifs évitent les soucis d'accents dans le chemin du profil.
    const enfant = spawn(tar, ['-xf', archive, '-C', cible], { cwd: dossier, stdio: 'ignore', windowsHide: true, signal })
    enfant.on('error', reject)
    enfant.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Décompression arrêtée (code ${code}).`))))
  })
}

async function empreinte(chemin: string, signal: AbortSignal, surLecture: (octets: number) => void): Promise<string> {
  const hachage = createHash('sha256')
  let lus = 0
  for await (const bloc of createReadStream(chemin, { signal, highWaterMark: 1 << 20 })) {
    hachage.update(bloc as Buffer)
    lus += (bloc as Buffer).length
    surLecture(lus)
  }
  return hachage.digest('hex')
}

/** Renomme un dossier ; un antivirus peut le retenir quelques instants après la décompression. */
async function renommer(source: string, cible: string): Promise<void> {
  for (let essai = 1; ; essai++) {
    try {
      return await rename(source, cible)
    } catch (erreur) {
      if (essai === 10) throw erreur
      await new Promise((r) => setTimeout(r, 500))
    }
  }
}

/** Télécharge et range les versions de Transcrimoi ; plusieurs versions peuvent cohabiter. */
export class InstallationTranscrimoi {
  private travail: { arret: AbortController; annulee: boolean; fin: Promise<unknown> } | null = null

  constructor(private readonly deps: DependancesInstallation) {}

  private paquet(version: VersionTranscrimoi): PaquetTranscrimoi | undefined {
    return version.paquets[this.deps.systeme ?? `${process.platform}-${process.arch}`]
  }

  private executable(id: string, paquet: PaquetTranscrimoi): string {
    return join(this.deps.dossier, id, paquet.executable)
  }

  /** Versions disponibles pour ce système ; `cheminActif` est le Transcrimoi utilisé actuellement. */
  proposees(cheminActif: string | undefined): VersionProposee[] {
    return this.deps.versions.flatMap((version) => {
      const paquet = this.paquet(version)
      if (!paquet) return []
      const executable = this.executable(version.id, paquet)
      return [{
        id: version.id,
        octets: paquet.octets,
        installee: existsSync(executable),
        active: executable === cheminActif,
      }]
    })
  }

  /** Renvoie l'exécutable de la version, après l'avoir installée si besoin ; null si l'utilisateur annule. */
  async installer(id: string, surProgression: (p: ProgressionInstallation) => void): Promise<string | null> {
    const version = this.deps.versions.find((v) => v.id === id)
    const paquet = version && this.paquet(version)
    if (!paquet) throw new Error('Cette version de Transcrimoi n’est pas disponible pour cet ordinateur.')
    const executable = this.executable(id, paquet)
    if (existsSync(executable)) return executable
    if (this.travail) throw new Error('Une installation de Transcrimoi est déjà en cours.')

    const fin = this.executer(id, paquet, surProgression)
    const travail = this.travail as { annulee: boolean } | null
    try {
      await fin
      return executable
    } catch (erreur) {
      if (travail?.annulee) {
        rmSync(this.archive(paquet), { force: true })
        return null
      }
      throw erreur
    } finally {
      this.travail = null
    }
  }

  /** Abandonne l'installation et retire ce qui a déjà été téléchargé. */
  annuler(): void {
    if (!this.travail) return
    this.travail.annulee = true
    this.travail.arret.abort()
  }

  /** Suspend l'installation à la fermeture ; le téléchargement reprendra au même endroit. */
  async suspendre(): Promise<void> {
    const travail = this.travail
    travail?.arret.abort()
    await travail?.fin.catch(() => undefined)
  }

  /** Le nom dépend du contenu attendu : une reprise ne mélange jamais deux archives. */
  private archive(paquet: PaquetTranscrimoi): string {
    return join(this.deps.dossier, `${paquet.sha256.slice(0, 16)}.telechargement`)
  }

  private executer(id: string, paquet: PaquetTranscrimoi, surProgression: (p: ProgressionInstallation) => void): Promise<void> {
    const arret = new AbortController()
    const fin = this.derouler(id, paquet, arret.signal, surProgression)
    this.travail = { arret, annulee: false, fin }
    return fin
  }

  private async derouler(
    id: string,
    paquet: PaquetTranscrimoi,
    signal: AbortSignal,
    surProgression: (p: ProgressionInstallation) => void,
  ): Promise<void> {
    const { dossier } = this.deps
    // Un pour cent à la fois suffit à l'affichage.
    let dernier = ''
    const annoncer = (etape: ProgressionInstallation['etape'], fraction: number | null): void => {
      const cle = `${etape}:${fraction === null ? '' : Math.floor(fraction * 100)}`
      if (cle === dernier) return
      dernier = cle
      surProgression({ id, etape, fraction })
    }

    mkdirSync(dossier, { recursive: true })
    const archive = this.archive(paquet)
    const provisoire = `${id}.provisoire`
    rmSync(join(dossier, provisoire), { recursive: true, force: true, maxRetries: 3 })

    annoncer('telechargement', 0)
    await this.verifierPlace(paquet, archive)
    await this.recevoir(paquet, archive, signal, (octets) => annoncer('telechargement', octets / paquet.octets))

    annoncer('verification', 0)
    const obtenue = await empreinte(archive, signal, (octets) => annoncer('verification', octets / paquet.octets))
    if (obtenue !== paquet.sha256) {
      rmSync(archive, { force: true })
      throw new Error('Le fichier téléchargé n’est pas celui attendu. Il a été retiré ; relancez l’installation.')
    }

    annoncer('decompression', null)
    try {
      mkdirSync(join(dossier, provisoire))
      await (this.deps.extraire ?? extraireArchive)(dossier, archive.slice(dossier.length + 1), provisoire, signal)
      if (!existsSync(join(dossier, provisoire, paquet.executable))) throw new Error('Ligne de commande absente de l’archive.')
      // Le dossier ne prend son nom définitif qu'une fois complet.
      rmSync(join(dossier, id), { recursive: true, force: true, maxRetries: 3 })
      await renommer(join(dossier, provisoire), join(dossier, id))
    } catch (erreur) {
      rmSync(join(dossier, provisoire), { recursive: true, force: true, maxRetries: 3 })
      if (signal.aborted) throw erreur
      console.error('Installation de Transcrimoi', erreur)
      throw new Error('Transcrimoi a été téléchargé, mais n’a pas pu être installé. Vérifiez la place disponible, puis réessayez.')
    }
    rmSync(archive, { force: true })
  }

  /** L'archive et sa version décompressée coexistent le temps de l'installation. */
  private async verifierPlace(paquet: PaquetTranscrimoi, archive: string): Promise<void> {
    const mesurer = this.deps.octetsLibres ?? (async (d: string) => {
      const s = await statfs(d)
      return s.bavail * s.bsize
    })
    const dejaRecus = existsSync(archive) ? statSync(archive).size : 0
    const necessaires = paquet.octets * 2.3 - dejaRecus
    if (await mesurer(this.deps.dossier) >= necessaires) return
    const go = (necessaires / 1e9).toFixed(1).replace('.', ',')
    throw new Error(`Il n’y a pas assez de place sur cet ordinateur : l’installation a besoin d’environ ${go} Go libres.`)
  }

  /** Télécharge l'archive, en reprenant un téléchargement interrompu. */
  private async recevoir(
    paquet: PaquetTranscrimoi,
    archive: string,
    signal: AbortSignal,
    surReception: (octets: number) => void,
  ): Promise<void> {
    let recus = existsSync(archive) ? statSync(archive).size : 0
    if (recus > paquet.octets) {
      rmSync(archive)
      recus = 0
    }
    if (recus === paquet.octets) return

    const silence = new AbortController()
    let minuteur = setTimeout(() => silence.abort(), DELAI_SILENCE_MS)
    const arret = AbortSignal.any([signal, silence.signal])
    try {
      const headers: Record<string, string> = recus > 0 ? { Range: `bytes=${recus}-` } : {}
      const reponse = await this.deps.telecharger(paquet.url, { headers, signal: arret })
      if (!reponse.ok || !reponse.body) throw new Error(`Réponse ${reponse.status} du serveur.`)
      const reprise = reponse.status === 206
      if (!reprise) recus = 0
      const compteur = new Transform({
        transform(bloc: Buffer, _encodage, suite) {
          clearTimeout(minuteur)
          minuteur = setTimeout(() => silence.abort(), DELAI_SILENCE_MS)
          recus += bloc.length
          if (recus > paquet.octets) return suite(new Error('Le fichier reçu est plus gros que prévu.'))
          surReception(recus)
          suite(null, bloc)
        },
      })
      await pipeline(
        Readable.fromWeb(reponse.body as Parameters<typeof Readable.fromWeb>[0]),
        compteur,
        createWriteStream(archive, { flags: reprise ? 'a' : 'w' }),
        { signal: arret },
      )
      if (recus !== paquet.octets) throw new Error('Téléchargement incomplet.')
    } catch (erreur) {
      if (signal.aborted) throw erreur
      console.error('Téléchargement de Transcrimoi', erreur)
      throw new Error(MESSAGE_COUPURE)
    } finally {
      clearTimeout(minuteur)
    }
  }
}
