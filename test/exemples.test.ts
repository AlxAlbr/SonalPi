import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ExemplesLocaux } from '../src/main/exemples'
import { CorpusStore } from '../src/main/corpusStore'
import type { CorpusFichier, EntretienFichier } from '../src/shared/format'
import { paquetDuMarqueur, type MemoireExemples, type PaquetExempleId } from '../src/shared/exemples'
import { PAQUETS, construirePaquet } from '../scripts/exemples/paquets'

const ressources = join(process.cwd(), 'CorpusTest')
let modeles: string
let racine: string, memoire: MemoireExemples | undefined, service: ExemplesLocaux

// Les paquets sont construits une fois, puis « décompressés » par copie dans chaque test.
beforeAll(() => {
  modeles = mkdtempSync(join(tmpdir(), 'sonal-paquets-'))
  for (const id of PAQUETS) construirePaquet(id, join(modeles, id), ressources)
}, 60_000)
afterAll(() => rmSync(modeles, { recursive: true, force: true }))
beforeEach(() => {
  racine = mkdtempSync(join(tmpdir(), 'sonal-exemples-'))
  memoire = { travaux: [], apprentissages: {}, libres: {} }
  service = new ExemplesLocaux({ lire: () => memoire, ecrire: (m) => { memoire = structuredClone(m) } })
})
afterEach(() => rmSync(racine, { recursive: true, force: true }))

function lire<T>(chemin: string): T { return JSON.parse(readFileSync(chemin, 'utf8')) as T }
/** Simule la décompression de l'archive téléchargée. */
function decompresser(paquet: PaquetExempleId, nom: string = paquet): string {
  const dir = join(racine, nom)
  cpSync(join(modeles, paquet), dir, { recursive: true })
  return dir
}
function ouvrirDepuisExemples(paquet: PaquetExempleId, nom?: string): { dir: string; corpus: CorpusFichier } {
  const dir = decompresser(paquet, nom)
  service.choisirTelecharge(dir, paquet)
  return { dir, corpus: new CorpusStore(dir).ouvrir() }
}

describe('marqueur des corpus exemples téléchargés', () => {
  test.each([
    [{ version: 1, contenu: 'synth' }, 'synth'],
    [{ version: 1, contenu: 'synth-annote' }, 'synth-annote'],
    [{ version: 1, contenu: 'synth', parcours: 'preparation' }, 'preparation'],
    [{ version: 1, contenu: 'synth-annote', parcours: 'organisation' }, 'organisation'],
  ])('reconnaît %j', (marqueur, attendu) => {
    expect(paquetDuMarqueur(marqueur)).toBe(attendu)
  })
  test.each([
    undefined, null, 'synth', [], {},
    { version: 2, contenu: 'synth' },
    { version: 1, contenu: 'autre' },
    { version: 1, contenu: 'synth', parcours: 'analyse' },
    { version: 1, contenu: 'synth-annote', parcours: 'traitement' },
    { version: 1, contenu: 'synth', parcours: 'inconnu' },
  ])('ignore %j', (marqueur) => {
    expect(paquetDuMarqueur(marqueur)).toBeNull()
  })
})

