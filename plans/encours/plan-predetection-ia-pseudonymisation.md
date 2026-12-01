# Plan — prédétection IA pour la pseudonymisation du corpus

> Statut : version d’essai raccordée et testée en local, GitLab et Nextcloud.
> Simplification des lectures et protections à réaliser : les entretiens sont seulement lus,
> seules les règles corpus sont écrites. La section E décrit la nouvelle cible, pas le code actuel.
> Recette sur l’instance Open WebUI cible et évaluation du modèle réel encore à faire.
> Branche de travail : `testIaPseudo`, issue de `baseV2`.
> Première livraison : pipeline simple via Open WebUI, propositions de pseudonymes,
> création directe des nouvelles règles valides après lancement explicite de l’analyse,
> bilan court en trois rubriques, aucune application automatique aux occurrences.

## 1. Objectif et décisions retenues

Ajouter un bouton **Prédétecter avec l’IA**, à côté d’**Actualiser** dans la
pseudonymisation du corpus. L’utilisateur configure un endpoint Open WebUI et un
modèle, sélectionne les entretiens et lance une analyse. Les nouvelles règles valides
sont créées directement, sans revue préalable obligatoire, puis un bilan court est affiché.

La valeur ajoutée recherchée n’est pas seulement une reconnaissance classique des
noms de personnes, lieux et organisations. Le modèle doit aussi repérer des éléments
identifiants moins évidents : fonction rare, parcours singulier, événement local,
association de caractéristiques, formulation permettant de retrouver une personne.
Les tiers cités sont concernés comme les participants.

Décisions retenues :

- endpoint fourni par une instance Open WebUI ;
- fenêtre contextuelle du modèle renseignée par l’utilisateur, en tokens ;
- découpage des textes trop longs en fonction de ce budget ;
- proposition d’un pseudonyme ou d’une généralisation dès la première version ;
- création directe des nouvelles règles valides, y compris celles classées **À examiner** ;
- bilan rapide : **À remplacer**, **À examiner**, **Examiné mais non retenu** ;
- contrôle humain au niveau des occurrences, sans double validation systématique ;
- aucune pose d’annotation par le pipeline IA : les nouvelles correspondances
  apparaissent **À anonymiser** dans le fonctionnement habituel ;
- pipeline simple initialement, sans agent outillé ni recherche web ;
- désambiguïsation contextuelle des entités homonymes prévue dans une étape ultérieure.

La création d’une règle et la confirmation de ses occurrences sont deux gestes
séparés. Créer une règle ne signifie pas appliquer son pseudonyme partout.
Le dispositif ne garantit ni l’exhaustivité du repérage ni l’anonymat du corpus.

Principe de protection retenu : **photographie de lecture des entretiens sélectionnés,
transaction d’écriture sur les seules règles corpus**. Aucune protection d’entretien
comparable à une opération de réécriture n’est nécessaire. Une correction ultérieure
d’une transcription n’invalide pas une proposition issue du texte effectivement analysé ;
les occurrences seront recherchées et confirmées dans leur état courant.

## 2. Appuis dans l’existant

Documentation de référence :

- `docs/dev/traiter/pseudonymisation/README.md` ;
- `docs/dev/traiter/pseudonymisation/corpus.md` ;
- `docs/dev/traiter/pseudonymisation/fournisseurs.md`.

Points d’intégration :

- `src/renderer/components/traiter/corpus/PseudonymisationCorpus.vue` : bouton et bilan ;
- `src/shared/corpus/definitionsAnon.ts` : validation des définitions ;
- `src/shared/corpus/reglesAnon.ts` : création et collisions d’alias ;
- `src/shared/corpus/scanAnon.ts` : recherche et états des occurrences ;
- `src/main/corpusStore.ts` et chemins fournisseurs : écriture selon les contrats existants ;
- `src/main/distant/coffre.ts` : mécanisme de protection des secrets à étudier pour réemploi.

Une règle corpus contient des alias, un ou deux pseudonymes et une catégorie
facultative. Plusieurs alias ne peuvent pas être combinés avec deux variantes.
Le premier pipeline propose un seul remplacement par proposition. Le modèle existant
permet déjà de traiter deux homonymes avec une règle à un alias et deux variantes :
`Jean → [Paul, Marc]`, puis choix manuel de la variante pour chaque occurrence.
Cette règle ne signifie pas que les deux personnes ont été fusionnées en une identité.

La création d’une règle n’écrit que sa définition. Le scan est une lecture et les
annotations ne sont posées que par les actions explicites existantes.

Attention : le moteur de création peut renvoyer une règle déjà existante lorsqu’un
alias est déjà couvert. Le bilan doit distinguer création, règle déjà
présente et conflit ; ne pas annoncer un pseudonyme IA enregistré s’il ne l’a pas été.

### Inspiration anonymagenttest

