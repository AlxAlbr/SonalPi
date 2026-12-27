import { randomUUID } from 'node:crypto'
import type { ProgressionMiroir } from '../../shared/distant'
import type { SuiviOuverture } from './lecturesMiroir'

/** Les ouvertures sont sérialisées. Seule la fenêtre qui télécharge peut demander l’arrêt. */
export class SuiviOuvertureDistante {
  private enCours?: { id: string; fenetre: number; arret: AbortController }

  annuler(fenetre: number, id: string): boolean {
    const active = this.enCours
    if (!active || active.id !== id || active.fenetre !== fenetre || active.arret.signal.aborted) return false
    active.arret.abort(new Error('Ouverture annulée.'))
    return true
  }

  async suivre<T>(fenetre: number, informer: (p: ProgressionMiroir) => void, ouvrir: (suivi: SuiviOuverture) => Promise<T>): Promise<T> {
    const active = { id: randomUUID(), fenetre, arret: new AbortController() }
    const signal = active.arret.signal
    try {
      return await ouvrir({ signal, progression: (termines, total) => {
        // Après la dernière lecture, la vérification et l’installation doivent aller à leur terme.
        this.enCours = termines < total ? active : undefined
        informer({ sens: 'entretiens', ouvertureId: active.id, termines, total })
      } })
    } catch (erreur) {
      signal.throwIfAborted()
      throw erreur
    } finally {
      this.enCours = undefined
    }
  }
}
