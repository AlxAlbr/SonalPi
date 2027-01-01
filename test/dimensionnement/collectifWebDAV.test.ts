import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { preparerContexteNextcloud, type ContexteCorpusDistant } from '../../src/main/distant/contexte'
import { MiroirWebDAV } from '../../src/main/distant/miroirWebDAV'
import { corpusReference } from '../fixtures/corpusReference'
import { classe, ServeurCollectif, type Poste, type Profil } from './serveurCollectif'

const chemin = (id: string) => `entretiens/${id}.json`
const nom = 'Lou Martin'
const ordinaire = { places: 6, delaiMs: 15, mioParSeconde: 16 }
const limite = { places: 2, delaiMs: 25, mioParSeconde: 8 }

/** Finir les opérations engagées avant de fermer les postes, même si une vérification échoue. */
async function ensemble(actions: Promise<unknown>[]) {
  const resultats = await Promise.allSettled(actions)
  for (const resultat of resultats) if (resultat.status === 'rejected') throw resultat.reason
}

type Geste = 'note-liee' | 'participation' | 'role' | 'decalage' | 'occurrence' | 'variante' | 'independant' | 'recodage' | 'premier-usage'

async function saisir(c: ContexteCorpusDistant, id: string, geste: Geste) {
  const ouverture = await c.ouvrirEntretienPourEdition(id)
  assert.ok(ouverture.ok && ouverture.acces === 'edition')
  const { formatVersion: _format, lastModified: _date, ...saisie } = structuredClone(ouverture.data)
  if (geste === 'role') saisie.participations[1].interviewer = true
  else if (geste === 'variante') {
    const choix = saisie.annotations.find(a => a.regle === 'ville' && a.etat === 'anonymise')
    assert.ok(choix)
    choix.pseudo = 'Ville B'
  } else if (geste === 'occurrence') {
    const exception = id === 'e001'
    const choix = saisie.annotations.find(a => a.regle === 'ville' && (a.etat === 'exception') !== exception)
    assert.ok(choix)
    choix.etat = exception ? 'exception' : 'anonymise'
  } else if (geste === 'note-liee' || geste === 'participation') {
    assert.deepEqual(saisie.notes![0].participationIds, ['voix-1'])
    saisie.notes![0].corps = `Note collective ${id}`
    if (geste === 'participation') {
      const valeurs = saisie.participations[1].valeursLoc
      valeurs.equipe = valeurs.equipe === 'jour' ? 'nuit' : 'jour'
    }
  } else if (geste === 'recodage' || geste === 'premier-usage') {
    const code = geste === 'recodage' ? 'theme4' : 'theme30'
    assert.equal(saisie.annotations.some(a => a.type === 'codage' && a.code === code), geste === 'recodage')
    saisie.annotations.push({ id: `nouveau-${id}`, type: 'codage', code, from: 1, to: 6, auteur: 'Équipe' })
  } else if (id === 'e001' || geste === 'decalage') {
    const doc = saisie.corpsTexte as { content: { content: { text: string }[] }[] }
    if (geste === 'decalage') {
      const ajout = 'Introduction. '
      doc.content[0].content[0].text = ajout + doc.content[0].content[0].text
      for (const plage of saisie.annotations) { plage.from += ajout.length; plage.to += ajout.length }
      for (const ancre of saisie.ancres) if (ancre.pos > 1) ancre.pos += ajout.length
    } else doc.content.at(-1)!.content.at(-1)!.text += ' Fin de la transcription.'
  } else saisie.annotations.find(a => a.type === 'commentaire')!.texte = 'Préciser le contexte.'
  c.exigerEcritureEntretien(id)
  c.store.ecrireEntretien(id, saisie)
  c.sessions.noterSale(id)
  const lecture = c.store.lireEntretien(id)
  assert.ok(lecture.ok)
  return lecture.data
}

type Declencheur = 'sans-ouverture' | 'telechargement' | 'catalogue'

