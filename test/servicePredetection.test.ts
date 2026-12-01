import { afterEach, describe, expect, test, vi } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CorpusStore } from '../src/main/corpusStore'
import { ServicePredetection, empreinteMembresPredetection } from '../src/main/predetection/service'
import { ReglagesPredetection } from '../src/main/predetection/reglages'
import { CONFIGURATION_PREDETECTION_INITIALE, ErreurPredetection } from '../src/shared/predetection/types'
import { scannerCorpus } from '../src/shared/corpus/scanAnon'
import { fixturePredetection } from './fixtures/predetection'

const dossiers: string[] = []
afterEach(() => dossiers.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))
function banc() {
  const dir = mkdtempSync(join(tmpdir(), 'predetection-service-')); dossiers.push(dir)
  const f = fixturePredetection(), store = new CorpusStore(dir)
  store.ouvrir(); mkdirSync(join(dir, 'entretiens'), { recursive: true })
  writeFileSync(join(dir, 'corpus.crp'), JSON.stringify(f.corpus))
  const fichierEntretien = join(dir, 'entretiens/e1.json')
  writeFileSync(fichierEntretien, JSON.stringify(f.data))
  const reglages = new ReglagesPredetection(join(dir, 'predetection-ia.json'), {
    disponible: () => false, chiffre: () => { throw new Error() }, dechiffre: () => { throw new Error() },
  })
  reglages.enregistrer({ ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'synthétique' }, 'cle-synthetique')
  let courant = true
  let avantEnregistrement = () => {}
  const client = { analyser: vi.fn(async () => structuredClone(f.propositions)), testerConnexion: vi.fn(async () => {}) }
  const enregistrer = vi.fn(async (lignes, empreinte, membres, verifier) => {
    avantEnregistrement(); verifier()
    if (empreinteMembresPredetection(store.ouvrir()) !== membres) throw new ErreurPredetection('perimee')
    return store.importerDefinitionsAnon(lignes, Object.fromEntries(lignes.map((l: { id: string }) => [l.id, 'ajouter'])), empreinte).ajouts
  })
  const service = new ServicePredetection({ reglages, client: () => client, contexte: () => ({
    verifier: () => { if (!courant) throw new ErreurPredetection('perimee') },
    exigerEntretiensFermes: (ids) => store.exigerEntretiensFermes(ids),
    lire: async () => store.instantaneCorrespondances(true), enregistrer,
  }) })
  const preparer = () => service.preparer(1)
  const lancer = async (id?: string) => service.lancer(1, { preparationId: id ?? (await preparer()).id, revisionReglages: service.reglages().revision, entretiens: ['e1'], confirme: true }, () => {})
  return { dir, f, store, client, service, enregistrer, preparer, lancer, fichierEntretien,
    changerCorpus: () => { courant = false; service.invalider() },
    avantEnregistrement: (fn: () => void) => { avantEnregistrement = fn },
  }
}

