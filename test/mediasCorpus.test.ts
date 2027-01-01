// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useMediasCorpus } from '../src/renderer/composables/corpus/useMediasCorpus'
import { genererEtEcrireWaveform } from '../src/renderer/audio/waveform'

vi.mock('../src/renderer/audio/waveform', () => ({
  urlMediaAudio: (chemin: string) => `media:${chemin}`,
  urlMediaWaveform: (id: string) => `waveform:${id}`,
  genererEtEcrireWaveform: vi.fn(async () => null),
}))
afterEach(() => vi.unstubAllGlobals())

function lecteur(audioRef: string | null, copie: string | null, externe = false) {
  const charger = vi.fn(), verifier = vi.fn(async () => ({ ok: true }))
  vi.stubGlobal('window', { sonal: {
    corpus: { audios: vi.fn(async () => ({ e: { audio: copie, waveform: copie ? 'png/e.png' : null } })) },
    distant: { verifierMedia: verifier, surEtatLectureMedia: vi.fn(() => vi.fn()) },
  } })
  const deps: Parameters<typeof useMediasCorpus>[0] = {
    membership: ref({}), selection: { corpusSelId: ref(null), corpusSelMeta: ref(null), rafraichirMetaSelection: async () => {} },
    entretien: { ouvertId: ref('e'), meta: { audioRef, audioDistant: { chemin: 'medias/voix.wav', fournisseur: externe ? 'webdav' : 'gitlab' } },
      sauver: async () => {}, reouvrir: async () => true },
    chargerLecteur: charger, perimerScanAnon: () => {}, choisirSrt: async () => null,
    distantActif: () => true, fournisseurDistant: () => 'gitlab', etatBaseMedia: () => 'configuree', actualiserDistant: async () => true,
  }
  return { medias: useMediasCorpus(deps), charger, verifier, deps }
}

describe('résolution du lecteur après migration', () => {
  it('charge la copie miroir du dépôt sans audioRef locale et sans consulter WebDAV', async () => {
    const f = lecteur(null, '/miroir/medias/voix.wav')
    await f.medias.majAudioEntretien('e')
    expect(f.charger).toHaveBeenCalledExactlyOnceWith('media:/miroir/medias/voix.wav', 'waveform:e')
    expect(f.verifier).not.toHaveBeenCalled()
    expect(f.deps.entretien.meta.audioRef).toBeNull()
  })

  it('utilise aussi une association propre au poste plutôt que la référence d’un autre poste', async () => {
    const f = lecteur('/autre-poste/voix.wav', '/mon-poste/voix.wav')
    await f.medias.majAudioEntretien('e')
    expect(f.charger).toHaveBeenCalledExactlyOnceWith('media:/mon-poste/voix.wav', 'waveform:e')
    expect(f.deps.entretien.meta.audioRef).toBe('/autre-poste/voix.wav')
  })

  it('conserve la préparation distante lorsque le média externe n’a pas de copie locale', async () => {
    const f = lecteur(null, null, true)
    await f.medias.majAudioEntretien('e')
    expect(f.charger).toHaveBeenCalledExactlyOnceWith(null, null)
    expect(f.verifier).toHaveBeenCalledExactlyOnceWith('medias/voix.wav')
    expect(f.medias.etatAudioOuvert.value.etat).toBe('distant-gitlab')
  })
})