async function simuler(nombre: number, profil: Profil, declencheur: Declencheur, geste: Geste) {
  const independant = geste !== 'role'
  const avecOuverture = declencheur !== 'sans-ouverture'
  const { fichiers, manifeste } = corpusReference(nombre)
  const serveur = new ServeurCollectif(profil, fichiers)
  const racine = mkdtempSync(join(tmpdir(), 'sonal-collectif-'))
  const postes = new Map<Poste, ContexteCorpusDistant>()
  const depart = Promise.withResolvers<void>()
  let termines = 0
  async function ouvrir(poste: Poste) {
    const dirLocal = join(racine, poste)
    mkdirSync(dirLocal)
    const { contexte, inaccessibles } = await preparerContexteNextcloud({ dirLocal, id: 'collectif',
      client: serveur.client(poste), verrouNatif: false,
      identite: () => ({ userId: poste, machineId: `poste-${poste}`, sessionId: `session-${poste}` }),
      suiviOuverture: poste !== 'D' ? undefined : { progression: n => {
        termines = n
        if (n === 5) depart.resolve()
      } },
    })
    postes.set(poste, contexte)
    assert.equal(inaccessibles, undefined)
    return contexte
  }
  try {
    const a = await ouvrir('A'), b = await ouvrir('B'), c = await ouvrir('C'), e = await ouvrir('E')
    const editions = [
      { poste: 'A', contexte: a, id: 'e001', saisie: await saisir(a, 'e001', geste) },
      { poste: 'B', contexte: b, id: 'e003', saisie: await saisir(b, 'e003', geste) },
    ] as const
    const differes = new Map<Poste, string>()
    const progression: Record<string, number> = {}
    const mesures = serveur.mesures
    const ouverture = avecOuverture ? serveur.mesurer('D', 'ouverture', () => ouvrir('D')) : Promise.resolve()
    async function travailler() {
      if (declencheur === 'catalogue') {
        await Promise.race([serveur.catalogueOuverture.promise, ouverture])
        assert.equal(termines, nombre)
        assert.equal(mesures['D-ouverture'].lecturesCatalogue, 2)
        assert.equal(serveur.dav.reservationDe('verrous/corpus.lock.json'), undefined)
      } else if (avecOuverture) {
        await Promise.race([depart.promise, ouverture])
        assert.ok(termines >= 5 && termines < nombre)
      }
      const publications = ensemble(editions.map(({ poste, contexte, id }) => serveur.mesurer(poste, 'publication', async () => {
        try { assert.deepEqual(await contexte.publierEntretien(id), { ok: true }) }
        catch (erreur) {
          const auteur = erreur instanceof Error && /Le corpus est en cours de modification par ([ABD]) /.exec(erreur.message)
          if (!auteur || auteur[1] === poste) throw erreur
          differes.set(poste, auteur[1])
          assert.equal(serveur.dav.contenuDe(chemin(id)), fichiers.get(chemin(id)))
        }
        progression[poste] = termines
      })))
      const correction = async () => {
        const initial = await serveur.mesurer('E', 'apercu', () => e.lireDetailsLocuteursCorrection())
        await publications
        if (declencheur === 'catalogue') await ouverture
        // Le dialogue relit les participations au moment où la personne confirme le nom.
        const details = await serveur.mesurer('E', 'confirmation', () => e.lireDetailsLocuteursCorrection())
        const cibles = (d: typeof initial) => d.inventaire.participations.filter(p => p.locuteurRef === 'temoin')
        assert.deepEqual(cibles(details), cibles(initial))
        assert.deepEqual(cibles(details).map(p => p.entretienId), manifeste.cibles.temoin)
        await serveur.mesurer('E', 'correction', () => e.corrigerLocuteurs({ type: 'renommerGlobal',
          locuteurId: 'temoin', nom, attendu: JSON.stringify(details.inventaire) }))
        assert.equal(e.lireSuiviCorrectionLocuteurs(), null)
        progression.E = termines
      }
      const consulter = async () => {
        const liste = await serveur.mesurer('C', 'locuteurs', async () => c.store.locuteursInventaire())
        assert.deepEqual(liste.indisponibles, [])
        assert.equal(liste.entretiens.length, nombre)
        const apercu = await serveur.mesurer('C', 'themes', () => c.analyserOperationTheme({
          type: 'transfert', source: 'theme1', conserverSource: true, cible: { type: 'existante', id: 'theme3' },
        }))
        assert.deepEqual(apercu.obstacles, [])
        assert.deepEqual(apercu.parEntretien.filter(x => x.aModifier).map(x => x.id), manifeste.cibles.temoin)
        const tiers = await serveur.mesurer('C', 'conflit', () => c.ouvrirEntretienPourEdition('e001'))
        assert.ok(tiers.ok && tiers.acces === 'lecture-seule' && tiers.verrouTenuParAutrui?.userId === 'A')
        assert.throws(() => c.exigerEcritureEntretien('e001'))
        assert.ok((await c.fermerEntretien('e001')).fermee)
        progression.C = termines
      }
      const renouveler = async () => {
        await publications
        await ensemble(editions.map(({ poste, contexte }) => serveur.mesurer(poste, 'renouvellement', () => contexte.sessions.tic())))
      }
      await ensemble([publications, correction(), consulter(), renouveler()])
      assert.ok(differes.size <= 1)
      assert.ok(![...differes.values()].includes('D'))
      await ouverture
      for (const { poste, contexte, id, saisie } of editions) {
        if (independant) {
          const publication = mesures[`${poste}-publication`]
          assert.equal(publication.ecrituresDroits, 0)
          assert.equal(publication.annonces, geste === 'variante' ? 1 : 0)
          assert.equal(publication.lecturesCatalogue, 1)
          assert.equal(publication.lectures, 1)
        } else assert.ok(mesures[`${poste}-publication`].ecrituresDroits > 0)
        assert.ok(mesures[`${poste}-renouvellement`].ecrituresDroits > 0)
        const etat = contexte.sessions.etat(id)
        assert.ok(etat.etat === 'a-nous' && etat.sale === differes.has(poste))
        contexte.exigerEcritureEntretien(id)
        if (differes.has(poste)) {
          // Une actualisation ne doit pas écraser la note refusée. L’auteur redemande ensuite sa publication.
          await serveur.mesurer(poste, 'avantNouvelEssai', () => contexte.actualiser())
          const relu = contexte.store.lireEntretien(id)
          assert.ok(relu.ok)
          assert.deepEqual(relu.data, saisie)
          assert.deepEqual(await serveur.mesurer(poste, 'nouvelEssai', () => contexte.publierEntretien(id)), { ok: true })
        }
        assert.deepEqual(JSON.parse(serveur.dav.contenuDe(chemin(id))!), saisie)
        await serveur.mesurer(poste, 'fermeture', async () => {
          assert.ok((await contexte.fermerEntretien(id)).fermee)
        })
      }
    }
    await ensemble([ouverture, travailler()])
    if (avecOuverture) {
      assert.equal(termines, nombre)
      assert.equal(mesures['D-ouverture'].lectures, nombre)
      assert.equal(mesures['D-ouverture'].ecrituresDroits, 0)
      assert.equal(mesures['D-ouverture'].surcharges, profil.surcharge ? 1 : 0)
    }
    const modifies = [...editions.map(x => x.id), ...manifeste.cibles.temoin]
    const attendus = ['corpus.crp', ...modifies.map(chemin)]
    assert.deepEqual(Object.values(mesures).flatMap(m => m.publications).sort(), [...attendus].sort())
    const catalogue = JSON.parse(serveur.dav.contenuDe('corpus.crp')!)
    assert.equal(catalogue.locuteurs.temoin.nom, nom)
    for (const id of manifeste.cibles.temoin) {
      const attendu = JSON.parse(fichiers.get(chemin(id))!)
      attendu.participations[1].nom = nom
      attendu.lastModified = catalogue.membership[id].lastModified
      assert.deepEqual(JSON.parse(serveur.dav.contenuDe(chemin(id))!), attendu)
    }
    for (const id of ['corpus', ...modifies]) assert.equal(serveur.dav.reservationDe(`verrous/${id}.lock.json`), undefined)
    for (const phase of ['rattrapage', 'stable']) {
      await ensemble([...postes].map(([poste, contexte]) => serveur.mesurer(poste, phase, async () => {
        const resultat = await contexte.actualiser()
        assert.equal(resultat.inaccessibles, undefined)
        assert.ok(resultat.telecharges.every(p => attendus.includes(p)))
        if (phase === 'stable') {
          assert.deepEqual(resultat.telecharges, [])
          const stable = mesures[`${poste}-stable`]
          assert.equal(stable.lectures + stable.lecturesCatalogue, 0)
          assert.equal(stable.requetesPresence, 0)
        }
      })))
      for (const [p, original] of fichiers) {
        const distant = serveur.dav.contenuDe(p)
        if (!attendus.includes(p)) assert.ok(distant === original, p)
        for (const [poste, contexte] of postes) assert.ok(readFileSync(join(contexte.store.repertoire, p), 'utf8') === distant, `${phase} ${poste} ${p}`)
      }
    }
    return { nombre, profil, declencheur, geste, independant, progression, differes: Object.fromEntries(differes),
      simultaneesMax: serveur.maximum, fileMax: serveur.fileMax, mesures }
  } finally {
    try { for (const contexte of postes.values()) await contexte.fermer() }
    finally { rmSync(racine, { recursive: true, force: true }) }
  }
}

