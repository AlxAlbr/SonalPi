// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, createApp, nextTick, ref, type App } from 'vue'
import {
  effacerCritereSynthese,
  lignesBandeauSynthese,
  pastillesVisibles,
  type CritereBandeauSynthese,
} from '../src/shared/synthese/bandeau'
import type { ContexteResumeSynthese } from '../src/shared/synthese/resume'
import { filtresSyntheseParDefaut, type FiltresSynthese } from '../src/shared/synthese/types'
import BandeauRequeteSynthese from '../src/renderer/components/analyser/synthese/BandeauRequeteSynthese.vue'

const TOUS: CritereBandeauSynthese[] = ['themes', 'cas', 'entretiens', 'locuteurs', 'variables']

const contexte: ContexteResumeSynthese = {
  entretiens: [{ id: 'e1', nom: 'Entretien 1' }, { id: 'e2', nom: 'Entretien 2' }, { id: 'e3', nom: 'Entretien 3' }],
  themes: [{ id: 't1', nom: 'Logement' }, { id: 't2', nom: 'Emploi' }, { id: 't3', nom: 'Santé' }],
  cas: [{ id: 'c1', nom: 'Aidants' }],
  locuteurs: [{ id: 'l1', nom: 'Alice' }, { id: 'l2', nom: 'Bob' }] as ContexteResumeSynthese['locuteurs'],
  variables: [{
    id: 'age', lib: 'Âge', portee: 'participation',
    modalites: [{ id: 'jeune', lib: '18–25' }, { id: 'adulte', lib: '26–60' }],
  }] as ContexteResumeSynthese['variables'],
}

function avec(modif: Partial<FiltresSynthese>): FiltresSynthese {
  return { ...filtresSyntheseParDefaut(), ...modif }
}

function ligne(filtres: FiltresSynthese, critere: CritereBandeauSynthese) {
  return lignesBandeauSynthese(filtres, contexte, TOUS).find((item) => item.critere === critere)!
}

describe('Bandeau de requête — résumé des critères', () => {
  test('à l’état initial, chaque ligne affiche un texte et rien n’est à effacer', () => {
    const lignes = lignesBandeauSynthese(filtresSyntheseParDefaut(), contexte, TOUS)
    expect(lignes.map((item) => [item.libelle, item.texte, item.pastilles.length, item.parDefaut])).toEqual([
      ['Thèmes', 'Aucun thème', 0, true],
      ['Cas', 'Aucun', 0, true],
      ['Entretiens', 'Tous (3)', 0, true],
      ['Locuteurs', 'Enquêtés', 0, true],
      ['Variables', 'Aucune', 0, true],
    ])
  })

  test('seules les lignes demandées sont produites, dans l’ordre donné', () => {
    const lignes = lignesBandeauSynthese(filtresSyntheseParDefaut(), contexte, ['themes', 'entretiens'])
    expect(lignes.map((item) => item.critere)).toEqual(['themes', 'entretiens'])
  })

  test('les thèmes choisis suivent l’ordre du codebook et le bilan précise la correspondance', () => {
    const filtres = avec({ themes: { mode: 'choix', ids: ['t3', 't1'] }, correspondanceThemes: 'tous-au-meme-endroit' })
    const themes = ligne(filtres, 'themes')
    expect(themes.pastilles).toEqual(['Logement', 'Santé'])
    expect(themes.parDefaut).toBe(false)
    expect(themes.bilan).toBe('2 choisis, tous au même endroit')
  })

  test('un élément disparu du corpus reste signalé', () => {
    expect(ligne(avec({ cas: { mode: 'choix', ids: ['c1', 'perdu'] } }), 'cas').pastilles)
      .toEqual(['Aidants', 'Introuvable (perdu)'])
  })

  test('les entretiens : tous cochés, une partie, ou aucun', () => {
    expect(ligne(avec({ entretiens: { mode: 'choix', ids: ['e1', 'e2', 'e3'] } }), 'entretiens'))
      .toMatchObject({ pastilles: [], texte: 'Tous (3)', parDefaut: false })
    expect(ligne(avec({ entretiens: { mode: 'choix', ids: ['e2'] } }), 'entretiens'))
      .toMatchObject({ pastilles: ['Entretien 2'], bilan: '1 sur 3' })
    expect(ligne(avec({ entretiens: { mode: 'choix', ids: [] } }), 'entretiens'))
      .toMatchObject({ pastilles: [], texte: 'Aucun', parDefaut: false })
  })

  test('les locuteurs : enquêteurs ajoutés, choix précis et cas particuliers', () => {
    expect(ligne(avec({ inclureEnqueteurs: true }), 'locuteurs'))
      .toMatchObject({ pastilles: ['Enquêtés', 'Enquêteurs'], parDefaut: false })
    const precis = avec({
      inclureEnqueteurs: true,
      locuteurs: { selection: { mode: 'choix', ids: ['l2'] }, sansIdentiteCommune: true, sansParticipation: false },
    })
    expect(ligne(precis, 'locuteurs').pastilles).toEqual(['Bob', 'Locuteurs non associés', 'Enquêteurs inclus'])
  })

  test('les variables : une pastille par modalité, « non renseigné » compris', () => {
    const filtres = avec({ variables: { age: { portee: 'participation', modaliteIds: ['adulte', 'jeune'], nonRenseigne: true } } })
    expect(ligne(filtres, 'variables')).toMatchObject({
      pastilles: ['Âge : 18–25', 'Âge : 26–60', 'Âge : non renseigné'],
      bilan: '1 filtre',
    })
  })

  test('effacer un critère ne touche pas aux autres', () => {
    const filtres = avec({
      themes: { mode: 'choix', ids: ['t1'] },
      inclureEnqueteurs: true,
      locuteurs: { selection: { mode: 'choix', ids: ['l1'] }, sansIdentiteCommune: false, sansParticipation: true },
    })
    const sansLocuteurs = effacerCritereSynthese(filtres, 'locuteurs')
    expect(sansLocuteurs.themes).toEqual({ mode: 'choix', ids: ['t1'] })
    expect(sansLocuteurs.inclureEnqueteurs).toBe(false)
    expect(sansLocuteurs.locuteurs).toEqual(filtresSyntheseParDefaut().locuteurs)
    expect(effacerCritereSynthese(filtres, 'themes').themes).toEqual({ mode: 'sans-restriction' })
  })

  test('les pastilles qui ne tiennent pas sur la ligne sont regroupées', () => {
    expect(pastillesVisibles([50, 50, 50], 200, 30)).toBe(3)
    expect(pastillesVisibles([50, 50, 50, 50], 160, 30)).toBe(2)
    // La première pastille reste toujours visible, quitte à être raccourcie.
    expect(pastillesVisibles([400, 50], 160, 30)).toBe(1)
  })
})

