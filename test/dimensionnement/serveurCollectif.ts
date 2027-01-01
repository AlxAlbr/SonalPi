import { setTimeout as attendre } from 'node:timers/promises'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { ServeurWebDAVMemoire } from '../webdav/serveurWebdavMemoire'

export type Poste = 'A' | 'B' | 'C' | 'D' | 'E' | `Eleve${number}`
export const classe = Array.from({ length: 30 }, (_, i) => `Eleve${i + 1}` as const)
export interface Profil {
  places: number
  delaiMs: number
  mioParSeconde: number
  surcharge?: 429 | 503
}

function compteurs() {
  return { requetes: 0, listes: 0, controles: 0, lectures: 0, octetsLus: 0, lecturesCatalogue: 0,
    requetesPresence: 0, lecturesVerrous: 0, ecrituresDroits: 0, annonces: 0, reservationCatalogueMs: 0, refusConditionnels: 0,
    surcharges: 0, publications: [] as string[],
    octetsPublies: 0, attenteMaxMs: 0, ms: 0 }
}

/** Chaque poste a son propre client. Le serveur partage les fichiers et les places disponibles. */
export class ServeurCollectif {
  readonly dav = new ServeurWebDAVMemoire({ A: 'a', B: 'b', C: 'c', D: 'd', E: 'e',
    ...Object.fromEntries(classe.map(p => [p, p.toLowerCase()])),
  })
  readonly mesures: Record<string, ReturnType<typeof compteurs>> = {}
  private readonly phases = new Map<Poste, ReturnType<typeof compteurs>>()
  private readonly file: Array<() => void> = []
  private occupations = 0
  private refuse = false
  private priseCatalogue?: number
  readonly catalogueOuverture = Promise.withResolvers<void>()
  maximum = 0
  fileMax = 0

  constructor(readonly profil: Profil, fichiers: Map<string, string>) {
    this.dav.variantes.proprietesNextcloud = true
    this.dav.creerDossierRelatif('verrous')
    for (const [chemin, texte] of fichiers) this.dav.poser(chemin, texte, 'Wed, 01 Jan 2025 12:00:00 GMT')
  }

  async mesurer<T>(poste: Poste, geste: string, action: () => Promise<T>): Promise<T> {
    const bilan = this.mesures[`${poste}-${geste}`] = compteurs()
    this.phases.set(poste, bilan)
    const debut = performance.now()
    try { return await action() }
    finally {
      bilan.ms = Math.round(performance.now() - debut)
      this.phases.delete(poste)
    }
  }

  private async prendrePlace() {
    if (this.occupations < this.profil.places) {
      this.occupations++
      this.maximum = Math.max(this.maximum, this.occupations)
    } else {
      await new Promise<void>(resolve => {
        this.file.push(resolve)
        this.fileMax = Math.max(this.fileMax, this.file.length)
      })
    }
  }

  client(poste: Poste) {
    // Les adresses distinctes isolent les souvenirs de réservations propres à chaque poste.
    const baseUrl = this.dav.baseUrl.replace('https://', `https://${poste.toLowerCase()}.`)
    const identifiants = { utilisateur: poste, motDePasse: poste.toLowerCase() }
    return new ClientWebDAV({ baseUrl, identifiants }, async (url, init) => {
      const m = this.phases.get(poste)
      if (!m) {
        const r = await this.dav.fetch(url, init)
        r.headers.set('Date', new Date().toUTCString())
        return r
      }
      const debut = performance.now()
      await this.prendrePlace()
      try {
        m.attenteMaxMs = Math.max(m.attenteMaxMs, Math.round(performance.now() - debut))
        m.requetes++
        const chemin = new URL(String(url)).pathname.slice(this.dav.racineDav.length + 1)
        const methode = init?.method
        const entretien = chemin.startsWith('entretiens/') && chemin.endsWith('.json')
        const metier = entretien || chemin === 'corpus.crp'
        const envoi = metier && methode === 'PUT' && typeof init?.body === 'string' ? Buffer.byteLength(init.body) : 0
        const debit = this.profil.mioParSeconde * 1024 ** 2 / 1000
        await attendre(this.profil.delaiMs + envoi / debit)
        init?.signal?.throwIfAborted()
        if (poste === 'D' && chemin === 'entretiens/e012.json' && methode === 'GET' && this.profil.surcharge && !this.refuse) {
          this.refuse = true
          m.surcharges++
          return new Response(null, { status: this.profil.surcharge, headers: { 'Retry-After': '1' } })
        }
        const r = await this.dav.fetch(url, init)
        r.headers.set('Date', new Date().toUTCString())
        if (methode === 'PROPFIND') m.listes++
        if (methode === 'HEAD') m.controles++
        if (chemin === 'presence' || chemin.startsWith('presence/')) m.requetesPresence++
        if (methode === 'GET' && chemin.endsWith('.lock.json') && r.ok) m.lecturesVerrous++
        if (methode === 'PUT' && chemin.startsWith('verrous/') && r.ok) {
          if (chemin.startsWith('verrous/usage-regle-') && !chemin.endsWith('.lock.json')) m.annonces++
          else m.ecrituresDroits++
          if (chemin === 'verrous/corpus.lock.json') {
            if (this.dav.reservationDe(chemin)) {
              this.priseCatalogue ??= performance.now()
            } else if (this.priseCatalogue !== undefined) {
              m.reservationCatalogueMs += Math.round(performance.now() - this.priseCatalogue)
              this.priseCatalogue = undefined
            }
          }
        }
        if (r.status === 412) m.refusConditionnels++
        if (methode === 'GET' && metier && r.ok) {
          const octets = Number(r.headers.get('content-length'))
          if (entretien) { m.lectures++; m.octetsLus += octets }
          else {
            m.lecturesCatalogue++
            // La seconde lecture du catalogue suit l’installation du miroir.
            if (poste === 'D' && m.lecturesCatalogue === 2) this.catalogueOuverture.resolve()
          }
          await attendre(octets / debit)
        }
        if (methode === 'PUT' && metier && r.ok) {
          m.publications.push(chemin)
          m.octetsPublies += envoi
        }
        return r
      } finally {
        const suivant = this.file.shift()
        if (suivant) suivant()
        else this.occupations--
      }
    })
  }
}
