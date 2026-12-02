# Prédétection IA via Open WebUI

## Parcours et invariants

Dans le panneau corpus, **Prédétecter avec l’IA** ouvre les réglages, un choix
d’entretiens et une confirmation de l’envoi, de la création des règles et de
l’application ciblée des cas clairs. L’ouverture seule ne lance aucun appel au modèle.
Le test de connexion est synthétique.

Les nouvelles définitions compatibles sont créées directement, sans revue préalable.
Le bilan distingue trois classements temporaires, qui ne sont ni des états natifs
ni des probabilités garanties :

- **À remplacer** : clairement identifiant selon le modèle ; les occurrences admissibles
  sont appliquées automatiquement après la création confirmée de leur règle.
- **À examiner** : candidat incertain ou signalement ; une règle valide peut être créée,
  mais les correspondances sans décision restent **À anonymiser**.
- **Examiné mais non retenu** : candidat explicitement écarté ; aucune règle créée.

Un signalement sans remplacement simple ne crée pas de règle. Les erreurs techniques
ne sont jamais assimilées à un jugement de non-identification. Les règles préexistantes
ne sont pas modifiées et n’autorisent pas de nouvelles poses automatiques.

L’application pose les annotations natives : le texte source n’est jamais réécrit.
Les décisions, exceptions, définitions locales, locuteurs et personnes restent intacts.
Les annotations automatiques sont consultables et modifiables par les actions habituelles.
Aucun changement du format natif ni propriété d’activation de règle n’est ajouté.

## Lecture et protections

Le dialogue ne suspend pas le téléchargement automatique pendant l’analyse.
`ContextePredetection.lire(ids)` lit les publications autorisées du fournisseur :

1. `[]` à la préparation : corpus et métadonnées, sans transcription ;
2. la sélection au lancement : photographie privée des seuls entretiens analysés ;
3. `[]` après l’inférence : règles courantes, sans relecture globale des entretiens.

Un entretien ouvert est analysable sur sa version enregistrée ou publiée. Les
changements locaux non enregistrés ne sont pas envoyés. Les membres hors sélection
ne sont pas inventoriés ; leur indisponibilité n’empêche pas la création des règles.
Les conflits locaux connus sont calculés depuis les photographies sélectionnées.

Le validateur vérifie les extraits sur les textes effectivement envoyés. Le bilan ne
recalcule pas une empreinte de transcription pour chaque proposition. Une correction
ou un changement de membership pendant l’inférence n’invalide pas la création d’une
règle. Le corpus capturé, le propriétaire, les réglages confirmés et l’annulation restent
contrôlés. Une transaction locale inachevée bloque la photographie jusqu’à sa reprise.

La création utilise l’import de définitions avec le seul choix `ajouter`, sous transaction
du fournisseur et empreinte des règles fraîches, sans condition sur tout le membership.
Le retour privé associe chaque élément à la règle réellement créée ; les identifiants de
propositions ne sont pas utilisés comme identifiants de règles. Une publication incertaine
n’autorise aucune application.

## Application ciblée

`src/main/predetection/application.ts` prépare les seules preuves admissibles :

- classement **À remplacer**, preuve unique dans son fragment et remplacement unique ;
- aucun classement incompatible sur la même plage, aucune ambiguïté ou plage concurrente ;
- règle effectivement créée par cette exécution, jamais une simple règle déjà présente.

Retrouver toutes les mentions d’un extrait n’autorise pas à les appliquer toutes.
Les homonymes non résolus, variantes multiples et preuves répétées restent à confirmer.
Aucune pose n’est propagée à d’autres mentions d’un alias ni aux entretiens hors sélection.
Les collisions de pseudonymes sont signalées, sans fusion ; elles empêchent la pose automatique.

Chaque entretien ciblé est relu uniquement au moment de son écriture. Si sa transcription
a changé, la pose est refusée sans relocalisation automatique. Les cibles ouvertes ou
récupérables localement sont laissées à vérifier, sans fermeture imposée ni publication
implicite d’une session. Ce refus ne remet pas en cause leur analyse ni les règles créées.

Les preuves du texte plat sont converties en positions ProseMirror par `plageVersPM()`.
Les décisions courantes, portées locales et définitions attendues sont contrôlées ; les
listes de poses sont explicites, sans `toutes`, retrait, exception ou changement de variante.
`appliquerRegleAnonEntretienAvecBilan()` prépare les poses sur une copie avec les empreintes
natives, en tenant compte des annotations ajoutées par les règles précédentes.

Toutes les poses d’un entretien sont publiées en une seule écriture courte :

- local : copie courante fermée et écriture atomique du store ;
- GitLab : transaction d’entretien existante, bail court et gardes de commit ;
- WebDAV : droit corpus puis entretien, lecture serveur, `If-Match` et confirmation par
  la garde de publication existante avant installation du miroir.

Ce chemin main dédié ne change pas le contrat des lots manuels, qui n’acceptent qu’une
règle par entretien dans un appel. Il n’introduit pas de transaction globale multi-entretiens.
Une cible refusée avant écriture ne bloque pas les autres. Une erreur après préparation
d’une écriture potentielle reste conservativement non confirmée et suspend les poses suivantes.

L’annulation est revérifiée avant les nouvelles écritures. Elle n’annule pas une publication
déjà engagée ni les acquis confirmés. Relancer une analyse ne recrée pas les règles existantes
et ne rejoue pas implicitement leurs poses.

## Bilan et interface

Le résumé présente les poses réellement confirmées, puis les vérifications restantes et
les règles créées. `occurrencesAppliquees` est calculé depuis `actions.poses`, pas depuis
le nombre de preuves ni les intentions d’écriture. Les résultats d’application sont
séparés des statuts de création.

