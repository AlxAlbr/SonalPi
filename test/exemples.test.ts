import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ExemplesLocaux } from '../src/main/exemples'
import { CorpusStore } from '../src/main/corpusStore'
import type { CorpusFichier, EntretienFichier, ParcoursId } from '../src/shared/format'
import { exempleRequis, paquetDuMarqueur, type ExempleId, type MemoireExemples } from '../src/shared/exemples'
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
  service = nouveauService(() => memoire)
})
afterEach(() => rmSync(racine, { recursive: true, force: true }))

const ressourcesPreparation = join(process.cwd(), 'ressources', 'parcoursPreparation')
function nouveauService(lire: () => MemoireExemples | undefined, ecrire = (m: MemoireExemples) => { memoire = structuredClone(m) }): ExemplesLocaux {
  return new ExemplesLocaux({ documents: join(racine, 'Documents'), ressourcesPreparation, lire, ecrire })
}
function lire<T>(chemin: string): T { return JSON.parse(readFileSync(chemin, 'utf8')) as T }
/** Simule la décompression de l'archive téléchargée. */
function decompresser(paquet: ExempleId, nom: string = paquet): string {
  const dir = join(racine, nom)
  cpSync(join(modeles, paquet), dir, { recursive: true })
  return dir
}
function ouvrirDepuisExemples(paquet: ExempleId, nom?: string): { dir: string; corpus: CorpusFichier } {
  const dir = decompresser(paquet, nom)
  service.choisirTelecharge(dir, paquet)
  return { dir, corpus: new CorpusStore(dir).ouvrir() }
}
/** Prépare la démo d'un parcours comme le fait l'accueil, en téléchargeant son exemple au besoin. */
function preparerDemo(parcours: ParcoursId, nom: string = parcours): { dir: string; corpus: CorpusFichier } {
  const requis = exempleRequis(parcours)
  if (requis && !service.etat().libres[requis]) ouvrirDepuisExemples(requis, `telecharge-${requis}`)
  const dir = join(racine, nom)
  const installation = service.preparerParcours(dir, parcours)
  try { installation.publier() } finally { installation.nettoyer() }
  service.selectionner(dir)
  return { dir, corpus: new CorpusStore(dir).ouvrir() }
}

