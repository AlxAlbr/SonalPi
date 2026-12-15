import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { useLexicoCorpus } from '../src/renderer/composables/corpus/useLexicoCorpus'
import { useSourcesAnalyseCorpus } from '../src/renderer/composables/corpus/useSourcesAnalyseCorpus'
import {
  abregerLibelles, celluleMarquanteLexico, cellulesLexico, formaterCelluleLexico, repartirLexico, specificiteLexico,
} from '../src/shared/lexico/comparaison'
import { exporterTableauLexico } from '../src/shared/lexico/export'
import { traitementsLexicoParDefaut } from '../src/shared/lexico/traitements'
import { filtresLexicoParDefaut, type OccurrenceLexico } from '../src/shared/lexico/types'
import { selectionnerOccurrencesLexico } from '../src/shared/lexico/moteur'

function occurrence(forme: string, themeIds: string[], from = 0, extra: Partial<OccurrenceLexico> = {}): OccurrenceLexico {
  return {
    id: `${forme}-${from}`, forme, texte: forme, entretienId: 'e1', titreEntretien: 'E1', from, to: from + forme.length,
    participationIndex: 0, locuteurId: null, interviewer: false, valeursEntretien: {}, valeursParticipation: {},
    themeIds, pseudonyme: false, ...extra,
  }
}

describe('Lexico — comparaison entre groupes', () => {
  it('compte chaque forme par groupe, avec des groupes qui se recouvrent, et retire les groupes vides', () => {
    const occurrences = [
      occurrence('oui', ['a']), occurrence('oui', ['a', 'b'], 1), occurrence('non', ['b'], 2), occurrence('non', [], 3),
    ]
    const groupes = [{ id: 'a', libelle: 'Rencontres' }, { id: 'b', libelle: 'Raison' }, { id: 'c', libelle: 'Vide' }]
    const repartition = repartirLexico(occurrences, groupes, (item) => item.themeIds.map((id) => groupes.findIndex((g) => g.id === id)))
    expect(repartition.groupes.map((groupe) => [groupe.id, groupe.court, groupe.taille])).toEqual([['a', 'Renc.', 2], ['b', 'Raison', 2]])
    expect(repartition.total).toBe(4)
    expect(repartition.effectifs.get('oui')).toEqual([2, 1])
    expect(repartition.effectifs.get('non')).toEqual([0, 1])
    const cellules = cellulesLexico(repartition, 'oui', 2)
    expect(cellules.map((cellule) => cellule.effectif)).toEqual([2, 1])
    expect(cellules[0].pourcentage).toBe(100)
    expect(formaterCelluleLexico(cellules[1], 'pourcentage')).toBe('50 %')
  })

  it('l’indice de spécificité suit le modèle hypergéométrique', () => {
    // 1 chance sur 10 de tomber dans un groupe de 10 occurrences sur 100.
    expect(specificiteLexico(1, 1, 10, 100)).toBeCloseTo(1, 5)
    // Toutes les occurrences dans le groupe : très spécifique.
    expect(specificiteLexico(10, 10, 20, 1000)).toBeGreaterThan(10)
    // Aucune occurrence là où on en attendait 50 : très négatif.
    expect(specificiteLexico(0, 100, 500, 1000)).toBeLessThan(-10)
    // Effectif conforme à l'attendu : proche de zéro.
    expect(Math.abs(specificiteLexico(10, 100, 100, 1000))).toBeLessThan(0.6)
    expect(specificiteLexico(3, 5, 0, 100)).toBe(0)
  })

  it('reste calculable sur de grands corpus sans valeurs infinies', () => {
    const indice = specificiteLexico(4000, 5000, 200000, 1000000)
    expect(Number.isFinite(indice)).toBe(true)
    expect(indice).toBeGreaterThan(100)
  })

  it('ne met pas en évidence une occurrence isolée, même rare', () => {
    expect(celluleMarquanteLexico({ effectif: 1, pourcentage: 1, specificite: 5 }, 2)).toBe(false)
    expect(celluleMarquanteLexico({ effectif: 3, pourcentage: 1, specificite: 2.5 }, 2)).toBe(true)
    expect(celluleMarquanteLexico({ effectif: 3, pourcentage: 1, specificite: 2.5 }, 4)).toBe(false)
  })

  it('formate l’indice avec un signe et une décimale', () => {
    expect(formaterCelluleLexico({ effectif: 3, pourcentage: 1, specificite: 2.46 }, 'specificite')).toBe('+2,5')
    expect(formaterCelluleLexico({ effectif: 0, pourcentage: 0, specificite: -1.04 }, 'specificite')).toBe('−1,0')
    expect(formaterCelluleLexico({ effectif: 1234, pourcentage: 0, specificite: 0 }, 'effectifs')).toBe('1 234')
  })

  it('abrège les libellés de colonnes sans créer de doublons', () => {
    expect(abregerLibelles(['Rencontres', 'Raison', 'Ancrage'])).toEqual(['Renc.', 'Raison', 'Ancr.'])
    const abreges = abregerLibelles(['Parcours scolaire', 'Parcours professionnel'])
    expect(new Set(abreges).size).toBe(2)
    expect(abregerLibelles(['Formation', 'Formalités'])).toEqual(['Format.', 'Formal.'])
  })

  it('exporte une colonne par groupe après les colonnes habituelles', () => {
    const contenu = exporterTableauLexico([{ forme: 'oui', occurrences: 3, entretiens: 1, details: [] }], [], 'tsv',
      new Date('2025-01-01T00:00:00.000Z'), { titres: ['Rencontres', 'Raison'], valeurs: () => [2, 1] })
    expect(contenu).toContain('Forme\tOccurrences\tEntretiens\tRencontres\tRaison')
    expect(contenu).toContain('oui\t3\t1\t2\t1')
  })
})

