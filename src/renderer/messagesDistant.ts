/**
 *  Textes communs aux situations où l'envoi d'un entretien vers le corpus en ligne s'arrête.
 *  Le même vocabulaire sert partout : « votre version » pour ce poste,
 *  « la version en ligne » pour celle du serveur.
 */

export const TRAVAIL_GARDE = 'Votre travail reste enregistré sur ce poste.'

const MODIFIE_EN_LIGNE =
  'Cet entretien a été modifié en ligne pendant votre travail. Rien n’est perdu ; il reste à choisir quelle version garder.'

const MESSAGES: Record<string, string> = {
  conflit: MODIFIE_EN_LIGNE,
  divergence: MODIFIE_EN_LIGNE,
  'droit-perdu': `Vous ne pouvez plus modifier cet entretien. ${TRAVAIL_GARDE}`,
  'droit-expire': `Vous ne pouvez plus modifier cet entretien. ${TRAVAIL_GARDE}`,
  droits: `Vos droits d’écriture sur ce corpus ont été retirés. ${TRAVAIL_GARDE}`,
  limite: `Le serveur refuse temporairement l’envoi ; réessayez dans quelques minutes. ${TRAVAIL_GARDE}`,
  indetermine: `Impossible de savoir si le dernier envoi a abouti. ${TRAVAIL_GARDE}`,
  reseau: `Le serveur est injoignable. ${TRAVAIL_GARDE}`,
}

/** Message affiché quand l'envoi s'arrête, à partir du code renvoyé par le serveur ou la session.
 *  Une raison inconnue rédigée en phrase est ajoutée en détail ; un code interne ne l'est pas. */
export function messageEnvoiArrete(raison?: string | null): string {
  if (raisonConnue(raison)) return MESSAGES[raison!]
  const detail = raison && /^\p{Lu}/u.test(raison) ? ` Détail : ${raison}` : ''
  return `L’envoi n’a pas abouti. ${TRAVAIL_GARDE}${detail}`
}

/** Vrai si le code correspond à une situation connue, décrite par `messageEnvoiArrete`. */
export function raisonConnue(raison?: string | null): boolean {
  return !!raison && Object.hasOwn(MESSAGES, raison)
}
