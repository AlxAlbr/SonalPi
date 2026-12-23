# Réduire les lectures inutiles, opération par opération

**Statut : en cours.** Sur WebDAV, les huit corrections de locuteurs depuis le corpus, deux corrections depuis une session et cinq gestes de pseudonymisation partagent la vérification des versions publiées. Les contrôles propres à chaque geste restent distincts.

**GitLab en cours**, après les gestes Nextcloud et l’enchaînement thématiques → correspondances. Le renommage d’un pseudonyme exploite les versions du dépôt pendant les deux contrôles. Prochaines étapes : vérifier sur le banc GitLab réel, distinguer le coût du journal de celui du réseau, puis mesurer les dissociations, suppressions et retraits de variante avant toute extension. Les lectures parallèles et les essais collectifs suivront selon le [plan de dimensionnement](plan-dimensionnement-corpus.md).

## 1. Quel plan mettre à jour ?

- **Ici :** quels gestes restent à examiner, quelles lectures sont nécessaires, que peut-on partager et quelles décisions métier restent ouvertes ? Mettre à jour le tableau ci-dessous à chaque geste traité.
- **[Dimensionnement du corpus](plan-dimensionnement-corpus.md) :** combien de temps, de requêtes, de mémoire et d’espace disque ? Y conserver les mesures avant/après, les plafonds, les journaux de reprise, les grandes publications GitLab, la tenue des réservations et les essais à 5, 25 puis 40 postes. Lier le résultat depuis ce plan, sans recopier les chiffres.

**Principe :** examiner 200 entretiens ne signifie ni télécharger 200 textes ni réserver 200 fichiers. Inversement, changer uniquement le nom d’un thème ne justifie pas d’ajouter un inventaire de 200 entretiens.

## 2. Tableau de suivi

Chaque ligne concerne **la préparation d’une écriture**, pas seulement son aperçu. `À voir` = parcours à auditer ; `Mesuré` = point de départ disponible ; `Validé` = périmètre indiqué testé ; `Sans objet` = geste indisponible. Une conclusion « conserver tel quel » est valable avec sa justification. Séparer les gestes d’une ligne dès que leurs résultats divergent.