describe('construction des paquets', () => {
  test.each(PAQUETS)('%s porte son marqueur, sans suivi de copie, et ses audios relatifs', (id) => {
    const corpus = lire<CorpusFichier>(join(modeles, id, 'corpus.crp'))
    expect(paquetDuMarqueur(corpus.exemple)).toBe(id)
    expect(corpus.demo).toBeUndefined()
    for (const entretienId of Object.keys(corpus.membership)) {
      const entretien = lire<EntretienFichier>(join(modeles, id, 'entretiens', `${entretienId}.json`))
      expect(entretien.meta.audioRef).toMatch(/^audio\/.+\.mp3$/)
      expect(existsSync(join(modeles, id, entretien.meta.audioRef!))).toBe(true)
    }
  })
  test('les parcours de préparation et de traitement livrent un corpus vide et les fichiers d’exercice', () => {
    for (const id of ['preparation', 'traitement'] as const) {
      const corpus = lire<CorpusFichier>(join(modeles, id, 'corpus.crp'))
      expect(Object.keys(corpus.membership)).toHaveLength(0)
      for (const dossier of ['srt', 'audio', 'docs']) expect(existsSync(join(modeles, id, dossier))).toBe(true)
    }
    const variables = (id: string) => Object.values(lire<CorpusFichier>(join(modeles, id, 'corpus.crp')).variables).map((v) => v.lib)
    expect(variables('preparation')).toEqual([])
    expect(variables('traitement')).toEqual(['Ville'])
  })
  test('les explorations livrent les entretiens importés ou annotés', () => {
    expect(Object.keys(lire<CorpusFichier>(join(modeles, 'synth', 'corpus.crp')).membership)).toHaveLength(4)
    const annote = lire<CorpusFichier>(join(modeles, 'synth-annote', 'corpus.crp'))
    expect(Object.keys(annote.membership)).toHaveLength(4)
    expect(Object.keys(annote.locuteurs)).toHaveLength(9)
  })
  test('refuse un dossier de destination déjà rempli', () => {
    const dir = decompresser('synth')
    expect(() => construirePaquet('synth', dir, ressources)).toThrow('doit être vide')
  })
})

describe('première ouverture d’un corpus téléchargé', () => {
  test('l’ouverture standard reconnaît un parcours et l’enregistre comme démo', () => {
    const dir = decompresser('analyse')
    expect(service.adopter(dir)).toBe(true)
    const corpus = new CorpusStore(dir).ouvrir()
    expect(corpus.demo).toMatchObject({ exemple: 'synth-annote', usage: 'apprentissage', racineSources: '.',
      parcoursApprentissage: 'analyse', parcours: { analyse: { validees: [] } } })
    expect(corpus.exemple).toEqual({ version: 1, contenu: 'synth-annote', parcours: 'analyse' })
    expect(service.estApprentissage(dir)).toBe(true)
    expect(service.etat().apprentissages.analyse).toBe(corpus.demo!.id)
  })
  test('l’ouverture standard reconnaît une exploration libre', () => {
    const dir = decompresser('synth-annote')
    expect(service.adopter(dir)).toBe(true)
    expect(service.estApprentissage(dir)).toBe(false)
    const travail = service.etat().travaux[0]
    expect(travail).toMatchObject({ exemple: 'synth-annote', usage: 'libre', etat: 'pret' })
    expect(service.etat().libres['synth-annote']).toBe(travail.id)
  })
  test('une réouverture ne modifie plus le corpus', () => {
    const dir = decompresser('preparation')
    service.adopter(dir)
    const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
    expect(service.adopter(dir)).toBe(false)
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
  })
  test('un corpus ordinaire n’est ni modifié ni enregistré', () => {
    const dir = join(racine, 'ordinaire')
    new CorpusStore(dir).ouvrir()
    const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
    expect(service.adopter(dir)).toBe(false)
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
    expect(service.etat().travaux).toEqual([])
  })
  test('deux décompressions de la même archive deviennent deux copies distinctes', () => {
    const premiere = ouvrirDepuisExemples('synth', 'premiere')
    const seconde = ouvrirDepuisExemples('synth', 'seconde')
    expect(premiere.corpus.demo!.id).not.toBe(seconde.corpus.demo!.id)
    expect(service.etat().travaux).toHaveLength(2)
    expect(service.etat().libres.synth).toBe(seconde.corpus.demo!.id)
  })
  test('une archive décompressée par-dessus un ancien exemple le remplace', () => {
    const { dir, corpus } = ouvrirDepuisExemples('traitement')
    cpSync(join(modeles, 'traitement'), dir, { recursive: true, force: true })
    expect(service.adopter(dir)).toBe(true)
    const etat = service.etat()
    expect(etat.travaux).toHaveLength(1)
    expect(etat.travaux[0].id).not.toBe(corpus.demo!.id)
    expect(etat.apprentissages.traitement).toBe(etat.travaux[0].id)
  })
  test('un journal actif empêche de préparer le corpus', () => {
    const dir = decompresser('synth')
    writeFileSync(join(dir, '.transaction-fichiers.json'), JSON.stringify({ formatVersion: 5, operation: 'ajout' }))
    const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
    expect(service.adopter(dir)).toBe(false)
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
  })
  test('les fichiers d’exercice se trouvent à côté du corpus', () => {
    const { dir } = ouvrirDepuisExemples('traitement')
    expect(service.dossierSources(dir)).toBe(dir)
    const deplace = join(racine, 'deplace')
    renameSync(dir, deplace)
    expect(service.dossierSources(deplace)).toBe(deplace)
  })
})

