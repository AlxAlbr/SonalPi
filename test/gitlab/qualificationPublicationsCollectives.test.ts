import { expect, test } from 'vitest'
import { corpusSuppressionDefinitions, entretienAvecNote } from '../fixtures/suppressionDefinitions'
import { configuration, configurationPresente, creerRacine, definirPrefixeBanc, nettoyer, ouvrirSession, pile } from './qualificationBanc'

definirPrefixeBanc('deux-notes')

// Les deux commits simultanés nécessitent des places libres pour les contrôles internes de GitLab.
const tours = import.meta.env.MODE === 'gitlab-collectif' ? ['décalé', 'simultané'] : ['décalé']

test.runIf(configurationPresente)('deux comptes publient deux notes malgré un contrôle du même catalogue', { timeout: 120_000 }, async () => {
  const corpus = corpusSuppressionDefinitions()
  const racine = await creerRacine('notes', { corpus })
  const alice = pile({ racine, jeton: configuration.token1!, userId: 'user1', sessionId: 'alice', corpusLocal: corpus })
  const bernard = pile({ racine, jeton: configuration.token2!, userId: 'user2', sessionId: 'bernard', corpusLocal: corpus })
  const auteurs = [alice, bernard].map((poste, index) => {
    const id = `e${index + 1}`, chemin = `${racine}/entretiens/${id}.json`
    const fichier = entretienAvecNote('thème')
    const session = ouvrirSession(poste, chemin, id)
    return { poste, chemin, fichier, session }
  })
  const [a, b] = auteurs
  const catalogue = () => alice.depot.lireFichier(`${racine}/corpus.crp`, 'main')
  try {
    const initial = await catalogue()
    expect(initial).not.toBeNull()
    await alice.depot.publierCommit('main', 'Qualification : deux entretiens avec note', auteurs.map(({ chemin, fichier }) => ({
      action: 'create', file_path: chemin, content: JSON.stringify(fichier),
    })))
    for (const { session } of auteurs) expect((await session.ouvrir()).etat).toBe('edition')
    for (const tour of tours) {
      const avant = auteurs.map(({ poste }) => poste.commitsEnvoyes.length)
      for (const { session, fichier, chemin } of auteurs) {
        fichier.lastModified = new Date().toISOString()
        fichier.notes![0].corps = `Correction ${tour} ${chemin.split('/').pop()}`
        fichier.notes![0].modifieLe = fichier.lastModified
        await session.ecrire(JSON.stringify(fichier))
        await session.marquerSale()
      }
      // Les deux sessions ont préparé leurs actions sur le même catalogue avant le premier envoi.
      const pret = Promise.withResolvers<void>(), suite = Promise.withResolvers<void>()
      a.poste.avantCommitDeDonnees(async () => { pret.resolve(); await suite.promise })
      let secondPret = false
      b.poste.avantCommitDeDonnees(async () => {
        secondPret = true
        if (tour === 'simultané') suite.resolve()
      })
      const premiere = a.session.publier()
      const seconde = async () => {
        try {
          await Promise.race([pret.promise, premiere.then(() => { throw new Error('Premier commit non préparé.') })])
          const resultat = await b.session.publier()
          if (tour === 'décalé') expect(resultat.statut).toBe('confirme')
          return resultat
        } finally { suite.resolve() }
      }
      const resultats = await Promise.allSettled([premiere, seconde()])
      for (const resultat of resultats) {
        if (resultat.status === 'rejected') throw resultat.reason
        expect(resultat.value.statut, tour).toBe('confirme')
      }
      expect(secondPret).toBe(true)
      for (const [i, { poste, chemin, fichier }] of auteurs.entries()) {
        const tentatives = poste.commitsEnvoyes.slice(avant[i])
        expect(tentatives.length).toBeGreaterThan(0)
        expect(tentatives.length).toBeLessThanOrEqual(tour === 'simultané' ? 2 : 1)
        expect(tentatives.every(c => c.actions === 3)).toBe(true)
        expect((await alice.depot.lireFichier(chemin, 'main'))?.contenu === JSON.stringify(fichier)).toBe(true)
      }
      expect((await catalogue())?.contenu === initial!.contenu).toBe(true)
    }
  } finally {
    try { for (const { session } of auteurs) await session.fermer() }
    finally { nettoyer(alice, bernard) }
  }
})
