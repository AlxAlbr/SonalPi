# Plan — Simplifier les messages et les actions de pseudonymisation

**Statut : bilan automatique conservé, lectures incrémentales mesurées et correspondances WebDAV vérifiées ; fin de recette et relecture utilisateur à terminer.** Point de départ : V2, branche `travail-pseudoV2max`, commit `7ec3913`.

## 1. Résultat attendu

En ouvrant une fenêtre, l’utilisateur doit pouvoir répondre à trois questions sans déplier l’aide : **qu’est-ce qui va changer ? où ? que puis-je faire ?** Après l’action, il doit savoir ce qui est enregistré et, seulement si nécessaire, ce qui lui reste à faire.

Reprendre deux précédents du projet :

- **Locuteurs du corpus** (`6e30e35`, `CorrectionsLocuteursCorpus.vue`) : vérifier en amont, ne demander que le choix utile, nommer les personnes et les entretiens, ne signaler que les différences constatées. Le bilan fermable apparaît après réussite, jamais avant.
- **Messages distants** (`aae7e1c`, `src/renderer/messagesDistant.ts`) : employer les mêmes mots pour une même situation et séparer le message utilisateur des informations d’assistance.

Ne pas transposer mécaniquement l’exécution directe des Locuteurs : **une action qui peut rendre un nom visible, modifier plusieurs entretiens ou retirer des choix demande une attention particulière**. Réduire les explications ne doit pas réduire le consentement.

**Cible indicative :** 60 à 70 % de mots en moins dans les fenêtres longues, à information utile constante. Ne pas imposer cette réduction à un message déjà court ou à un avertissement de confidentialité.

### Périmètre

- Entretien : onglet Pseudos, saisie, sélection, catégories, portée, compteurs, menu contextuel, exceptions et passage vers le corpus.
- Corpus : règles, alias, variantes, passages, validation en lot, confirmations, bilans et erreurs.
- Opérations locales et en ligne : accès, interruptions, reprise, abandon lorsqu’il existe, articulation avec le panneau des opérations à terminer.
- Import et export des correspondances, paramètres, légende, infobulles et aide associée.

Hors périmètre : changer les règles de détection, les décisions enregistrées, le format des fichiers, les droits ou les protocoles d’écriture ; refaire les Locuteurs ou les exports généraux. Ne pas modifier le résultat d’une action pour rendre son explication plus simple.

## 2. Contrat de présentation

| Situation | Présentation | Exemple |
|---|---|---|
| Le résultat est évident dans la ligne | Mise à jour sur place, sans fenêtre de succès | Catégorie passée à « LOC » |
| Saisie à corriger | Une indication près du champ, saisie conservée | « Saisissez un pseudonyme. » |
| Choix réel | Une question ; une action par réponse | « Utiliser Claire » / « Garder les deux » |
| Modification importante | Effet, nombre de passages et d’entretiens, risque, confirmation | « Supprimer partout » |
| Vérification en cours | Indication de progression si l’attente est perceptible | « Recherche des passages concernés… » |
| Réussite peu visible ou collective | Une ligne de bilan fermable, sans bouton de validation | « Pseudonyme modifié dans 5 entretiens. » |
| Blocage connu | Cause concrète et prochaine action | « Fermez l’entretien « Julie » pour continuer. » |
| Résultat partiel ou inconnu | État persistant, action sûre, accès au détail | « 3 entretiens sur 5 mis à jour. » / « Vérifier l’état » |
| Annulation avant envoi | Retour à l’état précédent, sans message | Ne pas afficher « Modification non engagée ». |

### Trois niveaux d’information

1. **Visible immédiatement** : titre, une à trois phrases, portée et chiffres utiles, risque éventuel, choix et boutons. Montrer tout obstacle qui empêche de poursuivre. Pas de liste systématique de ce qui ne change pas.
2. **« Voir les passages concernés » ou « Voir le détail »** : titres d’entretiens, extraits, avant/après, exceptions, choix masqués, éléments ignorés et motifs pertinents. Conserver l’accès au détail avant de confirmer. Ne pas y cacher une conséquence importante.
3. **« Informations pour l’assistance »** : diagnostic nettoyé, facultatif. Pas de jetons, chemins privés, contenu des journaux, table de correspondance ou transcription dans un diagnostic. Ne pas exposer les identifiants internes dans le texte courant. Ne pas afficher directement `Error.message` sans connaître sa provenance.

Un seul message principal par situation. Une fenêtre ouverte porte son propre message ; le bandeau de l’onglet ne le répète pas. Le panneau général signale une opération à terminer et conduit à l’action pertinente, sans reproduire tout son historique.

### Vocabulaire et rédaction

| Éviter dans le parcours courant | Préférer selon le contexte |
|---|---|
| promotion, pousser au corpus | partager cette règle, ajouter au corpus |
| définition locale, standalone, draft | règle de cet entretien, brouillon |
| pseudo divergent, aligner | deux pseudonymes, utiliser « Claire » |
| annotation, usage textuel lié, cible | passage, passage de cette règle, entretien concerné |
| couverture, englobante, incluse | masquer, expression plus longue, déjà masqué dans « … » |
| inventaire, résultat périmé | bilan, les compteurs ne sont plus à jour |
| publication, miroir, verrou | enregistrement en ligne, copie sur cet ordinateur, entretien en cours de modification |
| relire le suivi, réconcilier | vérifier l’état, voir ce qu’il reste à faire |

