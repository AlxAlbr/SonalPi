/** Disponibilité des commandes selon le travail affiché dans l’application. */
export interface EtatMenuApplication {
  travail: boolean
  naviguer: boolean
  enregistrer: boolean
  sauvegarder: boolean
  renommer: boolean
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
  exporter: false,
  exporterEntretien: false,
  ongletsEntretien: false,
  ajouter: false,
  trier: false,
  trierContenu: false,
}
