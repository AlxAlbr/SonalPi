/**
 *  Produit les archives ZIP des corpus exemples.
 *  Elles sont à publier à l'adresse indiquée dans src/shared/exemples.ts.
 *  Usage : npm run exemples:construire (résultat dans out/exemples).
 */
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { construireTousLesPaquets } from './paquets'

const sortie = join(process.cwd(), 'out', 'exemples')
rmSync(sortie, { recursive: true, force: true })
const archives = await construireTousLesPaquets(sortie, join(process.cwd(), 'CorpusTest'))
for (const archive of archives) console.log(archive)
