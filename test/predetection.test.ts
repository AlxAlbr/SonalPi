import { describe, expect, test } from 'vitest'
import { aplatir } from '../src/shared/entretien/anon/anonymisation'
import {
  budgetEntreePredetection, decouperPredetection, estimerTokensMessages,
  validerConfigurationPredetection,
} from '../src/shared/predetection/fenetres'
import {
  dedupliquerPropositionsPredetection, lirePropositionsPredetection,
  rapprocherPropositionPredetection, verifierPropositionsPredetection,
} from '../src/shared/predetection/propositions'
import {
  CONFIGURATION_PREDETECTION_INITIALE, type PropositionModele, type PropositionVerifiee,
} from '../src/shared/predetection/types'

const configuration = { ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'modele-test' }
const doc = (...textes: string[]) => ({
  type: 'doc', content: textes.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
})
const proposition = (extrait = 'Jean', remplacement = 'Paul'): PropositionModele => ({
  type: 'regle', classement: 'a-remplacer', extraits: [extrait], remplacement, categorie: 'personne', raison: 'Prénom cité dans le récit.',
})
const json = (p: unknown[]) => JSON.stringify({ propositions: p })
let id = 0
function verifier(textes: string[], propositions: PropositionModele[], debut = 0, fin?: number): PropositionVerifiee[] {
  const plat = aplatir(doc(...textes))
  const borne = fin ?? plat.texte.length
  return verifierPropositionsPredetection(propositions,
    { entretienId: 'e1', empreinteSource: 'empreinte', plat },
    { debut, fin: borne, texte: plat.texte.slice(debut, borne) }, () => `p${++id}`)
}

describe('configuration et fenêtre contextuelle IA', () => {
  test('normalise l’URL de base explicite et le modèle', () => {
    expect(validerConfigurationPredetection({ ...configuration, urlApi: 'https://service.test/openwebui/api/', modele: ' m ' }))
      .toEqual({ ...configuration, urlApi: 'https://service.test/openwebui/api', modele: 'm' })
  })

  test.each([
    'http://service.test/api', 'https://user:secret@service.test/api', 'file:///api',
    'https://service.test/api?cle=secret', 'https://service.test/api#secret',
    'https://service.test/api/chat/completions', 'https://service.test', 'pas-une-url',
  ])('refuse une URL ambiguë ou non sûre : %s', (urlApi) => {
    expect(() => validerConfigurationPredetection({ ...configuration, urlApi })).toThrowError(expect.objectContaining({ code: 'configuration' }))
  })

  test.each(['http://localhost:3000/api', 'http://127.0.0.1:8080/api', 'http://[::1]:3000/api'])(
    'autorise HTTP sur la boucle locale : %s', (urlApi) => {
      expect(validerConfigurationPredetection({ ...configuration, urlApi }).urlApi).toBe(urlApi)
    })

  test.each([
    { contexteTokens: 0 }, { contexteTokens: Infinity }, { contexteTokens: '32768' },
    { contexteTokens: 2000001 }, { sortieTokens: 0 }, { sortieTokens: 256.5 },
    { delaiMs: 999 }, { modele: '' }, { modele: 'm\nsecret' },
  ])('valide les types et les bornes : %j', (changement) => {
    expect(() => validerConfigurationPredetection({ ...configuration, ...changement })).toThrow()
  })

  test('HTTP distant exige une autorisation explicite sans autoriser d’autre protocole', () => {
    expect(validerConfigurationPredetection({ ...configuration, urlApi: 'http://service.test/api', autoriserHttp: true }).autoriserHttp).toBe(true)
    expect(() => validerConfigurationPredetection({ ...configuration, urlApi: 'ftp://service.test/api', autoriserHttp: true })).toThrow()
    expect(() => validerConfigurationPredetection({ ...configuration, autoriserHttp: 'oui' })).toThrow()
  })

  test('réserve instructions, sortie et marge avant de découper', () => {
    const budget = budgetEntreePredetection(configuration)
    expect(budget).toBe(configuration.contexteTokens - configuration.sortieTokens - Math.ceil(configuration.contexteTokens * 0.1))
    expect(estimerTokensMessages('')).toBeGreaterThan(1000)
    expect(() => decouperPredetection('Jean', { ...configuration, contexteTokens: 2048, sortieTokens: 1024 }))
      .toThrowError(expect.objectContaining({ code: 'budget' }))
  })

  test('un texte court conserve sa source sans découpage', () => {
    expect(decouperPredetection('Élu du petit village.', configuration)).toEqual([
      { debut: 0, fin: 21, texte: 'Élu du petit village.' },
    ])
    expect(decouperPredetection(' \n ', configuration)).toEqual([])
  })

  test('couvre le texte français et Unicode sans couper une paire UTF-16', () => {
    const texte = 'Été : un élu 👩🏽‍🔬 au conseil municipal.\n'.repeat(1200)
    const fragments = decouperPredetection(texte, configuration)
    expect(fragments.length).toBeGreaterThan(1)
    expect(fragments[0].debut).toBe(0)
    expect(fragments.at(-1)?.fin).toBe(texte.length)
    for (const [i, f] of fragments.entries()) {
      expect(f.texte).toBe(texte.slice(f.debut, f.fin))
      expect(estimerTokensMessages(f.texte)).toBeLessThanOrEqual(budgetEntreePredetection(configuration))
      expect(f.texte).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u)
      if (i) {
        expect(f.debut).toBeLessThan(fragments[i - 1].fin)
        expect(f.fin).toBeGreaterThan(fragments[i - 1].fin)
      }
    }
  })

  test('un très long paragraphe reste couvert même sans frontière naturelle', () => {
    const texte = 'a'.repeat(80000)
    const fragments = decouperPredetection(texte, configuration)
    expect(fragments.length).toBeGreaterThan(1)
    expect(fragments.at(-1)?.fin).toBe(texte.length)
  })

  test('refuse un volume trop important au lieu de le tronquer', () => {
    expect(() => decouperPredetection('a'.repeat(10000001), configuration))
      .toThrowError(expect.objectContaining({ code: 'limite' }))
  })
})