| Geste | WebDAV / Nextcloud | GitLab | Local | Point à vérifier |
|---|---|---|---|---|
| Locuteurs : renommer depuis le corpus | [Validé pour 3/200](plan-dimensionnement-corpus.md#9-renommage-webdav--distinguer-le-coût-du-contrôle-et-les-règles-de-confirmation) ; 150/200 à remesurer | Mesuré en simulation ; grand lot bloqué | Mesuré en local | Détecter toute participation ajoutée ou retirée. |
| Regrouper des identités | [Mesuré sur 3 et 150/200 en simulation](plan-dimensionnement-corpus.md#13-retrait-didentités-webdav) ; reprise réelle A/B | À voir | À voir | Références hors sélection, refus et cas. Le contrôle avant retrait coûte plus de lectures sur grand lot. |
| Supprimer une identité vide | [Mesuré sur 120 et 200 en simulation](plan-dimensionnement-corpus.md#13-retrait-didentités-webdav) ; suppression réelle A/B | À voir | À voir | Aucune cible à réserver ; vérifier tous les usages, même en reprise. |
| Dissocier, individualiser des participations | [Mesuré sur 3 et 150/200 en simulation](plan-dimensionnement-corpus.md#14-création-didentités-webdav) ; reprise réelle A/B | À voir | À voir | Distinguer sélection et cibles des refus réciproques. Individualisation conservée pour compatibilité, hors interface corpus. |
| Écarter ou rétablir un rapprochement, reprendre des informations | [Mesuré en simulation](plan-dimensionnement-corpus.md#15-détails-des-locuteurs-webdav) ; essais fonctionnels réels A/B réussis | À voir | À voir | Réexaminer les refus des deux groupes ; ne pas réserver la source d’une copie. |
| Création et nom local depuis un entretien ouvert | [Déjà ciblés, inchangés](plan-dimensionnement-corpus.md#16-locuteurs-en-session-webdav) | À voir | À voir | Les propositions sont locales. Ne pas solliciter les autres entretiens. |
| Rapprochement et renommage global depuis un entretien ouvert | [Mesurés en simulation](plan-dimensionnement-corpus.md#16-locuteurs-en-session-webdav) ; essais fonctionnels A/B réussis | À voir | À voir | Relire la base de session, conserver son droit et contrôler les références avant de supprimer une identité. |
| Pseudonymisation : renommer un pseudonyme | [Validé pour 3/200, 150/200 simulé](plan-dimensionnement-corpus.md#10-renommage-de-pseudonyme) | [Lectures optimisées en simulation, rare et fréquent](plan-dimensionnement-corpus.md#22-renommage-de-pseudonyme-gitlab) ; serveur réel à vérifier | À voir | Exceptions, décisions, nouvelles occurrences et règle finale. |
| Dissocier ou supprimer une règle | [Validé pour 3/200, 150/200 simulé](plan-dimensionnement-corpus.md#11-dissociation-suppression-et-retrait-de-variante-webdav) | À voir | À voir | Ne pas déduire une absence de référence d’un inventaire incomplet. |
| Retirer une variante | [Validé pour 3/200, 150/200 simulé](plan-dimensionnement-corpus.md#11-dissociation-suppression-et-retrait-de-variante-webdav) | À voir | À voir | Préserver les états et les choix indépendants. |
| Ajouter une variante ou un alias | [Catalogue seul, conserver tel quel](plan-dimensionnement-corpus.md#12-catalogue-et-retrait-dalias-webdav) | À voir | À voir | Aucun texte d’entretien nécessaire. |
| Retirer un alias | [Mesuré pour 3/120 et 3/200](plan-dimensionnement-corpus.md#12-catalogue-et-retrait-dalias-webdav) | À voir | À voir | Conserver les sources du recalcul et contrôler les usages avant le retrait, même en reprise. |
| Thématiques : renommer ou recolorer | [Catalogue seul, conserver tel quel](plan-dimensionnement-corpus.md#17-nom-et-couleur-des-thèmes-webdav) | À voir | À voir | Une seule publication du catalogue, même pour une couleur appliquée en lot. |
| Transférer ou diviser en conservant la source | [Mesures par phase](plan-dimensionnement-corpus.md#18-transfert-et-division-de-thèmes-webdav) | À voir | À voir | À la reprise, relire tous les membres puis contrôler les versions au nouveau choix. Ne pas recopier toute la répartition à chaque envoi. L’aperçu à froid domine sur A/B. |
| Fusionner, transférer ou diviser avec retrait de la source | Sans objet | À voir | À voir | Contrôle final de tous les membres ; maintenir l’indisponibilité sur WebDAV. |
| Correspondances : importer une sélection | [Journal allégé](plan-dimensionnement-corpus.md#19-import-de-correspondances-webdav) et [réseau mesuré en simulation et sur A/B](plan-dimensionnement-corpus.md#20-communications-réseau-de-limport-webdav) | À voir | À voir | Ne jamais étendre la sélection. Distinguer les limites de l’inventaire et des cibles. |

**Déjà disponible pour les aperçus :** [cache WebDAV](../../src/main/distant/bilanAnonWebDAV.ts), [cache GitLab](../../src/main/gitlab/bilanGitLab.ts), [vérification du miroir à froid](plan-dimensionnement-corpus.md#7-réutiliser-le-miroir-local-dès-le-premier-aperçu). Un aperçu rapide ne prouve rien sur le coût de la publication.

## 3. Marche à suivre pour chaque ligne

1. **Tracer les lectures.** Suivre le geste de l’interface au fournisseur. Pour chaque phase, noter les fichiers consultés, les droits détenus, les données utilisées pour décider et les fichiers réellement modifiés. Repérer les chemins communs à plusieurs gestes.
2. **Mesurer avant de modifier.** Reprendre les [parcours et compteurs](plan-dimensionnement-corpus.md#4-parcours-de-référence-et-mesures). Comparer petite et grande sélection quand le geste le permet. Distinguer version consultée, contenu téléchargé et lecture disque.
3. **Justifier chaque lecture.** Peut-on l’éviter, vérifier une version publiée ou faut-il relire les octets ? Si l’essentiel du coût vient des écritures ou des réservations, le signaler dans le plan de dimensionnement plutôt que de généraliser un cache inutile.
4. **Modifier un seul parcours à la fois.** Ne partager un mécanisme qu’après avoir identifié les mêmes garanties dans deux parcours. Garder les règles de sélection, de consentement, de publication et de reprise propres à chaque geste.
5. **Comparer et conclure.** Rejouer les mêmes données, contrôler indépendamment les résultats, mettre à jour la documentation du fournisseur et remplacer « À voir » par la conclusion avec un lien vers les preuves. Préciser ce qui reste simulé ou non testé.

### Fiche courte à ajouter pour chaque parcours étudié

- **Geste, fournisseur, point d’entrée :** …
- **Aperçu → confirmation → écriture → contrôle final → aperçu suivant → reprise :** lectures indispensables ou évitables à chaque phase.
- **Si un autre poste intervient :** ce qui impose de relire, de recalculer ou de demander une nouvelle confirmation.
- **Conclusion :** modifier / conserver / arbitrage requis. Liens vers tests, mesures et prochaine action.

## 4. Travaux communs et ordre proposé

- [x] Établir le premier cas : [renommage WebDAV depuis le corpus](../../src/main/distant/correctionsLocuteursWebDAV.ts), [tests de concurrence](../../test/correctionsLocuteursWebDAV.test.ts) et [mesures réelles](plan-dimensionnement-corpus.md#nouvelle-mesure-réelle--3-sur-200).
- [x] Comparer `lireInventaire()` et `appliquer()` du [renommage de pseudonyme WebDAV](../../src/main/distant/renommagesAnonWebDAV.ts) au cas précédent. [Mesures avant/après et point de départ GitLab](plan-dimensionnement-corpus.md#10-renommage-de-pseudonyme).
- [x] Partager [la vérification des versions publiées](../../src/main/distant/bilanAnonWebDAV.ts) entre les deux renommages. Ne pas imposer deux inventaires à tous les gestes ni construire un moteur de publication universel.
- [x] Nextcloud : comparer dissociation, suppression et retrait de variante. [Lecteur d’inventaire commun](../../src/main/distant/inventaireAnonWebDAV.ts), [tests de concurrence](../../test/webdav/inventairesAnon.test.ts) et [mesures ciblées](plan-dimensionnement-corpus.md#11-dissociation-suppression-et-retrait-de-variante-webdav).
- [x] Nextcloud : conserver l’ajout de variante et d’alias tel quel ; partager les contrôles du retrait d’alias. [Mesures](plan-dimensionnement-corpus.md#12-catalogue-et-retrait-dalias-webdav) et [tests](../../test/correctionsLocuteursWebDAV.test.ts).
- [x] Séparer les copies consenties et la progression du [renommage fréquent](plan-dimensionnement-corpus.md#journal-du-renommage-webdav). Préserver les anciens suivis et les envois incertains.
- [x] Dissociation, suppression et retrait de variante : [mesures des grands retraits](plan-dimensionnement-corpus.md#journaux-des-trois-retraits-sur-150-entretiens). [Persistance commune avec le renommage](../../src/main/distant/journalAvecPlanWebDAV.ts), validations métier distinctes et [tests de migration et de panne](../../test/webdav/inventairesAnon.test.ts). La durée des réservations sur grand lot réel reste à mesurer.
- [x] Nextcloud : regroupements et suppression d’une identité vide. [Mesures](plan-dimensionnement-corpus.md#13-retrait-didentités-webdav) et [tests de concurrence et de reprise](../../test/correctionsLocuteursWebDAV.test.ts).
- [x] Nextcloud : dissociation et individualisation, avec [contrôle des cibles et des identifiants](plan-dimensionnement-corpus.md#14-création-didentités-webdav) et [reprise après réponse perdue](../../test/webdav/correctionsLocuteurs-nextcloud.test.ts).
- [x] WebDAV : distinctions et reprise d’informations, [concurrence et reprise simulées](../../test/correctionsLocuteursWebDAV.test.ts).
- [x] Nextcloud A/B : [réponse perdue sur une distinction et copie depuis une source réservée par un tiers](../../test/webdav/correctionsLocuteurs-nextcloud.test.ts).
- [x] WebDAV : [mesurer les quatre corrections en session](../../test/dimensionnement/locuteursSession.test.ts) et [protéger les saisies, la concurrence et les reprises](../../test/webdav/locuteursSession.test.ts).
- [x] WebDAV : [nom et couleur des thèmes](plan-dimensionnement-corpus.md#17-nom-et-couleur-des-thèmes-webdav), sans lecture ni écriture des entretiens.
- [x] Nextcloud : [transfert et division avec source conservée](plan-dimensionnement-corpus.md#18-transfert-et-division-de-thèmes-webdav). [Reprise, versions et protections](../../test/operationsThemesWebDAV.test.ts). Les gestes avec retrait de la source restent indisponibles.
- [x] Import de correspondances : [mesurer sélection, journal et reprise en simulation](plan-dimensionnement-corpus.md#19-import-de-correspondances-webdav).
- [x] WebDAV : [séparer les copies du suivi de l’import](../../src/main/distant/journalCorrespondancesWebDAV.ts), garder les plafonds et la reprise explicite. [Compatibilité et pannes](../../test/webdav/correspondances.test.ts).
- [x] WebDAV : [contrôles réseau de l’import](plan-dimensionnement-corpus.md#20-communications-réseau-de-limport-webdav). Garder la lecture directe de chaque cible et du catalogue, le contrôle du reste de la sélection, la relecture complète en reprise et à la clôture. Les grandes sélections sur serveur réel restent à mesurer.
- [x] [Renommage GitLab](../../src/main/gitlab/renommagesAnon.ts) : [mesurer les deux inventaires et le bilan suivant](plan-dimensionnement-corpus.md#22-renommage-de-pseudonyme-gitlab). Le [lecteur partagé](../../src/main/gitlab/correspondances.ts) contrôle les textes en mémoire à chaque commit courant. Les lectures sous bail, les gardes des commits et les reprises restent directes.
- [ ] [Qualification GitLab réelle](../../test/gitlab/qualificationRenommageAnon.test.ts) : vérifier les deux consultations de l’arbre et les seuls téléchargements ciblés, puis mesurer la latence. Traiter le coût du [journal de renommage](../../src/main/gitlab/journalRenommageAnon.ts) séparément, sans changer l’accord ni le traitement des envois incertains.
- [ ] **Après publication :** le bilan suivant est mesuré pour le transfert thématique et l’import WebDAV, ainsi que le renommage de pseudonyme GitLab. Poursuivre pour les autres gestes. Étudier l’actualisation du cache par les seuls contenus confirmés, sans retenir un candidat incertain. Vérifier les changements de version à la libération d’un verrou et les modifications ultérieures d’un autre poste.
- [x] **Locuteurs → pseudonymisation :** sur les deux fournisseurs simulés, le second aperçu réutilise les textes publiés sans nouveau téléchargement d’entretien. Le [test à 120 et 200 membres](../../test/dimensionnement/mesures.test.ts) vérifie aussi le contenu après changement distant et saisie locale.
- [x] **Thématiques → correspondances WebDAV :** [même corpus puis changement de compte](plan-dimensionnement-corpus.md#21-enchaînement-thématiques-et-correspondances-webdav). Conserver le fonctionnement actuel : seuls les textes modifiés sont retéléchargés dans le scénario mesuré. Les choix et le brouillon ne passent pas au second compte. [Refus de lecture après aperçu](../../test/webdav/correspondances-contexte.test.ts).
- [ ] **Reprises :** auditer séparément les lectures de vérification et de reprise. Conserver les lectures fraîches tant qu’une garantie équivalente n’est pas démontrée. Aucune reprise ne doit dépendre de la présence du cache.

### Ce qui est commun aux quinze gestes WebDAV qui vérifient les versions publiées

- **Même contrôle technique :** `verifierVersionsPublieesWebDAV()` vérifie la version et le droit de lecture des textes publiés en mémoire. Aucun brouillon local, aucune autorisation d’écrire. Une consultation de dossier ne suffit pas à garantir que rien ne change pendant les lectures.
- **Locuteurs :** comparer l’inventaire confirmé, réserver les cibles et les relire sous leur droit. Contrôler les non-cibles après la réservation. Une participation nouvelle interdit de poursuivre sur l’ancien accord. Avant un retrait d’identité, vérifier également les rapprochements refusés et les cas. En reprise, relire tous les membres avant le retrait, sans republier les acquis.
- **Pseudonyme :** la définition est publiée avant les entretiens. L’inventaire avant définition et le contrôle final réutilisent uniquement les non-cibles, en revérifiant leurs versions après les lectures des cibles. Renouveler la réservation avant chaque téléchargement et aux étapes de contrôle, pas pour chaque texte déjà en mémoire. Un nouvel usage bloque avant publication ou reste à confirmer dans un lot partiel après publication. La reprise relit toutes les sources. [Tests ciblés](../../test/webdav/renommagesAnon.test.ts).
- **Dissociation, suppression et retrait de variante :** même lecteur d’inventaire que le renommage de pseudonyme, mais première publication d’une barrière, pas de retrait anticipé. Garder la définition et la barrière si le contrôle final reste incomplet ou révèle un usage. À la reprise, relire tous les membres et ne publier que le travail restant après nouvel accord. Ne pas harmoniser les réservations : le retrait de variante vérifie la provenance et l’échéance de chaque droit.
- **Retrait d’alias :** aperçu par les correspondances, publication par les corrections de locuteurs. La commande compare l’empreinte de tous les membres, pas seulement les décisions liées. Après publication des entretiens, contrôle complet avant de retirer l’alias du catalogue. Un usage apparu pendant une interruption suspend le retrait et n’étend jamais le consentement.
- **À ne pas généraliser sans mesure :** le nombre de lectures par cible, la chronologie des réservations et le contenu du journal. Le retrait d’alias nécessite encore les sources complètes pour reconstruire son plan.

## 5. Conditions pour valider un changement

- **WebDAV :** droits et version forte non ambiguë, taille cohérente, précaution pour deux écritures dans la même seconde. Si la preuve manque, télécharger ; si la lecture nécessaire échoue, ne pas publier. Ne pas confondre inventaire du dossier et instantané atomique.
- **GitLab :** raisonner sur un commit précis, vérifier les identifiants de contenu et conserver les gardes à la publication. Le cache ne résout pas la limite du corps de requête ou du nombre d’actions.
- **Local :** mesurer les lectures disque, copies en mémoire et transactions. Ne pas ajouter de vérifications réseau. Ne jamais écraser une saisie locale non publiée lors d’un aperçu distant.
- **Concurrence :** tester une nouvelle cible, une cible disparue, un changement sans rapport, une modification pendant les réservations, un droit perdu et un fichier inaccessible. Contrôler aussi les non-cibles, le miroir et la restitution des droits.
- **Interruption :** refus certain, réponse perdue après acceptation, requête retardée, redémarrage sans cache. Pas de rejeu d’une réussite confirmée ni d’écrasement d’une modification tierce.

## 6. Décisions à ne pas prendre implicitement

- [ ] **Validité d’une confirmation.** Aujourd’hui, pour le renommage d’un locuteur, une note ou un pseudonyme tiers peut invalider l’accord. Décider si l’identité, son nom et les participations concernées suffiraient. Documenter les données déterminantes pour chaque autre commande avant de proposer un changement. En attendant, conserver les comparaisons actuelles.
- **Visibilité partielle sur GitLab.** L’arbitrage sur les grandes publications reste dans le [plan de dimensionnement](plan-dimensionnement-corpus.md#étape-4--traiter-les-grosses-publications-gitlab-sans-perdre-leurs-garanties). Ne pas découper silencieusement une opération actuellement atomique.

**Références métier :** [locuteurs](../../docs/dev/traiter/locuteurs/fournisseurs.md), [pseudonymisation et correspondances](../../docs/dev/traiter/pseudonymisation/fournisseurs.md), [thématiques](../../docs/dev/traiter/thematiques/fournisseurs.md).
