import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { pluginRemap } from '../../src/renderer/editor/remap'
import { creerReperePassage } from '../../src/shared/entretien/reperesPassages'
import { RenommagesAnon } from '../../src/main/renommagesAnon'
import { ApercusRetraitAliasDistants } from '../../src/main/retraitAliasDistant'
import { preparerContexteNextcloud, type ContexteCorpusDistant } from '../../src/main/distant/contexte'
import type { CorpusFichier, EntretienFichier, PayloadEntretien } from '../../src/shared/format'
import { corpusReference } from '../fixtures/corpusReference'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const chemin = (id: string) => `entretiens/${id}.json`
const reservation = 'verrous/corpus.lock.json'

async function banc(verrouNatif: boolean, initialiser?: (e: EntretienFichier, chemin: string) => void) {
  const serveur = new ServeurWebDAVMemoire({ alice: 'test', bernard: 'test', claire: 'test' })
  serveur.variantes.identifierPriseNative = verrouNatif
  serveur.creerDossierRelatif('verrous')
  const { fichiers } = corpusReference(2)
  for (const [nom, contenu] of fichiers) {
    // Initialiser les repères comme le ferait une première sauvegarde avant de comparer les gestes.
    if (nom.startsWith('entretiens/')) {
      const entretien: EntretienFichier = JSON.parse(contenu)
      entretien.reperesPassages ??= []
      initialiser?.(entretien, nom)
      serveur.poser(nom, JSON.stringify(entretien, null, 2))
    } else serveur.poser(nom, contenu)
  }
  const racine = mkdtempSync(join(tmpdir(), 'sonal-familles-'))
  const contextes: ContexteCorpusDistant[] = []
  onTestFinished(async () => {
    try { for (const contexte of contextes) await contexte.fermer() }
    finally { vi.restoreAllMocks(); rmSync(racine, { recursive: true, force: true }) }
  })
  async function ouvrir(userId: string) {
    const client = userId === 'max' ? serveur.client() : serveur.client({ utilisateur: userId, motDePasse: 'test' })
    const { contexte } = await preparerContexteNextcloud({
      id: userId, client, dirLocal: join(racine, userId), verrouNatif,
      identite: () => ({ userId, machineId: `poste-${userId}`, sessionId: `session-${userId}` }),
    })
    contextes.push(contexte)
    return { contexte, client }
  }
  const alice = await ouvrir('alice'), bernard = await ouvrir('bernard'), tiers = await ouvrir('max')
  const lire = (id: string): EntretienFichier => JSON.parse(serveur.contenuDe(chemin(id))!)
  const catalogue = (): CorpusFichier => JSON.parse(serveur.contenuDe('corpus.crp')!)
  const renommerTheme = (id = 'theme30') => tiers.contexte.executerDefinitions(() => tiers.contexte.store.modifierCategorie(id, { nom: 'Après' }))
  return { serveur, alice, bernard, tiers: tiers.contexte, clientTiers: tiers.client, lire, catalogue, renommerTheme,
    ouvrirEnConsultation: () => ouvrir('claire') }
}

/** Reproduire les déplacements produits par une saisie dans l’éditeur. */
function corriger(e: PayloadEntretien, texte: string, from: number, to = from) {
  const schema = new Schema({ nodes: {
    doc: { content: 'paragraph+' }, paragraph: { content: 'text*', attrs: { loc: { default: null } } }, text: {},
  } })
  const etat = EditorState.create({ doc: schema.nodeFromJSON(e.corpsTexte),
    plugins: [pluginRemap({ annotations: e.annotations, ancres: e.ancres, reperesPassages: e.reperesPassages! })] })
  e.corpsTexte = etat.apply(etat.tr.insertText(texte, from, to)).doc.toJSON()
}

const saisies = {
  note(e, id) {
    const note = e.notes![0]
    note.corps = `Correction ${id}`
    note.modifieLe = new Date().toISOString()
  },
  dissocierNote(e) { e.notes![0].participationIds = [] },
  ajouterNote(e) {
    const note = e.notes![0]
    e.notes = [{ ...note, id: 'nouvelle', participationIds: ['voix-0', 'voix-1'] }, { ...note, rang: 1 }]
  },
  supprimerNote(e) { e.notes = [] },
  changerVoix(e) { e.notes![0].participationIds = ['voix-0'] },
  transcription(e) {
    // Ajouter du texte en fin de document pour ne déplacer aucune annotation.
    const doc = e.corpsTexte as { content: { content: { text: string }[] }[] }
    doc.content.at(-1)!.content.at(-1)!.text += ' Fin de la transcription.'
  },
  correction(e) { corriger(e, 'Introduction. ', 1) },
  alias(e) {
    const lieu = e.annotations.find(a => a.regle === 'bourg')!
    corriger(e, '-V', lieu.from + 4, lieu.from + 5)
  },
  repère(e) { creerReperePassage(e.reperesPassages!, e.annotations[0], () => 'rep-passage') },
  commentaire(e) { e.annotations.find(a => a.type === 'commentaire')!.texte = 'Préciser le contexte.' },
  ancre(e) { e.ancres[1].t += 0.1 },
  brouillon(e) { e.brouillonsAnon = [{ entite: 'Lieu à vérifier' }] },
  codage(e) { e.annotations.find(a => a.type === 'codage')!.code = 'theme30' },
  recodage(e) {
    const code = e.annotations.find(a => a.type === 'codage')!.code
    e.annotations.push({ id: 'nouveau', type: 'codage', code, from: 1, to: 6, auteur: 'Équipe' })
  },
  retraitCodage(e) { e.annotations.splice(e.annotations.findIndex(a => a.type === 'codage'), 1) },
  modalité(e) {
    const valeurs = e.participations[1].valeursLoc
    valeurs.equipe = valeurs.equipe === 'jour' ? 'nuit' : 'jour'
  },
  exception(e) { e.annotations.find(a => a.regle === 'ville' && a.etat === 'anonymise')!.etat = 'exception' },
  réactivation(e) { e.annotations.find(a => a.regle === 'ville' && a.etat === 'exception')!.etat = 'anonymise' },
  enAttente(e) { e.annotations.splice(e.annotations.findIndex(a => a.regle === 'ville' && a.etat === 'exception'), 1) },
  variante(e) { e.annotations.find(a => a.regle === 'ville' && a.etat === 'anonymise')!.pseudo = 'Ville B' },
} satisfies Record<string, (e: PayloadEntretien, id: string) => void>

async function modifier(poste: ContexteCorpusDistant, id: string, geste: keyof typeof saisies) {
  expect(await poste.ouvrirEntretienPourEdition(id)).toMatchObject({ ok: true, acces: 'edition' })
  const lecture = poste.store.lireEntretien(id)
  if (!lecture.ok) throw new Error(lecture.raison)
  const { formatVersion, lastModified, ...payload } = lecture.data
  saisies[geste](payload, id)
  const date = poste.store.ecrireEntretien(id, payload)
  poste.sessions.noterSale(id)
  const saisie = poste.store.lireEntretien(id)
  if (!saisie.ok) throw new Error(saisie.raison)
  expect(saisie.data).toEqual({ formatVersion, lastModified: date, ...payload })
  return saisie.data
}

function memoriserVariante(e: EntretienFichier, nom: string) {
  if (nom !== chemin('e002')) return
  const exception = e.annotations.find(a => a.regle === 'ville' && a.etat === 'exception')!
  exception.pseudo = 'Ville B'
}

function remplacerSaisie(poste: ContexteCorpusDistant, id: string, version: EntretienFichier) {
  const { formatVersion: _format, lastModified: _date, ...payload } = version
  poste.store.ecrireEntretien(id, payload)
  poste.sessions.noterSale(id)
}

