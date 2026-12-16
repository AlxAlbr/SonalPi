import type { MotifRefusDissociation } from '../shared/corpus/dissociationAnon'

export function nombre(n: number, nom: string, pluriel = `${nom}s`) {
  return `${n} ${n > 1 ? pluriel : nom}`
}
export const entretiens = (n: number) => nombre(n, 'entretien')
export const passages = (n: number) => nombre(n, 'passage')
export function portee(n: number, total: number, exceptions = 0) {
  if (!total) return 'Aucun entretien ne sera modifié.'
  const clair = exceptions ? `, dont ${nombre(exceptions, 'laissé en clair', 'laissés en clair')}` : ''
  return `${passages(n)} dans ${entretiens(total)}${clair}.`
}
export function bilanLot(faits: number, echecs: number) {
  const resume = faits ? `${entretiens(faits)} mis à jour.` : ''
  const suite = echecs ? `${entretiens(echecs)} ${echecs === 1 ? 'reste' : 'restent'} à traiter.` : ''
  return [resume, suite].filter(Boolean).join(' ') || 'Aucun changement enregistré.'
}
export function reveles(n: number) {
  return n ? nombre(n, 'choix masqué redevient visible.', 'choix masqués redeviennent visibles.') : ''
}
export const interruption = 'En cas d’interruption, les changements déjà enregistrés seront conservés.'
export const incertitude = 'Impossible de savoir si la dernière modification a été enregistrée.'
export const lectureImpossible = 'Impossible de vérifier l’avancement pour le moment.'
export const bilanImpossible = 'Impossible de calculer le bilan. Actualisez le corpus et vérifiez la règle.'
export const copieIncomplete = 'Changements enregistrés en ligne. Votre copie doit être actualisée.'
export const suiviAbsent = 'Avancement introuvable. Rouvrez le corpus pour vérifier son état avant de continuer.'
export const indisponible = 'Cette action est indisponible. Actualisez le corpus avant de continuer.'
export const sansJournal = 'Cette action ne peut pas être annulée depuis le Journal.'
export const ligneModifiee = 'Cette ligne a changé. Vérifiez-la avant de la partager.'
export const saisieNom = 'Sélectionnez un mot ou saisissez un nom.'
export const saisiePseudo = 'Saisissez un pseudonyme.'
export const verifierRegle = 'Vérifiez les noms et pseudonymes de cette règle.'

interface Avancement {
  statut?: 'termine' | 'partiel' | 'indetermine'
  motif?: string
  entretiens: number
  regleRetiree?: boolean
  varianteRetiree?: boolean
  miroirIncomplet?: boolean
  nouvellesCibles?: string[]
  differes?: { id: string }[]
}
export function avancement(s: Avancement, illisible = false) {
  const faits = s.entretiens ? `${entretiens(s.entretiens)} mis à jour.` : ''
  if (illisible) return faits ? `Dernier état connu : ${faits}` : ''
  if (s.statut === 'indetermine') return [incertitude, faits].filter(Boolean).join(' ')
  if (s.miroirIncomplet || (s.statut !== 'termine' && (s.regleRetiree || s.varianteRetiree))) return copieIncomplete
  const nouveaux = s.nouvellesCibles?.length ?? 0
  const suite = nouveaux ? nombre(nouveaux, 'autre entretien est maintenant concerné.', 'autres entretiens sont maintenant concernés.') : ''
  const bilan = s.entretiens || s.differes?.length ? bilanLot(s.entretiens, s.differes?.length ?? 0) : ''
  const blocage = s.motif === 'La ressource est tenue par un autre poste. Aucun forçage autorisé.'
    ? 'En cours de modification sur un autre poste. Vérifiez à nouveau plus tard.' : ''
  return [bilan, suite, blocage].filter(Boolean).join(' ') || 'Opération à terminer.'
}

/** Les anciens suivis contiennent du texte libre. Seuls les motifs connus sont reformulés. */
export function motifDiffere(motif?: string) {
  switch (motif) {
    case 'La ressource est tenue par un autre poste. Aucun forçage autorisé.':
    case 'La ressource à modifier est tenue par un autre poste.':
      return 'En cours de modification sur un autre poste.'
    case 'Fermez la session locale ou récupérable de cet entretien puis recalculez la reprise.':
    case 'Fermez la session locale ou récupérable de cette cible puis recalculez la reprise.':
    case 'Fermez la session locale ou récupérable de cette cible, puis recalculez la reprise.':
      return 'Fermez cet entretien sur ce poste.'
    default: return 'Vérifiez l’accès et les changements dans cet entretien.'
  }
}

export const obstacles: Record<MotifRefusDissociation, string> = {
  indisponible: 'Lecture impossible. Vérifiez l’accès à cet entretien.',
  'format-incompatible': 'Entretien incompatible avec la V2 : recréez-le depuis ses fichiers d’origine.',
  'annotation-invalide': 'Vérifiez le texte des passages marqués.',
  'pseudo-divergent': 'Vérifiez le pseudonyme choisi dans cet entretien.',
  'memoire-locale-recouvrante': 'Vérifiez les règles propres à cet entretien pour ce nom.',
  'memoire-locale-invalide': 'Vérifiez les noms et pseudonymes de cet entretien.',
  'decision-locale-recouvrante': 'Vérifiez le choix déjà fait pour ce nom dans cet entretien.',
  'definition-corpus-recouvrante': 'Vérifiez l’autre règle qui utilise ce nom.',
  'annotations-ambigues': 'Des choix se contredisent. Vérifiez les passages marqués.',
}

/** Le détail technique ne reprend jamais le texte d’une erreur du serveur. */
export function diagnosticAnon(etape: string, fournisseur?: string | null) {
  const origine = fournisseur === 'gitlab' ? 'GitLab' : fournisseur === 'webdav' ? 'WebDAV' : 'Sur cet ordinateur'
  return `${origine} — ${etape}.`
}
