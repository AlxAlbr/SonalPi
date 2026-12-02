import { expect, test } from 'vitest'
import { doitRelireSuivi } from '../src/preload/operationsAvecSuivi'

test.each([
  'corpus:corrigerLocuteurs', 'corpus:identifierParticipationAuNommage',
  'corpus:rapprocherLocuteurDepuisEntretien', 'corpus:renommerLocuteurDepuisEntretien', 'corpus:renommerParticipationDepuisEntretien',
  'corpus:reprendreCorrectionLocuteurs', 'corpus:verifierCorrectionLocuteurs', 'corpus:arreterCorrectionLocuteurs',
  'corpus:executerOperationTheme', 'corpus:preparerRepriseOperationTheme', 'corpus:reconcilierOperationTheme', 'corpus:abandonnerOperationTheme',
  'corpus:importerCorrespondances', 'corpus:reprendreImportCorrespondances',
  'corpus:renommerVarianteAnon', 'corpus:apercuRepriseRenommageAnon',
  'corpus:dissocierRegleAnon', 'corpus:relireSuiviDissociationAnon', 'corpus:apercuRepriseDissociationAnon',
  'corpus:supprimerRegleAnonPartout', 'corpus:relireSuiviSuppressionAnon', 'corpus:apercuRepriseSuppressionAnon',
  'corpus:retirerVarianteAnon', 'corpus:relireSuiviRetraitVarianteAnon', 'corpus:apercuRepriseRetraitVarianteAnon',
  'corpus:regleAnonAjouterVariante', 'corpus:appliquerRegleAnonLot', 'corpus:poserValeurLot',
  'corpus:importer', 'corpus:creerEntretienVide', 'corpus:fermerEntretien', 'corpus:remplacerTranscription',
  'corpus:supprimerCategorie', 'corpus:supprimerVariable', 'corpus:supprimerModalite',
  'corpus:assignerAudio', 'corpus:effacerAudio', 'distant:designerAudio',
  'distant:publierEntretien', 'distant:garderMaVersion', 'distant:prendreVersionServeur', 'distant:reprendreOrphelin',
])('%s : relecture après succès comme après échec', (canal) => {
  expect(doitRelireSuivi(canal, false, false)).toBe(true)
  expect(doitRelireSuivi(canal, true, false)).toBe(true)
})

test.each([
  'corpus:operationsAterminer', 'corpus:ouvrir', 'corpus:dossierCourant', 'corpus:recents',
  'corpus:lireEntretien', 'corpus:ouvrirEntretienPourEdition', 'corpus:ecrireEntretien',
  'corpus:poserValeur', 'corpus:notesCommander', 'corpus:journalLister', 'corpus:journalAnnuler',
  'corpus:reglesAnon', 'corpus:scanAnon', 'corpus:matrice', 'corpus:audios', 'corpus:usagesParCategorie',
  'corpus:inventaireIdentitesLocuteurs', 'corpus:detailsLocuteursInventaire',
  'corpus:analyserOperationTheme', 'corpus:apercuRenommageAnon', 'corpus:apercuImportCorrespondances',
  'corpus:lireSuiviOperationTheme', 'corpus:suiviCorrectionLocuteurs', 'corpus:suiviImportCorrespondances',
  'corpus:suiviRenommageAnon', 'corpus:suiviDissociationAnon', 'corpus:suiviSuppressionAnon', 'corpus:suiviRetraitVarianteAnon',
  'distant:etatSession', 'distant:listerDossier', 'distant:noterEntretienOuvert',
])('%s : pas de bilan supplémentaire pour consulter ou enregistrer seulement en local', (canal) => {
  expect(doitRelireSuivi(canal, false, false)).toBe(false)
  expect(doitRelireSuivi(canal, true, true)).toBe(false)
})

test.each([
  [false, false, false],
  [true, false, true],
  [false, true, true],
  [true, true, true],
])('actualisation : échec=%s, suivi connu=%s, relecture=%s', (echec, connu, attendu) => {
  expect(doitRelireSuivi('distant:tirer', echec, connu)).toBe(attendu)
})