Le projet `/home/belignem/Vscode/anonymagenttest` distingue identification,
localisation vérifiée, évaluation du risque et proposition de transformation.
Les étapes centrales examinées sont encore des squelettes non implémentés.
Ce chantier reprend donc des principes de conception, pas un moteur opérationnel.
Il ne dépend ni de son SDK agentique ni de ses recherches web.

## 3. Périmètre de la première livraison

### Inclus

- configuration locale du service et test de connexion explicite ;
- sélection d’entretiens, texte source des transcriptions uniquement ;
- détection contextuelle de candidats directs et indirects ;
- remplacement proposé : pseudonyme naturel, balise ou généralisation ;
- preuves textuelles exactes et justification courte ;
- contrôle déterministe des preuves, dédoublonnage technique et collisions ;
- création directe des nouvelles règles valides, sans revue préalable obligatoire ;
- bilan synthétique en trois rubriques, détails et corrections facultatifs ;
- progression, annulation et bilan des résultats partiels ;
- prise en compte des fournisseurs local, GitLab et WebDAV sans contourner leurs gardes.

### Exclus

- application automatique aux occurrences ou réécriture du texte source ;
- recherche web, évaluation « intrus motivé » et agents autonomes ;
- résolution automatique des identités entre entretiens ;
- modification des locuteurs, personnes, exceptions ou définitions locales ;
- analyse des médias, titres, commentaires, notes et variables ;
- suppression automatique de passages ;
- persistance d’un historique détaillé des analyses et des refus ;
- remplacement du modèle natif de pseudonymisation.

Une situation identifiante sans remplacement textuel simple doit pouvoir être
signalée **À examiner**, sans être forcée dans une règle corpus inadaptée.

## 4. Configuration Open WebUI et confidentialité

### Paramètres

- URL de base de l’API Open WebUI ;
- clé d’accès API selon la configuration de l’instance ;
- identifiant du modèle ;
- fenêtre contextuelle déclarée, en tokens ;
- budget de sortie réservé et délai maximum, avec valeurs initiales explicites.

Définir sans ambiguïté le format de l’URL saisie et la construction des routes.
Vérifier sur l’instance cible le contrat de complétion, généralement
`/api/chat/completions`, l’authentification, les modèles disponibles et les paramètres
acceptés. Ne pas supposer que toutes les options OpenAI sont prises en charge.
Si la liste des modèles est inaccessible, permettre la saisie manuelle de l’identifiant.
Une réponse JSON demandée au modèle reste validée localement, même si le serveur
annonce un mode structuré.

Le test de connexion utilise un message synthétique, jamais un extrait du corpus.
Afficher le service, le modèle et les limites configurées avant l’envoi des données.

### Protection

- requêtes effectuées par le main ; clé jamais renvoyée au renderer ;
- paramètres et clé hors du corpus, des dépôts et des exports ;
- secret protégé par le coffre disponible, ou conservé en mémoire si aucun stockage
  sûr n’est disponible ; pas de stockage en clair en solution de repli ;
- HTTPS par défaut ; HTTP limité à un usage local ou accepté explicitement avec avertissement ;
- ne pas transmettre la clé à une autre origine lors d’une redirection ;
- aucun journal contenant transcription, remplacement, réponse brute ou clé ;
- limites de taille des requêtes, réponses et collections retournées ;
- résultats rendus comme texte, sans exécution de HTML ni d’instructions du modèle.

Avant chaque analyse, expliquer que les transcriptions sélectionnées seront envoyées
à l’instance indiquée et, selon son paramétrage, au fournisseur du modèle.
L’hébergement d’Open WebUI ne prouve pas que l’inférence est locale ni qu’aucune donnée
n’est conservée. L’utilisateur doit connaître les conditions de son service.

Le texte d’entretien est une donnée non fiable : il peut contenir des instructions
apparentes. Aucun outil, accès fichier, recherche web ou autre capacité n’est donné
au modèle. Utiliser un modèle de conversation sans outils ni enrichissements ; vérifier
la configuration de l’instance, car des fonctions serveur peuvent ajouter des traitements.

## 5. Parcours utilisateur

1. Cliquer sur **Prédétecter avec l’IA**.
2. Configurer ou vérifier le service, le modèle et le budget contextuel.
3. Choisir les entretiens ; afficher les exclusions et les limites de l’analyse.
4. Confirmer l’envoi et la création des nouvelles règles, puis lancer l’analyse.
5. Suivre la progression par entretien et fragment ; pouvoir annuler.
6. Le code vérifie les résultats et crée directement les nouvelles règles valides.
7. Lire le bilan court : **À remplacer**, **À examiner**, **Examiné mais non retenu**.
8. Ouvrir facultativement les détails, notamment pour les éléments **À examiner**.
9. Revenir au panneau habituel pour vérifier les occurrences **À anonymiser** et les appliquer.

