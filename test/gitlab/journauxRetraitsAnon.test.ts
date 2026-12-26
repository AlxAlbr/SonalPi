import { afterEach, describe, expect, test, vi } from 'vitest'
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as fichiers from '../../src/main/distant/fichiersSuivi'
import { DissociationsAnonGitLab } from '../../src/main/gitlab/dissociationsAnon'
import { SuppressionsAnonGitLab } from '../../src/main/gitlab/suppressionsAnon'
import { RetraitsVarianteAnonGitLab } from '../../src/main/gitlab/retraitsVarianteAnon'
import { fixtureSuppressionAnonGitLab } from '../fixtures/suppressionAnonGitLab'
import { fixtureRetraitVarianteAnonGitLab } from '../fixtures/retraitVarianteAnonGitLab'
import { ancienJournalRetrait, cheminPlanRetrait, lirePlanRetrait } from '../fixtures/journalRetraitGitLab'

const dossiers: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dossiers.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const gestes = ['dissociation', 'suppression', 'retrait-variante'] as const
function banc(geste: typeof gestes[number]) {
  const b = geste === 'retrait-variante' ? fixtureRetraitVarianteAnonGitLab(dossiers) : fixtureSuppressionAnonGitLab(dossiers)
  const chemin = join(b.dir, `.${geste}-anon-gitlab.json`)
  const creer = () => {
    const sessions = () => b.sessions
    if (geste === 'retrait-variante') return new RetraitsVarianteAnonGitLab(b.options, sessions)
    if (geste === 'suppression') return new SuppressionsAnonGitLab(b.options, sessions)
    return new DissociationsAnonGitLab(b.options, sessions)
  }
  const service = geste === 'dissociation' ? new DissociationsAnonGitLab(b.options, () => b.sessions) : b.service
  const demarrer = async () => {
    const apercu = service instanceof DissociationsAnonGitLab ? await service.preparer({ regleId: 'personne' }) : await b.preparer()
    return service.appliquer(apercu.token, true)
  }
  const reprendre = async (s = creer()) => s.appliquer((await s.preparerReprise(s.lireSuivi()!.operationId)).token, true)
  const commits = () => b.depot.commits.filter(c => c.actions.some(a => a.action === 'update' && a.file_path.startsWith('racine/')))
  const plans = () => readdirSync(b.dir).filter(n => n.includes('.plan-'))
  return { ...b, chemin, service, creer, demarrer, reprendre, commits, plans }
}

