import { afterEach, describe, expect, test, vi } from 'vitest'
import { effectScope, ref, type EffectScope } from 'vue'
import { useCycleCorpus } from '../src/renderer/composables/corpus/useCycleCorpus'
import { afficherErreurGlobale, effacerErreurGlobale, erreurGlobale } from '../src/renderer/erreurs'
import { squeletteCorpus } from '../src/shared/corpus/squelette'
import type { OuvertureDistante } from '../src/shared/distant'

const scopes: EffectScope[] = []
const contexteOuverture = 'Ouverture du corpus refusée'
const erreurAncienCorpus = 'Ce projet contient un ancien fichier corpus.json.'

afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
  vi.unstubAllGlobals()
  effacerErreurGlobale()
})

function banc() {
  const corpus = squeletteCorpus('Test1')
  const ouverture = {
    dir: '/miroirs/test1', nom: 'Test1', corpus,
    distant: { id: 'nextcloud-test1', fournisseur: 'webdav' }, verrous: [],
  } as OuvertureDistante
  const webdav = { ouvrir: vi.fn(async () => ouverture) }
  const gitlab = { ouvrir: vi.fn(async (): Promise<OuvertureDistante> => { throw new Error(erreurAncienCorpus) }) }
  vi.stubGlobal('window', { sonal: {
    ouverture: { surDemande: () => () => {} },
    corpus: { surSuppressionCourant: () => () => {} },
    media: { lireLargeurVideo: async () => null },
    webdav, gitlab,
  } })
  const deps: Parameters<typeof useCycleCorpus>[0] = {
    vue: ref('accueil'),
    profil: {
      dossierCourantNom: ref(''), recents: ref([]),
      rafraichirRecents: vi.fn(async () => {}), majDossierCourant: vi.fn(async () => {}),
      choisirDossier: vi.fn(async () => null), ouvrirDossier: vi.fn(async () => corpus),
    },
    corpus: {
      membership: ref({}), recueils: ref({}), cas: ref({}), famillesCas: ref({}), attributsCas: ref({}),
      tableaubord: ref(null), lexico: ref(corpus.lexico!), paramsAnon: ref(corpus.paramsAnon!), reglesAnon: ref([]),
      majCodebook: vi.fn(), majVariables: vi.fn(), majCategoriesNote: vi.fn(),
      rafraichirUsages: vi.fn(async () => {}), perimerScanAnon: vi.fn(), reinitialiserScanAnon: vi.fn(),
      reinitialiserMatrice: vi.fn(),
    },
    entretien: {
      ouvertId: ref(null), verrouAutrui: () => false, ouvrir: async () => true,
      reinitialiser: vi.fn(), viderSauvegarde: async () => {}, annulerEtAttendreSauvegarde: async () => {},
      positionTexte: () => null, allerAuTexte: vi.fn(),
    },
    audio: {
      position: ref(0), largeurVideo: ref(0), estCharge: () => false,
      charger: vi.fn(), seek: vi.fn(), definirLargeurVideo: vi.fn(),
    },
    medias: {
      rafraichirAudios: vi.fn(async () => {}), rafraichirIntegriteAudios: vi.fn(async () => {}),
      regenererOndesManquantes: vi.fn(async () => {}), majAudioEntretien: vi.fn(async () => {}),
    },
    distant: {
      idCourant: ref(null), lectureSeule: ref(false), entretienEditable: ref(false), statutSession: ref({ etat: 'aucune' }),
      activer: vi.fn(), rafraichirOrphelins: vi.fn(async () => {}), quitter: vi.fn(), appliquerStatutSession: vi.fn(),
    },
    effets: {
      reinitialiserSelection: vi.fn(), reinitialiserOutilsCorpus: vi.fn(), deselectionner: vi.fn(),
      apresOuvertureEntretien: vi.fn(async () => {}), raccrocherModeCorpus: vi.fn(async () => {}),
      suspendreNavigationProjet: vi.fn(), restaurerNavigationProjet: vi.fn(async () => {}), reactiverNavigationProjet: vi.fn(),
    },
  }
  const scope = effectScope()
  scopes.push(scope)
  const cycle = scope.run(() => useCycleCorpus(deps))!
  return { cycle, deps, webdav, gitlab, corpus, ouverture }
}

const recentNextcloud = { type: 'distant' as const, id: 'nextcloud-test1', nom: 'Test1', url: 'https://cloud.example.org/Test1' }