Ne pas lancer une analyse silencieusement lors de l’ouverture du panneau.
Respecter la garde existante sur les changements non validés avant d’ouvrir ce parcours.
Le bilan reste disponible en mémoire dans le dialogue. La première version ne le
reprend pas après fermeture du dialogue ; les règles créées, elles, sont enregistrées.
Fermer le bilan ne supprime pas ces règles. Les éléments non retenus ne sont pas
mémorisés durablement : une nouvelle analyse peut les reproposer.

## 6. Pipeline simple

```text
Sélection et photographie des textes sources
  → plan de fragments compatible avec le budget du modèle
  → un appel structuré par fragment : repérage + remplacement proposé
  → validation du JSON et vérification locale des preuves
  → dédoublonnage technique et comparaison aux définitions existantes
  → création directe des nouvelles règles valides, sans écrasement des définitions
  → bilan court en trois rubriques, détails facultatifs
  → scan existant : occurrences à confirmer manuellement
```

### 6.1 Lecture des sources

À l’ouverture du dialogue, lire seulement les métadonnées nécessaires au choix des
entretiens. Au lancement confirmé, lire une fois les transcriptions sélectionnées via
les chemins autorisés, sans média ni annexe, et conserver leur photographie en mémoire.
Associer chaque texte à l’entretien, au corpus et à l’exécution ; une empreinte éventuelle
identifie la version analysée, sans servir à exiger qu’elle soit encore courante à la fin.

Un entretien ouvert n’est pas bloqué systématiquement. Analyser sa version enregistrée
ou publiée, en l’indiquant clairement ; pour les changements non enregistrés, proposer
si utile une sauvegarde, sans imposer la fermeture de l’entretien. Ne pas envoyer des
modifications locales non enregistrées à l’insu de l’utilisateur.

Les preuves sont vérifiées dans la photographie effectivement envoyée au modèle.
Ne pas verrouiller les entretiens, ne pas les relire tous après l’analyse et ne pas
exiger leur immutabilité jusqu’à la création des règles. Une nouvelle règle peut
n’avoir plus aucune occurrence si le texte a changé entre-temps : ce n’est pas un échec
de transaction. Le bilan décrit les versions analysées, pas leurs corrections ultérieures.

À l’enregistrement, relire et protéger les règles corpus contre les doublons et les
écrasements. Un changement de corpus invalide l’exécution ; une simple modification
ou un téléchargement plus récent d’un entretien ne l’invalide pas.

### 6.2 Fenêtrage et tokens

Calculer un budget total comprenant instructions, données de contexte, texte source,
structure des messages et sortie réservée, avec une marge de sécurité.
La fenêtre déclarée ne correspond donc pas au seul volume de transcription.

Utiliser un tokenizer réellement compatible lorsqu’il est disponible ; sinon afficher
que le comptage est estimé et employer une estimation conservatrice testée, notamment
sur le français. Ne pas présenter un ratio caractères/tokens comme une garantie.

Privilégier les frontières de tours de parole ou de paragraphes ; prévoir un
chevauchement borné pour les éléments coupés à une frontière. Garder la correspondance
entre fragment et texte source, sans altérer ce dernier.

Pas de troncature silencieuse : erreur explicite si le budget est insuffisant,
redécoupage borné après un refus de contexte, signalement d’une sortie tronquée.
L’analyse initiale est séquentielle pour limiter charge, coût et complexité.
Le découpage perd une partie du contexte global : cette limite est visible dans le bilan.

### 6.3 Repérage et proposition de remplacement

Un seul appel par fragment réalise les deux tâches pour commencer.
Le prompt demande notamment :

- identifiants directs : personnes, coordonnées, lieux précis et organisations ;
- quasi-identifiants rares : fonction, formation, trajectoire, événement, dates ;
- combinaisons localement visibles pouvant rendre une personne reconnaissable ;
- protection des tiers et distinction entre mention banale et indice identifiant ;
- remplacement préservant autant que possible le sens utile à l’enquête ;
- aucune invention d’extrait et aucune fusion d’identités fondée seulement sur un prénom.

Une proposition contient au minimum :

- extrait exact à rechercher ;
- catégorie ;
- classement **À remplacer**, **À examiner** ou **Examiné mais non retenu** ;
- remplacement proposé pour les candidats retenus et textuellement remplaçables ;
- raison courte de la décision, accessible dans les détails ;
- preuve et contexte vérifiés par le code, accessibles à la demande ;
- éventuel groupe de signalement reliant plusieurs indices d’une même situation.

L’entretien et le fragment sont attribués par le code, pas choisis par le modèle.
Les identifiants métier et les règles sont également créés par l’application.
En V1, préférer une chaîne exacte par proposition plutôt qu’un regroupement d’alias
supposant déjà une résolution d’identité.

Pour une combinaison d’indices éloignés, conserver plusieurs preuves reliées par un
signalement. Ne pas fabriquer une chaîne concaténée absente du texte ni retirer
systématiquement toutes les informations sensibles : leur sens analytique doit rester
un choix humain. Une donnée sensible n’est pas automatiquement un identifiant.

