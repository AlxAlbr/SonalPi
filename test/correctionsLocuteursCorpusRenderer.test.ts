// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import CorrectionsLocuteursCorpus from '../src/renderer/components/traiter/corpus/CorrectionsLocuteursCorpus.vue'
import { inventaireCorrections, lignesCorrections } from './fixtures/correctionsLocuteursCorpus'
import type { InventaireIdentitesLocuteurs } from '../src/shared/corpus/inventaireLocuteurs'
import type { Variable } from '../src/shared/format'

const injection = vi.hoisted(() => ({ contexte: {} as Record<string, unknown> }))
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => injection.contexte }))
const apps: App[] = []
afterEach(() => { apps.splice(0).forEach((a) => a.unmount()); document.body.replaceChildren(); vi.restoreAllMocks() })
async function attendre() { for (let i = 0; i < 5; i++) await nextTick() }
function bouton(host: HTMLElement, texte: string) {
  const resultat = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === texte)
  if (!resultat) throw new Error(`Bouton absent : ${texte}`)
  return resultat
}
function remplir(host: HTMLElement, texte: string) {
  const input = host.querySelector<HTMLInputElement>('input[type=text]')!
  input.value = texte; input.dispatchEvent(new Event('input', { bubbles: true }))
}
function cocher(host: HTMLElement, selecteur: string, coche = true) {
  const input = host.querySelector<HTMLInputElement>(selecteur)!
  input.checked = coche; input.dispatchEvent(new Event('change', { bubbles: true }))
}
/** Donne le nom affiché « Alice » aux n premiers locuteurs : nom commun du premier, nom d'entretien des suivants. */
function memeNom(inventaire: InventaireIdentitesLocuteurs, nombre: number) {
  for (const l of inventaire.locuteurs.slice(0, nombre)) {
    l.nom = 'Alice'
    for (const p of inventaire.participations) if (l.id !== 'p1' && p.locuteurRef === l.id) p.nom = 'Alice'
  }
}
async function monter(options: { nombre?: number; inventaire?: InventaireIdentitesLocuteurs; variables?: Variable[]; lire?: ReturnType<typeof vi.fn>; corriger?: ReturnType<typeof vi.fn> } = {}) {
  const inventaire = options.inventaire ?? inventaireCorrections()
  const selection = ref(lignesCorrections(inventaire).slice(0, options.nombre ?? 1))
  const lire = options.lire ?? vi.fn(async () => structuredClone(inventaire))
  const corriger = options.corriger ?? vi.fn(async () => 'p1')
  const lectureSeule = ref(false), distant = ref<string | null>(null), indisponible = ref(false)
  const termine = vi.fn(), ouvrir = vi.fn(), correctionsDistantes = ref(false)
  injection.contexte = { lireDetailsLocuteurs: async () => ({ inventaire: await lire(), variables: options.variables ?? [], categories: [] }),
    corrigerLocuteurs: corriger, lectureSeule, idDistantCourant: distant,
    gesteDisponible: () => !distant.value || correctionsDistantes.value,
    suiviLocuteurs: ref(null), erreurSuiviLocuteurs: ref(''), suiviLocuteursCharge: ref(true) }
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => h(CorrectionsLocuteursCorpus, { selection: selection.value, indisponible: indisponible.value,
    onTermine: termine, onOuvrir: ouvrir }) })
  apps.push(app); app.mount(host); await attendre()
  return { host, selection, lire, corriger, lectureSeule, distant, correctionsDistantes, indisponible, termine, ouvrir, app }
}

test('une correction distante autorisée utilise l’aperçu et reste bloquée en consultation seule', async () => {
  const b = await monter()
  b.distant.value = 'gitlab'; b.correctionsDistantes.value = true; await attendre()
  expect(bouton(b.host, 'Renommer…').disabled).toBe(false)
  bouton(b.host, 'Renommer…').click(); await attendre()
  expect(b.lire).toHaveBeenCalledOnce()
  remplir(b.host, 'Nom publié'); await attendre()
  bouton(b.host, 'Renommer dans tous les entretiens').click(); await attendre()
  expect(b.corriger).toHaveBeenCalledExactlyOnceWith({ type: 'renommerGlobal', locuteurId: 'p1', nom: 'Nom publié', attendu: JSON.stringify(inventaireCorrections()) })
  b.lectureSeule.value = true; await attendre()
  expect(bouton(b.host, 'Renommer…').disabled).toBe(true)
})

