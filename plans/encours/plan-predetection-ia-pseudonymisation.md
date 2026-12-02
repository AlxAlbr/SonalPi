# Plan — prédétection IA pour la pseudonymisation du corpus

> Statut : implémentation principale réalisée sur `testIaPseudo`, point d’arrêt documenté en section 10.
> Lecture allégée et application automatique ciblée testées ; scan global du panneau différé à l’action Actualiser.
> Tests locaux, fournisseurs simulés et parcours Electron vérifiés ; détail en section 10.
> Qualifications GitLab et Nextcloud A/B réelles réussies le 2026-12-02 : trois tests, aucun saut, modèle simulé.
> L’analyse ne verrouille pas les entretiens ; seules les écritures ciblées utilisent les gardes natives.
> Recette sur l’instance Open WebUI cible et évaluation du modèle réel encore à faire.
> Branche de travail : `testIaPseudo`, issue de `baseV2`.
> Cible de la première livraison : pipeline simple via Open WebUI, propositions de pseudonymes,
> création directe des nouvelles règles valides après lancement explicite de l’analyse,
> application des occurrences admissibles classées « À remplacer », cas incertains laissés
> « À anonymiser » et bilan court des applications et vérifications restantes.

## 1. Objectif et décisions retenues

Ajouter un bouton **Prédétecter avec l’IA**, à côté d’**Actualiser** dans la
pseudonymisation du corpus. L’utilisateur configure un endpoint Open WebUI et un
modèle, sélectionne les entretiens et lance une analyse. Les nouvelles règles valides
sont créées directement, sans revue préalable obligatoire. Les occurrences admissibles
classées **À remplacer** sont ensuite pseudonymisées automatiquement ; les cas incertains
restent **À anonymiser**. Un bilan court présente le résultat réel.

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
- bilan rapide des occurrences pseudonymisées et à vérifier, avec trois classements
  accessibles : **À remplacer**, **À examiner**, **Examiné mais non retenu** ;
- application automatique ciblée des occurrences admissibles classées **À remplacer**,
  sans deuxième confirmation systématique après le lancement explicite ;
- occurrences **À examiner**, ambiguës ou non appliquées laissées **À anonymiser**,
  sans réinitialiser les décisions déjà présentes ;
- aucune propagation automatique par alias à tout le corpus et aucune réécriture du texte source ;
- pipeline simple initialement, sans agent outillé ni recherche web ;
- désambiguïsation contextuelle des entités homonymes prévue dans une étape ultérieure.

La création d’une règle et l’application à ses occurrences restent deux opérations
séparées. Créer une règle ne signifie pas appliquer son pseudonyme partout. Le classement
**À remplacer** n’est pas une probabilité garantie ni une preuve que toutes les mentions
d’une même chaîne désignent la même personne. Le dispositif ne garantit ni l’exhaustivité
du repérage ni l’anonymat du corpus.

Principe de protection retenu : **photographie de lecture sans verrou pendant l’analyse,
transaction sur les règles corpus, puis écritures ponctuelles sur les entretiens ciblés**.
Aucun entretien n’est immobilisé pendant l’inférence. Les protections habituelles ne
s’appliquent qu’au moment de poser les annotations natives, sans réécrire le texte source.
Une correction de transcription n’invalide pas la règle issue de la photographie analysée ;
si elle rend l’application incertaine, les occurrences concernées restent à confirmer,
sans bloquer les autres entretiens ni annuler les règles créées.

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

La création d’une règle n’écrit que sa définition. Le scan reste une lecture.
L’application automatique doit réutiliser les chemins existants de pose d’annotations,
avec des plages explicitement ciblées et leurs contrôles de validité. Le lancement
confirmé du parcours autorise cette application limitée, pas un remplacement global.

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
- application automatique des occurrences admissibles classées **À remplacer**, uniquement
  dans les entretiens analysés et sur les plages précisément vérifiées ;
- bilan synthétique des applications et vérifications restantes, trois classements
  accessibles, détails et corrections facultatifs ;
- progression, annulation et bilan des résultats partiels ;
- prise en compte des fournisseurs local, GitLab et WebDAV sans contourner leurs gardes.

### Exclus

- application automatique à toutes les correspondances d’un alias ou hors sélection ;
- réécriture du texte source ;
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
4. Confirmer l’envoi, la création des nouvelles règles et l’application ciblée des cas
   clairs dans les entretiens sélectionnés, puis lancer l’analyse.
5. Suivre la progression par entretien et fragment ; pouvoir annuler.
6. Le code vérifie les résultats et crée directement les nouvelles règles valides.
7. Le code applique les occurrences admissibles **À remplacer**, avec les contrôles
   ponctuels des chemins d’écriture existants, sans nouvelle confirmation systématique.
8. Lire le bilan des occurrences pseudonymisées et à vérifier ; ouvrir facultativement
   les classements **À remplacer**, **À examiner**, **Examiné mais non retenu**.
9. Revenir au panneau habituel ; les règles sont visibles immédiatement. Cliquer sur
   **Actualiser** pour rechercher les occurrences dans tout le corpus, puis vérifier
   celles restées **À anonymiser** et les appliquer si nécessaire.

Ne pas lancer une analyse silencieusement lors de l’ouverture du panneau.
Respecter la garde existante sur les changements non validés avant d’ouvrir ce parcours.
Le bilan reste disponible en mémoire dans le dialogue. La première version ne le
reprend pas après fermeture du dialogue ; les règles créées et annotations appliquées,
elles, sont enregistrées. Fermer le bilan ne les annule pas. Les éléments non retenus
ne sont pas mémorisés durablement : une nouvelle analyse peut les reproposer.

