import type { Interligne } from './affichageTexte'

/** Disponibilité des commandes selon le travail affiché dans l’application. */
export interface EtatMenuApplication {
  travail: boolean
  naviguer: boolean
  enregistrer: boolean
  sauvegarder: boolean
  renommer: boolean
  /** Le corpus ouvert est local et peut être copié sur Nextcloud ou GitLab. */
  convertirDistant: boolean
  /** Le corpus ouvert est en ligne et peut être copié sur le poste. */
  convertirLocal: boolean
  exporter: boolean
  exporterEntretien: boolean
  ongletsEntretien: boolean
  ajouter: boolean
  trier: boolean
  trierContenu: boolean
  /** Réglages du texte de l’entretien affiché, null hors d’un entretien. */
  affichageTexte: { taille: number; interligne: Interligne } | null
}

export const MENU_ACCUEIL: EtatMenuApplication = {
  travail: false,
  naviguer: true,
  enregistrer: false,
  sauvegarder: false,
  renommer: false,
  convertirDistant: false,
  convertirLocal: false,
  exporter: false,
  exporterEntretien: false,
  ongletsEntretien: false,
  ajouter: false,
  trier: false,
  trierContenu: false,
  affichageTexte: null,
}
