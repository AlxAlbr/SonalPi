import type { CorpusFichier, RefusReservation, ResultatSuppression } from '../../../shared/format'
import { nettoyerMessage } from '../../erreurs'
import { lancerOperationGlobale } from '../../operationGlobaleCorpus'
import type { ElementASupprimer } from './elementASupprimer'

export interface DemandeSuppression {
  elements: ElementASupprimer[]
  partage: boolean
  idMod?: string
  erreur?: string
  refus?: RefusReservation
}

/** Le refus reste dans la confirmation, jamais derrière la fenêtre modale. */
export async function confirmerSuppression(
  demande: DemandeSuppression,
  courante: () => boolean,
  enregistrer: () => Promise<void>,
  supprimer: () => Promise<ResultatSuppression>,
  messageUsage: string,
  appliquer: (corpus: CorpusFichier) => Promise<void>,
): Promise<void> {
  await lancerOperationGlobale(async () => {
    delete demande.erreur
    delete demande.refus
    let resultat: ResultatSuppression
    try {
      await enregistrer()
      if (!courante()) return
      resultat = await supprimer()
    } catch (e) {
      if (courante()) demande.erreur = nettoyerMessage(e)
      return
    }
    if (!courante()) return
    if (!resultat.ok) {
      demande.refus = resultat.refus
      demande.erreur = resultat.refus?.message ?? messageUsage
      return
    }
    // Une erreur de rafraîchissement ne doit pas proposer de rejouer la suppression.
    await appliquer(resultat.corpus)
  })
}
