import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { CorrespondancesGitLab } from '../../src/main/gitlab/correspondances'
import { FileOperationsContexte } from '../../src/main/gitlab/fileOperations'
import { ServicePredetection } from '../../src/main/predetection/service'
import { enregistrerReglesPredetection } from '../../src/main/predetection/application'
import { ReglagesPredetection } from '../../src/main/predetection/reglages'
import { CONFIGURATION_PREDETECTION_INITIALE } from '../../src/shared/predetection/types'
import { fixturePredetection } from '../fixtures/predetection'
import { configuration, configurationPresente, creerRacine, definirPrefixeBanc, nettoyer, pile } from './qualificationBanc'

definirPrefixeBanc('predetection')

/** Le modèle est simulé ; les lectures publiées et le commit de règles sont réels. */
describe.skipIf(!configurationPresente)('prédétection : règles sur GitLab réel', () => {
  test('crée les définitions puis applique seulement le cas clair dans l’entretien publié', { timeout: 120000 }, async () => {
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
        contexte: () => ({ verifier: () => {},
          lire: (ids) => correspondances.instantane(ids),
          enregistrer: async (lignes, empreinte, verifier) => (await p.transactions.executerDefinitions((store) =>
            enregistrerReglesPredetection(store, lignes, empreinte, verifier))).valeur,
          appliquer: (id, mutation, verifier) => p.transactions.appliquerPredetection(id, mutation, verifier),
        }),
      })
      const preparation = await service.preparer(1)
      const bilan = await service.lancer(1, { preparationId: preparation.id, revisionReglages: service.reglages().revision, entretiens: ['e1'], confirme: true }, () => {})
      expect(bilan.reglesCreees).toBe(2)
      expect(bilan.elements.map((e) => e.statut)).toEqual(['cree', 'cree', 'non-retenu'])
      expect(textesEnvoyes).toHaveLength(1)
      expect(textesEnvoyes[0]).toContain('seul vétérinaire du canton')
      expect(bilan.occurrencesAppliquees).toBe(1)
      expect(bilan.occurrencesAVerifier).toBe(1)
      const entretien = JSON.parse((await p.depot.lireFichier(`${racine}/entretiens/e1.json`, 'main'))!.contenu)
      expect(entretien.corpsTexte).toEqual(f.data.corpsTexte)
      expect(entretien.annotations).toHaveLength(1)
      expect(entretien.annotations[0]).toMatchObject({ pseudo: 'Paul', etat: 'anonymise' })
      expect(Object.values(p.lireLocal().reglesAnon)).toHaveLength(2)
      const publie = JSON.parse((await p.depot.lireFichier(`${racine}/corpus.crp`, 'main'))!.contenu)
      expect(Object.values(publie.reglesAnon)).toHaveLength(2)
      expect(p.journal.lister()).toEqual([])
    } finally { nettoyer(p) }
  })
})
