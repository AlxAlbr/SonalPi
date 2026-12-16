# Cas analytiques — repères développeur

Un cas est une **unité d’étude** : il rassemble des matériaux par règles et par
ajouts manuels, sans copier les transcriptions. Ce n’est ni une personne, ni un
thème, ni un [recueil éditorial](recueils.md). Il peut être vide et le rester.

Les cas servent aussi à **préparer un export vers d’autres CAQDAS** (logiciels
d’analyse qualitative) : ils explicitent les unités d’étude, les passages qui
leur appartiennent et leurs attributs, pour poursuivre l’analyse dans le logiciel
cible. L’export actuellement disponible vise QualCoder ; cela ne suppose pas
une prise en charge de tous les CAQDAS ni une équivalence parfaite de leurs modèles.

## Définitions et références vivantes

| Donnée | Propriétaire |
|---|---|
| Nom, mémo, règles et rattachements | `corpus.crp.cas` |
| Organisation en familles et recettes partagées | `corpus.crp.famillesCas` |
| Définitions des attributs | `corpus.crp.attributsCas` |
| Valeurs d’attributs saisies et recettes propres | Le cas |
| Bornes d’un passage manuel | `EntretienFichier.reperesPassages` |
| Passages résolus, valeurs dérivées et diagnostics | Projection en mémoire, jamais enregistrée comme vérité |

Un rattachement manuel contient `{ entretienId, repereId }`, pas du texte, des
bornes copiées ni un identifiant de codage. Les positions ProseMirror restent
dans l’entretien et suivent les corrections par remappage. Retirer le rattachement
ne supprime ni son repère ni ses usages dans d’autres cas ou recueils.

Les règles sélectionnent les interventions de personnes, des entretiens entiers
ou les propriétaires d’une modalité. La portée est essentielle : une variable
d’entretien retient le document entier ; une variable de locuteur retient les
interventions des locuteurs correspondants, même sans personne associée.
Les règles d’entretien entier incluent aussi les futurs ajouts de texte.

## Projection et lecture

`renderer/editor/cas.ts` résout les règles et les rattachements depuis les sources
courantes. L’entretien ouvert est lu en mémoire ; les autres sont chargés sans
verrou d’édition. Une source inaccessible reste un diagnostic, pas la preuve
que le cas est vide. Un repère orphelin conserve sa référence.

Les vues `tous`, `regles` et `manuels` filtrent la lecture, pas les données.
Les contributions conservent leur provenance ; les métriques de volume utilisent
leur union par entretien pour éviter le double compte. Le nombre de contributions
peut donc dépasser celui des plages distinctes. Les métriques textuelles restent
calculées sur l’original, indépendamment du mode d’affichage pseudonymisé.

## Visibilité dans les analyses

Synthèse et Lexico déterminent la présence de cas depuis leurs définitions,
chargées avec le corpus et renouvelées après commandes ou tirages distants.
Un cas vide suffit à rendre la dimension disponible ; une erreur de projection
ne doit pas masquer les cas comme s’il n’en existait aucun.

Sans définition, la dimension Cas disparaît et sa consultation se replie vers
Thèmes dans Synthèse, Entretiens dans Lexico, sans changer les critères ni lancer
de calcul. Un filtre visant des cas supprimés reste signalé avec une action
explicite de retrait. Retirer ce critère ne réécrit pas l’ancien résultat de Synthèse.

## Écran et vocabulaire

L’écran reprend les trois colonnes des recueils : les cas, les passages, la fiche.
La création remplace les passages dans la colonne du milieu. Les attributs du corpus et
ceux d’une famille s’ouvrent par-dessus le cas, dans le cadre commun aux fenêtres
d’édition (`FenetreEdition.vue`), avec les mêmes gestes que les variables.

L’interface n’emploie ni « règle », ni « recette », ni « dérivé » : un passage est
*réuni automatiquement* ou *ajouté à la main*, un attribut est *rempli* ou *calculé*.
Ces mots restent ceux du code et de cette page. `texteCas.ts` traduit les règles et
les diagnostics en phrases ; toute nouvelle règle doit y recevoir la sienne.

Le formulaire de création lit une fois le contenu de chaque personne ou entretien,
puis compose les cas à partir de cette lecture. Retirer un passage s’annule en remettant
le même rattachement ; un corpus qui ne relit pas ses sources publiées demande
une confirmation à la place.

## Familles et attributs

Une famille organise des cas issus des modalités d’une variable. Ses membres
se déduisent de `Cas.familleId` ; il n’y a pas de seconde liste ni de cas agrégat.
La création et le complément sont explicites : découvrir une nouvelle modalité
ne crée aucun cas. Dissoudre la famille conserve les cas et leurs matériaux.

Les attributs de cas forment un registre **distinct des variables d’entretien ou
de locuteur**. Une valeur est saisie ou dérivée, jamais les deux sous le même
identifiant. La dérivation stocke une recette, pas sa dernière valeur calculée.
Modifier les modalités d’une définition règle aussi son type : une liste de choix
s’il y en a, du texte libre sinon. Le changement est refusé si une valeur saisie
n’aurait plus de sens.

Elle observe uniquement les propriétaires sélectionnés par les règles, y compris
ceux sans parole, et non les passages ajoutés manuellement. La portée de la
variable doit correspondre à celle des observations. Une valeur unique avec des
manques reste affichable avec avertissement ; des valeurs contradictoires ou une
lecture non vérifiable rendent la dérivation indisponible. Dans une famille,
un tel problème suspend cet attribut pour **tous ses membres**, sans supprimer
la recette. L’actualisation le rétablit après correction.

## Écritures et précautions

- Les mutations passent par `CommandeCas`, avec leurs préconditions ; le renderer
  ne remplace pas le dictionnaire depuis une copie ancienne. Les créations en
  lot valident l’ensemble avant mutation et réutilisent leurs identités au rejeu.
