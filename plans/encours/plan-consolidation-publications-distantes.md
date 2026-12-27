# Plan — consolider l’architecture des publications distantes

**Statut : consolidation terminée pour les quatre familles de références. Réorganisation validée en mémoire, option A appliquée et qualifiée à deux comptes sur GitLab et dans Electron sur les deux Nextcloud.** Préalable au [plan des publications collectives](plan-publications-collectives.md). Aucun cache ni nouvelle tentative ajoutés.

**Objectif :** pouvoir modifier une règle de cohérence sans la réécrire pour chaque fournisseur, et retrouver facilement qui possède la révision à envoyer, qui protège les données et qui décide de la reprise après une panne.

**Ordre de travail :** constater le comportement actuel → réorganiser sans le changer → corriger séparément les écarts confirmés → mesurer les optimisations dans le plan suivant. Ne pas mêler ces étapes dans une même modification.

## 1. Périmètre et responsabilités

Le problème n’est pas le nombre de lignes. Par exemple, l’ancien nom de la garde WebDAV évoquait les seuls pseudonymes alors qu’elle intervient dans presque toutes les publications d’entretien. À l’inverse, une transaction longue peut rester lisible si elle montre clairement l’ordre des protections et des écritures.

| Question | Où trouver la réponse après consolidation ? |
|---|---|
| Le geste est-il proposé et autorisé sur ce fournisseur ? | Politique des gestes commune au processus principal, distincte de la validation des données. Vérifier aussi l’interface réellement accessible. |
| Quelles références l’entretien peut-il conserver ou créer ? | Fonctions métier sans réseau, sans accès disque et sans dépendance à un fournisseur, dans `src/shared/corpus/`. |
| Quelles saisies restent à publier ? | La session de l’entretien, seule propriétaire des révisions, de la dernière base confirmée et de l’état d’édition. |
| Sur quelle version du catalogue s’appuie le contrôle ? | Le fournisseur, qui associe les octets lus à leur preuve de version. La copie de travail n’est pas une preuve. |
| Peut-on envoyer, libérer les droits ou conclure après une panne ? | Le protocole de publication et le journal du fournisseur. WebDAV et GitLab ne donnent pas les mêmes garanties. |
| Quelles opérations peuvent s’exécuter ensemble ? | La coordination du contexte et des transactions, pas les fonctions de validation métier. |

**Hors périmètre :** réécriture de `CorpusStore`, de `src/main/index.ts` ou du renderer, découpage de `corpus.crp`, nouveau format, service central de coordination, mécanisme universel de transaction. Ne pas ajouter de cache, d’attente automatique, de parallélisme ou de nouvelle tentative dans ce chantier. Ne pas modifier les plafonds ni fractionner les publications atomiques.

## 2. Établir la référence avant de déplacer le code

