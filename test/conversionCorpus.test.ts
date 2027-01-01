/**
 *  Conversion d'un corpus entre le poste et Nextcloud :
 *  la copie reprend entretiens, audios et documents du projet ;
 *  l'original n'est jamais modifié ;
 *  un dossier existant n'est jamais réutilisé ni écrasé.
 */

import { afterEach, describe, expect, test } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CorpusStore } from '../src/main/corpusStore'
import { PublieurCorpus } from '../src/main/distant/publication'
import { ClientWebDAV } from '../src/main/webdav/client'
import {
  ErreurDossierExistant,
  copierVersLocal,
  copierVersNextcloud,
  dossierDistantExiste,
  lireSourceConversion,
  type AccesCorpusDistant,
} from '../src/main/conversionCorpus'
import type { CorpusFichier, EntretienFichier } from '../src/shared/format'
import { ServeurWebDAVMemoire } from './webdav/serveurWebdavMemoire'

const dossiers: string[] = []
function dossier(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-conversion-'))
  dossiers.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Octets non UTF-8 : le banc les conserve comme un vrai fichier binaire. */
const AUDIO = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x01, 0x02])

/** Corpus local de deux entretiens, dont un avec audio, et des documents du projet. */
function corpusLocal(): { dir: string; store: CorpusStore; avecAudio: string; sansAudio: string } {
  const dir = dossier()
  const sources = dossier()
  const store = new CorpusStore(dir)
  store.ouvrir()
  store.poserNom('Enquête été')
  const avecAudio = store.creerEntretienVide('Témoin A').id
  const sansAudio = store.creerEntretienVide('Témoin B').id
  const audio = join(sources, 'entretien 1.mp3')
  writeFileSync(audio, AUDIO)
  store.ouvrirEntretienPourEdition(avecAudio)
  expect(store.assignerAudio(avecAudio, audio)).not.toBeNull()
  mkdirSync(join(dir, 'DocsPrepaProjet', 'Guides'), { recursive: true })
  writeFileSync(join(dir, 'DocsPrepaProjet', 'consignes.txt'), 'Consignes internes.')
  writeFileSync(join(dir, 'DocsPrepaProjet', 'Guides', 'guide.txt'), 'Guide d’entretien.')
  return { dir, store, avecAudio, sansAudio }
}