describe.each(['local', 'webdav', 'gitlab'] as const)('portée de pseudonymisation à l’ouverture : %s', fournisseur => {
  test.each(['neuf', 'sans préférence', 'corpus', 'entretien'] as const)('%s : ne réécrit pas le corpus', async cas => {
    const { cycle, deps, gitlab, corpus, ouverture } = banc()
    if (cas === 'corpus' || cas === 'entretien') corpus.paramsAnon = { prioriteValidation: cas }
    if (cas === 'sans préférence') {
      Object.assign(corpus, { paramsAnon: { thematiques: { actif: true, liste: ['LOC'] } } })
      corpus.reglesAnon.r = { id: 'r', entite: ['Valmont'], pseudos: ['Montfleury'] }
    }
    const avant = structuredClone(corpus)
    if (fournisseur === 'gitlab') {
      gitlab.ouvrir.mockResolvedValueOnce({ ...ouverture, distant: { ...ouverture.distant, fournisseur, baseMedia: null } } as OuvertureDistante)
    }
    await cycle.ouvrirRecent(fournisseur === 'local' ? { type: 'local', dir: '/test', nom: 'Test' } : { ...recentNextcloud, fournisseur })
    expect(deps.corpus.paramsAnon.value.prioriteValidation).toBe(cas === 'corpus' ? 'corpus' : 'entretien')
    expect(deps.corpus.reglesAnon.value).toEqual(Object.values(avant.reglesAnon))
    expect(corpus).toEqual(avant)
  })
})

describe('erreurs après changement de corpus', () => {
  test('retire le refus GitLab après l’ouverture réussie d’un récent Nextcloud', async () => {
    const { cycle, deps, webdav } = banc()
    try {
      await cycle.ouvrirRecent({ ...recentNextcloud, id: 'gitlab-ancien', fournisseur: 'gitlab' })
    } catch (erreur) {
      afficherErreurGlobale(erreur, contexteOuverture)
    }
    expect(erreurGlobale.value).toContain(erreurAncienCorpus)

    await cycle.ouvrirRecent(recentNextcloud)

    expect(webdav.ouvrir).toHaveBeenCalledWith('nextcloud-test1', undefined)
    expect(deps.profil.dossierCourantNom.value).toBe('Test1')
    expect(deps.vue.value).toBe('corpus')
    expect(erreurGlobale.value).toBeNull()
  })

  test('retire aussi l’ancien refus après l’ouverture d’un corpus local', async () => {
    const { cycle, deps } = banc()
    afficherErreurGlobale(erreurAncienCorpus, contexteOuverture)

    await cycle.ouvrirRecent({ type: 'local', dir: '/corpus/local', nom: 'Local' })

    expect(deps.profil.ouvrirDossier).toHaveBeenCalledWith('/corpus/local')
    expect(erreurGlobale.value).toBeNull()
  })

  test('retire aussi l’ancien refus après l’ouverture directe depuis la liste Nextcloud', async () => {
    const { cycle } = banc()
    afficherErreurGlobale(erreurAncienCorpus, contexteOuverture)

    await cycle.ouvrirCorpusWebDAV('nextcloud-test1')

    expect(erreurGlobale.value).toBeNull()
  })

  test('conserve une erreur sans rapport avec l’ouverture', async () => {
    const { cycle } = banc()
    const message = afficherErreurGlobale('Une opération sur les pseudonymes reste à terminer.')

    await cycle.ouvrirRecent(recentNextcloud)

    expect(erreurGlobale.value).toBe(message)
  })

  test('conserve une nouvelle erreur apparue pendant le chargement', async () => {
    const { cycle, deps } = banc()
    afficherErreurGlobale(erreurAncienCorpus, contexteOuverture)
    deps.corpus.rafraichirUsages = async () => {
      afficherErreurGlobale('Actualisation des données impossible.')
    }

    await cycle.ouvrirRecent(recentNextcloud)

    expect(erreurGlobale.value).toBe('Actualisation des données impossible.')
  })

  test('conserve un nouveau refus d’ouverture apparu pendant la restauration', async () => {
    const { cycle, deps } = banc()
    afficherErreurGlobale(erreurAncienCorpus, contexteOuverture)
    deps.effets.restaurerNavigationProjet = async () => {
      afficherErreurGlobale('Une autre ouverture a été refusée.', contexteOuverture)
    }

    await cycle.ouvrirRecent(recentNextcloud)

    expect(erreurGlobale.value).toBe(`${contexteOuverture} : Une autre ouverture a été refusée.`)
  })

  test('ne retire pas l’ancien message si le serveur refuse l’ouverture', async () => {
    const { cycle, webdav } = banc()
    const message = afficherErreurGlobale(erreurAncienCorpus, contexteOuverture)
    webdav.ouvrir.mockRejectedValueOnce(new Error('Serveur indisponible.'))

    await expect(cycle.ouvrirRecent(recentNextcloud)).rejects.toThrow('Serveur indisponible.')

    expect(erreurGlobale.value).toBe(message)
  })

  test('ne retire pas l’ancien message si la restauration échoue', async () => {
    const { cycle, deps } = banc()
    const message = afficherErreurGlobale(erreurAncienCorpus, contexteOuverture)
    deps.effets.restaurerNavigationProjet = async () => { throw new Error('Restauration impossible.') }

    await expect(cycle.ouvrirRecent(recentNextcloud)).rejects.toThrow('Restauration impossible.')

    expect(erreurGlobale.value).toBe(message)
    expect(deps.effets.reactiverNavigationProjet).toHaveBeenCalledOnce()
  })

  test('ne retire pas l’ancien message quand le choix d’un dossier est annulé', async () => {
    const { cycle } = banc()
    const message = afficherErreurGlobale(erreurAncienCorpus, contexteOuverture)

    await cycle.choisirDossier()

    expect(erreurGlobale.value).toBe(message)
  })
})