### 6.4 Validation déterministe

- valider schéma, types, tailles et nombre de propositions ;
- retrouver les preuves dans la photographie du texte envoyé, avec le moteur de recherche existant ;
- ne jamais faire autorité avec des offsets calculés par le modèle ;
- vérifier les plages réelles et gérer les correspondances multiples ;
- accepter seulement une normalisation dont le lien avec le texte source est prouvé ;
- isoler les extraits introuvables dans les avertissements, sans les rendre créables ;
- distinguer preuve observée dans un fragment et occurrences retrouvées dans le corpus ;
- vérifier que le remplacement est non vide, différent du texte initial et compatible
  avec les contraintes de définition et de recherche actuelles.

Un extrait valide ne prouve pas que toutes ses occurrences désignent la même personne.
L’interface ne présente donc pas les correspondances textuelles comme des identités.
Les chevauchements de fragments sont dédoublonnés par provenance et plage vérifiées.

### 6.5 Rapprochement et collisions

Comparer les propositions aux règles corpus courantes avant création. Les définitions
locales connues dans les sources analysées peuvent signaler un conflit à examiner, sans
inventaire obligatoire des autres entretiens ni prétention de vérifier toutes les portées
locales du corpus. Une source hors sélection indisponible ne doit pas bloquer toute création.
Aucune annotation locale n’est promue, fusionnée ou rattachée implicitement à une règle.
Ne pas envoyer toute la table de correspondance au modèle par défaut : elle est sensible
et consomme du contexte. Réutiliser côté application les définitions pertinentes quand
la correspondance est non ambiguë, sans changer leur remplacement.

Distinguer : nouvelle proposition, doublon technique, définition déjà présente,
remplacements concurrents et collision de portée. Les collisions de pseudonymes entre
règles sont signalées ; elles ne justifient aucune fusion d’identité.

Ne pas assimiler automatiquement deux mentions de « Jean » à une même personne.
Deux référents distincts peuvent partager une règle `Jean → [Paul, Marc]` : les deux
pseudonymes sont les variantes déjà prises en charge par le modèle natif, et
l’utilisateur choisit la bonne variante pour chaque occurrence lors de l’application.
Il n’est donc pas nécessaire de créer deux règles portant le même alias.

Le pipeline simple ne déduit pas encore cette répartition des référents. Pour une
même chaîne avec plusieurs remplacements proposés, présenter le désaccord à l’utilisateur,
sans conserver arbitrairement la première réponse ni conclure à une identité unique.
Un détail facultatif du bilan peut permettre de résoudre le désaccord avec deux
variantes explicitement choisies, sans en appliquer aucune.
Au-delà de deux variantes, ou si plusieurs alias sont également nécessaires, signaler
la limite actuelle et laisser le cas à examiner, sans tronquer la proposition.

### 6.6 Création et états des occurrences

Après le lancement explicite de l’analyse, l’étape d’enregistrement crée directement
les nouvelles règles valides classées **À remplacer** ou **À examiner**. Un candidat
classé **Examiné mais non retenu** ne crée pas de règle. Un signalement sans remplacement
simple reste **À examiner**, sans création forcée. Aucun alias n’est ajouté à une règle
existante et aucune décision textuelle n’est modifiée.
Revalider dans le main le corpus visé, les demandes, les réglages confirmés et
l’annulation, puis comparer aux règles fraîchement lues dans la commande d’écriture
protégée du fournisseur. Conserver une écriture en lot, sans verrou ni écriture sur
les entretiens. Ne pas refuser le lot pour une simple évolution du contenu ou de la
liste des entretiens ; cette liste n’est pas une cible de l’opération.
Un lot doit avoir un bilan par élément ; aucun succès global ne masque un refus partiel.
Une nouvelle tentative ne recrée pas une règle déjà écrite.

Pour les nouvelles correspondances sans décision antérieure, le scan affiche
**À anonymiser**. Les décisions déjà présentes, exceptions, inclusions et définitions
locales gardent leur fonctionnement : ne pas les réinitialiser pour obtenir ce libellé.
Une nouvelle règle peut retrouver des occurrences en dehors des entretiens analysés :
l’indiquer avant création et conserver la confirmation manuelle de chaque occurrence.

## 7. Bilan rapide, sans revue préalable obligatoire

### Présentation principale

Afficher une phrase de résultat puis trois compteurs avec listes repliées :

```text
18 règles créées · 6 entretiens analysés

À remplacer                 12
À examiner                   6
Examiné mais non retenu       4

Les occurrences restent à confirmer dans le panneau de pseudonymisation.
```

Ces chiffres sont illustratifs. Les compteurs portent sur les éléments dédoublonnés,
pas sur le nombre d’occurrences. Le total de règles réellement créées est calculé à
partir des écritures réussies ; il ne se déduit pas de l’addition des rubriques.
Un élément **À examiner** peut notamment être un signalement sans règle créée.

