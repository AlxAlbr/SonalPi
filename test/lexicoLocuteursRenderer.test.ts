// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createApp, nextTick, ref, type App } from 'vue'
import { filtresLexicoParDefaut } from '../src/shared/lexico/types'
import type { SectionCriteresLexico } from '../src/renderer/composables/corpus/useLexicoCorpus'
import LexicoCote from '../src/renderer/components/analyser/lexico/LexicoCote.vue'

const injection = vi.hoisted(() => ({ sonal: undefined as unknown }))
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => injection.sonal }))
const applications: App[] = []
afterEach(() => {
  applications.splice(0).forEach((app) => app.unmount())
  document.body.replaceChildren()
})

async function banc(ouvertes: SectionCriteresLexico[] = ['locuteurs']) {
  const sectionsOuvertesLexico = ref<SectionCriteresLexico[]>(ouvertes)
  const sonal = {
    filtresLexico: ref(filtresLexicoParDefaut()),
    sectionsOuvertesLexico,
    sectionsLexico: ref<SectionCriteresLexico[]>(['entretiens', 'themes', 'locuteurs', 'variables']),
    basculerSectionLexico: (section: SectionCriteresLexico) => {
      sectionsOuvertesLexico.value = sectionsOuvertesLexico.value.includes(section)
        ? sectionsOuvertesLexico.value.filter((item) => item !== section)
        : [...sectionsOuvertesLexico.value, section]
    },
    locuteursLexico: ref([{ id: 'corpus-alice', nom: 'Alice' }, { id: 'corpus-bob', nom: 'Bob' }]),
    membership: ref({ e1: { titre: 'Entretien 1' }, e2: { titre: 'Entretien 2' } }),
    codebook: ref([]), cas: ref({}), famillesCas: ref({}),
    variables: ref([{ id: 'age', lib: 'Âge', portee: 'participation', modalites: [{ id: 'adulte', lib: 'Adulte' }] }]),
  }
  injection.sonal = sonal
  const racine = document.createElement('div')
  document.body.append(racine)
  const app = createApp(LexicoCote)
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
  const bouton = async (texte: string) => {
    const element = [...racine.querySelectorAll('button')].find((b) => b.textContent?.trim() === texte)
    if (!element) throw new Error(`Bouton absent : ${texte}`)
    element.click()
    await nextTick()
  }
  const tete = (section: string) => [...racine.querySelectorAll<HTMLButtonElement>('.tete')]
    .find((element) => element.querySelector('.titre')?.textContent === section)
  const resume = (section: string) => tete(section)?.querySelector('.resume')?.textContent
  const ouvrir = async (section: string) => {
    tete(section)?.click()
    await nextTick()
  }
  return { sonal, racine, cocher, bouton, resume, ouvrir }
}

describe('Lexico — critères repliables', () => {
  test('les sections fermées résument le choix courant', async () => {
    const b = await banc([])
    expect(b.resume('Entretiens')).toBe('2 / 2')
    expect(b.resume('Thèmes')).toBe('tous')
    expect(b.resume('Locuteurs')).toBe('enquêtés')
    expect(b.resume('Variables')).toBe('aucune')
    await b.ouvrir('Entretiens')
    await b.cocher('Entretien 2')
    expect(b.sonal.filtresLexico.value.entretiens).toEqual({ mode: 'choix', ids: ['e1'] })
    expect(b.resume('Entretiens')).toBe('1 / 2')
  })

  test('tous les thèmes et les passages sans thème sont cochés par défaut, chaque case compte pour elle-même', async () => {
    const b = await banc(['themes'])
    ;(b.sonal.codebook as unknown as { value: unknown[] }).value = [
      { id: 't1', nom: 'Travail', parent: null, couleur: '' },
      { id: 't2', nom: 'Famille', parent: null, couleur: '' },
    ]
    await nextTick()
    expect(b.resume('Thèmes')).toBe('tous')
    expect([...b.racine.querySelectorAll<HTMLInputElement>('.corps input')].every((input) => input.checked)).toBe(true)
    await b.cocher('Travail')
    expect(b.sonal.filtresLexico.value.themes).toEqual({ mode: 'choix', ids: ['t2'] })
    expect(b.resume('Thèmes')).toBe('1 / 2')
    await b.cocher('Passages sans thème')
    expect(b.sonal.filtresLexico.value.passagesSansTheme).toBe(false)
    await b.cocher('Travail')
    expect(b.sonal.filtresLexico.value.themes).toEqual({ mode: 'sans-restriction' })
    expect(b.resume('Thèmes')).toBe('codés seulement')
    await b.bouton('Tout décocher')
    expect(b.sonal.filtresLexico.value.themes).toEqual({ mode: 'choix', ids: [] })
    expect(b.resume('Thèmes')).toBe('0 / 2')
  })

  test('les choix d’identité commune et les deux choix d’absence restent indépendants', async () => {
    const b = await banc()
    await b.cocher('Alice')
    expect(b.sonal.filtresLexico.value.locuteurs).toEqual({
      selection: { mode: 'choix', ids: ['corpus-alice'] }, sansIdentiteCommune: false, sansParticipation: false,
    })
    await b.cocher('Locuteurs non associés')
    expect(b.sonal.filtresLexico.value.locuteurs.sansIdentiteCommune).toBe(true)
    expect(b.sonal.filtresLexico.value.locuteurs.sansParticipation).toBe(false)
    await b.cocher('Passages sans locuteur')
    expect(b.sonal.filtresLexico.value.locuteurs.sansParticipation).toBe(true)
    await b.bouton('Effacer la sélection')
    expect(b.sonal.filtresLexico.value.locuteurs).toEqual(filtresLexicoParDefaut().locuteurs)
    expect(b.sonal.filtresLexico.value).not.toHaveProperty('personnes')
  })

  test('décocher le dernier locuteur revient à « sans restriction » plutôt qu’à aucune parole', async () => {
    const b = await banc()
    await b.bouton('Tout cocher')
    expect(b.sonal.filtresLexico.value.locuteurs.selection).toEqual({ mode: 'choix', ids: ['corpus-alice', 'corpus-bob'] })
    await b.cocher('Alice')
    await b.cocher('Bob')
    expect(b.sonal.filtresLexico.value.locuteurs.selection).toEqual({ mode: 'sans-restriction' })
  })

  test('le filtre de variable locale utilise la portée participation dès la sélection', async () => {
    const b = await banc(['variables'])
    await b.cocher('Adulte')
    expect(b.sonal.filtresLexico.value.variables.age).toEqual({ portee: 'participation', modaliteIds: ['adulte'], nonRenseigne: false })
    await b.cocher('Non renseigné')
    expect(b.sonal.filtresLexico.value.variables.age.nonRenseigne).toBe(true)
    expect(b.resume('Variables')).toBe('1 filtre')
  })
})
