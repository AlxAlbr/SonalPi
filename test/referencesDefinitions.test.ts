import { expect, test } from 'vitest'
import { verifierReferencesWebDAV } from '../src/main/distant/referencesDefinitionsWebDAV'
import { verifierReferencesDefinitions } from '../src/main/gitlab/referencesDefinitions'
import {
  ReferencesDefinitionsInvalidesError,
  verifierCategoriesNotes,
  verifierParticipationsNotes,
  verifierPseudoMemorise,
  verifierUsagesDefinitions,
  verifierReferencesVariables,
} from '../src/shared/corpus/referencesDefinitions'
import { corpusReference } from './fixtures/corpusReference'

function exemple() {
  const { corpus, entretiens } = corpusReference(1)
  const avant = entretiens[0].data
  const candidat = structuredClone(avant)
  const decision = candidat.annotations.find(a => a.regle === 'ville' && a.etat === 'anonymise')!
  return { corpus, avant, candidat, decision }
}

test('la catégorie par défaut reste valable sans liste explicite, mais pas après son retrait', () => {
  const { corpus, candidat } = exemple()
  delete corpus.categoriesNote
  expect(() => verifierCategoriesNotes(candidat, corpus)).not.toThrow()
  corpus.categoriesNote = [{ id: 'autre', nom: 'Autre', couleur: '#abcdef' }]
  expect(() => verifierCategoriesNotes(candidat, corpus)).toThrow(/catégorie de note supprimée/)
})

test('les références de la transcription et des deux portées de valeurs sont contrôlables séparément', () => {
  const { corpus, candidat } = exemple()
  const codage = candidat.annotations.find(a => a.type === 'codage')!
  codage.code = 'inconnu'
  expect(() => verifierUsagesDefinitions(candidat, corpus)).toThrow(ReferencesDefinitionsInvalidesError)
  candidat.meta.valeursGen.absente = 'jour'
  candidat.participations[1].valeursLoc.equipe = 'soir'
  expect(() => verifierReferencesVariables(candidat, corpus)).toThrow(/variable supprimée/)
  delete candidat.meta.valeursGen.absente
  expect(() => verifierReferencesVariables(candidat, corpus)).toThrow(/modalité supprimée/)
})

test('un thème retiré ne peut être transféré, dupliqué ou conservé avec un identifiant ambigu', () => {
  const { corpus, avant, candidat } = exemple()
  const ancien = avant.annotations.find(a => a.type === 'codage')!
  const codage = candidat.annotations.find(a => a.id === ancien.id)!
  ancien.code = codage.code = 'disparu'
  const verifier = () => verifierUsagesDefinitions(candidat, corpus, avant)
  candidat.annotations.reverse()
  expect(verifier).not.toThrow()
  codage.id = 'autre'
  expect(verifier).toThrow(/thème supprimé/)
  codage.id = ancien.id
  candidat.annotations.push({ ...codage })
  expect(verifier).toThrow(/thème supprimé/)
  candidat.annotations.pop()
  avant.annotations.push({ ...ancien })
  expect(verifier).toThrow(/thème supprimé/)
})

test('un lien de note doit désigner une seule voix encore présente dans cet entretien', () => {
  const { avant, candidat } = exemple()
  const verifier = () => verifierParticipationsNotes(candidat, avant)
  const voix = candidat.participations[1]
  expect(candidat.notes![0].participationIds).toEqual([voix.id])
  candidat.participations.push({ ...voix })
  expect(verifier).toThrow(ReferencesDefinitionsInvalidesError)
  candidat.participations = candidat.participations.filter(p => p.id !== voix.id)
  expect(verifier).toThrow(ReferencesDefinitionsInvalidesError)
  candidat.notes![0].participationIds = []
  expect(verifier).not.toThrow()
})

test('la catégorie retirée ne suit pas une nouvelle note, même au même rang', () => {
  const { corpus, avant, candidat } = exemple()
  avant.notes![0].categorieId = candidat.notes![0].categorieId = 'retirée'
  const verifier = () => verifierUsagesDefinitions(candidat, corpus, avant)
  expect(verifier).not.toThrow()
  candidat.notes![0].id = 'autre'
  expect(verifier).toThrow(/catégorie de note supprimée/)
  candidat.notes = []
  expect(verifier).not.toThrow()
})