describe.each(gestes)('suivi privé GitLab : %s', geste => {
  test.each(['absent', 'altéré', 'progression', 'copie falsifiée'])('refus avant toute poursuite : %s', async cas => {
    const b = banc(geste); b.sessions.push('e2')
    expect((await b.demarrer()).statut).toBe('partiel')
    const fichier = cheminPlanRetrait(b.chemin), etat = JSON.parse(readFileSync(b.chemin, 'utf8'))
    expect(etat.version).toBe(2); expect(etat.cibles[0]).not.toHaveProperty('apres')
    if (process.platform !== 'win32') expect(statSync(fichier).mode & 0o777).toBe(0o600)
    if (cas === 'absent') rmSync(fichier)
    if (cas === 'altéré') writeFileSync(fichier, '{}')
    if (cas === 'progression') {
      etat.cibles[1].etat = 'confirme'
      writeFileSync(b.chemin, JSON.stringify(etat))
    }
    if (cas === 'copie falsifiée') {
      const plan = lirePlanRetrait(b.chemin)
      plan.cibles[1].apres.participations[0].pseudo = 'Intrus'
      const contenu = JSON.stringify(plan)
      const id = fichiers.empreinte(contenu)
      writeFileSync(fichier.replace(etat.plan, id), contenu)
      etat.plan = id; delete etat.controle
      etat.controle = fichiers.empreinte(JSON.stringify(etat))
      writeFileSync(b.chemin, JSON.stringify(etat))
    }
    expect(() => b.creer().lireSuivi()).toThrow('invalide')
    expect(b.commits()).toHaveLength(2)
  })

  test('disque plein avant le premier plan : aucune protection publiée', async () => {
    const b = banc(geste)
    vi.spyOn(fichiers, 'ecrirePrive').mockImplementationOnce(() => { throw new Error('Disque plein') })
    await expect(b.demarrer()).rejects.toThrow('conserver le suivi')
    expect(b.creer().lireSuivi()).toBeNull()
    expect(b.commits()).toEqual([]); expect(b.plans()).toEqual([])
  })

  test('un plan altéré en cours de publication interdit de passer à la cible suivante', async () => {
    const b = banc(geste)
    b.depot.avantCommit = actions => {
      if (actions.some(a => a.action === 'update' && a.file_path.endsWith('/e1.json'))) {
        writeFileSync(cheminPlanRetrait(b.chemin), '{}')
      }
    }
    await expect(b.demarrer()).rejects.toThrow('conserver le suivi')
    expect(b.commits()).toHaveLength(2)
    expect(() => b.creer().lireSuivi()).toThrow('invalide')
  })

  test('nouvel accord non enregistré : la version précédente reste utilisable', async () => {
    const b = banc(geste); b.sessions.push('e2'); await b.demarrer(); b.sessions.length = 0
    const ancien = readFileSync(b.chemin, 'utf8'), plan = cheminPlanRetrait(b.chemin)
    b.changer('e2', e => { e.participations[0].pseudo = 'Tiers' })
    const ecrire = fichiers.ecrirePrive
    const panne = vi.spyOn(fichiers, 'ecrirePrive').mockImplementation((chemin, contenu) => {
      if (chemin === b.chemin) throw new Error('Disque plein')
      ecrire(chemin, contenu)
    })
    await expect(b.reprendre()).rejects.toThrow('conserver le suivi')
    panne.mockRestore()
    expect(readFileSync(b.chemin, 'utf8')).toBe(ancien)
    expect(cheminPlanRetrait(b.chemin)).toBe(plan); expect(b.plans()).toHaveLength(1)
    expect(b.commits()).toHaveLength(2)
    expect((await b.reprendre()).statut).toBe('termine')
    expect(b.lire('e2').participations[0].pseudo).toBe('Tiers')
    expect(b.plans()).toEqual([]); expect(b.commits()).toHaveLength(4)
  })

  test.each([1, 2])('panne après acceptation, relecture v%i et reprise sans second envoi', async version => {
    const b = banc(geste), ecrire = fichiers.ecrirePrive
    const panne = vi.spyOn(fichiers, 'ecrirePrive').mockImplementation((chemin, contenu) => {
      if (chemin === b.chemin && b.commits().length === 2) throw new Error('Disque plein')
      ecrire(chemin, contenu)
    })
    await expect(b.demarrer()).rejects.toThrow('conserver le suivi')
    panne.mockRestore()
    expect(b.commits()).toHaveLength(2)
    const etat = JSON.parse(readFileSync(b.chemin, 'utf8'))
    expect(etat.envoi.contenu).toBe(b.depot.fichiers.get('racine/entretiens/e1.json')!.contenu)
    if (version === 1) {
      const ancien = ancienJournalRetrait(b.chemin)
      rmSync(cheminPlanRetrait(b.chemin))
      const copie = ancien.cibles[0].apres
      ancien.cibles[0].apres = { ...copie, lastModified: '2021-01-01T00:00:00.000Z' }
      writeFileSync(b.chemin, JSON.stringify(ancien))
      expect(() => b.creer().lireSuivi()).toThrow('invalide')
      ancien.cibles[0].apres = copie
      writeFileSync(b.chemin, JSON.stringify(ancien))
    }
    const s = b.creer(), suivi = s.lireSuivi()!
    expect(suivi.statut).toBe('indetermine')
    expect((await s.relireSuivi(suivi.operationId)).entretiens).toBe(1)
    expect(JSON.parse(readFileSync(b.chemin, 'utf8')).version).toBe(2)
    expect((await b.reprendre(s)).statut).toBe('termine')
    expect(b.commits()).toHaveLength(4); expect(b.plans()).toEqual([])
  })

  test('le plan reste disponible si la dernière installation locale échoue', async () => {
    const b = banc(geste), installer = b.store.appliquerTransactionFichiers.bind(b.store)
    const panne = vi.spyOn(b.store, 'appliquerTransactionFichiers').mockImplementation(transaction => {
      if (b.commits().length === 4) throw new Error('Disque plein')
      return installer(transaction)
    })
    expect(await b.demarrer()).toMatchObject({ statut: 'partiel', miroirIncomplet: true })
    panne.mockRestore()
    expect(b.plans()).toHaveLength(1)
    const s = b.creer(), suivi = s.lireSuivi()!
    expect(suivi.miroirIncomplet).toBe(true)
    expect((await s.relireSuivi(suivi.operationId)).statut).toBe('termine')
    expect(s.lireSuivi()).toBeNull(); expect(b.plans()).toEqual([]); expect(b.commits()).toHaveLength(4)
  })
})