- Vouvoyer partout. Utiliser des verbes d’action et des pluriels réels : « 1 entretien », « 2 entretiens », jamais « entretien(s) ». Omettre les zéros accessoires. Dire explicitement « Aucun entretien ne sera modifié » lorsque c’est l’information essentielle.
- Conserver les mots métier **règle, alias, variante, exception** dans les commandes et la légende. Expliquer « exception » par « passage laissé en clair » et « alias » par « autre graphie du même nom ». Ne pas confondre une exception choisie et une erreur du logiciel.
- Distinguer « à pseudonymiser » (pas encore décidé), « laissé en clair » (choix explicite) et « déjà masqué » (expression plus longue). Un passage non traité n’est pas une exception.
- Éviter « OK », « Oui », « Confirmer » seuls. « Annuler » avant envoi ; « Fermer » ou « Reprendre plus tard » après un enregistrement. Ne jamais présenter la fermeture comme une annulation des changements déjà effectués.
- Employer les noms et pseudonymes dans le contexte où ils sont déjà consultables. Ne pas étendre l’affichage des identités originales aux notifications générales, aux vues pseudonymisées ou aux diagnostics.

## 3. Inventaire de départ et textes cibles

Les exemples utilisent des données fictives. Les chiffres proviennent du bilan réel de **l’opération concernée**, pas des compteurs généraux. Les propositions décrivent le texte principal ; les confirmations requises et les détails restent disponibles.

### 3.1. Dans l’entretien

| Situation ou texte actuel | Proposition | Comportement |
|---|---|---|
| « Sélectionne d’abord… », « Saisis un pseudo… » | « Sélectionnez un mot ou saisissez un nom. » / « Saisissez un pseudonyme. » | Indiquer le champ à compléter. |
| « … est déjà dans le tableau » | Montrer et mettre en évidence la ligne existante. | Lever le filtre qui la cache, sans créer de doublon. Message seulement si nécessaire. |
| Règle du corpus repérée dans un autre entretien | « 3 passages à pseudonymiser » | Le compteur suffit. Aucun message à l’ouverture, aucune application automatique. |
| « Pseudonymiser aussi : “Lyon” ? » et explication des mots de liaison | **Pseudonymiser aussi « Lyon » ?** — « Lyon → Ville témoin » | `Pas maintenant` / `Pseudonymiser aussi`. Indiquer la portée si elle n’est pas visible. |
| « Pseudo divergent » / « Aligner » | **Quel pseudonyme utiliser pour « Karine » ?** — « Corpus : Claire · Cet entretien : Rebecca » | `Utiliser « Claire »` / `Garder les deux` / `Annuler`. Ne proposer que les combinaisons admises. Adapter si deux variantes existent déjà. |
| « Couvrir des exceptions internes ? » | **Masquer aussi le texte laissé en clair ?** — « Dans 2 passages, pseudonymiser “Rue de la Gare” masquera du texte que vous aviez laissé visible. Votre choix sera conservé. » | `Annuler` / `Masquer quand même`. Le nombre désigne les passages concernés, pas nécessairement le nombre d’exceptions. |
| « La ligne a changé pendant la préparation. Recommencez la promotion. » | « Cette ligne a changé. Vérifiez-la avant de la partager. » | Invalider l’ancien accord. Ne pas relancer l’écriture. |
| « Des alias nouveaux recouvrent une règle existante… » | « “Lyons” appartient déjà à la règle “Lyon → Ville”. » | `Voir la règle` si elle est identifiée et accessible ; sinon indiquer où vérifier les alias. |
| Suppression refusée car la règle est utilisée ailleurs | « Cette règle est utilisée dans d’autres entretiens. Pour la supprimer partout, ouvrez le corpus. » | Ne pas transformer la croix locale en suppression globale. |
| « La modification exige le parcours global qualifié. » | « Cette règle ne peut pas être modifiée ici. » | Proposer le chemin vers le corpus seulement s’il est disponible. |
| « Modification non engagée… » | Aucun message en cas d’annulation. | En cas de refus réel, indiquer la cause connue. |

**Dialogue de portée à utiliser comme premier prototype :**

> **Où remplacer « Claire » par « Rebecca » pour « Karine » ?**
>
> **Dans cet entretien uniquement** — Ce nom sera désormais géré séparément ici.
>
> **Dans tout le corpus** — Cet entretien sera enregistré et fermé. Vous verrez le bilan avant de confirmer.
>
> `Annuler`

Ne pas confondre trois gestes : changer le pseudonyme **ici seulement**, **dissocier la règle pour tous les entretiens**, ou **supprimer les pseudonymisations**. Quand le curseur entraîne une dissociation globale, le dire avant de quitter l’entretien. Quand une variante est retirée, nommer celle qui reste et expliquer son effet sur les passages concernés. Vérifier également le retour en brouillon : les passages concernés peuvent redevenir visibles.

### 3.2. Règles du corpus

Utiliser le même ordre de lecture dans les cinq fenêtres : **action → effet chiffré → conséquence particulière → détail → consentement → boutons**. Ne pas afficher simultanément les textes de préparation, de confirmation et de reprise. Conserver les cases de confirmation actuellement requises, avec un libellé court et spécifique. Toute proposition de suppression d’une confirmation doit être arbitrée séparément.

