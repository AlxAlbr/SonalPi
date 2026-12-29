import { ErreurHttp } from '../../src/main/webdav/client'
import type { ServeurWebDAVMemoire } from '../webdav/serveurWebdavMemoire'

/** Le même compte a repris la première cible après la prise de la seconde. */
export function changerPrise(serveur: ServeurWebDAVMemoire, natif: boolean) {
  if (natif) serveur.poserVerrouDirect('entretiens/e1.json', 'max')
  else {
    const chemin = 'verrous/e1.lock.json'
    const droit = JSON.parse(serveur.reservationDe(chemin)!)
    serveur.poser(chemin, JSON.stringify({ ...droit, acquiredAt: new Date().toISOString() }))
  }
}

/** Simule un refus certain après le premier entretien, pour tester les reprises. */
export function refuserDeuxiemeEnvoi(pieges: { avant: (p: string, init: RequestInit) => Promise<void> }) {
  const avant = pieges.avant
  pieges.avant = async (p, init) => {
    if (p === 'entretiens/e2.json' && init?.method === 'PUT') throw new ErreurHttp(412, 'Refus certain')
    return avant(p, init)
  }
  return () => { pieges.avant = avant }
}