test('renommage : aperçu frais, entretiens masqués inclus, annulation par Échap et retour du focus', async () => {
  const b = await monter()
  const ouvrir = bouton(b.host, 'Renommer…'); ouvrir.focus(); ouvrir.click(); await attendre()
  expect(b.lire).toHaveBeenCalledOnce()
  expect(b.host.querySelector('dialog')?.textContent).toContain('Entretien B masqué')
  expect(document.activeElement).toBe(bouton(b.host, 'Annuler'))
  b.host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }))
  await attendre()
  expect(b.host.querySelector('dialog')).toBeNull()
  expect(b.corriger).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(ouvrir)
})

test('renommage : une seule commande, nom validé, références locales contextualisées pour la nouvelle sélection', async () => {
  let terminer!: () => void
  const corriger = vi.fn(() => new Promise<void>((resolve) => { terminer = resolve }))
  const b = await monter({ corriger })
  bouton(b.host, 'Renommer…').click(); await attendre()
  remplir(b.host, '  Nouveau nom  '); await attendre()
  const confirmer = bouton(b.host, 'Renommer dans tous les entretiens')
  confirmer.click(); confirmer.click(); await attendre()
  expect(corriger).toHaveBeenCalledExactlyOnceWith({ type: 'renommerGlobal', locuteurId: 'p1', nom: 'Nouveau nom', attendu: JSON.stringify(inventaireCorrections()) })
  b.host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }))
  await attendre()
  expect(b.host.querySelector('dialog')).not.toBeNull()
  terminer(); await attendre()
  expect(b.host.querySelector('dialog')).toBeNull()
  expect(b.termine).toHaveBeenCalledExactlyOnceWith([{ entretienId: 'A', participationId: 'local' }, { entretienId: 'B', participationId: 'local' }])
  expect(b.host.querySelector('[role=status]')?.textContent).toContain('modifié dans tous les entretiens')
})

