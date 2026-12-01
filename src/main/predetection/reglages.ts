import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync, unlinkSync, statSync } from 'node:fs'
import type { Chiffreur } from '../distant/coffre'
import { budgetEntreePredetection, validerConfigurationPredetection } from '../../shared/predetection/fenetres'
import { CONFIGURATION_PREDETECTION_INITIALE, ErreurPredetection } from '../../shared/predetection/types'
import type { ConfigurationPredetection } from '../../shared/predetection/types'
import type { ReglagesPredetectionPublics } from '../../shared/predetection/api'

interface FichierReglages {
  configuration: ConfigurationPredetection
  revision: string
  cleChiffree?: string
}

/** Le fichier du profil ne contient jamais de clé en clair. */
export class ReglagesPredetection {
  #cleSession: string | undefined
  #urlSession: string | undefined
  constructor(private readonly fichier: string, private readonly chiffreur: Chiffreur) {}

  private fichierLu(): FichierReglages {
    if (!existsSync(this.fichier)) return { configuration: { ...CONFIGURATION_PREDETECTION_INITIALE }, revision: '' }
    try {
      if (statSync(this.fichier).size > 65536) throw new Error()
      const valeur = JSON.parse(readFileSync(this.fichier, 'utf8')) as FichierReglages
      const configuration = validerConfigurationPredetection(valeur.configuration)
      if (valeur.cleChiffree !== undefined && (typeof valeur.cleChiffree !== 'string' || valeur.cleChiffree.length > 32768)) throw new Error()
      if (typeof valeur.revision !== 'string' || valeur.revision.length > 128) throw new Error()
      return { configuration, revision: valeur.revision, cleChiffree: valeur.cleChiffree }
    } catch { throw new ErreurPredetection('configuration') }
  }

  private secret(fichier: FichierReglages): string | undefined {
    if (this.#urlSession === fichier.configuration.urlApi && this.#cleSession) return this.#cleSession
    if (!fichier.cleChiffree || !this.chiffreur.disponible()) return undefined
    try { return this.chiffreur.dechiffre(fichier.cleChiffree) } catch { return undefined }
  }

  lire(): ReglagesPredetectionPublics {
    const fichier = this.fichierLu()
    return {
      configuration: fichier.configuration, revision: fichier.revision,
      clePresente: !!this.secret(fichier), stockageSecurise: this.chiffreur.disponible(),
    }
  }

  enregistrer(valeur: unknown, nouvelleCle?: string): ReglagesPredetectionPublics {
    const configuration = validerConfigurationPredetection(valeur)
    budgetEntreePredetection(configuration)
    let ancien: FichierReglages
    try { ancien = this.fichierLu() }
    catch {
      if (nouvelleCle === undefined) throw new ErreurPredetection('configuration')
      ancien = { configuration: { ...CONFIGURATION_PREDETECTION_INITIALE }, revision: '' }
    }
    const cle = nouvelleCle === undefined
      ? (ancien.configuration.urlApi === configuration.urlApi ? this.secret(ancien) : undefined)
      : nouvelleCle
    if (cle !== undefined && (typeof cle !== 'string' || cle.length > 8192 || /[\u0000-\u0020\u007f]/u.test(cle))) {
      throw new ErreurPredetection('configuration')
    }
    const cleChiffree = cle && this.chiffreur.disponible() ? this.chiffreur.chiffre(cle) : undefined
    const temporaire = `${this.fichier}.${randomUUID()}.tmp`
    try {
      writeFileSync(temporaire, JSON.stringify({ configuration, revision: randomUUID(), ...(cleChiffree ? { cleChiffree } : {}) }), { mode: 0o600, flag: 'wx' })
      renameSync(temporaire, this.fichier)
    } finally { if (existsSync(temporaire)) unlinkSync(temporaire) }
    this.#cleSession = cle || undefined
    this.#urlSession = configuration.urlApi
    return this.lire()
  }

  acces(): { configuration: ConfigurationPredetection; cle: string; revision: string } {
    const fichier = this.fichierLu()
    const configuration = validerConfigurationPredetection(fichier.configuration)
    budgetEntreePredetection(configuration)
    const cle = this.secret(fichier)
    if (!cle) throw new ErreurPredetection('configuration')
    return { configuration, cle, revision: fichier.revision }
  }
}
