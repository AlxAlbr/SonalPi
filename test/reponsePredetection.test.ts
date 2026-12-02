import { afterEach, describe, expect, test, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CorpusStore } from '../src/main/corpusStore'
import { ClientOpenWebUI } from '../src/main/predetection/clientOpenWebUI'
import { ServicePredetection } from '../src/main/predetection/service'
import { enregistrerReglesPredetection } from '../src/main/predetection/application'
import { ReglagesPredetection } from '../src/main/predetection/reglages'
import { CONFIGURATION_PREDETECTION_INITIALE } from '../src/shared/predetection/types'
import { fixturePredetection } from './fixtures/predetection'

const propositions = [
  { type: 'regle', classement: 'a-remplacer', extraits: ['Lyon'], categorie: 'lieu', raison: 'Ville nommée explicitement, permet de localiser précisément la personne.', remplacement: '[Ville]' },
  { type: 'regle', classement: 'a-remplacer', extraits: ['Maité'], categorie: 'nom', raison: 'Pseudonyme ou prénom d’un proche cité nominativement.', remplacement: '[Ami 1]' },
]
const dossiers: string[] = []
afterEach(() => dossiers.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

function banc(contenu = JSON.stringify({ propositions }), options: { fin?: string; texte?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'predetection-reponse-'))
  dossiers.push(dir)
  const f = fixturePredetection(), store = new CorpusStore(dir)
  store.ouvrir()
  mkdirSync(join(dir, 'entretiens'), { recursive: true })
  writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(f.corpus))
  writeFileSync(join(dir, 'entretiens/e1.json'), JSON.stringify({ ...f.data,
    corpsTexte: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: options.texte ?? 'Maité habite à Lyon.' }] }] },
  }))
  const reglages = new ReglagesPredetection(join(dir, 'reglages.json'), {
    disponible: () => false, chiffre: () => '', dechiffre: () => '',
  })
  reglages.enregistrer({ ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'synthétique' }, 'cle-factice')
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
    choices: [{ finish_reason: options.fin ?? 'stop', message: { content: contenu } }],
  }))
  const service = new ServicePredetection({ reglages,
    client: (configuration, cle) => new ClientOpenWebUI(configuration, cle, fetchImpl),
    contexte: () => ({ verifier: () => {},
      lire: async (ids) => store.instantanePredetection(ids),
      enregistrer: async (lignes, empreinte, verifier) => enregistrerReglesPredetection(store, lignes, empreinte, verifier),
      appliquer: async (id, mutation, verifier) => store.appliquerPredetection(id, mutation, verifier),
    }),
  })
  return { store, fetchImpl, lancer: async () => {
    const preparation = await service.preparer(1)
    return service.lancer(1, { preparationId: preparation.id, revisionReglages: service.reglages().revision, entretiens: ['e1'], confirme: true }, () => {})
  } }
}

describe('réponse HTTP du modèle jusqu’à la création effective des règles', () => {
  test('accepte Lyon → [Ville] et Maité → [Ami 1] avec les catégories fournies', async () => {
    const b = banc(), bilan = await b.lancer()
    expect(bilan).toMatchObject({ etat: 'complete', reglesCreees: 2, occurrencesAppliquees: 2, echecsAnalyse: 0 })
    expect(bilan.elements.map((e) => e.statut)).toEqual(['cree', 'cree'])
    expect(b.store.regleAnonParEntite('Lyon')).toMatchObject({ pseudos: ['[Ville]'], categorie: 'lieu' })
    expect(b.store.regleAnonParEntite('Maité')).toMatchObject({ pseudos: ['[Ami 1]'], categorie: 'nom' })
    const requete = JSON.parse(b.fetchImpl.mock.calls[0][1]!.body as string)
    expect(requete.messages[1].content).toBe(JSON.stringify({ transcription: 'Maité habite à Lyon.' }))
  })

  test('un JSON valide dans un bloc Markdown crée les mêmes règles et annotations', async () => {
    const b = banc('```json\n' + JSON.stringify({ propositions }) + '\n```'), bilan = await b.lancer()
    expect(bilan).toMatchObject({ etat: 'complete', reglesCreees: 2, occurrencesAppliquees: 2, echecsAnalyse: 0 })
    expect(b.store.regleAnonParEntite('Lyon')?.pseudos).toEqual(['[Ville]'])
    expect(b.store.regleAnonParEntite('Maité')?.pseudos).toEqual(['[Ami 1]'])
  })

  test.each([
    ['une proposition invalide parmi les bonnes', JSON.stringify({ propositions: [...propositions, { ...propositions[0], classement: 'à remplacer' }] })],
    ['champ supplémentaire', JSON.stringify({ propositions: [...propositions, { ...propositions[0], confiance: 0.9 }] })],
    ['plus de cent propositions', JSON.stringify({ propositions: Array.from({ length: 101 }, () => propositions[0]) })],
  ])('une réponse incompatible ne devient pas un résultat vide réussi : %s', async (_nom, contenu) => {
    const b = banc(contenu), bilan = await b.lancer()
    expect(bilan).toMatchObject({ etat: 'partielle', reglesCreees: 0, echecsAnalyse: 1, erreursAnalyse: ['reponse'], elements: [] })
    expect(b.store.reglesAnon()).toEqual([])
  })

  test('une fin length refuse le fragment même si le contenu JSON est complet', async () => {
    const b = banc(undefined, { fin: 'length' }), bilan = await b.lancer()
    expect(bilan).toMatchObject({ etat: 'partielle', reglesCreees: 0, erreursAnalyse: ['tronquee'] })
  })

  test('une graphie absente empêche seulement la règle concernée', async () => {
    const b = banc(undefined, { texte: 'Maïté habite à Lyon.' }), bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(1)
    expect(bilan.elements).toMatchObject([
      { extraits: ['Lyon'], statut: 'cree' },
      { extraits: ['Maité'], statut: 'obstacle', motif: 'Un extrait proposé ne figure pas dans le texte.' },
    ])
  })

  test('des règles déjà présentes et différentes restent intactes et sont signalées', async () => {
    const b = banc()
    b.store.regleAnonCreer('Lyon', ['[Autre ville]'])
    b.store.regleAnonCreer('Maité', ['[Autre amie]'])
    const bilan = await b.lancer()
    expect(bilan).toMatchObject({ etat: 'complete', reglesCreees: 0, echecsAnalyse: 0 })
    expect(bilan.elements.every((e) => e.statut === 'obstacle' && e.motif === 'Une règle différente existe déjà pour ce nom.')).toBe(true)
    expect(b.store.regleAnonParEntite('Lyon')?.pseudos).toEqual(['[Autre ville]'])
  })

  test('un tableau réellement vide est distinct d’un fragment refusé', async () => {
    const b = banc('{"propositions":[]}'), bilan = await b.lancer()
    expect(bilan).toMatchObject({ etat: 'complete', reglesCreees: 0, echecsAnalyse: 0, elements: [], erreursAnalyse: [] })
  })
})