// Les postes partent de décisions locales, dont une exception avec choix mémorisé.
async function seanceClasse(verrouNatif: boolean, variante: boolean) {
  const { corpus, entretiens, fichiers } = corpusReference(classe.length)
  const regle = { id: 'localite', entite: ['Valbois'], pseudos: variante ? ['Belleville', 'Montfleury'] : ['Montfleury'] }
  corpus.reglesAnon.localite = regle
  fichiers.set('corpus.crp', JSON.stringify(corpus, null, 2))
  const serveur = new ServeurCollectif(ordinaire, fichiers)
  serveur.dav.variantes.identifierPriseNative = verrouNatif
  serveur.dav.creerDossierRelatif('presence')
  const racine = mkdtempSync(join(tmpdir(), 'sonal-classe-'))
  const postes = new Map<Poste, ContexteCorpusDistant>()
  const bilan: Record<string, unknown> = {}
  const eleves = classe.map((poste, i) => {
    const { id, data } = entretiens[i]
    const doc = data.corpsTexte as { content: { type: string; content: { type: string; text: string }[] }[] }
    const debut = 1 + doc.content.reduce((n, p) => n + p.content[0].text.length + 2, 0)
    doc.content.push({ type: 'paragraph', content: [{ type: 'text', text: 'Valbois et Valbois.' }] })
    const choix = (['anonymise', 'exception'] as const).map((etat, rang) => {
      const from = debut + rang * 11
      return { type: 'anon' as const, id: `decision-${rang}`, auteur: poste, from, to: from + 7, etat, pseudo: 'Montfleury' }
    })
    data.annotations.push(...choix)
    data.definitionsAnonLocales = [{ entite: ['Valbois'], pseudos: ['Montfleury'], etat: 'declaration' }]
    serveur.dav.poser(chemin(id), JSON.stringify(data, null, 2))
    serveur.dav.poser(`presence/${poste}.json`, '{}')
    return { poste, id, choix }
  })
  async function phase(nom: string, action: (eleve: typeof eleves[number]) => Promise<void>) {
    const debut = performance.now()
    await ensemble(eleves.map(e => serveur.mesurer(e.poste, nom, () => action(e))))
    const mesures = classe.map(p => serveur.mesures[`${p}-${nom}`])
    const durees = mesures.map(m => m.ms).sort((a, b) => a - b)
    assert.ok(mesures.every(m => !m.requetesPresence))
    bilan[nom] = { ms: Math.round(performance.now() - debut), mediane: (durees[14] + durees[15]) / 2,
      p95: durees[28], max: durees[29], requetes: mesures.reduce((n, m) => n + m.requetes, 0),
      lecturesVerrous: mesures.reduce((n, m) => n + m.lecturesVerrous, 0),
      octetsEntretiens: mesures.reduce((n, m) => n + m.octetsLus, 0) }
  }
  async function ouvrir({ poste }: typeof eleves[number]) {
    const dirLocal = join(racine, poste)
    mkdirSync(dirLocal, { recursive: true })
    const sessionId = `session-${poste}-${postes.has(poste) ? 'retour' : 'debut'}`
    const { contexte } = await preparerContexteNextcloud({ dirLocal, id: 'classe', client: serveur.client(poste), verrouNatif,
      identite: () => ({ userId: poste, machineId: `poste-${poste}`, sessionId }) })
    postes.set(poste, contexte)
  }
  try {
    await phase('ouverture', ouvrir)
    await phase('edition', async ({ poste, id }) => {
      const ouverture = await postes.get(poste)!.ouvrirEntretienPourEdition(id)
      assert.ok(ouverture.ok && ouverture.acces === 'edition')
    })
    await phase('partage', async ({ poste, id, choix }) => {
      const c = postes.get(poste)!
      assert.deepEqual(await c.transactions.reglePourPartage('Valbois'), regle)
      const lecture = c.store.lireEntretien(id)
      assert.ok(lecture.ok)
      const { formatVersion: _format, lastModified: _date, ...saisie } = lecture.data
      saisie.definitionsAnonLocales = []
      for (const a of saisie.annotations) if (choix.some(ch => ch.id === a.id)) a.regle = regle.id
      c.exigerEcritureEntretien(id)
      c.store.ecrireEntretien(id, saisie)
      c.sessions.noterSale(id)
      assert.deepEqual(await c.publierEntretien(id), { ok: true })
      const m = serveur.mesures[`${poste}-partage`]
      assert.equal(m.annonces, 1)
      assert.equal(m.ecrituresDroits, 0)
      assert.deepEqual(m.publications, [chemin(id)])
    })
    await phase('renouvellement', ({ poste }) => postes.get(poste)!.sessions.tic())
    await phase('fermeture', async ({ poste, id }) => { assert.ok((await postes.get(poste)!.fermerEntretien(id)).fermee) })
    for (const cycle of ['retour', 'stable1', 'stable2', 'stable3']) {
      await phase(cycle, async ({ poste }) => {
        const tirage = await postes.get(poste)!.actualiser()
        assert.deepEqual(tirage.verrous, [])
        assert.ok(!tirage.verrousIndisponibles)
        if (cycle !== 'retour') assert.deepEqual(tirage.telecharges, [])
      })
    }
    for (const { id } of eleves) {
      const publie = serveur.dav.contenuDe(chemin(id))!
      for (const c of postes.values()) assert.equal(readFileSync(join(c.store.repertoire, chemin(id)), 'utf8'), publie)
    }
    await ensemble([...postes.values()].map(c => c.fermer()))
    await phase('reouverture', ouvrir)
    // La fenêtre recherche ensuite les éditions à reprendre avant de montrer le corpus.
    await phase('reprises', async ({ poste }) => {
      assert.deepEqual(await postes.get(poste)!.listerOrphelins(), [])
    })
    for (const phase of ['retour', 'reouverture', 'reprises']) {
      for (const poste of classe) assert.equal(serveur.mesures[`${poste}-${phase}`].lecturesVerrous, 0)
    }
    for (const { poste, id, choix } of eleves) {
      const lecture = postes.get(poste)!.store.lireEntretien(id)
      assert.ok(lecture.ok)
      assert.deepEqual(lecture.data.annotations.slice(-2), choix.map(a => ({ ...a, regle: regle.id })))
    }
    assert.equal(serveur.dav.contenuDe('corpus.crp'), fichiers.get('corpus.crp'))
    const sortie = 'test-results/dimensionnement'
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, `classe-${verrouNatif ? 'natif' : 'cooperatif'}-${variante ? 'variante' : 'identique'}.json`), JSON.stringify(bilan, null, 2))
  } finally {
    try { await ensemble([...postes.values()].map(c => c.fermer())) }
    finally { rmSync(racine, { recursive: true, force: true }) }
  }
}