| Geste | Titre et contenu principal proposés | Bouton principal |
|---|---|---|
| Créer depuis le corpus | **Créer la règle « Lyon → Ville »**. « Les passages trouvés resteront à traiter. » | `Créer la règle` |
| Ajouter un alias | **Ajouter « Lyons » à la règle « Lyon » ?** « Les nouveaux passages seront proposés, sans être modifiés. » | `Ajouter l’alias` |
| Ajouter une variante | **Ajouter « Rebecca » comme second pseudonyme ?** « Les passages existants gardent leur pseudonyme. » | `Ajouter la variante` |
| Renommer | **Remplacer « Claire » par « Rebecca »**. « 32 passages dans 5 entretiens. » Si pertinent : « Les passages laissés en clair le resteront. » | `Renommer` |
| Retirer une variante | **Retirer « Rebecca » ?** « “Claire” deviendra le seul pseudonyme de cette règle. 18 passages concernés dans 3 entretiens. » Si pertinent : « Les passages laissés en clair le resteront. » | `Remplacer et retirer` |
| Retirer un alias | **Retirer « Lyons » de la règle « Lyon » ?** « Que faire des passages déjà traités ? » | `Retirer l’alias` après choix explicite |
| Dissocier | **Gérer « Karine » séparément dans chaque entretien ?** « Les 5 entretiens gardent leurs pseudonymes et exceptions. Les prochaines modifications ne seront plus partagées. » | `Dissocier` |
| Supprimer | **Supprimer la règle « Karine → Claire » partout ?** Voir maquette ci-dessous. | `Supprimer partout` |

**Cas conditionnels à ne pas perdre :**

- Aucun usage : « Cette règle n’est utilisée dans aucun entretien. Seule la règle sera retirée. » Ne pas annoncer une transformation locale fictive. Pour une variante inutilisée, même principe à l’échelle de la variante.
- Alias : distinguer « Garder les pseudonymisations et les exceptions » de « Retirer les pseudonymisations et les exceptions ». Dans ce second cas, afficher le risque de réapparition des noms **au moment du choix**. Le bilan initial étudie la conservation sans présélectionner la réponse. Le réutiliser si l’utilisateur choisit de garder les décisions ; recalculer si le mode du bilan change.
- Deux règles portent le même pseudonyme : « Une autre règle utilise déjà “Claire”. Les deux règles resteront distinctes. » Ne pas présenter cette situation comme une fusion ou comme un blocage si elle ne l’est pas.
- Renommer une variante ne change pas le pseudonyme mémorisé des exceptions ; retirer cette variante peut le remplacer sans les pseudonymiser. Distinguer **passages concernés** et **remplacements visibles**. Signaler les choix masqués ou qui redeviennent visibles lorsqu’ils existent.
- Si l’action n’est pas annulable depuis le Journal, le préciser avant confirmation. En ligne, si une interruption peut laisser une partie des changements enregistrée, l’indiquer brièvement au moment de confirmer.

**Maquette de suppression avec usages :**

> **Supprimer la règle « Karine → Claire » partout ?**
>
> **32 passages dans 5 entretiens**, dont 2 laissés en clair.
>
> Les pseudonymisations et exceptions de cette règle seront supprimées. **Les noms d’origine pourront redevenir visibles.**
>
> Cette suppression ne peut pas être annulée depuis le Journal.
>
> ▸ Voir les passages concernés
>
> ☐ Je confirme la suppression de cette règle et des choix associés.
>
> `Annuler` · `Supprimer partout`

### 3.3. Passages, validation en lot et bilans

- Remplacer « Déplie un entretien… Ajuste puis Valide » par une légende brève : « Cochez pour pseudonymiser. Utilisez 🚫 pour laisser en clair. » Expliquer le retour à l’état « à traiter » sur la commande correspondante et dans l’aide. Si choisir une variante coche le passage, l’indiquer près du menu.
- « Absorbée par une entité plus large » → « Déjà masqué dans “Rue de la Gare”. » Ne citer l’expression que si elle est connue et affichable.
- « Résultat périmé » → « Les compteurs ne sont plus à jour. » `Actualiser`. Ne jamais remplacer une lecture impossible par des zéros.
- Avant de quitter avec des modifications en attente : « Des changements ne sont pas enregistrés. » Distinguer rester, abandonner les changements et enregistrer selon les actions réellement disponibles. Ne pas confondre l’abandon d’une saisie et celui d’une opération partiellement enregistrée.
- Remplacer le bilan accumulant les noms des entretiens et les erreurs par un résumé et une liste repliable. **Un échec partiel ne doit jamais ressembler à une réussite totale.**

| Résultat confirmé | Message proposé |
|---|---|
| Renommage | « Pseudonyme modifié dans 5 entretiens. » |
| Dissociation | « Règle dissociée. Les 5 entretiens gardent leurs pseudonymes. » |
| Suppression | « Règle supprimée. 5 entretiens mis à jour. » Si des choix masqués redeviennent visibles, l’indiquer. |
| Ajout visible dans la ligne | Pas de deuxième bilan ; sinon « Variante ajoutée. » |
| Validation partielle | « 3 entretiens mis à jour. 2 restent à traiter. » `Voir les 2 entretiens` |
| Aucune différence | Laisser `Enregistrer` désactivé plutôt qu’afficher « Aucun changement à valider ». |

