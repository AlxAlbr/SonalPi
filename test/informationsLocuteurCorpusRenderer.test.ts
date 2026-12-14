// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import InformationsLocuteurCorpus from '../src/renderer/components/traiter/corpus/InformationsLocuteurCorpus.vue'
import type { LigneRepertoireLocuteurs } from '../src/shared/corpus/repertoireLocuteurs'
import type { Variable } from '../src/shared/format'

const apps: App[] = []
afterEach(() => {
  apps.splice(0).forEach((app) => app.unmount())
  document.body.replaceChildren(); vi.useRealTimers(); vi.restoreAllMocks()
})
const variables: Variable[] = [
  { id: 'age', lib: 'Âge', portee: 'participation', priv: false, ordre: 0, vExport: 0,
    modalites: [{ id: 'jeune', lib: 'Moins de 40 ans', mExport: 0 }, { id: 'agee', lib: '40 ans et plus', mExport: 1 }] },
  { id: 'metier', lib: 'Métier', portee: 'participation', priv: false, ordre: 1, vExport: 1,
    modalites: [{ id: 'ens', lib: 'Enseignante', mExport: 0 }] },
]
function ligne(): LigneRepertoireLocuteurs {
  return { cle: 'alice', nom: 'Alice', locuteurId: 'identite', mots: 8, interventions: 2, participations: [
    { entretienId: 'A', entretienTitre: 'Source A', participationId: 'local', nom: 'Alice A',
      informations: { interviewer: false, pseudo: 'Nadia', pseudoEtat: 'confirme', valeursLoc: { age: 'jeune', metier: 'ens' } } },
    { entretienId: 'B', entretienTitre: 'Source B', participationId: 'local', nom: 'Alice B',
      informations: { interviewer: true, pseudoEtat: 'refuse', pseudo: 'Ancien pseudo', valeursLoc: { age: 'agee', vide: '' } } },
  ] }
}
async function monter(locuteur = ligne()) {
  const host = document.body.appendChild(document.createElement('div')), selectionner = vi.fn()
  const courant = ref(locuteur), actif = ref(true)
  const app = createApp({ render: () => h('div', { onClick: selectionner }, h(InformationsLocuteurCorpus, { locuteur: courant.value, variables, actif: actif.value })) })
  apps.push(app); app.mount(host); await nextTick()
  return { host, selectionner, courant, actif }
}
const bulle = () => document.querySelector<HTMLElement>('.bulle-locuteur')
async function cliquer(host: HTMLElement, classe: string) {
  host.querySelector<HTMLButtonElement>(classe)!.click(); await nextTick(); await nextTick()
}

test('une source unique affiche son titre sans bouton ni bulle, même avec plusieurs participations', async () => {
  const locuteur = ligne()
  locuteur.participations = [locuteur.participations[0], { ...locuteur.participations[0], participationId: 'autre' }]
  const b = await monter(locuteur)
  const source = b.host.querySelector<HTMLElement>('.sources-locuteur')!
  expect(source.textContent).toBe('Source A')
  expect(source.tagName).toBe('SPAN')
  expect(source.hasAttribute('title')).toBe(false)
  expect(b.host.querySelector('button.sources-locuteur')).toBeNull()
  source.dispatchEvent(new MouseEvent('mouseenter'))
  source.click(); await nextTick(); await nextTick()
  expect(bulle()).toBeNull()
  expect(b.selectionner).not.toHaveBeenCalled()
})

test.each([0, 1, 7])('le compteur (%i) précise les interventions au survol et au clic, sans sélectionner', async (nombre) => {
  const locuteur = ligne(); locuteur.interventions = nombre
  const b = await monter(locuteur), bouton = b.host.querySelector<HTMLButtonElement>('.interventions-locuteur')!
  expect(bouton.textContent).toBe(`(${nombre})`)
  expect(bouton.previousElementSibling?.classList.contains('sources-locuteur')).toBe(true)
  bouton.dispatchEvent(new MouseEvent('mouseenter')); await nextTick(); await nextTick()
  expect(bulle()?.querySelector('p')?.textContent).toBe(`${nombre} intervention${nombre !== 1 ? 's' : ''}`)
  expect(bulle()?.querySelectorAll('article')).toHaveLength(0)
  await cliquer(b.host, '.interventions-locuteur')
  expect(document.activeElement).toBe(bulle())
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await nextTick()
  expect(bulle()).toBeNull()
  expect(document.activeElement).toBe(bouton)
  expect(b.selectionner).not.toHaveBeenCalled()
})

