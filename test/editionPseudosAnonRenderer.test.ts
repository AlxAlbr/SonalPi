// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import EditionPseudosAnon from '../src/renderer/components/traiter/corpus/EditionPseudosAnon.vue'
import type { ResultatAjoutVarianteAnon } from '../src/shared/corpus/variantesAnon'
import { tirageAutomatiqueSuspendu } from '../src/renderer/tirageAutomatique'

const apps: App[] = []
afterEach(() => { apps.splice(0).forEach((a) => a.unmount()); document.body.replaceChildren(); vi.restoreAllMocks() })
async function rendu() { await nextTick(); await Promise.resolve(); await nextTick() }
function bouton(texte: string) { return [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === texte)! }
async function monter(pseudos = ['Claire'], retraitAutorise = true) {
  const regle = ref({ id: 'r', entite: ['Karine'], pseudos, categorie: 'PER' }), disponible = ref(true), contexte = ref(1)
  const ajouter = vi.fn(async (): Promise<ResultatAjoutVarianteAnon> => ({ ajoute: true, regle: { ...regle.value, pseudos: ['Claire', 'Rebecca'] } }))
  Object.defineProperty(window, 'sonal', { configurable: true, value: { corpus: { regleAnonAjouterVariante: ajouter } } })
  const termine = vi.fn(), fermer = vi.fn(), activite = vi.fn(), host = document.createElement('div'); document.body.append(host)
  const renommer = vi.fn(), retirer = vi.fn(), renommageDisponible = ref(true), retraitDisponible = ref(retraitAutorise)
  const app = createApp({ render: () => h(EditionPseudosAnon, { regle: regle.value, ajoutDisponible: disponible.value, renommageDisponible: renommageDisponible.value, retraitDisponible: retraitDisponible.value, contexte: contexte.value,
    onTermine: termine, onFermer: fermer, onActivite: activite, onRenommer: renommer, onRetirer: retirer }) }); apps.push(app); app.mount(host); await rendu()
  async function saisir(texte: string, selecteur = 'input') { const champ = host.querySelector<HTMLInputElement>(selecteur)!; champ.value = texte; champ.dispatchEvent(new Event('input', { bubbles: true })); await rendu() }
  async function ajouterVariante(texte: string) { bouton('+ Ajouter une variante').click(); await rendu(); await saisir(texte, '.nouvelle-variante') }
  async function ajouterAlias(texte: string) { bouton('+ Ajouter un alias').click(); await rendu(); await saisir(texte, '.nouvel-alias') }
  function submit() { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }
  return { app, ajouter, renommer, retirer, ajouterVariante, ajouterAlias, retraitDisponible, renommageDisponible, termine, fermer, activite, regle, disponible, contexte, host, saisir, submit }
}
test('focus, explications et annulation ne publient rien', async () => {
  const b = await monter()
  expect(document.activeElement?.tagName).toBe('INPUT'); expect(b.host.textContent).toContain('Vous verrez le bilan')
  expect(b.host.querySelector('input')!.value).toBe('Claire')
  await b.ajouterVariante('Rebecca'); bouton('Annuler').click()
  expect(b.fermer).toHaveBeenCalledOnce(); expect(b.ajouter).not.toHaveBeenCalled()
})
test.each(['', ' ', 'claire', 'A / B'])('variante vide, identique ou avec slash %j : aucun IPC', async (texte) => {
  const b = await monter(); await b.ajouterVariante(texte); b.submit(); await rendu()
  expect(b.ajouter).not.toHaveBeenCalled(); expect(b.host.querySelector('[role=alert]')).not.toBeNull()
})
test('confirmation unique, définition avant scellée et résultat sans mise en application', async () => {
  const b = await monter(); await b.ajouterVariante('Rebecca'); b.submit(); b.submit(); await rendu()
  expect(b.ajouter).toHaveBeenCalledExactlyOnceWith({ regleAvant: { id: 'r', entite: ['Karine'], pseudos: ['Claire'], categorie: 'PER' }, pseudo: 'Rebecca' })
  expect(b.termine).toHaveBeenCalledOnce(); expect(b.activite.mock.calls).toEqual([[true], [false]])
  expect(b.regle.value.pseudos).toEqual(['Claire']); expect(bouton('Ajouter la variante').disabled).toBe(true)
})
test.each(['contexte', 'disponible', 'regle'] as const)('changement de %s interdit la confirmation', async (champ) => {
  const b = await monter(); await b.ajouterVariante('Rebecca')
  if (champ === 'contexte') b.contexte.value++
  if (champ === 'disponible') b.disponible.value = false
  if (champ === 'regle') b.regle.value.categorie = 'LOC'
  await rendu(); b.submit(); await rendu()
  expect(b.ajouter).not.toHaveBeenCalled(); expect(bouton('Ajouter la variante').disabled).toBe(true)
  expect(b.host.textContent).toContain('Fermez cette fenêtre')
})
test('envoi en cours : pas d’annulation, Escape, double envoi ni perte du focus', async () => {
  const b = await monter(); let finir!: (r: ResultatAjoutVarianteAnon) => void
  b.ajouter.mockImplementationOnce(() => new Promise((resolve) => { finir = resolve }))
  await b.ajouterVariante('Rebecca'); b.submit(); await rendu()
  bouton('Annuler').click(); b.host.querySelector('[role=dialog]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  b.submit(); expect(b.fermer).not.toHaveBeenCalled(); expect(b.ajouter).toHaveBeenCalledTimes(1)
  expect(document.activeElement?.tagName).toBe('FORM')
  finir({ ajoute: true, regle: b.regle.value }); await rendu(); expect(b.termine).toHaveBeenCalledOnce()
})
test.each(['demontage', 'contexte'] as const)('réponse tardive après %s ignorée', async (cas) => {
  const b = await monter(); let finir!: (r: ResultatAjoutVarianteAnon) => void
  b.ajouter.mockImplementationOnce(() => new Promise((resolve) => { finir = resolve }))
  await b.ajouterVariante('Rebecca'); b.submit(); await rendu()
  if (cas === 'demontage') b.app.unmount(); else b.contexte.value++
  finir({ ajoute: true, regle: b.regle.value }); await rendu(); expect(b.termine).not.toHaveBeenCalled()
})
test('tirage automatique suspendu pendant l’ajout puis repris après le résultat', async () => {
  const b = await monter(); let finir!: (r: ResultatAjoutVarianteAnon) => void
  b.ajouter.mockImplementationOnce(() => new Promise((resolve) => { finir = resolve }))
  await b.ajouterVariante('Rebecca'); b.submit(); await rendu()
  try { expect(tirageAutomatiqueSuspendu.value).toBe(true) }
  finally { finir({ ajoute: true, regle: b.regle.value }); await rendu() }
  expect(tirageAutomatiqueSuspendu.value).toBe(false)
})
test('changement de contexte avant le départ IPC : aucun ajout, tirage repris', async () => {
  const b = await monter(); await b.ajouterVariante('Rebecca'); b.submit(); b.contexte.value++
  await rendu(); expect(b.ajouter).not.toHaveBeenCalled(); expect(tirageAutomatiqueSuspendu.value).toBe(false)
})
test('erreur de publication : explication et assistance repliée, aucune deuxième tentative', async () => {
  const b = await monter(); b.ajouter.mockRejectedValueOnce(new Error('Détail de publication'))
  await b.ajouterVariante('Rebecca'); b.submit(); await rendu()
  expect(b.host.querySelector('[role=alert]')!.textContent).toContain('actualisez le corpus')
  expect(b.host.querySelector('details')!.open).toBe(false)
  expect(b.host.querySelector('summary')!.textContent).toBe('Informations pour l’assistance')
  b.submit(); expect(b.ajouter).toHaveBeenCalledTimes(1)
})
test('piège de focus clavier et fermeture par Escape avant envoi', async () => {
  const b = await monter(), dialogue = b.host.querySelector<HTMLElement>('[role=dialog]')!
  await b.saisir('Nouvelle'); bouton('Voir les changements').focus(); dialogue.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
  expect(document.activeElement).toBe(bouton('Annuler'))
  dialogue.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  expect(b.fermer).toHaveBeenCalledOnce(); expect(b.ajouter).not.toHaveBeenCalled()
})

test('renommage : transfert de la saisie vers le bilan, sans ajout ni publication', async () => {
  const b = await monter(); await b.saisir('Nouvelle'); b.submit(); b.submit(); await rendu()
  expect(b.renommer).toHaveBeenCalledExactlyOnceWith('Claire', 'Nouvelle')
  expect(b.ajouter).not.toHaveBeenCalled(); expect(b.termine).not.toHaveBeenCalled()
})
function monterAvec(props: Record<string, unknown>) {
  const host = document.createElement('div'); document.body.append(host)
  const app = createApp(EditionPseudosAnon, { contexte: 1, ajoutDisponible: true, renommageDisponible: true, retraitDisponible: true, ...props })
  apps.push(app); app.mount(host)
  const soumettre = () => host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
  return { host, soumettre }
}
test('deux variantes : un champ par variante et renommage de la seule modifiée', async () => {
  const renommer = vi.fn(), m = monterAvec({ regle: { id: 'r', entite: ['Karine'], pseudos: ['Claire', 'Rebecca'] }, onRenommer: renommer }); await rendu()
  const champs = m.host.querySelectorAll<HTMLInputElement>('.champs-pseudo input')
  expect([...champs].map((c) => c.value)).toEqual(['Claire', 'Rebecca'])
  champs[1].value = 'Nouvelle'; champs[1].dispatchEvent(new Event('input', { bubbles: true })); await rendu()
  m.soumettre(); await rendu()
  expect(renommer).toHaveBeenCalledExactlyOnceWith('Rebecca', 'Nouvelle')
})
test.each(['gitlab', 'webdav'])('capacité d’ajout refusée, mais renommage accessible : %s', async () => {
  const b = await monter(); b.app.unmount()
  const m = monterAvec({ regle: b.regle.value, ajoutDisponible: false, retraitDisponible: false, onRenommer: b.renommer }); await rendu()
  expect(bouton('+ Ajouter une variante').disabled).toBe(true); expect(bouton('+ Ajouter un alias').disabled).toBe(true)
  const champ = m.host.querySelector<HTMLInputElement>('.champs-pseudo input')!
  champ.value = 'Nouvelle'; champ.dispatchEvent(new Event('input', { bubbles: true })); await rendu()
  m.soumettre(); await rendu()
  expect(b.renommer).toHaveBeenCalledExactlyOnceWith('Claire', 'Nouvelle'); expect(b.ajouter).not.toHaveBeenCalled()
})
test('retirer une variante ouvre son bilan sans rien publier', async () => {
  const b = await monter(['Claire', 'Rebecca'])
  b.host.querySelector<HTMLButtonElement>('button[aria-label="Retirer la variante Claire"]')!.click(); await rendu()
  expect(b.retirer).toHaveBeenCalledExactlyOnceWith('Claire', 'Rebecca')
  expect(b.ajouter).not.toHaveBeenCalled(); expect(b.renommer).not.toHaveBeenCalled(); expect(b.termine).not.toHaveBeenCalled()
  b.host.querySelector<HTMLButtonElement>('button[aria-label="Retirer la variante Claire"]')!.click(); await rendu()
  expect(b.retirer).toHaveBeenCalledTimes(1)
})
test.each(['gitlab', 'webdav'])('capacité de retrait refusée avant toute intention : %s', async () => {
  const b = await monter(['Claire', 'Rebecca'], false)
  b.host.querySelector<HTMLButtonElement>('button[aria-label="Retirer la variante Rebecca"]')!.click(); await rendu()
  expect(b.host.querySelector('[role=alert]')!.textContent).toContain('Le retrait d’une variante n’est pas disponible pour ce corpus.')
  expect(b.retirer).not.toHaveBeenCalled(); expect(b.ajouter).not.toHaveBeenCalled(); expect(b.renommer).not.toHaveBeenCalled()
})
test('ajout d’alias : demande dédiée, puis résultat signalé comme alias', async () => {
  const b = await monter(); await b.ajouterAlias(' Karin '); b.submit(); await rendu()
  expect(b.ajouter).toHaveBeenCalledExactlyOnceWith({ regleAvant: { id: 'r', entite: ['Karine'], pseudos: ['Claire'], categorie: 'PER' }, alias: 'Karin' })
  expect(b.termine.mock.calls[0][1]).toBe('alias')
})
test('alias et seconde variante s’excluent dans la fenêtre', async () => {
  const b = await monter(['Claire', 'Rebecca'])
  expect(bouton('+ Ajouter un alias').disabled).toBe(true)
  b.app.unmount()
  const m = monterAvec({ regle: { id: 'r', entite: ['Lyon', 'Lyons'], pseudos: ['Ville'] }, onRetirerAlias: vi.fn() }); await rendu()
  expect(bouton('+ Ajouter une variante').disabled).toBe(true)
  // Sans capacité de retrait d'alias, la croix reste visible mais inactive.
  expect(m.host.querySelector<HTMLButtonElement>('button[aria-label="Retirer l’alias Lyons"]')!.disabled).toBe(true)
})
test('retirer un alias ouvre son bilan quand le geste est disponible', async () => {
  const retirerAlias = vi.fn(), m = monterAvec({ regle: { id: 'r', entite: ['Lyon', 'Lyons'], pseudos: ['Ville'] }, retraitAliasDisponible: true, onRetirerAlias: retirerAlias }); await rendu()
  m.host.querySelector<HTMLButtonElement>('button[aria-label="Retirer l’alias Lyons"]')!.click(); await rendu()
  expect(retirerAlias).toHaveBeenCalledExactlyOnceWith('Lyons')
})
