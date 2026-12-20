import { expect, test } from 'vitest'
import { corpusReference } from '../fixtures/corpusReference'
import { preparerCorrectionLocuteurs } from '../../src/main/preparationCorrectionsLocuteurs'
import { inventorierLocuteurs } from '../../src/shared/corpus/inventaireLocuteurs'
import { inventorierRenommageAnon } from '../../src/shared/corpus/renommageAnon'

test('la taille du corpus ne change pas les premiers entretiens ni leurs identifiants', () => {
  const petit = corpusReference(20), grand = corpusReference(40)
  expect(grand.manifeste.membres.slice(0, 20)).toEqual(petit.manifeste.membres)
  expect(grand.manifeste.cibles.temoin).toEqual(['e002', 'e017', 'e038'])
  expect(grand.manifeste.cibles.enqueteur).toHaveLength(30)
  const profils = petit.manifeste.membres.map(e => e.profil)
  expect(['court', 'courant', 'long', 'dense'].map(p => profils.filter(x => x === p).length)).toEqual([4, 12, 3, 1])
})

test('les plages pointent vers le texte annoncé et les scénarios rares ont exactement trois cibles', () => {
  const { entretiens, manifeste, corpus } = corpusReference(40)
  const parTheme = entretiens.filter(e => e.data.annotations.some(a => a.code === 'theme1'))
  const parRegle = entretiens.filter(e => e.data.annotations.some(a => a.regle === 'site'))
  expect(parTheme.map(e => e.id)).toEqual(manifeste.cibles.temoin)
  expect(parRegle.map(e => e.id)).toEqual(manifeste.cibles.temoin)
  for (const { data } of entretiens) {
    const doc = data.corpsTexte as { content: { content: { text: string }[] }[] }
    const texte = ' ' + doc.content.map(p => p.content[0].text).join('\n\n')
    for (const a of data.annotations.filter(a => a.type === 'anon')) {
      expect(corpus.reglesAnon[a.regle!].entite).toContain(texte.slice(a.from, a.to))
    }
  }
})

test('les pseudonymes rares et fréquents sont renommables sans ambiguïté', () => {
  const { corpus, entretiens, manifeste } = corpusReference(40)
  for (const regleId of ['site', 'ville', 'bourg']) {
    const ancienPseudo = corpus.reglesAnon[regleId].pseudos[0]
    const bilan = inventorierRenommageAnon(corpus, entretiens, { regleId, ancienPseudo, nouveauPseudo: 'Lieu corrigé' })
    expect(bilan.obstacles).toEqual([])
    if (regleId !== 'bourg') expect(bilan.entretiens.filter(e => e.renommages).map(e => e.id))
      .toEqual(manifeste.cibles[regleId === 'site' ? 'temoin' : 'enqueteur'])
  }
})

test('le moteur de correction retrouve les cibles du manifeste sans modifier les autres champs', () => {
  const { corpus, entretiens, fichiers, manifeste } = corpusReference(40)
  const attendu = JSON.stringify({ ...inventorierLocuteurs(corpus, entretiens), indisponibles: [] })
  const sources = entretiens.map(({ id }) => ({ id, contenu: fichiers.get(`entretiens/${id}.json`)! }))
  for (const locuteurId of ['temoin', 'enqueteur'] as const) {
    const nom = 'Nouveau nom'
    const plan = preparerCorrectionLocuteurs(fichiers.get('corpus.crp')!, sources, { type: 'renommerGlobal', locuteurId, nom, attendu })
    expect(plan.entretiens.map(e => e.id)).toEqual(manifeste.cibles[locuteurId])
    for (const { avant, apres } of plan.entretiens) {
      expect(apres).toEqual({ ...avant, lastModified: expect.any(String),
        participations: avant.participations.map(p => p.locuteurRef === locuteurId ? { ...p, nom } : p) })
    }
  }
})