describe('forme d’onde à l’ouverture d’un entretien', () => {
  function banc(onde: string | null) {
    const charger = vi.fn(), afficherOnde = vi.fn()
    const audios = vi.fn(async () => ({ e: { audio: '/poste/voix.wav', waveform: null as string | null } }))
    vi.stubGlobal('window', { sonal: { corpus: { audios }, distant: { surEtatLectureMedia: vi.fn(() => vi.fn()) } } })
    vi.mocked(genererEtEcrireWaveform).mockReset().mockImplementation(async () => {
      audios.mockResolvedValue({ e: { audio: '/poste/voix.wav', waveform: onde } })
      return onde
    })
    const medias = useMediasCorpus({
      membership: ref({}), selection: { corpusSelId: ref(null), corpusSelMeta: ref(null), rafraichirMetaSelection: async () => {} },
      entretien: { ouvertId: ref('e'), meta: { audioRef: '/poste/voix.wav' }, sauver: async () => {}, reouvrir: async () => true },
      chargerLecteur: charger, afficherOndeLecteur: afficherOnde, perimerScanAnon: () => {}, choisirSrt: async () => null,
      distantActif: () => false, fournisseurDistant: () => null, etatBaseMedia: () => 'sans-objet', actualiserDistant: async () => true,
    })
    return { medias, charger, afficherOnde }
  }

  it('l’audio est chargé sans attendre le calcul, la forme d’onde s’affiche ensuite', async () => {
    const b = banc('png/e.png')
    await b.medias.majAudioEntretien('e')
    expect(b.charger).toHaveBeenCalledExactlyOnceWith('media:/poste/voix.wav', null)
    await vi.waitFor(() => expect(b.afficherOnde).toHaveBeenCalledWith('waveform:e'))
    expect(b.charger).toHaveBeenCalledTimes(1)
  })

  it('un audio dont la forme d’onde échoue n’est pas relu à chaque ouverture', async () => {
    const b = banc(null)
    await b.medias.majAudioEntretien('e')
    await vi.waitFor(() => expect(genererEtEcrireWaveform).toHaveBeenCalledTimes(1))
    await b.medias.majAudioEntretien('e')
    await b.medias.regenererOndesManquantes()
    expect(genererEtEcrireWaveform).toHaveBeenCalledTimes(1)
    expect(b.afficherOnde).not.toHaveBeenCalled()
  })

  it('plusieurs ajouts rapprochés : un seul audio est décodé à la fois', async () => {
    const b = banc('png/e.png')
    const fins: Array<() => void> = []
    vi.mocked(genererEtEcrireWaveform).mockReset().mockImplementation(
      (id) => new Promise((resolve) => fins.push(() => resolve(`png/${id}.png`))),
    )
    const ondes = [b.medias.genererOnde('a', '/poste/a.wav'), b.medias.genererOnde('b', '/poste/b.wav')]
    await vi.waitFor(() => expect(fins).toHaveLength(1))
    fins[0]()
    await vi.waitFor(() => expect(fins).toHaveLength(2))
    fins[1]()
    await Promise.all(ondes)
    expect(vi.mocked(genererEtEcrireWaveform).mock.calls.map(([id]) => id)).toEqual(['a', 'b'])
  })
})

describe('audio importé dans un corpus en ligne', () => {
  function banc(options: { ouvert?: string | null; televersement?: boolean; refus?: string } = {}) {
    const envois: string[] = []
    const designerAudio = vi.fn(async () => ({ ok: true }))
    const televerserAudio = vi.fn(async (_source: string, cible: string) => {
      envois.push(cible)
      if (options.refus) return { ok: false, raison: options.refus }
      if (cible === 'medias/voix.wav') return { ok: false, raison: 'existe', suggere: 'medias/voix-2.wav' }
      return { ok: true, taille: 1042 }
    })
    vi.stubGlobal('window', { sonal: { distant: { televerserAudio, designerAudio, surEtatLectureMedia: vi.fn(() => vi.fn()) } } })
    const sauver = vi.fn(async () => {})
    const meta: { audioRef: string | null; audioDistant?: { chemin: string } | null } = { audioRef: '/poste/voix.wav', audioDistant: null }
    const deps: Parameters<typeof useMediasCorpus>[0] = {
      membership: ref({}), selection: { corpusSelId: ref(null), corpusSelMeta: ref(null), rafraichirMetaSelection: async () => {} },
      entretien: { ouvertId: ref(options.ouvert ?? null), meta, sauver, reouvrir: async () => true },
      chargerLecteur: vi.fn(), perimerScanAnon: () => {}, choisirSrt: async () => null,
      distantActif: () => true, fournisseurDistant: () => 'webdav', etatBaseMedia: () => 'sans-objet', actualiserDistant: async () => true,
      televersementPossible: () => options.televersement ?? true,
    }
    return { medias: useMediasCorpus(deps), envois, designerAudio, sauver, meta }
  }

  it('entretien fermé : envoyé dans « medias » sous un nom libre, puis relié à l’entretien', async () => {
    const b = banc()
    await b.medias.partagerAudio('e', 'C:\\enquete\\voix.wav')
    expect(b.envois).toEqual(['medias/voix.wav', 'medias/voix-2.wav'])
    expect(b.designerAudio).toHaveBeenCalledExactlyOnceWith('e', 'medias/voix-2.wav', 1042)
  })

  it('entretien ouvert : la désignation passe par l’entretien, enregistré aussitôt', async () => {
    const b = banc({ ouvert: 'e' })
    await b.medias.partagerAudio('e', '/enquete/voix.wav')
    expect(b.meta.audioDistant).toMatchObject({ chemin: 'medias/voix-2.wav', taille: 1042 })
    expect(b.sauver).toHaveBeenCalled()
    expect(b.designerAudio).not.toHaveBeenCalled()
    expect(b.meta.audioRef).toBe('/poste/voix.wav')
  })

  it('refus du serveur : rien n’est relié, l’audio local reste', async () => {
    const b = banc({ refus: '507' })
    await b.medias.partagerAudio('e', '/enquete/voix.wav')
    expect(b.designerAudio).not.toHaveBeenCalled()
    expect(b.meta.audioRef).toBe('/poste/voix.wav')
  })

  it('serveur sans dépôt de médias : rien n’est envoyé', async () => {
    const b = banc({ televersement: false })
    await b.medias.partagerAudio('e', '/enquete/voix.wav')
    expect(b.envois).toEqual([])
  })
})
