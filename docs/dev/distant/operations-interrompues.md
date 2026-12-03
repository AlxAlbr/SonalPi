# Opérations interrompues : avertir et guider

Une opération distante peut modifier plusieurs fichiers. Si elle s’interrompt,
les étapes enregistrées restent en place. Retirer un verrou ne suffit donc pas
à rétablir un état cohérent.

## Comportement de l’interface

- Un bandeau « Modifications à terminer » reste visible hors de l’accueil,
  sans devoir chercher dans chaque onglet.
- Il donne accès au suivi des locuteurs, des thématiques, de l’import de
  correspondances et des modifications de pseudonymes.
- Un ajout de variante ou un enregistrement d’entretien dont le résultat est
  inconnu propose de vérifier l’enregistrement par l’actualisation habituelle.
- Consulter le suivi ne reprend aucune écriture. Les confirmations existantes
  sont conservées. Les contrôles d’accès et de cohérence restent inchangés.
- Un suivi illisible reste signalé. Son détail technique est replié dans
  « Informations pour l’assistance ».
- Les erreurs des actions Vue sont affichées dans la bannière d’erreur globale,
  en complément des rejets de promesses non interceptés.

La préparation d’un renommage peut être annulée sans renommer les locuteurs.
Pendant son enregistrement et les corrections des locuteurs, un voile d’attente
empêche de naviguer ailleurs. Une interruption extérieure reste possible :
le suivi reste nécessaire.

## Fonctionnement

`corpus:operationsAterminer` lit les suivis du contexte distant courant,
sans requête réseau ni modification des données. Chaque lecture est isolée :
un suivi illisible ne masque pas les autres. Aucun contenu d’entretien ou de
journal privé n’est envoyé dans le bilan, hormis le message d’une erreur de
lecture destiné à l’assistance.

Le preload ne signale que les opérations pouvant créer ou résoudre un suivi,
y compris leurs échecs. Leur liste explicite est dans
`src/preload/operationsAvecSuivi.ts` : corrections des locuteurs, opérations sur
les thématiques, imports, pseudonymes et publications d’entretiens, notamment.
Les aperçus de reprise pouvant vérifier un envoi précédent sont aussi inclus.
Les simples lectures, les nouveaux aperçus et les sauvegardes locales de
l’entretien ne déclenchent pas ce bilan.

Une actualisation distante réussie ne déclenche une relecture que si un suivi
était déjà connu. Son échec déclenche une vérification pour détecter une
opération qui en empêcherait le déroulement. Une fois le suivi résolu,
les actualisations réussies cessent de relire le bilan.

Le renderer regroupe ces notifications et relit le bilan après l’attente en
cours. La lecture du bilan ne se notifie pas elle-même. La vérification à
l’ouverture d’un corpus distant et le bouton de vérification restent disponibles.
Aucun sondage périodique ni rejeu automatique n’est ajouté.
L’actualisation automatique attend la résolution des suivis qui demandent un
choix utilisateur. Une tentative d’actualisation pendant une correction des
locuteurs ou un import en attente explique où continuer, sans déclarer à tort
le corpus hors ligne.

Les réponses d’un ancien corpus sont écartées au changement de destination.
Les suivis sont relus à la réouverture d’un corpus distant. Les corpus locaux
conservent leurs mécanismes de récupération existants.

## Limites volontaires

Cette amélioration ne supprime pas les suspensions nécessaires et n’ajoute
pas de consultation contournant les gardes d’ouverture. Elle rend leur cause
visible et mène aux outils de reprise existants. Elle ne force aucun verrou,
ne lance pas de retour arrière et ne choisit pas à la place de l’utilisateur.