### 3.4. Blocages, interruptions et reprise

Le texte est commun quand la conséquence est identique. L’action proposée dépend **des capacités et de l’état vérifiés**. Le tableau n’autorise aucune nouvelle commande.

| Situation prouvée | Message principal | Suite autorisée |
|---|---|---|
| Entretien ouvert sur ce poste | « Fermez l’entretien “Julie” pour continuer. » | `Voir l’entretien` si possible. Protéger les saisies. |
| Autre personne en cours de modification | « L’entretien “Julie” est en cours de modification. » | `Vérifier à nouveau` ; ne pas demander de fermer un entretien sur ce poste. |
| Lecture seule ou hors ligne | « Vous pouvez consulter les règles, mais pas les modifier. » | Indiquer comment rétablir l’accès si la cause est connue. |
| Données modifiées depuis le bilan | « Le corpus a changé. Vérifiez le nouveau bilan. » | `Revoir les changements` ; nouveau consentement si nécessaire. |
| Limite connue | « Cette action est limitée à 20 entretiens. » | Utiliser la limite réelle. Ne pas suggérer un découpage impossible. |
| Interruption avec succès partiels confirmés | « Renommage interrompu. 3 entretiens sur 5 mis à jour. » | `Voir la suite` → bilan restant → confirmation. Indiquer si d’autres actions restent bloquées. |
| Dernier enregistrement incertain | « Impossible de savoir si la dernière modification a été enregistrée. » | `Vérifier l’état` uniquement pour la vérification ; aucune nouvelle écriture. |
| État impossible à lire | « Impossible de vérifier l’avancement pour le moment. » | `Vérifier à nouveau` ; conserver le dernier état connu, identifié comme tel. |
| Enregistré en ligne, copie locale incomplète | « Changements enregistrés en ligne. Votre copie doit être actualisée. » | `Actualiser` ou commande existante équivalente, jamais refaire l’action. |
| Nouvelles utilisations découvertes | « 2 autres entretiens sont maintenant concernés. » | Montrer les changements de périmètre avant un nouvel accord. |
| Abandon d’une suppression partielle, si autorisé | « La règle sera conservée. Les choix déjà supprimés dans 3 entretiens ne seront pas rétablis. » | `Continuer la suppression` seulement si disponible, ou `Retour` / `Abandonner la suppression`. |

Ne jamais affirmer « Rien n’a changé » sans preuve. N’utiliser « Réessayer » pour une écriture que si son innocuité est établie. Ne pas déduire une cause précise d’un simple indicateur d’indisponibilité. Un suivi introuvable n’est pas une preuve de réussite.

### 3.5. Import et export des correspondances

- Export : **« Ce fichier contient les noms d’origine. Gardez-le confidentiel. »** Avertissement visible et confirmation conservée. Si export partiel : préciser les entretiens manquants et conserver l’acceptation distincte. Si l’export s’appuie sur la copie du poste, dire qu’elle peut différer de la version en ligne.
- Compatibilité V1 : annoncer les pertes concrètes avant le choix ; détailler les lignes non convertibles. Ne pas laisser croire à une conservation complète des catégories, portées et provenances.
- Import : « L’import ajoute des règles sans modifier les passages du texte. » Présenter séparément les changements de pseudonymes des locuteurs sélectionnés. Aucun entretien ou locuteur sélectionné d’office ; conserver les confirmations et la vérification des homonymes.
- Résumer ajouts, conflits et éléments ignorés ; détailler les différences à la ligne. Après correction, signaler si les choix doivent être refaits. Remplacer les paragraphes spécifiques aux fournisseurs par les contraintes réellement applicables à cet import.

## 4. Déroulement du chantier

Chaque lot doit pouvoir être relu et testé séparément. Distinguer dans les commits **les textes**, **la présentation** et **les changements de déroulement**. Ne pas lancer une réécriture commune des opérations métier.

### Lot 0 — Inventaire exhaustif et référence avant travaux

- [ ] Compléter l’inventaire ci-dessus par un relevé des variantes réellement affichées, y compris les messages construits, erreurs remontées du main, confirmations natives, menus, titres et noms accessibles. Partir des parcours, pas seulement d’une recherche de chaînes.
- [ ] Pour chaque message : identifiant stable, fichier et événement, état des données, texte actuel, décision (`garder`, `réécrire`, `replier`, `supprimer`, `automatiser`), proposition, risque à préserver et test associé. Regrouper les doublons en listant tous leurs points d’affichage.
- [ ] Capturer les écrans de référence avec les mêmes données synthétiques : cas normal, sans usage, exception, conflit, interruption. Ne pas utiliser de vrais entretiens. Conserver les captures de travail hors du dépôt.
- [ ] Faire relire trois prototypes avant généralisation : choix de portée, suppression avec risques et reprise incertaine.

### Lot 1 — Entretien et exceptions

- [ ] Traiter `PanneauAnonymisationEntretien.vue`, `useAnonymisationEntretien.ts`, les commandes de `useAnnotationsEntretien.ts` et les passages vers le corpus dans `sonal.ts`.
- [ ] Harmoniser saisie, doublons, choix de portée, pseudonymes différents, mots de liaison, exceptions masquées, retrait et retour en brouillon. Vérifier les messages de catégories et de lecture seule.
- [ ] Préserver le repérage des règles du corpus sans saisie automatique, les catégories et les variantes. Une confirmation devenue périmée ne doit rien appliquer.

