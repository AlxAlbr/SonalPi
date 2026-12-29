import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { ClientWebDAV, type ImplementationFetch } from '../../src/main/webdav/client'
import { preparerContexteNextcloud, type ContexteCorpusDistant } from '../../src/main/distant/contexte'
import { PORTEES_OUVERTES_WEBDAV, gesteAutorise } from '../../src/main/politiqueGestes'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'
import { fixtureDissociationAnon as fixtureSuppressionAnon } from '../fixtures/dissociationAnon'

const dossiers: string[] = [], contextes: ContexteCorpusDistant[] = []
const portees = [...PORTEES_OUVERTES_WEBDAV]
afterEach(async () => {
  for (const c of contextes.splice(0)) { await c.fermer(); c.arreterPresence() }
  PORTEES_OUVERTES_WEBDAV.splice(0, PORTEES_OUVERTES_WEBDAV.length, ...portees)
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true })
})
function attente() {
  let terminer!: () => void
  const promise = new Promise<void>((resolve) => { terminer = resolve })
  return { promise, terminer }
}
async function banc(natif: boolean) {
  const f = fixtureSuppressionAnon()
  f.corpus.variables.modalite = { id: 'modalite', lib: 'Variable', portee: "participation", priv: false, ordre: 0, vExport: 0, modalites: [{ id: 'Valeur', lib: 'Valeur', mExport: 1 }] }
  const serveur = new ServeurWebDAVMemoire({ olivier: 'pass-oli' }); serveur.creerDossierRelatif('verrous')
  serveur.poser('corpus.crp', JSON.stringify(f.corpus))
  for (const s of f.sources) serveur.poser(`entretiens/${s.id}.json`, JSON.stringify(s.data))
  const dirLocal = mkdtempSync(join(tmpdir(), 'sonal-suppression-contexte-')); dossiers.push(dirLocal)
  const puts: string[] = [], pieges = {
    avant: async (_p: string, _init?: RequestInit) => {}, apres: async (_p: string, _init?: RequestInit) => {},
    /** Permet à un test de répondre à la place du serveur, pour imiter un serveur réel. */
    remplacer: async (_p: string, _init: RequestInit | undefined, _url: Parameters<ImplementationFetch>[0]): Promise<Response | undefined> => undefined,
  }
  const transport: ImplementationFetch = async (url, init) => {
    const p = new URL(String(url)).pathname.replace(`${serveur.racineDav}/`, '')
    await pieges.avant(p, init)
    const r = (await pieges.remplacer(p, init, url)) ?? await serveur.fetch(url, init)
    if (r.ok && init?.method === 'PUT' && (p === 'corpus.crp' || p.startsWith('entretiens/'))) puts.push(p)
    await pieges.apres(p, init); return r
  }
  const client = new ClientWebDAV({ baseUrl: serveur.baseUrl, identifiants: serveur.identifiants }, transport)
  let lancement = 0
  const ouvrir = async () => {
    const identite = { userId: 'max', machineId: 'poste-suppression', sessionId: `session-${lancement++}` }
    const { contexte } = await preparerContexteNextcloud({ id: 'qualification', dirLocal, client, identite: () => identite, verrouNatif: natif })
    contextes.push(contexte); return contexte
  }
  if (!PORTEES_OUVERTES_WEBDAV.includes('pseudonymisation-suppression-globale')) PORTEES_OUVERTES_WEBDAV.push('pseudonymisation-suppression-globale')
  const contexte = await ouvrir()
  const preparer = () => contexte.preparerSuppressionAnon(f.demande)
  const refuserDeuxiemeEnvoi = () => {
    pieges.remplacer = async (p, init) => p === 'entretiens/e2.json' && init?.method === 'PUT' ? new Response(null, { status: 412 }) : undefined
    return () => { pieges.remplacer = async () => undefined }
  }
  return { f, serveur, client, dirLocal, puts, pieges, contexte, ouvrir, preparer, refuserDeuxiemeEnvoi }
}
for (const natif of [false, true]) describe(`assemblage suppression WebDAV : ${natif ? 'natif' : 'conditionnel'}`, () => {
  test('clones, consentement, origine et miroir natif ; aucune autorité sur les copies publiques', async () => {
    const b = await banc(natif), p = await b.preparer()
    await expect(b.contexte.supprimerRegleAnonPartout(p.token, false)).rejects.toThrow('Confirmez')
    await expect(b.contexte.supprimerRegleAnonPartout(p.token, true)).rejects.toThrow('expiré')
    const q = await b.preparer(); q.regle.pseudos.push('faux'); q.entretiens[0].usages = []
    const autre = await b.ouvrir()
    await expect(autre.supprimerRegleAnonPartout(q.token, true)).rejects.toThrow('expiré')
    expect(await b.contexte.supprimerRegleAnonPartout(q.token, true)).toMatchObject({ statut: 'termine', annotations: 8 })
    const e = b.contexte.store.lireEntretien('e1')
    expect(e).toMatchObject({ ok: true, data: { definitionsAnonLocales: b.f.sources[0].data.definitionsAnonLocales } })
    expect(b.contexte.store.ouvrir().reglesAnon.personne).toBeUndefined()
  })
  test('cibles réservées avant l’attente : autosave, ouverture, fermeture et pull protégés, non-cible éditable', async () => {
    const b = await banc(natif), p = await b.preparer(), arrive = attente(), suite = attente()
    b.pieges.avant = async (chemin, init) => { if (chemin === 'entretiens/e1.json' && init?.method === 'PUT') { arrive.terminer(); await suite.promise } }
    const publication = b.contexte.supprimerRegleAnonPartout(p.token, true); await arrive.promise
    try {
      await expect(b.contexte.ouvrirEntretienPourEdition('e1')).rejects.toThrow('cible')
      expect(() => b.contexte.exigerEcritureEntretien('e2')).toThrow('suppression')
      await expect(b.contexte.actualiser()).rejects.toThrow('suppression')
      await expect(b.contexte.fermer()).rejects.toThrow('Attendez')
      await expect(b.contexte.transactions.executer(() => null)).rejects.toThrow('suppression')
      await expect(b.contexte.transactions.instantaneCorrespondances()).rejects.toThrow('suppression')
      await expect(b.contexte.instantaneRenommageAnon()).rejects.toThrow('suppression')
      await expect(b.contexte.ouvrirEntretienPourEdition('e3')).resolves.toMatchObject({ acces: 'edition' })
      expect(() => b.contexte.exigerEcritureEntretien('e3')).not.toThrow()
    } finally { suite.terminer() }
    expect(await publication).toMatchObject({ statut: 'termine' })
    await b.contexte.fermerEntretien('e3')
  })
  test('une ouverture cible déjà commencée refuse et consomme l’aperçu sans publication', async () => {
    const b = await banc(natif), p = await b.preparer(), arrive = attente(), suite = attente()
    b.pieges.avant = async (chemin, init) => {
      if (natif ? chemin === 'entretiens/e1.json' && init?.method === 'LOCK' : chemin === 'verrous/e1.lock.json' && init?.method === 'PUT') { arrive.terminer(); await suite.promise }
    }
    const ouverture = b.contexte.ouvrirEntretienPourEdition('e1'); await arrive.promise
    try { await expect(b.contexte.supprimerRegleAnonPartout(p.token, true)).rejects.toThrow('opérations des cibles') }
    finally { suite.terminer() }
    await ouverture; expect(b.puts).toEqual([])
    await expect(b.contexte.supprimerRegleAnonPartout(p.token, true)).rejects.toThrow('expiré')
    await b.contexte.fermerEntretien('e1')
  })
  test('un pull déjà commencé refuse le lot ; une lecture en cours refuse la fermeture du contexte', async () => {
    const b = await banc(natif), p = await b.preparer(), arrive = attente(), suite = attente()
    b.pieges.avant = async (chemin, init) => { if (!chemin && init?.method === 'PROPFIND') { arrive.terminer(); await suite.promise } }
    const tirage = b.contexte.actualiser(); await arrive.promise
    try { await expect(b.contexte.supprimerRegleAnonPartout(p.token, true)).rejects.toThrow('opérations des cibles') }
    finally { suite.terminer() }
    await tirage
    const depart = attente(), fin = attente()
    b.pieges.avant = async (chemin, init) => { if (chemin === 'corpus.crp' && init?.method === 'GET') { depart.terminer(); await fin.promise } }
    const lecture = b.preparer(); await depart.promise
    try { await expect(b.contexte.fermer()).rejects.toThrow('suppression') }
    finally { fin.terminer() }
    await lecture
  })
  test('lot partiel : session non ciblée conservée, mutation incompatible refusée, réouverture et reprise sans écrasement', async () => {
    const b = await banc(natif), rendre = b.refuserDeuxiemeEnvoi()
    try {
      await b.contexte.ouvrirEntretienPourEdition('e3')
      const p = await b.preparer(), r = await b.contexte.supprimerRegleAnonPartout(p.token, true)
      expect(r).toMatchObject({ statut: 'partiel', annotations: 4 })
      expect(b.contexte.sessions.idsTenus()).toEqual(['e3'])
      await expect(b.contexte.ouvrirEntretienPourEdition('e2')).rejects.toThrow('suppression')
      await expect(b.contexte.transactions.executer(() => null)).rejects.toThrow('suppression')
      const original = serveurTexte(b, 'e2')
      const ferme = b.contexte.store.lireEntretien('e2'); expect(ferme.ok).toBe(true)
      await b.contexte.actualiser(); expect(serveurTexte(b, 'e2')).toBe(original)
      await b.contexte.fermerEntretien('e3'); await b.contexte.fermer()
      const relance = await b.ouvrir(); expect(relance.lireSuiviSuppressionAnon()).toMatchObject({ annotations: 4 })
      await rendre()
      const reprise = await relance.preparerRepriseSuppressionAnon(r.operationId)
      expect(await relance.supprimerRegleAnonPartout(reprise.token, true)).toMatchObject({ statut: 'termine', annotations: 8 })
      expect(b.puts.filter((p) => p === 'entretiens/e1.json')).toHaveLength(1)
    } finally { await rendre() }
  })
  if (!natif) test('arrêt avant engagement : seul ce poste peut reprendre les réservations de la même opération', async () => {
    const b = await banc(false)
    const date = new Date(Date.now() - 3_600_000).toISOString()
    const prise = { userId: 'max', machineId: 'poste-suppression', sessionId: `suppression-anon-${randomUUID()}`, acquiredAt: date, refreshedAt: date, ttl: 300 }
    const premier = 'verrous/e1.lock.json', second = 'verrous/e2.lock.json'
    for (const nom of [premier, second, 'verrous/corpus.lock.json']) b.serveur.poser(nom, JSON.stringify(prise))
    const p = await b.preparer()
    expect(p.blocage).toBeUndefined(); expect(p.applicationDisponible).toBe(true)
    expect(b.serveur.reservationDe(premier)).toBe(JSON.stringify(prise))
    expect(b.puts).toEqual([])
    for (const changement of [{ userId: 'olivier' }, { machineId: 'autre' }, { sessionId: `dissociation-${randomUUID()}` }, { nature: 'edition' }]) {
      const autre = JSON.stringify({ ...prise, ...changement })
      b.serveur.poser(second, autre)
      expect((await b.preparer()).blocage?.occupes).toHaveLength(1)
      expect(b.serveur.reservationDe(second)).toBe(autre)
    }
    b.serveur.poser(second, JSON.stringify(prise))
    const frais = await b.preparer()
    expect(await b.contexte.supprimerRegleAnonPartout(frais.token, true)).toMatchObject({ statut: 'termine' })
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json', 'corpus.crp'])
    expect(b.serveur.reservationDe(premier)).toBeUndefined(); expect(b.serveur.reservationDe(second)).toBeUndefined()
  })
  test('reprise : une réservation du corpus abandonnée par ce poste, d’une autre nature, ne bloque pas la suppression', async () => {
    const b = await banc(natif), rendre = b.refuserDeuxiemeEnvoi()
    try {
      const p = await b.preparer(), r = await b.contexte.supprimerRegleAnonPartout(p.token, true)
      expect(r).toMatchObject({ statut: 'partiel' })
      await b.contexte.fermer(); await rendre()
      const ancienne = '2020-01-01T00:00:00.000Z'
      b.serveur.poser('verrous/corpus.lock.json', JSON.stringify({
        userId: 'max', machineId: 'poste-suppression', sessionId: 'session-ancienne', acquiredAt: ancienne, refreshedAt: ancienne, ttl: 300,
      }))
      const relance = await b.ouvrir(), reprise = await relance.preparerRepriseSuppressionAnon(r.operationId)
      expect(await relance.supprimerRegleAnonPartout(reprise.token, true)).toMatchObject({ statut: 'termine' })
    } finally { await rendre() }
  })
  test('serveur aux lectures retardées : la reprise ne bute pas sur sa propre réservation', async () => {
    const b = await banc(natif), rendre = b.refuserDeuxiemeEnvoi()
    try {
      const p = await b.preparer(), r = await b.contexte.supprimerRegleAnonPartout(p.token, true)
      expect(r).toMatchObject({ statut: 'partiel' })
      await rendre()
      // Comme certains serveurs en grappe : après la suppression du verrou du corpus,
      // sa recréation est refusée quelques instants et la lecture montre encore l'ancienne version, suffixée « -gzip ».
      let dernier: { contenu: string; etag: string } | null = null
      let fantome: { contenu: string; etag: string; refus: number; lecture: number } | null = null
      b.pieges.remplacer = async (chemin, init, url) => {
        if (chemin !== 'verrous/corpus.lock.json') return undefined
        const methode = init?.method ?? 'GET', maintenant = Date.now()
        if (fantome && methode === 'PUT' && new Headers(init?.headers).get('If-None-Match') === '*' && maintenant < fantome.refus) {
          return new Response(null, { status: 412 })
        }
        if (fantome && methode === 'GET' && maintenant < fantome.lecture) {
          return new Response(fantome.contenu, { status: 200, headers: { ETag: `"${fantome.etag}-gzip"` } })
        }
        const reponse = await b.serveur.fetch(url, init)
        if (reponse.ok && methode === 'PUT') dernier = { contenu: String(init?.body), etag: (reponse.headers.get('etag') ?? '').replace(/"/g, '') }
        if (reponse.ok && methode === 'DELETE' && dernier) fantome = { ...dernier, refus: maintenant + 2500, lecture: maintenant + 6000 }
        return reponse
      }
      const reprise = await b.contexte.preparerRepriseSuppressionAnon(r.operationId)
      expect(await b.contexte.supprimerRegleAnonPartout(reprise.token, true)).toMatchObject({ statut: 'termine' })
    } finally { await rendre() }
  }, 30_000)
  test('reprise : une réservation du corpus encore tenue ailleurs est nommée dans le refus', async () => {
    const b = await banc(natif), rendre = b.refuserDeuxiemeEnvoi()
    try {
      const p = await b.preparer(), r = await b.contexte.supprimerRegleAnonPartout(p.token, true)
      await b.contexte.fermer(); await rendre()
      const maintenant = new Date().toISOString()
      b.serveur.poser('verrous/corpus.lock.json', JSON.stringify({
        userId: 'olivier', machineId: 'autre', sessionId: 'session-olivier', acquiredAt: maintenant, refreshedAt: maintenant, ttl: 300,
      }))
      const relance = await b.ouvrir()
      const reprise = await relance.preparerRepriseSuppressionAnon(r.operationId)
      const bilan = await relance.supprimerRegleAnonPartout(reprise.token, true)
      expect(bilan).toMatchObject({ statut: 'partiel', regleRetiree: false })
      expect('motif' in bilan && bilan.motif).toContain('en cours de modification par olivier')
    } finally { await rendre() }
  })
  test('une édition locale bloque la suppression avant toute modification et peut publier', async () => {
    const b = await banc(natif)
    const avant = await b.preparer()
    await b.contexte.ouvrirEntretienPourEdition('e2')
    const base = await b.client.getTexte('entretiens/e2.json')
    expect((await b.preparer()).blocage?.occupes).toEqual([{ titre: 'Entretien e2', utilisateur: 'sur ce poste' }])
    await expect(b.contexte.supprimerRegleAnonPartout(avant.token, true)).rejects.toMatchObject({ blocage: { statut: 'bloque' } })
    expect(b.puts).toEqual([])
    expect(b.contexte.lireSuiviSuppressionAnon()).toBeNull()
    const candidat = JSON.parse(base); candidat.meta.titre = 'Note indépendante à conserver'
    writeFileSync(join(b.dirLocal, 'entretiens/e2.json'), JSON.stringify(candidat)); b.contexte.sessions.noterSale('e2')
    expect(await b.contexte.fermerEntretien('e2')).toMatchObject({ fermee: true })
    const nouvelAccord = await b.preparer()
    expect(await b.contexte.supprimerRegleAnonPartout(nouvelAccord.token, true)).toMatchObject({ statut: 'termine' })
    expect(JSON.parse(serveurTexte(b, 'e2')!).meta.titre).toBe(candidat.meta.titre)
  })
  test('Actualiser reconnaît le PUT accepté, sans installer une copie historique ni envoyer à nouveau', async () => {
    const b = await banc(natif); let bloque = false
    b.pieges.apres = async (p, init) => { if (p === 'entretiens/e1.json' && init?.method === 'PUT') { bloque = true; throw new Error('réponse perdue') } }
    b.pieges.avant = async (p, init) => { if (bloque && p === 'entretiens/e1.json' && init?.method === 'GET') throw new Error('lecture perdue') }
    const p = await b.preparer(), r = await b.contexte.supprimerRegleAnonPartout(p.token, true)
    expect(r.statut).toBe('indetermine')
    await expect(b.contexte.actualiser()).rejects.toThrow('lecture perdue')
    bloque = false; b.pieges.apres = async () => {}
    const acquis = serveurTexte(b, 'e1')
    await b.contexte.actualiser()
    expect(b.contexte.lireSuiviSuppressionAnon()).toMatchObject({ annotations: 4, statut: 'partiel' })
    expect(readFileSync(join(b.dirLocal, 'entretiens/e1.json'), 'utf8')).toBe(acquis)
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json'])
    const reprise = await b.contexte.preparerRepriseSuppressionAnon(r.operationId)
    expect(await b.contexte.supprimerRegleAnonPartout(reprise.token, true)).toMatchObject({ statut: 'termine' })
  })
  test('les verrous de suppression ne deviennent jamais des sessions à publier ou abandonner', async () => {
    const b = await banc(natif); let bloque = false
    b.pieges.apres = async (p, init) => { if (p === 'entretiens/e1.json' && init?.method === 'PUT') { bloque = true; throw new Error('réponse perdue') } }
    b.pieges.avant = async (p, init) => { if (bloque && p === 'entretiens/e1.json' && init?.method === 'GET') throw new Error('lecture perdue') }
    const p = await b.preparer(), r = await b.contexte.supprimerRegleAnonPartout(p.token, true)
    bloque = false
    expect(await b.contexte.listerOrphelins()).toEqual([])
    for (const chemin of ['verrous/corpus.lock.json', natif ? 'entretiens/e1.json' : 'verrous/e1.lock.json']) {
      await expect(b.contexte.reprendreOrphelin(chemin)).rejects.toThrow('ne correspond pas')
      await expect(b.contexte.abandonnerOrphelin(chemin)).rejects.toThrow('ne correspond pas')
    }
    await b.contexte.relireSuiviSuppressionAnon(r.operationId)
  })
  test('journal corrompu refusé avant le premier appel réseau au redémarrage', async () => {
    const b = await banc(natif), rendre = b.refuserDeuxiemeEnvoi()
    try {
      const p = await b.preparer(); await b.contexte.supprimerRegleAnonPartout(p.token, true)
      const fichier = join(b.dirLocal, '.suppression-anon-webdav.json'), original = readFileSync(fichier, 'utf8')
      await b.contexte.fermer(); writeFileSync(fichier, '{}'); let appels = 0
      b.pieges.avant = async () => { appels++ }
      await expect(b.ouvrir()).rejects.toThrow('journal de suppression')
      expect(appels).toBe(0); writeFileSync(fichier, original)
    } finally { await rendre() }
  })
  test('réouverture inconnue : aucun tirage ne remplace les candidats ni ne libère les droits persistants', async () => {
    const b = await banc(natif); let bloque = false
    b.pieges.apres = async (p, init) => { if (p === 'entretiens/e1.json' && init?.method === 'PUT') { bloque = true; throw new Error('réponse perdue') } }
    b.pieges.avant = async (p, init) => { if (bloque && p === 'entretiens/e1.json' && init?.method === 'GET') throw new Error('lecture perdue') }
    const p = await b.preparer(), r = await b.contexte.supprimerRegleAnonPartout(p.token, true)
    const miroir = readFileSync(join(b.dirLocal, 'entretiens/e1.json'), 'utf8'), bail = await b.client.getTexteAvecEtag('verrous/corpus.lock.json')
    await b.contexte.fermer(); bloque = false; b.pieges.apres = async () => {}
    const relance = await b.ouvrir()
    expect(relance.lireSuiviSuppressionAnon()).toMatchObject({ statut: 'indetermine', annotations: 0 })
    expect(readFileSync(join(b.dirLocal, 'entretiens/e1.json'), 'utf8')).toBe(miroir)
    await expect(relance.relireSuiviSuppressionAnon(r.operationId)).rejects.toThrow(/réservé|en cours de modification/)
    expect(await b.client.getTexteAvecEtag('verrous/corpus.lock.json')).toEqual(bail)
    await b.contexte.transactions.relireSuiviSuppressionAnon(r.operationId)
    await relance.relireSuiviSuppressionAnon(r.operationId)
    const reprise = await relance.preparerRepriseSuppressionAnon(r.operationId)
    expect((await relance.supprimerRegleAnonPartout(reprise.token, true)).statut).toBe('termine')
    expect(b.puts.filter((p) => p === 'entretiens/e1.json')).toHaveLength(1)
  })
  test('contexte fermé invalide les préparations privées', async () => {
    const b = await banc(natif), p = await b.preparer()
    await b.contexte.fermer()
    await expect(b.contexte.supprimerRegleAnonPartout(p.token, true)).rejects.toThrow('fermé')
    await expect(b.contexte.transactions.supprimerRegleAnonPartout(p.token, true)).rejects.toThrow('expiré')
    expect(b.puts).toEqual([])
  })
  test('miroir final incomplet : réouverture conserve le suivi et Actualiser ne rejoue aucun PUT', async () => {
    const b = await banc(natif), original = b.contexte.miroir.noterEtagPublie.bind(b.contexte.miroir)
    b.contexte.miroir.noterEtagPublie = (p, tag) => {
      if (p === 'corpus.crp' && !JSON.parse(serveurTexte(b, 'e1')!).annotations.some((a: { regle?: string }) => a.regle === "personne")
        && !JSON.parse(b.serveur.contenuDe('corpus.crp')!).suppressionAnon) throw new Error('installation interrompue')
      original(p, tag)
    }
    const p = await b.preparer(), r = await b.contexte.supprimerRegleAnonPartout(p.token, true)
    expect(r).toMatchObject({ statut: 'partiel', regleRetiree: true, miroirIncomplet: true })
    await b.contexte.fermer(); const relance = await b.ouvrir()
    expect(relance.lireSuiviSuppressionAnon()).toMatchObject({ regleRetiree: true, miroirIncomplet: true })
    await expect(relance.preparerRepriseSuppressionAnon(r.operationId)).rejects.toThrow('miroir')
    await relance.actualiser(); expect(relance.lireSuiviSuppressionAnon()).toBeNull()
    expect(b.puts).toEqual(['corpus.crp', 'entretiens/e1.json', 'entretiens/e2.json', 'corpus.crp'])
  })
  test('refus de politique consomme une préparation privée et n’autorise pas de repli local', async () => {
    const b = await banc(natif), p = await b.preparer()
    PORTEES_OUVERTES_WEBDAV.splice(PORTEES_OUVERTES_WEBDAV.indexOf('pseudonymisation-suppression-globale'), 1)
    expect(gesteAutorise('webdav', 'anon.supprimer-partout')).toBe(false)
    expect(b.contexte.suppressionAnonDisponible()).toBe(false)
    await expect(b.contexte.supprimerRegleAnonPartout(p.token, true)).rejects.toThrow('pas disponible')
    PORTEES_OUVERTES_WEBDAV.push('pseudonymisation-suppression-globale')
    await expect(b.contexte.supprimerRegleAnonPartout(p.token, true)).rejects.toThrow('expiré')
    expect(b.puts).toEqual([])
  })
})
function serveurTexte(b: Awaited<ReturnType<typeof banc>>, id: string) { return b.serveur.contenuDe(`entretiens/${id}.json`) }
