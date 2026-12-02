// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import PseudonymisationCorpus from '../src/renderer/components/traiter/corpus/PseudonymisationCorpus.vue'
import { useAnonymisationCorpus } from '../src/renderer/composables/corpus/useAnonymisationCorpus'
import { scannerCorpus } from '../src/shared/corpus/scanAnon'
import type { BilanPredetection } from '../src/shared/predetection/api'
import type { RegleAnon } from '../src/shared/format'
import { fixturePredetection } from './fixtures/predetection'
import { tirageAutomatiqueSuspendu } from '../src/renderer/tirageAutomatique'

let modele: ReturnType<typeof modeleDe>
let resultat: BilanPredetection
vi.mock('../src/renderer/composables/sonal', () => ({ utiliserSonal: () => modele }))
vi.mock('../src/renderer/components/traiter/corpus/PredetectionIA.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({
    props: ['contexte', 'disponible'], emits: ['termine', 'fermer', 'activite'],
    setup(_props, { emit }) {
      return () => h('section', { role: 'dialog' }, [
        h('button', { onClick: () => emit('activite', true) }, 'Commencer la prédétection'),
        h('button', { onClick: () => { emit('activite', false); emit('termine', resultat) } }, 'Terminer la prédétection'),
        h('button', { onClick: () => emit('fermer') }, 'Fermer le bilan'),
      ])
    },
  }) }
})

const apps: App[] = []
afterEach(() => { apps.splice(0).forEach((a) => a.unmount()); document.body.replaceChildren(); vi.restoreAllMocks() })
async function rendu() { for (let i = 0; i < 10; i++) { await nextTick(); await Promise.resolve() } }
const bouton = (texte: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === texte)!
function bilan(): BilanPredetection {
  return { etat: 'complete', reglesCreees: 2, enregistrementNonConfirme: false, occurrencesAppliquees: 1,
    occurrencesAVerifier: 1, applications: [{ entretienId: 'e1', occurrencesAppliquees: 1, etat: 'appliquee' }],
    entretiensAnalyses: 1, entretiensSelectionnes: 1, fragmentsAnalyses: 1, fragmentsTotal: 1,
    entretiensVides: 0, echecsAnalyse: 0, erreursAnalyse: [], elements: [] }
}
function modeleDe() {
  return { ...useAnonymisationCorpus(), membership: ref(fixturePredetection().corpus.membership),
    majParamsAnon: vi.fn(), lectureSeule: ref(false), badgeVerrou: vi.fn(() => null),
    pseudonymisationLigneEditable: vi.fn(() => true), gesteDisponible: vi.fn(() => true),
    vue: ref('corpus'), dernierTirage: ref<string | null>(null), fournisseurCourant: ref<string | null>(null),
    demandeDissociationAnon: ref(null), demandeEditionRegleAnon: ref(null), revisionCorpus: ref(1) }
}
async function monter() {
  const f = fixturePredetection(), data = structuredClone(f.data)
  const anciennes: RegleAnon[] = [{ id: 'ancienne', entite: ['mardi'], pseudos: ['jour de la semaine'] }]
  const nouvelles: RegleAnon[] = [
    ...anciennes, { id: 'jean', entite: ['Jean'], pseudos: ['Paul'] },
    { id: 'fonction', entite: ['seul vétérinaire du canton'], pseudos: ['professionnel de santé animale de la région'] },
  ]
  let regles = anciennes
  const api = {
    reglesAnon: vi.fn(async () => structuredClone(regles)),
    scanAnon: vi.fn(async () => scannerCorpus(regles, [{ id: 'e1', data }])),
    lireEntretien: vi.fn(async () => ({ ok: true, data })),
    suiviRetraitVarianteAnon: vi.fn(async () => null), suiviSuppressionAnon: vi.fn(async () => null),
    suiviDissociationAnon: vi.fn(async () => null), suiviRenommageAnon: vi.fn(async () => null),
  }
  Object.defineProperty(window, 'sonal', { configurable: true, value: { corpus: api } })
  modele = modeleDe(); resultat = bilan()
  const actif = ref(true), host = document.createElement('div'); document.body.append(host)
  const app = createApp({ render: () => h(PseudonymisationCorpus, { actif: actif.value }) })
  apps.push(app); app.mount(host); await rendu()
  expect(api.scanAnon).toHaveBeenCalledTimes(1)
  async function ouvrir() { bouton('Prédétecter avec l’IA').click(); await rendu() }
  async function terminer(modifications: Partial<BilanPredetection> = {}) {
    regles = nouvelles
    data.annotations = [{ id: 'pose-ia', type: 'anon', from: 1, to: 5, auteur: 'corpus', pseudo: 'Paul', regle: 'jean', etat: 'anonymise' }]
    resultat = { ...bilan(), ...modifications }
    bouton('Terminer la prédétection').click(); await rendu()
  }
  async function fermer() { bouton('Fermer le bilan').click(); await rendu() }
  return { api, host, actif, modele, ouvrir, terminer, fermer }
}

