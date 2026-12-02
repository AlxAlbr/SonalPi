import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'

const require = createRequire(import.meta.url)
const requireUniversal = createRequire(require.resolve('@electron/universal'))
const { minimatch } = requireUniversal('minimatch') as {
  minimatch: (chemin: string, regle: string, options: { matchBase: boolean }) => boolean
}
const { build } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const regle = build.mac.x64ArchFiles
const dossier = 'Contents/Resources/app.asar.unpacked/node_modules/@napi-rs'

// Le fusionneur utilise cette règle aussi pour les fichiers ARM identiques.
function conserveSansFusion(chemin: string): boolean {
  return minimatch(chemin, regle, { matchBase: true })
}

describe('paquet macOS universel', () => {
  test('le DMG et le ZIP ciblent Intel et Apple Silicon', () => {
    expect(build.mac.target).toEqual([
      { target: 'dmg', arch: ['universal'] },
      { target: 'zip', arch: ['universal'] },
    ])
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
