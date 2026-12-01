import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { CorrespondancesGitLab } from '../../src/main/gitlab/correspondances'
import { FileOperationsContexte } from '../../src/main/gitlab/fileOperations'
import { ServicePredetection, empreinteMembresPredetection } from '../../src/main/predetection/service'
import { ReglagesPredetection } from '../../src/main/predetection/reglages'
import { CONFIGURATION_PREDETECTION_INITIALE } from '../../src/shared/predetection/types'
import { fixturePredetection } from '../fixtures/predetection'
import { configuration, configurationPresente, creerRacine, definirPrefixeBanc, nettoyer, pile } from './qualificationBanc'

definirPrefixeBanc('predetection')

/** Le modèle est simulé ; les lectures publiées et le commit de règles sont réels. */
describe.skipIf(!configurationPresente)('prédétection : règles sur GitLab réel', () => {
  test('crée les définitions en un seul lot sans modifier les entretiens publiés', { timeout: 120000 }, async () => {
    const f = fixturePredetection(), contenu = JSON.stringify(f.data)
    const racine = await creerRacine('directe', { corpus: f.corpus })
    const p = pile({ racine, jeton: configuration.token1!, userId: 'user1', sessionId: 'predetection-directe', corpusLocal: f.corpus })
    try {
      await p.depot.publierCommit('main', 'qualification prédétection : entretien synthétique', [{
        action: 'create', file_path: `${racine}/entretiens/e1.json`, content: contenu,
      }])
      const correspondances = new CorrespondancesGitLab({
        destination: { fournisseur: 'gitlab', id: 'qualification', compteId: 'user1', projetId: Number(configuration.projetId), nomProjet: 'Qualification', branche: 'main', racine },
        store: p.store, depot: p.depot, coordination: p.coordination, publication: p.publication,
        journal: p.journal, file: new FileOperationsContexte(),
      }, () => [])
      const reglages = new ReglagesPredetection(join(p.dossier, 'predetection-ia.json'), {
        disponible: () => false, chiffre: () => '', dechiffre: () => '',
      })
      reglages.enregistrer({ ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'synthétique' }, 'cle-synthetique')
      const textesEnvoyes: string[] = []
      const service = new ServicePredetection({ reglages,
        client: () => ({ analyser: async (texte) => { textesEnvoyes.push(texte); return f.propositions }, testerConnexion: async () => {} }),
        contexte: () => ({ verifier: () => {}, exigerEntretiensFermes: (ids) => p.store.exigerEntretiensFermes(ids),
          lire: () => correspondances.instantane(),
          enregistrer: async (lignes, empreinte, membres, verifier) => (await p.transactions.executerDefinitions((store) => {
            verifier()
            expect(empreinteMembresPredetection(store.ouvrir())).toBe(membres)
            return store.importerDefinitionsAnon(lignes, Object.fromEntries(lignes.map((l) => [l.id, 'ajouter'])), empreinte).ajouts
          })).valeur,
        }),
      })
      const preparation = await service.preparer(1)
      const bilan = await service.lancer(1, { preparationId: preparation.id, revisionReglages: service.reglages().revision, entretiens: ['e1'], confirme: true }, () => {})
      expect(bilan.reglesCreees).toBe(2)
      expect(bilan.elements.map((e) => e.statut)).toEqual(['cree', 'cree', 'non-retenu'])
      expect(textesEnvoyes).toHaveLength(1)
      expect(textesEnvoyes[0]).toContain('seul vétérinaire du canton')
      expect((await p.depot.lireFichier(`${racine}/entretiens/e1.json`, 'main'))?.contenu).toBe(contenu)
      expect(Object.values(p.lireLocal().reglesAnon)).toHaveLength(2)
      const publie = JSON.parse((await p.depot.lireFichier(`${racine}/corpus.crp`, 'main'))!.contenu)
      expect(Object.values(publie.reglesAnon)).toHaveLength(2)
      expect(p.journal.lister()).toEqual([])
    } finally { nettoyer(p) }
  })
})
