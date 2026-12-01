# Prédétection IA via Open WebUI

## Parcours et invariants

Dans le panneau corpus, **Prédétecter avec l’IA** ouvre une configuration de service,
un choix d’entretiens et une confirmation de l’envoi et de la création des règles.
L’ouverture seule ne lance aucun appel au modèle. Le test de connexion est synthétique.

Après l’analyse, les nouvelles définitions compatibles sont créées directement :
aucune revue préalable n’est imposée. Le bilan comporte trois rubriques repliées :

- **À remplacer** : candidat considéré comme clairement identifiant par le modèle ;
- **À examiner** : candidat dépendant du contexte, ou signalement sans règle simple ;
- **Examiné mais non retenu** : candidat plausible explicitement écarté par le modèle.

Les deux premières catégories peuvent créer des règles. La troisième n’en crée jamais.
Un signalement sans remplacement reste consultable mais ne devient pas une règle.
Ces catégories sont temporaires : elles ne sont ni des états d’annotation ni de nouvelles
propriétés de `RegleAnon`. Elles ne certifient pas la justesse du jugement du modèle.

Le bilan compte des éléments dédoublonnés, pas des occurrences. Les créations effectives
sont comptées depuis le résultat de la transaction ; règles déjà présentes, signalements
et obstacles ne sont pas annoncés comme des créations. Les erreurs techniques ne sont
jamais assimilées à un jugement de non-identification.

L’analyse ne modifie aucun texte, annotation, exception, locuteur ou définition locale.
Les nouvelles correspondances sans décision antérieure apparaissent **À anonymiser**.
La confirmation des occurrences et le choix d’une éventuelle variante restent dans le
parcours existant. Les règles peuvent aussi retrouver des occurrences hors des entretiens
analysés : il ne s’agit pas d’une application limitée au périmètre envoyé au modèle.

## Service et configuration

`src/main/predetection/reglages.ts` conserve les réglages dans
`<userData>/predetection-ia.json`, hors des corpus et miroirs. Le chiffreur système est
partagé avec le coffre des accès distants. Sans trousseau sûr, la clé reste en mémoire
pour la session. Les retours publics exposent seulement sa présence, jamais sa valeur.
Un changement d’URL ne réemploie pas la clé précédente sans nouvelle saisie.
Une révision opaque lie le lancement aux réglages confirmés : une autre fenêtre ne peut
pas changer entre-temps le destinataire ou la clé utilisés pour l’envoi.

L’URL de base doit se terminer par `/api`, par exemple :

```text
https://mon-openwebui.example/api
```

Le client appelle `/api/chat/completions`, sans streaming ni outils fournis par SonalPi,
avec authentification Bearer et `max_tokens` pour la réserve de sortie. L’identifiant du
modèle est saisi explicitement. Les redirections sont refusées. HTTPS est recommandé ;
HTTP est permis sur la boucle locale ou après acceptation explicite du transport non
chiffré. L’instance et le modèle réels doivent être qualifiés : tous les serveurs ne
prennent pas en charge les mêmes paramètres ni la même qualité de sortie structurée.

Les requêtes, réponses brutes et clés ne sont pas journalisées par ce module. Les erreurs
réseau et serveur sont remplacées par des messages fixes. Cela ne maîtrise pas les logs,
filtres, outils attachés au modèle et fournisseurs configurés dans Open WebUI : leur
politique de traitement doit être vérifiée par la personne qui configure le service.

## Pipeline

- `src/shared/predetection/types.ts`, `api.ts` : contrats métier et pont public ;
- `fenetres.ts` : instructions, validation de configuration, budgets et fragments ;
- `propositions.ts` : JSON strict, preuves, dédoublonnage technique, collisions ;
- `src/main/predetection/clientOpenWebUI.ts` : transport injectable, délai et annulation ;
- `analyser.ts` : photographie des textes et appels séquentiels, sans écriture ;
- `bilan.ts` : classement et préparation des seules nouvelles définitions ;
- `service.ts` : préparation liée au corpus et à la fenêtre, création puis bilan ;
- `src/renderer/components/traiter/corpus/PredetectionIA.vue` : dialogue et bilan.

Le modèle fournit un JSON strict avec type, classement, extraits, catégorie, raison et,
pour une règle, remplacement. Les preuves sont recherchées avec le moteur textuel existant,
en conservant les positions sources. Un extrait inventé ou incompatible avec les alias ne
permet aucune création. Les indices éloignés restent des extraits séparés d’un signalement.
Les extraits et justifications ne sont affichés qu’à la demande dans le bilan.

