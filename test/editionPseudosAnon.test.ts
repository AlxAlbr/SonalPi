// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { preparerEditionRegle, type SaisieEditionRegle } from '../src/renderer/editionPseudosAnon'
import FormulaireRegleAnon from '../src/renderer/components/traiter/corpus/FormulaireRegleAnon.vue'
const regle = { id: 'r', entite: ['Karine'], pseudos: ['Claire'] }
const saisie = (s: Partial<SaisieEditionRegle> = {}, r = regle): SaisieEditionRegle => ({ pseudos: [...r.pseudos], nouvelAlias: null, nouvelleVariante: null, ...s })
test('rien de modifié : inchangé, même avec un champ ouvert resté vide', () => {
  expect(preparerEditionRegle(regle, saisie())).toEqual({ type: 'inchange' })
  expect(preparerEditionRegle(regle, saisie({ nouvelAlias: '  ', pseudos: [' Claire '] }))).toEqual({ type: 'inchange' })
})
test('ajout d’une variante ou d’un alias, normalisé, sans muter la règle', () => {
  expect(preparerEditionRegle(regle, saisie({ nouvelleVariante: ' Rebecca ' }))).toEqual({ type: 'ajout', pseudo: 'Rebecca' })
  expect(preparerEditionRegle(regle, saisie({ nouvelAlias: ' Karin ' }))).toEqual({ type: 'ajout-alias', alias: 'Karin' })
  expect(preparerEditionRegle(regle, saisie({ nouvelAlias: 'Amélie' }))).toEqual({ type: 'ajout-alias', alias: 'Amélie' })
  expect(regle).toEqual({ id: 'r', entite: ['Karine'], pseudos: ['Claire'] })
})
test('renommage de la seule variante modifiée, casse comprise', () => {
  expect(preparerEditionRegle(regle, saisie({ pseudos: ['claire'] }))).toEqual({ type: 'renommage', ancienPseudo: 'Claire', nouveauPseudo: 'claire' })
  const deux = { ...regle, pseudos: ['Claire', 'Rebecca'] }
  expect(preparerEditionRegle(deux, saisie({ pseudos: ['Claire', 'Nouvelle'] }, deux))).toEqual({ type: 'renommage', ancienPseudo: 'Rebecca', nouveauPseudo: 'Nouvelle' })
})
test('une seule modification à la fois', () => {
  const deux = { ...regle, pseudos: ['Claire', 'Rebecca'] }
  expect(() => preparerEditionRegle(deux, saisie({ pseudos: ['Marie', 'Amélie'] }, deux))).toThrow('Une modification à la fois')
  expect(() => preparerEditionRegle(regle, saisie({ pseudos: ['Marie'], nouvelleVariante: 'Rebecca' }))).toThrow('Une modification à la fois')
  expect(() => preparerEditionRegle(regle, saisie({ nouvelAlias: 'Karin', nouvelleVariante: 'Rebecca' }))).toThrow('Une modification à la fois')
})
test.each([
  ['pseudo vidé', { pseudos: [''] }, 'vide'],
  ['slash dans un alias', { nouvelAlias: 'Karin/Kari' }, '« / »'],
  ['slash dans une variante', { nouvelleVariante: 'A / B' }, '« / »'],
  ['variante identique', { nouvelleVariante: 'claire' }, 'différents'],
  ['alias déjà déclaré', { nouvelAlias: 'KARINE' }, 'déjà déclaré'],
] as const)('saisie refusée : %s', (_cas, partielle, message) => {
  expect(() => preparerEditionRegle(regle, saisie(partielle))).toThrow(message)
})
test('alias et deux variantes ne cohabitent jamais', () => {
  const deux = { ...regle, pseudos: ['Claire', 'Rebecca'] }
  expect(() => preparerEditionRegle(deux, saisie({ nouvelAlias: 'Karin' }, deux))).toThrow('plusieurs alias')
  const alias = { ...regle, entite: ['Karine', 'Karin'] }
  expect(() => preparerEditionRegle(alias, saisie({ nouvelleVariante: 'Rebecca' }, alias))).toThrow('plusieurs alias')
})
const apps: App[] = []
afterEach(() => { apps.splice(0).forEach((app) => app.unmount()); document.body.replaceChildren() })
async function monterFormulaire() {
  const creer = vi.fn(), host = document.createElement('div'); document.body.append(host)
  const app = createApp(FormulaireRegleAnon, { categories: [], enCours: false, erreur: null, onCreer: creer }); apps.push(app); app.mount(host)
  const champ = (nom: string) => host.querySelector<HTMLInputElement>(`input[aria-label="${nom}"]`)
  const bouton = (texte: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === texte)
  const saisir = async (nom: string, valeur: string) => { const c = champ(nom)!; c.value = valeur; c.dispatchEvent(new Event('input', { bubbles: true })); await nextTick() }
  const soumettre = async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await nextTick() }
  return { creer, host, champ, bouton, saisir, soumettre }
}
test('création : un champ par variante, sans alias possible', async () => {
  const f = await monterFormulaire()
  expect(f.host.querySelectorAll('input')).toHaveLength(2)
  await f.saisir('Entité originale', 'Karine'); await f.saisir('Pseudonyme', 'Claire')
  f.bouton('+ Ajouter une variante')!.click(); await nextTick()
  expect(f.bouton('+ Ajouter un alias')!.disabled).toBe(true)
  expect(f.bouton('+ Ajouter une variante')).toBeUndefined()
  await f.saisir('Variante 2', 'Rebecca'); await f.soumettre()
  expect(f.creer).toHaveBeenCalledExactlyOnceWith({ entite: ['Karine'], pseudos: ['Claire', 'Rebecca'] })
})
test('création : un champ par alias avec un seul pseudonyme, champ retiré', async () => {
  const f = await monterFormulaire()
  await f.saisir('Entité originale', 'Lyon')
  f.bouton('+ Ajouter un alias')!.click(); await nextTick()
  expect(f.bouton('+ Ajouter une variante')!.disabled).toBe(true)
  await f.saisir('Alias 2', 'Lyons')
  f.bouton('+ Ajouter un alias')!.click(); await nextTick()
  f.host.querySelector<HTMLButtonElement>('button[aria-label="Retirer l’alias 3"]')!.click(); await nextTick()
  expect(f.champ('Alias 3')).toBeNull()
  await f.saisir('Pseudonyme', 'Ville'); await f.soumettre()
  expect(f.creer).toHaveBeenCalledExactlyOnceWith({ entite: ['Lyon', 'Lyons'], pseudos: ['Ville'] })
})
test.each([['Karine / Karin', 'Claire', ''], ['Karine', 'Claire / Rebecca', ''], ['Karine', 'Claire', 'claire'], ['Karine', '', '']])(
  'création refusée sans perte : %s → %s %s', async (entite, pseudo, variante) => {
    const f = await monterFormulaire()
    await f.saisir('Entité originale', entite); await f.saisir('Pseudonyme', pseudo)
    if (variante) { f.bouton('+ Ajouter une variante')!.click(); await nextTick(); await f.saisir('Variante 2', variante) }
    await f.soumettre()
    expect(f.creer).not.toHaveBeenCalled(); expect(f.host.querySelector('[role=alert]')).not.toBeNull()
    expect(f.champ('Entité originale')!.value).toBe(entite)
  })
