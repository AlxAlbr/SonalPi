import { describe, expect, it } from 'vitest'
import { creerSaisieRaccourciLocuteur } from '../src/renderer/editor/raccourcisLocuteurs'

const base = {
  key: '', code: '', repeat: false, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, isComposing: false,
}
const chiffre = (n: number, autres: Partial<typeof base> = {}) => ({ ...base, key: String(n), code: `Digit${n}`, ...autres })
const ctrl = { key: 'Control' }

describe('raccourcis d’attribution des locuteurs', () => {
  it('applique tout de suite un numéro qui ne peut pas s’allonger', () => {
    const saisie = creerSaisieRaccourciLocuteur()
    expect(saisie.appui(chiffre(3), 5)).toEqual({ consomme: true, numero: 3 })
    expect(saisie.relache(ctrl)).toBeNull()
  })

  it('attend le relâchement de Ctrl quand un dixième locuteur existe', () => {
    const saisie = creerSaisieRaccourciLocuteur()
    expect(saisie.appui(chiffre(1), 12)).toEqual({ consomme: true, numero: null })
    expect(saisie.relache(ctrl)).toBe(1)
  })

  it('compose Ctrl + 1 puis 0 pour le dixième locuteur', () => {
    const saisie = creerSaisieRaccourciLocuteur()
    expect(saisie.appui(chiffre(1), 12).numero).toBeNull()
    expect(saisie.appui(chiffre(0), 12)).toEqual({ consomme: true, numero: 10 })
    expect(saisie.relache(ctrl)).toBeNull()
  })

  it('reconnaît le pavé numérique et Cmd sur Mac', () => {
    const saisie = creerSaisieRaccourciLocuteur()
    expect(saisie.appui({ ...chiffre(2), code: 'Numpad2' }, 3).numero).toBe(2)
    expect(saisie.appui(chiffre(2, { ctrlKey: false, metaKey: true }), 3).numero).toBe(2)
  })

  it('ignore la répétition d’une touche maintenue', () => {
    const saisie = creerSaisieRaccourciLocuteur()
    saisie.appui(chiffre(1), 12)
    expect(saisie.appui(chiffre(1, { repeat: true }), 12)).toEqual({ consomme: true, numero: null })
    expect(saisie.relache(ctrl)).toBe(1)
  })

  it.each([
    ['un chiffre seul', chiffre(1, { ctrlKey: false })],
    ['Ctrl + 0', chiffre(0)],
    ['Alt Gr', chiffre(1, { altKey: true })],
    ['Ctrl + Maj', chiffre(1, { shiftKey: true })],
    ['une lettre', { ...base, key: 'a', code: 'KeyA' }],
    ['une saisie en composition', chiffre(1, { isComposing: true })],
  ])('laisse passer %s', (_nom, evenement) => {
    const saisie = creerSaisieRaccourciLocuteur()
    expect(saisie.appui(evenement, 12)).toEqual({ consomme: false, numero: null })
    expect(saisie.relache(ctrl)).toBeNull()
  })

  it('abandonne le numéro en cours si une autre touche est tapée', () => {
    const saisie = creerSaisieRaccourciLocuteur()
    saisie.appui(chiffre(1), 12)
    saisie.appui({ ...base, key: 'c', code: 'KeyC' }, 12)
    expect(saisie.relache(ctrl)).toBeNull()
  })
})