describe('ouverture depuis la fenêtre des exemples', () => {
  test('refuse le corpus d’un autre exemple sans le modifier', () => {
    const dir = decompresser('organisation')
    const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
    expect(() => service.choisirTelecharge(dir, 'analyse')).toThrow('« Organiser et exporter »')
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
    expect(service.etat().travaux).toEqual([])
  })
  test('refuse un corpus qui n’est pas un exemple', () => {
    const dir = join(racine, 'ordinaire')
    new CorpusStore(dir).ouvrir()
    expect(() => service.choisirTelecharge(dir, 'synth')).toThrow('pas un corpus exemple')
  })
  test('un nouveau téléchargement remplace la démo du parcours sans effacer l’ancienne', () => {
    const ancienne = ouvrirDepuisExemples('preparation', 'ancienne')
    const nouvelle = ouvrirDepuisExemples('preparation', 'nouvelle')
    const etat = service.etat()
    expect(etat.apprentissages.preparation).toBe(nouvelle.corpus.demo!.id)
    expect(etat.travaux.map((t) => t.id)).toContain(ancienne.corpus.demo!.id)
    expect(existsSync(join(ancienne.dir, 'corpus.crp'))).toBe(true)
  })
  test('rouvrir un corpus déjà suivi le sélectionne sans le modifier', () => {
    const { dir, corpus } = ouvrirDepuisExemples('synth-annote')
    const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
    service.choisirTelecharge(dir, 'synth-annote')
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
    expect(service.etat().libres['synth-annote']).toBe(corpus.demo!.id)
  })
})

