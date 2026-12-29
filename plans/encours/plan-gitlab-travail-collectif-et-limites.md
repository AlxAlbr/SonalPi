# GitLab — travail collectif, limites de publication et reprise

**Statut : en attente d’une reprise explicite.** Ce document regroupe les décisions et travaux GitLab encore ouverts. Il ne demande ni de modifier le banc, ni de relancer une campagne. Le [chantier actif](plan-publications-collectives.md) porte sur Nextcloud et les quatre familles de modifications. Les résultats WebDAV ne valent pas qualification GitLab.

**Deux problèmes indépendants.** Deux personnes doivent pouvoir enregistrer deux entretiens différents sans se gêner. Par ailleurs, sur un corpus de 200 entretiens, certaines opérations proposées sont aujourd’hui impossibles même avec un seul utilisateur. Augmenter la capacité du serveur ne lève pas les refus décidés par SonalPi avant envoi. Augmenter un plafond de SonalPi ne résout pas la concurrence.

À la reprise, traiter d’abord les deux publications et le budget des opérations refusées. Ces deux enquêtes ne dépendent pas l’une de l’autre : si le banc ne peut pas évoluer, continuer les mesures de seuils en mémoire. Conserver ici les décisions et cases à cocher, dans le [dimensionnement](../reflexion/plan-dimensionnement-corpus.md) les relevés détaillés, et dans la [documentation GitLab](../../docs/dev/distant/gitlab.md) les garanties effectivement livrées.

## 1. Deux auteurs, deux entretiens

