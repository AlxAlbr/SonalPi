import type { ClientWebDAV } from '../../src/main/webdav/client'
import type { RegleAnon } from '../../src/shared/format'
import { serviceDissociationWebDAV } from './dissociationAnonWebDAV'
import { serviceSuppressionWebDAV } from './suppressionAnonWebDAV'
import { serviceRetraitVarianteWebDAV } from './retraitVarianteAnonWebDAV'

export const gestesRetrait = ['dissociation', 'suppression', 'retrait'] as const
export type GesteRetrait = typeof gestesRetrait[number]

/** Le retrait remplace la première variante par la seconde. Les deux autres gestes portent sur toute la règle. */
export function preparerRetraitWebDAV(geste: GesteRetrait, regle: RegleAnon, client: ClientWebDAV,
  dir: string, natif: boolean, miroir: (chemin: string, contenu: string) => void) {
  if (geste === 'retrait') {
    const service = serviceRetraitVarianteWebDAV(client, dir, natif, [], miroir)
    return { service, preparer: () => service.preparer({ regleAvant: regle, pseudoRetire: regle.pseudos[0], pseudoConserve: regle.pseudos[1] }) }
  }
  const creer = geste === 'dissociation' ? serviceDissociationWebDAV : serviceSuppressionWebDAV
  const service = creer(client, dir, natif, [], miroir)
  return { service, preparer: () => service.preparer({ regleId: regle.id }) }
}
