// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { computed, createApp, nextTick, ref, type App, type Component } from 'vue'
import { effacerCritereLexico, lignesBandeauLexico, type CritereBandeauLexico } from '../src/shared/lexico/bandeau'
import type { ContexteResumeLexico } from '../src/shared/lexico/resume'
import { filtresLexicoParDefaut, type FiltresLexico } from '../src/shared/lexico/types'
import { lignesBandeauAnalyse, type CritereBandeauAnalyse } from '../src/shared/analysesCroisees/bandeau'
import BandeauRequeteLexico from '../src/renderer/components/analyser/lexico/BandeauRequeteLexico.vue'
import BandeauRequeteAnalyses from '../src/renderer/components/analyser/analyses-croisees/BandeauRequeteAnalyses.vue'

const CRITERES_LEXICO: CritereBandeauLexico[] = ['entretiens', 'themes', 'locuteurs', 'variables', 'cas']

const contexteLexico: ContexteResumeLexico = {
  entretiens: [{ id: 'e1', nom: 'Entretien 1' }, { id: 'e2', nom: 'Entretien 2' }],
  themes: [{ id: 't1', nom: 'Logement' }, { id: 't2', nom: 'Emploi' }, { id: 't3', nom: 'Santé' }],
  cas: [{ id: 'c1', nom: 'Aidants' }],
  locuteurs: [{ id: 'l1', nom: 'Alice' }] as ContexteResumeLexico['locuteurs'],
  variables: [] as ContexteResumeLexico['variables'],
}

function avecLexico(modif: Partial<FiltresLexico>): FiltresLexico {
  return { ...filtresLexicoParDefaut(), ...modif }
}

function ligneLexico(filtres: FiltresLexico, critere: CritereBandeauLexico) {
  return lignesBandeauLexico(filtres, contexteLexico, CRITERES_LEXICO).find((item) => item.critere === critere)!
}

describe('Bandeau de requête Lexico — résumé des critères', () => {
  test('à l’état initial, tout le corpus est retenu et rien n’est à effacer', () => {
    const lignes = lignesBandeauLexico(filtresLexicoParDefaut(), contexteLexico, CRITERES_LEXICO)
    expect(lignes.map((item) => [item.libelle, item.texte, item.parDefaut])).toEqual([
      ['Entretiens', 'Tous (2)', true],
      ['Thèmes', 'Tous (3)', true],
      ['Locuteurs', 'Enquêtés', true],
      ['Variables', 'Aucune', true],
      ['Cas', 'Tous', true],
    ])
  })

  test('les thèmes : choix précis, passages sans thème et passages codés seulement', () => {
    expect(ligneLexico(avecLexico({ themes: { mode: 'choix', ids: ['t2'] } }), 'themes'))
      .toMatchObject({ pastilles: ['Emploi', 'Passages sans thème'], parDefaut: false, bilan: '1 sur 3, passages sans thème inclus' })
    expect(ligneLexico(avecLexico({ passagesSansTheme: false }), 'themes'))
      .toMatchObject({ pastilles: [], texte: 'Passages codés seulement', parDefaut: false })
    expect(ligneLexico(avecLexico({ themes: { mode: 'choix', ids: [] }, passagesSansTheme: false }), 'themes'))
      .toMatchObject({ pastilles: [], texte: 'Aucun' })
  })

  test('effacer les thèmes reprend aussi les passages sans thème, sans toucher au reste', () => {
    const filtres = avecLexico({
      themes: { mode: 'choix', ids: ['t1'] },
      passagesSansTheme: false,
      cas: { mode: 'choix', ids: ['c1'] },
    })
    const efface = effacerCritereLexico(filtres, 'themes')
    expect(efface.themes).toEqual({ mode: 'sans-restriction' })
    expect(efface.passagesSansTheme).toBe(true)
    expect(efface.cas).toEqual({ mode: 'choix', ids: ['c1'] })
  })
})

