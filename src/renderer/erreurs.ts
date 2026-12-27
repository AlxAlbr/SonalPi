/**
 *  BANNIÈRE GLOBALE D'ERREURS — filet de sécurité pour les rejets IPC non
 *  catchés : un refus de verrou (« définitions en cours de modification par
 *  X »), une coupure réseau ou une divergence 412 remontent comme exception
 *  IPC depuis le main. Les chemins critiques (suppression, publication)
 *  affichent déjà leurs propres messages ciblés ; tout AUTRE rejet atterrit ici
 *  plutôt que de disparaître dans la console — « rien de tranché ni perdu en
 *  silence ».
 */

import { ref, type App } from 'vue'

/** Message affiché par la bannière App (null = rien à afficher). */
export const erreurGlobale = ref<string | null>(null)
let contexteErreurGlobale: string | undefined

/** Bannière jumelle, ton INFORMATIONNEL : événements rattrapés par l'app
 *  (ex. bascule automatique après suppression du dossier du corpus courant) ;
 *  fermable comme son pendant erreur. */
export const infoGlobale = ref<string | null>(null)

export function effacerErreurGlobale(): void {
  erreurGlobale.value = null
  contexteErreurGlobale = undefined
}

/** Lit le message seulement s'il concerne l'action demandée. */
export function erreurGlobalePour(contexte: string): string | null {
  return contexteErreurGlobale === contexte ? erreurGlobale.value : null
}

/** Efface un message seulement s'il est encore celui qui est affiché. */
export function effacerErreurGlobaleSi(message: string): void {
  if (erreurGlobale.value === message) effacerErreurGlobale()
}

export function effacerInfoGlobale(): void {
  infoGlobale.value = null
}

/** Nettoie un message d'exception IPC Electron pour l'affichage :
 *  « Error invoking remote method 'corpus:X': ErreurTransaction: message réel »
 *  → « message réel ». Ni le canal ni le nom de la classe d'erreur n'intéressent l'utilisateur. */
export function nettoyerMessage(raison: unknown): string {
  const brut =
    raison instanceof Error
      ? raison.message
      : typeof raison === 'string'
        ? raison
        : JSON.stringify(raison)
  const m = /Error invoking remote method '[^']+':\s*(?:(?:Error|[A-Z][A-Za-z]*Error|(?:Erreur|Refus)[A-Z][A-Za-z]*):\s*)?([\s\S]+)$/.exec(brut)
  const message = (m ? m[1] : brut)?.trim() || 'Erreur inattendue.'
  return messageServeur(message) ?? message
}

/** Une annulation volontaire rend la main au choix du corpus sans afficher un refus. */
export function erreurOuverture(raison: unknown): string | null {
  const message = nettoyerMessage(raison)
  return message === 'Ouverture annulée.' ? null : message
}

const REESSAYER = 'Patientez quelques minutes, puis réessayez.'

/** Réponses du serveur, par code HTTP, dites en langage courant. */
const REPONSES_SERVEUR: Record<number, string> = {
  401: 'Le serveur ne reconnaît pas votre compte. Vérifiez votre identifiant et votre mot de passe d’application.',
  403: 'Le serveur refuse cette opération : vos droits sur ce corpus ne la permettent pas.',
  404: 'Un fichier de ce corpus est introuvable sur le serveur. Actualisez le corpus, puis réessayez.',
  409: 'Le corpus a été modifié entre-temps. Actualisez le corpus, puis réessayez.',
  412: 'Le corpus a été modifié entre-temps. Actualisez le corpus, puis réessayez.',
  413: 'Ce fichier est trop volumineux pour le serveur.',
  423: `Le serveur bloque encore un fichier de ce corpus. ${REESSAYER}`,
  507: 'L’espace de stockage du serveur est plein.',
}

/** Traduit une réponse brute du serveur (« PUT verrous/x.json → 423 ») ; null pour tout autre message. */
function messageServeur(message: string): string | null {
  const requete = /^(?:GET|HEAD|PUT|POST|PATCH|DELETE|PROPFIND|PROPPATCH|MKCOL|MOVE|COPY|LOCK|UNLOCK) \S.* (?:→ (\d{3})|a dépassé le délai de \d+ ms)$/.exec(message)
  if (!requete) return null
  if (!requete[1]) return `Le serveur met trop de temps à répondre. ${REESSAYER}`
  const statut = Number(requete[1])
  if (statut >= 500 && statut !== 507) return `Le serveur ne répond pas correctement pour le moment. ${REESSAYER}`
  return REPONSES_SERVEUR[statut] ?? `Le serveur a refusé l’opération (code ${statut}).`
}

/** Vrai pour un refus formulé par l'application elle-même, par exemple « attendez la fin de… ».
 *  Une panne réseau ou une réponse du serveur arrive avec un autre type d'erreur. */
export function estRefusApplication(raison: unknown): boolean {
  const brut = raison instanceof Error ? raison.message : typeof raison === 'string' ? raison : ''
  return /Error invoking remote method '[^']+':\s*Error:/.test(brut)
}

/** Affiche une erreur attendue en conservant son détail utile. */
export function afficherErreurGlobale(raison: unknown, contexte?: string): string {
  const detail = nettoyerMessage(raison)
  const message = contexte ? `${contexte} : ${detail}` : detail
  contexteErreurGlobale = contexte
  erreurGlobale.value = message
  return message
}

/** Les erreurs des boutons Vue doivent aussi être visibles dans l’application. */
export function installerErreursVue(app: App): void {
  app.config.errorHandler = (erreur) => {
    console.error(erreur)
    afficherErreurGlobale(erreur)
  }
}

let installe = false

/** À appeler UNE fois au démarrage du renderer (main.ts). Sans effet multiple. */
export function installerErreursGlobales(): void {
  if (installe) return
  installe = true
  window.addEventListener('unhandledrejection', (ev) => {
    // On n'appelle PAS preventDefault : la trace reste visible en console dev.
    afficherErreurGlobale(ev.reason)
  })
}
