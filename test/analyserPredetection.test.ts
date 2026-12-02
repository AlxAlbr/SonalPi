import { describe, expect, test, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { analyserPredetection } from '../src/main/predetection/analyser'
import { CONFIGURATION_PREDETECTION_INITIALE, ErreurPredetection, type PropositionModele } from '../src/shared/predetection/types'

const configuration = { ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'modele-test' }
const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const candidat: PropositionModele = {
  type: 'regle', classement: 'a-remplacer', extraits: ['Jean'], remplacement: 'Paul', categorie: 'personne', raison: 'Prénom cité.',
}
const sources = () => [{ entretienId: 'e1', corpsTexte: doc('Jean habite ici.') }]

describe('orchestration de prédétection sans écriture', () => {
  test('produit des propositions vérifiées sans modifier les sources', async () => {
    const source = sources()
    const avant = JSON.stringify(source)
    const progression = vi.fn()
    const client = { analyser: vi.fn().mockResolvedValue([candidat]) }
    const resultat = await analyserPredetection(configuration, source, client, { progression, nouvelId: () => 'p1' })
    expect(resultat).toMatchObject({
      etat: 'complete', entretiensVides: [],
      fragments: [{ entretienId: 'e1', etat: 'analyse', propositions: 1 }],
      propositions: [{ id: 'p1', creable: true }],
    })
    expect(resultat.propositions[0].empreinteSource).toMatch(/^[a-f0-9]{64}$/u)
    expect(progression).toHaveBeenLastCalledWith({ traites: 1, total: 1, entretienId: 'e1' })
    expect(JSON.stringify(source)).toBe(avant)
  })

  test('photographie tous les textes avant le premier envoi', async () => {
    const source = [...sources(), { entretienId: 'e2', corpsTexte: doc('Jean est ailleurs.') }]
    const client = { analyser: vi.fn().mockImplementation(async () => {
      source[1].corpsTexte.content[0].content[0].text = 'Un autre texte.'
      return [candidat]
    }) }
    const resultat = await analyserPredetection(configuration, source, client)
    expect(client.analyser.mock.calls[1][0]).toBe('Jean est ailleurs.')
    expect(resultat.propositions[1].preuves[0].apres).toBe(' est ailleurs.')
    expect(resultat.propositions[1].creable).toBe(true)
  })

  test('un résultat vide analysé reste distinct d’un échec ou d’une source vide', async () => {
    const client = { analyser: vi.fn().mockResolvedValue([]) }
    const resultat = await analyserPredetection(configuration, [...sources(), { entretienId: 'vide', corpsTexte: doc('') }], client)
    expect(resultat).toEqual({
      etat: 'complete', propositions: [], entretiensVides: ['vide'],
      fragments: [{ entretienId: 'e1', debut: 0, fin: 16, etat: 'analyse', propositions: 0 }],
    })
    expect(client.analyser).toHaveBeenCalledTimes(1)
  })

  test('une preuve absente reste à examiner et ne crée aucune règle', async () => {
    const resultat = await analyserPredetection(configuration, sources(), {
      analyser: async () => [{ ...candidat, extraits: ['Jeanne'] }],
    })
    expect(resultat.propositions[0]).toMatchObject({ creable: false, avertissements: ['preuve-absente'], preuves: [] })
  })

  test('une réponse invalide ne cache pas les autres résultats', async () => {
    const client = { analyser: vi.fn().mockRejectedValueOnce(new ErreurPredetection('reponse')).mockResolvedValueOnce([candidat]) }
    const resultat = await analyserPredetection(configuration, [...sources(), { entretienId: 'e2', corpsTexte: doc('Jean.') }], client)
    expect(resultat.etat).toBe('partielle')
    expect(resultat.fragments.map((f) => f.etat)).toEqual(['echec', 'analyse'])
    expect(resultat.fragments[0].erreur).toBe('reponse')
    expect(resultat.propositions).toHaveLength(1)
  })

  test('un refus d’authentification arrête les envois restants sans relance', async () => {
    const client = { analyser: vi.fn().mockRejectedValue(new ErreurPredetection('authentification')) }
    const resultat = await analyserPredetection(configuration, [...sources(), { entretienId: 'e2', corpsTexte: doc('Jean.') }], client)
    expect(resultat.etat).toBe('partielle')
    expect(resultat.fragments.map((f) => f.etat)).toEqual(['echec', 'non-analyse'])
    expect(client.analyser).toHaveBeenCalledTimes(1)
  })

  test('une erreur inattendue ne transporte pas ses données privées', async () => {
    const resultat = await analyserPredetection(configuration, sources(), {
      analyser: async () => { throw new Error('Données privées : Jean, secret-test') },
    })
    expect(resultat.fragments[0].erreur).toBe('serveur')
    expect(JSON.stringify(resultat)).not.toContain('secret-test')
  })

  test('conserve les résultats reçus mais pas la réponse tardive après annulation', async () => {
    const controleur = new AbortController()
    const client = { analyser: vi.fn().mockResolvedValueOnce([candidat]).mockImplementationOnce(async () => {
      controleur.abort()
      return [candidat]
    }) }
    const resultat = await analyserPredetection(configuration,
      [...sources(), { entretienId: 'e2', corpsTexte: doc('Jean.') }, { entretienId: 'e3', corpsTexte: doc('Jean.') }],
      client, { signal: controleur.signal })
    expect(resultat.etat).toBe('annulee')
    expect(resultat.fragments.map((f) => f.etat)).toEqual(['analyse', 'annule', 'non-analyse'])
    expect(resultat.propositions).toHaveLength(1)
    expect(client.analyser).toHaveBeenCalledTimes(2)
  })

  test('une annulation préalable ne fait aucun envoi', async () => {
    const controleur = new AbortController()
    controleur.abort()
    const client = { analyser: vi.fn() }
    const resultat = await analyserPredetection(configuration, sources(), client, { signal: controleur.signal })
    expect(resultat.etat).toBe('annulee')
    expect(resultat.fragments[0].etat).toBe('non-analyse')
    expect(client.analyser).not.toHaveBeenCalled()
  })

  test('préserve les homonymes entre entretiens comme propositions distinctes', async () => {
    const resultat = await analyserPredetection(configuration, [...sources(), { entretienId: 'e2', corpsTexte: doc('Jean.') }], {
      analyser: async () => [candidat],
    })
    expect(resultat.propositions).toHaveLength(2)
    expect(new Set(resultat.propositions.map((p) => p.id)).size).toBe(2)
  })

  test('la preuve reste liée à la photographie, même après une correction de la source', async () => {
    const source = sources()[0]
    const resultat = await analyserPredetection(configuration, [source], { analyser: async () => [candidat] })
    source.corpsTexte = doc('Jean habite ailleurs.')
    const p = resultat.propositions[0]
    expect(p.empreinteSource).toBe(createHash('sha256').update('Jean habite ici.').digest('hex'))
    expect(p.preuves[0]).toMatchObject({ texte: 'Jean', apres: ' habite ici.' })
    expect(p.creable).toBe(true)
  })

  test('un refus de contexte déclenche un redécoupage borné sans perdre de texte', async () => {
    const texte = 'Été synthétique 👩🏽‍🔬. '.repeat(60)
    const client = { analyser: vi.fn().mockRejectedValueOnce(new ErreurPredetection('contexte')).mockResolvedValue([]) }
    const resultat = await analyserPredetection(configuration, [{ entretienId: 'e1', corpsTexte: doc(texte) }], client)
    expect(resultat.etat).toBe('complete')
    expect(client.analyser).toHaveBeenCalledTimes(3)
    expect(resultat.fragments).toHaveLength(2)
    expect(resultat.fragments[0].debut).toBe(0)
    expect(resultat.fragments[1].fin).toBe(texte.length)
    expect(resultat.fragments[1].debut).toBeLessThan(resultat.fragments[0].fin)
  })

  test('un refus persistant ne produit pas une boucle de requêtes', async () => {
    const client = { analyser: vi.fn().mockRejectedValue(new ErreurPredetection('contexte')) }
    const resultat = await analyserPredetection(configuration, [{ entretienId: 'e1', corpsTexte: doc('a'.repeat(8000)) }], client)
    expect(resultat.etat).toBe('partielle')
    expect(client.analyser).toHaveBeenCalledTimes(3)
    expect(resultat.fragments.some((f) => f.etat === 'non-analyse')).toBe(true)
  })

  test('refuse les identifiants ambigus et les documents illisibles avant tout envoi', async () => {
    const client = { analyser: vi.fn() }
    await expect(analyserPredetection(configuration, [...sources(), ...sources()], client)).rejects.toMatchObject({ code: 'configuration' })
    await expect(analyserPredetection(configuration, [{ entretienId: 'e1', corpsTexte: null }], client)).rejects.toMatchObject({ code: 'source' })
    await expect(analyserPredetection(configuration, [{ entretienId: 'e1', corpsTexte: { type: 'doc', content: [{ type: 'unsupported' }] } }], client))
      .rejects.toMatchObject({ code: 'source' })
    expect(client.analyser).not.toHaveBeenCalled()
  })
})
