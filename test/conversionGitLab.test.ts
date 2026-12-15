/**
 *  Conversion d'un corpus local vers un projet GitLab vierge :
 *  les entretiens sont publiés avant `corpus.crp`, les audios vont dans un dossier Nextcloud,
 *  et une conversion interrompue retire ce qu'elle a créé.
 */

import { afterEach, describe, expect, test, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CorpusStore } from '../src/main/corpusStore'
import { lireSourceConversion } from '../src/main/conversionCorpus'
import {
  ErreurProjetNonVierge,
  copierVersGitLab,
  nettoyerConversionGitLab,
  repartirEnCommits,
  verifierProjetVierge,
  type TraceConversionGitLab,
} from '../src/main/conversionGitLab'
import { ClientGitLab, ErreurEcritureGitLab, autorisationOAuth } from '../src/main/gitlab/client'
import type { CorpusFichier, EntretienFichier } from '../src/shared/format'
import { DepotMemoire } from './gitlab/depotMemoire'
import { ServeurWebDAVMemoire } from './webdav/serveurWebdavMemoire'

const dossiers: string[] = []
function dossier(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sonal-conversion-gitlab-'))
  dossiers.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const AUDIO = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x01, 0x02])

/** Corpus local de deux entretiens, dont un avec audio, et des documents du projet. */
function corpusLocal(): { dir: string; store: CorpusStore; avecAudio: string; sansAudio: string } {
  const dir = dossier()
  const store = new CorpusStore(dir)
  store.ouvrir()
  store.poserNom('Enquête été')
  const avecAudio = store.creerEntretienVide('Témoin A').id
  const sansAudio = store.creerEntretienVide('Témoin B').id
  const audio = join(dossier(), 'entretien 1.mp3')
  writeFileSync(audio, AUDIO)
  store.ouvrirEntretienPourEdition(avecAudio)
  expect(store.assignerAudio(avecAudio, audio)).not.toBeNull()
  mkdirSync(join(dir, 'DocsPrepaProjet'))
  writeFileSync(join(dir, 'DocsPrepaProjet', 'consignes.txt'), 'Consignes internes.')
  return { dir, store, avecAudio, sansAudio }
}

function traceVide(): TraceConversionGitLab {
  return { fichiers: [], medias: [] }
}

function lireJson<T>(depot: DepotMemoire, chemin: string): T {
  return JSON.parse(depot.fichiers.get(chemin)!.contenu) as T
}

describe('du poste vers GitLab', () => {
  test('publie les entretiens puis le corpus, et dépose les audios sur Nextcloud', async () => {
    const { dir, store, avecAudio, sansAudio } = corpusLocal()
    const avant = readFileSync(join(dir, 'corpus.crp'), 'utf8')
    const depot = new DepotMemoire()
    const serveur = new ServeurWebDAVMemoire()
    const trace = traceVide()

    const bilan = await copierVersGitLab({
      source: lireSourceConversion(store, dir),
      depot,
      branche: 'main',
      medias: { client: serveur.client(), sousDossier: 'Enquete partagee' },
      dossierDocs: join(dir, 'DocsPrepaProjet'),
      nom: 'Enquête partagée',
      trace,
    })

    expect(bilan).toEqual({ entretiens: 2, audios: 1, audiosNonCopies: [], documents: 0, documentsNonCopies: 1 })
    expect(lireJson<CorpusFichier>(depot, 'corpus.crp').nom).toBe('Enquête partagée')
    const entretien = lireJson<EntretienFichier>(depot, `entretiens/${avecAudio}.json`)
    expect(entretien.meta.audioRef).toBeNull()
    expect(entretien.meta.audioDistant).toEqual({ chemin: 'Enquete partagee/entretien 1.mp3', fournisseur: 'webdav' })
    expect(lireJson<EntretienFichier>(depot, `entretiens/${sansAudio}.json`).meta.audioDistant).toBeUndefined()
    expect(serveur.binaireDe('Enquete partagee/entretien 1.mp3')).toEqual(AUDIO)
    // `corpus.crp` arrive seul, dans le dernier commit.
    expect(depot.commits.at(-1)!.actions.map((a) => a.file_path)).toEqual(['corpus.crp'])
    expect(depot.commits.slice(0, -1).flatMap((c) => c.actions).some((a) => a.file_path === 'corpus.crp')).toBe(false)
    expect(trace.medias).toEqual(['Enquete partagee/entretien 1.mp3'])
    expect(readFileSync(join(dir, 'corpus.crp'), 'utf8')).toBe(avant)
  })

  test('un audio déjà présent dans le dossier Nextcloud n’est pas remplacé', async () => {
    const { dir, store, avecAudio } = corpusLocal()
    const serveur = new ServeurWebDAVMemoire()
    serveur.creerDossierRelatif('Copie')
    serveur.poserBinaire('Copie/entretien 1.mp3', new Uint8Array([1, 2, 3]))
    const depot = new DepotMemoire()

    await copierVersGitLab({
      source: lireSourceConversion(store, dir),
      depot,
      branche: 'main',
      medias: { client: serveur.client(), sousDossier: 'Copie' },
      dossierDocs: null,
      nom: 'Copie',
      trace: traceVide(),
    })

    expect(serveur.binaireDe('Copie/entretien 1.mp3')).toEqual(new Uint8Array([1, 2, 3]))
    expect(lireJson<EntretienFichier>(depot, `entretiens/${avecAudio}.json`).meta.audioDistant?.chemin).toBe('Copie/entretien 1-2.mp3')
    expect(serveur.binaireDe('Copie/entretien 1-2.mp3')).toEqual(AUDIO)
  })

  test('sans dossier pour les audios, rien n’est publié', async () => {
    const { dir, store } = corpusLocal()
    const depot = new DepotMemoire()

    await expect(copierVersGitLab({
      source: lireSourceConversion(store, dir),
      depot,
      branche: 'main',
      medias: null,
      dossierDocs: null,
      nom: 'Copie',
      trace: traceVide(),
    })).rejects.toThrow(/audios/)
    expect(depot.commits).toEqual([])
  })

  test('une conversion interrompue est retirée, le reste du projet est conservé', async () => {
    const { dir, store } = corpusLocal()
    const depot = new DepotMemoire()
    depot.deposerHorsProtocole('README.md', 'Projet')
    const serveur = new ServeurWebDAVMemoire()
    const trace = traceVide()
    depot.avantCommit = (actions) => {
      if (actions.some((a) => a.file_path === 'corpus.crp')) {
        throw new ErreurEcritureGitLab(500, 'service', 'panne')
      }
    }

    await expect(copierVersGitLab({
      source: lireSourceConversion(store, dir),
      depot,
      branche: 'main',
      medias: { client: serveur.client(), sousDossier: 'Copie' },
      dossierDocs: null,
      nom: 'Copie',
      trace,
    })).rejects.toThrow()
    expect([...depot.fichiers.keys()].some((chemin) => chemin.startsWith('entretiens/'))).toBe(true)

    depot.avantCommit = () => {}
    await nettoyerConversionGitLab({ depot, branche: 'main', medias: serveur.client(), trace })

    expect([...depot.fichiers.keys()]).toEqual(['README.md'])
    expect(serveur.binaireDe('Copie/entretien 1.mp3')).toBeUndefined()
  })
})

