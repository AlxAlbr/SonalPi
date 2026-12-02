import { afterEach, describe, expect, test } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientWebDAV } from '../../src/main/webdav/client'
import { preparerContexteNextcloud, type ContexteCorpusDistant } from '../../src/main/distant/contexte'
import { ServicePredetection } from '../../src/main/predetection/service'
import { enregistrerReglesPredetection } from '../../src/main/predetection/application'
import { ReglagesPredetection } from '../../src/main/predetection/reglages'
import { CONFIGURATION_PREDETECTION_INITIALE } from '../../src/shared/predetection/types'
import { fixturePredetection } from '../fixtures/predetection'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const dossiers: string[] = [], contextes: ContexteCorpusDistant[] = []
afterEach(() => {
  for (const c of contextes.splice(0)) { c.sessions.dispose(); c.arreterPresence() }
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true })
})
async function banc(natif: boolean) {
  const serveur = new ServeurWebDAVMemoire(), f = fixturePredetection()
  serveur.creerDossierRelatif('verrous')
  f.corpus.membership.e2 = { ...f.corpus.membership.e1, titre: 'Hors sélection' }
  serveur.poser('corpus.crp', JSON.stringify(f.corpus))
  serveur.poser('entretiens/e1.json', JSON.stringify(f.data))
  serveur.poser('entretiens/e2.json', JSON.stringify(f.data))
  const dir = mkdtempSync(join(tmpdir(), 'predetection-webdav-memoire-')); dossiers.push(dir)
  const requetes: Array<{ chemin: string; methode?: string }> = []
  const controles: { pendantAnalyse: () => void | Promise<void>; avantRequete: (chemin: string, init?: RequestInit) => void | Promise<void> } = {
    pendantAnalyse: () => {}, avantRequete: () => {},
  }
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, async (url, init) => {
    const chemin = new URL(String(url)).pathname.replace(`${serveur.racineDav}/`, '')
    requetes.push({ chemin, methode: init?.method })
    await controles.avantRequete(chemin, init)
    return serveur.fetch(url, init)
  })
  const { contexte } = await preparerContexteNextcloud({ id: 'test', dirLocal: dir, client, verrouNatif: natif,
    identite: () => ({ userId: 'max', machineId: 'test', sessionId: 'session' }) })
  contextes.push(contexte)
  requetes.length = 0
  const reglages = new ReglagesPredetection(join(dir, 'reglages.json'), { disponible: () => false, chiffre: () => '', dechiffre: () => '' })
  reglages.enregistrer({ ...CONFIGURATION_PREDETECTION_INITIALE, modele: 'synthétique' }, 'cle-synthetique')
  const textes: string[] = []
  const service = new ServicePredetection({ reglages,
    client: () => ({ analyser: async (texte) => { textes.push(texte); await controles.pendantAnalyse(); return f.propositions }, testerConnexion: async () => {} }),
    contexte: () => ({ verifier: () => {}, lire: (ids) => contexte.instantaneCorrespondances(ids),
      enregistrer: (lignes, empreinte, verifier) => contexte.executerDefinitions(() =>
        enregistrerReglesPredetection(contexte.store, lignes, empreinte, verifier)),
      appliquer: (id, mutation, verifier) => contexte.appliquerPredetection(id, mutation, verifier),
    }),
  })
  const lancer = async () => {
    const p = await service.preparer(1)
    return service.lancer(1, { preparationId: p.id, revisionReglages: service.reglages().revision, entretiens: ['e1'], confirme: true }, () => {})
  }
  const entretien = async () => JSON.parse(await client.getTexte('entretiens/e1.json'))
  return { dir, f, serveur, contexte, client, controles, requetes, textes, lancer, entretien }
}

for (const natif of [false, true]) describe(`prédétection WebDAV simulée, verrou ${natif ? 'natif' : 'conditionnel'}`, () => {
  test('ne lit que la sélection publiée et confirme la pose sans faire autorité avec le miroir', async () => {
    const b = await banc(natif)
    writeFileSync(join(b.dir, 'entretiens/e1.json'), JSON.stringify({ ...b.f.data, corpsTexte: { type: 'doc', content: [] } }))
    const bilan = await b.lancer()
    expect(bilan).toMatchObject({ reglesCreees: 2, occurrencesAppliquees: 1, occurrencesAVerifier: 1 })
    expect(b.textes[0]).toContain('seul vétérinaire du canton')
    expect(b.requetes.some((r) => r.chemin === 'entretiens/e2.json')).toBe(false)
    const data = await b.entretien()
    expect(data.corpsTexte).toEqual(b.f.data.corpsTexte)
    expect(data.annotations).toMatchObject([{ pseudo: 'Paul', etat: 'anonymise' }])
    expect(b.requetes.filter((r) => r.chemin === 'entretiens/e1.json' && r.methode === 'PUT')).toHaveLength(1)
    expect((await b.lancer()).occurrencesAppliquees).toBe(0)
    expect((await b.entretien()).annotations).toHaveLength(1)
  })

  test('une cible ouverte reste analysable sans publication implicite de son travail local', async () => {
    const b = await banc(natif)
    await b.contexte.ouvrirEntretienPourEdition('e1')
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(bilan.applications[0].etat).toBe('a-verifier')
    expect((await b.entretien()).annotations).toEqual([])
    await b.contexte.fermerEntretien('e1')
  })

  test('une transcription corrigée pendant l’inférence conserve la règle mais refuse la pose', async () => {
    const b = await banc(natif), modifie = { ...b.f.data, corpsTexte: { type: 'doc', content: [] } }
    b.controles.pendantAnalyse = () => b.serveur.poser('entretiens/e1.json', JSON.stringify(modifie))
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(bilan.applications[0].motif).toContain('a changé')
    expect(await b.entretien()).toEqual(modifie)
  })

  test('le tirage reste libre pendant l’analyse, la cible n’est réservée que pendant son écriture', async () => {
    const b = await banc(natif)
    let debut!: () => void, terminer!: () => void
    const commence = new Promise<void>((r) => { debut = r })
    const attente = new Promise<void>((r) => { terminer = r })
    b.controles.pendantAnalyse = async () => { await b.contexte.actualiser() }
    b.controles.avantRequete = async (chemin, init) => {
      if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') { debut(); await attente }
    }
    const execution = b.lancer()
    await commence
    try {
      await expect(b.contexte.ouvrirEntretienPourEdition('e1')).rejects.toThrow('enregistrement')
      await expect(b.contexte.actualiser()).rejects.toThrow('enregistrement')
    } finally { terminer() }
    expect((await execution).occurrencesAppliquees).toBe(1)
    await expect(b.contexte.ouvrirEntretienPourEdition('e1')).resolves.toMatchObject({ acces: 'edition' })
    await b.contexte.fermerEntretien('e1')
  })

  test('If-Match préserve une correction concurrente pendant la publication', async () => {
    const b = await banc(natif), modifie = { ...b.f.data, corpsTexte: { type: 'doc', content: [] } }
    b.controles.avantRequete = (chemin, init) => {
      if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') b.serveur.poser(chemin, JSON.stringify(modifie))
    }
    const bilan = await b.lancer()
    expect(bilan.reglesCreees).toBe(2)
    expect(bilan.occurrencesAppliquees).toBe(0)
    expect(await b.entretien()).toEqual(modifie)
  })
})