for (const natif of [false, true]) describe(`trois postes Nextcloud : ${natif ? 'natif' : 'coopératif'}`, () => {
  test.each(['note', 'codage'] as const)('%s : deux éditions ouvertes permettent de renommer le thème mais empêchent sa suppression', async geste => {
    const { alice, bernard, tiers, catalogue, lire, renommerTheme, serveur } = await banc(natif)
    await modifier(alice.contexte, 'e001', geste)
    await modifier(bernard.contexte, 'e002', geste)
    await renommerTheme()
    expect(catalogue().codebook.theme30.nom).toBe('Après')
    const supprimer = () => tiers.executerSuppressionDefinitions(() => tiers.store.supprimerCategorie('theme30'))
    await expect(supprimer()).rejects.toThrow(/ouvert/)
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    for (const [poste, id] of [[alice, 'e001'], [bernard, 'e002']] as const) {
      expect(await poste.contexte.fermerEntretien(id)).toMatchObject({ fermee: true })
      if (geste === 'note') expect(lire(id).notes![0].corps).toBe(`Correction ${id}`)
      else expect(lire(id).annotations.some(a => a.code === 'theme30')).toBe(true)
    }
    const resultat = await supprimer()
    if (geste === 'note') {
      expect(resultat.ok).toBe(true)
      expect(catalogue().codebook.theme30).toBeUndefined()
    } else {
      expect(resultat).toMatchObject({ ok: false, usages: 2 })
      expect(catalogue().codebook.theme30.nom).toBe('Après')
    }
  })

  test.each(Object.keys(saisies) as (keyof typeof saisies)[])('%s : vérifier si le renommage d’un autre thème peut finir avant la publication', async geste => {
    const independante = ['note', 'dissocierNote', 'ajouterNote', 'supprimerNote', 'changerVoix', 'modalité',
      'correction', 'transcription', 'commentaire', 'ancre', 'brouillon', 'codage', 'recodage', 'retraitCodage',
      'exception', 'réactivation', 'enAttente', 'variante'].includes(geste)
    const { alice, serveur, renommerTheme, lire, catalogue } = await banc(natif, e => {
      if (geste === 'correction') saisies.repère(e)
    })
    const avant = lire('e001')
    const envoyer = alice.client.putTexte.bind(alice.client)
    const envois = vi.spyOn(alice.client, 'putTexte')
    const candidat = await modifier(alice.contexte, 'e001', geste)
    expect(candidat).not.toEqual({ ...avant, lastModified: candidat.lastModified })
    if (geste === 'correction') {
      const decalage = 'Introduction. '.length
      expect(candidat.reperesPassages![0].from).toBe(avant.reperesPassages![0].from + decalage)
      expect(candidat.annotations[0].from).toBe(avant.annotations[0].from + decalage)
      expect(candidat.ancres[1].pos).toBe(avant.ancres[1].pos + decalage)
    }
    expect(envois.mock.calls.some(([nom]) => nom === reservation || nom === 'corpus.crp' || nom === chemin('e001'))).toBe(false)
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    expect(lire('e001')).toEqual(avant)
    const arrivee = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    envois.mockImplementation(async (nom, contenu, conditions) => {
      if (nom === chemin('e001')) { arrivee.resolve(); await suite.promise }
      return envoyer(nom, contenu, conditions)
    })
    const publication = alice.contexte.publierEntretien('e001')
    try {
      await Promise.race([arrivee.promise, publication.then(() => { throw new Error('Envoi non observé.') })])
      if (independante) {
        expect(serveur.reservationDe(reservation)).toBeUndefined()
        await renommerTheme('theme3')
        expect(catalogue().codebook.theme3.nom).toBe('Après')
        expect(lire('e001')).toEqual(avant)
      } else {
        expect(serveur.reservationDe(reservation)).toBeDefined()
        await expect(renommerTheme('theme3')).rejects.toThrow(/en cours de modification/)
        expect(catalogue().codebook.theme3.nom).toBe('Thème 3')
      }
    } finally { suite.resolve(); await publication }
    expect(lire('e001')).toEqual(candidat)
    expect(envois.mock.calls.filter(([nom]) => nom === chemin('e001'))).toHaveLength(1)
    expect(envois.mock.calls.some(([nom]) => nom === 'corpus.crp')).toBe(false)
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    if (!independante) await renommerTheme('theme3')
    expect(catalogue().codebook.theme3.nom).toBe('Après')
  })

  const paires: [keyof typeof saisies, keyof typeof saisies][] = [
    ['note', 'note'], ['ajouterNote', 'supprimerNote'], ['changerVoix', 'dissocierNote'], ['modalité', 'modalité'],
    ['correction', 'correction'], ['transcription', 'commentaire'], ['ancre', 'brouillon'], ['recodage', 'recodage'], ['codage', 'codage'],
    ['exception', 'réactivation'], ['enAttente', 'exception'], ['variante', 'variante'],
  ]
  test.each(paires)(
    '%s suspendu : %s, ouverture du corpus et changement de thème terminés avant la première publication', async (premier, second) => {
      const { alice, bernard, serveur, tiers, lire, catalogue, ouvrirEnConsultation } = await banc(natif, e => {
        if (premier === 'recodage') e.annotations.find(a => a.type === 'codage')!.code = 'theme3'
        if (premier === 'correction') saisies.repère(e)
      })
      const theme = premier === 'codage' ? 'theme30' : 'theme3'
      const avant = lire('e001')
      const a = await modifier(alice.contexte, 'e001', premier)
      const b = await modifier(bernard.contexte, 'e002', second)
      if (premier === 'note') {
        expect(a.notes![0].participationIds).toEqual(['voix-1'])
        expect(b.notes![0].participationIds).toEqual(['voix-1'])
      }
      const envoyer = alice.client.putTexte.bind(alice.client)
      const arrivee = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
      const envoisA = vi.spyOn(alice.client, 'putTexte').mockImplementation(async (nom, contenu, conditions) => {
        if (nom === chemin('e001')) { arrivee.resolve(); await suite.promise }
        return envoyer(nom, contenu, conditions)
      })
      const envoisB = vi.spyOn(bernard.client, 'putTexte')
      const publication = alice.contexte.publierEntretien('e001')
      try {
        await Promise.race([arrivee.promise, publication.then(() => { throw new Error('Envoi non observé.') })])
        expect(serveur.reservationDe(reservation)).toBeUndefined()
        const [publicationB, claire] = await Promise.all([bernard.contexte.publierEntretien('e002'), ouvrirEnConsultation()])
        expect(publicationB).toEqual({ ok: true })
        expect(lire('e002')).toEqual(b)
        expect(claire.contexte.store.lireEntretien('e001')).toMatchObject({ ok: true, data: avant })
        expect(serveur.contenuDe(reservation)).toBeUndefined()
        await tiers.executerDefinitions(() => tiers.store.modifierCategorie(theme, { couleur: '#1256ab' }))
        expect(catalogue().codebook[theme].couleur).toBe('#1256ab')
        if (premier === 'codage') {
          await expect(tiers.executerSuppressionDefinitions(() => tiers.store.supprimerCategorie(theme))).rejects.toThrow(/ouvert/)
        }
        expect(lire('e001')).toEqual(avant)
        const plusRecente = structuredClone(a)
        plusRecente.annotations.find(c => c.type === 'commentaire')!.texte = 'Saisie suivante'
        remplacerSaisie(alice.contexte, 'e001', plusRecente)
      } finally { suite.resolve(); await publication }
      expect(lire('e001')).toEqual(a)
      expect(alice.contexte.sessions.etat('e001')).toMatchObject({ sale: true })
      for (const [envois, geste, id] of [[envoisA, premier, 'e001'], [envoisB, second, 'e002']] as const) {
        const noms = envois.mock.calls.map(([nom]) => nom)
        if (geste === 'variante') {
          expect(noms).toEqual([expect.stringMatching(/^verrous\/usage-regle-/), chemin(id)])
          expect(serveur.contenuDe(noms[0])).toBeUndefined()
        } else expect(noms).toEqual([chemin(id)])
      }
      expect(await alice.contexte.fermerEntretien('e001')).toEqual({ fermee: true })
      expect(lire('e001').annotations.some(c => c.texte === 'Saisie suivante')).toBe(true)
      expect(catalogue().codebook[theme].couleur).toBe('#1256ab')
    })

  test('première note dans une catégorie : renommage possible pendant l’envoi, suppression impossible', async () => {
    const { alice, tiers, catalogue, lire, serveur } = await banc(natif)
    const { id } = await tiers.executerDefinitions(() => tiers.store.ajouterCategorieNote('Analyse', '#123456'))
    const supprimer = () => tiers.executerSuppressionDefinitions(() => tiers.store.supprimerCategorieNote(id))
    const saisie = await modifier(alice.contexte, 'e001', 'ajouterNote')
    saisie.notes![0].categorieId = id
    remplacerSaisie(alice.contexte, 'e001', saisie)
    const envoyer = alice.client.putTexte.bind(alice.client)
    const envois = vi.spyOn(alice.client, 'putTexte').mockImplementationOnce(async (nom, ...args) => {
      expect(nom).toBe(chemin('e001'))
      expect(serveur.reservationDe(reservation)).toBeUndefined()
      await tiers.executerDefinitions(() => tiers.store.renommerCategorieNote(id, 'Analyse collective'))
      await expect(supprimer()).rejects.toThrow(/ouvert/)
      return envoyer(nom, ...args)
    })
    expect(await alice.contexte.publierEntretien('e001')).toEqual({ ok: true })
    expect(envois).toHaveBeenCalledTimes(1)
    expect(lire('e001').notes).toEqual(saisie.notes)
    expect(await alice.contexte.fermerEntretien('e001')).toEqual({ fermee: true })
    expect(await supprimer()).toMatchObject({ ok: false, usages: 1 })
    expect(catalogue().categoriesNote).toContainEqual(expect.objectContaining({ id, nom: 'Analyse collective' }))
  })

  test.each(['entretien', 'participation'] as const)('valeur de %s : renommer la variable reste possible mais pas changer sa portée', async portee => {
    const { alice, tiers, catalogue, lire, serveur } = await banc(natif)
    const autrePortee = portee === 'entretien' ? 'participation' : 'entretien'
    const valeurs = (e: EntretienFichier) => portee === 'entretien' ? e.meta.valeursGen : e.participations[1].valeursLoc
    const { id } = await tiers.executerDefinitions(() => tiers.store.ajouterVariable('Horaire', portee))
    await tiers.executerDefinitions(() => tiers.store.ajouterModalite(id, 'Jour'))
    const modalite = catalogue().variables[id].modalites[0].id
    const saisie = await modifier(alice.contexte, 'e001', 'codage')
    valeurs(saisie)[id] = modalite
    remplacerSaisie(alice.contexte, 'e001', saisie)
    const envoyer = alice.client.putTexte.bind(alice.client)
    const envois = vi.spyOn(alice.client, 'putTexte').mockImplementationOnce(async (nom, ...args) => {
      expect(nom).toBe(chemin('e001'))
      expect(serveur.reservationDe(reservation)).toBeUndefined()
      await tiers.executerDefinitions(() => tiers.store.modifierVariable(id, { lib: 'Période' }))
      await expect(tiers.executerDefinitions(() => tiers.store.modifierVariable(id, { portee: autrePortee }))).rejects.toThrow(/portée/)
      await expect(tiers.executerSuppressionDefinitions(() => tiers.store.supprimerModalite(id, modalite))).rejects.toThrow(/ouvert/)
      return envoyer(nom, ...args)
    })
    expect(await alice.contexte.publierEntretien('e001')).toEqual({ ok: true })
    expect(envois).toHaveBeenCalledTimes(1)
    expect(catalogue().variables[id]).toMatchObject({ lib: 'Période', portee })
    expect(valeurs(lire('e001'))[id]).toBe(modalite)
  })

  test('après retrait du dernier usage, réintroduire ce thème suit le parcours du premier usage', async () => {
    const { alice, tiers, lire, serveur } = await banc(natif, (e, nom) => {
      if (nom === chemin('e001')) e.annotations.find(a => a.type === 'codage')!.code = 'theme30'
    })
    const avant = lire('e001')
    const retrait = await modifier(alice.contexte, 'e001', 'retraitCodage')
    const envois = vi.spyOn(alice.client, 'putTexte')
    expect(await alice.contexte.publierEntretien('e001')).toEqual({ ok: true })
    expect(envois.mock.calls.map(([nom]) => nom)).toEqual([chemin('e001')])
    expect(lire('e001')).toEqual(retrait)
    const supprimer = () => tiers.executerSuppressionDefinitions(() => tiers.store.supprimerCategorie('theme30'))
    await expect(supprimer()).rejects.toThrow(/ouvert/)
    remplacerSaisie(alice.contexte, 'e001', avant)
    expect(await alice.contexte.publierEntretien('e001')).toEqual({ ok: true })
    expect(envois.mock.calls.filter(([nom]) => nom === reservation)).toHaveLength(0)
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    expect(await alice.contexte.fermerEntretien('e001')).toEqual({ fermee: true })
    expect(await supprimer()).toMatchObject({ ok: false, usages: 1 })
  })

  test('un thème historiquement absent ne peut pas être copié sur un nouveau passage', async () => {
    const { alice, lire } = await banc(natif, e => { e.annotations.find(a => a.type === 'codage')!.code = 'absent' })
    const avant = lire('e001')
    const copie = await modifier(alice.contexte, 'e001', 'recodage')
    const envois = vi.spyOn(alice.client, 'putTexte')
    try {
      await expect(alice.contexte.publierEntretien('e001')).rejects.toThrow(/thème supprimé/)
      expect(envois).not.toHaveBeenCalled()
      expect(lire('e001')).toEqual(avant)
      expect(alice.contexte.store.lireEntretien('e001')).toMatchObject({ ok: true, data: copie })
    } finally { remplacerSaisie(alice.contexte, 'e001', avant) }
  })

  if (natif) test.each(['sans identité', 'sans changement de version'] as const)(
    'le premier codage conserve la réservation commune si la prise est %s', async motif => {
      const { alice, serveur } = await banc(true)
      serveur.variantes.identifierPriseNative = motif !== 'sans identité'
      if (motif === 'sans changement de version') {
        vi.spyOn(alice.client, 'verrouiller').mockImplementationOnce(async nom => {
          serveur.poserVerrouDirect(nom, 'alice')
          return (await alice.client.etatVerrouNatif(nom, true))!.empreintePrise!
        })
      }
      await modifier(alice.contexte, 'e001', 'codage')
      const envois = vi.spyOn(alice.client, 'putTexte')
      expect(await alice.contexte.publierEntretien('e001')).toEqual({ ok: true })
      expect(envois.mock.calls.map(([p]) => p)).toEqual([reservation, chemin('e001'), reservation])
    })

  if (natif) test('une reprise entre la vérification du droit et la lecture ne fournit pas une nouvelle base d’envoi', async () => {
    const { alice, serveur } = await banc(true)
    const id = 'e001', nom = chemin(id)
    const saisie = await modifier(alice.contexte, id, 'codage')
    const lire = alice.client.getTexteAvecEtag.bind(alice.client)
    let remplacer = true
    vi.spyOn(alice.client, 'getTexteAvecEtag').mockImplementation(async (p, ...args) => {
      if (p === nom && remplacer) {
        remplacer = false
        await alice.client.deverrouiller(nom)
        await alice.client.verrouiller(nom)
      }
      return lire(p, ...args)
    })
    const envois = vi.spyOn(alice.client, 'putTexte')
    await expect(alice.contexte.publierEntretien(id)).rejects.toThrow(/changé en ligne/)
    expect(envois).not.toHaveBeenCalled()
    await alice.contexte.sessions.tic()
    expect(alice.contexte.sessions.lireDivergence(alice.contexte.sessions.listerDivergences()[0].chemin)).toEqual(saisie)
    expect(serveur.verrouNatifDe(nom)).toMatchObject({ utilisateur: 'alice' })
  })

  if (natif) test.each(['fermeture', 'battement', 'commentaire', 'codage', 'variante'] as const)(
    'nouvelle prise native du même compte, sans changement de contenu : %s', async geste => {
      const { alice, serveur, lire } = await banc(true)
      const id = 'e001', nom = chemin(id), avant = lire(id)
      const saisie = geste === 'fermeture' ? null : await modifier(alice.contexte, id, geste === 'battement' ? 'commentaire' : geste)
      if (!saisie) expect(await alice.contexte.ouvrirEntretienPourEdition(id)).toMatchObject({ ok: true, acces: 'edition' })
      await alice.contexte.sessions.tic()
      expect(alice.contexte.sessions.etat(id).etat).toBe('a-nous')
      serveur.poserVerrouDirect(nom, 'alice')
      const liberer = vi.spyOn(alice.client, 'deverrouiller'), renouveler = vi.spyOn(alice.client, 'verrouiller')
      const publier = vi.spyOn(alice.client, 'putTexte')
      if (geste === 'battement') await alice.contexte.sessions.tic()
      if (geste !== 'fermeture' && geste !== 'battement') {
        const resultat = await alice.contexte.publierEntretien(id).catch(() => ({ ok: false }))
        expect(resultat.ok).toBe(false)
      }
      if (saisie) {
        expect(alice.contexte.sessions.etat(id).etat).toBe('degrade')
        const [copie] = alice.contexte.sessions.listerDivergences()
        expect(alice.contexte.sessions.lireDivergence(copie.chemin)).toEqual(saisie)
      }
      expect(await alice.contexte.fermerEntretien(id)).toEqual({ fermee: true })
      expect(lire(id)).toEqual(avant)
      expect(serveur.verrouNatifDe(nom)).toMatchObject({ utilisateur: 'alice' })
      expect(publier.mock.calls.some(([p]) => p === nom)).toBe(false)
      expect(liberer).not.toHaveBeenCalled()
      expect(renouveler).not.toHaveBeenCalled()
    })

  if (natif) test('expiration pendant le premier codage : la suppression seule invalide l’ancien envoi', async () => {
    const { alice, serveur, tiers, lire, catalogue } = await banc(true)
    const id = 'e001', nom = chemin(id), avant = lire(id)
    const saisie = await modifier(alice.contexte, id, 'codage')
    const envoyer = alice.client.putTexte.bind(alice.client)
    const envois = vi.spyOn(alice.client, 'putTexte').mockImplementationOnce(async (p, ...args) => {
      expect(p).toBe(nom)
      // Expiration sans changement de version et sans réouverture par un autre auteur.
      serveur.oterVerrouDirect(nom)
      const resultat = await tiers.executerSuppressionDefinitions(() => tiers.store.supprimerCategorie('theme30'))
      expect(resultat.ok).toBe(true)
      return envoyer(p, ...args)
    })
    expect(await alice.contexte.publierEntretien(id)).toMatchObject({ ok: false })
    await alice.contexte.sessions.tic()
    expect(envois).toHaveBeenCalledTimes(1)
    expect(lire(id)).toEqual(avant)
    expect(catalogue().codebook.theme30).toBeUndefined()
    expect(alice.contexte.sessions.lireDivergence(alice.contexte.sessions.listerDivergences()[0].chemin)).toEqual(saisie)
  })

  test('un refus sur une nouvelle version identique ne réautorise pas le codage de l’ancien poste', async () => {
    const { alice, serveur, lire } = await banc(natif)
    const id = 'e001', nom = chemin(id), avant = lire(id)
    const saisie = await modifier(alice.contexte, id, 'recodage')
    const envoyer = alice.client.putTexte.bind(alice.client)
    const envois = vi.spyOn(alice.client, 'putTexte').mockImplementationOnce(async (fichier, ...args) => {
      expect(fichier).toBe(nom)
      serveur.poser(nom, serveur.contenuDe(nom)!)
      if (natif) serveur.oterVerrouDirect(nom)
      else {
        const droit = 'verrous/e001.lock.json'
        serveur.poser(droit, JSON.stringify({ ...JSON.parse(serveur.contenuDe(droit)!), machineId: 'poste-reprise' }))
      }
      return envoyer(fichier, ...args)
    })
    expect(await alice.contexte.publierEntretien(id)).toMatchObject({ ok: false })
    expect(envois).toHaveBeenCalledTimes(1)
    expect(lire(id)).toEqual(avant)
    expect(alice.contexte.transactions.lirePublicationEntretien()).toBeNull()
    expect(alice.contexte.sessions.etat(id)).toMatchObject({ sale: true })
    await expect(alice.contexte.publierEntretien(id)).rejects.toThrow(/droit de modifier/)
    const [copie] = alice.contexte.sessions.listerDivergences()
    expect(alice.contexte.sessions.lireDivergence(copie.chemin)).toEqual(saisie)
    expect(envois).toHaveBeenCalledTimes(1)
  })

  test.each(['droit', 'même version', 'hors corpus'] as const)('correction indépendante refusée avant envoi : %s', async motif => {
    const { alice, serveur, lire, catalogue } = await banc(natif, e => { e.annotations = e.annotations.filter(a => a.type !== 'anon') })
    const id = 'e001', nom = chemin(id)
    serveur.variantes.etagParSeconde = true
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const contenu = serveur.contenuDe(nom)!
      serveur.poser(nom, contenu)
      const saisie = await modifier(alice.contexte, id, 'commentaire')
      const corpus = catalogue()
      if (motif === 'droit') {
        if (natif) serveur.poserVerrouDirect(nom, 'bernard')
        else serveur.poser('verrous/e001.lock.json', JSON.stringify({ ...JSON.parse(serveur.contenuDe('verrous/e001.lock.json')!), userId: 'bernard' }))
      } else if (motif === 'même version') {
        const etag = serveur.etagDe(nom)
        const autre = contenu.replace('À comparer', 'À discuter')
        expect(autre === contenu).toBe(false)
        serveur.poser(nom, autre)
        expect(serveur.etagDe(nom)).toBe(etag)
      } else {
        const actuel = catalogue()
        delete actuel.membership[id]
        serveur.poser('corpus.crp', JSON.stringify(actuel))
      }
      const envois = vi.spyOn(alice.client, 'putTexte')
      const motifAttendu = { droit: /droit de modifier/, 'même version': /changé en ligne/, 'hors corpus': /ne fait plus partie/ }
      await expect(alice.contexte.publierEntretien(id)).rejects.toThrow(motifAttendu[motif])
      expect(envois).not.toHaveBeenCalled()
      expect(alice.contexte.transactions.lirePublicationEntretien()).toBeNull()
      if (motif === 'droit') {
        const [copie] = alice.contexte.sessions.listerDivergences()
        expect(alice.contexte.sessions.lireDivergence(copie.chemin)).toEqual(saisie)
      } else {
        expect(alice.contexte.sessions.etat(id)).toMatchObject({ sale: true })
        if (motif === 'même version') await alice.contexte.prendreVersionServeur(id)
        else serveur.poser('corpus.crp', JSON.stringify(corpus))
      }
      expect(lire(id)).not.toEqual(saisie)
    } finally { vi.useRealTimers() }
  })

  test('une cible publiée et fermée pendant la lecture du renommage est revérifiée avant tout envoi', async () => {
    const { alice, tiers, clientTiers, lire, catalogue } = await banc(natif)
    const saisie = await modifier(alice.contexte, 'e002', 'commentaire')
    const { inventaire } = await tiers.lireDetailsLocuteursCorrection()
    const renommer = () => tiers.corrigerLocuteurs({ type: 'renommerGlobal', locuteurId: 'temoin', nom: 'Louise', attendu: JSON.stringify(inventaire) })
    // Sans preuve de version exploitable, le bilan télécharge directement les sources.
    vi.spyOn(clientTiers, 'propfind').mockRejectedValueOnce(new Error('Liste indisponible'))
    const lireSource = clientTiers.getTexteAvecEtag.bind(clientTiers)
    let fermeture = false
    vi.spyOn(clientTiers, 'getTexteAvecEtag').mockImplementation(async (...args) => {
      const resultat = await lireSource(...args)
      if (!fermeture && args[0] === chemin('e002')) {
        fermeture = true
        expect(await alice.contexte.fermerEntretien('e002')).toEqual({ fermee: true })
      }
      return resultat
    })
    const envois = vi.spyOn(clientTiers, 'putTexte')
    await expect(renommer()).rejects.toThrow(/a changé/)
    expect(fermeture).toBe(true)
    expect(envois.mock.calls.filter(([nom]) => nom === 'corpus.crp' || nom.startsWith('entretiens/'))).toEqual([])
    expect(tiers.lireSuiviCorrectionLocuteurs()).toBeNull()
    expect(lire('e002')).toEqual(saisie)
    expect(catalogue().locuteurs.temoin.nom).toBe('Lou')
    await renommer()
    expect(catalogue().locuteurs.temoin.nom).toBe('Louise')
    expect(lire('e002').annotations).toEqual(saisie.annotations)
  })

  test('renommer un locuteur exige sa cible libre, pas la fermeture des autres entretiens', async () => {
    const { alice, bernard, tiers, lire, catalogue, serveur } = await banc(natif)
    await modifier(alice.contexte, 'e002', 'note')
    await modifier(bernard.contexte, 'e001', 'note')
    const renommer = async () => {
      const { inventaire } = await tiers.lireDetailsLocuteursCorrection()
      return tiers.corrigerLocuteurs({ type: 'renommerGlobal', locuteurId: 'temoin', nom: 'Louise', attendu: JSON.stringify(inventaire) })
    }
    await expect(renommer()).rejects.toThrow(/en cours de modification/)
    expect(catalogue().locuteurs.temoin.nom).toBe('Lou')
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    expect(await alice.contexte.fermerEntretien('e002')).toMatchObject({ fermee: true })
    const avant = serveur.contenuDe(chemin('e001'))
    await renommer()
    expect(serveur.contenuDe(chemin('e001')) === avant).toBe(true)
    expect(catalogue().locuteurs.temoin.nom).toBe('Louise')
    expect(lire('e002').participations[1].nom).toBe('Louise')
    expect(lire('e002').notes![0].corps).toBe('Correction e002')
    expect(bernard.contexte.sessions.etat('e001')).toMatchObject({ etat: 'a-nous', sale: true })
    expect(await bernard.contexte.publierEntretien('e001')).toEqual({ ok: true })
    expect(lire('e001').notes![0].corps).toBe('Correction e001')
    expect(catalogue().locuteurs.temoin.nom).toBe('Louise')
  })

  test('renommage progressif : une correction peut déplacer les anciens choix, mais pas en réactiver un', async () => {
    const { alice, tiers, lire, catalogue, serveur } = await banc(natif)
    const avant = lire('e001')
    const texte = await modifier(alice.contexte, 'e001', 'correction')
    const choix = structuredClone(texte)
    choix.annotations.find(a => a.regle === 'ville' && a.etat === 'exception')!.etat = 'anonymise'
    remplacerSaisie(alice.contexte, 'e001', choix)
    const cache = new RenommagesAnon({ store: () => tiers.store, local: () => false })
    const demande = { regleId: 'ville', ancienPseudo: 'Ville A', nouveauPseudo: 'Ville C' }
    const p = cache.preparerWebDAV(demande, await tiers.instantaneRenommageAnon(), tiers.renommageAnonDisponible(), tiers)
    expect(p.entretiensModifies).toBe(2)
    const appliquer = (token: string) => tiers.renommerVarianteAnon(cache.consommerWebDAV(token, true, tiers))
    const bilan = await appliquer(p.token)
    expect(bilan).toMatchObject({ statut: 'partiel', entretiens: 1, differes: [{ id: 'e001' }] })
    expect(catalogue().reglesAnon.ville.pseudos).toEqual(['Ville C', 'Ville B'])
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    const acquis = lire('e002')
    expect(acquis.annotations.some(a => a.pseudo === 'Ville C')).toBe(true)
    try {
      await expect(alice.contexte.publierEntretien('e001')).rejects.toThrow(/n’est plus déclarée/)
      expect(lire('e001')).toEqual(avant)
      expect(alice.contexte.sessions.etat('e001')).toMatchObject({ etat: 'a-nous', sale: true })
    } finally { remplacerSaisie(alice.contexte, 'e001', texte) }
    expect(await alice.contexte.fermerEntretien('e001')).toMatchObject({ fermee: true })
    expect(lire('e001').annotations).toEqual(texte.annotations)
    const reprise = await tiers.preparerRepriseRenommageAnon(bilan.operationId!)
    const frais = cache.preparerWebDAV(demande, reprise.instantane, true, tiers, reprise)
    expect(frais.entretiensModifies).toBe(1)
    expect(await appliquer(frais.token)).toMatchObject({ statut: 'termine', entretiens: 2 })
    expect(lire('e002')).toEqual(acquis)
    expect(lire('e001').corpsTexte).toEqual(texte.corpsTexte)
    expect(lire('e001').annotations).toEqual(texte.annotations.map(a =>
      a.regle === 'ville' && a.pseudo === 'Ville A' && a.etat !== 'exception' ? { ...a, pseudo: 'Ville C' } : a))
  })

  test('envoi incertain : conserver l’annonce jusqu’au changement de version et ne pas rejouer', async () => {
    const { alice, tiers, clientTiers, catalogue, lire, serveur } = await banc(natif, memoriserVariante)
    const demande = { regleAvant: catalogue().reglesAnon.ville, pseudoRetire: 'Ville B', pseudoConserve: 'Ville A' }
    const preparer = () => tiers.preparerRetraitVarianteAnon(demande)
    const p = await preparer()
    const saisie = await modifier(alice.contexte, 'e001', 'variante')
    const envoyer = alice.client.putTexte.bind(alice.client)
    let transmettre!: () => Promise<unknown>
    const envois = vi.spyOn(alice.client, 'putTexte').mockImplementation(async (...args) => {
      if (args[0] !== chemin('e001')) return envoyer(...args)
      transmettre = () => envoyer(...args)
      throw new TypeError('Envoi interrompu')
    })
    await expect(alice.contexte.publierEntretien('e001')).rejects.toThrow('Envoi interrompu')
    const annonces = async () => (await clientTiers.propfind('verrous')).filter(f => f.chemin.startsWith('usage-regle-'))
    expect(await annonces()).toHaveLength(1)
    await expect(alice.contexte.actualiser()).rejects.toThrow(/reste à vérifier/)
    await expect(tiers.retirerVarianteAnon(p.token, true)).rejects.toThrow(/en train d’utiliser cette règle/)
    expect(await annonces()).toHaveLength(1)
    const autre = await preparer()
    await transmettre()
    await expect(tiers.retirerVarianteAnon(autre.token, true)).rejects.toThrow(/nouveaux usages/)
    expect(await annonces()).toEqual([])
    await alice.contexte.actualiser()
    expect(envois.mock.calls.filter(([nom]) => nom === chemin('e001'))).toHaveLength(1)
    expect(lire('e001')).toEqual(saisie)
    expect(serveur.reservationDe(reservation)).toBeUndefined()
  })

  test('une suppression sans usage accepte un premier choix sur une autre règle pendant le dernier envoi', async () => {
    const { alice, tiers, catalogue, clientTiers, lire } = await banc(natif, e => {
      e.annotations = e.annotations.filter(a => a.regle !== 'bourg')
    })
    const choix = await modifier(alice.contexte, 'e001', 'variante')
    const envoyer = clientTiers.putTexte.bind(clientTiers)
    vi.spyOn(clientTiers, 'putTexte').mockImplementation(async (...args) => {
      if (args[0] === 'corpus.crp') expect(await alice.contexte.publierEntretien('e001')).toEqual({ ok: true })
      return envoyer(...args)
    })
    await tiers.executerSuppressionDefinitions(() => tiers.store.regleAnonSupprimer('bourg'), 'bourg')
    expect(catalogue().reglesAnon.bourg).toBeUndefined()
    expect(lire('e001')).toEqual(choix)
    await expect(tiers.executerSuppressionDefinitions(() => tiers.store.regleAnonSupprimer('ville'), 'ville')).rejects.toThrow(/encore utilisée/)
  })

  const operations = ['suppression simple', 'suppression', 'dissociation', 'variante', 'alias', 'renommage'] as const
  const ordres = operations.flatMap(operation => (['décision', 'corpus'] as const).map(premier => ({ operation, premier })))
  test.each(ordres)('$operation et première décision, $premier suspendu juste avant son envoi', async ({ operation, premier }) => {
    const regle = operation === 'alias' ? 'bourg' : 'ville'
    let occurrence!: EntretienFichier['annotations'][number]
    const { alice, tiers, clientTiers, serveur, lire, catalogue } = await banc(natif, (e, nom) => {
      if (nom !== chemin('e001') && operation !== 'suppression simple') return memoriserVariante(e, nom)
      if (nom === chemin('e001')) occurrence = e.annotations.find(a => a.regle === regle && a.etat === 'anonymise')!
      e.annotations = e.annotations.filter(a => a.regle !== regle)
    })
    const corpus = catalogue(), original = lire('e001'), cible = lire('e002')
    const preparer = async () => {
      if (operation === 'suppression simple') return () => tiers.executerSuppressionDefinitions(() => tiers.store.regleAnonSupprimer(regle), regle)
      if (operation === 'suppression') {
        const p = await tiers.preparerSuppressionAnon({ regleId: regle })
        return () => tiers.supprimerRegleAnonPartout(p.token, true)
      }
      if (operation === 'dissociation') {
        const p = await tiers.preparerDissociationAnon({ regleId: regle })
        return () => tiers.dissocierRegleAnon(p.token, true)
      }
      if (operation === 'variante') {
        const p = await tiers.preparerRetraitVarianteAnon({ regleAvant: corpus.reglesAnon.ville, pseudoRetire: 'Ville B', pseudoConserve: 'Ville A' })
        return () => tiers.retirerVarianteAnon(p.token, true)
      }
      if (operation === 'renommage') {
        const cache = new RenommagesAnon({ store: () => tiers.store, local: () => false })
        const p = cache.preparerWebDAV({ regleId: regle, ancienPseudo: 'Ville A', nouveauPseudo: 'Ville C' }, await tiers.instantaneRenommageAnon(), true, tiers)
        return () => tiers.renommerVarianteAnon(cache.consommerWebDAV(p.token, true, tiers))
      }
      const cache = new ApercusRetraitAliasDistants<typeof tiers>()
      const p = cache.preparer(tiers, { corpus, entretiens: Object.keys(corpus.membership).map(id => ({
        id, titre: id, ok: true, avant: lire(id), data: lire(id),
      })) }, { regleAvant: corpus.reglesAnon.bourg, alias: 'Montval', mode: 'retirer' })
      return () => tiers.retirerAlias(cache.consommer(tiers, p.token, true).commande)
    }
    const appliquer = await preparer()
    const note = await modifier(alice.contexte, 'e001', 'note')
    const choix = structuredClone(note)
    if (operation === 'variante') { occurrence.pseudo = 'Ville B'; occurrence.etat = 'exception' }
    choix.annotations.push(occurrence)
    remplacerSaisie(alice.contexte, 'e001', choix)
    const publier = () => alice.contexte.publierEntretien('e001')
    const client = premier === 'corpus' ? clientTiers : alice.client
    const envoyer = client.putTexte.bind(client)
    const arrivee = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    vi.spyOn(client, 'putTexte').mockImplementation(async (...args) => {
      if (args[0] === (premier === 'corpus' ? 'corpus.crp' : chemin('e001'))) { arrivee.resolve(); await suite.promise }
      return envoyer(...args)
    })
    const enCours = premier === 'corpus' ? appliquer() : publier()
    try {
      await Promise.race([arrivee.promise, enCours.then(() => { throw new Error('Premier envoi non observé.') })])
      if (premier === 'décision') {
        expect(serveur.reservationDe(reservation)).toBeUndefined()
        await expect(appliquer()).rejects.toThrow(/en train d’utiliser cette règle/)
        expect(lire('e002')).toEqual(cible)
        expect(catalogue()).toEqual(corpus)
      } else {
        await expect(publier()).rejects.toThrow(/modification du corpus/)
        expect(alice.contexte.sessions.etat('e001')).toMatchObject({ sale: true })
      }
      expect(lire('e001')).toEqual(original)
    } finally { suite.resolve(); await enCours }
    if (premier === 'décision') {
      expect(lire('e001').annotations).toEqual(choix.annotations)
      if (operation === 'suppression simple') await expect(appliquer()).rejects.toThrow(/encore utilisée/)
    } else {
      try {
        await expect(publier()).rejects.toThrow(/n’existe plus|plus déclarée|plus déclaré|ne figure plus/)
        expect(lire('e001')).toEqual(original)
      } finally { remplacerSaisie(alice.contexte, 'e001', note) }
    }
    expect((await client.propfind('verrous')).filter(f => f.chemin.startsWith('usage-regle-'))).toEqual([])
  })

  test('un ancien extrait divergent peut rester en place, pas servir à lier une autre occurrence sans contrôle', async () => {
    let occurrence!: EntretienFichier['annotations'][number]
    const { alice, lire } = await banc(natif, (e, nom) => {
      if (nom !== chemin('e001')) return
      const lieux = e.annotations.filter(a => a.regle === 'bourg')
      for (const lieu of lieux) corriger(e, 'u', lieu.from + 5, lieu.from + 6)
      occurrence = lieux[0]
      e.annotations.splice(e.annotations.indexOf(occurrence), 1)
    })
    const avant = lire('e001')
    const note = await modifier(alice.contexte, 'e001', 'note')
    const choix = structuredClone(note)
    choix.annotations.push(occurrence)
    remplacerSaisie(alice.contexte, 'e001', choix)
    const envois = vi.spyOn(alice.client, 'putTexte')
    try {
      await expect(alice.contexte.publierEntretien('e001')).rejects.toThrow(/ne figure plus dans la règle/)
      expect(envois).not.toHaveBeenCalled()
      expect(lire('e001')).toEqual(avant)
    } finally { remplacerSaisie(alice.contexte, 'e001', note) }
    expect(await alice.contexte.publierEntretien('e001')).toEqual({ ok: true })
    expect(lire('e001').annotations).toEqual(avant.annotations)
  })

  test.each(['anonymise', 'exception'] as const)('un nouvel usage préparé avant le retrait d’un alias est refusé : %s', async etat => {
    let occurrence!: EntretienFichier['annotations'][number]
    const { alice, tiers, lire, catalogue } = await banc(natif, (e, nom) => {
      if (nom !== chemin('e001')) return
      occurrence = e.annotations.find(a => a.regle === 'bourg')!
      e.annotations = e.annotations.filter(a => a.regle !== 'bourg')
    })
    const cache = new ApercusRetraitAliasDistants<typeof tiers>()
    const corpus = catalogue()
    const apercu = cache.preparer(tiers, { corpus, entretiens: Object.keys(corpus.membership).map(id => ({
      id, titre: corpus.membership[id].titre, ok: true, avant: lire(id), data: lire(id),
    })) }, { regleAvant: corpus.reglesAnon.bourg, alias: 'Montval', mode: 'retirer' })
    const avant = lire('e001')
    const note = await modifier(alice.contexte, 'e001', 'note')
    const choix = structuredClone(note)
    choix.annotations.push({ ...occurrence, id: 'nouveau', etat })
    remplacerSaisie(alice.contexte, 'e001', choix)
    await tiers.retirerAlias(cache.consommer(tiers, apercu.token, true).commande)
    expect(catalogue().reglesAnon.bourg.entite).toEqual(['Mont-Val'])
    try {
      await expect(alice.contexte.publierEntretien('e001')).rejects.toThrow(/ne figure plus dans la règle/)
      expect(lire('e001')).toEqual(avant)
      expect(alice.contexte.sessions.etat('e001')).toMatchObject({ etat: 'a-nous', sale: true })
      expect(alice.contexte.store.lireEntretien('e001')).toMatchObject({ ok: true, data: { annotations: choix.annotations } })
    } finally { remplacerSaisie(alice.contexte, 'e001', note) }
  })

  test.each(['transcription', 'correction'] as const)('retrait d’alias : %s dans une non-cible après le dernier contrôle', async geste => {
    const { alice, tiers, clientTiers, serveur, lire, catalogue } = await banc(natif, (e, nom) => {
      if (nom === chemin('e001')) {
        for (const lieu of e.annotations.filter(a => a.regle === 'bourg')) corriger(e, '-V', lieu.from + 4, lieu.from + 5)
        saisies.repère(e)
      }
    })
    const cache = new ApercusRetraitAliasDistants<typeof tiers>()
    const corpus = catalogue()
    const apercu = cache.preparer(tiers, { corpus, entretiens: Object.keys(corpus.membership).map(id => ({
      id, titre: corpus.membership[id].titre, ok: true, avant: lire(id), data: lire(id),
    })) }, { regleAvant: corpus.reglesAnon.bourg, alias: 'Montval', mode: 'retirer' })
    expect(apercu.entretiens.map(e => e.id)).toEqual(['e002'])
    const avant = lire('e001')
    const saisie = await modifier(alice.contexte, 'e001', geste)
    const arrivee = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    const envoyer = clientTiers.putTexte.bind(clientTiers)
    vi.spyOn(clientTiers, 'putTexte').mockImplementation(async (...args) => {
      if (args[0] === 'corpus.crp') { arrivee.resolve(); await suite.promise }
      return envoyer(...args)
    })
    const retrait = tiers.retirerAlias(cache.consommer(tiers, apercu.token, true).commande)
    try {
      await Promise.race([arrivee.promise, retrait.then(() => { throw new Error('Retrait non observé.') })])
      expect(serveur.reservationDe(reservation)).toBeDefined()
      expect(lire('e002').annotations.some(a => a.regle === 'bourg')).toBe(false)
      expect(await alice.contexte.publierEntretien('e001')).toEqual({ ok: true })
      const delta = geste === 'correction' ? 'Introduction. '.length : 0
      expect(lire('e001').annotations).toEqual(avant.annotations.map(a => ({ ...a, from: a.from + delta, to: a.to + delta })))
    } finally { suite.resolve(); await retrait }
    expect(catalogue().reglesAnon.bourg.entite).toEqual(['Mont-Val'])
    expect(lire('e001')).toEqual(saisie)
    expect(tiers.lireSuiviCorrectionLocuteurs()).toBeNull()
  })

  test.each(['suppressionAnon', 'dissociationAnon', 'retraitVarianteAnon'] as const)('%s : protection posée par une ancienne version après le dernier contrôle', async operation => {
    const { alice, lire, catalogue, serveur } = await banc(natif, memoriserVariante)
    const avant = lire('e002'), corpus = catalogue()
    const saisie = await modifier(alice.contexte, 'e002', 'commentaire')
    const protection = {
      suppressionAnon: { operationId: 'suppression-anon-ancien', regleId: 'site' },
      dissociationAnon: { operationId: 'dissociation-ancien', fournisseur: 'webdav', regleId: 'site', cibles: ['e002'] },
      retraitVarianteAnon: { operationId: 'retrait-variante-ancien', regleId: 'ville', pseudoRetire: 'Ville B', pseudoConserve: 'Ville A' },
    }[operation]
    const envoyer = alice.client.putTexte.bind(alice.client)
    const ecritures = vi.spyOn(alice.client, 'putTexte').mockImplementation(async (...args) => {
      if (args[0] === chemin('e002') && !serveur.reservationDe(reservation)) {
        serveur.poser('corpus.crp', JSON.stringify({ ...corpus, [operation]: protection }))
      }
      return envoyer(...args)
    })
    try {
      expect(await alice.contexte.publierEntretien('e002')).toEqual({ ok: true })
      expect(lire('e002')).toEqual(saisie)
      expect(lire('e002').annotations.filter(a => a.regle)).toEqual(avant.annotations.filter(a => a.regle))
      expect(catalogue()[operation]).toEqual(protection)
      const suite = structuredClone(saisie)
      saisies.ancre(suite)
      remplacerSaisie(alice.contexte, 'e002', suite)
      await expect(alice.contexte.publierEntretien('e002')).rejects.toThrow(/en cours de/)
      expect(ecritures.mock.calls.map(([nom]) => nom)).toEqual([chemin('e002')])
      expect(alice.contexte.sessions.etat('e002')).toMatchObject({ etat: 'a-nous', sale: true })
    } finally { serveur.poser('corpus.crp', JSON.stringify(corpus)) }
  })

  test('la transcription est prioritaire sur la dissociation, le codage sans lien ne la bloque pas', async () => {
    const { alice, bernard, tiers, lire, catalogue, serveur } = await banc(natif)
    const avant = catalogue()
    const preparer = () => tiers.preparerDissociationAnon({ regleId: 'site' })
    const p = await preparer()
    const texte = await modifier(alice.contexte, 'e002', 'transcription')
    const codage = await modifier(bernard.contexte, 'e001', 'codage')
    const blocage = { statut: 'bloque', occupes: [{ titre: 'Entretien 2', utilisateur: 'alice' }] }
    expect((await preparer()).blocage).toEqual(blocage)
    await expect(tiers.dissocierRegleAnon(p.token, true)).rejects.toMatchObject({ blocage })
    expect(catalogue()).toEqual(avant)
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    expect(tiers.lireSuiviDissociationAnon()).toBeNull()
    expect(await alice.contexte.fermerEntretien('e002')).toMatchObject({ fermee: true })
    expect(lire('e002')).toEqual(texte)
    expect(await tiers.dissocierRegleAnon((await preparer()).token, true)).toMatchObject({ statut: 'termine' })
    expect(lire('e002').corpsTexte).toEqual(texte.corpsTexte)
    expect(catalogue().reglesAnon.site).toBeUndefined()
    expect(await bernard.contexte.publierEntretien('e001')).toEqual({ ok: true })
    expect(lire('e001')).toEqual(codage)
  })

  test('une exception protège le commentaire en cours, une autre décision sur la variante conservée ne bloque pas le retrait', async () => {
    const { alice, bernard, tiers, lire, catalogue, serveur } = await banc(natif, memoriserVariante)
    const avant = catalogue()
    const preparer = () => tiers.preparerRetraitVarianteAnon({ regleAvant: avant.reglesAnon.ville, pseudoRetire: 'Ville B', pseudoConserve: 'Ville A' })
    const p = await preparer()
    const commentaire = await modifier(alice.contexte, 'e002', 'commentaire')
    const autre = await modifier(bernard.contexte, 'e001', 'réactivation')
    expect(autre.annotations.some(a => a.regle === 'ville' && a.pseudo === 'Ville A')).toBe(true)
    expect(p.bilan).toMatchObject({ entretiens: 1, annotations: 1, exceptions: 1 })
    const blocage = { statut: 'bloque', occupes: [{ titre: 'Entretien 2', utilisateur: 'alice' }] }
    expect((await preparer()).blocage).toEqual(blocage)
    await expect(tiers.retirerVarianteAnon(p.token, true)).rejects.toMatchObject({ blocage })
    expect(catalogue()).toEqual(avant)
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    expect(tiers.lireSuiviRetraitVarianteAnon()).toBeNull()
    expect(await alice.contexte.fermerEntretien('e002')).toMatchObject({ fermee: true })
    expect(lire('e002')).toEqual(commentaire)
    expect(await tiers.retirerVarianteAnon((await preparer()).token, true)).toMatchObject({ statut: 'termine', annotations: 1 })
    expect(lire('e002').annotations).toEqual(commentaire.annotations.map(a => a.regle === 'ville' && a.pseudo === 'Ville B' ? { ...a, pseudo: 'Ville A' } : a))
    expect(await bernard.contexte.publierEntretien('e001')).toEqual({ ok: true })
    expect(lire('e001')).toEqual(autre)
    expect(catalogue().reglesAnon.ville.pseudos).toEqual(['Ville A'])
  })

  test('entre deux étapes du retrait, un autre auteur peut publier son texte mais pas un nouveau choix interdit', async () => {
    const { alice, bernard, tiers, clientTiers, serveur, lire, catalogue } = await banc(natif, memoriserVariante)
    const p = await tiers.preparerRetraitVarianteAnon({ regleAvant: catalogue().reglesAnon.ville, pseudoRetire: 'Ville B', pseudoConserve: 'Ville A' })
    const avant = lire('e001'), cible = lire('e002')
    const texte = await modifier(bernard.contexte, 'e001', 'transcription')
    const mixte = structuredClone(texte)
    saisies.variante(mixte)
    remplacerSaisie(bernard.contexte, 'e001', mixte)
    const libre = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    const envoyer = clientTiers.putTexte.bind(clientTiers)
    vi.spyOn(clientTiers, 'putTexte').mockImplementation(async (nom, contenu, conditions) => {
      const reponse = await envoyer(nom, contenu, conditions)
      if (nom === reservation && JSON.parse(contenu).libre && catalogue().retraitVarianteAnon) {
        libre.resolve()
        await suite.promise
      }
      return reponse
    })
    const retrait = tiers.retirerVarianteAnon(p.token, true)
    try {
      await Promise.race([libre.promise, retrait.then(() => { throw new Error('Catalogue non rendu entre les étapes.') })])
      expect(serveur.reservationDe(reservation)).toBeUndefined()
      expect(await alice.contexte.ouvrirEntretienPourEdition('e002')).toMatchObject({ acces: 'lecture-seule' })
      try {
        await expect(bernard.contexte.publierEntretien('e001')).rejects.toThrow(/en cours de retrait/)
        expect(lire('e001')).toEqual(avant)
      } finally { remplacerSaisie(bernard.contexte, 'e001', texte) }
      expect(await bernard.contexte.publierEntretien('e001')).toEqual({ ok: true })
      expect(lire('e001').corpsTexte).toEqual(texte.corpsTexte)
      expect(lire('e002')).toEqual(cible)
    } finally { suite.resolve() }
    expect(await retrait).toMatchObject({ statut: 'termine', annotations: 1 })
    expect(catalogue().reglesAnon.ville.pseudos).toEqual(['Ville A'])
    expect(lire('e001').corpsTexte).toEqual(texte.corpsTexte)
    expect(lire('e001').annotations).toEqual(avant.annotations)
  })

  test('une non-cible ne peut pas mémoriser après le retrait une variante choisie sur un ancien catalogue', async () => {
    const { alice, tiers, lire, catalogue } = await banc(natif, memoriserVariante)
    const avant = lire('e001')
    const texte = await modifier(alice.contexte, 'e001', 'transcription')
    const choix = structuredClone(texte)
    choix.annotations.find(a => a.regle === 'ville' && a.etat === 'exception')!.pseudo = 'Ville B'
    remplacerSaisie(alice.contexte, 'e001', choix)
    const p = await tiers.preparerRetraitVarianteAnon({ regleAvant: catalogue().reglesAnon.ville, pseudoRetire: 'Ville B', pseudoConserve: 'Ville A' })
    expect(p.entretiens.filter(e => e.annotations).map(e => e.id)).toEqual(['e002'])
    expect(await tiers.retirerVarianteAnon(p.token, true)).toMatchObject({ statut: 'termine' })
    expect(catalogue().reglesAnon.ville.pseudos).toEqual(['Ville A'])
    try {
      await expect(alice.contexte.publierEntretien('e001')).rejects.toThrow(/n’est plus déclaré/)
      expect(lire('e001')).toEqual(avant)
      expect(alice.contexte.sessions.etat('e001')).toMatchObject({ etat: 'a-nous', sale: true })
    } finally { remplacerSaisie(alice.contexte, 'e001', texte) }
    expect(await alice.contexte.fermerEntretien('e001')).toMatchObject({ fermee: true })
    expect(lire('e001').corpsTexte).toEqual(texte.corpsTexte)
    expect(lire('e001').annotations).toEqual(avant.annotations)
  })

  const retraits = ['suppressionAnon', 'dissociationAnon', 'retraitVarianteAnon'] as const
  const enParallele = retraits.flatMap(operation => (['transcription', 'réactivation'] as const).map(geste => ({ operation, geste })))
  test.each(enParallele)('$operation : cible protégée, $geste dans une non-cible pendant le retrait', async ({ operation, geste }) => {
    const { alice, bernard, tiers, clientTiers, serveur, lire, catalogue } = await banc(natif, memoriserVariante)
    const apercu = operation === 'dissociationAnon' ? await tiers.preparerDissociationAnon({ regleId: 'site' })
      : operation === 'suppressionAnon' ? await tiers.preparerSuppressionAnon({ regleId: 'site' })
        : await tiers.preparerRetraitVarianteAnon({ regleAvant: catalogue().reglesAnon.ville, pseudoRetire: 'Ville B', pseudoConserve: 'Ville A' })
    const avant = lire('e002')
    const autre = await modifier(bernard.contexte, 'e001', geste)
    const envoyer = clientTiers.putTexte.bind(clientTiers)
    const arrivee = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
    vi.spyOn(clientTiers, 'putTexte').mockImplementation(async (nom, contenu, conditions) => {
      const reponse = await envoyer(nom, contenu, conditions)
      if (nom === 'corpus.crp' && JSON.parse(contenu)[operation]) {
        arrivee.resolve()
        await suite.promise
      }
      return reponse
    })
    const application = operation === 'dissociationAnon' ? tiers.dissocierRegleAnon(apercu.token, true)
      : operation === 'suppressionAnon' ? tiers.supprimerRegleAnonPartout(apercu.token, true) : tiers.retirerVarianteAnon(apercu.token, true)
    const saisirPendantRetrait = async () => {
      try {
        await Promise.race([arrivee.promise, application.then(() => { throw new Error('Début du retrait non observé.') })])
        expect(catalogue()[operation]?.regleId).toBe(operation === 'retraitVarianteAnon' ? 'ville' : 'site')
        expect(serveur.reservationDe(reservation)).toBeDefined()
        expect(await bernard.contexte.publierEntretien('e001')).toEqual({ ok: true })
        expect(lire('e001')).toEqual(autre)
        expect(serveur.reservationDe(reservation)).toBeDefined()
        expect(await alice.contexte.ouvrirEntretienPourEdition('e002')).toMatchObject({ acces: 'lecture-seule' })
        expect(lire('e002')).toEqual(avant)
      } finally { suite.resolve() }
    }
    const [lot] = await Promise.all([application, saisirPendantRetrait()])
    expect(lot).toMatchObject({ statut: 'termine', differes: [] })
    expect(catalogue()[operation]).toBeUndefined()
    if (operation === 'retraitVarianteAnon') expect(catalogue().reglesAnon.ville.pseudos).toEqual(['Ville A'])
    else expect(catalogue().reglesAnon.site).toBeUndefined()
    expect(await bernard.contexte.publierEntretien('e001')).toEqual({ ok: true })
    expect(lire('e001')).toEqual(autre)
  })

  test('la suppression nomme seulement la cible occupée et laisse publier les deux auteurs', async () => {
    const { alice, bernard, tiers, lire, catalogue, serveur } = await banc(natif)
    const avant = catalogue()
    const apercu = await tiers.preparerSuppressionAnon({ regleId: 'site' })
    const commentaire = await modifier(alice.contexte, 'e002', 'commentaire')
    const codage = await modifier(bernard.contexte, 'e001', 'codage')
    const blocage = { statut: 'bloque', occupes: [{ titre: 'Entretien 2', utilisateur: 'alice' }] }
    expect((await tiers.preparerSuppressionAnon({ regleId: 'site' })).blocage).toEqual(blocage)
    await expect(tiers.supprimerRegleAnonPartout(apercu.token, true)).rejects.toMatchObject({ blocage })
    expect(catalogue()).toEqual(avant)
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    expect(tiers.lireSuiviSuppressionAnon()).toBeNull()
    expect(await alice.contexte.fermerEntretien('e002')).toMatchObject({ fermee: true })
    expect(lire('e002')).toEqual(commentaire)
    expect(await bernard.contexte.publierEntretien('e001')).toEqual({ ok: true })
    const frais = await tiers.preparerSuppressionAnon({ regleId: 'site' })
    expect(await tiers.supprimerRegleAnonPartout(frais.token, true)).toMatchObject({ statut: 'termine' })
    expect(lire('e001')).toEqual(codage)
    expect(lire('e002').annotations).toEqual(commentaire.annotations.filter(a => a.regle !== 'site'))
  })
})
