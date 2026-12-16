// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import {
  afficherErreurGlobale,
  effacerErreurGlobale,
  effacerErreurGlobaleSi,
  erreurGlobale,
  erreurGlobalePour,
  nettoyerMessage,
} from '../src/renderer/erreurs'

describe('bannière globale du renderer', () => {
  afterEach(() => effacerErreurGlobale())

  it('explique un échec de fermeture avec le détail IPC utile', () => {
    const message = afficherErreurGlobale(
      new Error(
        "Error invoking remote method 'corpus:fermerEntretien': Error: Impossible de libérer le verrou.",
      ),
      'Vous restez dans l’entretien, car sa fermeture a échoué',
    )

    expect(message).toBe(
      'Vous restez dans l’entretien, car sa fermeture a échoué : Impossible de libérer le verrou.',
    )
    expect(erreurGlobale.value).toBe(message)
  })

  it('retire aussi le nom des classes d’erreur métier', () => {
    expect(afficherErreurGlobale(new Error(
      "Error invoking remote method 'corpus:modifierCategorie': ErreurTransaction: Le serveur a refusé l'opération (423).",
    ))).toBe("Le serveur a refusé l'opération (423).")
    expect(afficherErreurGlobale(new Error(
      "Error invoking remote method 'corpus:x': RefusGesteError: Geste indisponible.",
    ))).toBe('Geste indisponible.')
    expect(afficherErreurGlobale(new Error(
      "Error invoking remote method 'corpus:x': Erreur : texte conservé.",
    ))).toBe('Erreur : texte conservé.')
  })

  it('n’efface pas une erreur plus récente à la réussite suivante', () => {
    const fermeture = afficherErreurGlobale('Échec de fermeture.')
    afficherErreurGlobale('Une autre erreur est survenue.')

    effacerErreurGlobaleSi(fermeture)

    expect(erreurGlobale.value).toBe('Une autre erreur est survenue.')
  })

  it('distingue le contexte courant sans déduire celui-ci du texte affiché', () => {
    const message = afficherErreurGlobale('Serveur indisponible.', 'Ouverture du corpus refusée')
    expect(erreurGlobalePour('Ouverture du corpus refusée')).toBe(message)
    expect(erreurGlobalePour('Enregistrement refusé')).toBeNull()

    afficherErreurGlobale(message)
    expect(erreurGlobalePour('Ouverture du corpus refusée')).toBeNull()
  })

  it('oublie le contexte quand le message est fermé', () => {
    const message = afficherErreurGlobale('Serveur indisponible.', 'Ouverture du corpus refusée')
    effacerErreurGlobaleSi(message)
    expect(erreurGlobale.value).toBeNull()
    expect(erreurGlobalePour('Ouverture du corpus refusée')).toBeNull()
  })

  it('dit en langage courant une réponse brute du serveur', () => {
    const ipc = (canal: string, detail: string) => new Error(`Error invoking remote method '${canal}': ErreurHttp: ${detail}`)
    expect(nettoyerMessage(ipc('corpus:reprendreCorrectionLocuteurs', 'PUT verrous/corpus.lock.json → 423')))
      .toBe('Le serveur bloque encore un fichier de ce corpus. Patientez quelques minutes, puis réessayez.')
    expect(nettoyerMessage(ipc('corpus:corrigerLocuteurs', 'GET verrous/corpus.lock.json → 503')))
      .toBe('Le serveur ne répond pas correctement pour le moment. Patientez quelques minutes, puis réessayez.')
    expect(nettoyerMessage('PROPFIND entretiens → 403')).toBe('Le serveur refuse cette opération : vos droits sur ce corpus ne la permettent pas.')
    expect(nettoyerMessage('GET corpus.crp a dépassé le délai de 30000 ms'))
      .toBe('Le serveur met trop de temps à répondre. Patientez quelques minutes, puis réessayez.')
    expect(nettoyerMessage('PUT corpus.crp → 418')).toBe('Le serveur a refusé l’opération (code 418).')
    expect(nettoyerMessage('Le corpus a changé → actualisez.')).toBe('Le corpus a changé → actualisez.')
  })
})