- [x] [Deux comptes réels](../../test/gitlab/qualificationPublicationsCollectives.test.ts), même branche et même version de `corpus.crp`. Alice suspend son commit déjà préparé avant envoi. Bernard publie ; Alice termine ensuite. Deux notes confirmées, un commit par auteur, trois actions chacun (entretien, catalogue inchangé, droit). Il n’est pas démontré que le catalogue bloque ces deux auteurs.
- [x] [Départs simultanés sur le banc à deux fils Puma](../reflexion/plan-dimensionnement-corpus.md#36-deux-publications-de-notes) : résultat indéterminé côté client, deux réponses 400 après environ 54,7 s côté serveur ; contrôles internes `allowed` restés environ 54,4 s en file puis 401. Forte présomption de saturation, pas encore une cause vérifiée par comparaison. Ne pas traiter cela comme un conflit de fichier.
- [ ] Avec accord préalable seulement, essayer quatre fils au lieu de deux, ou une instance disposant déjà de capacité. Noter configuration avant/après, mémoire, swap, files internes et temps de réponse ; prévoir le retour arrière. Ne pas masquer le problème en allongeant les délais du client.
- [ ] Sur une **nouvelle racine synthétique**, rejouer le témoin puis les départs simultanés. Distinguer refus de branche certain, changement de garde, saturation et issue inconnue. Vérifier les commits réellement acceptés, pas seulement les tentatives HTTP : exactement une modification par auteur, deux contenus relus, catalogue inchangé, droits rendus et convergence des deux postes. Inverser les auteurs. Si l’échec persiste, vérifier aussi les contrôles d’accès internes.
- [ ] Tester le même entretien, deux postes du même compte, expiration ou perte du bail, publication automatique et fermeture pendant une saisie. Seule une collision de branche **certainement refusée** peut suivre le réessai borné existant après contrôle des gardes. Ne jamais renvoyer automatiquement un commit indéterminé.

## 2. Réexaminer les seuils avant de proposer de les relever

Objectif hors médias : **120 entretiens au quotidien, 200 en référence, 250 pour trouver la première limite**. Ces tailles ne sont pas un nombre de fichiers modifiés ni une garantie de capacité. Noter `N` membres, `C` entretiens distincts à modifier, `S` sources à protéger. Compter une cible une seule fois quand elle remplace sa propre garde. Les formules incluent le catalogue et son droit lorsqu’ils sont présents.

| Geste | Budget actuel en actions | Cas à résoudre ou à vérifier |
|---|---|---|
| [Suppression directe de définition](../../src/main/gitlab/transactions.ts) : thème, catégorie de note, variable ou modalité | `2N + 2` : une garde et un droit par membre | 120 → 242 ; 124 → 250 ; **125 → 252 ; 200 → 402**. Même une définition inutilisée peut être impossible à supprimer. Ne pas confondre avec un retrait par étapes. |
| [Corrections de locuteurs](../reflexion/plan-dimensionnement-corpus.md#29-corrections-de-locuteurs-depuis-le-corpus-gitlab) limitées aux cibles | `2C + 2` pour un renommage | 3/200 réussit ; **90/120 échoue en volume** (11,5 Mio de sources avant sérialisation), **150/200 en actions** (302). Inclure les modifications réciproques de rapprochement. |
| Regroupement, suppression d’identité vide, [retrait d’alias](../reflexion/plan-dimensionnement-corpus.md#28-catalogue-et-retrait-dalias-gitlab) avec garde de tous les membres | `N + C + 2` | À 200, 48 cibles au plus en nombre ; 49 dépassent. 150/200 → 352. Une identité vide coûte déjà 202 actions. Vérifier les deux traitements des décisions d’alias. |
| [Import de correspondances](../../src/main/gitlab/correspondances.ts) | `2C + 2`, maximum 124 entretiens distincts | [3/200 : 351 349 octets](../reflexion/plan-dimensionnement-corpus.md#32-import-de-correspondances-gitlab) ; 20 et 124 cibles de référence refusées en volume ; 124 petits fichiers acceptés ; 125 refusés en nombre. Distinguer règle commune seule et sélection locale. |
| Définitions dépendant de sources, [retrait final de thèmes](../../src/main/gitlab/operationsThemes.ts) | `S + 2` ; pour le retrait thématique, `S = N` | 248 sources possibles en nombre, 249 non. Ne pas compter seulement les cibles du transfert. Vérifier un nouveau membre entre deux étapes. |
| [Dissociation](../../src/main/gitlab/dissociationsAnon.ts), [suppression de règle](../../src/main/gitlab/suppressionsAnon.ts), [retrait de variante](../../src/main/gitlab/retraitsVarianteAnon.ts) | Commits courts puis finalisation gardée, au plus 248 cibles finales | Inclure les cibles déjà confirmées lors d’une reprise. Ne pas appliquer cette borne à tout le corpus ni à la somme des commits. |

**Les plafonds sont d’abord ceux du logiciel, pas des limites universelles du service GitLab.** Vérifier les contraintes documentées de la version et de l’hébergement, du proxy et du projet séparément. Ne pas présenter un refus local comme une réponse du serveur.

| Couche à contrôler ensemble | Valeurs actuelles et points d’entrée |
|---|---|
| Lecture, plan et transport | [Client](../../src/main/gitlab/client.ts) : document 2 Mio, requête par défaut 2 Mio, réponse par défaut 64 Mio. [Publieur](../../src/main/gitlab/publication.ts) : plan et corps complet 2 Mio, [250 actions](../../src/main/gitlab/limitesPublication.ts), anticipation de 8 Kio par droit. Distinguer contenu, encodage, échappement JSON, message, chemins, gardes et droits. |
| Persistance et reprise | [Journal de publication](../../src/main/gitlab/journalPublication.ts) et [session](../../src/main/gitlab/journalSession.ts) : 3 Mio par entrée ou fichier concerné. Compatibilité des anciens formats, dont la borne historique de 102 actions. [Suivis avec plan](../../src/main/distant/journalAvecPlan.ts) : 128 Mio par défaut, plan et progression courante ensemble, pas le cumul des écritures. |
| Bilans, imports et inventaire | [Bilan](../../src/main/gitlab/bilanGitLab.ts) : 64 Mio, réutilisation d’une copie jusqu’à 1 Mio, pas une interdiction de lire plus grand. [Correspondances](../../src/main/tablesCorrespondance.ts) : 1 à 20 documents, 8 Mio, 10 000 lignes ; limites d’aperçu et de sélection distinctes. [Arbre](../../src/main/gitlab/lecture.ts) : pages de 100, pas une limite de 100 membres. |
| Durées et droits | [Sessions](../../src/main/gitlab/parametresSession.ts) : bail 15 min, marge 5 min, publication 2 min, vérification 30 s. Client : 15 s par défaut hors transfert spécialisé. Vérifier les paramètres réellement employés par chaque lot et le temps restant au premier droit acquis. |

### Protocole de décision

- [ ] Utiliser le [générateur de référence](../../test/fixtures/corpusReference.ts), graine 2026 et des jeux de très petits puis très gros fichiers. Balayer les frontières 99/100/101, 119/120, 124/125, 199/200, 248/249/250 membres ou cibles **selon le geste**, 249/250/251 actions et juste sous/à/au-dessus des bornes d’octets. Inclure un seul entretien lisible mais impossible à republier avec son catalogue.
- [ ] Par geste, mesurer le minimum estimé, la réserve anticipée, le plan sérialisé, le corps exact via `mesurerCorpsPublication`, les journaux réellement écrits et relus, les droits simultanés, la mémoire et le premier refus. Repérer un éventuel faux refus de l’estimateur sans supprimer le contrôle final. Distinguer refus local avant réservation, après prise du seul catalogue, après acquisition des cibles et réponse serveur.
- [ ] Pour chaque plafond, décider **conserver, mieux estimer, dissocier ou relever**, avec preuve. Favoriser le commit unique. Si une hausse est justifiée, tester toute la chaîne y compris sauvegarde, redémarrage, recherche du commit et lecture des anciens journaux. Vérifier les effets sur création, conversion, migration et nettoyage. Ne pas élargir automatiquement les autres limites en changeant une constante partagée.
- [ ] Si 90/120 ou 150/200 restent impossibles, chiffrer par geste les alternatives : réduire les actions redondantes avec preuve équivalente, ou proposer des étapes avec visibilité partielle, reprise et protections explicites. **Arbitrage utilisateur avant toute perte d’atomicité**. Ne pas découper une suppression globale en groupes de 124 ni retirer les gardes des non-cibles par commodité.
- [ ] Expliquer dans l’interface ce qui est impossible et ce qui n’a pas été modifié, avant confirmation si la limite est certaine. Ne proposer de réduire la sélection que si cela résout réellement le problème. Documenter pour chaque refus le seuil effectivement observé et non un maximum théorique de cibles.

## 3. Travail à plusieurs sur les quatre familles

Évaluer les protections GitLab existantes, sans transposer l’attente WebDAV. Distinguer les files locales des conflits entre postes. Une révision peut combiner plusieurs gestes : qualifier le fichier entier par rapport à la dernière version confirmée.

- [ ] **A — Donnée d’un entretien.** Après les notes, tester commentaire, transcription avec remappage et brouillon. Une troisième personne ouvre le corpus ou lit un bilan pendant les deux éditions. Comparer les publications décalées, réellement concurrentes et réussies après réessai certain.
- [ ] **B — Utilisation d’une définition.** Deux codages avec le même thème, catégorie, modalité, choix de pseudonyme. Mettre un retrait avant l’ouverture de l’édition puis après la préparation du commit. Refuser un nouveau lien disparu sans perdre la saisie. Préserver uniquement les anomalies historiques [déjà autorisées](plan-consolidation-publications-distantes.md). Tester le changement de pseudo mémorisé par une exception depuis le vrai menu.
- [ ] **C — Définition seule.** Changer couleur, libellé ou ajouter une variante pendant une publication sans rapport. Vérifier la réaction au changement du dernier commit du catalogue et à une modification indépendante de la branche. Ne pas confondre identité du contenu et version du fichier.
- [ ] **D — Transformation globale.** Vérifier cible occupée, non-cible modifiée, nouvelle référence, changement d’appartenance et reprise pour locuteurs, thèmes, pseudonymisation, imports et suppressions. Distinguer refus avant toute modification et lot partiel déjà publié. Examiner quelles données d’une note liée invalident réellement une confirmation avant de réduire ses contrôles.
- [ ] Simuler quatre puis cinq postes sur 120 et 200 membres (deux auteurs, consultation, ouverture et geste global). Puis dimensionner séparément les lectures et la concurrence à 25 et 40 postes, sans lancer 40 instances Electron sur le banc local. Distinguer requêtes de coordination, vérifications, téléchargements, commits métier, durée d’attente, refus et doublons. Qualifier les parcours retenus à deux comptes réels et dans Electron.

## 4. Opérations longues, incidents et performances restantes

- [x] Les lectures du miroir, les journaux de renommage et des trois retraits, les contrôles ciblés des locuteurs, thèmes, alias et imports ont déjà été travaillés. Conserver deux lectures de miroir ; le [cache supplémentaire du catalogue](../reflexion/plan-dimensionnement-corpus.md#35-cache-du-catalogue-en-publication) n’a pas été retenu. Ne pas refaire ces études sans nouveau symptôme.
- [ ] [Renommage de pseudonyme sur serveur réel](../reflexion/plan-dimensionnement-corpus.md#25-renommage-sur-gitlab-réel) : 90/120 en 321,10 s, 273 commits dont 182 de coordination. Mesurer attente et renouvellement sous ralentissement, notamment lors des reprises. **150/200 réel interrompu, pas de relance automatique** ; les résultats simulés ne le remplacent pas.
- [ ] Distinguer temps de métadonnées et téléchargement. Sur 200 membres, regroupement, suppression d’identité vide et retrait d’alias peuvent encore demander 200 contrôles individuels. Si nécessaire, comparer 0/30/100/200 ms de latence sur les mêmes 120 sources avant de proposer une concurrence bornée. Aucun gain réel déduit du nombre de téléchargements.
- [ ] Vérifier le bilan suivant après corrections de locuteurs, alias et gestes encore non mesurés. Conserver la lecture directe si la preuve est insuffisante, le refus sur accès interdit et le contrôle de tous les membres lorsque nécessaire. [Suivi par geste](../reflexion/plan-optimisation-operations-corpus.md). Les mesures des sections 27–30 du dimensionnement restent simulées ; les qualifications réelles des thèmes et imports ne démontrent pas le passage à 200 membres.
- [ ] Éprouver avant envoi, requête retardée, réponse perdue après acceptation, panne de journal, panne d’installation locale, nouvelle saisie, fermeture et relance. Prouver l’absence de double publication, la conservation de la copie suivante et la réparation locale sans renvoi. Ne jamais déduire une absence de commit d’une seule lecture négative. Vérifier la destination, les versions et les droits après redémarrage, y compris si un autre compte a travaillé.

## 5. Périmètres fonctionnels à ne pas perdre de vue

- [ ] [Notes depuis la vue Corpus puis Personnes GitLab](plan-deblocages-distants.md) : vérifier le périmètre réellement ouvert à la reprise. La note éditée dans l’entretien ne prouve pas l’accès depuis le corpus. Conserver les vérifications main, IPC, interface, session déjà ouverte et droits tiers ; qualifier chaque geste séparément.
- [ ] En cas de changement du client ou des seuils, rejouer les parcours concernés d’[ouverture V1/V2](plan-ouverture-gitlab-v1-v2.md), de conversion locale, de migration et de reprise. Ce ne sont pas des chantiers à recommencer par défaut.
- **Hors périmètre sans nouvelle décision :** documents du projet, envoi général des médias, annulation du journal distant. Ne pas déduire du téléchargement LFS ou de la migration qu’une commande est disponible dans l’interface ordinaire.

## 6. Reprendre sans compromettre le banc

Relire `AGENTS.md` et l’[installation existante](../reflexion/plan-dimensionnement-corpus.md#23-reprise-du-banc-gitlab-local). Ne pas réinstaller, télécharger d’image, changer Puma ou arrêter le service sans accord. Préparer `gitlab` avec `preparer_bancs_docker` avant les essais réels. Un worker, campagnes REST et Electron séparées, aucune autre charge lourde. Utiliser uniquement des racines synthétiques isolées ; ne conserver dans les rapports ni secrets, ni textes, ni journaux privés.

```sh
set -a
. "$HOME/TestGitlabLocal/qualification.env"
set +a
export NODE_EXTRA_CA_CERTS="$GITLAB_CA"
node scripts/vitest.mjs run test/gitlab/qualificationPublicationsCollectives.test.ts --maxWorkers=1
```

La commande ci-dessus ne fait que le tour décalé. **Après vérification de la capacité**, ajouter `--mode gitlab-collectif` pour exécuter les deux tours. Vérifier que le test n’est pas ignoré. La campagne longue des baux (`GITLAB_BAIL_CAMPAIGN=1`) est facultative et distincte. Pour les seuils, partir des [tests du publieur](../../test/gitlab/bailPublication.test.ts), [transactions](../../test/gitlab/transactions.test.ts), [locuteurs](../../test/gitlab/correctionsLocuteurs.test.ts), [alias](../../test/gitlab/retraitAliasAnon.test.ts) et [correspondances](../../test/gitlab/correspondances.test.ts) en mémoire, sans modifier le serveur.

**Critère de clôture :** une ligne par geste à 120 et 200, limite identifiée à 250, statut démontré (réussi, refus sûr, décision produit attendue ou non testé), preuve de concurrence et de reprise adaptée. Ne pas cocher une opération refusée au seul motif que le refus est plus rapide. Reporter les garanties validées dans la documentation développeur et les limites visibles dans l’aide utilisateur.
