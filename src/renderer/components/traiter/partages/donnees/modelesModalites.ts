/** Liste de modalités prête à l'emploi. */
export interface ModeleModalites {
  cle: string
  nom: string
  libs: string[]
}

/** Modèles fournis avec l'application ; ceux que l'utilisateur importe vivent dans son profil. */
export const MODELES_MODALITES: ModeleModalites[] = [
  { cle: 'sexe', nom: 'Sexe', libs: ['Homme', 'Femme', 'Autre'] },
  {
    cle: 'age5',
    nom: 'Age en classes de 5',
    libs: ['Moins de 20 ans', '20-24 ans', '25-29 ans', '30-34 ans', '35-39 ans', '40-44 ans', '45-49 ans', '50-54 ans', '55-59 ans', '60-64 ans', '65 ans et plus'],
  },
  {
    cle: 'age10',
    nom: 'Age en classes de 10',
    libs: ['Moins de 18 ans', '18-24 ans', '25-34 ans', '35-44 ans', '45-54 ans', '55-64 ans', '65 ans et plus'],
  },
  {
    cle: 'pcs1',
    nom: 'PCS Niveau 1',
    libs: [
      '1 - Agriculteurs exploitants',
      '2 - Artisans, commerçants et chefs d’entreprise',
      '3 - Cadres et professions intellectuelles supérieures',
      '4 - Professions intermédiaires',
      '5 - Employés',
      '6 - Ouvriers',
      '7 - Autre',
    ],
  },
  {
    cle: 'pcs2',
    nom: 'PCS Niveau 2',
    libs: [
      '10 - Exploitants de l’agriculture, sylviculture, pêche et aquaculture',
      '21 - Artisans',
      '22 - Commerçants et assimilés',
      '23 - Chefs d’entreprise de plus de 10 personnes',
      '31 - Professions libérales',
      '33 - Cadres administratifs et techniques de la fonction publique',
      '34 - Professeurs et professions scientifiques supérieures',
      '35 - Professions de l’information, de l’art et des spectacles',
      '37 - Cadres des services administratifs et commerciaux d’entreprise',
      '38 - Ingénieurs et cadres techniques d’entreprise',
      '42 - Professions de l’enseignement primaire et professionnel, de la formation continue et du sport',
      '43 - Professions intermédiaires de la santé et du travail social',
      '44 - Ministres du culte et religieux consacrés',
      '45 - Professions intermédiaires de la fonction publique (administration, sécurité)',
      '46 - Professions intermédiaires administratives et commerciales des entreprises',
      '47 - Techniciens',
      '48 - Agents de maîtrise (hors maîtrise administrative)',
      '52 - Employés administratifs de la fonction publique, agents de service et auxiliaires de santé',
      '53 - Policiers, militaires, pompiers, agents de sécurité privée',
      "54 - Employés administratifs d'entreprise",
      '55 - Employés de commerce',
      '56 - Personnels des services directs aux particuliers',
      '62 - Ouvriers qualifiés de type industriel',
      '63 - Ouvriers qualifiés de type artisanal',
      '64 - Conducteurs de véhicules de transport, chauffeurs-livreurs, coursiers',
      '65 - Conducteurs d’engins, caristes, magasiniers et ouvriers du transport (non routier)',
      '67 - Ouvriers peu qualifiés de type industriel',
      '68 - Ouvriers peu qualifiés de type artisanal',
      '69 - Ouvriers agricoles, des travaux forestiers, de la pêche et de l’aquaculture',
    ],
  },
  {
    cle: 'statut',
    nom: "Statut d'activité",
    libs: ['Étudiant', 'Travailleur à temps plein', 'Travailleur à temps partiel', 'Chômeur', 'Retraité', 'Autre'],
  },
]
