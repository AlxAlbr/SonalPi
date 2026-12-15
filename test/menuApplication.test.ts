import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'

const electron = vi.hoisted(() => ({
  template: [] as MenuItemConstructorOptions[],
  send: vi.fn(),
  setApplicationMenu: vi.fn(),
}))

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{ webContents: { send: electron.send } }],
  },
  Menu: {
    buildFromTemplate: (template: MenuItemConstructorOptions[]) => {
      electron.template = template
      return template
    },
    setApplicationMenu: electron.setApplicationMenu,
  },
}))

import { appliquerMenu } from '../src/main/menuApplication'
import { MENU_ACCUEIL } from '../src/shared/menuApplication'

const MENU_TRAVAIL = {
  travail: true, naviguer: true, enregistrer: true, sauvegarder: true, renommer: true,
  convertirDistant: false, convertirLocal: false, exporter: true, exporterEntretien: true, ongletsEntretien: true, ajouter: true, trier: true, trierContenu: true,
  affichageTexte: { taille: 120, interligne: 'aere' as const },
}

function sousMenu(item: MenuItemConstructorOptions): MenuItemConstructorOptions[] {
  return item.submenu as MenuItemConstructorOptions[]
}

describe('menu applicatif des entretiens', () => {
  beforeEach(() => {
    electron.send.mockClear()
    electron.setApplicationMenu.mockClear()
    appliquerMenu([])
  })

  test('l’export individuel transmet sa commande et reste indépendant de l’écriture', () => {
    appliquerMenu([], undefined, { ...MENU_TRAVAIL, enregistrer: false })
    const entretiens = sousMenu(electron.template.find((item) => item.label === 'Entretiens')!)
    const exporter = entretiens.find((item) => item.label === 'Exporter cet entretien…')!
    expect(exporter.enabled).toBe(true)
    ;(exporter.click as () => void)()
    expect(electron.send).toHaveBeenCalledWith('menu:action', 'exporter-entretien')
    appliquerMenu([], undefined, MENU_ACCUEIL)
    const inactif = sousMenu(electron.template.find((item) => item.label === 'Entretiens')!)
    expect(inactif.find((item) => item.label === 'Exporter cet entretien…')!.enabled).toBe(false)
  })

  test('le réglage des onglets n’est proposé que dans un entretien ouvert', () => {
    appliquerMenu([], undefined, { ...MENU_TRAVAIL, ongletsEntretien: false })
    const ferme = sousMenu(electron.template.find((item) => item.label === 'Entretiens')!)
    expect(ferme.find((item) => item.label === 'Choisir les onglets de l’entretien…')!.enabled).toBe(false)
    appliquerMenu([], undefined, MENU_TRAVAIL)
    const entretiens = sousMenu(electron.template.find((item) => item.label === 'Entretiens')!)
    const choix = entretiens.find((item) => item.label === 'Choisir les onglets de l’entretien…')!
    expect(choix.enabled).toBe(true)
    ;(choix.click as () => void)()
    expect(electron.send).toHaveBeenCalledWith('menu:action', 'choisir-onglets-entretien')
    appliquerMenu([], undefined, MENU_ACCUEIL)
    const inactif = sousMenu(electron.template.find((item) => item.label === 'Entretiens')!)
    expect(inactif.find((item) => item.label === 'Choisir les onglets de l’entretien…')!.enabled).toBe(false)
  })

  test('la taille et l’interligne du texte suivent l’entretien affiché', () => {
    const entrees = () => sousMenu(electron.template.find((item) => item.label === 'Entretiens')!)
    const entree = (debut: string) => entrees().find((item) => item.label?.startsWith(debut))!
    appliquerMenu([], undefined, MENU_TRAVAIL)
    expect(entree('Taille du texte').label).toBe('Taille du texte (120 %)')
    expect(sousMenu(entree('Interligne')).map((item) => [item.label, item.checked])).toEqual([
      ['Serré', false], ['Normal', false], ['Aéré', true],
    ])
    for (const item of [...sousMenu(entree('Taille du texte')), ...sousMenu(entree('Interligne')), entree('Revenir')]) {
      expect(item.enabled).toBe(true)
      ;(item.click as () => void)()
    }
    expect(electron.send.mock.calls.map((appel) => appel[1])).toEqual([
      'agrandir-texte', 'reduire-texte', 'interligne-serre', 'interligne-normal', 'interligne-aere', 'affichage-texte-normal',
    ])

    appliquerMenu([], undefined, { ...MENU_TRAVAIL, affichageTexte: { taille: 200, interligne: 'normal' } })
    expect(sousMenu(entree('Taille du texte')).map((item) => item.enabled)).toEqual([false, true])
    appliquerMenu([], undefined, { ...MENU_TRAVAIL, affichageTexte: { taille: 100, interligne: 'normal' } })
    expect(entree('Revenir').enabled).toBe(false)
    appliquerMenu([], undefined, { ...MENU_TRAVAIL, affichageTexte: null })
    for (const debut of ['Taille du texte', 'Interligne', 'Revenir']) expect(entree(debut).enabled).toBe(false)
  })

  test('les quatre tris transmettent leur mode au renderer', () => {
    appliquerMenu([], undefined, MENU_TRAVAIL)
    const entretiens = electron.template.find((item) => item.label === 'Entretiens')!
    const tri = sousMenu(entretiens).find((item) => item.label === 'Trier les entretiens')!
    const choix = sousMenu(tri)

    for (const item of choix) (item.click as () => void)()

    expect(choix.map((item) => item.label)).toEqual([
      'Par ordre alphabétique',
      'Par ordre d’ajout',
      'Par date de modification',
      'Par longueur',
    ])
    expect(electron.send.mock.calls).toEqual([
      ['menu:action', 'trier-entretiens', 'alpha'],
      ['menu:action', 'trier-entretiens', 'ajout'],
      ['menu:action', 'trier-entretiens', 'modif'],
      ['menu:action', 'trier-entretiens', 'longueur'],
    ])
  })
})