Sans tokenizer propre au modèle, l’estimation est volontairement conservatrice : un token
par octet UTF-8 du JSON des messages, réserve de protocole, sortie réservée et marge de 10 %.
Elle n’est pas une garantie exacte, notamment si Open WebUI ajoute du contexte. Les fragments
privilégient les paragraphes, avec chevauchement borné et sans couper une paire UTF-16.
Un refus de requête lié au contexte permet deux niveaux de subdivision, pas une boucle.
Les autres erreurs ne déclenchent pas de réessai réseau automatique. Les JSON invalides
ne sont pas réparés silencieusement et une réponse tronquée est signalée.

Bornes principales : 1 000 entretiens et fragments par analyse, 40 millions de caractères
sources au total, 100 propositions par réponse, 1 Mio par réponse réseau, 10 000 propositions,
50 000 preuves et 16 Mio de propositions vérifiées par analyse. Les dépassements sont explicites.

## Écriture et fournisseurs

Le renderer ne fournit aucun texte faisant autorité. Une préparation main privée lie sa
sélection à la fenêtre demandeuse et au corpus capturé ; elle expire et est consommée au
lancement. Une autre fenêtre ne peut pas la lancer ou l’annuler. Une seule exécution ou
connexion de test est autorisée à la fois.

Les textes sont lus localement par l’inventaire strict du store, ou depuis les publications
GitLab/WebDAV via `instantaneCorrespondances()`, jamais depuis un miroir supposé frais.
Les entretiens sélectionnés encore en édition ou récupérables localement sont exclus.
Un nouvel inventaire à la fin de l’analyse contrôle la fraîcheur des preuves et les définitions
locales, y compris les brouillons et décisions indépendantes. Un inventaire incomplet empêche
la création des nouvelles règles dont les conflits ne pourraient pas être établis.

Le lot réutilise `preparerImportCorrespondances` puis `importerDefinitionsAnon`, avec le seul
choix `ajouter`. L’écriture locale est atomique ; GitLab et WebDAV passent par leurs transactions
de définitions existantes. L’empreinte des règles et les membres sont recontrôlés dans la commande
gardée. L’ordre visuel et les rangs de présentation n’invalident pas une analyse.

La fraîcheur textuelle est vérifiée avant la transaction de définitions. Cette transaction
ne pose pas de garde atomique sur tous les entretiens distants : un tiers peut ensuite les
modifier. La règle reste une définition textuelle à confirmer occurrence par occurrence,
pas une décision sur un état garanti immuable de tout le corpus.

Deux pseudonymes proposés pour le même alias ne sont pas automatiquement interprétés comme
deux personnes. Le cas est laissé comme obstacle à résoudre. Une règle existante à deux
variantes reste intacte ; la désambiguïsation contextuelle et la proposition de répartition
des occurrences sont une évolution distincte.

Changer de corpus ou fermer la fenêtre invalide la préparation et annule les appels en cours.
L’annulation est revérifiée avant l’écriture gardée. Elle ne retire pas un texte déjà transmis
ni une publication déjà engagée ; les règles dont l’enregistrement est confirmé restent comptées.
Une publication non confirmée est signalée comme telle, sans annoncer un succès ni un non-envoi.
Le résumé ne présente alors pas « zéro règle créée » comme une certitude.
Le bilan détaillé n’est pas conservé après fermeture du dialogue ; les règles, elles, le sont.

## Tests

- `test/predetection.test.ts`, `clientOpenWebUI.test.ts`, `analyserPredetection.test.ts` ;
- `test/reglagesPredetection.test.ts`, `servicePredetection.test.ts` ;
- `e2e/predetection-ia.e2e.ts` : vrai Electron et faux Open WebUI HTTP local ;
- `test/gitlab/qualificationPredetection.test.ts` : publication GitLab réelle, modèle simulé ;
- `test/webdav/predetection-nextcloud.test.ts` : piles A et B réelles, modèle simulé.

Les tests distants réels sont préparés avec `preparer_bancs_docker`. Aucune image n’est
retéléchargée. Le scénario Open WebUI simulé ne qualifie pas un modèle réel ; une recette
sur l’instance cible avec données synthétiques reste nécessaire avant usage sur données privées.