describe('Bandeau de requête des analyses croisées — résumé des critères', () => {
  const contexte = {
    themes: [{ id: 't1', nom: 'Logement' }, { id: 't2', nom: 'Emploi' }],
    entretiens: [{ id: 'e1', nom: 'Entretien 1' }, { id: 'e2', nom: 'Entretien 2' }],
  }
  const CRITERES: CritereBandeauAnalyse[] = ['themes', 'entretiens']

  test('tout coché correspond à l’état initial', () => {
    const lignes = lignesBandeauAnalyse({ themes: ['t2', 't1'], entretiens: ['e1', 'e2'] }, contexte, CRITERES)
    expect(lignes.map((item) => [item.texte, item.parDefaut])).toEqual([['Tous (2)', true], ['Tous (2)', true]])
  })

  test('une partie cochée s’affiche en pastilles, rien de coché affiche « Aucun »', () => {
    const [themes, entretiens] = lignesBandeauAnalyse({ themes: ['t2'], entretiens: [] }, contexte, CRITERES)
    expect(themes).toMatchObject({ pastilles: ['Emploi'], parDefaut: false, bilan: '1 sur 2' })
    expect(entretiens).toMatchObject({ pastilles: [], texte: 'Aucun', parDefaut: false })
  })
})

const injection = vi.hoisted(() => ({ sonal: undefined as unknown }))
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => injection.sonal }))
const applications: App[] = []
afterEach(() => {
  applications.splice(0).forEach((app) => app.unmount())
  document.body.replaceChildren()
})

async function monter(composant: Component, sonal: unknown) {
  injection.sonal = sonal
  const racine = document.createElement('div')
  document.body.append(racine)
  const app = createApp(composant)
  applications.push(app)
  app.mount(racine)
  await nextTick()
  const ligneDom = (critere: string) => racine.querySelector<HTMLElement>(`[data-critere="${critere}"]`)!
  return { racine, ligneDom }
}

describe('Bandeau de requête — composants des outils', () => {
  test('Lexico : la croix efface un critère, le clic ouvre sa section', async () => {
    const sectionsOuvertesLexico = ref<CritereBandeauLexico[]>([])
    const sonal = {
      filtresLexico: ref(avecLexico({ cas: { mode: 'choix', ids: ['c1'] }, inclureEnqueteurs: true })),
      sectionsLexico: ref(CRITERES_LEXICO),
      sectionsOuvertesLexico,
      basculerSectionLexico: (section: CritereBandeauLexico) => {
        sectionsOuvertesLexico.value = [...sectionsOuvertesLexico.value, section]
      },
      contexteResumeLexico: computed(() => contexteLexico),
    }
    const b = await monter(BandeauRequeteLexico, sonal)
    expect(b.ligneDom('cas').querySelector('.bulle .pastille')?.textContent).toBe('Aidants')
    b.ligneDom('cas').querySelector<HTMLButtonElement>('.effacer')!.click()
    await nextTick()
    expect(sonal.filtresLexico.value.cas).toEqual({ mode: 'sans-restriction' })
    expect(sonal.filtresLexico.value.inclureEnqueteurs).toBe(true)
    b.ligneDom('variables').querySelector<HTMLButtonElement>('.modifier')!.click()
    await nextTick()
    expect(sectionsOuvertesLexico.value).toEqual(['variables'])
    b.racine.querySelector<HTMLButtonElement>('.reinitialiser')!.click()
    await nextTick()
    expect(sonal.filtresLexico.value).toEqual(filtresLexicoParDefaut())
  })

  test('Analyses croisées : la croix reprend tous les éléments du critère', async () => {
    const sonal = {
      themesAnalyseCroisee: ref(['t1']),
      entretiensAnalyseCroisee: ref(['e1']),
      sectionsOuvertesAnalyse: ref<CritereBandeauAnalyse[]>(['themes']),
      basculerSectionAnalyse: () => {},
      membership: ref({ e1: { titre: 'Entretien 1' }, e2: { titre: 'Entretien 2' } }),
      codebook: ref([{ id: 't1', nom: 'Logement' }, { id: 't2', nom: 'Emploi' }]),
    }
    const b = await monter(BandeauRequeteAnalyses, sonal)
    expect(b.ligneDom('themes').querySelector('.bulle .pastille')?.textContent).toBe('Logement')
    b.ligneDom('themes').querySelector<HTMLButtonElement>('.effacer')!.click()
    await nextTick()
    expect(sonal.themesAnalyseCroisee.value).toEqual(['t1', 't2'])
    expect(sonal.entretiensAnalyseCroisee.value).toEqual(['e1'])
    const reinitialiser = b.racine.querySelector<HTMLButtonElement>('.reinitialiser')!
    reinitialiser.click()
    await nextTick()
    expect(sonal.entretiensAnalyseCroisee.value).toEqual(['e1', 'e2'])
    expect(reinitialiser.disabled).toBe(true)
  })
})