test('Édition confie l’annulation au renderer et conserve les autres commandes natives', () => {
  appliquerMenu([], vi.fn())
  expect(electron.template.filter((item) => item.label).map((item) => item.label)).toEqual([
    'Corpus', 'Entretiens', 'Édition', 'Aide',
  ])
  const edition = electron.template.find((item) => item.label === 'Édition')!
  expect(edition.visible).not.toBe(false)
  expect(sousMenu(edition).map((item) => item.role).filter(Boolean)).toEqual([
    'cut', 'copy', 'paste', 'selectAll',
  ])
  const commandes = sousMenu(edition).filter((item) => item.accelerator)
  expect(commandes.map((item) => item.accelerator)).toEqual(['CmdOrCtrl+Z', 'CmdOrCtrl+Shift+Z', 'CmdOrCtrl+Y'])
  electron.send.mockClear()
  for (const commande of commandes) (commande.click as () => void)()
  expect(electron.send.mock.calls).toEqual([
    ['menu:action', 'annuler-frappe'], ['menu:action', 'retablir-frappe'], ['menu:action', 'retablir-frappe'],
  ])
})

describe('disponibilité selon le contexte', () => {
  function corpus(label: string) {
    return sousMenu(electron.template.find((item) => item.label === 'Corpus')!)
      .find((item) => item.label?.startsWith(label))!
  }

  test('à l’accueil, seules les commandes de choix du corpus restent actives', () => {
    appliquerMenu([], vi.fn(), MENU_ACCUEIL)
    expect(electron.template.find((item) => item.label === 'Entretiens')!.enabled).toBe(false)
    for (const label of ['Enregistrer', 'Faire une copie', 'Exporter']) {
      expect(corpus(label).enabled).toBe(false)
    }
    for (const label of ['Nouveau corpus', 'Ouvrir corpus', 'Corpus récents', 'Ouvrir un corpus distant']) {
      expect(corpus(label).enabled).toBe(true)
    }
  })

  test('les possibilités de sauvegarde, d’écriture et de tri restent indépendantes', () => {
    appliquerMenu([], undefined, {
      ...MENU_TRAVAIL, enregistrer: false, sauvegarder: false, ajouter: false, trierContenu: false,
    })
    expect(corpus('Enregistrer').enabled).toBe(false)
    expect(corpus('Faire une copie').enabled).toBe(false)
    expect(corpus('Exporter').enabled).toBe(true)
    const entretiens = sousMenu(electron.template.find((item) => item.label === 'Entretiens')!)
    expect(entretiens[0].enabled).toBe(false)
    expect(sousMenu(entretiens[1]).map((item) => item.enabled)).toEqual([true, true, false, false])
  })

  test('une opération bloquante désactive aussi les ouvertures de corpus', () => {
    appliquerMenu([], undefined, { ...MENU_ACCUEIL, naviguer: false })
    expect(corpus('Nouveau corpus').enabled).toBe(false)
    expect(corpus('Ouvrir corpus').enabled).toBe(false)
    expect(corpus('Corpus récents').enabled).toBe(false)
  })
})