describe('marqueur des corpus exemples téléchargés', () => {
  test.each([
    [{ version: 1, contenu: 'synth' }, 'synth'],
    [{ version: 1, contenu: 'synth-annote' }, 'synth-annote'],
  ])('reconnaît %j', (marqueur, attendu) => {
    expect(paquetDuMarqueur(marqueur)).toBe(attendu)
  })
  test.each([
    undefined, null, 'synth', [], {},
    { version: 2, contenu: 'synth' },
    { version: 1, contenu: 'autre' },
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
  test('seuls les deux exemples sont téléchargeables', () => {
    expect(PAQUETS).toEqual(['synth', 'synth-annote'])
  })
  test('« Entretiens à coder » livre aussi les fichiers d’exercice du parcours d’import', () => {
    for (const dossier of ['srt', 'audio', 'docs']) expect(existsSync(join(modeles, 'synth', dossier))).toBe(true)
    expect(existsSync(join(modeles, 'synth', 'docs', 'Guide-entretien-demo.txt'))).toBe(true)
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
  test('l’ouverture standard reconnaît une exploration libre', () => {
    const dir = decompresser('synth-annote')
    expect(service.adopter(dir)).toBe(true)
    expect(service.estApprentissage(dir)).toBe(false)
    const travail = service.etat().travaux[0]
    expect(travail).toMatchObject({ exemple: 'synth-annote', usage: 'libre', etat: 'pret' })
    expect(service.etat().libres['synth-annote']).toBe(travail.id)
  })
  test('une réouverture ne modifie plus le corpus', () => {
    const dir = decompresser('synth')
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
    const { dir, corpus } = ouvrirDepuisExemples('synth')
    cpSync(join(modeles, 'synth'), dir, { recursive: true, force: true })
    expect(service.adopter(dir)).toBe(true)
    const etat = service.etat()
    expect(etat.travaux).toHaveLength(1)
    expect(etat.travaux[0].id).not.toBe(corpus.demo!.id)
    expect(etat.libres.synth).toBe(etat.travaux[0].id)
  })
  test('un journal actif empêche de préparer le corpus', () => {
    const dir = decompresser('synth')
    writeFileSync(join(dir, '.transaction-fichiers.json'), JSON.stringify({ formatVersion: 5, operation: 'ajout' }))
    const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
    expect(service.adopter(dir)).toBe(false)
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
  })
  test('les fichiers d’exercice se trouvent à côté du corpus', () => {
    const { dir } = ouvrirDepuisExemples('synth')
    expect(service.dossierSources(dir)).toBe(dir)
    const deplace = join(racine, 'deplace')
    renameSync(dir, deplace)
    expect(service.dossierSources(deplace)).toBe(deplace)
  })
})

describe('ouverture depuis la fenêtre des exemples', () => {
  test('refuse le corpus d’un autre exemple sans le modifier', () => {
    const dir = decompresser('synth-annote')
    const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
    expect(() => service.choisirTelecharge(dir, 'synth')).toThrow('« Entretiens déjà codés »')
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
    expect(service.etat().travaux).toEqual([])
  })
  test('refuse un corpus qui n’est pas un exemple', () => {
    const dir = join(racine, 'ordinaire')
    new CorpusStore(dir).ouvrir()
    expect(() => service.choisirTelecharge(dir, 'synth')).toThrow('pas un corpus exemple')
  })
  test('une nouvelle démo remplace celle du parcours sans effacer l’ancienne', () => {
    const ancienne = preparerDemo('preparation', 'ancienne')
    const nouvelle = preparerDemo('preparation', 'nouvelle')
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
    const { dir, corpus } = preparerDemo('traitement')
    const store = new CorpusStore(dir)
    store.marquerDemo({ ...corpus.demo!, parcours: {
      traitement: { validees: ['charger', 'coder'], contexte: { entretienId: 'ent-42' } },
    } })
    const avant = readFileSync(join(dir, 'corpus.crp'))
    const registre = JSON.stringify(memoire)
    const session = nouveauService(() => JSON.parse(registre), vi.fn())
    expect(session.etat().travaux.find((t) => t.dir === dir)?.marqueur?.parcours.traitement).toEqual({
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
    const { dir, corpus } = preparerDemo('preparation', 'ancien')
    const nouveau = join(racine, 'nouveau')
    renameSync(dir, nouveau)
    expect(service.etat().travaux[0].etat).toBe('absent')
    service.rattacher(nouveau, dir)
    expect(service.etat().travaux).toHaveLength(1)
    expect(service.etat().travaux[0].marqueur?.id).toBe(corpus.demo?.id)
    expect(service.etat().travaux[0].dir).toBe(nouveau)
  })
  test('un dossier manquant conserve son accès enregistré', () => {
    const { dir, corpus } = preparerDemo('preparation')
    rmSync(dir, { recursive: true })
    const etat = service.etat()
    expect(etat.travaux).toHaveLength(1)
    expect(etat.travaux[0].etat).toBe('absent')
    expect(etat.apprentissages.preparation).toBe(corpus.demo!.id)
  })
  test('un autre identifiant ne remplace pas le corpus enregistré au même emplacement', () => {
    const { dir, corpus } = preparerDemo('preparation')
    new CorpusStore(dir).marquerDemo({ ...corpus.demo!, id: 'autre-identifiant' })
    expect(() => service.rattacher(dir)).toThrow('ne correspond pas')
    expect(service.etat().apprentissages.preparation).toBe(corpus.demo!.id)
    expect(service.etat().travaux[0].etat).toBe('illisible')
  })
  test('ne déplace pas un accès vers une copie manuelle si le travail original existe encore', () => {
    const { dir } = preparerDemo('preparation', 'original')
    const copie = join(racine, 'copie-manuelle')
    cpSync(dir, copie, { recursive: true })
    expect(() => service.rattacher(copie)).toThrow('déjà associé')
    expect(service.etat().travaux).toHaveLength(1)
    expect(service.etat().travaux[0].dir).toBe(dir)
  })
  test.each([1, 99])('signale une version de corpus %i sans perdre son accès', (formatVersion) => {
    const { dir, corpus } = preparerDemo('preparation')
    writeFileSync(join(dir, 'corpus.crp'), JSON.stringify({ ...corpus, formatVersion }))
    expect(service.etat().travaux[0].etat).toBe('illisible')
    expect(service.etat().travaux[0].dir).toBe(dir)
  })
})

describe('démos des parcours', () => {
  test('« Préparer et suivre » ne demande aucun téléchargement', () => {
    const { dir, corpus } = preparerDemo('preparation')
    expect(service.etat().travaux).toHaveLength(1)
    expect(Object.keys(corpus.membership)).toHaveLength(0)
    expect(corpus.nom).toBe('Préparer et suivre')
    expect(corpus.exemple).toBeUndefined()
    expect(corpus.demo).toMatchObject({ usage: 'apprentissage', racineSources: '.', parcoursApprentissage: 'preparation',
      parcours: { preparation: { validees: [] } } })
    expect(existsSync(join(dir, 'docs', 'Guide-entretien-demo.txt'))).toBe(true)
    expect(service.dossierSources(dir)).toBe(dir)
  })
  test.each(['traitement', 'analyse', 'organisation'] as const)('« %s » exige d’abord son exemple téléchargé', (parcours) => {
    const dir = join(racine, 'demo')
    expect(() => service.preparerParcours(dir, parcours)).toThrow('Téléchargez-le d’abord')
    expect(existsSync(dir)).toBe(false)
  })
  test('l’import part d’un corpus vide qui puise dans la copie « Entretiens à coder »', () => {
    const exemple = ouvrirDepuisExemples('synth', 'exemple')
    const { dir, corpus } = preparerDemo('traitement')
    expect(Object.keys(corpus.membership)).toHaveLength(0)
    expect(Object.values(corpus.variables).map((v) => v.lib)).toEqual(['Ville'])
    expect(corpus.demo).toMatchObject({ exemple: 'synth', racineSources: exemple.dir, parcoursApprentissage: 'traitement' })
    expect(service.dossierSources(dir)).toBe(exemple.dir)
    expect(existsSync(join(dir, 'srt'))).toBe(false)
  })
  test('l’analyse reçoit sa propre copie, sans toucher à la copie d’exploration', () => {
    const exemple = ouvrirDepuisExemples('synth-annote', 'exemple')
    const avant = readFileSync(join(exemple.dir, 'corpus.crp'), 'utf8')
    const { dir, corpus } = preparerDemo('analyse')
    expect(readFileSync(join(exemple.dir, 'corpus.crp'), 'utf8')).toBe(avant)
    expect(corpus.demo!.id).not.toBe(exemple.corpus.demo!.id)
    expect(corpus.demo).toMatchObject({ exemple: 'synth-annote', usage: 'apprentissage', racineSources: '.', parcoursApprentissage: 'analyse' })
    expect(Object.keys(corpus.membership)).toHaveLength(4)
    expect(Object.values(new CorpusStore(dir).verifierAudios())).toEqual(['ok', 'ok', 'ok', 'ok'])
    const etat = service.etat()
    expect(etat.apprentissages.analyse).toBe(corpus.demo!.id)
    expect(etat.libres['synth-annote']).toBe(exemple.corpus.demo!.id)
  })
  test('la démo vient de la copie d’exploration utilisée en dernier', () => {
    ouvrirDepuisExemples('synth', 'premiere')
    const seconde = ouvrirDepuisExemples('synth', 'seconde')
    expect(preparerDemo('traitement').corpus.demo!.racineSources).toBe(seconde.dir)
  })
  test('refuse un dossier déjà rempli ou déjà suivi', () => {
    const exemple = ouvrirDepuisExemples('synth-annote', 'exemple')
    const rempli = join(racine, 'rempli')
    mkdirSync(rempli)
    writeFileSync(join(rempli, 'note.txt'), 'x')
    expect(() => service.preparerParcours(rempli, 'analyse')).toThrow('contient déjà des fichiers')
    expect(() => service.preparerParcours(join(exemple.dir, 'demo'), 'analyse')).toThrow('déjà utilisé')
  })
  test('une modification inachevée de la copie d’exemple empêche la préparation', () => {
    const exemple = ouvrirDepuisExemples('synth-annote', 'exemple')
    writeFileSync(join(exemple.dir, '.transaction-fichiers.json'), '{}')
    expect(() => service.preparerParcours(join(racine, 'demo'), 'analyse')).toThrow('encore en cours')
  })
  test('propose un emplacement par parcours dans les documents', () => {
    expect(service.etat().emplacementsApprentissage.analyse).toBe(join(racine, 'Documents', 'Sonal', 'Apprentissage', 'Analyser_et_interpreter'))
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

describe('suppression d’une copie', () => {
  const corbeille = () => vi.fn(async (dir: string) => { rmSync(dir, { recursive: true, force: true }) })
  test('efface le dossier et rend la copie suivante « dernière utilisée »', async () => {
    const premiere = ouvrirDepuisExemples('synth', 'premiere')
    const seconde = ouvrirDepuisExemples('synth', 'seconde')
    const effacer = corbeille()
    await service.supprimer(seconde.dir, effacer)
    expect(effacer).toHaveBeenCalledWith(seconde.dir)
    expect(existsSync(seconde.dir)).toBe(false)
    expect(service.etat().travaux.map((t) => t.id)).toEqual([premiere.corpus.demo!.id])
    expect(service.etat().libres.synth).toBe(premiere.corpus.demo!.id)
  })
  test('la dernière copie supprimée libère l’exemple', async () => {
    const { dir } = ouvrirDepuisExemples('synth-annote')
    await service.supprimer(dir, corbeille())
    expect(service.etat().travaux).toEqual([])
    expect(service.etat().libres['synth-annote']).toBeUndefined()
  })
  test('une démo de parcours supprimée libère son parcours', async () => {
    const { dir } = preparerDemo('analyse')
    await service.supprimer(dir, corbeille())
    expect(service.etat().apprentissages.analyse).toBeUndefined()
  })
  test('un dossier introuvable est seulement retiré de la liste', async () => {
    const { dir } = ouvrirDepuisExemples('synth')
    rmSync(dir, { recursive: true })
    const effacer = corbeille()
    await service.supprimer(dir, effacer)
    expect(effacer).not.toHaveBeenCalled()
    expect(service.etat().travaux).toEqual([])
  })
  test('un dossier qui porte un autre corpus n’est pas effacé', async () => {
    const { dir, corpus } = ouvrirDepuisExemples('synth')
    writeFileSync(join(dir, 'corpus.crp'), JSON.stringify({ ...corpus, demo: { ...corpus.demo!, id: 'autre' } }))
    const effacer = corbeille()
    await expect(service.supprimer(dir, effacer)).rejects.toThrow('n’a pas été supprimé')
    expect(effacer).not.toHaveBeenCalled()
    expect(existsSync(join(dir, 'corpus.crp'))).toBe(true)
    expect(service.etat().travaux).toHaveLength(1)
  })
  test('l’échec de la corbeille conserve la copie dans la liste', async () => {
    const { dir } = ouvrirDepuisExemples('synth')
    await expect(service.supprimer(dir, async () => { throw new Error('corbeille indisponible') })).rejects.toThrow('corbeille')
    expect(service.etat().travaux).toHaveLength(1)
  })
})