test.each([true, false])('réunion de noms différents : nom commun et case de remplacement (%s), puis bilan', async (remplacer) => {
  const b = await monter({ nombre: 3 })
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  const dialogue = b.host.querySelector('dialog')!
  expect(dialogue.textContent).toContain('Vous essayez de déclarer que « Alice locale » de l’entretien « Entretien A »')
  expect(dialogue.textContent).toContain('« Bob local » de l’entretien « Entretien C »')
  expect(dialogue.textContent).toContain('Comme ils ont des noms différents, il leur faut un nom commun.')
  expect(dialogue.querySelector<HTMLInputElement>('input[type=text]')?.value).toBe('Alice')
  expect(dialogue.querySelectorAll('input[type=radio]')).toHaveLength(0)
  expect(dialogue.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true)
  expect([...dialogue.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(['Annuler', 'Valider'])
  const confirmer = bouton(b.host, 'Valider')
  expect(confirmer.disabled).toBe(false)
  expect(b.corriger).not.toHaveBeenCalled()
  remplir(b.host, ''); await attendre()
  expect(confirmer.disabled).toBe(true)
  remplir(b.host, 'Nom commun')
  cocher(b.host, 'input[type=checkbox]', remplacer); await attendre()
  expect(confirmer.disabled).toBe(false)
  confirmer.click(); confirmer.click(); await attendre()
  expect(b.corriger).toHaveBeenCalledExactlyOnceWith({ type: 'regrouperSelection', attendu: JSON.stringify(inventaireCorrections()),
    locuteurIds: ['p1', 'p2', 'p3'], conserverId: 'p1', nom: 'Nom commun', uniformiserNoms: remplacer })
  expect(b.termine.mock.calls[0][0]).toHaveLength(4)
  expect(b.host.querySelector('dialog:not(.bilan-reunion)')).toBeNull()
  const bilan = b.host.querySelector<HTMLDialogElement>('.bilan-reunion')!
  expect(bilan.open).toBe(true)
  expect(bilan.textContent).toContain('« Alice locale » de l’entretien « Entretien A »')
  expect(bilan.textContent).toContain('« Bob local » de l’entretien « Entretien C »')
  expect(bilan.textContent).toContain('sont maintenant bien définis comme étant le même locuteur.')
  expect(bilan.querySelectorAll('button')).toHaveLength(1)
})

test.each([
  { directe: true, pseudos: false, nombreVariables: 0 },
  { directe: false, pseudos: true, nombreVariables: 0 },
  { directe: false, pseudos: false, nombreVariables: 1 },
  { directe: true, pseudos: true, nombreVariables: 3 },
])('le bilan ne signale que les différences présentes : %j', async ({ directe, pseudos, nombreVariables }) => {
  const inventaire = inventaireCorrections()
  if (directe) memeNom(inventaire, 2)
  const variables: Variable[] = ['Âge', 'CSP', 'Diplôme'].map((lib, ordre) => ({
    id: `v${ordre}`, lib, ordre, portee: 'participation', priv: false, vExport: ordre + 1, modalites: [],
  }))
  inventaire.participations.slice(0, 3).forEach((p, index) => {
    p.pseudo = pseudos && index === 1 ? 'Lou' : 'Alice'
    p.valeursLoc = Object.fromEntries(variables.map((v, j) => [v.id, index === 1 && j < nombreVariables ? 'autre' : 'commune']))
  })
  const b = await monter({ inventaire, variables, nombre: 2 })
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  if (!directe) { bouton(b.host, 'Valider').click(); await attendre() }
  const bilan = b.host.querySelector<HTMLDialogElement>('.bilan-reunion')!
  expect(bilan.open).toBe(true)
  expect(bilan.querySelectorAll('p')).toHaveLength(1 + Number(pseudos) + Number(nombreVariables > 0))
  if (pseudos) expect(bilan.textContent).toContain('Pour ce locuteur, il existe actuellement 2 pseudos différents : Alice et Lou.')
  else expect(bilan.textContent).not.toContain('pseudos différents')
  if (nombreVariables === 1) expect(bilan.textContent).toContain('1 variable diffère : Âge.')
  if (nombreVariables === 3) expect(bilan.textContent).toContain('3 variables diffèrent : Âge, CSP et Diplôme.')
  if (!nombreVariables) expect(bilan.textContent).not.toContain('variable')
})

test.each([false, true])('le bilan des noms différents attend l’écriture et reste absent en cas d’erreur (%s)', async (echec) => {
  let terminer!: () => void
  const corriger = vi.fn(() => new Promise<void>((resolve, reject) => {
    terminer = () => echec ? reject(new Error('La réunion a été refusée.')) : resolve()
  }))
  const b = await monter({ nombre: 2, corriger })
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  bouton(b.host, 'Valider').click(); await attendre()
  const dialogue = b.host.querySelector<HTMLDialogElement>('dialog')!
  expect(dialogue.querySelector('fieldset')?.disabled).toBe(true)
  expect(bouton(b.host, 'Annuler').disabled).toBe(true)
  expect(b.host.querySelector('.bilan-reunion')).toBeNull()
  dialogue.dispatchEvent(new Event('cancel', { cancelable: true })); await attendre()
  expect(dialogue.open).toBe(true)
  terminer(); await attendre()
  if (echec) {
    expect(b.host.querySelector('.bilan-reunion')).toBeNull()
    expect(dialogue.querySelector('[role=alert]')?.textContent).toContain('La réunion a été refusée.')
    expect(b.termine).not.toHaveBeenCalled()
  } else {
    expect(b.host.querySelector<HTMLDialogElement>('.bilan-reunion')?.open).toBe(true)
    expect(b.termine).toHaveBeenCalledOnce()
  }
})

test('annuler la réunion de noms différents ne modifie rien et rétablit les valeurs par défaut à la réouverture', async () => {
  const b = await monter({ nombre: 2 })
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  remplir(b.host, 'Autre nom'); cocher(b.host, 'input[type=checkbox]', false); await attendre()
  bouton(b.host, 'Annuler').click(); await attendre()
  expect(b.corriger).not.toHaveBeenCalled()
  expect(b.host.querySelector('dialog')).toBeNull()
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  expect(b.host.querySelector<HTMLInputElement>('input[type=text]')?.value).toBe('Alice')
  expect(b.host.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true)
})

test.each([2, 3])('réunir %i locuteurs de même nom est direct et présente le résultat avec une croix', async (nombre) => {
  const inventaire = inventaireCorrections()
  memeNom(inventaire, nombre)
  const b = await monter({ inventaire, nombre })
  const ouvrir = bouton(b.host, 'C’est le même locuteur…')
  ouvrir.focus(); ouvrir.click(); await attendre()
  expect(b.corriger).toHaveBeenCalledExactlyOnceWith({ type: 'regrouperSelection', attendu: JSON.stringify(inventaire),
    locuteurIds: inventaire.locuteurs.slice(0, nombre).map((l) => l.id), conserverId: 'p1', nom: 'Alice', uniformiserNoms: false })
  expect(b.host.querySelector('dialog.dialogue-correction:not(.bilan-reunion)')).toBeNull()
  const dialogue = b.host.querySelector<HTMLDialogElement>('.bilan-reunion')!
  expect(dialogue.open).toBe(true)
  expect(dialogue.querySelectorAll('input, fieldset, form')).toHaveLength(0)
  expect(dialogue.querySelectorAll('button')).toHaveLength(1)
  expect(dialogue.textContent).toContain('« Alice locale » de l’entretien « Entretien A »')
  expect(dialogue.textContent).toContain('« Mme Alice » de l’entretien « Entretien B masqué »')
  expect(dialogue.textContent).toContain('« Alice » de l’entretien « Entretien C »')
  expect(dialogue.textContent).toContain('sont maintenant bien définis comme étant le même locuteur.')
  expect(b.termine).toHaveBeenCalledOnce()
  const fermer = dialogue.querySelector<HTMLButtonElement>('button[aria-label="Fermer"]')!
  expect(document.activeElement).toBe(fermer)
  if (nombre === 2) fermer.click()
  else dialogue.dispatchEvent(new Event('cancel', { cancelable: true }))
  await attendre()
  expect(b.host.querySelector('dialog')).toBeNull()
  expect(document.activeElement).toBe(ouvrir)
})

test('la réunion directe attend la fin de l’écriture et son bilan survit au rafraîchissement de la sélection', async () => {
  const inventaire = inventaireCorrections(); memeNom(inventaire, 2)
  let terminer!: () => void
  const corriger = vi.fn(() => new Promise<void>((resolve) => { terminer = resolve }))
  const b = await monter({ inventaire, nombre: 2, corriger })
  const ouvrir = bouton(b.host, 'C’est le même locuteur…')
  ouvrir.focus(); ouvrir.click(); ouvrir.click(); await attendre()
  expect(b.lire).toHaveBeenCalledOnce()
  expect(corriger).toHaveBeenCalledOnce()
  expect(ouvrir.disabled).toBe(true)
  expect(b.host.querySelector('dialog')).toBeNull()
  expect(b.termine).not.toHaveBeenCalled()
  terminer(); await attendre()
  b.indisponible.value = true
  b.selection.value = lignesCorrections(inventaire).slice(0, 1); await attendre()
  expect(b.host.querySelector<HTMLDialogElement>('.bilan-reunion')?.open).toBe(true)
  b.indisponible.value = false; await attendre()
  b.host.querySelector<HTMLButtonElement>('.bilan-reunion button')!.click(); await attendre()
  expect(document.activeElement).toBe(bouton(b.host, 'Renommer…'))
  expect(corriger).toHaveBeenCalledOnce()
})

test('une réunion directe refusée ne présente aucun succès et n’est pas répétée', async () => {
  const inventaire = inventaireCorrections(); memeNom(inventaire, 2)
  const corriger = vi.fn().mockRejectedValue(new Error('Les données ont changé'))
  const b = await monter({ inventaire, nombre: 2, corriger })
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  expect(b.host.querySelector('[role=alert]')?.textContent).toContain('Les données ont changé')
  expect(b.host.querySelector('dialog')).toBeNull()
  expect(corriger).toHaveBeenCalledOnce()
  expect(b.termine).not.toHaveBeenCalled()
})

test('une ancienne préparation de réunion directe ne publie rien après un changement de sélection', async () => {
  const inventaire = inventaireCorrections(); memeNom(inventaire, 2)
  let terminer!: (valeur: InventaireIdentitesLocuteurs) => void
  const b = await monter({ inventaire, nombre: 2, lire: vi.fn(() => new Promise((resolve) => { terminer = resolve })) })
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  b.selection.value = lignesCorrections(inventaire).slice(0, 1); await attendre()
  terminer(inventaire); await attendre()
  expect(b.corriger).not.toHaveBeenCalled()
  expect(b.host.querySelector('dialog')).toBeNull()
})

test('le résultat d’une réunion directe de l’ancienne destination ne s’affiche pas dans la nouvelle', async () => {
  const inventaire = inventaireCorrections(); memeNom(inventaire, 2)
  let terminer!: () => void
  const b = await monter({ inventaire, nombre: 2, corriger: vi.fn(() => new Promise<void>((resolve) => { terminer = resolve })) })
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  b.distant.value = 'autre-destination'; await attendre()
  terminer(); await attendre()
  expect(b.host.querySelector('dialog')).toBeNull()
  expect(b.termine).not.toHaveBeenCalled()
})

test.each(['croix', 'Échap'])('regroupement incompatible : message seul, fermeture par %s et aucune écriture', async (fermeture) => {
  const inventaire = inventaireCorrections()
  Object.assign(inventaire.participations[2], { entretienId: 'A', entretienTitre: 'Entretien A', index: 1 })
  if (fermeture === 'Échap') inventaire.locuteurs[1].nom = inventaire.locuteurs[0].nom
  const b = await monter({ inventaire, nombre: 2 })
  const ouvrir = bouton(b.host, 'C’est le même locuteur…')
  ouvrir.focus(); ouvrir.click(); await attendre()
  const dialogue = b.host.querySelector('dialog')!
  expect(dialogue.querySelector('[role=alert]')?.textContent).toBe('Ces locuteurs ne peuvent pas être réunis : plusieurs interviennent dans le même entretien')
  expect(dialogue.querySelectorAll('p')).toHaveLength(1)
  expect(dialogue.querySelectorAll('input, fieldset, form')).toHaveLength(0)
  expect(dialogue.querySelectorAll('button')).toHaveLength(1)
  const fermer = dialogue.querySelector<HTMLButtonElement>('button[aria-label="Fermer"]')!
  expect(fermer.textContent).toBe('×')
  expect(document.activeElement).toBe(fermer)
  if (fermeture === 'croix') fermer.click()
  else dialogue.dispatchEvent(new Event('cancel', { cancelable: true }))
  await attendre()
  expect(b.host.querySelector('dialog')).toBeNull()
  expect(document.activeElement).toBe(ouvrir)
  expect(b.selection.value).toHaveLength(2)
  expect(b.ouvrir).not.toHaveBeenCalled()
  expect(b.corriger).not.toHaveBeenCalled()
})

test('une réunion directe terminée après démontage n’ouvre pas de bilan et ne change pas la sélection suivante', async () => {
  const inventaire = inventaireCorrections(); memeNom(inventaire, 2)
  let terminer!: () => void
  const b = await monter({ inventaire, nombre: 2, corriger: vi.fn(() => new Promise<void>((resolve) => { terminer = resolve })) })
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  b.app.unmount(); apps.splice(apps.indexOf(b.app), 1)
  terminer(); await attendre()
  expect(document.querySelector('.bilan-reunion')).toBeNull()
  expect(b.termine).not.toHaveBeenCalled()
})

test('dissociation à deux entretiens : directe, sans fenêtre de choix, puis bilan', async () => {
  const b = await monter()
  bouton(b.host, 'Dissocier…').click(); await attendre()
  expect(b.corriger).toHaveBeenCalledExactlyOnceWith({ type: 'dissocierSelection', locuteurId: 'p1', attendu: JSON.stringify(inventaireCorrections()),
    participations: [{ entretienId: 'B', participationId: 'local' }] })
  expect(b.host.querySelector('dialog.dialogue-correction:not(.bilan-reunion)')).toBeNull()
  const bilan = b.host.querySelector<HTMLDialogElement>('.bilan-reunion')!
  expect(bilan.open).toBe(true)
  expect(bilan.textContent).toContain('« Alice locale » de l’entretien « Entretien A » et « Mme Alice » de l’entretien « Entretien B masqué » sont maintenant des locuteurs distincts.')
  expect(b.termine).toHaveBeenCalledOnce()
})

test('dissociation au-delà de deux entretiens : les cases cochées se séparent, sans pouvoir tout retirer', async () => {
  const inventaire = inventaireCorrections()
  inventaire.participations.find((p) => p.entretienId === 'C')!.locuteurRef = 'p1'
  inventaire.locuteurs.splice(1, 1)
  const b = await monter({ inventaire })
  bouton(b.host, 'Dissocier…').click(); await attendre()
  expect(b.host.querySelector('input[type=text]')).toBeNull()
  expect(b.host.querySelector('dialog')?.textContent).toContain('« Alice » est associé à 3 entretiens.')
  const confirmer = bouton(b.host, 'Valider')
  expect(confirmer.disabled).toBe(true)
  const cases = [...b.host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
  for (const input of cases) {
    input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); await attendre()
  }
  await attendre()
  expect(confirmer.disabled).toBe(true)
  expect(b.host.querySelector('[role=alert]')?.textContent).toContain('Laissez au moins un entretien non coché.')
  cases[0].checked = false; cases[0].dispatchEvent(new Event('change', { bubbles: true })); await attendre()
  cases[2].checked = false; cases[2].dispatchEvent(new Event('change', { bubbles: true })); await attendre()
  confirmer.click(); await attendre()
  expect(b.corriger).toHaveBeenCalledExactlyOnceWith({ type: 'dissocierSelection', locuteurId: 'p1', attendu: JSON.stringify(inventaire),
    participations: [{ entretienId: 'B', participationId: 'local' }] })
  expect(b.host.querySelector('.bilan-reunion')?.textContent).toContain('« Mme Alice » de l’entretien « Entretien B masqué » n’est plus associé à « Alice ».')
})

test('une nouvelle sélection invalide une ancienne réponse de préparation', async () => {
  let terminer!: (v: InventaireIdentitesLocuteurs) => void
  const b = await monter({ lire: vi.fn(() => new Promise((resolve) => { terminer = resolve })) })
  bouton(b.host, 'Renommer…').click(); await attendre()
  b.selection.value = lignesCorrections(inventaireCorrections()).slice(1, 2); await attendre()
  terminer(inventaireCorrections()); await attendre()
  expect(b.host.querySelector('dialog')).toBeNull()
  expect(b.corriger).not.toHaveBeenCalled()
})

test('les restrictions de lecture, de distant et de sources indisponibles ne sont pas contournées', async () => {
  const b = await monter()
  for (const [bloquer, debloquer] of [
    [() => { b.lectureSeule.value = true }, () => { b.lectureSeule.value = false }],
    [() => { b.distant.value = 'gitlab' }, () => { b.distant.value = null }],
    [() => { b.indisponible.value = true }, () => { b.indisponible.value = false }],
  ]) {
    bloquer(); await attendre()
    expect(bouton(b.host, 'Renommer…').disabled).toBe(true)
    bouton(b.host, 'Renommer…').click(); await attendre()
    debloquer()
  }
  expect(b.lire).not.toHaveBeenCalled()
  expect(b.corriger).not.toHaveBeenCalled()
})

test('les participations sans association ne sont pas silencieusement transformées', async () => {
  const b = await monter()
  b.selection.value[0].locuteurId = null; await attendre()
  expect(bouton(b.host, 'Renommer…').disabled).toBe(true)
  bouton(b.host, 'Ouvrir l’entretien').click()
  expect(b.ouvrir).toHaveBeenCalledExactlyOnceWith('A')
  expect(b.lire).not.toHaveBeenCalled()
})

test('une sélection non valide ne propose plus de régularisation dans le corpus', async () => {
  const b = await monter()
  b.selection.value[0].locuteurId = null
  await attendre()
  expect(b.host.textContent).not.toContain('Conserver séparément')
  expect(b.host.textContent).toContain('Vérifiez ce locuteur dans son entretien')
  expect(bouton(b.host, 'Dissocier…').disabled).toBe(true)
  expect(b.corriger).not.toHaveBeenCalled()
  expect(b.lire).not.toHaveBeenCalled()
})

test('une source devenue indisponible pendant la préparation ne produit pas de confirmation', async () => {
  const inventaire = inventaireCorrections()
  inventaire.indisponibles.push({ id: 'inaccessible', titre: 'Inaccessible', raison: 'Absent' })
  const b = await monter({ inventaire })
  bouton(b.host, 'Renommer…').click(); await attendre()
  expect(b.host.querySelector('[role=alert]')?.textContent).toContain('indisponibles')
  expect(b.host.querySelector('dialog')).toBeNull()
})

test('une réponse de correction après démontage ne sélectionne pas les locuteurs du prochain corpus', async () => {
  let terminer!: () => void
  const b = await monter({ corriger: vi.fn(() => new Promise<void>((resolve) => { terminer = resolve })) })
  bouton(b.host, 'Renommer…').click(); await attendre()
  bouton(b.host, 'Renommer dans tous les entretiens').click(); await attendre()
  b.app.unmount(); apps.splice(apps.indexOf(b.app), 1)
  terminer(); await attendre()
  expect(b.termine).not.toHaveBeenCalled()
})

/** Une autre personne modifie le corpus : la prochaine lecture et la liste montrent le nouvel état. */
async function modifierAilleurs(b: Awaited<ReturnType<typeof monter>>, modifier: (i: InventaireIdentitesLocuteurs) => void, nombre = 1, listeRelue = true) {
  const inventaire = inventaireCorrections(); modifier(inventaire)
  b.lire.mockImplementation(async () => structuredClone(inventaire))
  if (listeRelue) b.selection.value = lignesCorrections(inventaire).slice(0, nombre)
  await attendre(); await attendre()
  return inventaire
}
const saisie = (host: HTMLElement) => host.querySelector<HTMLInputElement>('dialog input[type=text]')?.value
async function ouvrirRenommage(nom: string) {
  const b = await monter()
  bouton(b.host, 'Renommer…').click(); await attendre()
  remplir(b.host, nom); await attendre()
  return b
}
async function valider(b: Awaited<ReturnType<typeof monter>>, texte = 'Renommer dans tous les entretiens') {
  bouton(b.host, texte).click(); await attendre(); await attendre()
}

test('une liste relue à l’identique garde la fenêtre ouverte et la saisie', async () => {
  const b = await ouvrirRenommage('Nom en cours')
  b.selection.value = lignesCorrections(inventaireCorrections()).slice(0, 1); await attendre()
  expect(saisie(b.host)).toBe('Nom en cours')
})

test('un changement extérieur met à jour la fenêtre ouverte sans effacer la saisie', async () => {
  const b = await ouvrirRenommage('Nom en cours')
  await modifierAilleurs(b, (i) => { i.participations[0].entretienTitre = 'Entretien retitré' })
  expect(saisie(b.host)).toBe('Nom en cours')
  expect(b.host.querySelector('dialog')?.textContent).toContain('Entretien retitré')
})

test.each([true, false])('un autre nom donné pendant la saisie demande confirmation (liste déjà relue : %s)', async (listeRelue) => {
  const b = await ouvrirRenommage('Mon nom')
  const inventaire = await modifierAilleurs(b, (i) => { i.locuteurs[0].nom = 'Nom du collègue' }, 1, listeRelue)
  await valider(b)
  expect(b.corriger).not.toHaveBeenCalled()
  expect(b.host.querySelector('dialog [role=alert]')?.textContent).toContain('ce locuteur a été renommé « Nom du collègue ». Voulez-vous remplacer ce nom par « Mon nom » ?')
  expect(saisie(b.host)).toBe('Mon nom')
  expect(document.activeElement).toBe(bouton(b.host, 'Garder « Nom du collègue »'))
  await valider(b, 'Remplacer par « Mon nom »')
  expect(b.corriger).toHaveBeenCalledExactlyOnceWith({ type: 'renommerGlobal', locuteurId: 'p1', nom: 'Mon nom', attendu: JSON.stringify(inventaire) })
  expect(b.host.querySelector('dialog')).toBeNull()
})

test('garder le nom donné par l’autre personne ferme la fenêtre sans rien enregistrer', async () => {
  const b = await ouvrirRenommage('Mon nom')
  await modifierAilleurs(b, (i) => { i.locuteurs[0].nom = 'Nom du collègue' })
  await valider(b)
  bouton(b.host, 'Garder « Nom du collègue »').click(); await attendre()
  expect(b.host.querySelector('dialog')).toBeNull()
  expect(b.corriger).not.toHaveBeenCalled()
})

test('un second changement pendant la confirmation redemande l’accord', async () => {
  const b = await ouvrirRenommage('Mon nom')
  await modifierAilleurs(b, (i) => { i.locuteurs[0].nom = 'Premier' })
  await valider(b)
  await modifierAilleurs(b, (i) => { i.locuteurs[0].nom = 'Second' }, 1, false)
  await valider(b, 'Remplacer par « Mon nom »')
  expect(b.corriger).not.toHaveBeenCalled()
  expect(bouton(b.host, 'Garder « Second »')).toBeTruthy()
})

test.each([
  ['le même nom', (i: InventaireIdentitesLocuteurs) => { i.locuteurs[0].nom = 'Mon nom' }],
  ['un autre locuteur', (i: InventaireIdentitesLocuteurs) => { i.locuteurs[1].nom = 'Robert' }],
])('aucune question quand l’autre personne a changé %s', async (_cas, modifier) => {
  const b = await ouvrirRenommage('Mon nom')
  const inventaire = await modifierAilleurs(b, modifier)
  await valider(b)
  expect(b.corriger).toHaveBeenCalledExactlyOnceWith({ type: 'renommerGlobal', locuteurId: 'p1', nom: 'Mon nom', attendu: JSON.stringify(inventaire) })
})

test('une réunion dont les locuteurs ont changé est à valider une seconde fois', async () => {
  const b = await monter({ nombre: 2 })
  bouton(b.host, 'C’est le même locuteur…').click(); await attendre()
  remplir(b.host, 'Nom commun'); await attendre()
  const inventaire = await modifierAilleurs(b, (i) => { i.locuteurs[0].nom = 'Alicia' }, 2)
  await valider(b, 'Valider')
  expect(b.corriger).not.toHaveBeenCalled()
  expect(b.host.querySelector('dialog [role=alert]')?.textContent).toContain('modifiés pendant votre saisie')
  expect(saisie(b.host)).toBe('Nom commun')
  await valider(b, 'Valider')
  expect(b.corriger).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'regrouperSelection', nom: 'Nom commun', attendu: JSON.stringify(inventaire) }))
})