test.runIf(import.meta.env.MODE === 'dimensionnement-collectif').each([[false, false], [false, true], [true, false], [true, true]])(
  'classe de 30 : natif %s, variante supplémentaire %s', { timeout: 120_000 }, seanceClasse,
)

test.runIf(import.meta.env.MODE === 'dimensionnement-collectif')('classe avec 30 audios déjà à jour', { timeout: 120_000 }, async () => {
  const { entretiens, fichiers } = corpusReference(classe.length)
  const serveur = new ServeurCollectif(ordinaire, fichiers)
  serveur.dav.creerDossierRelatif('audios')
  for (const { id, data } of entretiens) {
    data.meta.audioDistant = { chemin: `audios/${id}.mp3` }
    serveur.dav.poser(chemin(id), JSON.stringify(data))
    serveur.dav.poser(data.meta.audioDistant.chemin, `son-${id}`)
  }
  const racine = mkdtempSync(join(tmpdir(), 'sonal-audios-'))
  try {
    const miroirs = classe.map(poste => new MiroirWebDAV(serveur.client(poste), join(racine, poste)))
    await ensemble(miroirs.map(async miroir => {
      const ouverture = await miroir.tirerCorpus([])
      assert.equal(ouverture.telecharges.filter(c => c.endsWith('.mp3')).length, 0)
      // Préparer des copies complètes pour mesurer le contrôle des versions locales.
      const premier = await miroir.tirer()
      assert.deepEqual(premier.inaccessibles, [])
      assert.equal(premier.telecharges.filter(c => c.endsWith('.mp3')).length, classe.length)
    }))
    const debut = performance.now()
    await ensemble(miroirs.map((miroir, i) => serveur.mesurer(classe[i], 'stable', async () => {
      const stable = await miroir.tirerCorpus([])
      assert.deepEqual(stable.inaccessibles, [])
      assert.deepEqual(stable.telecharges, [])
    })))
    const mesures = Object.values(serveur.mesures)
    const bilan = { ms: Math.round(performance.now() - debut), requetes: mesures.reduce((n, m) => n + m.requetes, 0) }
    mkdirSync('test-results/dimensionnement', { recursive: true })
    writeFileSync('test-results/dimensionnement/classe-audios.json', JSON.stringify(bilan))
    assert.ok(mesures.every(m => m.listes === 3 && m.requetes === m.listes))
  } finally { rmSync(racine, { recursive: true, force: true }) }
})

