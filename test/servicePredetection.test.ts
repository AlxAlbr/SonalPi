import { afterEach, describe, expect, test, vi } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CorpusStore } from '../src/main/corpusStore'
import { ServicePredetection } from '../src/main/predetection/service'
import { enregistrerReglesPredetection } from '../src/main/predetection/application'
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
  const enregistrer = vi.fn(async (lignes, empreinte, verifier) => {
    avantEnregistrement(); verifier()
    return enregistrerReglesPredetection(store, lignes, empreinte, verifier)
  })
  const lire = vi.fn(async (ids: readonly string[]) => store.instantanePredetection(ids))
  const appliquer = vi.fn(async (id, mutation, verifier) => store.appliquerPredetection(id, mutation, verifier))
  const service = new ServicePredetection({ reglages, client: () => client, contexte: () => ({
    verifier: () => { if (!courant) throw new ErreurPredetection('perimee') },
    lire, enregistrer, appliquer,
  }) })
  const preparer = () => service.preparer(1)
  const lancer = async (id?: string) => service.lancer(1, { preparationId: id ?? (await preparer()).id, revisionReglages: service.reglages().revision, entretiens: ['e1'], confirme: true }, () => {})
  return { dir, f, store, client, service, enregistrer, lire, appliquer, preparer, lancer, fichierEntretien,
    changerCorpus: () => { courant = false; service.invalider() },
    avantEnregistrement: (fn: () => void) => { avantEnregistrement = fn },
  }
}