test('la fin recharge seulement les règles ; les nouveaux compteurs restent inconnus jusqu’à Actualiser', async () => {
  const b = await monter(), lecturesRegles = b.api.reglesAnon.mock.calls.length
  await b.ouvrir(); await b.terminer(); await b.fermer()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(1)
  expect(b.api.reglesAnon).toHaveBeenCalledTimes(lecturesRegles + 1)
  expect(b.modele.scanAnonPerime.value).toBe(true)
  const jean = [...b.host.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes('Jean'))!
  expect(jean.querySelector('.cell-etat')!.textContent).toBe('—')
  expect(jean.querySelector('[aria-label="Occurrences non calculées"]')).not.toBeNull()
  expect(jean.classList.contains('inconnu')).toBe(true)
  expect(b.host.textContent).toContain('Compteurs non actualisés')
  bouton('⟳ Actualiser').click(); await rendu()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(2)
  expect(b.modele.scanAnonPerime.value).toBe(false)
  expect(jean.querySelector('.badge.anon')!.textContent).toBe('1')
  expect(b.host.textContent).not.toContain('Compteurs non actualisés')
})

test('un tirage pendant le dialogue invalide les compteurs sans scan ni suspension du téléchargement', async () => {
  const b = await monter()
  await b.ouvrir()
  b.modele.dernierTirage.value = 'tirage-pendant-dialogue'; await rendu()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(1)
  expect(b.modele.scanAnonPerime.value).toBe(true)
  expect(tirageAutomatiqueSuspendu.value).toBe(false)
  await b.fermer()
  b.actif.value = false; await rendu(); b.actif.value = true; await rendu()
  b.modele.dernierTirage.value = 'tirage-apres-fermeture'; await rendu()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(1)
  bouton('⟳ Actualiser').click(); await rendu()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(2)
  b.modele.dernierTirage.value = 'tirage-apres-actualisation'; await rendu()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(3)
})

test('les tirages et retours au panneau ne reportent pas simplement le scan automatique après le bilan', async () => {
  const b = await monter()
  await b.ouvrir(); await b.terminer(); await b.fermer()
  b.modele.dernierTirage.value = 'tirage-apres-analyse'; await rendu()
  b.actif.value = false; await rendu(); b.actif.value = true; await rendu()
  b.modele.vue.value = 'accueil'; await rendu(); b.modele.vue.value = 'corpus'; await rendu()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(1)
})

test('les anciennes listes d’occurrences ne sont pas proposées à valider avant Actualiser', async () => {
  const b = await monter()
  await b.ouvrir(); await b.terminer(); await b.fermer()
  b.host.querySelector<HTMLButtonElement>('[aria-label="Voir les entretiens pour Jean"]')!.click(); await rendu()
  expect(b.host.textContent).toContain('Cliquez sur Actualiser pour afficher les occurrences de cette règle.')
  expect(b.host.querySelector('.occ-list')).toBeNull()
  expect(b.api.lireEntretien).not.toHaveBeenCalled()
  bouton('⟳ Actualiser').click(); await rendu()
  b.host.querySelector<HTMLButtonElement>('.acc-titre')!.click(); await rendu()
  expect(b.api.lireEntretien).toHaveBeenCalledExactlyOnceWith('e1')
  expect(b.host.querySelector('.occ-list')).not.toBeNull()
})