async function racineVide(serveur: ServeurWebDAVMemoire): Promise<void> {
  await new PublieurCorpus({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, serveur.fetch).preparerRacine()
}

/** Accès au corpus Nextcloud : documents et audios viennent du même dossier. */
function acces(client: ClientWebDAV): AccesCorpusDistant {
  return {
    documents: client,
    telechargerAudio: (reference, destination) => client.getBinaireFichier(reference.chemin, destination),
  }
}

function lireJson<T>(serveur: ServeurWebDAVMemoire, chemin: string): T {
  return JSON.parse(serveur.contenuDe(chemin)!) as T
}

describe('du poste vers Nextcloud', () => {
  test('copie le corpus, ses audios et ses documents, sans toucher l’original', async () => {
    const { dir, store, avecAudio, sansAudio } = corpusLocal()
    const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
    const serveur = new ServeurWebDAVMemoire()
    await racineVide(serveur)

    const bilan = await copierVersNextcloud({
      source: lireSourceConversion(store, dir),
      dossierDocs: join(dir, 'DocsPrepaProjet'),
      client: serveur.client(),
      nom: 'Enquête partagée',
    })

    expect(bilan).toEqual({ entretiens: 2, audios: 1, audiosNonCopies: [], documents: 2, documentsNonCopies: 0 })
    const corpus = lireJson<CorpusFichier>(serveur, 'corpus.crp')
    expect(corpus.nom).toBe('Enquête partagée')
    expect(Object.keys(corpus.membership).sort()).toEqual([avecAudio, sansAudio].sort())
    const entretien = lireJson<EntretienFichier>(serveur, `entretiens/${avecAudio}.json`)
    expect(entretien.meta.audioRef).toBeNull()
    expect(entretien.meta.audioDistant).toEqual({ chemin: 'medias/entretien 1.mp3', fournisseur: 'webdav', taille: AUDIO.byteLength })
    expect(serveur.binaireDe('medias/entretien 1.mp3')).toEqual(AUDIO)
    expect(lireJson<EntretienFichier>(serveur, `entretiens/${sansAudio}.json`).meta.audioDistant).toBeUndefined()
    expect(serveur.contenuDe('DocsPrepaProjet/consignes.txt')).toBe('Consignes internes.')
    expect(serveur.contenuDe('DocsPrepaProjet/Guides/guide.txt')).toBe('Guide d’entretien.')
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
  })

  test('deux audios homonymes reçoivent des noms distincts', async () => {
    const { dir, store, sansAudio } = corpusLocal()
    const autre = join(dossier(), 'Entretien 1.mp3')
    writeFileSync(autre, new Uint8Array([0xff, 0xfe, 0x00]))
    store.ouvrirEntretienPourEdition(sansAudio)
    store.assignerAudio(sansAudio, autre)
    const serveur = new ServeurWebDAVMemoire()
    await racineVide(serveur)

    await copierVersNextcloud({ source: lireSourceConversion(store, dir), dossierDocs: null, client: serveur.client(), nom: 'Copie' })

    const chemins = [
      lireJson<EntretienFichier>(serveur, `entretiens/${sansAudio}.json`).meta.audioDistant?.chemin,
      ...Object.keys(lireJson<CorpusFichier>(serveur, 'corpus.crp').membership)
        .map((id) => lireJson<EntretienFichier>(serveur, `entretiens/${id}.json`).meta.audioDistant?.chemin),
    ]
    expect(new Set(chemins)).toEqual(new Set(['medias/entretien 1.mp3', 'medias/Entretien 1-2.mp3']))
  })

  test('un audio introuvable est signalé, la copie se fait quand même', async () => {
    const { dir, store, avecAudio } = corpusLocal()
    const source = lireSourceConversion(store, dir)
    delete source.audios[avecAudio]
    const serveur = new ServeurWebDAVMemoire()
    await racineVide(serveur)

    const bilan = await copierVersNextcloud({ source, dossierDocs: null, client: serveur.client(), nom: 'Copie' })

    expect(bilan.audiosNonCopies).toEqual(['Témoin A'])
    expect(serveur.contenuDe('corpus.crp')).toBeDefined()
  })

  test('le dossier visé est reconnu quand il existe déjà', async () => {
    const serveur = new ServeurWebDAVMemoire()
    await racineVide(serveur)
    serveur.creerDossierRelatif('Enquête')
    expect(await dossierDistantExiste(serveur.client(), 'enquête')).toBe(true)
    expect(await dossierDistantExiste(serveur.client(), 'Autre')).toBe(false)
  })

  test('une opération sur les pseudonymes en cours empêche la conversion', () => {
    const { dir, store } = corpusLocal()
    const corpus = JSON.parse(readFileSync(join(dir, 'corpus.crp'), 'utf8')) as CorpusFichier
    corpus.suppressionAnon = { operationId: 'op', regleId: 'r' }
    writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(corpus))
    expect(() => lireSourceConversion(store, dir)).toThrow(/pseudonymes/)
  })
})

