import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { InstallationTranscrimoi, extraireArchive } from '../src/main/transcription/installation'
import { lireVersions, type VersionTranscrimoi } from '../src/main/transcription/versions'
import type { ProgressionInstallation } from '../src/shared/transcription'

const ARCHIVE = randomBytes(3_000_000)
const SHA = createHash('sha256').update(ARCHIVE).digest('hex')

let racine: string
let dossier: string
let serveur: Server
let adresse: string
/** Plages demandées au serveur, et nombre d'octets envoyés avant une coupure simulée. */
let plages: (string | undefined)[]
let couperApres: number | null

beforeEach(async () => {
  racine = mkdtempSync(join(tmpdir(), 'sonal-installation-é-'))
  dossier = join(racine, 'transcrimoi')
  plages = []
  couperApres = null
  serveur = createServer((req, res) => {
    plages.push(req.headers.range)
    const debut = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0)
    res.writeHead(debut ? 206 : 200, { 'Content-Length': ARCHIVE.length - debut })
    if (couperApres === null) res.end(ARCHIVE.subarray(debut))
    else res.write(ARCHIVE.subarray(debut, couperApres), () => setTimeout(() => res.destroy(), 100))
  })
  await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r))
  adresse = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/`
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(async () => {
  vi.restoreAllMocks()
  serveur.closeAllConnections()
  await new Promise((r) => serveur.close(r))
  rmSync(racine, { recursive: true, force: true })
})

function version(id: string, sha256 = SHA): VersionTranscrimoi {
  return { id, paquets: { 'win32-x64': { url: adresse, octets: ARCHIVE.length, sha256, executable: 'transcrimoi-cli.exe' } } }
}

function creer(versions: VersionTranscrimoi[], options: { octetsLibres?: number; systeme?: string } = {}) {
  const extraire = vi.fn(async (d: string, _archive: string, cible: string, _signal: AbortSignal) => {
    writeFileSync(join(d, cible, 'transcrimoi-cli.exe'), '')
  })
  const installation = new InstallationTranscrimoi({
    dossier,
    versions,
    telecharger: (url, o) => fetch(url, o),
    systeme: options.systeme ?? 'win32-x64',
    extraire,
    octetsLibres: async () => options.octetsLibres ?? 1e12,
  })
  return { installation, extraire }
}

describe('installation de Transcrimoi', () => {
  test('télécharge, vérifie et range la version demandée, sans laisser l’archive', async () => {
    const { installation } = creer([version('0.6.0')])
    const etapes: ProgressionInstallation[] = []
    const executable = await installation.installer('0.6.0', (p) => etapes.push(p))
    expect(executable).toBe(join(dossier, '0.6.0', 'transcrimoi-cli.exe'))
    expect(existsSync(executable!)).toBe(true)
    expect(readdirSync(dossier)).toEqual(['0.6.0'])
    expect([...new Set(etapes.map((e) => e.etape))]).toEqual(['telechargement', 'verification', 'decompression'])
  })

  test('installe une version précise, qui n’est pas forcément la première, et les garde côte à côte', async () => {
    const { installation } = creer([version('0.6.0'), version('0.5.1')])
    const ancienne = await installation.installer('0.5.1', () => undefined)
    expect(installation.proposees(ancienne!)).toMatchObject([
      { id: '0.6.0', installee: false, active: false },
      { id: '0.5.1', installee: true, active: true },
    ])
    const nouvelle = await installation.installer('0.6.0', () => undefined)
    // Revenir à une version déjà installée ne télécharge rien.
    expect(await installation.installer('0.5.1', () => undefined)).toBe(ancienne)
    expect(plages).toHaveLength(2)
    expect(installation.proposees(nouvelle!).map((v) => v.active)).toEqual([true, false])
  })

  test('reprend un téléchargement coupé là où il s’était arrêté', async () => {
    const { installation } = creer([version('0.6.0')])
    couperApres = 1_000_000
    await expect(installation.installer('0.6.0', () => undefined)).rejects.toThrow('il reprendra où il s’est arrêté')
    couperApres = null
    expect(await installation.installer('0.6.0', () => undefined)).not.toBeNull()
    expect(plages[1]).toMatch(/^bytes=[1-9]\d*-$/)
  })

  test('refuse et retire un fichier différent de celui attendu', async () => {
    const { installation, extraire } = creer([version('0.6.0', '0'.repeat(64))])
    await expect(installation.installer('0.6.0', () => undefined)).rejects.toThrow('pas celui attendu')
    expect(extraire).not.toHaveBeenCalled()
    expect(readdirSync(dossier)).toEqual([])
  })

  test('l’annulation retire ce qui était téléchargé, la fermeture le conserve', async () => {
    const { installation } = creer([version('0.6.0')])
    const arreterPendantVerification = (geste: () => void) =>
      installation.installer('0.6.0', (p) => { if (p.etape === 'verification') geste() })
    await expect(arreterPendantVerification(() => void installation.suspendre())).rejects.toThrow()
    expect(readdirSync(dossier)).toHaveLength(1)
    expect(await arreterPendantVerification(() => installation.annuler())).toBeNull()
    expect(readdirSync(dossier)).toEqual([])
  })

  test('une seule installation à la fois', async () => {
    const { installation } = creer([version('0.6.0'), version('0.5.1')])
    const premiere = installation.installer('0.6.0', () => undefined)
    await expect(installation.installer('0.5.1', () => undefined)).rejects.toThrow('déjà en cours')
    await premiere
  })

  test('prévient avant de télécharger si la place manque', async () => {
    const { installation } = creer([version('0.6.0')], { octetsLibres: 1000 })
    await expect(installation.installer('0.6.0', () => undefined)).rejects.toThrow('pas assez de place')
    expect(plages).toEqual([])
  })

  test('une décompression ratée ne laisse pas de version incomplète', async () => {
    const { installation, extraire } = creer([version('0.6.0')])
    extraire.mockRejectedValueOnce(new Error('tar'))
    await expect(installation.installer('0.6.0', () => undefined)).rejects.toThrow('n’a pas pu être installé')
    expect(installation.proposees(undefined)[0].installee).toBe(false)
  })

  test('ne propose rien pour un système sans paquet', () => {
    expect(creer([version('0.6.0')], { systeme: 'darwin-x64' }).installation.proposees(undefined)).toEqual([])
  })

  test.runIf(process.platform === 'win32')('l’outil du système décompresse un zip, même sous un chemin accentué', async () => {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip().file('_internal/é.txt', 'contenu').file('transcrimoi-cli.exe', 'cli')
    mkdirSync(join(dossier, 'cible'), { recursive: true })
    writeFileSync(join(dossier, 'a.telechargement'), await zip.generateAsync({ type: 'nodebuffer' }))
    await extraireArchive(dossier, 'a.telechargement', 'cible', new AbortController().signal)
    expect(readFileSync(join(dossier, 'cible', 'transcrimoi-cli.exe'), 'utf8')).toBe('cli')
  })
})

test('la liste de versions à essayer est contrôlée', () => {
  const fichier = join(racine, 'versions.json')
  mkdirSync(dirname(fichier), { recursive: true })
  writeFileSync(fichier, JSON.stringify([version('0.6.0')]))
  expect(lireVersions(fichier)).toEqual([version('0.6.0')])
  writeFileSync(fichier, JSON.stringify([version('../ailleurs')]))
  expect(() => lireVersions(fichier)).toThrow('invalide')
  writeFileSync(fichier, JSON.stringify([version('0.6.0', 'abc')]))
  expect(() => lireVersions(fichier)).toThrow('invalide')
})