test.each(['creation', 'application'])('un résultat %s non confirmé invalide les compteurs sans relancer de scan', async (cas) => {
  const b = await monter()
  await b.ouvrir()
  await b.terminer({ reglesCreees: 0, occurrencesAppliquees: 0, enregistrementNonConfirme: cas === 'creation',
    applications: cas === 'application' ? [{ entretienId: 'e1', occurrencesAppliquees: 0, etat: 'non-confirmee' }] : [] })
  await b.fermer()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(1)
  expect(b.modele.scanAnonPerime.value).toBe(true)
  expect(b.host.textContent).toContain('L’enregistrement doit être vérifié')
})

test('un arrêt sans écriture ne recharge ni les règles ni le scan', async () => {
  const b = await monter(), lecturesRegles = b.api.reglesAnon.mock.calls.length
  await b.ouvrir()
  await b.terminer({ etat: 'annulee', reglesCreees: 0, occurrencesAppliquees: 0, applications: [] })
  await b.fermer()
  expect(b.api.reglesAnon).toHaveBeenCalledTimes(lecturesRegles)
  expect(b.api.scanAnon).toHaveBeenCalledTimes(1)
  expect(b.modele.scanAnonPerime.value).toBe(false)
})

test('un filtre d’état ancien ne cache pas les règles nouvelles dont les compteurs sont inconnus', async () => {
  const b = await monter()
  const filtre = b.host.querySelector<HTMLSelectElement>('[aria-label="Filtre d’état"]')!
  filtre.value = 'traitees'; filtre.dispatchEvent(new Event('change', { bubbles: true })); await rendu()
  await b.ouvrir(); await b.terminer(); await b.fermer()
  expect(filtre.value).toBe('toutes')
  expect(b.host.querySelector('[aria-label="Voir les entretiens pour Jean"]')).not.toBeNull()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(1)
})

test('une erreur de scan explicite ne provoque aucune relance automatique et permet une nouvelle tentative manuelle', async () => {
  const b = await monter()
  await b.ouvrir(); await b.terminer(); await b.fermer()
  b.api.scanAnon.mockRejectedValueOnce(new Error('Lecture indisponible'))
  bouton('⟳ Actualiser').click(); await rendu()
  expect(b.modele.scanAnonPerime.value).toBe(true)
  expect(b.host.textContent).toContain('Lecture indisponible')
  b.modele.dernierTirage.value = 'tirage-apres-echec'; await rendu()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(2)
  bouton('⟳ Actualiser').click(); await rendu()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(3)
  expect(b.modele.scanAnonPerime.value).toBe(false)
})

test('un scan frais demandé par une autre action du panneau lève aussi le report', async () => {
  const b = await monter()
  await b.ouvrir(); await b.terminer(); await b.fermer()
  await b.modele.rafraichirScanAnon(true); await rendu()
  b.host.querySelector<HTMLButtonElement>('[aria-label="Voir les entretiens pour Jean"]')!.click(); await rendu()
  expect(b.host.querySelector('.acc-titre')).not.toBeNull()
  expect(b.host.textContent).not.toContain('Cliquez sur Actualiser pour afficher les occurrences de cette règle.')
  expect(b.api.scanAnon).toHaveBeenCalledTimes(2)
})

test('un changement de corpus ne conserve pas le report du scan du corpus précédent', async () => {
  const b = await monter()
  await b.ouvrir(); await b.terminer(); await b.fermer()
  b.modele.revisionCorpus.value++; await rendu()
  b.modele.dernierTirage.value = 'tirage-nouveau-corpus'; await rendu()
  expect(b.api.scanAnon).toHaveBeenCalledTimes(2)
})
