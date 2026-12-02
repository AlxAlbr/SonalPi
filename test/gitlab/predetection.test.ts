import { afterEach, describe, expect, test } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CorpusStore } from '../../src/main/corpusStore'
import { BailGitLab, cleRessourceBailGitLab } from '../../src/main/gitlab/bailGitLab'
import { CorrespondancesGitLab } from '../../src/main/gitlab/correspondances'
import { FileOperationsContexte } from '../../src/main/gitlab/fileOperations'
import { JournalPublicationGitLab } from '../../src/main/gitlab/journalPublication'
import { PublieurGitLab } from '../../src/main/gitlab/publication'
import { TransactionsGitLab } from '../../src/main/gitlab/transactions'
import { ServicePredetection } from '../../src/main/predetection/service'
import { enregistrerReglesPredetection } from '../../src/main/predetection/application'
import { ReglagesPredetection } from '../../src/main/predetection/reglages'
import { CONFIGURATION_PREDETECTION_INITIALE } from '../../src/shared/predetection/types'
import { fixturePredetection } from '../fixtures/predetection'
import { DepotMemoire } from './depotMemoire'

const dossiers: string[] = []
afterEach(() => dossiers.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))
function banc() {
  const dir = mkdtempSync(join(tmpdir(), 'predetection-gitlab-memoire-')); dossiers.push(dir)
  const f = fixturePredetection()
  f.corpus.membership.e2 = { ...f.corpus.membership.e1, titre: 'Hors sélection' }
  mkdirSync(join(dir, 'entretiens'))
  writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(f.corpus))
  const store = new CorpusStore(dir); store.lectureSeule = true
  const destination = { fournisseur: 'gitlab' as const, id: 'test', compteId: 'test', projetId: 42, nomProjet: 'Synthétique', branche: 'main', racine: 'donnees' }
  const depot = new DepotMemoire()
  depot.charger(new Map([['donnees/corpus.crp', JSON.stringify(f.corpus)], ['donnees/entretiens/e1.json', JSON.stringify(f.data)]]))
  const coordination = new BailGitLab({ branche: 'main', depot, identite: () => ({ userId: 'max', machineId: 'test', sessionId: 'session' }) })
  const journal = new JournalPublicationGitLab('test', dir, undefined, { chemin: 'donnees/corpus.crp', resourceHash: cleRessourceBailGitLab('main', 'donnees/corpus.crp') })
  const file = new FileOperationsContexte()
  const options = { destination, depot, coordination, journal, file, store, publication: new PublieurGitLab({ branche: 'main', depot, coordination, journal }) }
  const transactions = new TransactionsGitLab(options)
  const correspondances = new CorrespondancesGitLab(options, () => [])
  const reglages = new ReglagesPredetection(join(dir, 'reglages.json'), { disponible: () => false, chiffre: () => '', dechiffre: () => '' })
  reglages.enregistrer({ ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'synthétique' }, 'cle-synthetique')
  const controles = { pendantAnalyse: () => {} }
  const textes: string[] = []
  const service = new ServicePredetection({ reglages,
    client: () => ({ analyser: async (texte) => { textes.push(texte); controles.pendantAnalyse(); return f.propositions }, testerConnexion: async () => {} }),
    contexte: () => ({ verifier: () => {}, lire: (ids) => correspondances.instantane(ids),
      enregistrer: async (lignes, empreinte, verifier) => (await transactions.executerDefinitions((cible) =>
        enregistrerReglesPredetection(cible, lignes, empreinte, verifier))).valeur,
      appliquer: (id, mutation, verifier) => transactions.appliquerPredetection(id, mutation, verifier),
    }),
  })
  const lancer = async () => {
    const p = await service.preparer(1)
    return service.lancer(1, { preparationId: p.id, revisionReglages: service.reglages().revision, entretiens: ['e1'], confirme: true }, () => {})
  }
  const entretien = () => JSON.parse(depot.fichiers.get('donnees/entretiens/e1.json')!.contenu)
  return { f, depot, journal, controles, textes, lancer, entretien }
}

describe('prédétection avec dépôt GitLab simulé', () => {
  test('lit seulement la sélection publiée, crée les règles et confirme la pose native', async () => {
    const b = banc(), bilan = await b.lancer()
    expect(bilan).toMatchObject({ reglesCreees: 2, occurrencesAppliquees: 1, occurrencesAVerifier: 1 })
    expect(b.textes[0]).toContain('seul vétérinaire du canton')
    expect(b.depot.lectures.has('donnees/entretiens/e2.json')).toBe(false)
    expect(b.entretien().corpsTexte).toEqual(b.f.data.corpsTexte)
    expect(b.entretien().annotations).toMatchObject([{ pseudo: 'Paul', etat: 'anonymise' }])
    expect(b.journal.lister()).toEqual([])
    expect((await b.lancer()).occurrencesAppliquees).toBe(0)
    expect(b.entretien().annotations).toHaveLength(1)
  })

  test('une correction publiée pendant l’inférence conserve les règles, sans poser sur le nouveau texte', async () => {
    const b = banc(), modifie = { ...b.f.data, corpsTexte: { type: 'doc', content: [] } }
    b.controles.pendantAnalyse = () => b.depot.modifierHorsProtocole('donnees/entretiens/e1.json', JSON.stringify(modifie))
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(bilan.applications[0].etat).toBe('a-verifier')
    expect(b.entretien()).toEqual(modifie)
  })

  test('la garde du commit refuse une correction concurrente au moment de publier', async () => {
    const b = banc(), modifie = { ...b.f.data, corpsTexte: { type: 'doc', content: [] } }
    b.depot.avantCommit = (actions) => {
      if (actions.some((a) => a.file_path === 'donnees/entretiens/e1.json')) {
        b.depot.modifierHorsProtocole('donnees/entretiens/e1.json', JSON.stringify(modifie))
      }
    }
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(b.entretien()).toEqual(modifie)
  })
})
