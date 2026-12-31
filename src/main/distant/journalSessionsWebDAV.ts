import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ecrireFichierDurable } from '../synchronisationDossier'

export interface TraceEdition {
  date: string
  destination: string
  sessionId: string
  etag: string
  empreinte: string
  priseNative?: string
  /** Tant que l’ouverture n’est pas confirmée, le miroir n’est pas une copie à publier. */
  repriseEnCours?: string
}

/** Les anciennes éditions natives ne conservaient que la date. */
type Journal = Record<string, string | TraceEdition>

export function empreinteEdition(texte: string): string {
  return createHash('sha256').update(texte).digest('hex')
}

export class JournalSessionsWebDAV {
  private readonly fichier: string
  private readonly destination: string

  constructor(dirLocal: string, url: string) {
    this.fichier = join(dirLocal, 'sessions', '.verrous-natifs.json')
    this.destination = empreinteEdition(url.replace(/\/+$/, ''))
  }

  lire(): Journal {
    let brut: string
    try { brut = readFileSync(this.fichier, 'utf8') } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return Object.create(null)
      throw new Error('Impossible de lire le suivi des éditions locales. Le téléchargement est suspendu pour préserver votre travail.')
    }
    try {
      const j = JSON.parse(brut) as Journal
      if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error()
      for (const [id, v] of Object.entries(j)) {
        if (!id || /[/\\\0]/.test(id) || id === '.' || id === '..') throw new Error()
        const date = typeof v === 'string' ? v : v.date
        if (typeof date !== 'string' || !Number.isFinite(Date.parse(date))) throw new Error()
        if (typeof v !== 'string' && (v.destination !== this.destination || typeof v.sessionId !== 'string' || !v.sessionId
          || (v.priseNative !== undefined && (typeof v.priseNative !== 'string' || !/^[a-f0-9]{64}$/.test(v.priseNative)))
          || (v.repriseEnCours !== undefined && (typeof v.repriseEnCours !== 'string' || !Number.isFinite(Date.parse(v.repriseEnCours))))
          || typeof v.etag !== 'string' || !v.etag || typeof v.empreinte !== 'string' || !/^[a-f0-9]{64}$/.test(v.empreinte))) throw new Error()
      }
      return Object.assign(Object.create(null), j)
    } catch {
      throw new Error('Le suivi des éditions locales est illisible ou appartient à un autre corpus. Les copies locales sont conservées. Contactez l’assistance.')
    }
  }

  private ecrire(j: Journal): void {
    mkdirSync(dirname(this.fichier), { recursive: true })
    ecrireFichierDurable(this.fichier, JSON.stringify(j, null, 2))
  }

  date(id: string): string | undefined {
    const v = this.lire()[id]
    return typeof v === 'string' ? v : v?.date
  }

  ajouter(id: string, sessionId: string | null, contenu: string, etag: string, repriseEnCours?: string, priseNative?: string): void {
    const j = this.lire()
    if (j[id]) throw new Error('Une édition interrompue doit être récupérée avant de rouvrir cet entretien.')
    const date = new Date().toISOString()
    j[id] = sessionId ? { date, sessionId, destination: this.destination, etag, empreinte: empreinteEdition(contenu), repriseEnCours, priseNative } : date
    this.ecrire(j)
  }

  noterBase(id: string, contenu: string, etag: string): void {
    const j = this.lire(), v = j[id]
    if (!v || typeof v === 'string' || !etag) return
    delete v.repriseEnCours
    v.etag = etag
    v.empreinte = empreinteEdition(contenu)
    this.ecrire(j)
  }

  retirer(id: string): void {
    const j = this.lire()
    if (!j[id]) return
    delete j[id]
    this.ecrire(j)
  }
}
