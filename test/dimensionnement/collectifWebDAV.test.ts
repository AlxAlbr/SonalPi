import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { preparerContexteNextcloud, type ContexteCorpusDistant } from '../../src/main/distant/contexte'
import { corpusReference } from '../fixtures/corpusReference'
import { ServeurCollectif, type Poste, type Profil } from './serveurCollectif'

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
  await c.noterEntretienOuvert(id)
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
    await contexte.presence.battre()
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
          await contexte.noterEntretienOuvert(null)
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
        assert.deepEqual(resultat.presences?.map(p => p.userId).sort(), [...postes.keys()].filter(p => p !== poste).sort())
        assert.ok(resultat.telecharges.every(p => attendus.includes(p)))
        if (phase === 'stable') {
          assert.deepEqual(resultat.telecharges, [])
          const stable = mesures[`${poste}-stable`]
          assert.equal(stable.lectures + stable.lecturesCatalogue, 0)
          assert.equal(stable.presencesLues, postes.size - 1)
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