test('les sources sont accessibles au survol puis au clic, sans sélectionner la ligne', async () => {
  vi.useFakeTimers()
  const b = await monter(), bouton = b.host.querySelector<HTMLButtonElement>('.sources-locuteur')!
  expect(bouton.textContent).toBe('2 sources')
  bouton.dispatchEvent(new MouseEvent('mouseenter')); await nextTick(); await nextTick()
  expect(bulle()?.textContent).toContain('Source A')
  expect(bulle()?.textContent).toContain('Source B')
  expect(bouton.getAttribute('aria-expanded')).toBe('true')
  b.host.querySelector('.informations-locuteur')!.dispatchEvent(new MouseEvent('mouseleave'))
  bulle()!.dispatchEvent(new MouseEvent('mouseenter'))
  await vi.advanceTimersByTimeAsync(200)
  expect(bulle()).not.toBeNull()
  bulle()!.dispatchEvent(new MouseEvent('mouseleave'))
  await vi.advanceTimersByTimeAsync(200)
  expect(bulle()).toBeNull()
  await cliquer(b.host, '.sources-locuteur')
  expect(document.activeElement).toBe(bulle())
  b.host.querySelector('.informations-locuteur')!.dispatchEvent(new MouseEvent('mouseleave'))
  await vi.advanceTimersByTimeAsync(200)
  expect(bulle()).not.toBeNull()
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await nextTick()
  expect(bulle()).toBeNull()
  expect(document.activeElement).toBe(bouton)
  expect(b.selectionner).not.toHaveBeenCalled()
})

test('passer à un autre locuteur remplace la bulle ouverte, y compris si elle était épinglée', async () => {
  const a = await monter()
  await cliquer(a.host, '.sources-locuteur')
  const autre = ligne(); autre.nom = 'Bob'; autre.cle = 'bob'
  const b = await monter(autre)
  b.host.querySelector('.role-locuteur')!.dispatchEvent(new MouseEvent('mouseenter'))
  await nextTick(); await nextTick()
  expect(document.querySelectorAll('.bulle-locuteur')).toHaveLength(1)
  expect(bulle()?.getAttribute('aria-label')).toBe('Rôle et pseudonyme de Bob')
  expect(a.host.querySelector('.sources-locuteur')?.getAttribute('aria-expanded')).toBe('false')
})

test('le compteur porte sur les variables distinctes et les valeurs restent propres à chaque source', async () => {
  const b = await monter()
  expect(b.host.querySelector('.variables-locuteur')?.textContent).toBe('2 var')
  await cliquer(b.host, '.variables-locuteur')
  const articles = bulle()!.querySelectorAll('article')
  expect(articles).toHaveLength(2)
  expect(articles[0].textContent).toContain('Source A · Alice A')
  expect(articles[0].textContent).toContain('ÂgeMoins de 40 ans')
  expect(articles[0].textContent).toContain('MétierEnseignante')
  expect(articles[1].textContent).toContain('Source B · Alice B')
  expect(articles[1].textContent).toContain('Âge40 ans et plus')
  expect(articles[1].textContent).not.toContain('Enseignante')
  expect(b.selectionner).not.toHaveBeenCalled()
})

test('zéro variable affiche un message unique, sans détailler les sources vides', async () => {
  const locuteur = ligne()
  locuteur.participations.forEach((p) => { p.informations!.valeursLoc = { age: '' } })
  const b = await monter(locuteur)
  expect(b.host.querySelector('.variables-locuteur')?.textContent).toBe('0 var')
  await cliquer(b.host, '.variables-locuteur')
  expect(bulle()?.querySelector('p')?.textContent).toBe('Pas de variable')
  expect(bulle()?.querySelectorAll('article')).toHaveLength(0)
  expect(bulle()?.textContent).not.toContain('Source A')
  expect(bulle()?.textContent).not.toContain('Source B')
  expect(b.selectionner).not.toHaveBeenCalled()
})

