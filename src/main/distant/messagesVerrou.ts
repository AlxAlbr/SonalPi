import { estPerime, MARGE_DERIVE_S, type ContenuVerrou } from '../verrous/types'
import type { EtatVerrouPublic } from '../../shared/distant'
import { abandonneParCePoste, operationDuVerrou, operationReprenable } from '../verrous/providerPutConditionnel'
import { operationsAterminer, type TypeOperationAterminer } from '../../shared/corpus/operationsAterminer'

/** Le verrou natif ne fournit pas de délai de reprise coopérative. */
export function reservationPublique(v: ContenuVerrou, natif = false, maintenant = Date.now()): EtatVerrouPublic {
  const { userId, machineId, acquiredAt } = v
  return { userId, machineId, acquiredAt, ...(!natif && { perime: estPerime(v, maintenant) }) }
}

/** Opérations longues qui marquent leurs verrous, avec leur nom dans le bandeau des modifications à terminer. */
const OPERATIONS: Record<string, TypeOperationAterminer> = {
  'suppression-anon': 'suppression',
  'retrait-variante': 'retrait',
  dissociation: 'dissociation',
  rename: 'renommage',
  theme: 'themes',
  import: 'import',
  locuteurs: 'locuteurs',
  garde: 'publication',
}

/** Nom de l'opération qui a posé le verrou, en minuscule pour une phrase ; null pour une session d'édition. */
function nomOperation(sessionId: string): string | null {
  const type = OPERATIONS[operationDuVerrou(sessionId) ?? '']
  if (!type) return null
  const titre = operationsAterminer[type].titre
  return titre.charAt(0).toLowerCase() + titre.slice(1)
}

/** Heure lisible d'un horodatage, avec la date s'il ne date pas d'aujourd'hui. */
function moment(iso: string, maintenant: Date): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'une heure inconnue'
  const heure = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === maintenant.toDateString() ? heure : `${d.toLocaleDateString('fr-FR')} ${heure}`
}

/** Message affiché quand les définitions du corpus sont réservées par quelqu'un d'autre.
 *  Il dit qui, depuis quand, et si la réservation vient d'une opération ou d'une session interrompue de ce poste.
 *  Le détail complet part dans la console pour l'assistance. */
export function messageRefusDefinitions(tenuPar: ContenuVerrou | null, machineId?: string, maintenant = new Date()): string {
  console.warn('[verrou corpus] refus d’acquisition, détenteur :', JSON.stringify(tenuPar))
  if (!tenuPar) {
    return 'Le corpus est réservé par une modification en cours ou interrompue, sans que le serveur indique par qui. ' +
      'Réessayez dans un instant ; si le blocage dure plus d’une demi-heure, fermez puis rouvrez le corpus pour le lever.'
  }
  const cePoste = !!machineId && tenuPar.machineId === machineId
  const activite = `dernière activité à ${moment(tenuPar.refreshedAt, maintenant)}`
  const operation = cePoste ? nomOperation(tenuPar.sessionId) : null
  if (operation && abandonneParCePoste(tenuPar, maintenant.getTime()) && operationReprenable(tenuPar.sessionId)) {
    return `Le corpus est réservé sur ce poste par une opération restée inachevée : ${operation} (${activite}). ` +
      'Terminez-la depuis le bandeau « Une modification reste à terminer » ; le corpus sera alors libéré.'
  }
  if (operation && !abandonneParCePoste(tenuPar, maintenant.getTime())) {
    return `Le corpus est réservé sur ce poste par une opération en cours : ${operation}. Attendez qu’elle se termine, puis réessayez.`
  }
  const debut = `Le corpus est en cours de modification par ${tenuPar.userId}${cePoste ? ' sur ce poste' : ''} (${activite}).`
  if (cePoste && abandonneParCePoste(tenuPar, maintenant.getTime())) {
    return `${debut} Cette réservation vient d’une session de SonalPi interrompue. ` +
      'Fermez puis rouvrez le corpus pour la libérer.'
  }
  if (cePoste) {
    const levee = new Date(Date.parse(tenuPar.refreshedAt) + (tenuPar.ttl + MARGE_DERIVE_S) * 1000 + 60_000).toISOString()
    return `${debut} Si cette réservation ne sert plus, elle sera levée automatiquement à partir de ${moment(levee, maintenant)} ; ` +
      'réessayez à ce moment-là.'
  }
  return `${debut} Actualisez le corpus, puis réessayez dans un instant.`
}

/** Message affiché quand une opération longue ne peut pas prendre l'un de ses verrous.
 *  Pour le corpus, il dit qui le réserve ; pour un entretien, qui le modifie. */
export function messageRefusOperation(cheminVerrou: string, tenuPar: ContenuVerrou | null, machineId?: string): string {
  if (cheminVerrou === 'verrous/corpus.lock.json') return messageRefusDefinitions(tenuPar, machineId)
  console.warn('[verrou entretien] refus d’acquisition, détenteur :', cheminVerrou, JSON.stringify(tenuPar))
  return tenuPar
    ? `Un entretien concerné est en cours de modification par ${tenuPar.userId}${tenuPar.machineId === machineId ? ' sur ce poste' : ''}. Réessayez quand il sera fermé.`
    : 'Un entretien concerné est en cours de modification. Réessayez quand il sera fermé.'
}
