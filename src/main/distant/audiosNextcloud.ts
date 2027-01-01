import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { BilanAudiosNextcloud } from '../../shared/distant'
import type { CorpusStore } from '../corpusStore'
import { verifierCheminMediaRelatif } from '../medias/designation'
import type { EntreePropfind, SurProgression } from '../webdav/client'
import { etagWebDAVFort } from '../webdav/validation'
import type { MiroirWebDAV } from './miroirWebDAV'

type Fichier = { chemin: string; etag: string; taille?: number; ids: string[] }

/** Le choix porte sur les enregistrements du bilan, jamais sur un chemin fourni par la fenêtre. */
export class AudiosNextcloud {
  private lot?: { demande: string; controle: AbortController; fichiers: Fichier[]; prochain: number; enCours: boolean }

  constructor(private readonly store: CorpusStore, private readonly miroir: MiroirWebDAV) {}

  annuler(demande?: string) {
    if (!this.lot || (demande !== undefined && this.lot.demande !== demande)) return
    this.lot.controle.abort()
    this.lot = undefined
  }

  /** Une demande individuelle ne consulte ni les autres entretiens ni leurs dossiers. */
  private cheminEntretien(id: string) {
    if (typeof id !== 'string' || !id || /[/\\:\0]/.test(id) || id === '.' || id === '..') return
    const lecture = this.store.lireEntretien(id)
    if (!lecture.ok) return
    const audio = lecture.data.meta.audioDistant
    if (!audio || (audio.fournisseur && audio.fournisseur !== 'webdav') || typeof audio.chemin !== 'string' || audio.chemin.includes(':')) return
    return verifierCheminMediaRelatif(audio.chemin)
  }

  async bilan(id: string, tous: boolean): Promise<BilanAudiosNextcloud | null> {
    this.annuler()
    const lot = { demande: randomUUID(), controle: new AbortController(), fichiers: [] as Fichier[], prochain: 0, enCours: false }
    this.lot = lot
    if (!tous) {
      const chemin = this.cheminEntretien(id)
      if (!chemin || existsSync(this.miroir.cheminLocal(chemin))) return null
      const { signal } = lot.controle
      const info = await this.miroir.accesClient().informationFichier(chemin, { signal })
      signal.throwIfAborted()
      if (!etagWebDAVFort(info.etag)) throw new Error('Impossible de vérifier cet enregistrement.')
      lot.fichiers.push({ chemin, etag: info.etag, taille: info.taille ?? undefined, ids: [id] })
      return { demande: lot.demande, total: 1, disponibles: 0, aTelecharger: 1, indisponibles: 0,
        entretienDisponible: true, tailleEntretien: info.taille, tailleLot: info.taille }
    }
    const references = this.store.refsAudioDistants()
    const courant = references.get(id)?.chemin
    const locaux = this.store.audios()
    if (!courant || locaux[id]?.audio) return null
    const groupes = new Map<string, string[]>([[courant, []]])
    for (const [cle, { chemin }] of references) {
      const ids = groupes.get(chemin) ?? []
      ids.push(cle)
      groupes.set(chemin, ids)
    }
    const dossiers = new Map<string, EntreePropfind[]>()
    let disponibles = 0
    for (const [chemin, ids] of groupes) {
      if (ids.every(cle => locaux[cle]?.audio)) { disponibles++; continue }
      try { verifierCheminMediaRelatif(chemin) } catch { continue }
      if (chemin.includes(':')) continue
      const i = chemin.lastIndexOf('/')
      const dossier = i < 0 ? '' : chemin.slice(0, i)
      let entrees = dossiers.get(dossier)
      if (!entrees) {
        entrees = await this.miroir.accesClient().propfind(dossier).catch(() => [])
        lot.controle.signal.throwIfAborted()
        dossiers.set(dossier, entrees)
      }
      const entree = entrees.find(e => !e.dossier && e.chemin === chemin.slice(i + 1))
      if (!entree || !etagWebDAVFort(entree.etag)) continue
      lot.fichiers.push({ chemin, etag: entree.etag, taille: entree.taille, ids })
    }
    const premier = lot.fichiers[0]
    const entretienDisponible = premier?.chemin === courant
    return {
      demande: lot.demande, total: groupes.size, disponibles, aTelecharger: lot.fichiers.length,
      indisponibles: groupes.size - disponibles - lot.fichiers.length, entretienDisponible,
      tailleEntretien: entretienDisponible ? premier.taille ?? null : null,
      tailleLot: lot.fichiers.reduce<number | null>((s, f) => s === null || f.taille === undefined ? null : s + f.taille, 0),
    }
  }

  /** Un échec ne laisse pas de fichier partiel et n’empêche pas de poursuivre le lot. */
  async telecharger(demande: string, index: number, progression: SurProgression): Promise<boolean> {
    const lot = this.lot
    if (!lot || demande !== lot.demande || lot.enCours || index !== lot.prochain || !lot.fichiers[index]) return false
    const fichier = lot.fichiers[index]
    const { chemin, etag, taille, ids } = fichier
    const signal = lot.controle.signal
    const temporaire = join(this.miroir.dirLocal, `.${randomUUID()}.audio`)
    lot.enCours = true
    lot.prochain++
    try {
      const destinataires = () => ids.filter(id => this.cheminEntretien(id) === chemin)
      if (!destinataires().length) return false
      await this.miroir.accesClient().getBinaireFichier(chemin, temporaire, progression, { etag, taille, signal })
      await this.miroir.attendreTirage()
      signal.throwIfAborted()
      const associes = destinataires()
      if (!associes.length) return false
      const destination = this.miroir.cheminLocal(chemin)
      for (let dir = dirname(destination); dir !== this.miroir.dirLocal; dir = dirname(dir)) {
        if (dir === dirname(dir) || (existsSync(dir) && lstatSync(dir).isSymbolicLink())) return false
      }
      mkdirSync(dirname(destination), { recursive: true })
      for (const id of associes) {
        const onde = this.store.cheminWaveform(id)
        if (onde) rmSync(onde, { force: true })
      }
      renameSync(temporaire, destination)
      this.miroir.noterEtagPublie(chemin, etag)
      return true
    } catch { return false }
    finally {
      rmSync(temporaire, { force: true })
      lot.enCours = false
    }
  }
}
