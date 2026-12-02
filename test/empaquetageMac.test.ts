import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'

const require = createRequire(import.meta.url)
const requireUniversal = createRequire(require.resolve('@electron/universal'))
const { minimatch } = requireUniversal('minimatch') as {
  minimatch: (chemin: string, regle: string, options: { matchBase: boolean }) => boolean
}
const { load } = require('js-yaml') as { load: (contenu: string) => any }
const { build } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const regle = build.mac.x64ArchFiles
const dossier = 'Contents/Resources/app.asar.unpacked/node_modules/@napi-rs'

// Le fusionneur utilise cette règle aussi pour les fichiers ARM identiques.
function conserveSansFusion(chemin: string): boolean {
  return minimatch(chemin, regle, { matchBase: true })
}

describe('paquet macOS universel', () => {
  test('les contrôles lipo placent le fichier avant les architectures', () => {
    const workflow = load(readFileSync(new URL('../.github/workflows/_package.yml', import.meta.url), 'utf8'))
    const controle = workflow.jobs.package.steps.find((etape: { name: string }) =>
      etape.name === 'Vérifier le paquet macOS universel')
    expect(controle.if).toBe("runner.os == 'macOS'")
    const commandes = controle.run.replace(/ *\\\r?\n\s*/g, ' ').split('\n')
      .map((ligne: string) => ligne.trim()).filter((ligne: string) => ligne.startsWith('lipo '))
    expect(commandes.map((ligne: string) => ligne.match(/^lipo "([^"]+)" -verify_arch (.+)$/)?.slice(1)))
      .toEqual([
        ['$app/Contents/MacOS/Sonal V2', 'x86_64 arm64'],
        ['$app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework', 'x86_64 arm64'],
        ['$natives/canvas-darwin-x64/skia.darwin-x64.node', 'x86_64'],
        ['$natives/canvas-darwin-arm64/skia.darwin-arm64.node', 'arm64'],
      ])
  })

  test('seul le DMG est fabriqué, pour Intel et Apple Silicon', () => {
    expect(build.mac.target).toEqual([
      { target: 'dmg', arch: ['universal'] },
    ])
  })

  test.each(['build.yml', 'build-macos.yml'])('%s collecte uniquement le DMG macOS', (fichier) => {
    const workflow = load(readFileSync(new URL(`../.github/workflows/${fichier}`, import.meta.url), 'utf8'))
    const plateformes = JSON.parse(workflow.jobs.build.with.matrix) as Array<{ os: string; fichiers: string }>
    const mac = plateformes.filter((plateforme) => plateforme.os.startsWith('macos-'))
    expect(mac).toHaveLength(1)
    expect(mac[0].fichiers).toBe('dist/*.dmg')
  })

  test.each(['x64', 'arm64'])('conserve séparément la variante Canvas %s', (arch) => {
    expect(conserveSansFusion(`${dossier}/canvas-darwin-${arch}/skia.darwin-${arch}.node`)).toBe(true)
  })

  test.each([
    `${dossier}/canvas-darwin-x64/skia.darwin-arm64.node`,
    `${dossier}/canvas-darwin-arm64/autre.node`,
    `${dossier}/canvas-linux-x64-gnu/skia.linux-x64-gnu.node`,
    'Contents/Resources/app.asar.unpacked/node_modules/autre/module.node',
    'Contents/MacOS/Sonal V2',
    'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework',
  ])('ne dispense pas de fusion les autres exécutables : %s', (chemin) => {
    expect(conserveSansFusion(chemin)).toBe(false)
  })
})