test('un locuteur supprimé ailleurs est expliqué à l’enregistrement, sans fermer la fenêtre', async () => {
  const b = await ouvrirRenommage('Mon nom')
  await modifierAilleurs(b, (i) => { i.locuteurs.shift(); i.participations.splice(0, 2) }, 0)
  expect(saisie(b.host)).toBe('Mon nom')
  await valider(b)
  expect(b.host.querySelector('dialog [role=alert]')?.textContent).toContain('ont changé')
  expect(b.corriger).not.toHaveBeenCalled()
})

test('une indisponibilité passagère bloque l’enregistrement sans perdre la saisie', async () => {
  const b = await ouvrirRenommage('Mon nom')
  b.indisponible.value = true; await attendre()
  expect(saisie(b.host)).toBe('Mon nom')
  expect(bouton(b.host, 'Renommer dans tous les entretiens').disabled).toBe(true)
  expect(b.host.querySelector('dialog [role=alert]')?.textContent).toContain('entretiens indisponibles')
  b.indisponible.value = false; await attendre()
  expect(bouton(b.host, 'Renommer dans tous les entretiens').disabled).toBe(false)
})

test('une relecture pendant la préparation ne l’annule pas', async () => {
  let terminer!: (v: InventaireIdentitesLocuteurs) => void
  const b = await monter({ lire: vi.fn(() => new Promise((resolve) => { terminer = resolve })) })
  bouton(b.host, 'Renommer…').click(); await attendre()
  b.selection.value = lignesCorrections(inventaireCorrections()).slice(0, 1); await attendre()
  terminer(inventaireCorrections()); await attendre()
  expect(b.host.querySelector('dialog')?.open).toBe(true)
})