**Sortie :** l’utilisateur distingue ce qui se passe ici et ailleurs ; l’annulation avant envoi ne produit ni mutation ni faux message d’erreur.

### Lot 2 — Fenêtres des règles du corpus

- [ ] Commencer par `RenommageVarianteAnon.vue` et `SuppressionRegleAnon.vue`, puis `DissociationRegleAnon.vue`, `RetraitVarianteAnon.vue`, `RetraitAliasAnon.vue`, `FormulaireRegleAnon.vue` et `EditionPseudosAnon.vue`.
- [ ] Appliquer les maquettes, distinguer les règles sans usage, masquer les chiffres sans intérêt, replier les détails et associer les obstacles à des titres d’entretiens lisibles.
- [x] Préparer automatiquement le bilan local et distant quand la demande est complète et autorisée. Ne pas doubler le bilan déjà automatique du retrait d’alias. Aucune analyse à chaque frappe : après modification du nom dans le bilan, `Voir les changements` demande un nouveau calcul.
- [ ] Vérifier qu’ouvrir, fermer, revenir en arrière ou changer de règle ne déclenche jamais une application. Une préparation ne vaut pas confirmation.

**Sortie :** l’effet et le risque sont compréhensibles sans déplier le détail ; chaque variante destructive reste explicitement confirmée.

### Lot 3 — Actions courantes, bilans et erreurs

- [ ] Reprendre `PseudonymisationCorpus.vue`, `TableReglesAnon.vue`, `BadgesAnon.vue`, `useAnonymisationCorpus.ts` et les messages du détail des passages.
- [ ] Séparer les bilans, avertissements et erreurs aujourd’hui réunis dans `messagePseudo` ou `hintAnon`. Éviter les concaténations de paragraphes. Ne jamais afficher un succès avant la confirmation effective.
- [ ] Bilan fermable pour une modification collective ; conserver les échecs non résolus. Effacer un ancien succès au changement de contexte, pas une alerte d’opération à terminer.

**Sortie :** un lot mixte indique les réussites et les échecs sans devoir lire le détail ; aucune erreur ne se présente comme un succès.

### Lot 4 — Opérations en ligne et reprises

- [ ] Relier les états de chaque opération aux formulations de la section 3.4. Vérifier aussi `OperationsAterminer.vue` et les entrées depuis le corpus et l’entretien.
- [ ] Distinguer ce qui est consultable, préparable, confirmable ou bloqué. Automatiser seulement les lectures sûres. Vérifier l’effet réel des commandes nommées « relire » ou « reprendre » avant toute automatisation.
- [ ] Conserver le suivi après fermeture et relance. Un résultat inconnu interdit le rejeu ; un changement de périmètre impose une nouvelle vérification. Pas de bouton universel « Continuer ».

**Sortie :** démontrer séparément sur GitLab et WebDAV l’interruption, la réponse perdue, la reprise et l’actualisation de la copie sans double écriture.

### Lot 5 — Correspondances

- [ ] Reprendre `EchangesCorrespondances.vue` et les erreurs de lecture, validation, import, export et reprise qu’il affiche. Séparer les décisions sur les règles de celles sur les locuteurs.
- [ ] Vérifier la confidentialité, l’export incomplet, les limites V1, les collisions, les corrections de saisie et les différences entre stockage local et en ligne.

**Sortie :** on sait avant validation si le fichier contient les vrais noms, ce qui manquera et quels entretiens changeront.

### Lot 6 — Cohérence visuelle, accessibilité et aide

- [ ] Vérifier `LegendeAnon.vue`, paramètres, infobulles, symboles, menus, textes d’attente et boutons. Même action = même libellé. Ne pas laisser les anciens textes dans les attributs `title` ou `aria-label`.
- [ ] Rendre les choix utilisables au clavier ; titre accessible, focus initial prudent, retour au déclencheur, Échap avant confirmation, pas de validation destructive involontaire par Entrée. Ne pas confondre fermeture et interruption pendant l’enregistrement.
- [ ] Réserver `role="alert"` aux erreurs nécessitant une attention immédiate, `role="status"` aux bilans et progressions. Ne pas compter seulement sur la couleur ou une infobulle.
- [ ] Vérifier fenêtres étroites, zoom, titres longs, plusieurs alias, noms identiques et grandes listes. Actualiser `docs/user/traiter/pseudonymiser.html`, `docs/user/vue-corpus.md`, les captures concernées et la documentation développeur si le parcours change.

### Lot 7 — Recette finale

- [ ] Rejouer les scénarios ci-dessous, comparer aux captures initiales, solder chaque entrée de l’inventaire et consigner les écarts justifiés.
- [ ] Faire essayer sans explication préalable : « Où le pseudonyme changera-t-il ? », « Le nom d’origine peut-il redevenir visible ? », « Que reste-t-il à faire après l’interruption ? » Corriger tout cas où la réponse oblige à consulter l’assistance.

## 5. Mise en œuvre et garde-fous

**Performances des corpus partagés.** À opération équivalente, la simplification de l’interface ne doit entraîner aucune lecture distante, acquisition de verrou, analyse complète du corpus ou écriture supplémentaire, sauf nécessité de sécurité démontrée. Comparer les appels avant et après, y compris à l’ouverture et en cas d’annulation. Préserver la revalidation avant écriture.

