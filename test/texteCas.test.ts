import { describe, expect, test } from 'vitest'
import { decrireOrigine, pluriel, problemesCas, resumeCas } from '../src/renderer/components/organiser/cas/texteCas'
import type { PassageCasProjete, VueMateriauxCas } from '../src/renderer/editor/cas'
import { variableFamille } from './fixtures/casFamilles'

const noms = {
  personne: (id: string) => ({ k: 'Karine', p: 'Paul' })[id] ?? (id.startsWith('n') ? `Personne ${id.slice(1)}` : undefined),
  entretien: (id: string) => ({ e1: 'Entretien Karine' })[id],
  variables: [variableFamille()],
}
const passage = (entretienId: string, etat: PassageCasProjete['etat'] = 'disponible'): PassageCasProjete => ({
  origine: { type: 'regle-entretien', entretienId }, etat, titreEntretien: entretienId, texte: '', locuteurs: [], from: 0, to: 1, diagnostic: null,
})
const vue = (partiel: Partial<VueMateriauxCas> = {}, passagesDisponibles = 0): VueMateriauxCas => ({
  passages: [], diagnosticsRegles: [], problemes: 0, ...partiel,
  metriques: { rattachementsManuels: 0, passagesDisponibles, sourcesDistinctes: 0, motsSansDoubleCompte: 0, caracteresSansDoubleCompte: 0, chevauchements: 0 },
})

describe('phrases affichées à propos d’un cas', () => {
  test('accorde les nombres et ne compte que les entretiens lus', () => {
    expect([pluriel(1, 'passage'), pluriel(2, 'passage'), pluriel(2, 'cas')]).toEqual(['1 passage', '2 passages', '2 cas'])
    expect(resumeCas(vue())).toBe('Aucun passage')
    expect(resumeCas(vue({ passages: [passage('e1'), passage('e1'), passage('e2', 'repere-introuvable')] }, 2))).toBe('2 passages · 1 entretien')
  })

  test('explique l’origine des passages, personnes par personnes', () => {
    expect(decrireOrigine({ type: 'locuteur', locuteurId: 'k', inclureEnqueteurs: false }, noms)[0].phrase)
      .toBe('Toutes les paroles de Karine, sauf quand la personne pose les questions.')
    expect(decrireOrigine({ type: 'locuteurs', membres: [
      { locuteurId: 'k', inclureEnqueteurs: true }, { locuteurId: 'p', inclureEnqueteurs: true }, { locuteurId: 'x', inclureEnqueteurs: false },
    ] }, noms).map(({ phrase }) => phrase)).toEqual([
      'Toutes les paroles d’une personne supprimée, sauf quand la personne pose les questions.',
      'Toutes les paroles de Karine et Paul, y compris quand ces personnes posent les questions.',
    ])
    expect(decrireOrigine({ type: 'entretiens', entretienIds: ['e1'] }, noms)[0].phrase).toBe('Tout le texte de « Entretien Karine », questions comprises.')
    expect(decrireOrigine({ type: 'modalite', variableId: 'v', modaliteId: 'a', portee: 'participation', inclureEnqueteurs: false }, noms)[0].phrase)
      .toBe('Toutes les paroles des personnes dont « Établissement » vaut « A », sauf quand elles posent les questions.')
  })

  test('abrège une longue liste sans la perdre', () => {
    const [origine] = decrireOrigine({ type: 'locuteurs', membres: Array.from({ length: 30 }, (_, i) => ({ locuteurId: `n${i}`, inclureEnqueteurs: false })) }, noms)
    expect(origine.phrase).toContain('Personne 0, Personne 1, Personne 2 et 27 autres personnes')
    expect(origine.noms).toHaveLength(30)
  })

  test('réunit les problèmes semblables et nomme les entretiens une seule fois', () => {
    const illisible = (locuteurId: string) => ({ type: 'source-indisponible' as const, locuteurId, entretienId: 'e1', diagnostic: '' })
    expect(problemesCas(vue({ diagnosticsRegles: [illisible('k'), illisible('p')], passages: [passage('e1', 'source-indisponible'), passage('e2', 'repere-introuvable')] }), () => 'Entretien Karine')).toEqual([
      '« Entretien Karine » n’a pas pu être lu : la liste des passages est peut-être incomplète.',
      'Un passage ajouté à la main est introuvable ; il est signalé dans la liste.',
    ])
    expect(problemesCas(vue(), String)).toEqual([])
  })
})