test('sans pseudonyme ni rôle déclaré, un seul message remplace les sources vides', async () => {
  const locuteur = ligne()
  locuteur.participations.forEach((p) => { p.informations = { valeursLoc: {}, pseudo: ' ' } })
  const b = await monter(locuteur)
  await cliquer(b.host, '.role-locuteur')
  expect(bulle()?.querySelector('p')?.textContent).toBe('ni pseudo, ni rôle déclaré')
  expect(bulle()?.querySelectorAll('article')).toHaveLength(0)
  expect(b.selectionner).not.toHaveBeenCalled()
})

test('un répondant explicite et un refus de pseudonyme restent des informations déclarées', async () => {
  const locuteur = ligne()
  locuteur.participations[0].informations = { valeursLoc: {}, interviewer: false }
  locuteur.participations[1].informations = { valeursLoc: {}, pseudoEtat: 'refuse' }
  const b = await monter(locuteur)
  await cliquer(b.host, '.role-locuteur')
  expect(bulle()?.querySelectorAll('article')).toHaveLength(2)
  expect(bulle()?.textContent).toContain('Répond aux questions')
  expect(bulle()?.textContent).toContain('Pseudonyme : non souhaité')
})

test('les rôles et pseudonymes ne sont pas confondus entre deux participations de même id local', async () => {
  const b = await monter()
  await cliquer(b.host, '.role-locuteur')
  const articles = bulle()!.querySelectorAll('article')
  expect(articles[0].textContent).toContain('Répond aux questions')
  expect(articles[0].textContent).toContain('Pseudonyme : Nadia')
  expect(articles[1].textContent).toContain('Pose les questions')
  expect(articles[1].textContent).toContain('Pseudonyme : non souhaité')
  expect(bulle()?.textContent).not.toContain('Ancien pseudo')
  bulle()!.querySelector<HTMLButtonElement>('button')!.click(); await nextTick()
  expect(bulle()).toBeNull()
  expect(b.selectionner).not.toHaveBeenCalled()
})

test('les absences et anciennes définitions sont explicites, sans inventer un rôle ou une valeur', async () => {
  const locuteur = ligne()
  locuteur.participations[0].informations = { valeursLoc: { ancienne: 'ancienne-valeur' } }
  delete locuteur.participations[1].informations
  const b = await monter(locuteur)
  await cliquer(b.host, '.variables-locuteur')
  expect(bulle()?.textContent).toContain('Variable non décrite')
  expect(bulle()?.textContent).toContain('Valeur non décrite')
  expect(bulle()?.textContent).toContain('Informations indisponibles pour cette source.')
  await cliquer(b.host, '.role-locuteur')
  expect(bulle()?.textContent).toContain('ni pseudo, ni rôle déclaré')
  expect(bulle()?.textContent).toContain('Informations indisponibles pour cette source.')
})

test('la bulle se met à jour avec les données, et se ferme hors de la ligne, au changement de vue ou au défilement extérieur', async () => {
  const b = await monter()
  await cliquer(b.host, '.sources-locuteur')
  bulle()!.dispatchEvent(new Event('scroll')); await nextTick()
  expect(bulle()).not.toBeNull()
  document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); await nextTick()
  expect(bulle()).toBeNull()
  await cliquer(b.host, '.sources-locuteur')
  const relue = ligne(); relue.participations[0].entretienTitre = 'Source retitrée'
  b.courant.value = relue; await nextTick(); await nextTick()
  expect(bulle()?.textContent).toContain('Source retitrée')
  b.actif.value = false; await nextTick(); await nextTick()
  expect(bulle()).toBeNull()
  b.actif.value = true; await nextTick()
  await cliquer(b.host, '.sources-locuteur')
  window.dispatchEvent(new Event('scroll')); await nextTick()
  expect(bulle()).toBeNull()
  await cliquer(b.host, '.sources-locuteur')
  window.dispatchEvent(new Event('resize')); await nextTick()
  expect(bulle()).toBeNull()
})
