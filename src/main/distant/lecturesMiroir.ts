import { setTimeout as attendre } from 'node:timers/promises'

export type ProgressionLectures = (termines: number, total: number) => void

export interface SuiviOuverture {
  signal?: AbortSignal
  progression?: ProgressionLectures
}

/** Au-delà de dix secondes, rendre la main plutôt que relancer trop tôt. */
function delaiSurcharge(erreur: unknown): number | undefined {
  if (!(erreur instanceof Error) || !('statut' in erreur) || (erreur.statut !== 429 && erreur.statut !== 503)) return
  const indication = 'retryAfter' in erreur && typeof erreur.retryAfter === 'string' ? erreur.retryAfter.trim() : ''
  if (!indication) return 1000
  const ms = /^\d+$/.test(indication) ? Number(indication) * 1000 : Date.parse(indication) - Date.now()
  if (Number.isFinite(ms) && ms <= 10_000) return Math.max(250, ms)
}

/** Seuls les entretiens indépendants sont lus en parallèle.
 *  Avant tout nettoyage, attendre aussi les réponses déjà en route. */
export async function lireEntretiensMiroir<T>(
  fichiers: T[],
  lire: (fichier: T, signal: AbortSignal) => Promise<void>,
  suivi: SuiviOuverture,
  limite: 1 | 2 | 4 = 2,
): Promise<void> {
  if (!fichiers.length) return
  const arret = new AbortController()
  const signal = suivi.signal ? AbortSignal.any([arret.signal, suivi.signal]) : arret.signal
  let suivant = 0, termines = 0, repriseApres = 0
  const differes: T[] = []
  function avancer() {
    signal.throwIfAborted()
    termines++
    suivi.progression?.(termines, fichiers.length)
  }
  async function traiter() {
    while (!signal.aborted && !differes.length && suivant < fichiers.length) {
      const fichier = fichiers[suivant++]
      try {
        await lire(fichier, signal)
      } catch (erreur) {
        const delai = delaiSurcharge(erreur)
        if (delai === undefined) {
          arret.abort(erreur)
          return
        }
        differes.push(fichier)
        repriseApres = Math.max(repriseApres, Date.now() + delai)
        return
      }
      avancer()
    }
  }
  signal.throwIfAborted()
  suivi.progression?.(0, fichiers.length)
  await Promise.all(Array.from({ length: Math.min(limite, fichiers.length) }, () =>
    traiter().catch(erreur => arret.abort(erreur)),
  ))
  signal.throwIfAborted()
  if (differes.length) {
    // Une seule nouvelle tentative, puis finir le lot en série sans insister en cas de refus.
    await attendre(Math.max(0, repriseApres - Date.now()), undefined, { signal })
    for (const fichier of [...differes, ...fichiers.slice(suivant)]) {
      signal.throwIfAborted()
      await lire(fichier, signal)
      avancer()
    }
  }
}