describe('répartition en commits', () => {
  test('découpe les gros envois sans séparer ni perdre de fichier', () => {
    const contenu = 'x'.repeat(700 * 1024)
    const fichiers = Array.from({ length: 5 }, (_, i) => ({ chemin: `entretiens/e${i}.json`, contenu }))

    const lots = repartirEnCommits('main', fichiers)

    expect(lots.length).toBeGreaterThan(1)
    expect(lots.flat().map((a) => a.file_path)).toEqual(fichiers.map((f) => f.chemin))
  })

  test('un fichier trop gros pour un commit refuse la conversion', () => {
    expect(() => repartirEnCommits('main', [{ chemin: 'corpus.crp', contenu: 'x'.repeat(3 * 1024 * 1024) }])).toThrow()
  })
})

describe('projet vierge', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567'

  /** Client GitLab dont la branche contient les fichiers donnés, ou qui n'a aucune branche. */
  function clientAvec(fichiers: string[] | null): ClientGitLab {
    const fetchImpl = vi.fn(async (entree: string | URL | Request) => {
      const url = new URL(String(entree))
      const json = (valeur: unknown, status = 200) => new Response(JSON.stringify(valeur), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
      if (url.pathname.includes('/repository/branches/')) {
        return fichiers ? json({ commit: { id: SHA } }) : json({ message: '404 Branch Not Found' }, 404)
      }
      if (url.pathname.endsWith('/repository/tree')) {
        return json((fichiers ?? []).map((nom) => ({ id: SHA, name: nom, type: 'blob', path: nom, mode: '100644' })))
      }
      if (url.pathname.endsWith('/projects/42')) return json({ id: 42, empty_repo: true })
      throw new Error(`Requête inattendue : ${url}.`)
    }) as unknown as typeof fetch
    return new ClientGitLab({
      urlInstance: 'https://gitlab.example.org/',
      projetId: 42,
      autorisation: autorisationOAuth('jeton'),
    }, fetchImpl)
  }

  test('admet README, licence et fichiers de configuration Git', async () => {
    await expect(verifierProjetVierge(clientAvec(['README.md', 'LICENSE', '.gitignore']), 'main')).resolves.toBeUndefined()
  })

  test('admet un dépôt sans aucun commit', async () => {
    await expect(verifierProjetVierge(clientAvec(null), 'main')).resolves.toBeUndefined()
  })

  test('refuse un projet qui contient déjà des données', async () => {
    await expect(verifierProjetVierge(clientAvec(['README.md', 'corpus.crp']), 'main'))
      .rejects.toBeInstanceOf(ErreurProjetNonVierge)
  })
})