- Ajouter une sélection exige d’abord l’enregistrement de son repère puis, en
  distant, la publication de la source avant la référence corpus. Le main
  vérifie le repère ; une association interrompue conserve les identifiants pour
  une nouvelle tentative, sans dupliquer le passage.
- Les commandes de définition et celles qui contrôlent des sources n’ont pas
  les mêmes gardes. L’ajout d’une dérivation exige notamment un contrôle frais
  de ses observations. Voir les [gestes par fournisseur](../distant/gestes.md).
- Supprimer un cas ne supprime aucune personne, transcription ou annotation.
  Retirer un ajout manuel n’efface pas une contribution automatique recouvrante.
- Noms, mémos et attributs sont des champs libres : pseudonymiser les passages
  ne les rend pas anonymes. L’[export QualCoder](export.md) matérialise les
  matériaux ; il ne conserve pas le dynamisme des règles.

## Cas et recueils dans l’entretien

`PanneauAssociationsEntretien.vue` affiche, dans le volet de droite de l’entretien, les
cas ou les recueils qui reprennent le texte ouvert. Il fournit le cadre commun ; le contenu
est dans `CasEntretien.vue` et `RecueilsEntretien.vue`.
`src/renderer/editor/associationsEntretien.ts` prépare ce contenu :

- un recueil est montré en entier. Les autres entretiens cités sont lus à l’affichage du
  panneau, avec le mode de texte du recueil ;
- un cas montre ses ajouts manuels dans l’entretien ouvert et résume en une phrase ce qu’il
  réunit automatiquement. Les cas dont la règle ne concerne personne ici sont omis. Le
  reste du corpus n’est lu qu’en dépliant **Dans les autres entretiens**.

Les lectures passent par le cache de `useSourcesAnalyseCorpus`.

`useAssociationsEntretien.ts` recalcule la liste tant que le panneau est affiché : tout de
suite après un changement de cas, de recueil ou d’entretien, après un court délai pendant
la frappe. Pour l’entretien ouvert, le texte montré est celui de l’éditeur, sans pseudonymes. Un clic sur un passage relit
son repère au moment du clic, pour suivre les corrections en cours.

Les boutons Cas et Recueils sont masqués par défaut. Le choix des boutons, limité à
trois, est une préférence du poste (`ongletsEntretien.ts`) ; l’ancien réglage, qui
retenait les boutons masqués, est repris s’il existe. Quand Notes ou Données est masqué,
le guidage pas à pas renvoie vers les réglages.

**Modifier** ouvre `FenetreCas.vue` ou `FenetreRecueil.vue` par-dessus l’entretien, comme
l’ajout d’un passage. La fenêtre des cas reprend `PassagesCas.vue` et `FicheCas.vue`, sans
la création d’attributs, qui ouvre sa propre fenêtre et reste dans l’écran des cas.

De là, **Ouvrir dans « Organiser et exporter »** empile le passage courant dans les
[retours contextuels](../navigation-espaces.md#retours-au-travail-précédent).

## Où intervenir et vérifier

| Besoin | Fichier |
|---|---|
| Modèle, commandes, familles et usages | `src/shared/corpus/cas.ts` |
| Observations et attributs dérivés | `src/shared/corpus/observationsAttributs.ts` |
| Projection, provenance et métriques | `src/renderer/editor/cas.ts` |
| Repères et remappage | `src/shared/entretien/reperesPassages.ts`, `src/renderer/editor/remap.ts` |
| Publication et commande corpus | `src/main/casOrchestration.ts`, `src/main/corpusStore.ts`, `src/main/index.ts` |
| Chargement, commandes et reprises | `src/renderer/composables/corpus/useCasCorpus.ts` |
| Écran des cas | `src/renderer/components/organiser/cas/CasCorpus.vue` |
| Passages et retrait annulable | `src/renderer/components/organiser/cas/PassagesCas.vue` |
| Ajout et modification depuis l’entretien | `src/renderer/components/organiser/cas/FenetreCas.vue` |
| Liste, familles, renommage et suppression | `src/renderer/components/organiser/cas/ListeCas.vue` |
| Fiche : à vérifier, mémo, attributs, origine | `src/renderer/components/organiser/cas/FicheCas.vue`, `AttributsCasFiche.vue` |
| Création et cas manquants d’une famille | `src/renderer/components/organiser/cas/CreationCas.vue` |
| Attributs du corpus et d’une famille | `DefinitionsAttributsCas.vue`, `AttributsFamilleFiche.vue` |
| Panneaux Cas et Recueils de l’entretien | `src/renderer/components/traiter/entretien/PanneauAssociationsEntretien.vue` |
| Phrases affichées à propos d’un cas | `src/renderer/components/organiser/cas/texteCas.ts` |
| Styles communs avec les recueils | `src/renderer/components/organiser/partages/commandes.css` |

Tests de référence : `test/cas.test.ts`, `test/casProjection.test.ts`,
`test/casOrchestration.test.ts`, `test/casFamilles.test.ts`,
`test/casAttributsObservations.test.ts` et `test/texteCas.test.ts`. Les tests `cas*Renderer` et les scénarios
`e2e/cas.e2e.ts`, `e2e/casFamilles.e2e.ts`, `e2e/casAttributs.e2e.ts` couvrent
l’orchestration et l’interface. Pour la visibilité et les associations :
`test/analysesCasVisibilite.test.ts`, `test/associationsEntretien.test.ts`,
`test/associationsPassage.test.ts`, `e2e/filtres-cas.e2e.ts` et
`e2e/cas-recueils-entretien.e2e.ts`.
Guide fonctionnel : [Utiliser les cas](../../user/cas.md).