describe('parcours complet analyse puis création directe', () => {
  test('crée les deux règles retenues, sans revue, et expose trois rubriques dédoublonnées', async () => {
    const b = banc(), avant = readFileSync(b.fichierEntretien, 'utf8')
    const bilan = await b.lancer()
    expect(b.enregistrer.mock.settledResults[0]).toEqual({ type: 'fulfilled', value: 2 })
    expect(bilan).toMatchObject({ etat: 'complete', reglesCreees: 2, entretiensAnalyses: 1, entretiensSelectionnes: 1 })
    expect(bilan.elements.map((e) => [e.classement, e.statut])).toEqual([
      ['a-remplacer', 'cree'], ['a-examiner', 'cree'], ['non-retenu', 'non-retenu'],
    ])
    expect(b.enregistrer).toHaveBeenCalledTimes(1)
    expect(readFileSync(b.fichierEntretien, 'utf8')).toBe(avant)
    const scans = scannerCorpus(b.store.reglesAnon(), [{ id: 'e1', data: b.f.data }])
    expect(scans.map((s) => s.total)).toEqual([{ anon: 0, exc: 0, non: 1, incl: 0 }, { anon: 0, exc: 0, non: 1, incl: 0 }])
    expect(b.store.ouvrir().membership.e1).toMatchObject(b.f.corpus.membership.e1)
  })

  test('la préparation et son abandon ne transmettent ni texte ni règle', async () => {
    const b = banc(), p = await b.preparer()
    expect(p.entretiens).toEqual([{ id: 'e1', titre: 'Récit synthétique', disponible: true }])
    expect(JSON.stringify(p)).not.toContain('Jean')
    b.service.annuler(1, p.id)
    await expect(b.lancer(p.id)).rejects.toMatchObject({ code: 'perimee' })
    expect(b.client.analyser).not.toHaveBeenCalled()
    expect(b.store.reglesAnon()).toEqual([])
  })

  test('refuse un lancement sans consentement, depuis une autre fenêtre ou avec des IDs non autorisés', async () => {
    const b = banc(), p = await b.preparer()
    const revisionReglages = b.service.reglages().revision
    await expect(b.service.lancer(1, { preparationId: p.id, revisionReglages, entretiens: ['e1'], confirme: false }, () => {})).rejects.toMatchObject({ code: 'configuration' })
    await expect(b.service.lancer(2, { preparationId: p.id, revisionReglages, entretiens: ['e1'], confirme: true }, () => {})).rejects.toMatchObject({ code: 'perimee' })
    await expect(b.service.lancer(1, { preparationId: p.id, revisionReglages, entretiens: ['absent'], confirme: true }, () => {})).rejects.toMatchObject({ code: 'source' })
    expect(b.client.analyser).not.toHaveBeenCalled()
  })

  test('des réglages modifiés dans une autre fenêtre ne peuvent pas changer le destinataire confirmé', async () => {
    const b = banc(), p = await b.preparer(), reglages = b.service.reglages()
    b.service.enregistrer({ ...reglages.configuration, urlApi: 'https://autre-service.test/api' }, 'autre-cle')
    await expect(b.service.lancer(1, {
      preparationId: p.id, revisionReglages: reglages.revision, entretiens: ['e1'], confirme: true,
    }, () => {})).rejects.toMatchObject({ code: 'configuration' })
    expect(b.client.analyser).not.toHaveBeenCalled()
  })

  test('un entretien en édition est désactivé et ne peut pas être envoyé par IPC direct', async () => {
    const b = banc()
    b.store.autoriserEcritureEntretien('e1')
    const p = await b.preparer()
    expect(p.entretiens[0].disponible).toBe(false)
    await expect(b.lancer(p.id)).rejects.toMatchObject({ code: 'source' })
    expect(b.client.analyser).not.toHaveBeenCalled()
  })

  test('un nom déjà doté de deux variantes ne reçoit ni troisième pseudo ni changement de variante', async () => {
    const b = banc()
    b.store.regleAnonCreer('Jean', ['Paul', 'Marc'])
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(1)
    expect(bilan.elements[0].statut).toBe('existante')
    expect(b.store.regleAnonParEntite('Jean')?.pseudos).toEqual(['Paul', 'Marc'])
  })

  test('les pseudonymes divergents pour un même alias restent à examiner, sans choix arbitraire', async () => {
    const b = banc()
    b.client.analyser.mockResolvedValue([...b.f.propositions, { ...b.f.propositions[0], remplacement: 'Marc' }])
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(1)
    expect(bilan.elements.find((e) => e.extraits[0] === 'Jean')).toMatchObject({ classement: 'a-examiner', statut: 'obstacle' })
    expect(b.store.regleAnonParEntite('Jean')).toBeUndefined()
  })

  test.each(['definition', 'brouillon', 'decision'] as const)('respecte une portée locale préexistante : %s', async (type) => {
    const b = banc(), data = structuredClone(b.f.data)
    if (type === 'definition') data.definitionsAnonLocales = [{ entite: ['Jean'], pseudos: ['Alain'], etat: 'declaration' }]
    if (type === 'brouillon') data.brouillonsAnon = [{ entite: 'Jean', pseudo: 'Alain' }]
    if (type === 'decision') data.annotations = [{ id: 'a1', type: 'anon', from: 1, to: 5, auteur: '', pseudo: 'Alain', etat: 'exception' }]
    writeFileSync(b.fichierEntretien, JSON.stringify(data))
    const avant = readFileSync(b.fichierEntretien, 'utf8'), bilan = await b.lancer()
    expect(bilan.elements[0].statut).toBe('obstacle')
    expect(bilan.reglesCreees).toBe(1)
    expect(b.store.regleAnonParEntite('Jean')).toBeUndefined()
    expect(readFileSync(b.fichierEntretien, 'utf8')).toBe(avant)
  })

  test('une modification du texte pendant l’analyse empêche la création des règles concernées', async () => {
    const b = banc()
    b.client.analyser.mockImplementation(async () => {
      writeFileSync(b.fichierEntretien, JSON.stringify({ ...b.f.data, corpsTexte: { type: 'doc', content: [] } }))
      return b.f.propositions
    })
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(0)
    expect(bilan.elements.every((e) => e.statut === 'obstacle')).toBe(true)
    expect(b.enregistrer).not.toHaveBeenCalled()
  })

  test('un changement concurrent de définitions refuse le lot sans écraser les nouvelles données', async () => {
    const b = banc()
    b.avantEnregistrement(() => b.store.regleAnonCreer('Autre nom', ['Autre pseudo']))
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(0)
    expect(bilan.etat).toBe('partielle')
    expect(b.store.reglesAnon().map((r) => r.entite)).toEqual([['Autre nom']])
    expect(bilan.elements[2].statut).toBe('non-retenu')
  })

  test('une annulation juste avant l’écriture est vérifiée dans la commande d’enregistrement', async () => {
    const b = banc(), p = await b.preparer()
    b.avantEnregistrement(() => b.service.annuler(1, p.id))
    const bilan = await b.lancer(p.id)
    expect(bilan.etat).toBe('annulee')
    expect(bilan.reglesCreees).toBe(0)
    expect(b.store.reglesAnon()).toEqual([])
  })

  test('un changement de corpus invalide les réponses tardives sans aucune écriture', async () => {
    const b = banc()
    b.client.analyser.mockImplementation(async () => { b.changerCorpus(); return b.f.propositions })
    await expect(b.lancer()).rejects.toMatchObject({ code: 'perimee' })
    expect(b.enregistrer).not.toHaveBeenCalled()
    expect(b.store.reglesAnon()).toEqual([])
  })

  test('relancer une analyse ne recrée pas les règles déjà enregistrées', async () => {
    const b = banc()
    await b.lancer()
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(0)
    expect(bilan.elements.filter((e) => e.statut === 'existante')).toHaveLength(2)
    expect(b.store.reglesAnon()).toHaveLength(2)
  })

  test('un échec d’analyse n’est jamais présenté comme un élément examiné mais non retenu', async () => {
    const b = banc()
    b.client.analyser.mockRejectedValue(new ErreurPredetection('authentification'))
    const bilan = await b.lancer()
    expect(bilan).toMatchObject({ etat: 'partielle', reglesCreees: 0, echecsAnalyse: 1, elements: [] })
    expect(bilan.erreursAnalyse).toEqual(['authentification'])
  })

  test('une réponse perdue après écriture n’annonce ni un zéro certain ni un succès non confirmé', async () => {
    const b = banc()
    b.enregistrer.mockImplementationOnce(async (lignes, empreinte, _membres, verifier) => {
      verifier()
      b.store.importerDefinitionsAnon(lignes, Object.fromEntries(lignes.map((l: { id: string }) => [l.id, 'ajouter'])), empreinte)
      throw new Error('Réponse perdue après écriture synthétique.')
    })
    const bilan = await b.lancer()
    expect(bilan).toMatchObject({ reglesCreees: 0, enregistrementNonConfirme: true, etat: 'partielle' })
    expect(b.store.reglesAnon()).toHaveLength(2)
    expect(bilan.elements[0].motif).toContain('non confirmé')
    expect((await b.lancer()).elements.filter((e) => e.statut === 'existante')).toHaveLength(2)
  })

  test('une préparation consommée ne permet pas de rejouer l’enregistrement', async () => {
    const b = banc(), p = await b.preparer()
    await b.lancer(p.id)
    await expect(b.lancer(p.id)).rejects.toMatchObject({ code: 'perimee' })
    expect(b.enregistrer).toHaveBeenCalledTimes(1)
  })
})