## 6. Pipeline simple

```text
Sélection et photographie des textes sources
  → plan de fragments compatible avec le budget du modèle
  → un appel structuré par fragment : repérage + remplacement proposé
  → validation du JSON et vérification locale des preuves
  → dédoublonnage technique et comparaison aux définitions existantes
  → création directe des nouvelles règles valides, sans écrasement des définitions
  → sélection des occurrences admissibles « À remplacer » sur les preuves vérifiées
  → application ciblée par entretien via les chemins d’écriture existants
  → bilan des applications et vérifications restantes, trois classements accessibles
  → règles visibles, compteurs globaux périmés ou inconnus, sans scan automatique
  → action Actualiser : scan existant et confirmation manuelle des occurrences restantes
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
Ne pas verrouiller les entretiens pendant l’analyse, ne pas les relire tous après
l’inférence et ne pas exiger leur immutabilité jusqu’à la création des règles.
Une nouvelle règle peut n’avoir plus aucune occurrence si le texte a changé entre-temps :
ce n’est pas un échec de création. Le bilan distingue les versions analysées des
applications réellement effectuées.

À l’enregistrement, relire et protéger les règles corpus contre les doublons et les
écrasements. À l’application, relire seulement les entretiens effectivement ciblés et
contrôler les préconditions nécessaires aux annotations, selon les chemins existants.
Si la transcription a changé depuis la photographie, ne pas tenter de replacer les
plages automatiquement : laisser les occurrences à confirmer. Un entretien ouvert avec
des changements locaux, retiré, indisponible ou refusé par le chemin d’écriture n’est
pas forcé ; signaler l’application non réalisée et poursuivre les autres cibles.
Un changement de corpus invalide l’exécution ; une simple modification ou un téléchargement
plus récent d’un entretien ne l’invalide pas.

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
- preuve et contexte textuel exact reconstitués par le code, accessibles à la demande ;
- éventuel groupe de signalement reliant plusieurs indices d’une même situation.

L’entretien et le fragment sont attribués par le code, pas choisis par le modèle.
Les identifiants métier et les règles sont également créés par l’application.
En V1, préférer une chaîne exacte par proposition plutôt qu’un regroupement d’alias
supposant déjà une résolution d’identité. Conserver le classement et la provenance de
chaque occurrence lors du dédoublonnage : une mention **À remplacer** ne rend pas les
autres mentions du même alias automatiquement admissibles. Si le contexte fourni ne
permet pas une localisation unique, la règle peut être créée sans application automatique.
Le contrat actuel ne demande pas de contexte au modèle : le code retrouve toutes les
correspondances exactes dans le fragment et extrait leur voisinage. Pour la première
application automatique, ne retenir qu’une correspondance unique dans son fragment,
sans désaccord sur la même plage ; les preuves multiples non attribuables restent
manuelles. Ne pas ajouter de positions fournies par le modèle pour contourner cette limite.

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

L’admissibilité à l’application automatique est vérifiée séparément du classement IA :
une preuve retrouvée ne suffit pas à autoriser toutes les correspondances de la chaîne.
Il faut une occurrence localisée sans ambiguïté dans le contexte analysé, un remplacement
unique et aucune collision, exception ou décision existante incompatible. Si une même
preuve correspond à plusieurs plages sans attribution contextuelle fiable, conserver
ces correspondances **À anonymiser**, sans choisir arbitrairement une plage ni les appliquer
toutes. Une preuve portant sur une occurrence n’autorise pas les autres mentions du même alias.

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

### 6.6 Création des règles

Après le lancement explicite de l’analyse, l’étape d’enregistrement crée directement
les nouvelles règles valides classées **À remplacer** ou **À examiner**. Un candidat
classé **Examiné mais non retenu** ne crée pas de règle. Un signalement sans remplacement
simple reste **À examiner**, sans création forcée. À cette étape de création, aucun alias
n’est ajouté à une règle existante et aucune décision textuelle n’est modifiée.
Revalider dans le main le corpus visé, les demandes, les réglages confirmés et
l’annulation, puis comparer aux règles fraîchement lues dans la commande d’écriture
protégée du fournisseur. Conserver une écriture en lot, sans verrou ni écriture sur
les entretiens. Ne pas refuser le lot pour une simple évolution du contenu ou de la
liste des entretiens ; cette liste n’est pas une cible de l’opération.
Un lot doit avoir un bilan par élément ; aucun succès global ne masque un refus partiel.
Une nouvelle tentative ne recrée pas une règle déjà écrite.

Une règle créée peut retrouver des occurrences au-delà des preuves et des entretiens
analysés : l’indiquer avant création. Cette détection n’autorise pas leur application.
Les décisions déjà présentes, exceptions, inclusions et définitions locales gardent
leur fonctionnement : ne pas les réinitialiser ni les rattacher implicitement.

### 6.7 Application automatique ciblée et états des occurrences

Après la création confirmée des règles, appliquer seulement les occurrences :

- classées **À remplacer**, avec une localisation contextuelle vérifiée sans ambiguïté ;
- appartenant à un entretien sélectionné dont la transcription n’a pas changé ;
- liées à une nouvelle règle effectivement créée par cette exécution, toujours conforme
  à la définition attendue et proposant un remplacement unique ;
- sans conflit de portée, chevauchement ambigu, décision existante ou exception à écraser ;
- acceptées par les contrôles habituels du chemin d’écriture du fournisseur.

Une règle déjà présente avant l’exécution n’autorise pas de nouvelle pose automatique.
Les variantes multiples, homonymes non résolus, remplacements divergents et signalements
composites restent à vérifier. Le classement de la proposition ne devient pas un état
« actif » de la règle et ne modifie pas le format natif.

Réutiliser les annotations natives et les commandes existantes avec des listes explicites
de plages. Ne jamais remplacer directement le texte source ni étendre l’application
à toutes les correspondances d’un alias, même dans un entretien sélectionné.

Séparer les protections de la création des règles de celles de l’application : aucune
transaction globale ne doit immobiliser les entretiens pendant l’analyse. Chaque entretien
ciblé est relu et protégé au moment de son écriture, avec vérification des plages, de la
règle courante, des décisions et des préconditions du fournisseur. Une modification
concurrente, une indisponibilité ou un refus n’annule pas les règles créées et ne bloque
pas les autres entretiens. Ne pas contourner les gardes existantes pour forcer une pose.

Les occurrences **À examiner** et les correspondances non appliquées sans décision
antérieure restent **À anonymiser** dans le scan habituel. Les occurrences appliquées
prennent l’état natif de pseudonymisation ; les choix antérieurs restent intacts.
Le bilan distingue classement IA, règles créées, annotations réellement enregistrées
et applications laissées à confirmer. Une publication incertaine n’est annoncée ni comme
un succès confirmé ni comme une absence certaine d’écriture. Une reprise ne pose pas
de doublon et ne transforme pas une règle simplement déjà présente en autorisation
nouvelle d’application.

## 7. Bilan rapide, sans revue préalable obligatoire

### Présentation principale

Afficher d’abord les applications réelles et le travail restant, puis les trois
classements avec listes repliées :

```text
32 occurrences pseudonymisées · 14 à vérifier
18 règles créées · 6 entretiens analysés