- **À remplacer** : l’IA considère l’élément comme clairement identifiant et propose
  un remplacement. Les nouvelles règles compatibles sont créées directement.
- **À examiner** : le caractère identifiant ou le remplacement dépend du contexte.
  Les nouvelles règles valides sont également créées directement pour ce premier essai ;
  les signalements et cas bloqués sont distingués dans la liste détaillée.
- **Examiné mais non retenu** : candidat explicitement évalué par l’IA, puis écarté
  comme ne justifiant pas de remplacement. Aucune règle créée pour cet élément.
  « Examiné » désigne ici l’analyse IA, pas une validation humaine déjà effectuée.

Ne pas demander au modèle de dresser un inventaire de tous les mots non identifiants.
La troisième rubrique ne contient que des candidats plausibles explicitement évalués,
avec un extrait vérifiable et une raison courte d’exclusion. Elle reste repliée.
Aucun de ces classements n’est une probabilité garantie ni un état d’annotation natif.

### Détails facultatifs

Ne pas imposer de tableau « Preuves » ni une deuxième relecture complète. Un clic sur
une rubrique ouvre une liste compacte : **élément → remplacement**, ou **élément — non
retenu**. La justification, l’entretien et les extraits vérifiés s’affichent à la demande.
L’utilisateur peut se concentrer sur **À examiner** sans parcourir les autres rubriques.
Les modifications éventuelles de règles créées utilisent les contrôles métier existants.

Les règles déjà présentes, conflits, preuves sans provenance vérifiable, extraits
introuvables dans la photographie analysée et échecs d’enregistrement sont des résultats
techniques distincts du classement de l’IA. Une correction ultérieure du texte n’est
pas, à elle seule, une erreur ni une raison d’écarter une règle proposée.
Ne pas les présenter comme des éléments jugés non identifiants. Si nécessaire, ajouter
une seule ligne d’alerte, par exemple **2 éléments n’ont pas pu être intégrés**, avec
détails repliables. Le bilan d’analyse partielle doit également rester visible.

Les détails techniques restent dans une assistance facultative ; le texte principal
explique ce qui a été créé et ce qui reste à vérifier dans les occurrences.

## 8. Exécution, erreurs et annulation

États distincts : préparation, analyse, enregistrement, bilan, annulé, échec.
Distinguer explicitement un fragment analysé sans proposition d’un fragment échoué,
ignoré ou tronqué. Afficher la couverture réelle, pas seulement le nombre de candidats.

Prévoir : authentification refusée, modèle absent, API incompatible, limite de contexte,
quota ou limitation de débit, délai dépassé, JSON invalide et serveur indisponible.
Limiter les relances réseau et les réparations de JSON ; aucune boucle non bornée.
Un arrêt annule les requêtes locales et empêche l’envoi des fragments suivants ; il ne
prétend pas effacer un texte déjà reçu par le serveur.

Les résultats vérifiés déjà reçus peuvent être examinés après une interruption, avec
un statut d’analyse partielle impossible à confondre avec une analyse complète.
Les diagnostics éventuels ne conservent que compteurs, durées et codes d’erreur nettoyés.
Les erreurs serveur sont filtrées car elles peuvent réafficher un extrait envoyé.

## 9. Architecture envisagée

- `src/shared/` : contrats de propositions, budgets, découpage, validation des preuves,
  dédoublonnage technique et classification des conflits ; logique pure et testable ;
- `src/main/` : client Open WebUI injectable, lecture des sources, orchestration,
  annulation, gestion du secret et création via les services existants ;
- pont IPC : intentions validées, résultats et progression bornés ; aucune clé exposée ;
- `src/renderer/` : configuration, choix du périmètre, progression et bilan court.

Les propositions restent des données temporaires distinctes de `RegleAnon`.
Pas de changement du format natif pour la première livraison.
Les noms de fichiers précis seront fixés au raccordement après lecture des contrats IPC
et des trois fournisseurs.

## 10. Étapes de réalisation

### Version d’essai livrée

Cette section décrit le code livré avant la simplification décidée en section E.
Les inventaires complets répétés, exclusions des entretiens ouverts et contrôles de
fraîcheur finale mentionnés ici sont des comportements à retirer, pas la nouvelle cible.
Les cases cochées de A à D décrivent cet état livré ; leur adaptation reste suivie en E.

Fichiers créés :

- `src/shared/predetection/types.ts` : configuration publique, propositions, preuves,
  progression et erreurs affichables sans contenu serveur ;
- `src/shared/predetection/fenetres.ts` : contrat de configuration, instructions,
  budgets et découpage avec chevauchement et offsets sources ;
- `src/shared/predetection/propositions.ts` : validation stricte du JSON, preuves vérifiées,
  signalements, dédoublonnage technique et comparaison aux définitions existantes ;