- Créer `src/renderer/messagesPseudonymisation.ts` pour les formulations **réellement communes** : nombres et accords, bilans et états de blocage. Tester les fonctions pures. Garder les questions propres à un geste près de sa fenêtre. Ne pas créer de moteur générique de dialogues ou de transactions.
- S’appuyer sur les données structurées existantes : opération, statut, effectifs, capacité et motifs connus. Ne pas piloter les boutons en analysant une phrase d’erreur. Quand l’information manque, utiliser un message prudent ; isoler toute évolution nécessaire du contrat de données.
- Mutualiser la présentation des bilans et des détails seulement après validation des premiers prototypes. Les composants métier restent responsables des actions possibles, du consentement et du suivi.
- Préserver la chaîne **lecture fraîche → bilan → consentement → revalidation → écriture protégée → contrôle → résultat ou reprise**. Préserver les règles de lecture seule, les confirmations, les limites, la protection des exceptions, les sauvegardes avant fermeture et les contrôles de concurrence.
- Un changement de saisie, de règle, d’entretien ou de corpus invalide toute réponse tardive devenue inapplicable. Pas de double lancement, pas de confirmation réutilisée, pas de réenvoi automatique d’une opération incertaine. Un succès déjà acquis ne doit pas être rejoué.

Références : [Locuteurs du corpus](../../docs/dev/traiter/locuteurs/corpus.md), [pseudonymisation dans l’entretien](../../docs/dev/traiter/pseudonymisation/entretien.md), [opérations du corpus](../../docs/dev/traiter/pseudonymisation/corpus.md), [garanties par fournisseur](../../docs/dev/traiter/pseudonymisation/fournisseurs.md) et [opérations interrompues](../../docs/dev/distant/operations-interrompues.md).

## 6. Preuves à réunir

| Scénario | Vérification décisive |
|---|---|
| Brouillon → entretien → corpus, puis autre entretien | Catégorie conservée, règle proposée, aucune pseudonymisation implicite dans le second entretien. |
| Pseudo différent, portée locale ou globale, annulation | Les intitulés correspondent aux données effectivement modifiées ; les autres entretiens restent intacts dans le cas local. |
| Expression longue contenant une exception | Refus sans modification ; après accord, le texte est masqué et l’exception réapparaît au retrait. |
| Alias ou variante ajouté, renommé, retiré | Tester zéro, un, plusieurs usages, choix masqués et exceptions ; distinguer le retrait d’une variante du renommage. |
| Dissociation et suppression de la même règle | Deux effets clairement distincts ; tester les noms qui redeviennent visibles et les choix indépendants conservés. |
| Application en lot, changement concurrent, droits insuffisants | Pas de faux succès ; les entretiens bloqués sont identifiables ; un bilan obsolète ne peut plus être confirmé. |
| Interruption et relance, état incertain, copie locale en retard | Une seule suite sûre proposée ; aucune écriture répétée ; les changements acquis sont conservés. |
| Import ciblé, export partiel et compatible V1 | Sélection explicite, risques et limites visibles, aucune divulgation dans le diagnostic. |
| Navigation rapide et accessibilité | Aucune réponse d’un ancien contexte, aucun double envoi, boutons utilisables au clavier et nommés sans ambiguïté. |

**Tests :** ajouter `test/messagesPseudonymisation.test.ts` pour les textes communs et états incompatibles. Compléter les tests de composants `test/*Anon*Renderer.test.ts`, `test/*AnonPanneau.test.ts` et les scénarios `e2e/anonymisation.e2e.ts`, `e2e/motsLiaison.e2e.ts`, `e2e/dissociation-anon.e2e.ts`, `e2e/suppression-anon.e2e.ts`, `e2e/retrait-variante-anon.e2e.ts` ainsi que les parcours distants concernés. Mettre à jour les attentes de texte tout en conservant les assertions sur les données, les confirmations, les commandes interdites et le nombre d’écritures. Vérifier `npm run typecheck` et les tests documentaires.

Pour tout test GitLab ou Nextcloud réel, préparer uniquement les bancs nécessaires avec `preparer_bancs_docker`. Pas de téléchargement, de reprovisionnement ni de boucle d’attente artisanale. Distinguer dans le bilan les tests réussis, non exécutés et sautés.

**Mesure avant/après :** comparer à données et état identiques les fenêtres de portée, d’exception, de renommage, de dissociation, de suppression, de retrait de variante et de reprise. Compter les mots visibles à l’ouverture et à la confirmation (titres, explications, cases et boutons compris ; hors extraits, listes de données et détails fermés). Relever aussi le nombre de clics sans choix réel. Publier le résultat par parcours, pas uniquement une moyenne. Toute information de sécurité manquante bloque la livraison, même si la cible de réduction est atteinte.

## 7. Relevé de mise en œuvre

Comparaison avec `7ec3913` sur données fictives, dans Chromium. Comptage des groupes séparés par des espaces comportant une lettre ou un chiffre, hors extraits, listes et détails fermés. Les deux valeurs sont relevées après les lectures automatiques, puis au moment de donner l’accord. La dernière colonne ne compte ni l’ouverture, ni les choix, ni la confirmation.