describe('réponses structurées et preuves IA', () => {
  test('un candidat écarté porte une raison vérifiable, sans règle ni remplacement', () => {
    const ecarte: PropositionModele = {
      type: 'ecarte', classement: 'non-retenu', extraits: ['mardi'], categorie: 'date', raison: 'Jour sans date précise dans ce contexte.',
    }
    expect(lirePropositionsPredetection(json([ecarte]))).toEqual([ecarte])
    expect(verifier(['Le mardi.'], [ecarte])[0]).toMatchObject({ creable: false, classement: 'non-retenu' })
    expect(() => lirePropositionsPredetection(json([{ ...ecarte, classement: 'a-remplacer' }]))).toThrow()
    expect(() => lirePropositionsPredetection(json([{ ...proposition(), classement: 'non-retenu' }]))).toThrow()
    expect(() => lirePropositionsPredetection(json([{ ...proposition(), classement: 'incertain' }]))).toThrow()
  })

  test('accepte une réponse vide et les signalements d’indices rares', () => {
    expect(lirePropositionsPredetection(json([]))).toEqual([])
    const signalement: PropositionModele = {
      type: 'signalement', classement: 'a-examiner', extraits: ['seule vétérinaire', 'incendie du théâtre'],
      categorie: 'combinaison', raison: 'Cette fonction rare et cet événement peuvent identifier la personne.',
    }
    expect(lirePropositionsPredetection(json([signalement]))).toEqual([signalement])
    const [p] = verifier(['Je suis la seule vétérinaire ayant vécu l’incendie du théâtre.'], [signalement])
    expect(p.preuves).toHaveLength(2)
    expect(p.avertissements).toEqual([])
    expect(p.creable).toBe(false)
  })

  test.each(['json', 'JSON', ''])('accepte un unique bloc Markdown %s sans modifier le JSON', (langue) => {
    const contenu = json([proposition()])
    expect(lirePropositionsPredetection(` \n\`\`\`${langue}\n${contenu}\n\`\`\`\n `)).toEqual([proposition()])
    expect(lirePropositionsPredetection(`\`\`\`${langue}\r\n${contenu}\r\n\`\`\``)).toEqual([proposition()])
  })

  test.each([
    'Voici la réponse :\n```json\n{"propositions":[]}\n```',
    '```json\n{"propositions":[]}\n```\nExplication.',
    '```json\n{"propositions":[]}\n```\n```json\n{"propositions":[]}\n```',
    '```javascript\n{"propositions":[]}\n```',
    '```json\n{"propositions":[]}',
    '```json\npas du json\n```',
    '```json\n' + json([{ ...proposition(), confiance: 0.9 }]) + '\n```',
    'pas du json', 'null', '[]', '{}',
    JSON.stringify({ propositions: [], cle: 'inventée' }),
    json([{ ...proposition(), debut: 99 }]),
    json([{ ...proposition(), extraits: [] }]),
    json([{ ...proposition(), extraits: ['Jean', 'Dupont'] }]),
    json([{ ...proposition(), remplacement: ' jean ' }]),
    json([{ ...proposition(), remplacement: '' }]),
    json([{ ...proposition(), type: 'signalement' }]),
    json([{ ...proposition(), raison: 'a'.repeat(2001) }]),
    json(Array.from({ length: 101 }, () => proposition())),
  ])('refuse les réponses incompatibles sans réparation silencieuse : %s', (contenu) => {
    expect(() => lirePropositionsPredetection(contenu)).toThrowError(expect.objectContaining({ code: 'reponse' }))
  })

  test('reconstruit toutes les preuves exactes avec leurs vrais offsets et le contexte', () => {
    const [p] = verifier(['Jean habite ici. Jean revient.'], [proposition()])
    expect(p.creable).toBe(true)
    expect(p.preuves.map((p) => [p.debut, p.fin, p.texte])).toEqual([[0, 4, 'Jean'], [17, 21, 'Jean']])
    expect(p.preuves[1].avant).toBe('Jean habite ici. ')
    expect(p.id).toMatch(/^p/u)
  })

  test('le modèle ne peut pas faire passer un extrait absent pour une règle créable', () => {
    const [p] = verifier(['Jean parle.'], [proposition('Jeanne', 'Anne')])
    expect(p.preuves).toEqual([])
    expect(p.creable).toBe(false)
    expect(p.avertissements).toEqual(['preuve-absente'])
  })

  test('cherche dans le fragment analysé, pas dans le reste de l’entretien', () => {
    const [p] = verifier(['Jean. Lyon.'], [proposition()], 6)
    expect(p.creable).toBe(false)
  })

  test('reconnaît la normalisation Unicode sans inventer des positions', () => {
    const [p] = verifier(['Ame\u0301lie répond.'], [proposition('Amélie', 'Julie')])
    expect(p.creable).toBe(true)
    expect(p.preuves[0]).toMatchObject({ debut: 0, fin: 7, texte: 'Ame\u0301lie' })
  })

  test('ne transforme pas un slash contenu dans une preuve en plusieurs alias', () => {
    const [p] = verifier(['Adresse : https://exemple.fr/contact.'], [proposition('https://exemple.fr/contact', '[site]')])
    expect(p.creable).toBe(false)
    expect(p.avertissements).toContain('alias-incompatible')
    expect(p.preuves).toHaveLength(1)
  })

  test('signale un extrait traversant des paragraphes au lieu de créer une règle inapplicable', () => {
    const [p] = verifier(['conseillère', 'municipale'], [proposition('conseillère\nmunicipale', '[fonction]')])
    expect(p.preuves).toHaveLength(1)
    expect(p.creable).toBe(false)
    expect(p.avertissements).toContain('hors-bloc')
  })

  test('refuse une correspondance partielle et une graphie absente', () => {
    expect(verifier(['Jeanne.'], [proposition()])[0].creable).toBe(false)
    expect(verifier(['jean.'], [proposition()])[0].creable).toBe(false)
  })

  test('refuse un fragment sans lien exact avec la source', () => {
    expect(() => verifierPropositionsPredetection([proposition()],
      { entretienId: 'e1', empreinteSource: 'h', plat: aplatir(doc('Jean')) },
      { debut: 0, fin: 4, texte: 'Paul' }, () => 'p1')).toThrow()
  })
})