describe('de Nextcloud vers le poste', () => {
  /** Corpus publié sur le banc, et copie de travail locale sans ses audios. */
  async function corpusDistant(): Promise<{ serveur: ServeurWebDAVMemoire; miroir: string; store: CorpusStore; avecAudio: string }> {
    const local = corpusLocal()
    const serveur = new ServeurWebDAVMemoire()
    await racineVide(serveur)
    await copierVersNextcloud({
      source: lireSourceConversion(local.store, local.dir),
      dossierDocs: join(local.dir, 'DocsPrepaProjet'),
      client: serveur.client(),
      nom: 'Enquête partagée',
    })
    const miroir = dossier()
    mkdirSync(join(miroir, 'entretiens'))
    writeFileSync(join(miroir, 'corpus.crp'), serveur.contenuDe('corpus.crp')!)
    for (const id of Object.keys(lireJson<CorpusFichier>(serveur, 'corpus.crp').membership)) {
      writeFileSync(join(miroir, 'entretiens', `${id}.json`), serveur.contenuDe(`entretiens/${id}.json`)!)
    }
    return { serveur, miroir, store: new CorpusStore(miroir), avecAudio: local.avecAudio }
  }

  test('télécharge les audios absents et les documents, puis référence les copies locales', async () => {
    const { serveur, miroir, store, avecAudio } = await corpusDistant()
    const dirCible = join(dossier(), 'Enquête locale')

    const bilan = await copierVersLocal({
      source: lireSourceConversion(store, miroir),
      acces: acces(serveur.client()),
      dirCible,
      nom: 'Enquête locale',
    })

    expect(bilan).toEqual({ entretiens: 2, audios: 1, audiosNonCopies: [], documents: 2, documentsNonCopies: 0 })
    const corpus = JSON.parse(readFileSync(join(dirCible, 'corpus.crp'), 'utf8')) as CorpusFichier
    expect(corpus.nom).toBe('Enquête locale')
    const entretien = JSON.parse(readFileSync(join(dirCible, 'entretiens', `${avecAudio}.json`), 'utf8')) as EntretienFichier
    expect(entretien.meta.audioDistant).toBeUndefined()
    expect(entretien.meta.audioRef).toBe(join(dirCible, 'medias', 'entretien 1.mp3'))
    expect(new Uint8Array(readFileSync(entretien.meta.audioRef!))).toEqual(AUDIO)
    expect(readFileSync(join(dirCible, 'DocsPrepaProjet', 'Guides', 'guide.txt'), 'utf8')).toBe('Guide d’entretien.')
    // La copie s'ouvre comme un corpus local ordinaire.
    expect(new CorpusStore(dirCible).ouvrir().nom).toBe('Enquête locale')
    // Aucun dossier de préparation ne reste à côté de la copie.
    expect(readdirSync(join(dirCible, '..'))).toEqual(['Enquête locale'])
  })

  test('refuse un dossier existant sans rien y écrire', async () => {
    const { serveur, miroir, store } = await corpusDistant()
    const dirCible = join(dossier(), 'Existant')
    mkdirSync(dirCible)

    await expect(copierVersLocal({
      source: lireSourceConversion(store, miroir),
      acces: acces(serveur.client()),
      dirCible,
      nom: 'Existant',
    })).rejects.toBeInstanceOf(ErreurDossierExistant)
    expect(readdirSync(dirCible)).toEqual([])
  })

  test('un échec du serveur ne laisse aucun dossier', async () => {
    const { serveur, miroir, store } = await corpusDistant()
    const parent = dossier()
    const dirCible = join(parent, 'Copie')
    const fetchEnPanne: typeof serveur.fetch = async (entree, init) => {
      if (new Request(entree, init).method === 'PROPFIND') return new Response('panne', { status: 500 })
      return serveur.fetch(entree, init)
    }
    const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, fetchEnPanne)

    await expect(copierVersLocal({ source: lireSourceConversion(store, miroir), acces: acces(client), dirCible, nom: 'Copie' })).rejects.toThrow()
    expect(existsSync(dirCible)).toBe(false)
    expect(readdirSync(parent)).toEqual([])
  })

  test('une double conversion redonne le même contenu', async () => {
    const { serveur, miroir, store, avecAudio } = await corpusDistant()
    const dirCible = join(dossier(), 'Retour')
    await copierVersLocal({ source: lireSourceConversion(store, miroir), acces: acces(serveur.client()), dirCible, nom: 'Retour' })
    const copie = new CorpusStore(dirCible)
    const second = new ServeurWebDAVMemoire()
    await racineVide(second)

    await copierVersNextcloud({ source: lireSourceConversion(copie, dirCible), dossierDocs: join(dirCible, 'DocsPrepaProjet'), client: second.client(), nom: 'Retour en ligne' })

    expect(lireJson<EntretienFichier>(second, `entretiens/${avecAudio}.json`).meta.audioDistant?.chemin).toBe('medias/entretien 1.mp3')
    expect(second.binaireDe('medias/entretien 1.mp3')).toEqual(AUDIO)
    expect(lireJson<CorpusFichier>(second, 'corpus.crp').nom).toBe('Retour en ligne')
  })
})
