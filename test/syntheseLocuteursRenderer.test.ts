// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createApp, nextTick, ref, type App } from 'vue'
import { filtresSyntheseParDefaut } from '../src/shared/synthese/types'
import type { SectionCriteresSynthese } from '../src/renderer/composables/corpus/useSyntheseCorpus'
import SyntheseCote from '../src/renderer/components/analyser/synthese/SyntheseCote.vue'

const injection = vi.hoisted(() => ({ sonal: undefined as unknown }))
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => injection.sonal }))
const applications: App[] = []
afterEach(() => {
  applications.splice(0).forEach((app) => app.unmount())
  document.body.replaceChildren()
})

async function banc(codebook: Array<{ id: string; nom: string; parent: string | null }> = []) {
  const sectionsOuvertesSynthese = ref<SectionCriteresSynthese[]>(['locuteurs'])
  const sonal = {
    filtresSynthese: ref(filtresSyntheseParDefaut()),
    sectionsOuvertesSynthese,
    sectionsSynthese: ref<SectionCriteresSynthese[]>(['themes', 'entretiens', 'locuteurs', 'variables']),
    basculerSectionSynthese: (section: SectionCriteresSynthese) => {
      const ouvertes = sectionsOuvertesSynthese.value
      sectionsOuvertesSynthese.value = ouvertes.includes(section) ? ouvertes.filter((s) => s !== section) : [...ouvertes, section]
    },
    casDisponiblesSynthese: ref(false),
    locuteursSynthese: ref([{ id: 'corpus-alice', nom: 'Alice' }, { id: 'corpus-bob', nom: 'Bob' }]),
    membership: ref({}), codebook: ref(codebook), cas: ref({}),
    variables: ref([{ id: 'age', lib: 'Âge', portee: "participation", modalites: [{ id: 'adulte', lib: 'Adulte' }] }]),
  }
  injection.sonal = sonal
  const racine = document.createElement('div')
  document.body.append(racine)
  const app = createApp(SyntheseCote)
  applications.push(app)
  app.mount(racine)
  await nextTick()
  const cocher = async (texte: string) => {
    const label = [...racine.querySelectorAll('label')].find((l) => l.textContent?.trim() === texte)
    const input = label?.querySelector<HTMLInputElement>('input')
    if (!input) throw new Error(`Choix absent : ${texte}`)
    input.click()
    await nextTick()
  }
  return { sonal, racine, cocher }
}

describe('Synthèse — sélection des locuteurs et des participations', () => {
  test('les identités communes et les deux choix d’absence restent indépendants', async () => {
    const b = await banc()
    expect(b.racine.querySelector('[data-tour="section-locuteurs-synthese"]')?.getAttribute('aria-expanded')).toBe('true')
    expect(b.racine.querySelector('[data-tour="section-themes-synthese"]')?.getAttribute('aria-expanded')).toBe('false')
    await b.cocher('Alice')
    expect(b.sonal.filtresSynthese.value.locuteurs).toEqual({
      selection: { mode: 'choix', ids: ['corpus-alice'] }, sansIdentiteCommune: false, sansParticipation: false,
    })
    await b.cocher('Locuteurs non associés')
    expect(b.sonal.filtresSynthese.value.locuteurs.sansIdentiteCommune).toBe(true)
    expect(b.sonal.filtresSynthese.value.locuteurs.sansParticipation).toBe(false)
    await b.cocher('Passages sans locuteur')
    expect(b.sonal.filtresSynthese.value.locuteurs.sansParticipation).toBe(true)
    const effacer = [...b.racine.querySelectorAll('button')].find((el) => el.textContent?.trim() === 'Effacer la sélection')!
    effacer.click()
    await nextTick()
    expect(b.sonal.filtresSynthese.value.locuteurs).toEqual(filtresSyntheseParDefaut().locuteurs)
    expect(b.sonal.filtresSynthese.value).not.toHaveProperty("personnes")
  })

  test('décocher le dernier choix retire le filtre selon le comportement existant', async () => {
    const b = await banc()
    await b.cocher('Locuteurs non associés')
    await b.cocher('Passages sans locuteur')
    await b.cocher('Locuteurs non associés')
    expect(b.sonal.filtresSynthese.value.locuteurs.selection.mode).toBe('choix')
    await b.cocher('Passages sans locuteur')
    expect(b.sonal.filtresSynthese.value.locuteurs.selection.mode).toBe('sans-restriction')
    await b.cocher('Alice')
    await b.cocher('Alice')
    expect(b.sonal.filtresSynthese.value.locuteurs.selection.mode).toBe('sans-restriction')
  })

  test('le filtre d’une variable locale utilise la portée participation', async () => {
    const b = await banc()
    b.racine.querySelector<HTMLButtonElement>('[data-tour="section-variables-synthese"]')!.click()
    await nextTick()
    await b.cocher('Adulte')
    expect(b.sonal.filtresSynthese.value.variables.age).toEqual({ portee: 'participation', modaliteIds: ['adulte'], nonRenseigne: false })
    await b.cocher('Non renseigné')
    expect(b.sonal.filtresSynthese.value.variables.age.nonRenseigne).toBe(true)
  })
})

describe('Synthèse — cochage des thèmes en arborescence', () => {
  const codebook = [
    { id: 'parent', nom: 'Parent', parent: null },
    { id: 'enfant-a', nom: 'Enfant A', parent: 'parent' },
    { id: 'petit-enfant', nom: 'Petit-enfant', parent: 'enfant-a' },
    { id: 'enfant-b', nom: 'Enfant B', parent: 'parent' },
    { id: 'autre', nom: 'Autre', parent: null },
  ]
  const ids = (b: Awaited<ReturnType<typeof banc>>) => {
    const themes = b.sonal.filtresSynthese.value.themes
    return themes.mode === 'choix' ? [...themes.ids].sort() : []
  }
  const caseDe = (b: Awaited<ReturnType<typeof banc>>, id: string) =>
    b.racine.querySelector<HTMLInputElement>(`[data-tour="theme-synthese-${id}"] input`)!

  test('cocher un parent coche toute sa branche, le décocher la décoche', async () => {
    const b = await banc(codebook)
    b.sonal.sectionsOuvertesSynthese.value = ['themes']
    await nextTick()
    caseDe(b, 'parent').click()
    await nextTick()
    expect(ids(b)).toEqual(['enfant-a', 'enfant-b', 'parent', 'petit-enfant'])
    caseDe(b, 'parent').click()
    await nextTick()
    expect(b.sonal.filtresSynthese.value.themes).toEqual({ mode: 'sans-restriction' })
  })

  test('un enfant décoché laisse le parent en état partiel ; recliquer le parent recoche tout', async () => {
    const b = await banc(codebook)
    b.sonal.sectionsOuvertesSynthese.value = ['themes']
    await nextTick()
    caseDe(b, 'parent').click()
    await nextTick()
    caseDe(b, 'petit-enfant').click()
    await nextTick()
    expect(ids(b)).toEqual(['enfant-a', 'enfant-b', 'parent'])
    expect(caseDe(b, 'parent').indeterminate).toBe(true)
    expect(caseDe(b, 'enfant-a').indeterminate).toBe(true)
    caseDe(b, 'parent').click()
    await nextTick()
    expect(ids(b)).toEqual(['enfant-a', 'enfant-b', 'parent', 'petit-enfant'])
    expect(caseDe(b, 'parent').indeterminate).toBe(false)
    expect(caseDe(b, 'parent').checked).toBe(true)
  })
})
