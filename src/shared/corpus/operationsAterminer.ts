export type TypeOperationAterminer = 'locuteurs' | 'themes' | 'import' | 'renommage' | 'dissociation' | 'suppression' | 'retrait' | 'ajout-variante' | 'publication'

export interface OperationAterminer {
  type: TypeOperationAterminer
  titre: string
  destination: 'locuteurs' | 'themes' | 'anon' | 'import' | 'actualiser'
  verificationImpossible?: boolean
  detail?: string
}

export const operationsAterminer: Record<TypeOperationAterminer, Pick<OperationAterminer, 'titre' | 'destination'>> = {
  locuteurs: { titre: 'Modification des locuteurs', destination: 'locuteurs' },
  themes: { titre: 'Modification des thématiques', destination: 'themes' },
  import: { titre: 'Import de correspondances', destination: 'import' },
  renommage: { titre: 'Changement de pseudonyme', destination: 'anon' },
  dissociation: { titre: 'Séparation des pseudonymes entre entretiens', destination: 'anon' },
  suppression: { titre: 'Suppression d’une règle de pseudonymisation', destination: 'anon' },
  retrait: { titre: 'Retrait d’une variante de pseudonyme', destination: 'anon' },
  'ajout-variante': { titre: 'Ajout d’une variante de pseudonyme', destination: 'actualiser' },
  publication: { titre: 'Enregistrement d’un entretien', destination: 'actualiser' },
}
