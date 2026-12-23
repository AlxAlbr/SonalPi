# Dimensionner les opérations sur corpus : 120 au quotidien, 200 en référence

**Statut : en cours.** Première campagne locale et simulée, puis essais réels sur Nextcloud. Les renommages de 3 et 150 entretiens sur 200 ont abouti sur WebDAV ; seul le cas ciblé a été remesuré sur serveur après optimisation des lectures. Les grandes publications GitLab restent bloquées. Voir les [premiers résultats](#6-première-campagne-et-suivi) et les [mesures Nextcloud](#8-nextcloud-réel--200-entretiens).

**Deux plans complémentaires.** Conserver ici les mesures, les limites, la charge collective et la tenue des réservations. Pour savoir quels gestes restent à examiner, suivre le [plan d’optimisation des opérations sur corpus](plan-optimisation-operations-corpus.md). Il centralise aussi les décisions sur les règles de confirmation.

## 1. Ce que l’on veut garantir

- **120 entretiens** : usage courant. Une deuxième consultation ne doit pas faire attendre à nouveau le temps du téléchargement complet.
- **200 entretiens** : corpus de référence. Les opérations proposées par chaque fournisseur doivent rester utilisables, y compris pour un enquêteur présent presque partout. Vérifier également 150 entretiens par un scénario ciblé, sans créer une quatrième campagne.
- **250 entretiens** : essai de marge, pas une nouvelle limite dans Sonal. Repérer le premier facteur bloquant. Accepter un refus justifié, anticipé et sans perte ; pas de panne ni de succès trompeur.

Le périmètre est le **corpus natif, hors médias** : ouverture et synchronisation, consultation, corrections globales, fermeture et reprise. Les fichiers contiennent plus que les paroles : structure du texte, annotations, notes, variables, repères, identités, règles et définitions. Ne pas dimensionner sur le nombre de caractères seul.

Deux questions guident chaque mesure : **combien d’entretiens faut-il examiner ? Combien faut-il modifier ?** Sur 200 entretiens, corriger trois participants et renommer l’enquêteur dans 150 entretiens ne posent pas le même problème. Ne pas confondre lecture des versions, téléchargement du contenu, réservation et réécriture.

Pas de cible à 1 000 entretiens, pas de nouveau format de corpus, de moteur de synchronisation ou de journal universel. Ne pas ouvrir de nouvelles opérations métier à l’occasion de ce chantier.

## 2. État des lieux à vérifier par les mesures

| Parcours | Ce qui est déjà ciblé | Ce qui reste coûteux ou bloquant |
|---|---|---|
| Locuteurs | Consultation sur la copie locale. Aperçus successifs : réutilisation des textes publiés après vérification des versions. Réservations et modifications des seuls entretiens changés. | Inventaire complet sous protection. Les corrections depuis le corpus WebDAV, le rapprochement et le renommage global en session peuvent réutiliser les versions vérifiées (sections 9, 13 à 16). Sur Nextcloud, la borne de 100 membres a été retirée après séparation du plan et de la progression. Sur GitLab, un seul commit, avec des gardes supplémentaires en cas de retrait d’identité. |
| Pseudonymisation | Plusieurs bilans partagent déjà les textes vérifiés. Renommage, dissociation, suppression et retrait de variante publient par cible, avec leurs propres règles de reprise. | Ces quatre gestes WebDAV vérifient désormais les versions hors cible (sections 10 et 11). Leurs journaux séparent les copies et la progression. Les grands retraits ont été mesurés en simulation. Le retrait d’alias emprunte la publication des locuteurs et ajoute son propre contrôle final (section 12). Sur GitLab, les deux inventaires du renommage vérifient les contenus en mémoire ; le journal reste coûteux (section 22). |
| Thématiques | Nom et couleur : catalogue seul, vérifié sur Nextcloud A/B (section 17). Transfert et division : publication par entretien, avec relecture de la cible et de `corpus.crp`. Journal de progression et candidat de la publication en cours, sans recopier la répartition à chaque envoi (section 18). | Au départ, chaque nouvelle analyse distante relisait tous les entretiens. Les aperçus ordinaires réutilisent désormais les textes vérifiés, indépendamment du cache des extraits. Sur GitLab, un retrait de source exige en plus un contrôle final complet. WebDAV ne propose ni fusion ni retrait de source lors des réaffectations. |
| Correspondances | Aperçu partagé avec les bilans ; publication sur sélection explicite. | Sur WebDAV, les 100 concernent **la sélection**, pas le nombre de membres. Journal avant/après des fichiers sélectionnés. Sur GitLab, un seul commit gardé. |
| Local | Pas de réseau. Les transactions multi-fichiers enregistrent une intention durable et vérifient les états admis à la reprise. | Mesurer lectures disque, copies en mémoire, taille de `.transaction-fichiers.json` et ouverture après coupure. Ne pas lui appliquer les solutions distantes sans mesure. |

### Bornes à distinguer

Ce sont des contrôles du code actuel, pas la preuve des limites des serveurs. Vérifier ensemble préparation, publication, lecture du suivi et reprise : relever un seuil dans un seul sens peut rendre une opération illisible après redémarrage.

| Contrôle actuel | Portée et conséquence | Points d’entrée sous `src/main/` |
|---|---|---|
| Locuteurs WebDAV : 64 Mio de sources, 128 Mio de plan | Ancien refus à 101 membres supprimé. L’inventaire comprend le corpus ; le plan conserve les versions complètes des cibles. | `distant/correctionsLocuteursWebDAV.ts`, `distant/journalCorrectionsLocuteursWebDAV.ts`, `distant/planCorrectionsLocuteursWebDAV.ts` |
| Import WebDAV : 32 Mio d’inventaire, 100 cibles, 64 Mio de journal | Trois contrôles différents ; au plus 101 fichiers avec le corpus. Le plan et la progression se partagent les 64 Mio. | `distant/correspondancesWebDAV.ts`, `distant/journalCorrespondancesWebDAV.ts` |
| GitLab : 64 Mio pour les textes des bilans | Pour les locuteurs, au-delà, pas de conservation pour le prochain aperçu, sans refus lié à ce cache. Pour les correspondances et les parcours de pseudonymisation utilisant ce lecteur, l’inventaire peut être refusé. | `gitlab/bilanGitLab.ts`, `gitlab/correspondances.ts` |
| Pseudonymisation : selon le geste, 64 Mio d’inventaire, 8 Mio d’aperçu, 128 Mio de journal | Distinguer textes sources, résultat transmis et données privées de reprise. Vérifier les exceptions par opération. | `distant/*AnonWebDAV.ts`, `gitlab/*Anon.ts` et journaux associés |
| Thématiques : 32 Mio, 8 aperçus, 15 minutes par défaut | Budget des demandes, résultats, extraits et manifestes, **pas** des transcriptions du corpus. Éviction des anciens aperçus ; refus si un aperçu seul dépasse le budget. | `operationsThemes.ts`, `gitlab/apercusThemes.ts`, `distant/apercusThemesWebDAV.ts` |
| GitLab : 250 actions, 2 Mio de corps de publication, 3 Mio par entrée du journal de publication | Mesurer le corps HTTP réellement sérialisé, y compris droits et gardes, et séparément les lectures individuelles avec leur enveloppe. Ce ne sont pas des limites de taille du corpus. | `gitlab/limitesPublication.ts`, `gitlab/publication.ts`, `gitlab/client.ts`, `gitlab/journalPublication.ts` |

**Cas GitLab à traiter tôt.** Pour une correction corpus de `K` entretiens dans un corpus de `N` membres, le commit courant des locuteurs demande `2K + 2` actions sans retrait et `N + K + 2` avec garde de tous les autres membres. À 200 membres, cela donne au plus 124 ou 48 modifications respectivement, **avant** la limite d’octets. La finalisation d’une fusion de thèmes, elle, demande `N + 2` actions : 200 passe ce contrôle, 250 non. Tester les calculs avec les actions effectivement produites, sans réserver les 200 entretiens pour découvrir une impossibilité prévisible.

## 3. Un seul générateur, trois tailles

- [ ] Réutiliser les briques de [`e2e/charge/donneesCharge.ts`](../../e2e/charge/donneesCharge.ts), [`test/fixtures/locuteursDistants.ts`](../../test/fixtures/locuteursDistants.ts) et du [corpus annoté de démonstration](../../CorpusTest/README.md). Ne pas détourner le test de frappe de l’éditeur pour mesurer le réseau.
- [x] Générer localement, avec graine fixe, identifiants stables et données fictives. Utiliser les mêmes 120 premiers entretiens dans les versions 200 et 250. Faire valider les fichiers natifs et les références avant tout essai. Publier le même contenu sur chaque banc, sans audio, vidéo ni données d’utilisateurs.
- [ ] Produire un manifeste de contrôle indépendant : tailles UTF-8 réellement enregistrées, nombre de mots, tours, annotations, cibles attendues de chaque geste, champs attendus après correction et empreintes des fichiers témoins. Conserver les corpus générés et résultats bruts hors Git.

**Répartition de départ à ajuster**, pas une statistique sur les utilisateurs. Répartir les profils dans chaque tranche de 20 fichiers, varier longueur des tours, accents, identifiants et densité, sans recopier 200 fois le même entretien.

| Profil | Part | Pour 200 | Mots par entretien | Annotations par entretien |
|---|---:|---:|---:|---:|
| Court ou peu traité | 20 % | 40 | 3 000–5 000 | 20–80 |
| Courant | 60 % | 120 | 6 000–10 000 | 100–300 |
| Long ou très travaillé | 15 % | 30 | 12 000–18 000 | 400–800 |
| Dense | 5 % | 10 | 20 000–30 000 | 800–1 200 |

Prévoir 2 à 4 voix, quelques entretiens collectifs, homonymes, noms locaux divergents, variables de participation, notes, cas, repères, codages imbriqués, commentaires, variantes, exceptions et pseudonymes refusés. Mélanger textes sans codage et textes très annotés. Installer un enquêteur dans 75 % des entretiens, un locuteur dans 3, des témoins sans rapport, une trentaine de thèmes hiérarchisés et des règles rares et fréquentes. Préparer des cas de division avec choix manuels, des doublons et un thème inutilisé.

**Repères, non résultats du futur banc.** Sur les données synthétiques de l’éditeur, après sérialisation JSON indentée, 50 000 caractères et 250 annotations donnent environ 117 Kio ; 80 000 et 1 000 donnent 288 Kio ; 200 000 et 1 000 donnent 467 Kio. Les tailles réelles du mélange restent à mesurer, `corpus.crp` compris. Pour tester une borne en octets, faire varier la densité à nombre de membres constant, sans transformer le corpus courant en cas extrême. Si des statistiques de terrain sont disponibles, comparer uniquement des agrégats anonymes de taille et de densité.

## 4. Parcours de référence et mesures

Repartir du même état avant chaque parcours. Isoler l’ouverture, la synchronisation et l’actualisation de l’interface des appels de l’opération elle-même. Pour les aperçus : premier passage sans cache, annulation et réouverture à l’identique, puis modification d’un seul entretien par un second poste **sans changer `corpus.crp`**. Mesurer séparément la confirmation, l’écriture, la vérification finale et la reprise.

| Parcours | Vérification principale |
|---|---|
| Ouvrir, synchroniser sans changement, consulter les trois onglets, fermer et rouvrir | Coût de départ, lecture locale ou distante réelle, absence d’écriture métier à la consultation. |
| Renommer un locuteur dans 3 entretiens, puis l’enquêteur dans 150 sur 200 | Deux coûts distincts. Aucune réservation d’entretien non modifié. Les fichiers témoins et les saisies locales restent intacts. |
| Réunir puis, sur un état neuf, dissocier des locuteurs | Identités et noms locaux, références de cas et de tiers, contrôles des non-cibles lors d’un retrait. |
| Renommer un pseudo rare puis fréquent, retirer une variante, retirer un alias | Comparer les protocoles ; vérifier exceptions, cibles nouvelles et maintien des succès déjà acquis. |
| Recolorer un thème, transférer 3 entretiens puis une majorité, diviser avec choix | Distinguer catalogue, analyse, consultation des extraits et publication. Préserver les choix encore valides ; aucune réaffectation des témoins. |
| Fusionner deux thèmes sur GitLab et en local | Vérifier les références de tous les membres avant retrait. Une référence concurrente interdit la finalisation. Sur WebDAV, vérifier que le geste reste indisponible. |
| Importer des correspondances pour 3 entretiens, puis pour une grande sélection | Comparer taille de l’inventaire et taille de la sélection ; préserver le droit de choisir les cibles. |
| Interrompre, relancer, vérifier puis reprendre | Succès conservés, identifiants stables, aucune réémission d’un succès confirmé ni écrasement d’une version tierce. |

**Mesures minimales par phase** : durée jusqu’à une interface utilisable et durée totale, requêtes de versions et de contenu, octets reçus/envoyés, fichiers effectivement modifiés, réservations, durée de détention, actions et taille des commits. Pour la mémoire, relever le pic du processus principal et l’état après fermeture. Pour chaque journal, relever taille maximale, nombre de réécritures, **octets cumulés écrits**, temps de validation et de reprise. Pas de transcription, identifiant personnel, requête authentifiée ni contenu de journal dans les rapports.

**Campagne proportionnée** :

1. Tests en mémoire pour les variantes, les frontières et les pannes ; mesures locales à 120 et 200. Essais de marge à 250 principalement simulés. Utiliser des petits fichiers pour les tests de décompte et des fichiers denses pour les tests d’octets.
2. À 120, mesurer les parcours courants sur GitLab et les deux Nextcloud. À 200, privilégier les cas discriminants : aperçu répété, correction de 3, enquêteur de 150, transfert fréquent et reprise. Ne pas multiplier toutes les pannes par toutes les tailles. Vérifier au moins une reprise avec chaque type de réservation Nextcloud.
3. Rejouer trois fois les parcours courts et rapporter la médiane ; pour un lot long, commencer par une exécution et répéter en cas d’écart. Noter machine, révision, état initial et banc. Distinguer réussite, refus attendu, blocage à corriger, test non exécuté ou sauté. Les durées sur réseau local ne prédisent pas celles d’un hébergement distant.
4. Quelques parcours Electron suffisent pour vérifier le temps perçu, l’annulation avant confirmation, la progression et la reprise après relance. En pi, appeler `preparer_bancs_docker` avant les tests réels ; utiliser les [bancs GitLab existants](../../docs/dev/distant/gitlab.md#charger-le-banc-de-qualification-local) et Nextcloud A/B, sans téléchargement ni reprovisionnement.

## 5. Ordre des travaux et critères de sortie

### Étape 1 — Établir le point de départ et les refus prévisibles

- [ ] Générer les trois tailles, instrumenter les tests plutôt que l’application livrée et remplir le tableau de suivi ci-dessous. Consigner aussi les opérations refusées avant la première écriture.
- [ ] Tester autour de 100 sources, 100 cibles, 124 modifications, 248 membres et des bornes d’octets. Croiser petit nombre de gros fichiers et grand nombre de petits fichiers. Mesurer dès maintenant le plan GitLab de renommage de 150 entretiens, sans envoyer de lot impossible.
- [ ] Distinguer dans chaque refus : coût de lecture, cache facultatif, volume de l’aperçu, volume de reprise, nombre de droits simultanés, contraintes du client ou réponse réelle du service. Vérifier les conséquences sur les autres opérations partageant le même code.

**Sortie :** savoir où un utilisateur est réellement bloqué à 120 et à 200, et ce qui prend du temps même sans refus. Ne pas fixer 128 Mio partout par défaut.

### Étape 2 — Éviter les téléchargements répétitifs des thématiques

- [x] Réutiliser les mécanismes de [`gitlab/bilanGitLab.ts`](../../src/main/gitlab/bilanGitLab.ts) et [`distant/bilanAnonWebDAV.ts`](../../src/main/distant/bilanAnonWebDAV.ts) pour les nouveaux aperçus ordinaires. Vérifier le branchement du contexte GitLab : `ApercusThemesGitLab` construit son propre lecteur. Pas de cache global par nom de fichier ou par branche.
- [x] Séparer les textes publiés du cache des extraits, des accords et des choix de division. Recalculer l’aperçu et la disponibilité des cibles ; conserver les règles d’expiration, de changement de contexte, de sélection et d’inventaire partiel. Aucune saisie locale en cache partagé.
- [ ] Vérifier versions, droits, nouveaux membres, suppressions et renommages. Sans preuve, relire la source ; si elle reste indisponible, la signaler selon le geste. Ne pas transformer un bilan incomplet en autorisation de suppression. Ne pas confondre un aperçu avec une autorisation d’écrire. Pour les gestes WebDAV étudiés, les contrôles supplémentaires dépendent de la transformation (sections 9 à 16).

**Sortie :** versions vérifiables et cache disponible : pour `N` membres, `N` téléchargements d’entretiens sans miroir vérifiable ou **0** avec un miroir conforme, **0** au deuxième aperçu inchangé, **1** après un seul changement. Compter à part la consultation des versions, `corpus.crp` et les droits. Aucun verrou ni publication à l’aperçu. Vérifier aussi les locuteurs et la pseudonymisation pour éviter une régression.

### Étape 3 — Réduire les journaux avant de desserrer les bornes WebDAV

- [x] Comparer les suivis des locuteurs pour 3 et 150 modifications. Inclure dans les tests de reprise le retrait d’alias, la session ouverte et la création d’identités.
- [x] Enregistrer chaque version une seule fois dans le plan immuable. Contrôler que les étapes restituent exactement les contenus avant et après. Seule la progression est réécrite.
- [x] Pour les non-cibles, conserver les références et rapprochements refusés. Garder les contenus nécessaires à la session et toutes les sources d’un retrait d’alias pour pouvoir en recalculer le plan.
- [x] Lire les suivis monofichiers v1 et les convertir à la prochaine écriture. Contrôler les empreintes, la destination et la progression. Tester plan absent, altéré ou étranger, disque plein avant et après un envoi, réponse perdue et requête retardée.
- [x] Retirer le refus fondé sur les seuls 100 membres. Le jeu à 250 dépasse 32 Mio ; budget d’inventaire porté à 64 Mio, plafond du plan maintenu à 128 Mio.
- [x] Chronométrer sur les deux Nextcloud les réservations de 150 cibles sur 200 et le parcours ciblé à 3 sur 200. Résultats en fin de document. La limite de sélection des correspondances reste distincte.
- [x] Comparer et alléger les journaux du renommage de pseudonyme et des trois retraits WebDAV (sections 10 et 11).
- [x] Mesurer le journal thématique WebDAV et éviter la répétition des choix de division (section 18). Conserver le candidat exact de l’envoi en cours.
- [x] Mesurer le journal de correspondances WebDAV et séparer le plan de la progression (section 19).
- [ ] Examiner les journaux de transactions locales. Ne modifier que ceux dont les mesures montrent un problème.

**Sortie :** sur 200 membres, une correction de 3 n’est pas refusée à cause du nombre de membres. Pas de duplication des images dans les étapes ; quantifier le gain disque cumulé. La reprise reste possible après redémarrage sur les deux Nextcloud, y compris avec un ancien suivi. L’enquêteur de 150 est testé séparément.

### Étape 4 — Traiter les grosses publications GitLab sans perdre leurs garanties

- [ ] En parallèle du travail WebDAV, établir le budget du commit avec le vrai sérialiseur, les gardes de non-cibles et le journal associé. Distinguer borne de Sonal, limite qualifiée du banc et limite configurable de l’hébergement. Détecter les dépassements prévisibles avant les réservations inutiles ; conserver le contrôle exact avant envoi.
- [ ] Garder le commit unique tant qu’il convient. Si un ajustement mesuré des bornes suffit, contrôler aussi le client, le journal et la reconnaissance après réponse perdue. Ne pas déduire d’un succès sur le banc que tous les serveurs accepteront le même volume.
- [ ] Si 150 modifications ne tiennent pas dans un commit fiable, chiffrer une solution par étapes pour le renommage, en s’appuyant sur les publications courtes déjà disponibles. **Décision produit avant développement** : accepte-t-on que des collaborateurs voient temporairement certains noms anciens et d’autres nouveaux ? Sans accord, ne pas introduire de découpage silencieux. Fusion, retrait et import demandent une analyse séparée des références et de l’atomicité.

**Sortie :** résultat explicite pour 3 et 150 modifications à 200 membres. Si le cas de 150 reste refusé, la cible n’est pas atteinte : documenter le blocage et le choix à faire, sans présenter un refus propre comme une réussite fonctionnelle.

### Étape 5 — Rejouer et arrêter le chantier au bon moment

- [ ] Comparer avant/après sur les mêmes données et scénarios. Vérifier qu’une opération longue indique son avancement et donne un bilan compréhensible en cas d’interruption. Si la première lecture reste le coût principal, mesurer une concurrence de lecture limitée avant d’envisager une architecture plus lourde.
- [ ] Pour chaque protocole modifié, couvrir refus certain, coupure avant envoi, réponse perdue après acceptation, requête retardée, modification par un autre poste et relance. Contrôler le contenu distant, le miroir et les droits rendus, pas seulement le message de succès.
- [ ] Mettre à jour les garanties [locuteurs](../../docs/dev/traiter/locuteurs/fournisseurs.md), [pseudonymisation](../../docs/dev/traiter/pseudonymisation/fournisseurs.md), [thématiques](../../docs/dev/traiter/thematiques/fournisseurs.md) et les limites visibles dans l’aide. Garder quelques tests de non-régression sur les nombres de requêtes et la taille des plans, sans seuil de temps fragile dans les tests ordinaires.

**Critère d’arrêt :** parcours courants satisfaisants à 120, gestes pris en charge validés à 200, limites restantes identifiées à 250. Pas d’optimisation supplémentaire sans problème visible ou coût mesuré.

## 6. Première campagne et suivi

`npm run test:dimensionnement` lance les [mesures](../../test/dimensionnement/mesures.test.ts) avec le [générateur](../../test/fixtures/corpusReference.ts). Les corrections locales utilisent le disque, les deux fournisseurs distants leurs vraies transactions avec des serveurs **en mémoire**. Les dossiers de travail sont recréés puis supprimés pour chaque scénario. Les rapports `test-results/dimensionnement/<nombre>.json` sont remplacés à chaque passage. Ils contiennent les caractéristiques des sources, les cibles attendues, les mesures et les refus connus, pas les textes. Les grands essais ne tournent pas avec la suite ordinaire.

Graine 2026, UTF-8 indenté, `corpus.crp` compris. Mesures initiales sur Linux, Node 24.15.0. Les lectures comptent les contenus d’entretiens, pas les requêtes de coordination. Les temps sont des observations ponctuelles de traitements, **pas** des temps de réponse sur réseau.

| Entretiens | Taille | Mots | Annotations | Renommer 3 sur GitLab simulé | Renommer 3 sur WebDAV simulé **avant optimisation du suivi** |
|---:|---:|---:|---:|---|---|
| 100 | 13,4 Mio | 887 450 | 27 110 | Non exécuté | Réussi ; 10 réécritures du journal, pic 30,3 Mio, cumul 303 Mio |
| 120 | 16,3 Mio | 1 083 795 | 32 619 | Réussi | Refus dès l’aperçu : 100 membres |
| 150 | 20,2 Mio | 1 340 068 | 40 498 | Réussi | Même refus |
| 200 | 27,1 Mio | 1 804 007 | 54 175 | Réussi, 8 actions | Même refus |
| 250 | 33,6 Mio | 2 235 192 | 67 481 | Réussi | Même refus ; dépasse aussi 32 Mio |

- **Locuteurs en local** : 3 et 90 cibles sur 120, 3 et 150 sur 200 réussies. Sur 200, le journal local est écrit une fois : environ 0,96 Mio ou 48,3 Mio respectivement.
- **GitLab** : sur 120, les 90 sources visées pèsent déjà 11,5 Mio avant construction du commit. Le contrôle du volume refusait après 91 demandes de droit ; il refuse désormais après la seule réservation du corpus. Sur 200, les 150 cibles exigeraient 302 actions, refusées avant réservation des entretiens. Aucun commit métier dans les deux cas. Ces deux gestes restent à résoudre, pas à marquer comme réussis.
- **Thématiques** : un transfert sur 3 entretiens retéléchargeait 120 ou 200 fichiers à la réouverture sur WebDAV simulé. Après optimisation : 120 ou 200 à froid, 0 à l’identique, 1 après ajout d’un codage dans un quatrième entretien sans toucher au corpus. Le bilan retrouve bien les 4 cibles. Les tests de petite taille vérifient également la réutilisation et la reprise sur les deux transports. Sur les bancs réels, la deuxième analyse évite les téléchargements inchangés sur GitLab et Nextcloud A/B ; la modification isolée est aussi vérifiée sur A/B.

### Locuteurs WebDAV après optimisation du suivi

Les mesures suivantes utilisent le serveur en mémoire et les écritures durables sur disque. Le pic désigne le plus grand fichier écrit, le cumul additionne le plan et toutes les versions de la progression. Les lectures incluent l’aperçu à froid. Il ne s’agit pas de durées Nextcloud.

| Cibles / membres | Lectures d’entretiens | Écritures du suivi | Pic (Mio) | Cumul (Mio) |
|---|---:|---:|---:|---:|
| 3 / 100 | 203 | 11 | 0,89 | 0,89 |
| 3 / 120 | 243 | 11 | 0,92 | 0,92 |
| 90 / 120 | 330 | 185 | 25,41 | 25,53 |
| 3 / 150 | 303 | 11 | 0,96 | 0,97 |
| 3 / 200 | 403 | 11 | 1,04 | 1,04 |
| 150 / 200 | 550 | 305 | 42,26 | 42,49 |
| 150 / 200 avec réponse perdue au 75e envoi | 851 | 306 | 42,26 | 42,49 |
| 3 / 250 | 503 | 11 | 1,11 | 1,12 |

Sur 3 / 100, le cumul passe de **303 à 0,89 Mio** à lectures inchangées. Sur 150 / 200, le plan est écrit une fois. La perte de réponse après acceptation du 75e entretien, suivie d’une réouverture, d’une vérification et d’une reprise, laisse **150 envois d’entretiens distincts**, aucun doublon. Le test vérifie les noms et l’intégrité des non-cibles. La vérification et la reprise ont pris environ 3,3 s sur ce banc simulé.

Les essais réels sur petits corpus contrôlent notamment la reprise des suivis v1 et v2 sur Nextcloud A et B. La campagne à 200 sur Nextcloud figure en fin de document. La mémoire de l’application, les autres familles de journaux et les grosses publications GitLab restent à mesurer.

### Prochains relevés

Une ligne par fournisseur et par phase significative. Conserver les valeurs avant/après, pas seulement le gain relatif. Les temps d’acceptation seront fixés après la première campagne, à partir de l’attente constatée dans l’interface.

| Révision / banc | N / cibles | Geste et phase | Durée | Contenus / versions / octets réseau | Écritures / droits | Journal pic / cumul | Mémoire pic | Résultat et suite |
|---|---|---|---|---|---|---|---|---|
| À mesurer | 120 / 3 | Transfert, deuxième aperçu | — | — | — | — | — | — |
| À mesurer | 200 / 3 | Renommage locuteur, publication | — | — | — | — | — | — |
| À mesurer | 200 / 150 | Renommage enquêteur, publication et reprise | — | — | — | — | — | — |
| À mesurer | 200 / variable | Retrait de variante, confirmation | — | — | — | — | — | — |
| À mesurer | 250 / variable | Premier refus ou ralentissement | — | — | — | — | — | — |

## 7. Réutiliser le miroir local dès le premier aperçu

Décision : traiter ce point sur les deux fournisseurs. Réserver la lecture et la vérification des copies locales au premier bilan sans cache mémoire. Mesurer aussi le surcoût local : lectures du manifeste, fichiers contrôlés, temps de traitement. Un bilan à chaud ne doit relire ni le manifeste ni les fichiers du miroir.

- [x] GitLab : comparer les octets lus localement à l’identifiant du fichier dans l’arbre du commit courant. Les gros fichiers restent soumis à la lecture individuelle. Aucun manifeste local à parcourir.
- [x] WebDAV : vérifier l’autorisation de lecture et la version forte dans le dossier, puis comparer les octets locaux à une empreinte liée au chemin et à cette version. Le tirage calcule cette preuve à partir du texte et de la version de la même réponse, pas de l’inventaire précédent. Un ancien manifeste sans preuve impose une lecture serveur ; ses preuves manquantes sont ensuite ajoutées en une seule écriture après relecture du manifeste courant.
- [x] Au moindre doute, relire le fichier sur le serveur sans écraser la copie locale. Ne jamais intégrer de saisie non publiée au cache partagé. Conserver les contrôles avant écriture et à la reprise.
- [x] Comparer les inventaires obtenus et mesurer le coût des contrôles sur 120 et 200 entretiens. Les essais réels de petite taille confirment la réutilisation sur GitLab et les deux Nextcloud.

### Mesures du premier aperçu des locuteurs

`npm run test:dimensionnement` utilise de vrais fichiers locaux et des serveurs en mémoire. Les temps sont ponctuels, hors ouverture et synchronisation initiale. La colonne « contrôle local » comprend lecture, vérification et décodage UTF-8 ; elle est incluse dans le total avec miroir. Les octets indiqués sont ceux des JSON d’entretiens, hors `corpus.crp`, inventaires de versions et enveloppes réseau.

| Fournisseur | Membres | Sans miroir : octets / durée | Miroir à jour : octets / durée | Dont contrôle local | Deuxième aperçu : fichiers locaux relus |
|---|---:|---:|---:|---:|---:|
| WebDAV | 120 | 17 021 804 / 194 ms | 0 / 134 ms | 58 ms | 0 |
| GitLab | 120 | 17 021 804 / 73 ms | 0 / 121 ms | 66 ms | 0 |
| WebDAV | 200 | 28 318 737 / 267 ms | 0 / 177 ms | 65 ms | 0 |
| GitLab | 200 | 28 318 737 / 168 ms | 0 / 157 ms | 77 ms | 0 |

Le gain démontré concerne le réseau : **200 téléchargements évités**, pas une accélération garantie face à un serveur en mémoire. Avec un entretien modifié sur le serveur et une saisie locale de même taille dans un autre, seuls ces deux fichiers sont téléchargés (199 872 octets). Le bilan reste identique à celui des données publiées. À chaud, aucune relecture du manifeste ou des entretiens locaux ; les vérifications distantes restent nécessaires. Le coût local revient si le cache n’a pas pu être conservé, notamment après un inventaire incomplet.

- [ ] Mesurer séparément la charge réelle de 25 postes simultanés : première synchronisation, premier aperçu collectif puis travail individuel. La réutilisation du miroir évite un second transfert, pas la synchronisation initiale.

## 8. Nextcloud réel — 200 entretiens

Après préparation des bancs A et B, lancer `npm run test:dimensionnement:nextcloud`. La [campagne dédiée](../../test/dimensionnement/nextcloud.test.ts) n’est pas déclenchée par la suite ordinaire ni par les mesures simulées. Les rapports locaux `test-results/dimensionnement/nextcloud-8080.json` et `nextcloud-8081.json` sont remplacés à chaque passage. Vérifier le résultat de Vitest et `termine` : une phase en cours a une durée nulle.

- Deux serveurs Docker sur la même machine, testés en parallèle, un seul poste par serveur. A : verrous natifs des entretiens ; B : réservations par fichiers conditionnels. Les deux utilisent une réservation conditionnelle pour le corpus.
- Même corpus synthétique sur chaque banc : 200 entretiens, 27,1 Mio hors médias, graine 2026. Un dossier distant unique et un miroir temporaire par essai. Installation et contrôle indépendant hors temps des opérations. Le banc supprime ses dossiers à la fin, sans arrêter les serveurs.
- Le chronomètre mesure les appels du contexte principal, sans rendu Electron ni tâches périodiques. La première ouverture part d’un miroir vide ; la suivante crée un nouveau contexte sur le même disque. Les renommages se succèdent dans le même corpus. Le bilan qui fournit la confirmation est chronométré à part.
- La coupure simulée masque la réponse après acceptation réelle du 75e entretien d’un second renommage global. Le test ferme le contexte, le recrée, vérifie le résultat incertain et reprend. Il contrôle les chemins des envois acceptés, le miroir et le contenu final des fichiers distants. Ce n’est pas un arrêt brutal de la machine.
- Les durées de réservation sont observées côté client entre les réponses positives d’acquisition et de libération. Le plus long intervalle sans renouvellement se mesure séparément de la durée totale. Les requêtes d’installation et de contrôle indépendant, faites avec un autre client, ne sont pas incluses dans les compteurs réseau.

### Premières mesures

Passage unique, Linux x86-64, Node 24.15.0, Xeon w5-3525, travail local sur `b8a8617`. Ces durées caractérisent les bancs locaux, pas un hébergement universitaire ni une classe de 25 postes.

| Phase | A | B | Lectures des entretiens A / B |
|---|---:|---:|---:|
| Première ouverture | 51,36 s | 54,22 s | 200 / 200 |
| Réouverture sans changement | 2,66 s | 3,67 s | 0 / 0 |
| Premier aperçu après réouverture | 1,06 s | 0,92 s | 0 / 0 |
| Même aperçu | 0,83 s | 0,88 s | 0 / 0 |
| Renommage de 3 sur 200 | 58,57 s | 61,73 s | 206 / 203 |
| Aperçu après ces 3 modifications | 1,56 s | 1,57 s | 3 / 3 |
| Renommage de 150 sur 200 | 6 min 37,51 s | 6 min 53,72 s | 500 / 350 |
| Aperçu après ces 150 modifications | 37,13 s | 39,88 s | 150 / 150 |

**Cas ciblé.** Seulement 3 entretiens réservés et écrits, mais 236 requêtes sur A et 233 sur B. La première écriture d’entretien est confirmée après 53,44 s / 55,91 s. L’inventaire complet sous protection, et non le transfert des trois candidats, domine le temps. Le corpus reste réservé 57,98 s / 61,14 s, contre 7,78 s / 7,88 s au maximum pour un entretien.

**Cas global sans interruption.** Les deux bancs ont confirmé 150 entretiens distincts puis `corpus.crp`. Sur A, la prise du verrou natif peut changer la version de l’entretien, d’où les 150 relectures supplémentaires. Le bilan suivant n’utilise plus les anciennes versions de ces 150 fichiers : il les télécharge de nouveau. Ce coût n’est pas inclus dans le temps de publication.

| Décomposition du lot de 150 | A | B |
|---|---:|---:|
| Requêtes de l’opération | 1 559 | 1 409 |
| Avant la première écriture d’entretien confirmée | 153,61 s | 132,71 s |
| De la première à la dernière écriture d’entretien confirmée | 169,67 s | 189,37 s |
| Finalisation, vérifications et libération | 74,23 s | 91,64 s |
| Durée de réservation du corpus | 397,01 s | 413,14 s |
| Réservations d’entretiens prises / rendues | 150 / 150 | 150 / 150 |
| Plus longue réservation d’entretien | 347,45 s | 361,05 s |
| Plus long intervalle observé sans renouvellement, toutes réservations confondues | 244,11 s | 281,30 s |

Une longue réservation n’est pas synonyme d’expiration : les droits sont renouvelés. Le délai de péremption des réservations conditionnelles est de 300 s plus 120 s de marge de dérive. La durée totale n’est donc pas directement comparable à 300 s. Les intervalles observés ne garantissent pas la tenue sur un réseau plus lent.

### Réponse perdue après acceptation de l’entretien 75 sur 150

| Phase | A | B | Envois d’entretiens acceptés par banc |
|---|---:|---:|---:|
| Jusqu’au signalement de la coupure, droits d’entretien rendus | 276,21 s | 287,99 s | 75 |
| Réouverture sur le même miroir | 39,03 s | 63,49 s | 0 |
| Vérification du résultat | 149,61 s | 181,68 s | 0 |
| Reprise et finalisation | 268,68 s | 312,72 s | 75 |
| **Après la coupure, réouverture comprise** | **7 min 37 s** | **9 min 18 s** | **75** |
| **Lot complet avec interruption** | **12 min 14 s** | **14 min 06 s** | **150 distincts** |

Les deux tests ont réussi. À la réouverture, 74 succès étaient confirmés. La vérification a reconnu le 75e sans nouvelle écriture métier. Seule la suite a été publiée. Le contrôle indépendant a relu `corpus.crp` et les 200 entretiens : miroir identique au serveur, non-cibles intactes, changements limités aux noms et dates attendus dans les entretiens. Le corpus a été rendu libre et aucun suivi ne reste en attente.

La réouverture sur A a relu 150 entretiens, les verrous natifs pouvant changer leur version. Sur B, elle a relu 75 entretiens et 151 fichiers de réservation. Vérification puis reprise réservent chacune les 150 cibles et relisent respectivement 151 puis 300 contenus d’entretiens, même si seules 75 écritures restent à faire. Sur B, une réservation d’entretien a connu un intervalle sans renouvellement de **310,55 s** pendant la reprise : au-delà des 300 s nominales, en deçà des 420 s avec marge. Ce point justifie un test de ralentissement avant d’extrapoler les résultats.

### Suites proposées, sans changement du protocole à ce stade

1. Éviter d’abord les téléchargements inutiles avant un renommage. Pour les lectures encore indispensables, [le premier essai en parallèle](#lectures-parallèles-sur-nextcloud) montre un gain par poste. Mesurer la charge collective avant de choisir une limite.
2. Tester les réservations sous latence ou ralentissement, notamment celles des cibles déjà publiées lors d’une reprise. Vérifier la réaction en cas de perte de droit, sans prolonger arbitrairement la durée des réservations.
3. Mesurer la lecture initiale des réservations sur B et le coût de l’aperçu suivant, séparément de la correction. L’actualisation du cache après publication est suivie dans le [plan transversal](plan-optimisation-operations-corpus.md#4-travaux-communs-et-ordre-proposé).

### Lectures parallèles sur Nextcloud

Essai ponctuel sur les deux bancs locaux en même temps, un client et un compte par serveur. Les 24 premiers entretiens de `corpusReference(200)` (3 104 111 octets) sont lus par `ClientWebDAV.getTexteAvecEtag()` dans un dossier temporaire. Après un passage de chauffe, trois passages par limite, en variant l’ordre. Chaque lecture terminée libère une place pour la suivante. Durée médiane du lot complet ; contenu exact et présence de l’ETag vérifiés pour chaque fichier. Aucune erreur.

| Lectures simultanées par poste | A | B |
|---:|---:|---:|
| 1 | 5,79 s | 6,01 s |
| 2 | 3,17 s | 3,25 s |
| 4 | 1,74 s | 1,93 s |
| 6 | 1,28 s | 1,30 s |

Le même compte peut donc télécharger plusieurs entretiens en parallèle sur ces deux installations. Ce test isole les GET, sans installation du miroir, réservation ni écriture métier. Il ne mesure ni une ouverture complète à froid ni un hébergement partagé. Aucun changement dans l’application.

- [ ] Tester l’ouverture complète de 200 entretiens avec 1, 2, 4 puis 6 lectures simultanées. Comparer à 5, 25 puis 40 postes sur le même serveur : temps par poste, latence des autres actions, CPU, mémoire et erreurs. Ne pas déduire une limite par défaut de cet essai individuel.

## 9. Renommage WebDAV : distinguer le coût du contrôle et les règles de confirmation

- [x] **Technique, en premier** : pour le renommage global depuis le corpus, vérifier les versions et les droits sous protection avant de réutiliser les textes publiés en mémoire. Relire toute source incertaine et contrôler les cibles après réservation. Reconstituer l’inventaire complet et le comparer comme auparavant. Vérifier les changements pendant la préparation et mesurer 3 sur 200 sur A et B. Ni reprise, ni session ouverte à l’origine du geste, ni fusion, ni retrait d’alias dans ce premier périmètre.
- **Fonctionnel, séparément** : [décision suivie dans le plan transversal](plan-optimisation-operations-corpus.md#6-décisions-à-ne-pas-prendre-implicitement). Les mesures ci-dessous conservent les règles de confirmation existantes.

### Contrôles retenus

Le service consulte deux fois le dossier des entretiens sous protection du corpus : avant de préparer la correction, puis après avoir réservé les cibles. Au premier passage, il réutilise uniquement les textes publiés en mémoire dont le serveur confirme le droit de lecture, la version forte unique, la date et une taille non contradictoire. À défaut, il lit le fichier. Les cibles réutilisées sont relues sous leur propre droit, y compris sur B. Au second passage, il vérifie les non-cibles, relit les fichiers incertains et recalcule l’inventaire métier si un contenu diffère. Il contrôle de nouveau `corpus.crp`. Les écritures conditionnelles et la relecture finale des cibles restent en place. Ce contrôle n’est pas un instantané atomique du dossier.

**Cas Nextcloud :** deux écritures de même taille dans la même seconde peuvent partager un ETag. Les bancs n’exposent pas de somme de contrôle pour les JSON testés. Pour la préparation, le GET d’origine doit avoir été servi après la seconde de dernière modification, d’après les deux dates du serveur. La date de modification entre dans la preuve locale quand elle est disponible. Un ancien justificatif sans date peut encore servir à un aperçu, mais pas à dispenser d’une lecture avant écriture. Une date absente, modifiée ou incertaine impose de relire. Tests : nouvelle participation à version et taille identiques, droits absents, version faible ou ambiguë, disparition, modification pendant la réservation, transcription et codages préservés, note et pseudonyme tiers toujours bloquants.

### Nouvelle mesure réelle : 3 sur 200

Après préparation de Nextcloud A et B, `npm run test:dimensionnement:nextcloud:cible` répète trois renommages sur chaque serveur, avec un aperçu actualisé entre les essais. Même corpus et mêmes bancs que la section 8, un seul poste par serveur. Rapports : `test-results/dimensionnement/nextcloud-8080-cible.json` et `nextcloud-8081-cible.json`. Le temps de correction exclut l’ouverture, les aperçus et le contrôle indépendant. Comparaison du passage initial unique aux médianes de trois passages, non à une moyenne en classe.

| Mesure par correction | A avant → après | B avant → après |
|---|---:|---:|
| Durée | 58,57 → **10,94 s** | 61,73 → **12,11 s** |
| Première écriture d’entretien confirmée | 53,44 → 5,69 s | 55,91 → 6,17 s |
| Corpus réservé | 57,98 → 10,35 s | 61,14 → 11,53 s |
| Requêtes totales | 236 → 39 | 233 → 39 |
| Téléchargements d’entretiens | 206 → 6 | 203 → 6 |

Durées A : 10,81 / 11,13 / 10,94 s ; B : 12,11 / 12,15 / 11,83 s. Les 6 téléchargements correspondent aux 3 cibles après réservation puis aux 3 contrôles finaux. Les 197 autres entretiens ne sont pas téléchargés. Les deux tests réels ont réussi : les noms et les fichiers ont été vérifiés, le miroir et le serveur concordent, les non-cibles sont intactes et les réservations libérées. Le gain sur le corpus ne réduit pas tout : la durée maximale de réservation d’un entretien passe de 7,78 / 7,88 s à 8,72 / 9,51 s au pire des trois passages.

**Limite de l’extrapolation.** En simulation avec un aperçu sans miroir inclus, les lectures passent de 403 à 206 pour 3/200, mais de 550 à 500 pour 150/200 (851 à 801 avec interruption). B relit maintenant chaque cible réutilisée sous réservation. La campagne réelle de 150/200 n’a pas été rejouée après ce changement. Mesurer séparément le coût des réservations et des envois, puis la charge à 25 postes.

**Décision à préparer.** Pour un simple renommage, étudier une confirmation portant sur l’identité, son nom actuel et la liste exacte des participations à renommer, avec leurs noms. Une note ou un pseudonyme sans rapport pourrait alors être conservé sans refaire confirmer. Ne pas appliquer cette règle aux regroupements ni aux autres commandes sans analyse de leurs effets.

## 10. Renommage de pseudonyme

### Méthode

Le [banc dédié](../../test/dimensionnement/renommagePseudo.test.ts) exécute l’aperçu, son consentement et le service WebDAV. Il compare ensuite les fichiers publiés aux données attendues, y compris les annotations non visées, et vérifie les contenus transmis au miroir. Il n’inclut pas l’interface, l’installation du miroir sur disque ni les tâches périodiques. La définition est envoyée avant les cibles. Le premier intervalle s’arrête au départ de cet envoi ; la publication va jusqu’au dernier contenu confirmé transmis au miroir. Le dernier intervalle comprend le contrôle final et la restitution des droits.

Le [générateur](../../test/fixtures/corpusReference.ts) distingue maintenant une règle à deux variantes (`ville`) d’une règle à plusieurs alias (`bourg`) : les combiner dans une seule règle empêchait le renommage. `Site A` concerne 3 entretiens et `Ville A` en concerne 150 sur 200. Les deux passages WebDAV avant/après utilisent ces mêmes données corrigées.

### Nextcloud réel, 3 sur 200

Après préparation des deux bancs : `npm run test:dimensionnement:pseudo:nextcloud`. Un poste par serveur, bancs en parallèle, un passage avant et un après. Rapports locaux `test-results/dimensionnement/pseudo-8080-site.json` et `pseudo-8081-site.json`, remplacés à chaque passage. Durées ponctuelles, pas une mesure de classe.

| Phase | A avant → après | B avant → après |
|---|---:|---:|
| Premier aperçu sans miroir, hors correction | 50,93 → 51,44 s | 54,15 → 54,84 s |
| Avant l’envoi de la définition | 118,40 → 5,81 s | 122,96 → 5,84 s |
| Publication de la définition et des 3 entretiens | 11,00 → 10,63 s | 12,28 → 12,23 s |
| Contrôle final et restitution | 119,15 → 5,04 s | 124,79 → 5,53 s |
| **Total après confirmation, hors aperçus** | **248,55 → 21,47 s** | **260,04 → 23,59 s** |
| Aperçu suivant, hors correction | 2,17 → 2,00 s | 2,25 → 2,05 s |

Sur chacun des deux serveurs : **857 → 75 requêtes** par correction. Les téléchargements d’entretiens passent de **409 à 15** (3 avant, 9 pendant et 3 après), les écritures du fichier de réservation du corpus de **415 à 23** (acquisition et restitution comprises). Quatre consultations du dossier s’ajoutent pour vérifier les versions des non-cibles. Aucun changement de la règle de consentement ni parallélisation. Le premier aperçu sans copie vérifiable lit toujours 200 entretiens ; le suivant retélécharge les trois fichiers modifiés.

### WebDAV simulé, y compris 150 sur 200

`npm run test:dimensionnement:pseudo` est volontairement séparé de la suite ordinaire. Le journal est réellement validé et écrit. Mesures sous Linux avec `TMPDIR=/dev/shm` (fichiers temporaires en mémoire, pas une mesure de débit disque). Rapports `pseudo-simule-site.json` et `pseudo-simule-ville.json` dans le même dossier.

| Après optimisation des lectures, avant allègement du journal, hors aperçus | 3 cibles | 150 cibles |
|---|---:|---:|
| Annotations renommées | 3 | 2 563 |
| GET d’entretiens | 15 | 750 |
| Requêtes totales | 75 | 2 574 |
| Écritures du journal | 10 | 304 |
| Taille maximale du journal | 1,01 Mio | 42,39 Mio |
| Volume cumulé du journal | 7,41 Mio | **10,74 Gio** |

Le grand lot a abouti en 310,83 s, dont 305,16 s dans la phase de publication, même sans latence réseau réelle. Il reste 5 lectures par cible ; seulement 50 entretiens ne sont pas ciblés. L’ancien [journal](../../src/main/distant/journalRenommageAnonWebDAV.ts) revalidait et réécrivait toutes les copies à chaque progression. Les octets cumulés ne représentent ni un besoin simultané d’espace disque ni un transfert réseau.

### Journal du renommage WebDAV

[Mesure des temps exclusifs](../../test/fixtures/profilJournalRenommage.ts) sur le même scénario simulé, `TMPDIR=/dev/shm npm run test:dimensionnement:pseudo`. Un appel à `lire` ou `ecrire` exclut le temps des appels mesurés qu’il déclenche. `ecrire` comprend les contrôles de version, la préparation des objets, les empreintes, le remplacement et la synchronisation, pas seulement le disque. Les premiers 310,83 s ci-dessus sont un autre passage, non instrumenté.

| 150 cibles sur 200, 2 563 annotations | Avant | Après |
|---|---:|---:|
| Total après confirmation, hors aperçus | 307,24 s | 4,74 s |
| Validation | 191,26 s | 1,02 s |
| Sérialisation du journal et contrôle du volume | 60,78 s | 0,55 s |
| Lecture du journal, décodage compris | 31,96 s | < 0,01 s |
| Reste de l’écriture | 20,17 s | 0,49 s |
| Écritures durables | 304 | 1 plan + 304 progressions |
| Volume cumulé | 10,74 Gio | 74,65 Mio |

Le premier coût était la **validation répétée de toutes les copies**, pas la seule écriture. Avec le [plan v2](../../src/main/distant/planRenommageAnonWebDAV.ts), on vérifie le résultat métier complet à chaque nouvel accord et à la relecture du suivi. Entre deux accords, le service contrôle la progression, l’intégrité du plan et les octets de l’envoi courant. Il ne recharge plus l’intégralité du journal pour rendre les droits. Les 304 progressions restent durables ; le plan fait 30,12 Mio, la plus grosse progression 0,65 Mio. Le plafond de 128 Mio porte sur leur somme. Sur 3 cibles, le cumul passe de 7,41 à 1,42 Mio.

Ces chiffres ne prédisent pas le temps réseau : les 750 GET d’entretiens et les 2 574 requêtes sont inchangés. [Tests du suivi](../../test/webdav/renommagesAnon.test.ts) : conversion v1, plan absent ou altéré, progression périmée, échec avant et après publication, nouvel accord, préservation des acquis et reconnaissance sans rejeu.

- [ ] Rejouer 150/200 sur les deux serveurs avec `npm run test:dimensionnement:pseudo:frequent:nextcloud`.

### GitLab simulé, point de départ

`npm run test:dimensionnement` mesure aussi `Site A` avec un miroir conforme : 0 téléchargement d’entretien à l’aperçu, **243 pour 3/120 et 403 pour 3/200** après confirmation, puis 3 à l’aperçu suivant. Deux inventaires complets plus une lecture directe par cible. Quatre commits métier, sans modification du protocole GitLab. [Mesures après optimisation et cas fréquent](#22-renommage-de-pseudonyme-gitlab).

## 11. Dissociation, suppression et retrait de variante WebDAV

[Mesure commune](../../test/dimensionnement/retraitsPseudo.test.ts) : `site` avec deux variantes, trois choix liés dans trois entretiens sur 200. Un corpus neuf par geste, sans miroir initial. La sonde indépendante vérifie les 201 fichiers, y compris les décisions, les déclarations locales, les non-cibles intactes, la concordance des textes transmis au miroir et la fin du suivi. Installation et vérification exclues du chronométrage.

**Après confirmation, en simulation** (`npm run test:dimensionnement`) : même corpus avant et après. Les écritures de réservation concernent le corpus uniquement.

| Geste | GET d’entretiens | Requêtes totales | Écritures de réservation |
|---|---:|---:|---:|
| Dissociation | 409 → 15 | 858 → 76 | 414 → 22 |
| Suppression | 409 → 15 | 861 → 79 | 414 → 22 |
| Retrait de variante | 409 → 15 | 492 → 102 | 10 → 10 |

**Nextcloud réel après optimisation** (`npm run test:dimensionnement:retraits:nextcloud`) : un passage sur chaque banc, A et B en parallèle. Aucune durée réelle avant modification n’a été relevée pour ces trois gestes. Rapports `test-results/dimensionnement/{dissociation,suppression,retrait}-{simule,8080,8081}.json`.

| Geste | Aperçu sans miroir A / B | Après confirmation A / B | Requêtes après confirmation A / B |
|---|---:|---:|---:|
| Dissociation | 49,74 / 52,09 s | 21,00 / 22,72 s | 76 / 76 |
| Suppression | 49,90 / 51,76 s | 22,04 / 23,38 s | 79 / 79 |
| Retrait de variante | 51,47 / 52,83 s | 32,18 / 27,96 s | 106 / 102 |

Pour les six applications, 200 téléchargements à l’aperçu sans miroir, puis **15 après confirmation** : trois à chaque inventaire et neuf pendant la publication. Quatre consultations du dossier et aucun téléchargement des 197 non-cibles stables après confirmation. Les cinq publications restent ordonnées : barrière, trois entretiens, retrait final. Le retrait de variante vérifie les droits séparément et limitait déjà ses renouvellements à l’approche de l’échéance. Ne pas supprimer ces contrôles sur la seule base de son temps plus élevé.

### Journaux des trois retraits sur 150 entretiens

`TMPDIR=/dev/shm npm run test:dimensionnement:retraits:frequent` : serveur simulé et fichiers temporaires en mémoire. La règle `ville` reste liée à 150 entretiens ; les annotations de cette règle sont retirées des 50 autres avant installation pour comparer les trois gestes sur les mêmes cibles. Le banc contrôle les 201 fichiers et le miroir après chaque opération.

**Comparaison jusqu’au départ du premier envoi d’entretien**, après confirmation, un passage par geste. Le relevé initial a été arrêté à ce stade : il ne donne pas de durée totale avant optimisation. Les volumes sont cumulés sur les écritures privées, pas sur le réseau.

| Geste | Temps avant → après | Journal avant → après |
|---|---:|---:|
| Dissociation | 7,81 → 2,83 s | 120,72 → 30,45 Mio |
| Suppression | 8,31 → 2,54 s | 148,63 → 30,02 Mio |
| Retrait de variante | 7,43 → 2,97 s | 150,99 → 30,49 Mio |

**Lot complet après optimisation**, hors aperçu et vérification indépendante :

| Geste | Durée simulée | Écritures privées | Cumul écrit | Requêtes |
|---|---:|---:|---:|---:|
| Dissociation | 6,47 s | 1 plan + 306 progressions | 74,05 Mio | 2 575 |
| Suppression | 6,17 s | 1 plan + 457 progressions | 73,38 Mio | 2 725 |
| Retrait de variante | 7,38 s | 1 plan + 457 progressions | 74,58 Mio | 3 630 |

Les [journaux](../../src/main/distant/journalAvecPlanWebDAV.ts) ne recalculent plus toutes les transformations à chaque écriture ou restitution des droits. Un nouvel accord ou une relecture du suivi valide toutes les copies. Les [tests de reprise](../../test/webdav/inventairesAnon.test.ts) vérifient notamment la conversion v1, les fichiers absents ou altérés et le maintien de l’ancien accord si le nouveau ne peut pas être enregistré. Le plafond de 128 Mio porte sur le plan et la progression courante, pas le cumul écrit.

**Reprises sur Nextcloud réel, petits lots.** Les 12 scénarios ciblés de perte de réponse ont réussi sur les bancs A et B (`dissociationsAnon-nextcloud`, `suppressionsAnon-nextcloud`, `retraitsVarianteAnon-nextcloud`, filtre `réponse perdue|barrière et retrait perdus`). Ces essais vérifient la reconnaissance sans double publication, pas les temps des grands lots.

- [ ] Mesurer sur les deux serveurs les grands retraits et la durée de maintien des droits. Les 750 téléchargements d’entretiens par geste restent présents ; ces durées simulées ne prédisent pas la durée réelle.

## 12. Catalogue et retrait d’alias WebDAV

[Scénario](../../test/dimensionnement/mesures.test.ts) : ajouter `Belle-Cour` à la règle `site`, retirer les trois décisions liées à `Bellecour` puis ajouter `Site B` à la règle restante. Contrôle du catalogue, de toutes les annotations, des fichiers non ciblés et de la concordance entre miroir et serveur.

`npm run test:dimensionnement` sur serveur simulé : à 120 et 200 membres, **aucun téléchargement d’entretien ni inventaire du dossier** pour les deux ajouts. Ils consultent seulement le catalogue et sa réservation. Ne pas leur ajouter de cache d’entretiens. L’aperçu à froid du retrait lit tous les membres. Après confirmation, les téléchargements passent de **203 à 9 pour 3/200** ; 9 aussi pour 3/120 après optimisation. Quatre consultations de dossier et 46 requêtes au total à chaque taille après confirmation.

Les trois cibles sont relues sous leur droit, juste avant le retrait dans le catalogue et après la publication. La reprise contrôle tous les membres directement avant de retirer l’alias. Le journal des locuteurs conserve toutes les sources pour reconstituer les décisions : cumul de 18,27 Mio à 120 et 30,15 Mio à 200, sans réécriture du plan à chaque étape. Le lecteur de l’aperçu des correspondances conserve sa limite de 32 Mio, distincte du plafond des corrections de locuteurs.

## 13. Retrait d’identités WebDAV

[Mesures simulées](../../test/dimensionnement/mesures.test.ts) : `npm run test:dimensionnement -- -t 'retraits d’identités'`. Après un aperçu complet, sur un corpus neuf par geste, sans uniformiser les noms locaux. Le banc compare les fichiers publiés, la règle de cas transférée et les copies locales des cibles. Rapports : `test-results/dimensionnement/identites-{120,200}.json`.

| Geste | Téléchargements sur 120, avant → après | Sur 200, avant → après | Listes du dossier après |
|---|---:|---:|---:|
| Supprimer une identité vide | 120 → 0 | 200 → 0 | 3 |
| Absorber `temoin` (3 cibles) | 123 → 9 | 203 → 9 | 4 |
| Absorber `enqueteur` (90 ou 150 cibles) | 210 → 270 | 350 → 450 | 4 |

**Le contrôle avant retrait est nouveau.** L’ancien parcours relisait tous les textes à la préparation mais ne contrôlait plus les non-cibles après publication des entretiens, notamment à la reprise. Un autre poste pouvait entre-temps citer l’identité dans une voix ou un rapprochement refusé. Désormais les cibles sont relues sous réservation, avant retrait puis après publication ; les autres versions sont vérifiées, sans téléchargement si elles sont stables. En reprise, tous les membres sont relus directement avant le retrait. Le gain sur petit lot ne se généralise donc pas : pour 150 cibles sur 200, le coût augmente de 100 lectures sur le banc à verrous conditionnels. Ne pas supprimer un contrôle pour abaisser ce chiffre sans preuve équivalente.

[Tests sur Nextcloud réel](../../test/webdav/correctionsLocuteurs-nextcloud.test.ts) : les quatre scénarios ciblés (`réunion|requête retardée`) ont réussi sur A et B. Ils couvrent la reprise de finalisation, le transfert des cas et des refus de tiers, la suppression d’une identité vide et la neutralisation d’une requête retardée. Les nombres de téléchargements du tableau sont simulés, pas des mesures de temps sur serveur.

## 14. Création d’identités WebDAV

[Mesures simulées](../../test/dimensionnement/mesures.test.ts) : `npm run test:dimensionnement -- -t 'créations d’identités'`. Les mesures commencent après l’aperçu complet, sur un corpus neuf par geste avec des verrous conditionnels. Rapports : `test-results/dimensionnement/creations-{120,200}.json`.

| Geste | Entretiens modifiés | Téléchargements sur 120, avant → après | Sur 200, avant → après |
|---|---:|---:|---:|
| Dissocier une voix de `temoin` | 3 | 123 → 6 | 203 → 6 |
| Individualiser trois voix non associées | 3 | 123 → 6 | 203 → 6 |
| Dissocier une voix de `enqueteur` | 90 ou 150 | 210 → 180 | 350 → 300 |
| Individualiser les voix non associées du grand lot | 90 ou 150 | 210 → 180 | 350 → 300 |

Une seule voix dissociée suffit ici à modifier tous les entretiens de l’identité d’origine : ils mémorisent la distinction avec la nouvelle identité. L’individualisation, conservée pour compatibilité mais absente de l’interface corpus, crée une identité par voix sélectionnée. Deux listes de versions encadrent les réservations ; chaque cible est relue sous son droit puis après publication. Le banc vérifie les identifiants, les refus réciproques, les contenus des cibles et du miroir, et les non-cibles intactes.

Les [tests de concurrence](../../test/correctionsLocuteursWebDAV.test.ts) couvrent notamment une nouvelle association, une note modifiée, une cible modifiée et une source illisible. Sur [Nextcloud A et B](../../test/webdav/correctionsLocuteurs-nextcloud.test.ts), les quatre essais ciblés de perte de réponse après acceptation du premier entretien ont abouti : les définitions déjà publiées sont conservées et l’entretien accepté n’est pas renvoyé. Il s’agit de petits lots, pas d’une mesure de latence à 200 membres.

**Banc de mesure.** Les campagnes successives dépassaient la mémoire du processus de test. Chaque scénario retire maintenant l’autorisation de reprise de son corpus à la fermeture, comme dans l’application. Les compteurs de lectures conservent les chemins, pas les réponses complètes.

## 15. Détails des locuteurs WebDAV

[Simulation](../../test/dimensionnement/mesures.test.ts) : `npm run test:dimensionnement -- -t 'détails des locuteurs'`. Corpus neuf par scénario, verrous conditionnels, versions stables après aperçu. Rapports : `test-results/dimensionnement/details-locuteurs-{120,200}.json`.

| Geste | Entretiens modifiés | GET d’entretiens sur 120, avant → après | Sur 200, avant → après |
|---|---:|---:|---:|
| Écarter un rapprochement | 2 | 122 → 4 | 202 → 4 |
| Rétablir un rapprochement | 2 | 122 → 4 | 202 → 4 |
| Rétablir avec des refus répartis sur deux groupes | 90 ou 150 | 210 → 180 | 350 → 300 |
| Reprendre le pseudonyme et une variable | 1 | 121 → 2 | 201 → 2 |

Hors aperçu, deux listes de versions s’ajoutent aux téléchargements indiqués. Chaque cible est relue après réservation puis après publication. Le banc compare les fichiers entiers, y compris les refus étrangers à la décision, le rôle non sélectionné, le miroir des cibles et les octets des non-cibles. Les durées locales varient dans les deux sens : ces chiffres établissent une baisse des téléchargements, pas un gain de temps sur serveur.

Les [tests simulés](../../test/correctionsLocuteursWebDAV.test.ts) couvrent les deux protections, les changements concurrents, les sources illisibles et la reprise sans double envoi. Les [quatre essais réels sur Nextcloud A et B](../../test/webdav/correctionsLocuteurs-nextcloud.test.ts) ont réussi : reprise après réponse perdue sans renvoyer le premier entretien, réexamen de la distinction sans fusion et copie depuis une source réservée par un tiers. Durée totale de la suite ciblée : 123 s sur de petits corpus, pas une mesure de latence à 200 membres. Commande : `node scripts/vitest.mjs run test/webdav/correctionsLocuteurs-nextcloud.test.ts -t 'distinction réciproque|reprise d’informations'`.

## 16. Locuteurs en session WebDAV

[Simulation depuis une session ouverte](../../test/dimensionnement/locuteursSession.test.ts) : `TMPDIR=/dev/shm node scripts/vitest.mjs run --mode dimensionnement test/dimensionnement/locuteursSession.test.ts --silent=true`. Rapports `test-results/dimensionnement/locuteurs-session-{120,200}.json`. Un corpus neuf par geste, miroir synchronisé, verrous conditionnels et note en cours de saisie. Ouverture exclue. Les suggestions utilisent le miroir local. Pour les deux gestes exigeant un inventaire, l’aperçu a coûté ici une liste et un téléchargement, sans publication, avant comme après.

| Confirmation, saisie comprise | GET d’entretiens sur 120, avant → après | Sur 200, avant → après | Listes après |
|---|---:|---:|---:|
| Créer une identité | 3 → 3 | 3 → 3 | 0 |
| Changer le nom local | 3 → 3 | 3 → 3 | 0 |
| Rapprocher une voix isolée d’une identité existante | 122 → 4 | 202 → 4 | 4 |
| Renommer globalement depuis la session, trois cibles | 124 → 7 | 204 → 7 | 2 |

La création et le nom local ne téléchargeaient déjà aucun autre entretien. Les quatre lectures du rapprochement portent ici sur le seul entretien ouvert, dont une avant de retirer l’identité absorbée. Si d’autres entretiens portent encore cette identité ou des distinctions à reporter, ils doivent aussi être traités. Le renommage global en session est mesuré via le service, sans appel identifié depuis l’interface de transcription actuelle. La confirmation ne consultait pas les listes de versions avant cette modification.

Sur 200, en mémoire, un passage avant puis après donne 1 090 → 1 406 ms pour le rapprochement et 1 252 → 1 173 ms pour le renommage global. Le contrôle supplémentaire avant retrait a un coût ; le gain établi concerne les téléchargements, pas la latence. Les [six essais fonctionnels Nextcloud A/B](../../test/webdav/locuteursSession-nextcloud.test.ts) sur petits corpus ont réussi : nom local, renommage global, création et rapprochement avec une autre édition, poursuite de la saisie et reprise après réponse perdue. Ils ne mesurent pas les délais sur 200 entretiens.

## 17. Nom et couleur des thèmes WebDAV

[Mesure du catalogue](../../test/dimensionnement/mesures.test.ts) : `npm run test:dimensionnement -- -t 'catalogue des thèmes'` en simulation sur 120 et 200, `npm run test:dimensionnement:themes:nextcloud` sur les deux bancs réels avec 200 entretiens. Rapports : `test-results/dimensionnement/catalogue-themes-{120,200}-{simule,8080,8081}.json` selon le banc.

| Geste | Entretiens portant ces codages sur 120 / 200 | Nextcloud A, 200 | Nextcloud B, 200 |
|---|---:|---:|---:|
| Renommer un thème | 3 / 3 | 2,32 s | 2,92 s |
| Changer la couleur d’un thème fréquent | 90 / 150 | 2,74 s | 2,87 s |
| Appliquer une couleur à 30 thèmes ensemble | 114 / 190 | 2,74 s | 3,06 s |

Dans tous les cas, six requêtes : trois pour réserver et libérer le corpus, deux lectures de `corpus.crp` et une publication conditionnelle. Aucune consultation du dossier des entretiens, aucun téléchargement ni envoi d’entretien. La seconde lecture du catalogue contrôle l’absence de dissociation de pseudonyme avant l’envoi. Conserver le fonctionnement actuel, y compris l’envoi groupé.

Un passage par geste, A et B en parallèle sur la même machine. Le chronométrage couvre la transaction seule, hors installation, affichage et vérifications indépendantes. La sonde compare la totalité du catalogue publié et du miroir, vérifie la conservation d’un titre changé par un autre poste et compare chaque entretien aux octets d’origine. Ce sont des mesures de l’existant, pas un gain avant/après.

## 18. Transfert et division de thèmes WebDAV

[Mesures par phase](../../test/dimensionnement/mesures.test.ts) : `TMPDIR=/dev/shm node scripts/vitest.mjs run --mode dimensionnement test/dimensionnement/mesures.test.ts -t 'réaffectations thématiques'` en simulation. Un corpus neuf par geste, sans manifeste de versions initial. Le transfert réaffecte les codages à une destination existante ; la division les répartit alternativement entre deux destinations existantes. La définition source reste en place. La sonde compare les documents entiers, le catalogue, les fichiers hors cible et le miroir, hors chronométrage.

### Simulation, réservations conditionnelles

Le premier aperçu à froid télécharge tous les entretiens. Les extraits de division ne demandent aucune requête supplémentaire. Après saisie des choix, le nouvel aperçu contrôle deux fois le catalogue et une fois le dossier : aucun entretien retéléchargé lorsque les versions sont stables. La reprise après interruption reste distincte : elle refait l’inventaire sans cache.

| Cibles / membres | Passages | Requêtes de publication par geste, avant → après | Journal du transfert, Mio cumulés | Journal de division, Mio cumulés |
|---|---:|---:|---:|---:|
| 3 / 120 | 3 | 47 → 43 | 0,75 → 0,60 | 0,75 → 0,60 |
| 3 / 200 | 3 | 47 → 43 | 0,94 → 0,72 | 0,95 → 0,72 |
| 90 / 120 | 1 902 | 1 265 → 1 174 | 21,31 → 17,89 | 71,46 → 17,89 |
| 150 / 200 | 3 156 | 2 105 → 1 954 | 42,97 → 34,39 | 180,74 → 34,39 |

Le cumul mesure les remplacements de `.themes-webdav.json` uniquement, pas la place à réserver ni les autres suivis. Pour la grande division, le maximum passe de 892 848 à 383 894 octets, toujours en 303 écritures. La répartition confirmée reste fixe en mémoire pendant la tentative ; seule la copie exacte en attente d’envoi doit survivre avec la progression et les destinations. La reprise demandait déjà de nouveaux choix. Les anciens journaux restent lisibles.

Une acquisition fraîche n’est plus immédiatement renouvelée. Le contrôle avant publication et celui d’un droit retenu après coupure restent obligatoires. Sur 150 cibles, les 300 téléchargements d’entretiens et 451 lectures de `corpus.crp` restent inchangés. La première lecture de la cible permet de comparer à l’aperçu, la seconde de contrôler les octets et la version avant l’envoi. Les lectures du catalogue couvrent la présence des destinations et les contrôles de publication communs aux entretiens. Ne pas confondre réduction des requêtes de réservation et réduction des téléchargements. Un passage simulé avant puis après sur 150 cibles donne 5,00 → 2,87 s pour le transfert et 5,72 → 3,04 s pour la division. Les durées varient avec la charge de la machine ; elles ne prédisent pas le délai serveur.

### Reprise d’une division après 149 succès

Sur 200 membres simulés, le dernier entretien est réservé par un tiers, puis libéré. Après réouverture, l’inventaire relit directement les 200 entretiens. Au nouveau choix, le contrôle des versions remplace **200 téléchargements par une consultation du dossier** si toutes les dates sont stables. La publication relit deux fois le dernier entretien et n’envoie que lui. Chaque entretien a été envoyé exactement une fois sur les deux tentatives. Les [tests de révision](../../test/apercusThemesWebDAV.test.ts) vérifient le repli en cas de date récente, de permission incertaine ou de liste inaccessible et le refus d’un choix devenu périmé.

### Nextcloud réel, 3 cibles sur 200

`npm run test:dimensionnement:reaffectations:nextcloud` : un passage sur chaque banc en parallèle, hors installation et contrôles indépendants. Chronométrage sans version initiale vérifiable, après allègement du journal et des réservations. Ce ne sont ni des mesures avant/après sur serveur ni des publications de 150 cibles.

| Geste | Banc | Aperçu à froid | Révision des choix | Publication |
|---|---|---:|---:|---:|
| Transfert | A | 90,35 s | — | 22,33 s |
| Transfert | B | 102,27 s | — | 28,98 s |
| Division | A | 90,13 s | 2,18 s | 23,85 s |
| Division | B | 103,89 s | 4,61 s | 31,17 s |

Le premier aperçu domine : 202 requêtes, dont 200 téléchargements d’entretiens. Les extraits sont locaux. La révision demande trois requêtes sans téléchargement d’entretien. La publication en demande 43, dont six téléchargements d’entretiens et dix lectures du catalogue. Reste à étudier les lectures parallèles bornées à froid, séparément des envois.

Six tests fonctionnels réussis sur A et B en 203,50 s sur de petits corpus : [aperçu sans écriture](../../test/webdav/themes-apercus-nextcloud.test.ts), [division interrompue par un tiers ou après réponse perdue](../../test/webdav/themes-publication-nextcloud.test.ts). Les deux entretiens sont relus à la réouverture ; la publication de reprise ne lit que le second, deux fois, et ne renvoie jamais le premier. Le gain de téléchargements à la révision après 149 succès a été mesuré en simulation uniquement.

## 19. Import de correspondances WebDAV

**Point de départ, sans modification du service.** [Simulation à réservations conditionnelles](../../test/dimensionnement/mesures.test.ts) : `TMPDIR=/dev/shm node scripts/vitest.mjs run --mode dimensionnement test/dimensionnement/mesures.test.ts -t 'import de correspondances WebDAV'`. Trois lignes de correspondances de locuteurs, une voix proposée par entretien. L’utilisateur confirme le pseudonyme de la première voix des seuls entretiens choisis, sans nouvelle définition au catalogue. Le test compare les fichiers entiers, les liens aux personnes, le miroir et les octets hors sélection.

À froid, l’aperçu télécharge chaque entretien et deux fois `corpus.crp`. La publication se limite bien à la sélection, mais relit tout le lot avant chaque envoi. Le tableau exclut l’aperçu et les contrôles indépendants. Les durées sont celles d’un passage en mémoire, pas des délais Nextcloud.

| Cibles / membres | GET entretiens | GET catalogue | Requêtes de réservation | PUT entretiens | Journal : maximum / cumul en Mio | Publication |
|---|---:|---:|---:|---:|---:|---:|
| 3 / 120 | 18 | 6 | 24 | 3 | 0,76 / 6,04 | 0,44 s |
| 3 / 200 | 18 | 6 | 24 | 3 | 0,80 / 6,41 | 0,33 s |
| 20 / 120 | 460 | 23 | 483 | 20 | 5,70 / 239,54 | 9,36 s |
| 20 / 200 | 460 | 23 | 483 | 20 | 5,75 / 241,49 | 8,12 s |

**Origine du coût.** Pour `n` entretiens modifiés sans écriture du catalogue, le service télécharge les `n` cibles à la préparation, à la validation du plan, avant chacun des `n` envois et au contrôle final, soit `n × (n + 3)` téléchargements. Il renouvelle aussi tous les droits du lot avant chaque envoi. Le suivi réécrit tous les originaux et candidats à chaque étape : 8 écritures pour 3 cibles, 42 pour 20. Priorité au journal ; traiter séparément les contrôles réseau et la durée des réservations.

**Reprise sur 20 / 200.** Après acceptation du 19e envoi, sa réponse est perdue et la relecture immédiate impossible. Une nouvelle transaction sur le même poste rouvre le suivi. Après confirmation explicite, elle vérifie les contenus puis envoie seulement le dernier entretien. Reprise seule : 79 lectures d’entretiens, trois du catalogue, 84 requêtes de réservation, un envoi. Aucun doublon.

**Limites distinctes.** Sur 200 membres, sélectionner 101 entretiens est refusé avant toute réservation, écriture de journal ou publication. Sur le corpus de marge de 250 membres, l’inventaire dépasse 32 Mio avant même le choix des trois cibles. Le plafond de 64 Mio concernait le fichier v1, pas la somme des remplacements. Aucun plafond modifié.

### Journal v2 : copies séparées de la progression

Le [plan privé](../../src/main/distant/journalCorrespondancesWebDAV.ts) fixe les chemins et les octets avant/après, y compris ceux du catalogue. Les copies sont validées à la création et à la relecture. Les mises à jour vérifient que le choix est inchangé, sans redécoder toutes les transcriptions. La vérification réseau ne duplique plus les chaînes de texte en mémoire pour actualiser les versions. Les 64 Mio couvrent le plan et la progression courante ensemble. Après clôture, le bilan reste lisible sans les transcriptions.

| Cibles / membres | Écritures cumulées, plan compris, en Mio, avant → après | Baisse | Publication simulée, avant → après |
|---|---:|---:|---:|
| 3 / 120 | 6,04 → 0,76 | 87,4 % | 173 → 117 ms |
| 3 / 200 | 6,41 → 0,81 | 87,4 % | 265 → 71 ms |
| 20 / 120 | 239,54 → 5,78 | 97,6 % | 6 417 → 1 655 ms |
| 20 / 200 | 241,49 → 5,82 | 97,6 % | 7 382 → 1 014 ms |

Le tableau compare la répétition du banc initial avec la première passe v2, sur `/dev/shm` ; les temps varient avec la charge. Ce ne sont pas des gains de latence mesurés sur Nextcloud. Pour 20 / 200, le plan de 6 028 284 octets est écrit une seule fois ; les 42 écritures de progression totalisent 78 289 octets (maximum 1 911). Même résultat après interruption au 19e envoi : la reprise ne réécrit pas le plan et ne publie que le dernier entretien. Les 460 lectures d’entretiens et 483 requêtes de réservation de l’import sans coupure ne changent pas.

**Au plafond, 100 / 200 simulés.** `TMPDIR=/dev/shm npm run test:dimensionnement:correspondances:maximum`. Import réussi en 17,00 s de publication, sans point de comparaison v1 à cette taille. Un plan de 29,48 Mio, 202 progressions de 7 991 octets au maximum, 31,00 Mio cumulés. Le coût réseau reste à traiter : 10 300 lectures d’entretiens, 103 lectures du catalogue, 10 403 requêtes de réservation et 100 envois. Ne pas extrapoler cette durée au serveur réel.

Les [tests locaux](../../test/webdav/correspondances.test.ts) vérifient la migration v1 interrompue, le plafond cumulé, la confidentialité des fichiers, le refus d’un plan absent ou altéré et la réparation du miroir sans renvoi après le dernier succès.

[Nextcloud réel A/B](../../test/webdav/correspondances-nextcloud.test.ts) : 13 scénarios fonctionnels réussis en 298,89 s, sur deux entretiens. Interruption avant le second envoi, réponse et relecture perdues, refus d’un tiers, réouverture et confirmation explicite, arrêt brutal du processus avec droits persistants, modification concurrente. Le contrôle propre au verrou natif est exécuté sur A et ignoré sur B. Pas de chronométrage avant/après de grandes publications réelles.

## 20. Communications réseau de l’import WebDAV

Même scénario de pseudonymes de locuteurs que précédemment, sans changement du catalogue. On compare le service après allègement du journal, puis après contrôle groupé des versions, enfin après contrôle groupé des réservations. Les requêtes indiquées couvrent la publication, **hors aperçu, installation et contrôles indépendants**. Les entretiens sont toujours envoyés un par un.

### Simulation à versions stables

[Banc](../../test/dimensionnement/mesures.test.ts) : mêmes commandes que pour le journal, dont `TMPDIR=/dev/shm npm run test:dimensionnement:correspondances:maximum`. Les dates de modification des publications simulées sont antérieures à l’heure de la réponse. Les deux tailles de corpus donnent les mêmes comptes pour une sélection identique.

| Cibles / membres | GET entretiens avant → après | Consultations du dossier des entretiens après | Requêtes de réservation avant → après | Total avant → lectures groupées → résultat final | Baisse du total |
|---|---:|---:|---:|---:|---:|
| 3 / 120 ou 200 | 18 → 13 | 2 | 24 → 24 | 51 → 48 → 48 | 5,9 % |
| 20 / 120 ou 200 | 460 → 79 | 21 | 483 → 178 | 986 → 626 → 321 | 67,4 % |
| 100 / 200 | 10 300 → 399 | 101 | 10 403 → 898 | 20 906 → 11 106 → 1 601 | 92,3 % |

Les totaux incluent aussi les lectures du catalogue (6, 23 et 103) et les envois (3, 20 et 100). Les requêtes de réservation comprennent les consultations de `verrous/`. Après perte de la réponse au 19e envoi sur 20, la reprise seule passe de 167 à 130 requêtes. Les 41 téléchargements d’entretiens restants correspondent à deux lectures complètes du lot et à celle de la dernière cible avant son unique envoi. Les 19 succès précédents sont conservés.

### Nextcloud réel, 8 entretiens choisis sur 20

`TMPDIR=/dev/shm npm run test:dimensionnement:correspondances:nextcloud`. Un passage par configuration, les deux bancs en parallèle sur la même machine. Les consultations des réservations natives portent sur `entretiens/` et celles des réservations conditionnelles sur `verrous/`. Les sept consultations groupées des droits sont incluses une seule fois dans chaque total.

| Banc | Avant | Lectures groupées seules | Lectures et réservations groupées |
|---|---:|---:|---:|
| A, verrou natif | 206 requêtes, 79,80 s | 158, 60,08 s | 116, 32,05 s |
| B, réservation conditionnelle | 206 requêtes, 102,98 s | 158, 80,21 s | 129, 41,82 s |

Sur les deux bancs, 88 téléchargements d’entretiens deviennent 31 téléchargements et neuf consultations des versions. Les 11 lectures du catalogue et huit publications restent inchangées. Les contrôles des droits passent de 99 à 57 requêtes sur A et à 70 sur B. La première sonde sur A ne reconnaissait que les verrous sans expiration et ne supprimait aucun renouvellement. Ce banc annonce une durée limitée ; le contrôle tient désormais compte de l’heure de pose, de la durée et de l’heure du serveur.

Ces temps ne sont ni des moyennes ni des prévisions pour 100 cibles. Les réponses aux consultations de dossier grossissent avec le corpus ; les versions récentes, les permissions incertaines, les échéances proches ou une liste indisponible imposent des contrôles individuels. [Garanties et critères de réutilisation](../../docs/dev/traiter/pseudonymisation/fournisseurs.md#contrôles-de-limport-avant-chaque-publication-webdav).

**Validation.** Les [essais fonctionnels réels A/B](../../test/webdav/correspondances-nextcloud.test.ts) sur deux entretiens ont de nouveau réussi : 13 scénarios en 249,39 s, dont réponse perdue, arrêt brutal et modification concurrente. Le cas propre au verrou natif ne concerne pas B. Les [tests simulés à six cibles](../../test/webdav/correspondances.test.ts) exercent le contrôle groupé : reprise d’un droit par un tiers, échéance proche, changement d’un succès ou d’une source encore en attente, collision de version, date récente, droits incertains et liste indisponible.

## 21. Enchaînement thématiques et correspondances WebDAV

[Scénario](../../test/dimensionnement/enchainement.test.ts) : garder le même client, le même magasin et les mêmes transactions pendant tous les gestes du premier compte. Démarrer sans manifeste vérifiable. Renommer une thématique, transférer ses passages vers une destination existante sans retirer la source, puis importer les pseudonymes de locuteurs dans les trois mêmes entretiens. Un autre poste modifie ensuite un nom local hors sélection. Enfin, ouvrir le dossier partagé avec un second compte et un miroir vide.

- Simulation : `TMPDIR=/dev/shm node scripts/vitest.mjs run --mode dimensionnement test/dimensionnement/enchainement.test.ts` (120 et 200 membres).
- Nextcloud réel : `TMPDIR=/dev/shm npm run test:dimensionnement:enchainement:nextcloud` (40 membres, un passage par banc, A et B en parallèle). Installation et modification par la sonde exclues. Rapports locaux : `test-results/dimensionnement/enchainement-*.json`.

| Étape | GET entretiens simulés (120 / 200) | GET entretiens réels (40) | Requêtes réelles par banc | A | B |
|---|---:|---:|---:|---:|---:|
| Premier aperçu thématique à froid | 120 / 200 | 40 | 42 | 16,21 s | 18,77 s |
| Renommage au catalogue | 0 / 0 | 0 | 6 | 4,68 s | 3,33 s |
| Aperçu d’import après renommage | 0 / 0 | 0 | 3 | 1,18 s | 1,30 s |
| Nouvel aperçu du transfert | 0 / 0 | 0 | 3 | 1,19 s | 1,28 s |
| Publication du transfert | 6 / 6 | 6 | 43 | 15,15 s | 18,08 s |
| Aperçu d’import après transfert | 3 / 3 | 3 | 6 | 2,25 s | 2,31 s |
| Publication de l’import | 13 / 13 | 13 | 48 | 20,15 s | 27,34 s |
| Nouvel aperçu après import | 3 / 3 | 3 | 6 | 2,76 s | 2,85 s |
| Aperçu après modification extérieure | 1 / 1 | 1 | 4 | 1,80 s | 1,65 s |
| Premier tirage du second compte | 120 / 200 | 40 | 43 | 17,03 s | 17,29 s |
| Refus de la sélection du premier compte | 0 / 0 | 0 | 0 | — | — |
| Premier aperçu d’import du second compte | 0 / 0 | 0 | 3 | 1,12 s | 1,12 s |

**Conserver le fonctionnement actuel.** À chaud, deux lectures du catalogue encadrent une consultation du dossier et les seuls téléchargements nécessaires. Les chemins relus correspondent exactement aux modifications. Les publications gardent leurs propres contrôles. Les durées ne sont ni des moyennes ni des mesures sur 200 membres réels.

Le second compte télécharge sa propre copie lors du tirage, distinct du premier aperçu. Son inventaire vérifie les versions et les droits sur ce miroir. Le test compare les entretiens complets, les octets hors cible, les codages et les participations ; la saisie non publiée reste sur le premier poste. Le jeton précédent et la sélection déjà préparée sont refusés. Les [tests de contexte simulés](../../test/webdav/correspondances-contexte.test.ts) vérifient aussi qu’un accès retiré entre les deux aperçus ne fournit plus de texte ni de proposition si la lecture directe échoue.

## 22. Renommage de pseudonyme GitLab

[Mesure reproductible](../../test/dimensionnement/mesures.test.ts) : `TMPDIR=/dev/shm npm run test:dimensionnement:pseudo:gitlab`. Dépôt **simulé**, miroir conforme au départ, sans modification concurrente. Nouveau corpus pour chaque demande : `Site A` (rare) ou `Ville A` (fréquent). Contrôle du contenu des entretiens, des exceptions, des fichiers hors cible, des cibles installées et de l’inventaire suivant. Rapports locaux `test-results/dimensionnement/renommage-gitlab-*.json`.

| Cibles / membres | Téléchargements après confirmation avant → après | Baisse | Bilan suivant avant → après | Publication simulée avant → après | Journal du lot, cumul inchangé |
|---|---:|---:|---:|---:|---:|
| 3 / 120 | 243 → 6 | 97,5 % | 3 → 0 | 1,35 → 1,67 s | 5,46 Mio |
| 3 / 200 | 403 → 6 | 98,5 % | 3 → 0 | 2,60 → 2,11 s | 5,62 Mio |
| 90 / 120 | 330 → 180 | 45,5 % | 90 → 0 | 116,40 → 121,37 s | 3,00 Gio |
| 150 / 200 | 550 → 300 | 45,5 % | 150 → 0 | 335,51 → 304,34 s | 8,23 Gio |

Le premier aperçu ne télécharge aucun entretien, avant comme après. Les deux inventaires métier demeurent complets. Au lieu de télécharger deux fois les `N` membres, le [lecteur](../../src/main/gitlab/correspondances.ts) consulte deux fois l’arbre des entretiens, chaque fois sur le commit courant. Une consultation peut demander plusieurs pages HTTP. Le [cache](../../src/main/gitlab/bilanGitLab.ts) contrôle l’identifiant du blob et les octets en mémoire, sans lire les fichiers de travail. S’il manque une preuve, le fichier est téléchargé. Chaque cible est lue directement sous son bail puis, sa version ayant changé, au contrôle final. Dans ces essais, `2N + K` lectures d’entretiens deviennent `2K`. Le contrôle final alimente le bilan suivant.

Les lectures du catalogue (`K + 3`), les demandes de droits et les commits métier (`K + 1` chacun) ne changent pas. Les 150 cibles passent parce que ce geste publie déjà par entretien, **pas** parce que les plafonds d’un commit ont changé. Une seule passe par configuration, avec charge locale variable. Ces durées ne démontrent pas un gain de latence réseau.

**Coût distinct du suivi.** Le [journal du renommage](../../src/main/gitlab/journalRenommageAnon.ts) revalide et réécrit les copies du lot à chaque étape. À 150 cibles, 304 écritures cumulent 8,23 Gio, pour un maximum de 27,98 Mio par fichier. Il s’agit du volume logique des remplacements sur un disque en mémoire, hors journal commun de publication, et non de l’espace occupé simultanément. Traiter ce coût séparément.

**Validation.** [Concurrence, sources absentes et reprise](../../test/gitlab/renommagesAnon.test.ts), [séparation du miroir](../../test/bilanMiroir.test.ts) et [réponses HTTP simulées sur deux pages](../../test/gitlab/lecture.test.ts). Les inventaires de reprise restent directs. La [qualification réelle à 130 membres](../../test/gitlab/qualificationRenommageAnon.test.ts) est instrumentée mais non exécutée : `~/TestGitlabLocal/qualification.env` absent sur ce poste. [Configuration du banc](../../docs/dev/distant/gitlab.md#charger-le-banc-de-qualification-local).