test('après un refus, la saisie est conservée et peut être renvoyée sans fermer la fenêtre', async () => {
  const corriger = vi.fn().mockRejectedValueOnce(new Error('Un entretien est en cours de modification par Max.')).mockResolvedValue('p1')
  const b = await monter({ corriger })
  bouton(b.host, 'Renommer…').click(); await attendre()
  remplir(b.host, 'Nom conservé'); await attendre()
  bouton(b.host, 'Renommer dans tous les entretiens').click(); await attendre()
  expect(b.host.querySelector('dialog [role=alert]')?.textContent).toContain('en cours de modification par Max. Votre saisie est conservée, vous pouvez réessayer.')
  expect(b.host.querySelector<HTMLInputElement>('input[type=text]')?.value).toBe('Nom conservé')
  expect(bouton(b.host, 'Renommer dans tous les entretiens').disabled).toBe(false)
  bouton(b.host, 'Renommer dans tous les entretiens').click(); await attendre()
  expect(corriger).toHaveBeenCalledTimes(2)
  expect(corriger.mock.calls[1][0]).toMatchObject({ nom: 'Nom conservé' })
  expect(b.host.querySelector('dialog')).toBeNull()
})

test('une erreur d’enregistrement reste affichée après une relecture identique', async () => {
  const b = await monter({ corriger: vi.fn().mockRejectedValue(new Error('Les données ont changé')) })
  bouton(b.host, 'Renommer…').click(); await attendre()
  bouton(b.host, 'Renommer dans tous les entretiens').click(); await attendre()
  b.selection.value = lignesCorrections(inventaireCorrections()).slice(0, 1); await attendre()
  expect(b.host.querySelector('dialog [role=alert]')?.textContent).toContain('ont changé')
})