Le comptage restant porte sur les correspondances sans décision des nouvelles règles,
dans les versions analysées, ajustées par les écritures confirmées. Il n’inventorie pas
le corpus entier et ne mesure pas tous les identifiants oubliés. Une cible modifiée,
indisponible ou incertaine rend ce total indisponible plutôt que faussement précis.
Les signalements sans correspondance applicable restent dans **À examiner**.

Les classements sont repliés ; justifications et extraits ne s’ouvrent qu’à la demande.
Les refus et publications incertaines sont visibles séparément. Après création, pose ou
résultat incertain, le panneau recharge seulement les règles et invalide ses compteurs.
Les nouvelles règles sont visibles immédiatement ; leurs compteurs inconnus affichent
« — », pas zéro. Les anciens compteurs restent signalés comme non actualisés.
Le bilan détaillé reste en mémoire ; fermer le dialogue ne retire pas les écritures acquises.

Le scan global attend l’action **Actualiser**. Pendant le dialogue et tant que ce scan est
différé, un tirage invalide seulement les compteurs ; il n’est pas suspendu et ne relance
pas d’inventaire. Fermer le bilan ou revenir au panneau ne provoque pas de scan différé.
Les anciennes listes d’occurrences ne sont pas proposées à valider avant actualisation ;
les règles et leurs opérations indépendantes restent accessibles avec leurs gardes natives.
Un scan frais demandé explicitement lève le report, même s’il vient d’une autre action.
Un changement de corpus ne conserve pas le report du corpus précédent.

Les tests renderer couvrent aussi les échecs de scan et les résultats d’écriture incertains.
Le scénario Electron compte les appels IPC de scan global : zéro après l’IA, un après
**Actualiser**, avec les compteurs natifs corrects une fois le scan terminé.

## Service, confidentialité et limites

`src/main/predetection/reglages.ts` conserve les réglages dans
`<userData>/predetection-ia.json`, hors des corpus et miroirs. Le chiffreur système est
partagé avec le coffre des accès distants. Sans trousseau sûr, la clé reste en mémoire.
Les retours publics exposent sa présence, jamais sa valeur. Une nouvelle URL demande
une nouvelle clé. Une révision opaque lie le lancement aux réglages confirmés.

L’URL se termine par `/api`. Le client appelle `/api/chat/completions`, sans streaming
ni outils fournis par SonalPi, avec authentification Bearer et `max_tokens`.
Le modèle est saisi explicitement. Les redirections sont refusées. HTTPS est recommandé ;
HTTP est permis sur la boucle locale ou après acceptation explicite.

Le test de connexion envoie seulement deux messages synthétiques, avec le modèle et la
réserve de sortie configurés (`max_tokens`), mais sans la fenêtre contextuelle déclarée.
Un refus HTTP 400, 413 ou 422 pendant ce test affiche le statut et invite à vérifier
le modèle et les paramètres acceptés, sans l’attribuer à la taille du contexte.
Pendant l’analyse, ces statuts conservent le mécanisme de subdivision bornée des fragments.

Ni requêtes, ni réponses brutes, ni clés ne sont journalisées par ce module. Les erreurs
serveur sont remplacées par des messages fixes. Les traitements et la conservation des
données côté Open WebUI ou fournisseur restent à vérifier : hébergement local de l’interface
ne signifie pas inférence locale. Une recette sur l’instance cible reste nécessaire.

Le pipeline est séquentiel. Le client accepte un JSON brut ou un unique bloc Markdown
(`json` ou sans langage) couvrant toute la réponse. Seul cet habillage est retiré ;
aucun texte autour, JSON incomplet ou schéma invalide n’est réparé. Le JSON reste strict.
Les preuves vérifiées, chevauchements dédoublonnés et collisions sont traités dans
`src/shared/predetection/`. Sans tokenizer propre au
modèle, le budget utilise un token par octet UTF-8 du JSON des messages, réserve de
protocole, sortie et marge de 10 %. Ce n’est pas une garantie du comptage réel.
Un refus de contexte permet deux niveaux de subdivision ; pas de réparation silencieuse
du JSON ni réessai réseau automatique supplémentaire.

Bornes : 1 000 entretiens et fragments par analyse, 40 millions de caractères sources,
100 propositions par réponse, 1 Mio par réponse réseau, 10 000 propositions,
50 000 preuves et 16 Mio de propositions vérifiées. Les dépassements sont explicites.

## Tests

- `test/predetection.test.ts`, `clientOpenWebUI.test.ts`, `analyserPredetection.test.ts`,
  `reglagesPredetection.test.ts` : contrats, transport, photographie et budgets ;
- `test/servicePredetection.test.ts` : parcours, absence d’inventaire hors sélection,
  ambiguïtés, concurrence, cibles ouvertes, annulation et succès partiels ;
- `test/gitlab/predetection.test.ts`, `test/webdav/predetection.test.ts` : publications
  simulées, garde concurrente, miroir périmé et absence de propagation ;
- `test/predetectionPanneauRenderer.test.ts` : règles visibles sans scan global, compteurs
  inconnus, tirages et navigation, résultats incertains et actualisation explicite ;
- `e2e/predetection-ia.e2e.ts` : Electron, faux Open WebUI HTTP local et appels de scan comptés ;
- `test/gitlab/qualificationPredetection.test.ts`,
  `test/webdav/predetection-nextcloud.test.ts` : qualifications sur bancs réels, modèle simulé.

Les tests distants réels sont préparés avec `preparer_bancs_docker`, sans téléchargement
d’images. Leur exécution requiert un poste équipé. Une réussite des fournisseurs simulés
ne vaut pas qualification des serveurs réels ni recette d’un modèle Open WebUI.
