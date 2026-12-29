import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { pluginRemap } from '../../src/renderer/editor/remap'
import { creerReperePassage } from '../../src/shared/entretien/reperesPassages'
import { RenommagesAnon } from '../../src/main/renommagesAnon'
import { preparerContexteNextcloud, type ContexteCorpusDistant } from '../../src/main/distant/contexte'
import type { CorpusFichier, EntretienFichier, PayloadEntretien } from '../../src/shared/format'
import { corpusReference } from '../fixtures/corpusReference'
import { ServeurWebDAVMemoire } from './serveurWebdavMemoire'

const chemin = (id: string) => `entretiens/${id}.json`
const reservation = 'verrous/corpus.lock.json'

async function banc(verrouNatif: boolean, initialiser?: (e: EntretienFichier, chemin: string) => void) {
  const serveur = new ServeurWebDAVMemoire({ alice: 'test', bernard: 'test' })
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
  return { serveur, alice, bernard, tiers: tiers.contexte, clientTiers: tiers.client, lire, catalogue, renommerTheme }
}

const saisies = {
  note(e, id) {
    const note = e.notes![0]
    note.corps = `Correction ${id}`
    note.modifieLe = new Date().toISOString()
  },
  transcription(e) {
    // Ajouter du texte en fin de document pour ne déplacer aucune annotation.
    const doc = e.corpsTexte as { content: { content: { text: string }[] }[] }
    doc.content.at(-1)!.content.at(-1)!.text += ' Fin de la transcription.'
  },
  correction(e) {
    // Une insertion en tête déplace les passages et les ancres comme dans l’éditeur.
    const schema = new Schema({ nodes: {
      doc: { content: 'paragraph+' }, paragraph: { content: 'text*', attrs: { loc: { default: null } } }, text: {},
    } })
    const etat = EditorState.create({ doc: schema.nodeFromJSON(e.corpsTexte),
      plugins: [pluginRemap({ annotations: e.annotations, ancres: e.ancres, reperesPassages: e.reperesPassages! })] })
    e.corpsTexte = etat.apply(etat.tr.insertText('Introduction. ', 1)).doc.toJSON()
  },
  repère(e) { creerReperePassage(e.reperesPassages!, e.annotations[0], () => 'rep-passage') },
  commentaire(e) { e.annotations.find(a => a.type === 'commentaire')!.texte = 'Préciser le contexte.' },
  ancre(e) { e.ancres[1].t += 0.1 },
  brouillon(e) { e.brouillonsAnon = [{ entite: 'Lieu à vérifier' }] },
  codage(e) { e.annotations.find(a => a.type === 'codage')!.code = 'theme30' },
  modalité(e) {
    const valeurs = e.participations[1].valeursLoc
    valeurs.equipe = valeurs.equipe === 'jour' ? 'nuit' : 'jour'
  },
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

  test.each(Object.keys(saisies) as (keyof typeof saisies)[])('%s : seule la publication empêche actuellement le renommage d’un autre thème', async geste => {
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
      expect(serveur.reservationDe(reservation)).toBeDefined()
      await expect(renommerTheme('theme3')).rejects.toThrow(/en cours de modification/)
      expect(catalogue().codebook.theme3.nom).toBe('Thème 3')
    } finally { suite.resolve(); await publication }
    expect(lire('e001')).toEqual(candidat)
    expect(envois.mock.calls.filter(([nom]) => nom === chemin('e001'))).toHaveLength(1)
    expect(envois.mock.calls.some(([nom]) => nom === 'corpus.crp')).toBe(false)
    expect(serveur.reservationDe(reservation)).toBeUndefined()
    await renommerTheme('theme3')
    expect(catalogue().codebook.theme3.nom).toBe('Après')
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

  test('une exception protège le commentaire en cours, la variante conservée ne bloque pas le retrait', async () => {
    const { alice, bernard, tiers, lire, catalogue, serveur } = await banc(natif, memoriserVariante)
    const avant = catalogue()
    const preparer = () => tiers.preparerRetraitVarianteAnon({ regleAvant: avant.reglesAnon.ville, pseudoRetire: 'Ville B', pseudoConserve: 'Ville A' })
    const p = await preparer()
    const commentaire = await modifier(alice.contexte, 'e002', 'commentaire')
    const autre = await modifier(bernard.contexte, 'e001', 'modalité')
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

  test.each(['suppressionAnon', 'dissociationAnon', 'retraitVarianteAnon'] as const)('%s : cible protégée avant le premier retrait, non-cible éditable', async operation => {
    const { alice, bernard, tiers, clientTiers, serveur, lire, catalogue } = await banc(natif, memoriserVariante)
    const apercu = operation === 'dissociationAnon' ? await tiers.preparerDissociationAnon({ regleId: 'site' })
      : operation === 'suppressionAnon' ? await tiers.preparerSuppressionAnon({ regleId: 'site' })
        : await tiers.preparerRetraitVarianteAnon({ regleAvant: catalogue().reglesAnon.ville, pseudoRetire: 'Ville B', pseudoConserve: 'Ville A' })
    const avant = lire('e002')
    const autre = await modifier(bernard.contexte, 'e001', 'transcription')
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
        await expect(bernard.contexte.publierEntretien('e001')).rejects.toThrow(/en cours/)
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