À remplacer                 12
À examiner                   6
Examiné mais non retenu       4

Certaines occurrences restent à confirmer dans le panneau de pseudonymisation.
```

Ces chiffres sont illustratifs. Le compteur « pseudonymisées » porte uniquement sur
les annotations dont l’enregistrement est confirmé. Les occurrences « à vérifier »
sont les correspondances sans décision connues dans le périmètre analysé après
application ; ce chiffre n’est ni une mesure exhaustive des identifiants restants ni
un inventaire implicite du corpus entier. Si ce comptage n’est pas disponible, afficher
qu’il reste des occurrences à vérifier sans inventer de total. Les signalements sans
occurrence applicable sont indiqués séparément dans **À examiner**.

Les trois compteurs de classement portent sur les éléments dédoublonnés, pas sur le
nombre d’occurrences. Le total de règles réellement créées est calculé à partir des
écritures réussies ; il ne se déduit pas de l’addition des rubriques.
Un élément **À examiner** peut notamment être un signalement sans règle créée.

- **À remplacer** : l’IA considère l’élément comme clairement identifiant et propose
  un remplacement. Les nouvelles règles compatibles sont créées directement, puis les
  occurrences admissibles sont appliquées automatiquement. Le détail distingue les
  occurrences appliquées de celles restées à confirmer ; ce classement n’est pas une
  annonce de succès d’écriture.
- **À examiner** : le caractère identifiant ou le remplacement dépend du contexte.
  Les nouvelles règles valides sont également créées directement, mais leurs nouvelles
  correspondances restent **À anonymiser**. Les signalements et cas bloqués sont
  distingués dans la liste détaillée.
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
L’utilisateur peut se concentrer sur **À examiner** et sur les applications non réalisées,
sans parcourir tous les cas déjà appliqués. Il peut néanmoins consulter et corriger les
annotations automatiques avec les actions natives ; elles ne sont pas irréversibles.
Les modifications éventuelles de règles créées utilisent les contrôles métier existants.

Les règles déjà présentes, conflits, preuves sans provenance vérifiable, extraits
introuvables dans la photographie analysée et échecs d’enregistrement sont des résultats
techniques distincts du classement de l’IA. Une correction ultérieure du texte n’est
pas, à elle seule, une erreur ni une raison d’écarter une règle proposée.
Ne pas les présenter comme des éléments jugés non identifiants. Si nécessaire, ajouter
une seule ligne d’alerte, par exemple **2 éléments n’ont pas pu être intégrés**, avec
détails repliables. Le bilan d’analyse partielle doit également rester visible.

Un entretien modifié ou indisponible n’est pas un rejet sémantique. Indiquer simplement,
par exemple : **Certaines occurrences n’ont pas été appliquées car leur entretien a changé.**
Ne pas laisser croire que toutes les propositions **À remplacer** ont été appliquées.

Les détails techniques restent dans une assistance facultative ; le texte principal
explique ce qui a été créé, ce qui a été pseudonymisé et ce qui reste à vérifier.

## 8. Exécution, erreurs et annulation

États distincts : préparation, analyse, création des règles, application ciblée, bilan,
annulé, échec.
Distinguer explicitement un fragment analysé sans proposition d’un fragment échoué,
ignoré ou tronqué. Afficher la couverture réelle, pas seulement le nombre de candidats.

Prévoir : authentification refusée, modèle absent, API incompatible, limite de contexte,
quota ou limitation de débit, délai dépassé, JSON invalide et serveur indisponible.
Limiter les relances réseau et les réparations de JSON ; aucune boucle non bornée.
Un arrêt annule les requêtes locales et empêche l’envoi des fragments suivants ; il ne
prétend pas effacer un texte déjà reçu par le serveur. Avant chaque nouvelle écriture,
revérifier l’annulation et le corpus capturé. Un arrêt empêche les applications suivantes,
mais n’annule pas les règles et annotations déjà enregistrées ; une écriture en cours
suit son contrat existant et son résultat reste visible dans le bilan partiel.

Les résultats vérifiés déjà reçus peuvent être examinés après une interruption, avec
un statut d’analyse partielle impossible à confondre avec une analyse complète.
Les diagnostics éventuels ne conservent que compteurs, durées et codes d’erreur nettoyés.
Les erreurs serveur sont filtrées car elles peuvent réafficher un extrait envoyé.

## 9. Architecture

- `src/shared/` : contrats de propositions, budgets, découpage, validation des preuves,
  dédoublonnage technique et classification des conflits ; logique pure et testable ;
- `src/main/` : client Open WebUI injectable, lecture des sources, orchestration,
  annulation, gestion du secret, création des règles et application ciblée via les services existants ;
- pont IPC : intentions validées, résultats et progression bornés ; aucune clé exposée ;
- `src/renderer/` : configuration, choix du périmètre, progression et bilan court.

Les propositions restent des données temporaires distinctes de `RegleAnon`.
Pas de changement du format natif pour la première livraison.
Les fichiers existent déjà : `src/shared/predetection/{types,api,fenetres,propositions}.ts`,
`src/main/predetection/{clientOpenWebUI,analyser,reglages,service,bilan}.ts` et
`src/renderer/components/traiter/corpus/PredetectionIA.vue`.
Le raccordement des fournisseurs est dans `src/main/index.ts`. La section 10 détaille
les contrats existants à adapter ; il ne s’agit pas de créer un second pipeline.

## 10. Étapes de réalisation

### État implémenté

L’évolution est réalisée dans les fichiers de travail, à partir de `bcfb6f6` :

| Sujet | Fonctionnement implémenté |
|---|---|
| Sources | `ContextePredetection.lire(ids)` : `[]` pour métadonnées et règles ; sélection seule pour la photographie. Aucun inventaire global final. |
| Entretiens ouverts | Analysables sur la version enregistrée ou publiée ; gardes de fermeture réservées à l’application. |
| Preuves | Vérifiées sur la photographie ; ancien contrôle `preuvePredetectionFraiche()` retiré. Le résultat privé conserve les observations avant regroupement du bilan. |
| Portées locales | Vérifications depuis les sources sélectionnées, sans disponibilité obligatoire des autres membres. |
| Règles | Import `ajouter` sous transaction et empreinte des règles courantes, sans empreinte de tous les membres. Retour privé des identifiants réellement créés. |
| Application | `application.ts` sélectionne les preuves admissibles et prépare toutes les poses d’un entretien sur copie fraîche ; une écriture courte native par cible. |
| Concurrence | Transcription modifiée, règle changée ou décision incompatible : pas de pose forcée. Publication potentiellement engagée mais non confirmée : arrêt des poses suivantes. |
| Interface | Consentement adapté, phase d’application, compteurs de poses confirmées, refus distincts, collisions de pseudonymes visibles ; suspension longue du tirage retirée. |
| Rafraîchissement du panneau | Règles rechargées sans scan global ; compteurs inconnus affichés « — ». Les tirages et retours au panneau ne relancent pas le scan différé ; l’action Actualiser le recalcule. |

Les lots manuels ne sont pas modifiés : leurs contraintes restent en place. Les méthodes
main `appliquerPredetection()` réutilisent les mêmes moteurs d’annotations et protections
de publication, avec une préparation groupée par entretien pour éviter des empreintes
périmées entre deux règles. Aucune transaction globale sur les entretiens n’est ajoutée.

La qualification réelle reste distincte des fournisseurs simulés. Les deux fichiers de
qualification distante adaptés ont été exécutés avec succès le 2026-12-02 sur les bancs
GitLab et Nextcloud A/B existants, avec un modèle simulé (trois tests, aucun saut).

### Point d’arrêt de cette session

Les modifications sont regroupées sur la branche `testIaPseudo` pour leur publication.
L’implémentation principale est présente : lectures sélectionnées, création des règles,
application native ciblée, protection courte des cibles pendant leur écriture, interface,
documentation et tests locaux. La protection de cible est relâchée après l’écriture,
jamais maintenue pendant l’attente du modèle.

Dernières vérifications : `npm run typecheck`, `npm run build`, 459 tests réussis dans
25 fichiers unitaires ou de régression, puis deux scénarios Electron réussis sur le build final.
Le scénario complet compte les appels du scan global : zéro après la prédétection,
un après le clic explicite sur **Actualiser**.
Complément du 2026-12-02 sur `bd6f4fc` : qualifications réelles GitLab et Nextcloud A/B
réussies après préparation des bancs par `preparer_bancs_docker`, sans téléchargement
ni reprovisionnement. Deux fichiers, trois tests réussis, aucun saut ; modèle simulé.
La recette de l’instance Open WebUI cible et du modèle réel reste à effectuer.

Suivi de fin de chantier :

- [x] Alléger le rafraîchissement renderer de bout en bout : `apresPredetection()` recharge
  seulement les règles et marque les compteurs comme non actualisés. Le scan global
  attend **Actualiser**, sans report automatique à la fermeture du dialogue, au prochain
  tirage ou au retour sur le panneau. Le téléchargement lui-même reste autorisé.
  Les règles sans compteurs affichent « — », pas zéro. Les anciennes listes d’occurrences
  ne sont pas proposées à valider avant actualisation ; les gardes natives restent intactes.
  Onze tests renderer et le scénario Electron instrumenté couvrent ce fonctionnement.
- [ ] Compléter la recette d’interface pour l’annulation pendant la phase d’application
  et les résultats d’écriture incertains. Les gardes correspondantes sont testées au niveau
  service ; les deux scénarios Electron actuels couvrent le résultat mixte et l’arrêt
  pendant l’analyse, pas encore ces deux interactions spécifiques.
- [x] Effectuer les qualifications GitLab et Nextcloud réelles : trois tests réussis
  sur GitLab et Nextcloud A/B le 2026-12-02, comme précisé en E.5.
- [ ] Effectuer la recette Open WebUI sur données synthétiques, comme précisé en E.5.

### Version d’essai livrée — historique avant la nouvelle cible

Cette section décrit le code livré avant l’évolution décidée en section E.
Les inventaires complets répétés, exclusions des entretiens ouverts et contrôles de
fraîcheur finale mentionnés ici sont des comportements à retirer, pas la nouvelle cible.
L’absence d’application automatique décrit aussi l’ancien fonctionnement livré.
Les cases cochées de A à D décrivent cet état ; leur adaptation reste suivie en E.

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

Vérifications rapportées lors de la livraison initiale, non relancées pour cette mise à
jour du plan : typage, compilation, 269 tests unitaires et de régression ciblés,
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

### E — Analyse sans verrou, application ciblée (implémentées ; GitLab et Nextcloud qualifiés)

Décision : conserver l’allègement des lectures et des gardes pendant toute l’analyse,
puis appliquer automatiquement les seules occurrences admissibles **À remplacer**.
Les cas **À examiner** restent **À anonymiser**. L’analyse, la création des règles et
la pose des annotations sont trois opérations distinctes : aucune protection globale
ne doit immobiliser les entretiens pendant l’inférence.

Cette décision remplace la cible précédente « entretiens en lecture seule, seules les
règles corpus sont écrites ». Elle ne rétablit ni inventaire global final ni surveillance
continue : les gardes d’entretien sont ponctuelles et limitées aux écritures ciblées.
Le texte source reste intact ; seules les annotations natives sont posées.

Les étapes E.1 à E.4 sont implémentées ; E.5 distingue les vérifications locales réalisées
et les qualifications externes restantes. Les cases de A à D décrivent la livraison historique.

#### E.1 — Lectures et création des règles

`ContextePredetection` dans `service.ts` et ses implémentations dans `src/main/index.ts`
utilisent désormais `lire(ids)` : liste vide pour métadonnées ou règles, sélection pour
les textes. Les inventaires existants gardent leur fonctionnement complet par défaut ;
le filtrage explicite n’allège pas les contrôles des autres fonctionnalités.
Côté GitLab, la lecture publiée passe par `gitlab/contexte.ts` et
`gitlab/correspondances.ts` ; côté WebDAV, par `distant/contexte.ts`,
`distant/transactions.ts` et `distant/correspondancesWebDAV.ts`.

Étapes :

- [x] Alléger la préparation du dialogue : charger seulement les métadonnées et les
  disponibilités utiles, sans lire les transcriptions de tout le corpus.
- [x] Au lancement, lire une seule fois les entretiens sélectionnés pour l’analyse et
  conserver une photographie privée en mémoire. Utiliser les lectures autorisées du
  fournisseur, sans considérer un miroir distant comme une source publiée garantie fraîche.
- [x] Retirer la relecture globale de fin d’analyse et l’inventaire obligatoire des
  entretiens non sélectionnés. Les conflits corpus sont contrôlés sur les règles
  courantes ; les conflits locaux connus sont signalés sans inventaire exhaustif.
  Un entretien hors sélection indisponible ne bloque pas la création des règles.
- [x] Pour la création des règles, remplacer le contrôle de fraîcheur finale par un
  contrôle de provenance : les extraits doivent exister dans la photographie envoyée.
  Aplatir chaque source et calculer son empreinte une seule fois à la capture ; ne pas
  relire ni recalculer son état courant pour chaque proposition dans le bilan.
- [x] Retirer l’exclusion systématique des entretiens ouverts ou en session locale.
  Indiquer que l’analyse utilise leur version enregistrée ou publiée. Ne pas imposer
  la fermeture ni l’envoi de modifications non enregistrées ; proposer une sauvegarde
  seulement si l’utilisateur souhaite les inclure. L’application ultérieure reste
  soumise aux gardes habituelles et n’écrase jamais un travail local en cours.
- [x] Ne pas ajouter de verrou d’entretien ni de contrôle d’immutabilité entre lecture
  et création des règles. Accepter une correction, un retrait ou une modification de
  la liste des entretiens sans invalider toute l’analyse, tant que le corpus reste le même.
- [x] Supprimer la suspension du téléchargement automatique pendant toute la durée du
  dialogue. Une photographie capturée reste indépendante des mises à jour du miroir ;
  garder seulement les protections ponctuelles de lecture et d’écriture déjà nécessaires.
- [x] Conserver une garde locale légère contre une transaction de fichiers réellement
  inachevée : suivre le parcours habituel de reprise avant la photographie des sources,
  sans lancer d’audit global ni attendre la fin de l’inférence pour le découvrir.
- [x] Conserver la transaction d’écriture des règles corpus : base fraîche, validation
  des définitions, absence de doublons et d’écrasement, écriture en un lot, droits et
  préconditions du fournisseur. Retirer le refus fondé sur l’empreinte de l’ensemble
  des membres, qui ne sont pas modifiés par cette création.

#### E.2 — Preuves admissibles et rattachement aux règles créées

Les positions dans le texte plat, le contexte de 80 caractères avant et après,
l’empreinte de source et les fragments d’origine restent dans le résultat privé main.
Ces données ne sont pas des positions ProseMirror directement applicables. L’application
utilise les observations individuelles, indépendamment du résumé public regroupé.

- [x] Faire remonter depuis l’écriture protégée la correspondance entre identifiant
  d’élément et identifiant de règle effectivement créée, avec sa définition attendue.
  `importerDefinitionsAnon()` conserve son retour de compteurs et transmet les créations
  par un rappel privé ajouté à `appliquerImportCorrespondances()` : ne pas utiliser
  `ElementBilanPredetection.id` comme `regleId`, ni deviner le rattachement par simple alias.
  Adapter le retour sans imposer une refonte des autres parcours d’import.
- [x] Adapter `INSTRUCTIONS_PREDETECTION` dans `fenetres.ts`, qui annonçait auparavant que
  toutes les occurrences seraient confirmées manuellement : expliquer l’application ciblée
  des cas clairs et conserver les cas dépendant du contexte **À examiner**. Garder le
  JSON strict existant tant que la localisation repose sur une correspondance unique
  vérifiée dans le fragment ; les voisinages sont reconstitués par le code.
- [x] Conserver le classement par observation avant le regroupement du bilan ; en cas
  de classements ou remplacements incompatibles pour la même plage, la laisser à confirmer.
  Ne pas promouvoir les preuves d’un groupe entier parce qu’une mention est **À remplacer**.
- [x] Raccorder le signalement des collisions de pseudonymes déjà calculées, sans fusion
  implicite de règles ni annonce de remplacement enregistré lorsqu’il ne l’est pas.
- [x] Définir l’admissibilité par occurrence, indépendamment du classement IA : preuve
  localisée sans ambiguïté, remplacement unique, règle créée et confirmée par l’exécution,
  absence de collision et de décision à écraser. Les correspondances multiples non
  attribuables, homonymes non résolus et variantes restent à confirmer.

#### E.3 — Application native et protections ponctuelles

Réutiliser `CibleRegleAnon`, `empreinteAnon()` et
`appliquerRegleAnonEntretienAvecBilan()` ; les listes positionnelles exigent déjà une
empreinte du texte, des décisions et de la règle. Convertir les preuves du texte plat
avec `plageVersPM()` sur la source validée, puis fournir explicitement `plages`, sans
`toutes`, retrait, changement de variante ou modification d’exception.

Les points d’entrée main existants sont `appliquerRegleLotLocal()` et
`CorpusStore.appliquerRegleAnon()` en local, `ContexteGitLab.appliquerRegleLot()` et
`TransactionsGitLab.appliquerRegleEntretien()` sur GitLab, et
`TransactionsCorpus.appliquerRegleLot()` dans `src/main/distant/transactions.ts` sur WebDAV.
Le handler `corpus:appliquerRegleAnonLot` montre le routage, mais le pipeline doit
appeler les services main sur son corpus capturé, pas rejouer une intention renderer.

`regrouperCiblesAnon()` refuse toujours des règles différentes pour un même entretien
dans un lot manuel. Le chemin main dédié prépare toutes les règles d’une cible sur une
copie fraîche ; chaque pose recalcule son empreinte native après les poses précédentes,
puis une seule écriture protégée enregistre l’entretien. Cela évite les empreintes périmées
sans changer le contrat des lots manuels ni ajouter une transaction globale multi-entretiens.
Les corrections concurrentes restent protégées par le bail ou les préconditions de publication.

- [x] Après création des règles, appliquer uniquement les plages admissibles **À remplacer**
  dans les entretiens analysés, via les chemins existants de pose d’annotations natives.
  Ne jamais propager l’application à tous les alias ni aux entretiens hors sélection.
  Ne pas appliquer automatiquement les règles simplement déjà présentes.
- [x] Relire chaque entretien réellement ciblé au moment de son écriture et réutiliser
  les contrôles de plages, décisions, définition courante et préconditions du fournisseur.
  Si la transcription a changé, ne pas tenter de relocalisation automatique. Un entretien
  modifié, indisponible, retiré ou incompatible avec une écriture sûre reste à vérifier,
  sans annuler les règles créées ni bloquer les autres cibles.
- [x] Conserver les contrôles du corpus capturé, du propriétaire de l’exécution, du
  service confirmé et de l’annulation, notamment avant chaque écriture gardée.
  Un changement de corpus invalide l’exécution, contrairement à une correction de texte.
  L’annulation arrête les applications suivantes sans prétendre annuler les écritures acquises.
- [x] Distinguer une publication confirmée d’une simple modification de session : le
  chemin WebDAV existant peut modifier une session et la marquer sale sans publication.
  Pour ce premier parcours automatique, laisser à confirmer les cibles ouvertes ou
  récupérables si leur traitement ne garantit pas une écriture confirmée sans toucher
  au travail local. Cette restriction d’application ne doit jamais interdire l’analyse.
- [x] Vérifier les droits de pose (`regles.lot`) en plus de ceux de création
  (`anon.creer-regle`), au bon moment ; ne pas déduire les premiers des seconds.

#### E.4 — Contrats publics, interface et documentation

- [x] Étendre `src/shared/predetection/api.ts` avec une phase d’application et des
  résultats par cible : poses confirmées, non réalisées, enregistrement incertain et
  travail restant connu. Compter les poses depuis `actions.poses` des écritures confirmées,
  pas depuis le nombre de preuves, les intentions ni le total générique des mutations.
  Garder les données d’autorité et la correspondance des règles dans le main ; ne pas
  ajouter de secret ni de propriété persistante à `RegleAnon`.
- [x] Adapter la confirmation de lancement : annoncer l’envoi, la création des règles
  et l’application ciblée des cas clairs, sans deuxième confirmation systématique.
- [x] Adapter le bilan et la documentation : afficher d’abord les occurrences réellement
  pseudonymisées et celles à vérifier, avec le périmètre du comptage ; conserver les
  trois classements et distinguer règles créées, applications confirmées, non réalisées
  et publications incertaines. Les cas **À examiner** restent **À anonymiser**.
- [x] Adapter `PredetectionIA.vue` : progression d’application, annulation et résumé réel ;
  retirer les messages promettant qu’aucune occurrence n’est appliquée et l’appel durable
  à `suspendreTirageAutomatique()`. Dans `PseudonymisationCorpus.vue`, étendre
  `apresPredetection()` aux annotations appliquées et aux publications incertaines.
- [x] Recharger seulement les règles après prédétection ; différer le scan global à
  **Actualiser**. Pendant le dialogue et tant que ce scan est différé, les tirages
  invalident les compteurs sans relancer d’inventaire. Conserver ce report lors du retour
  au panneau, le lever après un scan frais et le réinitialiser au changement de corpus.
  Afficher « — » pour les compteurs inconnus et inviter à actualiser avant les listes
  d’occurrences, sans ajouter de verrou ni suspendre le téléchargement automatique.
- [x] Mettre à jour `docs/dev/traiter/pseudonymisation/predetection-ia.md` et
  `docs/user/traiter/pseudonymiser.html`, qui décrivaient auparavant l’absence de pose.

#### E.5 — Régression et qualification de la nouvelle cible

- [x] Adapter les tests locaux et fournisseurs simulés : entretien ouvert analysable sans fermeture, texte corrigé
  pendant l’inférence sans refus de la règle mais sans pose automatique sur un texte
  modifié, absence de relecture globale et d’inventaire hors sélection, preuves ambiguës,
  absence de propagation par alias, décisions et exceptions préservées, règles concurrentes
  sans écrasement, succès partiels, reprise sans doublon, annulation et changement de corpus.
  Vérifier l’absence de nouvelle surveillance périodique et mesurer séparément les coûts
  de lecture, d’inférence et d’application, sans ajouter de contrôles continus à l’exécution.

- [x] Exécuter `test/gitlab/qualificationPredetection.test.ts` et
  `test/webdav/predetection-nextcloud.test.ts` sur les bancs réels : trois tests réussis
  le 2026-12-02 sur `bd6f4fc`, aucun saut (GitLab, Nextcloud A avec verrou natif,
  Nextcloud B sans verrou natif). Les bancs existants ont été préparés avec l’outil dédié,
  sans téléchargement ni reprovisionnement. Le modèle reste simulé.
  Chaque test vérifie deux règles créées, une occurrence claire appliquée, une occurrence
  à vérifier et le texte source inchangé ; Nextcloud vérifie aussi le miroir périmé
  et les deux écritures ciblées (règles puis entretien).
  Commande exécutée après chargement de `~/TestGitlabLocal/qualification.env`
  et export de `NODE_EXTRA_CA_CERTS="$GITLAB_CA"` :
  `npm test -- test/gitlab/qualificationPredetection.test.ts test/webdav/predetection-nextcloud.test.ts --reporter=verbose`.
- [ ] Qualifier l’instance Open WebUI cible et le modèle réel sur données synthétiques.

La validation couvre le typage, la compilation, les tests de prédétection et de régression,
les fournisseurs simulés, Electron et désormais les bancs GitLab et Nextcloud réels.
Elle ne remplace pas la qualification de l’instance Open WebUI et du modèle réel.
Les tests comptent séparément les lectures de sources, appels modèle et publications ;
aucune nouvelle surveillance périodique n’est introduite.

## 11. Tests et critères d’acceptation

### Couverture implémentée

- `test/servicePredetection.test.ts` : poses sélectives, gardes légères, entretiens ouverts,
  texte corrigé, membres hors sélection indisponibles, plusieurs règles par entretien,
  preuves répétées, classements incompatibles, exceptions, collisions de pseudonymes,
  refus partiels, annulation et publication incertaine sans rejeu.
- `test/analyserPredetection.test.ts` : photographie avant le premier envoi, provenance
  indépendante des corrections ultérieures, annulation, erreurs et découpage borné.
- `test/predetection.test.ts` : contrats stricts, preuves exactes et dédoublonnage.
- `test/gitlab/predetection.test.ts` : nouveau dépôt simulé, lecture de la seule sélection,
  pose confirmée, source corrigée et refus d’une garde de commit concurrente.
- `test/webdav/predetection.test.ts` : nouveau serveur simulé dans les deux modes de verrou,
  miroir périmé, absence de lecture hors sélection, cible ouverte et refus `If-Match` concurrent.
- `test/predetectionPanneauRenderer.test.ts` : onze scénarios de rafraîchissement différé,
  badges inconnus, tirages pendant et après le dialogue, navigation, écritures incertaines,
  absence d’écriture, filtres, erreurs de scan et changements de corpus.
- `e2e/predetection-ia.e2e.ts` : consentement, bilan mixte avec cas clair appliqué et cas
  incertain non appliqué, conservation du texte source et arrêt d’une analyse ; comptage
  réel des appels IPC de scan pour vérifier zéro scan après l’IA, puis un sur **Actualiser**.
- `test/gitlab/qualificationPredetection.test.ts` et
  `test/webdav/predetection-nextcloud.test.ts` : trois tests réussis le 2026-12-02
  sur GitLab et Nextcloud A/B réels, avec modèle simulé ; règles publiées, application
  ciblée et conservation du texte source vérifiées.

Dernières vérifications locales : typage et compilation réussis ; 459 tests unitaires ou
de régression réussis dans 25 fichiers de la sélection finale ; deux scénarios Electron
avec faux Open WebUI réussis sur le build final. En complément, les trois tests de
qualification GitLab et Nextcloud A/B réels ont réussi le 2026-12-02, sans saut.
Aucun modèle réel n’a été qualifié. Les compléments de recette d’interface et la recette
Open WebUI restent suivis dans le point d’arrêt de la section 10.

### Tests déterministes de la cible

- budget incluant entrée, instructions et sortie ; français, Unicode et longs paragraphes ;
- couverture de tous les fragments, chevauchement et absence de troncature silencieuse ;
- JSON invalide, réponse trop volumineuse, faux extrait et positions inventées ;
- plusieurs mentions identiques, homonymes, remplacements divergents et faux regroupements ;
- indice rare et combinaison d’indices sans chaîne globale à transformer ;
- règles existantes, collisions d’alias, portées locales, exceptions et inclusions ;
- réponse tardive et changement de corpus refusés ; modification d’entretien après capture
  acceptée pour la création de la règle, sans application automatique sur le texte modifié ;
- entretien ouvert analysé sur sa version enregistrée ou publiée, sans fermeture imposée ;
- application automatique limitée aux occurrences **À remplacer** précisément localisées,
  avec une règle nouvellement créée, confirmée et un remplacement unique ;
- cas **À examiner**, homonymes, variantes et preuves à plusieurs localisations laissés à confirmer ;
- aucune propagation aux autres mentions du même alias ni aux entretiens hors sélection ;
- transcription modifiée, travail local en cours ou entretien indisponible : règle conservée,
  application non forcée et poursuite des autres entretiens ;
- garde ponctuelle d’écriture refusant une modification concurrente des plages ou de la règle,
  sans écrasement des annotations, exceptions et définitions locales ;
- rattachement aux identifiants réellement créés, distincts des identifiants de propositions ;
- plusieurs règles dans un même entretien : poses successives sans empreinte périmée,
  arrêt de la cible sur changement extérieur et absence de doublon après reprise ;
- bilan fondé sur les poses des écritures confirmées, publications incertaines signalées séparément ;
- absence de lecture des entretiens hors sélection, de relecture globale après l’inférence
  et de verrou ou surveillance continue pendant l’analyse ;
- annulation de l’analyse et de l’application, résultats partiels et écritures acquises visibles ;
- création et application partielles, nouvelle tentative sans doublon ;
- clé absente des IPC, journaux, fichiers corpus et exports.

### Critères de sortie de la cible

1. Le service et le périmètre envoyé sont visibles et confirmés.
2. Le modèle propose aussi des éléments identifiants contextuels, pas seulement des noms propres.
3. Toute règle créée a un remplacement validé et au moins une preuve textuelle vérifiée
   dans la photographie effectivement analysée, sans exigence d’immutabilité ultérieure.
4. L’analyse seule ne modifie aucun entretien. L’application pose uniquement les annotations
   natives admissibles, sans réécrire la transcription ni écraser les décisions, exceptions,
   personnes ou définitions locales existantes.
5. Les occurrences admissibles **À remplacer** sont appliquées automatiquement après le
   lancement confirmé, uniquement sur leurs plages vérifiées dans les entretiens analysés.
   Les cas **À examiner**, ambigus ou non appliqués sans décision restent **À anonymiser**.
6. Les homonymes ne sont jamais fusionnés comme une identité certaine par simple égalité de chaîne.
7. Échec, résultat vide et analyse incomplète sont distingués.
8. La recette mesure les oublis, faux positifs, mauvaises généralisations, applications
   automatiques incorrectes et temps de vérification, sans exiger une sortie LLM strictement
   identique à chaque lancement.
9. Aucune revue préalable obligatoire n’est imposée entre l’analyse, la création des règles
   valides et l’application des occurrences admissibles ; ces actions sont annoncées au lancement.
10. Le bilan présente les applications confirmées et les vérifications restantes, puis les
    trois classements sans confondre rejet sémantique et échec technique ; son résumé se lit
    sans ouvrir les extraits ni les justifications et n’annonce aucune confiance garantie.
11. Aucun entretien n’est verrouillé pendant l’inférence. Les règles courantes sont revalidées
    dans leur transaction ; les entretiens effectivement ciblés ne sont relus et protégés
    qu’au moment de l’application, selon les contrats existants. Une modification ou un refus
    local laisse l’application à confirmer, sans invalider les règles ni bloquer les autres cibles.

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
pourra proposer le regroupement des mentions et le choix de variante correspondant.
Pour ces cas ambigus à deux variantes, la confirmation et l’application restent manuelles ;
l’application automatique initiale reste limitée aux occurrences à remplacement unique.
Aucun changement de format natif n’est requis pour ce cas.

Tester la conservation des deux variantes, leur choix par occurrence et l’absence de
pose automatique de la première variante dans ces cas ambigus. Une règle partagée ne doit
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
