import { describe, expect, it } from 'vitest'
import type { Categorie } from '../src/shared/format'
import {
  apercuImportThemes,
  exporterThemes,
  importerThemes,
  lireFichierThemes,
} from '../src/shared/corpus/echangeThemes'

function theme(id: string, nom: string, ordre: number, parent: string | null = null, extra: Partial<Categorie> = {}): Categorie {
  return { id, nom, ordre, parent, actif: true, codeExport: `cat_${String(ordre + 1).padStart(3, '0')}`, ...extra }
}

function codebookExemple(): Record<string, Categorie> {
  return {
    a: theme('a', 'Travail', 0, null, { couleur: '#ff0000', description: 'Vie professionnelle' }),
    b: theme('b', 'Salaire', 1, 'a', { taille: 20 }),
    c: theme('c', 'Famille', 2, null, { actif: false }),
  }
}

describe('export des thèmes', () => {
  it('écrit l’arbre des thèmes sans identifiant', () => {
    expect(exporterThemes(codebookExemple())).toEqual({
      format: 'sonal-themes',
      version: 1,
      themes: [
        { nom: 'Travail', description: 'Vie professionnelle', couleur: '#ff0000', sousThemes: [{ nom: 'Salaire', taille: 20 }] },
        { nom: 'Famille', actif: false },
      ],
    })
  })

  it('se relit à l’identique dans un corpus vide', () => {
    const fichier = JSON.stringify(exporterThemes(codebookExemple()))
    const codebook: Record<string, Categorie> = {}
    let n = 0
    expect(importerThemes(codebook, lireFichierThemes(fichier), () => `x${n++}`)).toEqual({ ajoutes: 3, existants: 0 })
    expect(exporterThemes(codebook)).toEqual(JSON.parse(fichier))
    expect(Object.values(codebook).map((c) => c.codeExport)).toEqual(['cat_001', 'cat_002', 'cat_003'])
  })
})

describe('import des thèmes', () => {
  it('garde les thèmes existants et ajoute seulement les manquants', () => {
    const codebook = codebookExemple()
    const themes = [
      { nom: 'travail ', couleur: '#00ff00', sousThemes: [{ nom: 'Salaire' }, { nom: 'Horaires' }] },
      { nom: 'Santé' },
    ]
    let n = 0
    expect(importerThemes(codebook, themes, () => `x${n++}`)).toEqual({ ajoutes: 2, existants: 2 })
    expect(codebook.a.couleur).toBe('#ff0000')
    expect(codebook.x0).toMatchObject({ nom: 'Horaires', parent: 'a', ordre: 3, codeExport: 'cat_004' })
    expect(codebook.x1).toMatchObject({ nom: 'Santé', parent: null, ordre: 4 })
  })

  it('l’aperçu ne modifie pas le codebook', () => {
    const codebook = codebookExemple()
    expect(apercuImportThemes(codebook, [{ nom: 'Santé' }])).toEqual({ ajoutes: 1, existants: 0 })
    expect(Object.keys(codebook)).toEqual(['a', 'b', 'c'])
  })

  it('ignore les valeurs invalides d’un thème', () => {
    const texte = JSON.stringify({ format: 'sonal-themes', version: 1, themes: [{ nom: ' Santé ', couleur: 'rouge', taille: 500, actif: 'non' }] })
    expect(lireFichierThemes(texte)).toEqual([{ nom: 'Santé' }])
  })

  it.each([
    ['un fichier illisible', '{', 'lisible'],
    ['un autre type de fichier', JSON.stringify({ themes: [] }), 'exporté depuis Sonal'],
    ['une version plus récente', JSON.stringify({ format: 'sonal-themes', version: 99, themes: [] }), 'plus récente'],
    ['un thème sans nom', JSON.stringify({ format: 'sonal-themes', version: 1, themes: [{ nom: ' ' }] }), 'pas de nom'],
  ])('refuse %s', (_cas, texte, message) => {
    expect(() => lireFichierThemes(texte)).toThrow(message)
  })
})
