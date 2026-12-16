// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useOperationsCorpus } from '../src/renderer/composables/corpus/useOperationsCorpus'

afterEach(() => vi.unstubAllGlobals())

function banc() {
  const etapes: string[] = []
  const corpus = { membership: { n: { titre: 'voix' } }, codebook: {}, variables: {}, categoriesNote: [] }
  vi.stubGlobal('window', { sonal: { corpus: {
    importer: vi.fn(async () => ({ id: 'n', corpus })),
    creerEntretienVide: vi.fn(async () => ({ id: 'n', corpus })),
    assignerAudio: vi.fn(async () => { etapes.push('audio'); return { audioRef: '/poste/voix.wav' } }),
  } } })
  const membership = ref<Record<string, unknown>>({})
  // Ces traitements ne se terminent jamais : l'ajout ne doit pas les attendre.
  const sansFin = () => new Promise<never>(() => {})
  const genererOnde = vi.fn(sansFin)
  const rafraichirUsages = vi.fn(sansFin)
  const ouvrirEntretien = vi.fn(async () => { etapes.push('ouverture') })
  const operations = useOperationsCorpus({
    corpus: {
      membership, majCodebook: () => {}, majVariables: () => {}, majCategoriesNote: () => {},
      perimerScanAnon: () => {}, rafraichirScanAnon: sansFin, rafraichirUsages,
      rafraichirReglesAnon: async () => { etapes.push('regles') },
    },
    entretien: { ouvertId: ref(null), sauver: async () => {} },
    cycle: { ouvrirEntretien },
    medias: { genererOnde, rafraichirAudios: async () => {} },
  } as unknown as Parameters<typeof useOperationsCorpus>[0])
  const surCreation = () => { etapes.push(`liste:${Object.keys(membership.value).join()}`) }
  return { operations, etapes, genererOnde, rafraichirUsages, ouvrirEntretien, surCreation }
}

describe('ajout d’un entretien', () => {
  it('audio seul : la liste est à jour d’abord, et la forme d’onde ne retient pas l’ajout', async () => {
    const b = banc()
    await expect(b.operations.ajouterEntretien(null, '/poste/voix.wav', { surCreation: b.surCreation })).resolves.toBe('n')
    expect(b.etapes).toEqual(['liste:n', 'audio', 'ouverture'])
    expect(b.genererOnde).toHaveBeenCalledExactlyOnceWith('n', '/poste/voix.wav')
  })

  it('texte et audio : les règles importées sont connues avant l’ouverture, les bilans suivent', async () => {
    const b = banc()
    await b.operations.ajouterEntretien({ nom: 'voix.txt', contenu: 'Bonjour.' }, '/poste/voix.wav', { surCreation: b.surCreation })
    expect(b.etapes).toEqual(['liste:n', 'regles', 'audio', 'ouverture'])
    expect(b.rafraichirUsages).toHaveBeenCalledTimes(1)
  })

  it('l’entretien reste fermé si l’utilisateur est passé à autre chose', async () => {
    const b = banc()
    await b.operations.ajouterEntretien(null, '/poste/voix.wav', { ouvrir: () => false })
    expect(b.ouvrirEntretien).not.toHaveBeenCalled()
  })
})
