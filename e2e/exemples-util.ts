import { expect, type ElectronApplication, type Page } from '@playwright/test'
import { join } from 'node:path'
import { construirePaquet } from '../scripts/exemples/paquets'
import { TITRES_PAQUETS, exempleRequis, type ExempleId } from '../src/shared/exemples'

const ressources = join(process.cwd(), 'CorpusTest')

/** Simule l'archive téléchargée puis décompressée dans ce dossier. */
export function decompresserExemple(paquet: ExempleId, dir: string): void {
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
export async function ouvrirExempleTelecharge(app: ElectronApplication, page: Page, dir: string, titre: 'Entretiens à coder' | 'Entretiens déjà codés'): Promise<void> {
  decompresserExemple(titre === 'Entretiens déjà codés' ? 'synth-annote' : 'synth', dir)
  await choisirDossierExemple(app, dir)
  await page.locator('.carte-demo.exemples').click()
  await page.locator('.exemple').filter({ has: page.getByRole('heading', { name: titre, exact: true }) })
    .getByRole('button', { name: 'Télécharger…', exact: true }).click()
  const telechargement = page.locator('.telechargement-exemple')
  await telechargement.getByRole('button', { name: 'Ouvrir le corpus téléchargé…', exact: true }).click()
  await expect(telechargement).toHaveCount(0)
}
/**
 *  Lance un parcours depuis l'accueil et prépare sa démo dans `dir`.
 *  Un parcours avec entretiens demande d'abord son exemple : il est décompressé dans `sources`.
 */
export async function preparerApprentissage(app: ElectronApplication, page: Page, sources: string, dir: string, parcours: 'preparation' | 'traitement' | 'analyse' | 'organisation', etape?: string): Promise<void> {
  await page.locator('.carte-demo.parcours').click()
  const catalogue = page.getByRole('dialog', { name: 'Choisir un parcours pas à pas' })
  await catalogue.getByRole('button', { name: parcours === 'preparation' ? /^Préparer et suivre/ : parcours === 'traitement' ? /^Importer et traiter/ : parcours === 'organisation' ? /^Organiser et exporter/ : /^Analyser et interpréter/ }).click()
  await catalogue.getByRole('button', { name: etape ?? 'Commencer le parcours', exact: !etape }).click()
  const exemple = exempleRequis(parcours)
  if (exemple) {
    decompresserExemple(exemple, sources)
    await choisirDossierExemple(app, sources)
    const telechargement = page.locator('.telechargement-exemple')
    await expect(telechargement).toContainText(`Obtenir « ${TITRES_PAQUETS[exemple]} »`)
    await telechargement.getByRole('button', { name: 'Ouvrir le corpus téléchargé…', exact: true }).click()
    await expect(telechargement).toHaveCount(0)
  }
  const installation = page.locator('.installation-parcours')
  await expect(installation).toBeVisible()
  await choisirDossierExemple(app, dir)
  await installation.getByRole('button', { name: 'Modifier…', exact: true }).click()
  await expect(installation.locator('#emplacement-parcours')).toHaveValue(dir)
  await installation.getByRole('button', { name: 'Préparer et commencer', exact: true }).click()
  await expect(installation).toHaveCount(0)
  await expect(catalogue).not.toBeVisible()
  await expect(['preparation', 'analyse', 'organisation'].includes(parcours) ? page.getByTestId('consigne-pas-a-pas') : page.locator('.spotlight-bulle')).toBeVisible()
}
