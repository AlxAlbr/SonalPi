import { expect, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync } from 'node:fs'
import { join } from 'node:path'
import { construirePaquet } from '../scripts/exemples/paquets'
import { TITRES_PAQUETS, type PaquetExempleId } from '../src/shared/exemples'

const ressources = join(process.cwd(), 'CorpusTest')

/** Place les fichiers d'exercice où le scénario les choisira dans ses dialogues. */
export async function configurerSourcesExemples(_app: ElectronApplication, sources: string): Promise<void> {
  cpSync(join(ressources, 'CorpusSynth'), sources, { recursive: true })
}
/** Simule l'archive téléchargée puis décompressée dans ce dossier. */
export function decompresserExemple(paquet: PaquetExempleId, dir: string): void {
  construirePaquet(paquet, dir, ressources)
}
export async function choisirDossierExemple(app: ElectronApplication, dir: string): Promise<void> {
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async (...args: unknown[]) => {
      const options = args.at(-1) as { filters?: { extensions: string[] }[] }
      const fichier = options.filters?.some((f) => f.extensions.includes('crp'))
      return { canceled: false, filePaths: [fichier ? `${dir}/corpus.crp` : dir] }
    }
  }, dir)
}
/** Ouvre un exemple d'exploration libre comme un utilisateur qui vient de le télécharger. */
export async function ouvrirExempleTelecharge(app: ElectronApplication, page: Page, dir: string, titre: 'Entretiens déjà importés' | 'Corpus annoté'): Promise<void> {
  decompresserExemple(titre === 'Corpus annoté' ? 'synth-annote' : 'synth', dir)
  await choisirDossierExemple(app, dir)
  await page.locator('.carte-demo.exemples').click()
  await page.locator('.exemple').filter({ has: page.getByRole('heading', { name: titre, exact: true }) })
    .getByRole('button', { name: 'Télécharger et ouvrir…', exact: true }).click()
  const telechargement = page.locator('.telechargement-exemple')
  await telechargement.getByRole('button', { name: 'Ouvrir le corpus téléchargé…', exact: true }).click()
  await expect(telechargement).toHaveCount(0)
}
export async function preparerApprentissage(app: ElectronApplication, page: Page, sources: string, dir: string, parcours: 'preparation' | 'traitement' | 'analyse' | 'organisation', etape?: string): Promise<void> {
  await configurerSourcesExemples(app, sources)
  decompresserExemple(parcours, dir)
  await choisirDossierExemple(app, dir)
  await page.locator('.carte-demo.parcours').click()
  const catalogue = page.getByRole('dialog', { name: 'Choisir un parcours pas à pas' })
  await catalogue.getByRole('button', { name: parcours === 'preparation' ? /^Préparer et suivre/ : parcours === 'traitement' ? /^Importer et traiter/ : parcours === 'organisation' ? /^Organiser et exporter/ : /^Analyser et interpréter/ }).click()
  await catalogue.getByRole('button', { name: etape ?? 'Commencer le parcours', exact: !etape }).click()
  const telechargement = page.locator('.telechargement-exemple')
  await expect(telechargement).toContainText(`Obtenir la démo « ${TITRES_PAQUETS[parcours]} »`)
  await telechargement.getByRole('button', { name: 'Ouvrir le corpus téléchargé…', exact: true }).click()
  await expect(catalogue).not.toBeVisible()
  await expect(['preparation', 'analyse', 'organisation'].includes(parcours) ? page.getByTestId('consigne-pas-a-pas') : page.locator('.spotlight-bulle')).toBeVisible()
}