const scenarios: [string, number, Profil, Declencheur][] = [
  ['temoin', 120, ordinaire, 'sans-ouverture'], ['ordinaire', 120, ordinaire, 'telechargement'],
  ['catalogue', 120, ordinaire, 'catalogue'],
  ['limite-temoin', 120, limite, 'sans-ouverture'], ['limite', 120, limite, 'telechargement'],
  ['limite-429', 120, { ...limite, surcharge: 429 }, 'telechargement'],
  ['limite', 200, limite, 'telechargement'], ['limite-503', 200, { ...limite, surcharge: 503 }, 'telechargement'],
  ['participation', 120, ordinaire, 'telechargement'], ['role', 120, ordinaire, 'telechargement'],
  ['independant', 120, ordinaire, 'telechargement'], ['independant', 200, limite, 'telechargement'],
  ['decalage', 120, ordinaire, 'telechargement'], ['decalage', 200, limite, 'telechargement'],
  ['occurrence', 120, ordinaire, 'telechargement'], ['occurrence', 200, limite, 'telechargement'],
  ['variante', 120, ordinaire, 'telechargement'], ['variante', 200, limite, 'telechargement'],
  ['recodage', 120, ordinaire, 'telechargement'], ['recodage', 200, limite, 'telechargement'],
  ['premier-usage', 120, ordinaire, 'telechargement'], ['premier-usage', 200, limite, 'telechargement'],
]

test.runIf(import.meta.env.MODE === 'dimensionnement-collectif').each(scenarios)(
  'travail collectif WebDAV : %s sur %i entretiens', { timeout: 120_000 }, async (cas, nombre, profil, ouverture) => {
    const geste = cas === 'role' || cas === 'participation' || cas === 'decalage' || cas === 'occurrence' || cas === 'variante' || cas === 'independant'
      || cas === 'recodage' || cas === 'premier-usage' ? cas : 'note-liee'
    const rapport = await simuler(nombre, profil, ouverture, geste)
    assert.deepEqual(rapport.differes, {}, 'Les deux publications doivent aboutir sans deuxième clic.')
    const sortie = 'test-results/dimensionnement'
    mkdirSync(sortie, { recursive: true })
    writeFileSync(join(sortie, `collectif-webdav-${nombre}-${cas}.json`), JSON.stringify(rapport, null, 2))
  },
)
