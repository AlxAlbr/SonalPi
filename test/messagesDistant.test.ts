import { describe, expect, it } from 'vitest'
import { TRAVAIL_GARDE, messageEnvoiArrete, raisonConnue } from '../src/renderer/messagesDistant'

describe('messages d’envoi arrêté', () => {
  it('traduit les codes connus en phrases', () => {
    expect(messageEnvoiArrete('droit-expire')).toBe(`Vous ne pouvez plus modifier cet entretien. ${TRAVAIL_GARDE}`)
    expect(messageEnvoiArrete('divergence')).toContain('modifié en ligne')
    expect(raisonConnue('reseau')).toBe(true)
    expect(raisonConnue('toString')).toBe(false)
  })

  it('garde en détail une raison inconnue rédigée en phrase', () => {
    expect(messageEnvoiArrete('Le projet GitLab est archivé.'))
      .toBe(`L’envoi n’a pas abouti. ${TRAVAIL_GARDE} Détail : Le projet GitLab est archivé.`)
  })

  it('n’affiche pas un code interne inconnu', () => {
    expect(messageEnvoiArrete('contexte-remplace')).toBe(`L’envoi n’a pas abouti. ${TRAVAIL_GARDE}`)
    expect(messageEnvoiArrete(undefined)).toBe(`L’envoi n’a pas abouti. ${TRAVAIL_GARDE}`)
  })
})