- `src/main/predetection/clientOpenWebUI.ts` : client injectable sans outils, requête
  synthétique de connexion, réponses bornées, annulation et délai couvrant la lecture ;
- `src/main/predetection/analyser.ts` : photographies des textes, orchestration séquentielle,
  résultats partiels, sources vides explicites et contrôle de fraîcheur textuelle ;
- `src/main/predetection/reglages.ts` : réglages du profil, chiffrement ou clé en session ;
- `src/main/predetection/service.ts`, `bilan.ts` : autorité main, trois classements,
  contrôles frais et création directe du lot via l’import de définitions existant ;
- `src/shared/predetection/api.ts` : contrat IPC public sans secret ;
- `src/renderer/components/traiter/corpus/PredetectionIA.vue` : configuration,
  sélection, confirmation d’envoi, progression et bilan repliable ;
- bouton intégré dans `PseudonymisationCorpus.vue`, pont preload et gardes des fournisseurs ;
- tests unitaires dédiés, fixture synthétique avec fonction rare, deux scénarios Electron
  avec faux Open WebUI HTTP et qualifications GitLab/Nextcloud réelles avec modèle simulé.

Choix conservateurs : URL de base terminée par `/api`, HTTPS recommandé, HTTP sur boucle
locale ou autorisé explicitement avec avertissement, estimation d’un token par octet UTF-8
du JSON des messages avec réserve
de protocole et marge de 10 %. Cette estimation n’est pas un tokenizer du modèle et
réduit volontairement la taille des fragments. Le contexte ajouté côté serveur reste
hors de la mesure : la configuration de l’instance doit être vérifiée.

Les réponses JSON invalides sont signalées, pas réparées automatiquement. Un refus de
contexte permet deux niveaux de subdivision, sans boucle non bornée. Les autres refus du
service arrêtent les envois suivants ; une réponse invalide ou tronquée permet d’examiner
les résultats des autres fragments. Aucun réessai réseau automatique supplémentaire.

La clé est chiffrée avec le trousseau sûr du poste ou reste seulement en session.
Les trois classements sont demandés au modèle et validés strictement. Le main relit les
publications selon le fournisseur, vérifie les définitions locales, brouillons et décisions
indépendantes, puis utilise uniquement l’ajout de nouvelles définitions. Les empreintes des
règles et des membres sont revérifiées dans la transaction de définitions. Une révision
opaque des réglages empêche une autre fenêtre de changer le destinataire confirmé.
Un enregistrement non confirmé est affiché comme tel, sans prétendre qu’aucune règle
n’a été créée si la publication a pu aboutir.

La fraîcheur des textes est contrôlée par l’inventaire de fin d’analyse ; la transaction de
définitions ne verrouille pas atomiquement tous les entretiens distants contre une modification
ultérieure par un tiers. Cela ne pose aucune décision textuelle : les occurrences restent à
confirmer. La désambiguïsation et la répartition des homonymes ne sont pas automatisées.

Vérifications effectuées : typage, compilation, 269 tests unitaires et de régression ciblés,
trois scénarios Electron réussis (dont deux avec faux Open WebUI), une qualification GitLab et deux
qualifications Nextcloud (A et B) réussies sur les serveurs réels préparés par l’outil dédié.
Aucun appel à un modèle réel ; l’endpoint de l’utilisateur reste à configurer et qualifier.
Documentation : `docs/dev/traiter/pseudonymisation/predetection-ia.md` et section dédiée dans
`docs/user/traiter/pseudonymiser.html`.

### A — Contrat et service Open WebUI

- [ ] Confirmer URL, authentification, modèle et paramètres de l’instance cible.
- [x] Définir configuration locale et protection du secret.
- [x] Implémenter le client injectable et le test de connexion synthétique.
- [x] Définir les contrats de propositions et d’exécution.

### B — Pipeline pur et orchestration

- [x] Photographier les sources et calculer les budgets avec réserves.
- [x] Découper et conserver les correspondances aux textes sources.
- [x] Écrire le prompt de détection contextuelle et de remplacement.
- [x] Valider les réponses, vérifier les preuves et dédoublonner les chevauchements.
- [x] Comparer aux définitions existantes sans résolution d’identité implicite (helper pur).
- [x] Ajouter progression, annulation, erreurs partielles et contrôle de fraîcheur textuelle.
- [x] Raccorder les lectures autorisées et l’inventaire frais des définitions selon le fournisseur.
- [x] Invalider les exécutions lors d’un changement de corpus ou d’une fermeture.
- [x] Ajouter le redécoupage borné après un refus de contexte et décider des relances.

### C — Interface et création des règles

