import { afterEach, describe, expect, test } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ReglagesPredetection } from '../src/main/predetection/reglages'
import { CONFIGURATION_PREDETECTION_INITIALE } from '../src/shared/predetection/types'

const dossiers: string[] = []
afterEach(() => dossiers.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))
const configuration = { ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'synthétique' }
function banc(disponible: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'predetection-reglages-')); dossiers.push(dir)
  const fichier = join(dir, 'predetection-ia.json')
  const chiffreur = {
    disponible: () => disponible,
    chiffre: (s: string) => Buffer.from(s).toString('base64'),
    dechiffre: (s: string) => Buffer.from(s, 'base64').toString('utf8'),
  }
  return { fichier, chiffreur, reglages: new ReglagesPredetection(fichier, chiffreur) }
}

describe('réglages IA propres au profil', () => {
  test('un profil vierge ne contient aucun secret ni modèle imposé', () => {
    expect(banc(false).reglages.lire()).toEqual({ configuration: CONFIGURATION_PREDETECTION_INITIALE, clePresente: false, stockageSecurise: false, revision: '' })
  })

  test('sans trousseau sûr, la clé reste en mémoire et ne survit pas à une nouvelle instance', () => {
    const b = banc(false)
    expect(b.reglages.enregistrer(configuration, 'secret-synthetique')).toMatchObject({ clePresente: true, stockageSecurise: false })
    expect(b.reglages.acces().cle).toBe('secret-synthetique')
    expect(readFileSync(b.fichier, 'utf8')).not.toContain('secret-synthetique')
    expect(JSON.stringify(b.reglages)).not.toContain('secret-synthetique')
    expect(new ReglagesPredetection(b.fichier, b.chiffreur).lire().clePresente).toBe(false)
    expect(() => new ReglagesPredetection(b.fichier, b.chiffreur).acces()).toThrow()
    if (process.platform !== 'win32') expect(statSync(b.fichier).mode & 0o777).toBe(0o600)
  })

  test('avec trousseau, le fichier ne contient que le secret chiffré', () => {
    const b = banc(true)
    b.reglages.enregistrer(configuration, 'secret-synthetique')
    expect(readFileSync(b.fichier, 'utf8')).not.toContain('secret-synthetique')
    expect(new ReglagesPredetection(b.fichier, b.chiffreur).acces().cle).toBe('secret-synthetique')
    expect(b.reglages.lire()).not.toHaveProperty('cle')
    expect(b.reglages.lire()).not.toHaveProperty('cleChiffree')
  })

  test('un changement de modèle conserve la clé, un changement de service ne la réutilise jamais', () => {
    const b = banc(true)
    b.reglages.enregistrer(configuration, 'secret-synthetique')
    b.reglages.enregistrer({ ...configuration, modele: 'autre-modele' })
    expect(b.reglages.acces().cle).toBe('secret-synthetique')
    b.reglages.enregistrer({ ...configuration, urlApi: 'https://autre-service.test/api' })
    expect(b.reglages.lire().clePresente).toBe(false)
    expect(() => b.reglages.acces()).toThrow()
    expect(readFileSync(b.fichier, 'utf8')).not.toContain('cleChiffree')
  })

  test('permet d’oublier explicitement une clé', () => {
    const b = banc(true)
    b.reglages.enregistrer(configuration, 'secret-synthetique')
    expect(b.reglages.enregistrer(configuration, '').clePresente).toBe(false)
  })

  test('un échec de déchiffrement ne provoque aucun repli sur une clé en clair', () => {
    const b = banc(true)
    b.reglages.enregistrer(configuration, 'secret-synthetique')
    const r = new ReglagesPredetection(b.fichier, { ...b.chiffreur, dechiffre: () => { throw new Error('déchiffrement') } })
    expect(r.lire().clePresente).toBe(false)
    expect(() => r.acces()).toThrow()
  })

  test('refuse une configuration corrompue mais permet de la remplacer avec une nouvelle clé', () => {
    const b = banc(false)
    writeFileSync(b.fichier, '{invalide')
    expect(() => b.reglages.lire()).toThrow()
    expect(() => b.reglages.enregistrer(configuration)).toThrow()
    expect(b.reglages.enregistrer(configuration, 'nouvelle-cle').clePresente).toBe(true)
  })
})
