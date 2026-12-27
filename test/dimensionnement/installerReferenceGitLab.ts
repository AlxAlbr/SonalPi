import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MAX_ACTIONS_PUBLICATION, MAX_CORPS_PUBLICATION, mesurerCorpsPublication } from '../../src/main/gitlab/publication'
import type { CorpusReference } from '../fixtures/corpusReference'
import type { Pile } from '../gitlab/qualificationBanc'

/** Seule la mise en place des données fictives utilise des lots de taille variable. */
export async function installerReferenceGitLab(p: Pile, ref: CorpusReference) {
  const message = 'Dimensionnement : sources synthétiques'
  let actions: { action: 'create'; file_path: string; content: string }[] = []
  for (const [chemin, content] of ref.fichiers) {
    writeFileSync(join(p.dossier, chemin), content)
    const action = { action: 'create' as const, file_path: `${p.racine}/${chemin}`, content }
    if (actions.length && (actions.length >= MAX_ACTIONS_PUBLICATION || mesurerCorpsPublication('main', message, [...actions, action]) > MAX_CORPS_PUBLICATION)) {
      await p.depot.publierCommit('main', message, actions)
      actions = []
    }
    actions.push(action)
  }
  await p.depot.publierCommit('main', message, actions)
}