describe('suivi des corpus exemples', () => {
  test('une nouvelle session retrouve les accès, les acquis et le contexte sans réécrire le corpus', () => {
    const { dir, corpus } = ouvrirDepuisExemples('traitement')
    const store = new CorpusStore(dir)
    store.marquerDemo({ ...corpus.demo!, parcours: {
      traitement: { validees: ['charger', 'coder'], contexte: { entretienId: 'ent-42' } },
    } })
    const avant = readFileSync(join(dir, 'corpus.crp'))
    const registre = JSON.stringify(memoire)
    const session = new ExemplesLocaux({ lire: () => JSON.parse(registre), ecrire: vi.fn() })
    expect(session.etat().travaux[0].marqueur?.parcours.traitement).toEqual({
      validees: ['charger', 'coder'], contexte: { entretienId: 'ent-42' },
    })
    expect(session.etat().apprentissages.traitement).toBe(corpus.demo!.id)
    expect(readFileSync(join(dir, 'corpus.crp'))).toEqual(avant)
  })
  test.each([
    { mode: 'pas-a-pas', racineSources: '/sources', validees: ['coder'] },
    { exemple: 'synth', usage: 'apprentissage', racineSources: '/sources', parcours: {} },
  ])('ne reconnaît pas un marqueur sans identité actuelle : %j', (demo) => {
    const dir = join(racine, 'non-reconnu')
    const corpus = new CorpusStore(dir).ouvrir()
    writeFileSync(join(dir, 'corpus.crp'), JSON.stringify({ ...corpus, demo }))
    expect(service.reconnaitre(dir)).toBeNull()
    expect(service.etat().travaux).toEqual([])
  })
  test('la réouverture d’un exemple ne réapplique pas son contenu', () => {
    const { dir } = ouvrirDepuisExemples('synth-annote')
    const store = new CorpusStore(dir)
    const id = Object.keys(store.ouvrir().membership)[0]
    store.renommerEntretien(id, 'Titre personnel')
    service.selectionner(dir)
    expect(service.adopter(dir)).toBe(false)
    expect(service.etat().travaux[0].etat).toBe('pret')
    expect(store.ouvrir().membership[id].titre).toBe('Titre personnel')
  })
  test('retrouve un dossier déplacé sans recréer ni changer ses acquis', () => {
    const { dir, corpus } = ouvrirDepuisExemples('preparation', 'ancien')
    const nouveau = join(racine, 'nouveau')
    renameSync(dir, nouveau)
    expect(service.etat().travaux[0].etat).toBe('absent')
    service.rattacher(nouveau, dir)
    expect(service.etat().travaux).toHaveLength(1)
    expect(service.etat().travaux[0].marqueur?.id).toBe(corpus.demo?.id)
    expect(service.etat().travaux[0].dir).toBe(nouveau)
  })
  test('un dossier manquant conserve son accès enregistré', () => {
    const { dir, corpus } = ouvrirDepuisExemples('preparation')
    rmSync(dir, { recursive: true })
    const etat = service.etat()
    expect(etat.travaux).toHaveLength(1)
    expect(etat.travaux[0].etat).toBe('absent')
    expect(etat.apprentissages.preparation).toBe(corpus.demo!.id)
  })
  test('un autre identifiant ne remplace pas le corpus enregistré au même emplacement', () => {
    const { dir, corpus } = ouvrirDepuisExemples('preparation')
    new CorpusStore(dir).marquerDemo({ ...corpus.demo!, id: 'autre-identifiant' })
    expect(() => service.rattacher(dir)).toThrow('ne correspond pas')
    expect(service.etat().apprentissages.preparation).toBe(corpus.demo!.id)
    expect(service.etat().travaux[0].etat).toBe('illisible')
  })
  test('ne déplace pas un accès vers une copie manuelle si le travail original existe encore', () => {
    const { dir } = ouvrirDepuisExemples('preparation', 'original')
    const copie = join(racine, 'copie-manuelle')
    cpSync(dir, copie, { recursive: true })
    expect(() => service.rattacher(copie)).toThrow('déjà associé')
    expect(service.etat().travaux).toHaveLength(1)
    expect(service.etat().travaux[0].dir).toBe(dir)
  })
  test.each([1, 99])('signale une version de corpus %i sans perdre son accès', (formatVersion) => {
    const { dir, corpus } = ouvrirDepuisExemples('preparation')
    writeFileSync(join(dir, 'corpus.crp'), JSON.stringify({ ...corpus, formatVersion }))
    expect(service.etat().travaux[0].etat).toBe('illisible')
    expect(service.etat().travaux[0].dir).toBe(dir)
  })
})

describe('audios référencés relativement au corpus', () => {
  test('les audios livrés avec l’exemple sont lus depuis le dossier du corpus', () => {
    const { dir } = ouvrirDepuisExemples('synth-annote')
    const store = new CorpusStore(dir)
    const audios = Object.values(store.audios()).map((a) => a.audio)
    expect(audios).toHaveLength(4)
    for (const audio of audios) {
      expect(audio!.startsWith(join(dir, 'audio'))).toBe(true)
      expect(store.cheminMediaAbs(audio!)).toBe(audio)
    }
    expect(Object.values(store.verifierAudios())).toEqual(['ok', 'ok', 'ok', 'ok'])
    expect(store.cheminMediaAbs('audio/1Coordinatrice.mp3')).toBe(join(dir, 'audio', '1Coordinatrice.mp3'))
  })
  test('un chemin relatif ne peut pas sortir du dossier du corpus', () => {
    const { dir, corpus } = ouvrirDepuisExemples('synth-annote')
    const id = Object.keys(corpus.membership)[0]
    const chemin = join(dir, 'entretiens', `${id}.json`)
    const entretien = lire<EntretienFichier>(chemin)
    writeFileSync(join(racine, 'externe.mp3'), 'x')
    entretien.meta.audioRef = '../externe.mp3'
    writeFileSync(chemin, JSON.stringify(entretien))
    const store = new CorpusStore(dir)
    expect(store.audios()[id]?.audio ?? null).toBeNull()
    expect(store.cheminMediaAbs('../externe.mp3')).toBeNull()
  })
})