| Parcours | Ouverture avant → après | Confirmation avant → après | Clics de préparation avant → après |
|---|---:|---:|---:|
| Portée Claire → Rebecca pour Karine | 61 → 40 | 61 → 40 | 0 → 0 |
| Expression masquant du texte laissé en clair dans 2 passages | 38 → 28 | 38 → 28 | 0 → 0 |
| Pseudonymes différents | 24 → 16 | 24 → 16 | 0 → 0 |
| Renommage local prérempli, 30 passages dans 5 entretiens | 48 → 42 | 89 → 42 | 1 → 0 |
| Dissociation locale, 32 passages dont 2 exceptions dans 5 entretiens | 117 → 53 | 117 → 53 | 0 → 0 |
| Suppression locale, même périmètre | 113 → 59 | 113 → 59 | 0 → 0 |
| Suppression locale sans usage | 126 → 38 | 126 → 38 | 0 → 0 |
| Retrait de variante local, 32 passages dont 2 exceptions dans 5 entretiens | 123 → 61 | 123 → 61 | 0 → 0 |
| Suppression GitLab incertaine après 3 entretiens | 140 → 21 | Aucune écriture proposée | 0 → 0 |

La réduction reste inférieure à la cible indicative sur plusieurs bilans : les conséquences pour les exceptions, la visibilité des noms, le Journal et le consentement restent explicites. Pour une suppression, une dissociation, un retrait de variante ou un renommage prérempli en ligne, le clic de préparation est supprimé (1 → 0). Une reprise exige toujours une vérification et un nouvel accord avant écriture.

### Recette distante ciblée

| Banc Electron | Premier passage | Scénarios en échec rejoués après correction des tests |
|---|---:|---:|
| GitLab | 19 réussis sur 20 | 1 réussi sur 1 |
| Nextcloud A et B | 26 réussis sur 42 | 16 réussis sur 16 |