const injection = vi.hoisted(() => ({ sonal: undefined as unknown }))
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => injection.sonal }))
const applications: App[] = []
afterEach(() => {
  applications.splice(0).forEach((app) => app.unmount())
  document.body.replaceChildren()
})

async function banc(filtres: FiltresSynthese) {
  const sectionsOuvertesSynthese = ref<CritereBandeauSynthese[]>([])
  const sonal = {
    filtresSynthese: ref(filtres),
    sectionsSynthese: ref<CritereBandeauSynthese[]>(TOUS),
    sectionsOuvertesSynthese,
    basculerSectionSynthese: (section: CritereBandeauSynthese) => {
      sectionsOuvertesSynthese.value = [...sectionsOuvertesSynthese.value, section]
    },
    contexteResumeSynthese: computed(() => contexte),
  }
  injection.sonal = sonal
  const racine = document.createElement('div')
  document.body.append(racine)
  const app = createApp(BandeauRequeteSynthese)
  applications.push(app)
  app.mount(racine)
  await nextTick()
  const ligneDom = (critere: string) => racine.querySelector<HTMLElement>(`[data-critere="${critere}"]`)!
  return { sonal, racine, ligneDom }
}

describe('Bandeau de requête — composant', () => {
  test('affiche les choix et ouvre la section correspondante au clic', async () => {
    const b = await banc(avec({ themes: { mode: 'choix', ids: ['t1', 't2'] } }))
    const themes = b.ligneDom('themes')
    expect([...themes.querySelectorAll('.bulle .pastille')].map((el) => el.textContent)).toEqual(['Logement', 'Emploi'])
    expect(b.ligneDom('locuteurs').querySelector('.texte')?.textContent).toBe('Enquêtés')
    themes.querySelector<HTMLButtonElement>('.modifier')!.click()
    await nextTick()
    expect(b.sonal.sectionsOuvertesSynthese.value).toEqual(['themes'])
  })

  test('la croix efface un critère, « Réinitialiser » remet toute la requête à zéro', async () => {
    const b = await banc(avec({ themes: { mode: 'choix', ids: ['t1'] }, cas: { mode: 'choix', ids: ['c1'] } }))
    expect(b.ligneDom('entretiens').querySelector('.effacer')?.classList.contains('cache')).toBe(true)
    b.ligneDom('cas').querySelector<HTMLButtonElement>('.effacer')!.click()
    await nextTick()
    expect(b.sonal.filtresSynthese.value.cas).toEqual({ mode: 'sans-restriction' })
    expect(b.sonal.filtresSynthese.value.themes).toEqual({ mode: 'choix', ids: ['t1'] })
    const reinitialiser = b.racine.querySelector<HTMLButtonElement>('.reinitialiser')!
    reinitialiser.click()
    await nextTick()
    expect(b.sonal.filtresSynthese.value).toEqual(filtresSyntheseParDefaut())
    expect(reinitialiser.disabled).toBe(true)
  })
})