Les [sondes du diagnostic](plan-publications-collectives.md#où-les-publications-se-rejoignent) étaient temporaires. Les résultats décrivent le moteur sur données synthétiques, pas onze parcours Electron ni des temps de serveur réel.

- [x] Conserver dans les [tests comparatifs](../../test/publicationsEntretienDistant.test.ts) des cas représentatifs : correction de note seule, codage, choix lié à une règle, modification mixte et retour exact à la base publiée. Utiliser les mêmes données sur WebDAV coopératif, WebDAV natif et GitLab. Vérifier les fichiers obtenus et l’état de la session, pas les noms des méthodes internes.
- [x] Reproduire les deux ordres de concurrence : édition tierce ouverte avant une suppression directe ; définition retirée après chargement du corpus mais avant ouverture de l’entretien. Couvrir thème, catégorie de note, variable d’entretien et modalité de participation. Conserver un témoin où un simple changement de libellé reste compatible.
- [x] Identifier explicitement l’écart connu : pour le second ordre, WebDAV a accepté les huit candidats périmés et GitLab les a refusés. Pendant le nettoyage, isoler ce constat dans les tests de l’existant. Ne pas en faire une règle métier à conserver. Remplacer ces attentes lors de la correction en section 7.
- [x] Relever les échanges par geste et sauvegarder hors dépôt les huit rapports collectifs initiaux avant tout rejeu. Distinguer téléchargements, métadonnées, réservations, envois métier, octets et durée. Ne conserver ni contenu utilisateur ni journal privé dans les rapports.

| Publication explicite nominale, session déjà ouverte | Repère initial en mémoire |
|---|---|
| WebDAV coopératif | 7 requêtes : contrôle du droit d’entretien, 3 échanges de réservation du catalogue, 2 lectures du catalogue, 1 envoi de l’entretien. |
| WebDAV natif | 6 requêtes : même parcours sans la lecture du droit coopératif d’entretien. |
| GitLab | 1 lecture du catalogue, 1 commit de 3 actions : entretien, catalogue inchangé et droit d’édition. Ce n’est pas un décompte HTTP. |

**Référence :** 42 tests réussis avant déplacement (14 par parcours). Les huit rapports collectifs ont été copiés et vérifiés sous `test-results/dimensionnement/avant-consolidation/`, ignoré par Git. Les tests de session comptent les requêtes ou actions, pas les octets HTTP ; les rapports collectifs distinguent les contenus d’entretien et le nombre de lectures de catalogue.

**Sortie :** les tests distinguent la copie locale, le dernier contenu confirmé et ce que le serveur a effectivement reçu. Un changement de comportement est détectable avant la première extraction.

## 3. Remettre les composants communs à leur place

- [x] Sortir la [politique des gestes](../../src/main/politiqueGestes.ts) du dossier GitLab. Vérifier les capacités locales, WebDAV et GitLab, les refus par appel direct et les variantes qui changent la portée d’un geste. Ne pas ouvrir de commande supplémentaire.
- [x] Sortir du [journal d’import](../../src/main/distant/journalCorrespondancesWebDAV.ts) les [utilitaires WebDAV](../../src/main/webdav/validation.ts) `etagWebDAVFort` et `idWebDAVSain`. Conserver exactement les refus actuels. Un ETag fort ne prouve pas à lui seul que deux contenus Nextcloud sont identiques.
- [x] Renommer la garde en [GardePublicationWebDAV](../../src/main/distant/gardePublicationWebDAV.ts) selon son rôle de protection des publications d’entretien. Recenser les usages en session, création, reprise, transaction sous réservation existante et [réaffectation thématique](../../src/main/distant/operationsThemesWebDAV.ts). Conserver une seule instance partagée par contexte et une seule file locale d’envois.
- [x] Corriger les descriptions périmées : pseudo porté par l’[annotation](../../src/shared/entretien/annotation.ts), `participationIds` dans les [notes](../../docs/dev/traiter/notes/entretien.md), date de l’entretien dans le [store](../../src/main/corpusStore.ts), contrôle de nos propres sessions dans les [suppressions de définitions](../../docs/dev/distant/gestes.md). Actualiser les liens après déplacement.

**Compatibilité :** un renommage interne ne renomme ni les canaux IPC, ni les fichiers distants, ni les identifiants de réservation, ni les suivis privés. En particulier, relire un ancien `.publication-pseudos-webdav.json` avec sa destination, ses octets exacts et sa preuve de détention. Tester la reprise avec un suivi produit avant extraction.

Le [test de reprise historique](../../test/webdav/repriseEdition.test.ts) écrit directement le suivi v1, puis vérifie la reconnaissance des octets et la libération sans second envoi. Les déplacements ont passé 1 439 tests sur 51 fichiers avant extraction des règles.

## 4. Séparer validation métier et protection de l’envoi

Points de départ : [contrôles GitLab](../../src/main/gitlab/referencesDefinitions.ts), [assemblage de session](../../src/main/gitlab/assemblageSession.ts), [choix liés](../../src/shared/corpus/choixPseudosAnon.ts) et [protection des retraits WebDAV](../../src/shared/corpus/barriereDissociationWebDAV.ts).

- [x] Établir pour chaque famille ce qui est contrôlé aujourd’hui : existence de la définition, validité d’un choix nouveau, conservation d’une décision antérieure, interdiction temporaire de republier un ancien lien. Noter les différences intentionnelles et celles qui restent à expliquer.
- [x] Extraire les vérifications pures à partir du catalogue applicable, du candidat exact et, si nécessaire, de la base publiée confirmée. Réutiliser les fonctions communes déjà présentes. Laisser au fournisseur la lecture des fichiers, la vérification des versions, les protections propres aux opérations engagées et la traduction des erreurs.
- [x] Raccorder d’abord chaque fournisseur aux seuls contrôles qu’il appliquait déjà. Conserver les motifs de refus, l’ordre des contrôles observables et la possibilité de corriger dans la même session. Ne pas créer un paramètre général permettant de désactiver toutes les vérifications.
- [x] Vérifier séparément les créations et imports : une nouvelle règle ou identité peut faire partie de l’accord sans figurer encore dans le catalogue publié. Ne pas confondre ce cas avec une définition périmée. Conserver aussi les protections des déclarations locales pendant une dissociation.

**Matrice avant correction, publication ordinaire.** Les [règles sans réseau](../../src/shared/corpus/referencesDefinitions.ts) sont [testées directement](../../test/referencesDefinitions.test.ts). L’[adaptateur WebDAV](../../src/main/distant/referencesDefinitionsWebDAV.ts) décode les documents et intègre les ajouts convenus sans écraser une définition existante. Les deux fournisseurs gardent l’ordre de leurs refus.

| Contrôle | WebDAV coopératif et natif | GitLab |
|---|---|---|
| Identités et rapprochements | Contrôle commun des références des participations | Idem, refus traduit pour la session |
| Règle liée, variante active | Existence de la règle ; variante vérifiée si décision nouvelle, réactivée ou modifiée | Même règle lorsque la base est fournie, notamment en session |
| Exception avec pseudonyme mémorisé | Hors retrait, pas de contrôle du nouveau pseudo | Ancien pseudo conservable ; nouveau pseudo absent de la règle refusé |
| Retrait, suppression ou dissociation en cours | Ancien lien interdit même inchangé ; déclaration locale protégée sur les cibles de dissociation | Ancien lien interdit ; vérification propre à la barrière GitLab |
| Thème ou catégorie de note | Pas de vérification ordinaire | Existence, avec catégories par défaut si liste absente ou vide |
| Variable et modalité | Pas de vérification ordinaire | Existence pour les valeurs d’entretien et de participation ; l’existence seule ne vérifie pas la portée |

Le cas des exceptions est un **écart supplémentaire entre validateurs**, pas encore une reproduction depuis l’interface. L’examiner séparément de la suppression des quatre familles. Ne pas confondre une exception mémorisée et un choix actif.

**Sortie :** une règle commune peut être testée sur des objets métier sans instancier un serveur. À ce stade, le diagnostic comparatif reste identique, y compris l’écart connu.

## 5. Alléger les sessions WebDAV sans disperser leur état

Dans [sessions.ts](../../src/main/distant/sessions.ts), commencer par les responsabilités les moins liées à la publication. Évaluer le résultat après chaque extraction ; les noms de nouveaux fichiers ne sont pas imposés.

- [x] Rapprocher les lectures d’état public de l’[observation existante](../../src/main/distant/observationVerrousWebDAV.ts). Séparer l’observation des réservations abandonnées des décisions de reprise ou de libération. Une observation ne donne aucun droit.
- [x] Isoler les opérations sur les [copies de divergence](../../src/main/distant/copiesDivergenceWebDAV.ts) qui ne nécessitent pas la session entière. La session décide toujours quand protéger une saisie et quand elle peut être fermée.
- [x] Rendre lisible le parcours publication manuelle, périodique et fermeture. Garder ensemble la capture de la révision, le contrôle du droit et la confirmation de cette seule révision. Ne pas créer un second compteur, une seconde minuterie ou une seconde file de publication.
- [x] Tester une saisie pendant un envoi suspendu, une fermeture concurrente, la perte du droit, l’expiration, une modification distante et un redémarrage après réponse perdue. Utiliser des rendez-vous entre requêtes plutôt que des délais fragiles.

**Découpage retenu.** L’observateur est seul à réutiliser les lectures de badges. Il relit le serveur pour rechercher les éditions coopératives interrompues. La détection native conserve son accès au journal dans la session puisqu’elle doit aussi retirer les entrées libérées. Le stockage des divergences ignore le droit d’édition. `publierInterne` capture les octets et la révision ensemble ; `confirmerCandidat` applique la même confirmation après succès direct ou réponse perdue reconnue. Quatre [rendez-vous de fermeture](../../test/webdav/gardePublication.test.ts) vérifient les deux modes avec réponse normale ou perdue et une seconde saisie pendant le premier envoi.

**Arrêt immédiat** si une extraction permet de déclarer publiée une saisie plus récente, de fermer à tort, de rejouer un envoi incertain ou de rendre le droit d’un autre poste. Conserver les garanties de la [reprise WebDAV](plan-reprise-reservations-webdav.md).

## 6. Clarifier la coordination des transactions

- [x] Dans [transactions.ts WebDAV](../../src/main/distant/transactions.ts), distinguer l’assemblage des services, les incompatibilités entre opérations et les séquences d’écriture. Conserver une façade stable pour le [contexte](../../src/main/distant/contexte.ts). Vérifier que les services partagent les mêmes sessions, journaux et protections.
- [x] Rendre explicites les cas qui empêchent une nouvelle mutation : opération active, suivi illisible, résultat inconnu, miroir non réparé. Garder les exceptions de reprise propres à l’opération demandeuse. Ne pas remplacer ces distinctions par un unique indicateur « occupé ».
- [x] Examiner en priorité le groupe création, suppression et archivage des entretiens, puis les transactions de définitions et les écritures courtes. Extraire uniquement les groupes autonomes. Garder visibles l’ordre des réservations, des publications, des réparations et des libérations. Ne pas optimiser l’ouverture au passage.
- [x] Comparer avec les [transactions GitLab](../../src/main/gitlab/transactions.ts) et leur [contexte](../../src/main/gitlab/contexte.ts). Ne déplacer que les responsabilités réellement communes. Conserver les commits gardés, les droits et la reconnaissance d’une réponse perdue dans leur protocole propre.

**Découpage retenu.** `reservationsPour` assemble les mêmes protections pour sept services avec les préfixes historiques et une identité distincte par réservation. Les sessions en cours d’ouverture comptent en plus pour les corrections de locuteurs et retraits de variante. `autreOperationEnSuspens` exclut le seul demandeur et conserve la lecture ordonnée des suivis. Les refus par geste, les contrôles de miroir et les envois incertains restent séparés. La [corbeille](../../src/main/distant/corbeilleWebDAV.ts) vérifie un déplacement incertain sans le rejouer. Décider du sort du miroir et rendre la réservation au bon emplacement reste du ressort de la transaction.

**Non extrait.** La création publie l’entretien avant le catalogue ; la suppression fait l’inverse avant archivage. Les corrections courtes réutilisent des sessions, stabilisent aussi des sources non modifiées et réparent le miroir selon l’étape atteinte. Déplacer ces séquences imposerait de transporter les accès au store, aux droits, au miroir, aux sessions et aux envois incertains. GitLab garde ses contrôles dans un commit avec les droits et versions, et sa propre reprise ; pas de transaction générique commune. Aucun changement de la réservation à l’ouverture.

**Critère de fin du découpage :** si un nouveau module exige la quasi-totalité de l’état de son appelant, multiplie les rappels ou masque l’ordre critique des écritures, ne pas l’extraire. Noter le report et sa raison. Aucune cible de nombre de fichiers ou de lignes.

## 7. Valider le nettoyage, puis corriger l’écart de cohérence

### A. Clôturer la réorganisation à comportement constant

- [x] Comparer avec la section 2 : mêmes commandes accessibles, mêmes refus, mêmes contenus métier, droits et reprises. Aucun échange supplémentaire sur les parcours déterministes. Expliquer tout écart de durée plutôt que d’imposer un seuil sur une seule mesure.
- [x] Rejouer les [scénarios collectifs WebDAV](../../test/dimensionnement/collectifWebDAV.test.ts) après les extractions touchant la coordination. Les collisions initiales restent attendues à cette étape. Comparer aux [résultats de référence](../reflexion/plan-dimensionnement-corpus.md#34-travail-collectif-webdav-simulé).
- [x] Mettre à jour la [documentation développeur](../../docs/dev/distant/README.md) : chemin d’une publication, responsabilités et points d’entrée de la reprise. Dresser le bilan des extractions faites et écartées avant toute correction fonctionnelle.

**Bilan du nettoyage.** 2 011 tests sur 80 fichiers, un seul worker. Les 42 comparaisons initiales conservent les mêmes résultats, y compris les refus et les coûts nominaux. Typages Node, Vue et tests ciblés réussis. Les huit simulations collectives ont été rejouées en 114,86 s (113,95 s avant, un seul passage par scénario). Pour chaque poste et chaque étape, mêmes compteurs hors durées, mêmes chemins de publication et mêmes octets comptabilisés. Sept fois B refusé au profit de A ; dans le scénario de collision à l’ouverture, A et B refusés au profit de D. Même convergence après nouvel essai explicite. Pas de conclusion sur les performances d’un serveur réel, ni sur la fréquence de ces collisions. Pas de nouvelle qualification Electron ou Docker à cette étape.

### B. Corriger dans une modification distincte

**Constat avant correction.** Douze cas supplémentaires dans le [banc comparatif](../../test/publicationsEntretienDistant.test.ts) portent le fichier à 54 tests réussis. Un thème, la catégorie d’une autre note, une variable d’entretien ou une modalité de participation sont déjà invalides dans la base publiée. Seuls changent le texte d’une note valide et la date du fichier. WebDAV accepte les huit publications, GitLab refuse les quatre sans perdre le candidat. Une fois la référence réparée ou retirée, les douze sessions peuvent publier la correction de note. Ce constat est distinct d’une suppression entre deux ouvertures.

- **Option A retenue :** ne pas bloquer une correction indépendante. Autoriser la conservation du même lien invalide sur le même objet dans la dernière base confirmée, sa réparation ou son retrait ; interdire son ajout, son déplacement vers un autre objet et sa réintroduction après publication d’une réparation. Comparer les identifiants stables, la portée et le propriétaire de la valeur, pas seulement la présence de l’identifiant quelque part dans le fichier. Le refus de GitLab est assoupli pour les seules anomalies antérieures de ces quatre familles.
- **Option écartée :** exiger une réparation complète avant toute publication comme GitLab précédemment. Cela bloquerait aussi la publication d’une correction de note sans rapport sur WebDAV. Vérifier d’abord que l’interface permet de retrouver et réparer chacune des anomalies, y compris les valeurs dont la définition ne figure plus dans la liste.
- **Limite :** ne pas appliquer de tolérance aux retraits en cours, aux identités ni aux règles de pseudonymisation. Une création ou un import ne peut revendiquer une anomalie historique en utilisant le candidat comme base. Ne pas modifier le protocole de reprise ni publier seulement une partie des saisies.

- [x] Définir le traitement des références déjà invalides à l’ouverture : distinguer conserver, réparer, retirer et introduire une référence. Si la règle implique de bloquer des corrections sans rapport, demander un arbitrage avant de la généraliser. Ne jamais effacer silencieusement une donnée.
- [x] Refuser avant envoi une nouvelle référence à un thème, une catégorie de note, une variable ou une modalité disparus. Vérifier les catégories par défaut et les valeurs d’entretien et de participation. Transformer les tests de l’écart en tests de non-régression communs aux trois parcours distants.
- [x] Vérifier que l’auteur conserve sa copie et son droit encore valide, peut corriger puis publier une seule fois. Vérifier aussi la publication périodique, la fermeture et la saisie depuis l’entretien dans Electron. Un rafraîchissement de l’écran ne remplace jamais le contrôle de publication.

**Implémentation.** `verifierUsagesDefinitions` prend le candidat, les définitions applicables et la base publiée. Un identifiant ambigu dans l’une des versions ne prouve rien. Pour les valeurs, comparer le propriétaire, l’identifiant de variable et la modalité ; contrôler la portée d’une nouvelle valeur. Les créations GitLab ne fournissent plus le candidat comme historique. WebDAV complète le catalogue relu sous réservation avec les seuls ajouts convenus de l’import, sans remplacer de définition existante. Les contrôles précèdent le journal d’envoi WebDAV et le commit GitLab.

**Validation de la correction.** 2 033 tests réussis sur 80 fichiers, typages applicatifs Node et Vue et compilation Electron réussis. Les 57 tests comparatifs incluent 12 refus de publications mixtes sur catalogue périmé suivis d’une correction dans la même session, 12 conservations puis réparations et refus de réintroduction, et 3 vérifications de publication périodique puis de fermeture. Les tests de lots WebDAV déclarent désormais la variable qu’ils utilisaient sans la créer ; un cas vérifie séparément le refus sans définition. Les coûts nominaux et les protections du catalogue restent inchangés.

## 8. Vérifications et passage au chantier suivant

Après chaque lot, exécuter les tests concernés. Exemple de socle en mémoire, à adapter aux déplacements de fichiers :

```sh
node scripts/vitest.mjs run --maxWorkers=1 --silent=true \
  test/{politiqueGestes,publicationsEntretienDistant,referencesDefinitions,referencesLocuteursPublication}.test.ts \
  test/gitlab/{referencesDefinitions,choixPseudosPublication,definitionsSources,session}.test.ts \
  test/webdav/{validation,gardePublication,coordination,session,repriseEdition,transactions,suppressionDefinitions,contexte}.test.ts \
  test/{bilanMiroir,correctionsLocuteursWebDAV,operationsThemesWebDAV,notesEntretienParticipations}.test.ts
NODE_OPTIONS=--max-old-space-size=832 npm run typecheck
git diff --check
```

- [x] Ajouter les nouveaux tests comparatifs et les régressions des opérations traversées : imports, locuteurs, thématiques, retraits et reprise. Pour le bilan collectif : `TMPDIR=/dev/shm npm run test:dimensionnement:collectif:webdav`. Une seule campagne à la fois.
- [x] Qualifier les chemins modifiés sur petits corpus synthétiques à deux comptes, séparément sur Nextcloud coopératif, Nextcloud natif et GitLab. Suivre [AGENTS.md](../../AGENTS.md) : `preparer_bancs_docker` avant chaque banc réel, sans réinstallation, un seul Nextcloud à la fois. Distinguer ce qui est vérifié en mémoire, dans Electron et sur serveur réel.
- [x] Consigner les résultats, limites et décisions restantes. Ne pas engager d’optimisation tant qu’une régression de cohérence, de conservation des saisies ou de reprise reste inexpliquée.

**Qualification réelle de l’option A.** [GitLab à deux comptes](../../test/gitlab/qualificationSuppressions.test.ts), filtre `note sur catalogue périmé` : un cas réussi (six autres hors sélection), aucun commit pour le candidat refusé puis un seul pour la correction, ancienne valeur conservée. Le [scénario Electron](../../e2e/multi-utilisateur.e2e.ts) utilise le même [corpus synthétique](../../test/fixtures/suppressionDefinitions.ts) sur Nextcloud A et B. Lancer séparément avec `node_modules/.bin/playwright test e2e/multi-utilisateur.e2e.ts --project=pile --workers=1 -g 'note sur catalogue périmé.*8080'`, puis `8081`, après préparation du banc correspondant. Les deux passages ont réussi séparément : Nextcloud A avec verrou natif (34,4 s de scénario), Nextcloud B avec réservation coopérative (42,2 s). Ces durées comprennent toute la manipulation dans Electron et ne mesurent pas la seule publication.

Un premier compte retire une catégorie inutilisée après chargement du catalogue par l’autre. Dans Electron, l’auteur ouvre ensuite l’entretien, modifie la note, choisit la catégorie périmée et clique sur « Publier maintenant ». Le refus est visible, le fichier distant inchangé et le droit d’édition toujours détenu. En réouvrant la note, l’auteur retrouve sa saisie, choisit la catégorie valide et publie. Le second compte vérifie la note et la valeur historique intacte. Retour au corpus : réservation libérée dans les deux modes. Sur B, le test tient compte de la date `libereLe` du fichier libre. Les typages ciblés des tests et 202 tests en mémoire ont été revérifiés en fin de qualification.

**Limites.** Le cas réel couvre une catégorie de note supprimée et une valeur d’entretien historique. La matrice des quatre familles, les refus périodiques et la fermeture sur candidat invalide sont vérifiés en mémoire. Sur GitLab, la qualification utilise le moteur et non Electron. Elle ne constitue pas un essai de charge collective. L’écart concernant les exceptions de pseudonymisation reste à examiner séparément avant d’alléger les protections.

**Relais au [plan des publications collectives](plan-publications-collectives.md) :** évaluer d’abord le cache du dernier `corpus.crp` publié avec une preuve adaptée à chaque fournisseur. Mesurer séparément octets, requêtes, durée de réservation et refus. Une copie valide au moment de la lecture ne protège pas contre un changement ultérieur. Étudier ensuite les publications indépendantes et l’attente bornée, sans confondre deux succès sans deuxième clic et deux envois réellement parallèles.