- [x] Ajouter le bouton à côté d’Actualiser.
- [x] Réaliser configuration, sélection et confirmation d’envoi.
- [x] Étendre contrat, prompt et tests aux trois classements du bilan.
- [x] Créer directement les nouvelles règles valides retenues via les chemins existants.
- [x] Réaliser le bilan avec trois compteurs, listes repliables et détails facultatifs.
- [x] Distinguer classement IA, règles effectivement créées et obstacles techniques.
- [x] Rafraîchir le scan sans poser d’annotation.

### D — Qualification et documentation

- [x] Constituer un petit corpus synthétique annoté avec identifiants rares.
- [x] Tester le pipeline sans réseau avec un faux client déterministe.
- [ ] Effectuer une recette Open WebUI explicite, sans données privées.
- [x] Vérifier local, GitLab et WebDAV ainsi que les changements concurrents.
- [x] Documenter réglages, envois de données, limites et confirmation manuelle.

### E — Lecture seule des entretiens, protection des règles corpus (à réaliser)

Décision : les entretiens sont des sources lues, pas des cibles d’écriture. Le pipeline
travaille sur leur photographie et ne modifie que les règles corpus. Les protections
contre une réécriture concurrente des entretiens sont donc inutiles ici. Cette décision
remplace le projet de renforcer leur fraîcheur ou de les protéger jusqu’à la publication.

Le code actuel effectue encore trois inventaires complets et bloque les entretiens
ouverts. Les étapes de simplification suivantes restent à réaliser :

- [ ] Alléger la préparation du dialogue : charger seulement les métadonnées et les
  disponibilités utiles, sans lire les transcriptions de tout le corpus.
- [ ] Au lancement, lire une seule fois les entretiens sélectionnés et conserver
  une photographie privée en mémoire. Utiliser les lectures autorisées du fournisseur,
  sans considérer un miroir distant comme une source publiée garantie fraîche.
- [ ] Retirer la relecture complète de fin d’analyse et l’inventaire global obligatoire
  des entretiens non sélectionnés. Les conflits corpus sont contrôlés sur les règles
  courantes ; les conflits locaux connus sont signalés sans inventaire exhaustif.
  Un entretien hors sélection indisponible ne bloque pas la création des règles.
- [ ] Remplacer le contrôle de fraîcheur finale par un contrôle de provenance : les
  extraits doivent exister dans la photographie envoyée au modèle. Aplatir chaque
  source et calculer son empreinte éventuelle une seule fois ; ne pas relire ni
  recalculer son état courant pour chaque proposition dans le bilan.
- [ ] Retirer l’exclusion systématique des entretiens ouverts ou en session locale.
  Indiquer que l’analyse utilise leur version enregistrée ou publiée. Ne pas imposer
  la fermeture ni l’envoi de modifications non enregistrées ; proposer une sauvegarde
  seulement si l’utilisateur souhaite les inclure.
- [ ] Ne pas ajouter de verrou d’entretien, de garde atomique sur les transcriptions
  ni de contrôle d’immutabilité entre lecture et création des règles. Accepter une
  correction, un retrait ou une modification concurrente de la liste des entretiens
  sans invalider toute l’analyse, tant que le corpus visé reste le même.
- [ ] Supprimer la suspension du téléchargement automatique pendant toute la durée
  du dialogue. Une photographie déjà capturée reste indépendante des mises à jour
  du miroir ; garder seulement les protections ponctuelles réellement nécessaires
  à la lecture cohérente et à l’écriture corpus selon les contrats existants.
- [ ] Conserver une garde locale légère contre une transaction de fichiers réellement
  inachevée : suivre le parcours habituel de reprise avant la photographie des sources,
  sans lancer d’audit global ni attendre la fin de l’inférence pour le découvrir.
- [ ] Conserver la transaction d’écriture sur le corpus : base fraîche des règles,
  validation des définitions, absence de doublons et d’écrasement, écriture en un lot,
  droits et préconditions du fournisseur. Retirer le refus fondé sur l’empreinte de
  l’ensemble des membres, qui ne sont pas modifiés par cette opération.
- [ ] Conserver les contrôles du corpus capturé, du propriétaire de l’exécution, du
  service confirmé et de l’annulation, notamment dans la commande d’écriture gardée.
  Un changement de corpus invalide l’exécution, contrairement à une correction de texte.
- [ ] Adapter le bilan et la documentation : couverture des photographies réellement
  analysées, sans garantie sur les corrections ultérieures. Une règle valide peut
  n’avoir plus aucune occurrence ; les occurrences sont recalculées et confirmées
  manuellement au moment de leur application.
- [ ] Adapter les tests : entretien ouvert analysable sans mutation, texte corrigé
  pendant l’inférence sans refus automatique de la règle, absence de relecture finale
  et d’inventaire hors sélection, provenance des extraits, règles concurrentes sans
  écrasement, annulation et changement de corpus. Vérifier également l’absence de
  nouvelle surveillance périodique et mesurer les coûts de lecture séparément de
  l’inférence, sans transformer ces mesures en contrôles systématiques à l’exécution.