describe('dédoublonnage technique et collisions, sans fusion d’identité', () => {
  test('dédoublonne un chevauchement, mais pas des homonymes sans preuve partagée', () => {
    const debut = verifier(['Jean et Jean.'], [proposition()], 0, 7)[0]
    const entier = verifier(['Jean et Jean.'], [proposition()])[0]
    const fin = verifier(['Jean et Jean.'], [proposition()], 8)[0]
    expect(dedupliquerPropositionsPredetection([debut, entier])).toHaveLength(1)
    expect(dedupliquerPropositionsPredetection([debut, entier])[0].preuves).toHaveLength(2)
    expect(dedupliquerPropositionsPredetection([debut, entier])[0].fragments).toHaveLength(2)
    expect(dedupliquerPropositionsPredetection([debut, fin])).toHaveLength(2)
    expect(debut.preuves).toHaveLength(1)
  })

  test('conserve les remplacements divergents et les entretiens différents', () => {
    const [p] = verifier(['Jean.'], [proposition()])
    expect(dedupliquerPropositionsPredetection([p, { ...p, remplacement: 'Marc' }, { ...p, entretienId: 'e2' }])).toHaveLength(3)
  })

  test('deux homonymes peuvent réutiliser les deux variantes existantes de la même règle', () => {
    const regles = [{ id: 'r1', entite: ['Jean'], pseudos: ['Paul', 'Marc'] }]
    for (const remplacement of ['Paul', 'Marc']) {
      const [p] = verifier(['Jean.'], [proposition('Jean', remplacement)])
      expect(rapprocherPropositionPredetection(p, regles, [])).toMatchObject({ etat: 'existante', regles: ['r1'] })
    }
    const [p] = verifier(['Jean.'], [proposition('Jean', 'Pierre')])
    expect(rapprocherPropositionPredetection(p, regles, [])).toMatchObject({ etat: 'conflit-corpus' })
    expect(regles[0].pseudos).toEqual(['Paul', 'Marc'])
  })

  test('signale les portées locales et collisions de pseudonymes sans les fusionner', () => {
    const [p] = verifier(['Jean.'], [proposition()])
    const regles = [{ id: 'r2', entite: ['Julien'], pseudos: ['Paul'] }]
    expect(rapprocherPropositionPredetection(p, regles, [])).toEqual({
      etat: 'nouvelle', regles: [], collisionsPseudos: ['r2'],
    })
    expect(rapprocherPropositionPredetection(p, regles, [{ entite: ['Jean'], pseudos: ['Alain'] }]).etat).toBe('conflit-local')
  })
})