describe('Lexico — filtre des thèmes', () => {
  it('les passages codés suivent les thèmes cochés, les autres la case « Passages sans thème »', () => {
    const occurrences = [occurrence('travail', ['t1']), occurrence('famille', ['t2'], 1), occurrence('libre', [], 2)]
    const formes = (modifier: (filtres: ReturnType<typeof filtresLexicoParDefaut>) => void) => {
      const filtres = filtresLexicoParDefaut()
      modifier(filtres)
      return selectionnerOccurrencesLexico(occurrences, filtres, { variables: [], cas: {} }).map((item) => item.forme)
    }
    expect(formes(() => {})).toEqual(['travail', 'famille', 'libre'])
    expect(formes((filtres) => { filtres.themes = { mode: 'choix', ids: ['t1'] } })).toEqual(['travail', 'libre'])
    expect(formes((filtres) => { filtres.passagesSansTheme = false })).toEqual(['travail', 'famille'])
    expect(formes((filtres) => { filtres.themes = { mode: 'choix', ids: [] }; filtres.passagesSansTheme = false })).toEqual([])
  })
})

describe('Lexico — texte original des concordances', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('l’index reste pseudonymisé ; le contexte est lu dans la source seulement à la demande', async () => {
    const texte = 'Bonjour Jean merci'
    const data = {
      corpsTexte: { type: 'doc', content: [{ type: 'paragraph', attrs: { loc: 1 }, content: [{ type: 'text', text: texte }] }] },
      annotations: [{ id: 'a1', type: 'anon', from: 9, to: 13, auteur: 'test', etat: 'anonymise', pseudo: '[Paul]' }],
      participations: [{ id: 'p1', index: 1, nom: 'X', interviewer: false, valeursLoc: {}, locuteurRef: null }],
      meta: { valeursGen: {} },
    }
    vi.stubGlobal('window', { sonal: { corpus: {
      inventaireIdentitesLocuteurs: async () => ({ locuteurs: [], participations: [], notes: [], indisponibles: [] }),
      lireEntretien: async () => ({ ok: true, data }),
    } } })
    const scope = effectScope()
    const lexico = scope.run(() => {
      const deps = {
        membership: ref({ e1: { titre: 'E1', date: null, lastModified: '' } }), variables: ref([]), codebook: ref([]), cas: ref({}),
        traitements: ref(traitementsLexicoParDefaut()), ouvertId: ref(null), sourceOuverte: () => null, ouvrirSource: vi.fn(),
      }
      return useLexicoCorpus({ ...deps, sources: useSourcesAnalyseCorpus(deps) })
    })!
    await lexico.actualiserLexico()
    expect(JSON.stringify(lexico.occurrencesLexico.value)).not.toContain('Jean')
    const merci = lexico.occurrencesRetenuesLexico.value.find((item) => item.forme === 'merci')!
    expect(lexico.contexteOccurrenceLexico(merci, 'pseudonymise')).toEqual({ avant: 'Bonjour [Paul] ', texte: 'merci', apres: '' })
    expect(lexico.contexteOccurrenceLexico(merci, 'original')).toEqual({ avant: 'Bonjour Jean ', texte: 'merci', apres: '' })
    const pseudo = lexico.occurrencesRetenuesLexico.value.find((item) => item.pseudonyme)!
    expect(lexico.contexteOccurrenceLexico(pseudo, 'pseudonymise').texte).toBe('[Paul]')
    expect(lexico.contexteOccurrenceLexico(pseudo, 'original').texte).toBe('Jean')
    // Une seconde mise à jour reprend l'index de l'entretien inchangé sans le reconstruire.
    const avant = lexico.occurrencesLexico.value[0]
    await lexico.actualiserLexico()
    expect(lexico.occurrencesLexico.value[0]).toBe(avant)
    scope.stop()
  })
})