describe('analyse, création et application ciblée', () => {
  test('crée les deux règles et applique seulement le cas clair, sans revue supplémentaire', async () => {
    const b = banc()
    const bilan = await b.lancer()
    expect(b.enregistrer.mock.settledResults[0].type).toBe('fulfilled')
    expect(bilan.occurrencesAppliquees).toBe(1)
    expect(bilan.occurrencesAVerifier).toBe(1)
    expect(bilan).toMatchObject({ etat: 'complete', reglesCreees: 2, entretiensAnalyses: 1, entretiensSelectionnes: 1 })
    expect(bilan.elements.map((e) => [e.classement, e.statut])).toEqual([
      ['a-remplacer', 'cree'], ['a-examiner', 'cree'], ['non-retenu', 'non-retenu'],
    ])
    expect(b.enregistrer).toHaveBeenCalledTimes(1)
    const data = JSON.parse(readFileSync(b.fichierEntretien, 'utf8'))
    expect(data.corpsTexte).toEqual(b.f.data.corpsTexte)
    expect(data.annotations).toHaveLength(1)
    expect(data.annotations[0].regle).toBe(b.store.regleAnonParEntite('Jean')!.id)
    expect(data.annotations[0].regle).not.toBe(bilan.elements[0].id)
    const scans = scannerCorpus(b.store.reglesAnon(), [{ id: 'e1', data }])
    expect(scans.map((s) => s.total)).toEqual([{ anon: 1, exc: 0, non: 0, incl: 0 }, { anon: 0, exc: 0, non: 1, incl: 0 }])
    expect(b.lire.mock.calls).toEqual([[[]], [['e1']], [[]]])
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

  test('un entretien ouvert est analysé sur sa version enregistrée, sans fermer ni forcer son écriture', async () => {
    const b = banc(), avant = readFileSync(b.fichierEntretien, 'utf8')
    b.store.autoriserEcritureEntretien('e1')
    const p = await b.preparer()
    expect(p.entretiens[0].disponible).toBe(true)
    const bilan = await b.lancer(p.id)
    expect(b.client.analyser).toHaveBeenCalledTimes(1)
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(bilan.applications[0].etat).toBe('a-verifier')
    expect(readFileSync(b.fichierEntretien, 'utf8')).toBe(avant)
    expect(() => b.store.exigerEntretiensFermes(['e1'])).toThrow()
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

  test('une modification pendant l’analyse conserve les règles mais empêche la pose sur le nouveau texte', async () => {
    const b = banc()
    b.client.analyser.mockImplementation(async () => {
      writeFileSync(b.fichierEntretien, JSON.stringify({ ...b.f.data, corpsTexte: { type: 'doc', content: [] } }))
      return b.f.propositions
    })
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(bilan.applications[0]).toMatchObject({ etat: 'a-verifier', motif: expect.stringContaining('a changé') })
    expect(bilan.occurrencesAVerifier).toBeNull()
    expect(b.enregistrer).toHaveBeenCalledTimes(1)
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
    b.enregistrer.mockImplementationOnce(async (lignes, empreinte, verifier) => {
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

  test('une transaction locale inachevée est signalée avant de capturer ou transmettre les sources', async () => {
    const b = banc()
    writeFileSync(join(b.dir, '.transaction-fichiers.json'), '{}')
    await expect(b.preparer()).rejects.toThrow('modification reste à terminer')
    expect(b.client.analyser).not.toHaveBeenCalled()
    expect(b.enregistrer).not.toHaveBeenCalled()
  })

  test('un entretien retiré pendant l’inférence n’annule pas ses règles et ne reçoit aucune pose', async () => {
    const b = banc(), avant = readFileSync(b.fichierEntretien, 'utf8')
    b.client.analyser.mockImplementation(async () => {
      const corpus = b.store.ouvrir()
      delete corpus.membership.e1
      corpus.ordreEntretiens = []
      writeFileSync(join(b.dir, 'corpus.crp'), JSON.stringify(corpus))
      return b.f.propositions
    })
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(bilan.applications[0].etat).toBe('a-verifier')
    expect(readFileSync(b.fichierEntretien, 'utf8')).toBe(avant)
  })

  test('ne lit aucun entretien hors sélection, même si ce membre est indisponible', async () => {
    const b = banc(), corpus = b.store.ouvrir()
    corpus.membership.e2 = { ...corpus.membership.e1, titre: 'Hors sélection indisponible' }
    writeFileSync(join(b.dir, 'corpus.crp'), JSON.stringify(corpus))
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(1)
    expect(b.lire.mock.calls).toEqual([[[]], [['e1']], [[]]])
  })

  test('une modification du membership pendant l’inférence n’invalide pas la création', async () => {
    const b = banc()
    b.client.analyser.mockImplementation(async () => {
      const corpus = b.store.ouvrir()
      corpus.membership.e2 = { ...corpus.membership.e1, titre: 'Ajout concurrent' }
      writeFileSync(join(b.dir, 'corpus.crp'), JSON.stringify(corpus))
      return b.f.propositions
    })
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(1)
    expect(b.store.ouvrir().membership.e2.titre).toBe('Ajout concurrent')
  })

  test('plusieurs règles d’un entretien sont appliquées sans empreinte périmée ni réécriture du texte', async () => {
    const b = banc()
    b.client.analyser.mockResolvedValue(b.f.propositions.map((p) => p.type === 'regle' ? { ...p, classement: 'a-remplacer' } : p))
    const bilan = await b.lancer()
    expect(bilan.occurrencesAppliquees).toBe(2)
    expect(bilan.occurrencesAVerifier).toBe(0)
    expect(b.appliquer).toHaveBeenCalledTimes(1)
    const data = JSON.parse(readFileSync(b.fichierEntretien, 'utf8'))
    expect(data.annotations).toHaveLength(2)
    expect(data.corpsTexte).toEqual(b.f.data.corpsTexte)
  })

  test('une preuve répétée dans le fragment ne provoque aucune propagation par alias', async () => {
    const b = banc(), data = structuredClone(b.f.data)
    data.corpsTexte = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Jean rencontre Jean, le seul vétérinaire du canton, mardi.' }] }] }
    writeFileSync(b.fichierEntretien, JSON.stringify(data))
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(bilan.occurrencesAVerifier).toBe(3)
    expect(b.appliquer).not.toHaveBeenCalled()
  })

  test('des classements contradictoires pour la même plage restent à confirmer', async () => {
    const b = banc()
    b.client.analyser.mockResolvedValue([...b.f.propositions, { ...b.f.propositions[0], classement: 'a-examiner' }])
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(b.appliquer).not.toHaveBeenCalled()
  })

  test('une exception ajoutée pendant l’inférence reste intacte, sans application forcée', async () => {
    const b = banc(), exception = { id: 'exception-concurrente', type: 'anon', from: 1, to: 5, auteur: '', pseudo: 'Alain', etat: 'exception' }
    b.client.analyser.mockImplementation(async () => {
      writeFileSync(b.fichierEntretien, JSON.stringify({ ...b.f.data, annotations: [exception] }))
      return b.f.propositions
    })
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(JSON.parse(readFileSync(b.fichierEntretien, 'utf8')).annotations).toEqual([exception])
  })

  test('un pseudonyme déjà utilisé est signalé sans fusion ni application automatique', async () => {
    const b = banc()
    b.store.regleAnonCreer('Autre personne', ['Paul'])
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.elements[0].collisionsPseudos).toBe(1)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(b.store.regleAnonParEntite('Jean')!.id).not.toBe(b.store.regleAnonParEntite('Autre personne')!.id)
  })

  test('un refus ponctuel d’entretien ne bloque pas une autre cible', async () => {
    const b = banc(), corpus = b.store.ouvrir()
    corpus.membership.e2 = { ...corpus.membership.e1, titre: 'Deuxième récit' }
    writeFileSync(join(b.dir, 'corpus.crp'), JSON.stringify(corpus))
    writeFileSync(join(b.dir, 'entretiens/e2.json'), JSON.stringify(b.f.data))
    b.store.autoriserEcritureEntretien('e1')
    const preparation = await b.preparer()
    const bilan = await b.service.lancer(1, { preparationId: preparation.id, revisionReglages: b.service.reglages().revision, entretiens: ['e1', 'e2'], confirme: true }, () => {})
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(1)
    expect(bilan.applications.map((a) => a.etat)).toEqual(['a-verifier', 'appliquee'])
    expect(JSON.parse(readFileSync(b.fichierEntretien, 'utf8')).annotations).toEqual([])
  })

  test('l’annulation pendant l’application conserve les acquis et arrête les cibles suivantes', async () => {
    const b = banc(), corpus = b.store.ouvrir()
    corpus.membership.e2 = { ...corpus.membership.e1, titre: 'Deuxième récit' }
    writeFileSync(join(b.dir, 'corpus.crp'), JSON.stringify(corpus))
    writeFileSync(join(b.dir, 'entretiens/e2.json'), JSON.stringify(b.f.data))
    const preparation = await b.preparer()
    b.appliquer.mockImplementationOnce(async (id, mutation, verifier) => {
      const r = b.store.appliquerPredetection(id, mutation, verifier)
      b.service.annuler(1, preparation.id)
      return r
    })
    const bilan = await b.service.lancer(1, { preparationId: preparation.id, revisionReglages: b.service.reglages().revision, entretiens: ['e1', 'e2'], confirme: true }, () => {})
    expect(bilan.etat).toBe('annulee')
    expect(bilan.occurrencesAppliquees).toBe(1)
    expect(b.appliquer).toHaveBeenCalledTimes(1)
    expect(JSON.parse(readFileSync(join(b.dir, 'entretiens/e2.json'), 'utf8')).annotations).toEqual([])
  })

  test('une réponse perdue après pose reste incertaine et interdit les poses suivantes', async () => {
    const b = banc(), corpus = b.store.ouvrir()
    corpus.membership.e2 = { ...corpus.membership.e1, titre: 'Deuxième récit' }
    writeFileSync(join(b.dir, 'corpus.crp'), JSON.stringify(corpus))
    writeFileSync(join(b.dir, 'entretiens/e2.json'), JSON.stringify(b.f.data))
    const preparation = await b.preparer()
    b.appliquer.mockImplementationOnce(async (id, mutation, verifier) => {
      b.store.appliquerPredetection(id, mutation, verifier)
      throw new Error('Réponse synthétique perdue après publication.')
    })
    const bilan = await b.service.lancer(1, { preparationId: preparation.id, revisionReglages: b.service.reglages().revision, entretiens: ['e1', 'e2'], confirme: true }, () => {})
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(bilan.applications.map((a) => a.etat)).toEqual(['non-confirmee', 'a-verifier'])
    expect(bilan.occurrencesAVerifier).toBeNull()
    expect(b.appliquer).toHaveBeenCalledTimes(1)
    expect(JSON.parse(readFileSync(b.fichierEntretien, 'utf8')).annotations).toHaveLength(1)
    expect((await b.lancer()).occurrencesAppliquees).toBe(0)
    expect(JSON.parse(readFileSync(b.fichierEntretien, 'utf8')).annotations).toHaveLength(1)
  })

  test('une règle modifiée juste avant la pose refuse l’application sans écrasement', async () => {
    const b = banc()
    b.appliquer.mockImplementationOnce(async (id, mutation, verifier) => {
      const corpus = b.store.ouvrir(), regle = Object.values(corpus.reglesAnon).find((r) => r.entite.includes('Jean'))!
      regle.pseudos = ['Marc']
      writeFileSync(join(b.dir, 'corpus.crp'), JSON.stringify(corpus))
      return b.store.appliquerPredetection(id, mutation, verifier)
    })
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(bilan.applications[0]).toMatchObject({ etat: 'a-verifier', motif: expect.stringContaining('remplacement a changé') })
    expect(b.store.regleAnonParEntite('Jean')!.pseudos).toEqual(['Marc'])
  })

  test('une préparation consommée ne permet pas de rejouer l’enregistrement', async () => {
    const b = banc(), p = await b.preparer()
    await b.lancer(p.id)
    await expect(b.lancer(p.id)).rejects.toMatchObject({ code: 'perimee' })
    expect(b.enregistrer).toHaveBeenCalledTimes(1)
  })
})
