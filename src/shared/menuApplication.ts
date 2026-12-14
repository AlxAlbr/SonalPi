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
}