Aucun scénario sauté dans cette sélection. Les 45 réussites initiales n’ont pas été rejouées. Les contrôles portent notamment sur les données conservées, les changements concurrents, le nouvel accord et les écritures réellement acceptées après interruption. Les bancs WebDAV distinguent les réservations abandonnées par ce poste des verrous natifs que l’application ne peut pas reprendre de force. Voir les [garanties par fournisseur](../../docs/dev/traiter/pseudonymisation/fournisseurs.md#webdav).

Les dix scénarios WebDAV avec relance attendaient jusqu’à deux minutes chacun une fenêtre réservée à la première ouverture. Après correction de cette attente et des vérifications obsolètes, leur durée cumulée est passée d’environ 31 minutes en échec à 7 minutes en réussite. Ces durées mesurent les scénarios de test, pas le coût des opérations dans l’application.

Complément hors de cette sélection : `e2e/correspondances-webdav.e2e.ts`, 4/4 sur Nextcloud A et 4/4 sur B, sans saut. Vérification de l’avertissement de confidentialité, des données conservées et des reprises après relance sans rejeu.

Essai avec préparation manuelle, non retenue : 796 tests Vitest, 37 scénarios Electron locaux, 5 sur chaque Nextcloud et 12 sur GitLab réussis, sans saut dans cette sélection. Sur GitLab, 11 réussites au premier passage et une relance isolée réussie après une erreur de résolution DNS (`EAI_AGAIN`). Construction, vérification des types et tests documentaires réussis. Ces relances ciblées ne constituent pas une réexécution de toute la campagne initiale.

### Coût des opérations sur corpus partagé avant réutilisation des lectures

**Décision : garder le bilan automatique**, y compris en ligne. L’essai manuel évitait la lecture en cas d’annulation avant bilan, mais imposait un clic supplémentaire à chaque opération. Les mesures de la variante manuelle ne décrivent donc pas l’interface retenue. La lecture anticipée à l’ouverture reste un écart au garde-fou de performance en cas d’annulation.

Comparaison Electron entre `7ec3913`, `e74c401` (automatique, retenu) et l’essai manuel. Corpus synthétique de trois entretiens, dont deux concernés, même règle et profils neufs. Sonde temporaire sur `fetch` du processus principal installée avant connexion, limitée au projet GitLab ou au dossier WebDAV. Compteurs remis à zéro après ouverture du corpus et entre les étapes. Les actions du second poste sont exclues. Les temps sont des observations ponctuelles, pas une garantie de latence.

| Action | Lectures à l’ouverture : référence → automatique → manuel | Lectures de l’ouverture au bilan demandé : référence → manuel |
|---|---:|---:|
| Suppression, dissociation, retrait de variante (chacun) | 0 → 5 → 0 | 5 → 5 |
| Renommage prérempli GitLab | 0 → 7 → 0 | 7 → 7 |
| Renommage prérempli WebDAV | 0 → 6 → 0 | 6 → 6 |
| Import de correspondances | 0 → 0 → 0 | 5 → 5 après sélection du fichier |
| Retrait d’alias | 5 → 5 → 5 | 5 → 5 |

Le bilan demandé lit chaque entretien une fois. Aucun verrou ni écriture pendant ces préparations ; annuler avant ou après bilan n’ajoute aucun appel. Pour l’alias, choisir « Garder » ajoute zéro appel, puis passer à « Retirer » et revenir à « Garder » coûte cinq lectures par changement, comme à la référence. L’alias et les douze entretiens ont été mesurés sur GitLab et Nextcloud B. Sur A, comparaison directe référence → manuel pour les autres opérations.

**Douze entretiens, suppression.** À l’ouverture, 0 → 14 → 0 lectures. Durée jusqu’à la fenêtre utilisable : 69 → 874 → 58 ms sur GitLab, 56 → 3 429 → 61 ms sur Nextcloud B. Le bilan demandé reste à 14 lectures (904 → 907 ms sur GitLab, 3 971 → 3 954 ms sur B). Ordre des trois mesures : référence → automatique → manuel. L’économie de l’essai manuel porte sur l’annulation avant bilan, pas sur la vérification des données.

**Suppression partielle et reprise.** Un autre poste tient le deuxième entretien au premier accord, puis le rend. Vérification de la case décochée, nouvel accord et contrôle distant de la disparition de la règle et du suivi. Les compteurs ci-dessous sont identiques à la référence. Les durées additionnent les trois étapes, hors bilan initial et intervention du second poste.

| Banc | Appels HTTP : premier accord / bilan de reprise / dernier accord | Lectures | Demandes d’acquisition ou reprise de verrou | Écritures métier HTTP | Durée référence → manuel |
|---|---:|---:|---:|---:|---:|
| GitLab | 32 / 5 / 29 | 43 | 10 | 4 | 11,77 → 11,75 s |
| Nextcloud A | 43 / 5 / 42 | 46 | 4 | 4 | 27,54 → 26,00 s |
| Nextcloud B | 44 / 5 / 42 | 47 | 4 | 4 | 27,04 → 26,47 s |

Les appels incluent la gestion des verrous ; les acquisitions sont des demandes, pas un décompte des droits obtenus. Un commit GitLab peut modifier plusieurs fichiers. Les compteurs réseau concordent sur les 94 étapes comparées, sans mesure directe du temps processeur. Seule la suppression a été comparée jusqu’à l’écriture et à la reprise ; pour les autres actions, cette mesure porte sur l’ouverture, le bilan et l’annulation.

### Détection des changements et réutilisation des lectures

Le repérage des occurrences et la synchronisation du miroir sont distincts du bilan d’une modification. `MiroirDistant.tirer()` compare déjà les versions par fichier. Le bilan automatique vérifie ses propres sources publiées, indépendamment du miroir. Un entretien peut changer sans modification de `corpus.crp`.

- [x] Ne pas relancer l’analyse locale du panneau après une synchronisation si les compteurs restent à jour. Conserver le suivi des opérations, la lecture après invalidation et l’actualisation manuelle (`test/retraitVarianteAnonPanneau.test.ts`).
- [x] Réutiliser en mémoire les sources publiées vérifiées, de manière limitée au corpus et à la session. Sur GitLab, comparer le commit de la branche, puis les identifiants des fichiers si nécessaire. Sur Nextcloud, comparer les versions fortes des fichiers d’`entretiens/` par inventaire groupé et vérifier `corpus.crp`. Ne pas se fier à la seule copie locale ni à une date.
- [x] Mesurer à froid, à l’identique et après une modification isolée par un autre poste. Vérifier aussi les ajouts, suppressions, changements de droits et versions absentes ou ambiguës. Sans preuve, relire ou bloquer. Ne réutiliser ni accord ni jeton ; préserver la revalidation avant écriture et les contrôles de disponibilité.

**Mesures après optimisation.** Même sonde Electron, suppression sur douze entretiens, annulation puis réouverture. Le deuxième compte a ensuite modifié uniquement `e3.json`, sans changer `corpus.crp`. Le bilan suivant identifie bien trois entretiens concernés au lieu de deux. Les cellules indiquent les requêtes HTTP puis la durée jusqu’à l’affichage du bilan. Mesures ponctuelles sur bancs locaux, pas une moyenne.

| Banc | Premier bilan | Sans changement | Un entretien modifié |
|---|---:|---:|---:|
| GitLab | 14 / 1 383 ms | 1 / 139 ms | 4 / 347 ms |
| Nextcloud A | 14 / 3 900 ms | 3 / 874 ms | 4 / 1 359 ms |
| Nextcloud B | 14 / 3 920 ms | 3 / 1 384 ms | 4 / 1 361 ms |

Les trois colonnes représentent respectivement **12, 0, 1** téléchargements d’entretiens. L’annulation n’ajoute aucun appel. La première ouverture garde son coût, même en cas d’annulation. Le bénéfice concerne les bilans suivants, y compris d’autres actions sur le même corpus. Le bilan est recalculé en mémoire. Sans preuve de version, la vérification des métadonnées peut s’ajouter à une lecture complète (arbre paginé sur GitLab, inventaire du dossier sur Nextcloud).

Avec trois entretiens, contrôle des aperçus de suppression, dissociation, retrait de variante, renommage, import et retrait d’alias. Sur GitLab et Nextcloud B, passer de « Garder » à « Retirer » puis revenir à « Garder » ne retélécharge aucun entretien inchangé. Pour la suppression partielle, les volumes premier accord / bilan de reprise / dernier accord restent ceux de la référence sur les trois bancs ; contrôle du résultat publié. Les tests de `test/gitlab/suppressionsAnon.test.ts` et `test/webdav/suppressionsAnon.test.ts` vérifient notamment qu’un ancien consentement ne peut pas couvrir un nouvel entretien.

Restent la confrontation à l’inventaire, la fin de la revue ergonomique et d’accessibilité et la relecture des prototypes par des utilisateurs. Les captures de travail ne sont pas publiées.