test('seul le même couple variable et modalité est conservable sur la même participation', () => {
  const { corpus, avant, candidat } = exemple()
  avant.participations[0].valeursLoc.equipe = candidat.participations[0].valeursLoc.equipe = 'soir'
  const verifier = () => verifierUsagesDefinitions(candidat, corpus, avant)
  expect(verifier).not.toThrow()
  candidat.participations[0].valeursLoc.equipe = 'jour'
  candidat.participations[1].valeursLoc.equipe = 'soir'
  expect(verifier).toThrow(/modalité supprimée/)
  candidat.participations[1].valeursLoc.equipe = 'jour'
  avant.meta.valeursGen.absente = 'jour'
  candidat.meta.valeursGen.absente = 'nuit'
  expect(verifier).toThrow(/variable supprimée/)
  delete candidat.meta.valeursGen.absente
  candidat.participations[0].valeursLoc.absente = 'jour'
  expect(verifier).toThrow(/variable supprimée/)
})

test('la portée et la modalité sont contrôlées dans les deux sens, y compris à la création', () => {
  const { corpus, candidat } = exemple()
  corpus.variables.service = { ...corpus.variables.equipe, id: 'service', portee: 'entretien' }
  const verifier = () => verifierUsagesDefinitions(candidat, corpus, { annotations: [] })
  candidat.meta.valeursGen.equipe = 'jour'
  expect(verifier).toThrow(/ne s’applique pas à l’entretien/)
  delete candidat.meta.valeursGen.equipe
  candidat.participations[0].valeursLoc.service = 'jour'
  expect(verifier).toThrow(/ne s’applique pas à une participation/)
  delete candidat.participations[0].valeursLoc.service
  candidat.meta.valeursGen.service = 'soir'
  expect(verifier).toThrow(/modalité supprimée/)
  candidat.meta.valeursGen.service = 'nuit'
  expect(verifier).not.toThrow()
})

test('une exception peut garder son ancien choix, pas le transférer à une nouvelle occurrence', () => {
  const { corpus, avant, decision } = exemple()
  decision.etat = 'exception'
  corpus.reglesAnon.ville.pseudos = ['Ville B']
  expect(() => verifierPseudoMemorise(decision, corpus, avant)).not.toThrow()
  expect(() => verifierPseudoMemorise({ ...decision, id: 'nouvelle' }, corpus, avant)).toThrow(/nouvelle exception/)
})

test('une exception ne peut pas mémoriser un nouveau pseudo retiré sur un catalogue périmé', () => {
  const { corpus, avant, candidat, decision } = exemple()
  decision.etat = 'exception'
  decision.pseudo = 'Choix retiré'
  expect(() => verifierReferencesDefinitions(candidat, corpus, avant)).toThrow(/nouvelle exception/)
  const verifier = () => verifierReferencesWebDAV({
    chemin: 'entretiens/e001.json', contenu: JSON.stringify(candidat), contenuAvant: JSON.stringify(avant),
    contenuCorpus: JSON.stringify(corpus), ajouts: {},
  })
  expect(verifier).toThrow(/nouvelle exception/)
  decision.pseudo = 'Ville B'
  expect(verifier).not.toThrow()
  delete decision.pseudo
  expect(verifier).not.toThrow()
  const ancienne = avant.annotations.find(a => a.id === decision.id)!
  ancienne.etat = 'exception'
  ancienne.pseudo = decision.pseudo = 'Historique'
  expect(verifier).not.toThrow()
})

test('un import WebDAV peut annoncer ses nouvelles définitions, jamais remplacer celles du serveur', () => {
  const { corpus, candidat } = exemple()
  const nouvellesRegles = { ville: corpus.reglesAnon.ville }
  const nouvellesIdentites = { enqueteur: corpus.locuteurs.enqueteur }
  const verifier = () => verifierReferencesWebDAV({
    chemin: 'entretiens/e001.json', contenu: JSON.stringify(candidat), contenuAvant: '{"annotations":[]}',
    contenuCorpus: JSON.stringify(corpus), ajouts: { reglesAnon: nouvellesRegles, locuteurs: nouvellesIdentites },
  })
  expect(verifier).toThrow(/locuteur importé existe déjà/)
  delete corpus.locuteurs.enqueteur
  expect(verifier).toThrow(/règle importée existe déjà/)
  delete corpus.reglesAnon.ville
  expect(verifier).not.toThrow()
})

test('le premier refus GitLab reste celui de la protection temporaire avant la catégorie invalide', () => {
  const { corpus, avant, candidat } = exemple()
  corpus.suppressionAnon = { operationId: 'suppression-anon-test', regleId: 'ville' }
  candidat.notes![0].categorieId = 'absente'
  expect(() => verifierReferencesDefinitions(candidat, corpus, avant)).toThrow(/ancien lien/)
})