describe('menu Aide', () => {
  test('ouvre directement le guide et la FAQ sans action sur le corpus', () => {
    electron.send.mockClear()
    const ouvrir = vi.fn()
    appliquerMenu([], ouvrir)
    const aide = electron.template.find((item) => item.label === 'Aide')!
    const choix = sousMenu(aide)
    for (const item of choix) (item.click as () => void)()
    expect(choix.map((item) => item.label)).toEqual(['Documentation utilisateur', 'FAQ'])
    expect(ouvrir.mock.calls).toEqual([['guide'], ['faq']])
    expect(electron.send).not.toHaveBeenCalled()
  })
})

describe('menu applicatif du corpus', () => {
  beforeEach(() => {
    electron.send.mockClear()
    electron.setApplicationMenu.mockClear()
    appliquerMenu([])
  })

  /** Item du sous-menu Corpus par son libellé. */
  function itemCorpus(label: string): MenuItemConstructorOptions {
    const corpus = electron.template.find((item) => item.label === 'Corpus')!
    return sousMenu(corpus).find((item) => item.label?.startsWith(label))!
  }

  test('le renommage du corpus est une entrée du menu, grisée hors contexte', () => {
    appliquerMenu([], undefined, MENU_TRAVAIL)
    const renommer = itemCorpus('Renommer le corpus')
    expect(renommer.enabled).toBe(true)
    ;(renommer.click as () => void)()
    expect(electron.send).toHaveBeenCalledWith('menu:action', 'renommer-corpus')
    appliquerMenu([], undefined, { ...MENU_TRAVAIL, renommer: false })
    expect(itemCorpus('Renommer le corpus').enabled).toBe(false)
    appliquerMenu([], undefined, MENU_ACCUEIL)
    expect(itemCorpus('Renommer le corpus').enabled).toBe(false)
  })

  test('chaque conversion n’est active que pour le type du corpus ouvert', () => {
    appliquerMenu([], undefined, { ...MENU_TRAVAIL, convertirDistant: true })
    expect(itemCorpus('Convertir en corpus distant').enabled).toBe(true)
    expect(itemCorpus('Convertir en corpus local').enabled).toBe(false)
    ;(itemCorpus('Convertir en corpus distant').click as () => void)()
    appliquerMenu([], undefined, { ...MENU_TRAVAIL, convertirLocal: true })
    expect(itemCorpus('Convertir en corpus distant').enabled).toBe(false)
    expect(itemCorpus('Convertir en corpus local').enabled).toBe(true)
    ;(itemCorpus('Convertir en corpus local').click as () => void)()
    expect(electron.send.mock.calls).toEqual([
      ['menu:action', 'convertir-distant'],
      ['menu:action', 'convertir-local'],
    ])
    appliquerMenu([], undefined, MENU_ACCUEIL)
    expect(itemCorpus('Convertir en corpus distant').enabled).toBe(false)
    expect(itemCorpus('Convertir en corpus local').enabled).toBe(false)
  })

  test('la copie de sauvegarde ZIP et l’export du corpus sont proposés', () => {
    appliquerMenu([], undefined, MENU_TRAVAIL)
    const sauvegarde = itemCorpus('Faire une copie de sauvegarde')
    const exporter = itemCorpus('Exporter le corpus')

    ;(sauvegarde.click as () => void)()
    ;(exporter.click as () => void)()

    expect(electron.send.mock.calls).toEqual([
      ['menu:action', 'sauvegarde-zip'],
      ['menu:action', 'exporter-corpus'],
    ])
  })
})