Points de code principaux : `src/main/predetection/service.ts`,
`src/main/predetection/bilan.ts`, `src/main/predetection/analyser.ts`,
`src/main/corpusStore.ts`, les adaptateurs de fournisseurs dans `src/main/index.ts`
et `src/renderer/components/traiter/corpus/PredetectionIA.vue`.

## 11. Tests et critères d’acceptation

Tests déterministes :

- budget incluant entrée, instructions et sortie ; français, Unicode et longs paragraphes ;
- couverture de tous les fragments, chevauchement et absence de troncature silencieuse ;
- JSON invalide, réponse trop volumineuse, faux extrait et positions inventées ;
- plusieurs mentions identiques, homonymes, remplacements divergents et faux regroupements ;
- indice rare et combinaison d’indices sans chaîne globale à transformer ;
- règles existantes, collisions d’alias, portées locales, exceptions et inclusions ;
- réponse tardive et changement de corpus refusés ; modification d’entretien après capture acceptée ;
- entretien ouvert analysé sur sa version enregistrée ou publiée, sans écriture ni fermeture imposée ;
- absence de lecture des entretiens hors sélection et de relecture globale après l’inférence ;
- annulation et résultats partiels ;
- création partielle et nouvelle tentative sans doublon ;
- clé absente des IPC, journaux, fichiers corpus et exports.

Critères de sortie :

1. Le service et le périmètre envoyé sont visibles et confirmés.
2. Le modèle propose aussi des éléments identifiants contextuels, pas seulement des noms propres.
3. Toute règle créée a un remplacement validé et au moins une preuve textuelle vérifiée
   dans la photographie effectivement analysée, sans exigence d’immutabilité ultérieure.
4. Aucune annotation, exception, personne, définition locale ni transcription n’est modifiée par l’analyse.
5. Les nouvelles correspondances sans décision apparaissent **À anonymiser**, sans application automatique.
6. Les homonymes ne sont jamais fusionnés comme une identité certaine par simple égalité de chaîne.
7. Échec, résultat vide et analyse incomplète sont distingués.
8. La recette mesure les oublis, faux positifs, mauvaises généralisations et temps de vérification,
   sans exiger une sortie LLM strictement identique à chaque lancement.
9. Aucune revue préalable obligatoire n’est imposée entre l’analyse et la création des règles valides.
10. Le bilan affiche les trois classements sans confondre rejet sémantique et échec technique ;
    son résumé se lit sans ouvrir les extraits ni les justifications.
11. Les protections d’écriture portent sur les règles corpus, jamais sur une réécriture
    fictive des entretiens. Les règles courantes sont revalidées dans la transaction,
    tandis que les preuves restent rattachées à la photographie de lecture.

Les tests courants utilisent un faux endpoint. Tout test réel Open WebUI est volontaire
et distinct des tests automatisés ordinaires. Avant un test GitLab ou Nextcloud réel,
utiliser `preparer_bancs_docker`, sans téléchargement ni reprovisionnement des images.

## 12. Évolutions après le pipeline simple

### Priorité suivante : désambiguïsation contextuelle des homonymes

Introduire une étape entre repérage vérifié et création des propositions finales :

1. regrouper les mentions de même contenu comme candidates, pas comme identités acquises ;
2. comparer leurs contextes, d’abord dans l’entretien puis entre entretiens ;
3. demander au modèle : même référent probable, référents distincts ou indéterminé ;
4. présenter les preuves et le regroupement à confirmer, sans fusion irréversible.

Distinguer explicitement dédoublonnage technique et résolution d’identité.
Des pseudonymes identiques ne sont jamais une preuve d’identité.

Pour deux « Jean » distincts, exploiter la représentation existante : une règle à un
alias et deux variantes, par exemple `Jean → [Paul, Marc]`. L’étape de désambiguïsation
pourra proposer le regroupement des mentions et le choix de variante correspondant ;
la confirmation et l’application restent manuelles. Aucun changement de format natif
n’est requis pour ce cas.

Tester la conservation des deux variantes, leur choix par occurrence et l’absence de
pose automatique de la première variante par le pipeline. Une règle partagée ne doit
pas être présentée comme une identité commune aux deux personnes.

Les limites à étudier séparément sont plus de deux référents nécessitant chacun leur
pseudonyme, ou plusieurs alias combinés à deux variantes. Pour ces cas seulement,
évaluer des décisions locales guidées ou une évolution explicite de la représentation,
avec un contrat et des tests de migration si le format natif change.

### Autres suites possibles

- seconde passe globale sur les combinaisons d’indices éloignés ;
- consolidation et génération cohérente des pseudonymes après résolution des référents ;
- regroupements d’alias validés, mémoire des refus et reprise d’analyse ;
- profils de généralisation adaptés à l’objectif de recherche ;
- audit de réidentification, éventuellement avec recherche externe consentie séparément.

Ces évolutions ne conditionnent pas la première livraison.
