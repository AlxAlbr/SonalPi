# Plan — une séance avec 30 étudiants sur Nextcloud

**Objectif :** permettre à 30 étudiants de travailler chacun sur un entretien différent, puis de revenir ensemble au corpus, sans multiplier les refus de publication ni faire intervenir l’enseignant pour les opérations ordinaires.

**Périmètre :** la priorité 1 concerne tous les corpus SonalPi sans préférence de portée enregistrée (local, Nextcloud et GitLab). Les priorités 2 à 7 concernent Nextcloud coopératif et natif (`files_lock`), un compte par personne. Référence : `1ae8ed86`. La concurrence sur GitLab est traitée [séparément](plan-gitlab-travail-collectif-et-limites.md).

**Point de reprise :** après le chantier A, deux gains du chantier B sont retenus : éviter les lectures des réservations rendues et regrouper les inventaires audio. L’attente sur les créations reste expérimentale. Vérifier les délais perçus sur l’hébergement visé et le parcours complet de création d’un thème avant d’aller plus loin. Les droits de reprise restent une décision distincte.

Ce plan prolonge le [travail sur les quatre familles de modifications](plan-publications-collectives.md#quatre-familles-de-modifications-à-distinguer) et la [reprise des réservations](plan-reprise-reservations-webdav.md). Il cible les situations fréquentes en séance, pas toutes les combinaisons de pannes possibles.

## Ordre de travail

| Chantier | Périmètre | Décision |
|---|---|---|
| **A — Simplifications immédiates** | 1 à 4 : pseudonymisation, suppression des présences et actualisation au premier plan | Implémenté sans seconde minuterie ni nouveau cache. |
| **B — Mesures et optimisations conditionnelles** | Début et fin de séance, charge périodique, 5 : créations simultanées | Mesurer systématiquement. Ne développer que les réponses à une gêne observée. |
| **C — Passage de relais** | 6 et 7 : édition interrompue ou encore active | Étudier séparément les droits et les garanties avant toute extension. |

## Ce que montre la première exploration

- [x] Simuler 30 comptes sur 30 entretiens synthétiques différents, hors médias, avec le moteur de SonalPi dans les deux modes Nextcloud.
- [x] Distinguer une décision locale, un premier lien à une règle commune existante et une commande qui modifie le catalogue.
- [x] Isoler le coût des présences et essayer une attente après refus certain, sans modifier l’application.

**Conditions :** sondes temporaires, serveur WebDAV en mémoire, six requêtes traitées en parallèle, 15 ms de délai et 16 Mio/s par transfert dans le simulateur. Les durées portent sur une vague de 30 postes, pas sur un poste isolé. Ce ne sont ni des mesures sur 30 ordinateurs physiques, ni une garantie de capacité pour un hébergement universitaire.

| Situation | Coopératif | Natif |
|---|---:|---:|
| Première ouverture collective | 30/30 en 6,4 s | 30/30 en 5,3 s |
| Ouverture en édition, puis renouvellement | 30/30 à chaque étape | 30/30 à chaque étape |
| Publication de décisions locales | 30/30 en 0,67 s | 30/30 en 0,55 s |
| Premier rattachement à la même règle existante | 30/30 en 0,88 s | 30/30 en 0,80 s |
| Modification de note | 30/30 en 0,64 s | 30/30 en 0,58 s |
| 30 créations de règles distinctes réparties sur 3 s | 15/30 | 15/30 |
| 30 créations réparties sur 1 min | 28/30 | 28/30 |
| Retour collectif après modification des 30 entretiens | 30/30 en 9,8 s | 30/30 en 7,5 s |
| Actualisation suivante sans changement | 990 requêtes en 4,4 s | 990 requêtes en 4,4 s |

**Témoins complémentaires en coopératif :** 13 refus sur 30 appels rapprochés à la commande de création pour une règle déjà identique. Pour 30 créations distinctes en 3 s, une seule nouvelle tentative décalée après refus certain a porté les succès de 15 à 24, mais augmenté les requêtes de 131 à 202. Sans lecture des présences, l’actualisation stable est passée de 990 à 90 requêtes et de 4,33 à 2,04 s. Ce témoin isole le coût des présences, sans supprimer les contrôles des verrous.

## Chantier A — Simplifications immédiates

### 1. Pseudonymiser par défaut dans l’entretien

**Décision :** en local, sur Nextcloud et sur GitLab, utiliser **« Pseudonymiser dans cet entretien uniquement »** pour les nouveaux corpus et les corpus existants sans préférence enregistrée. Une préférence explicite « Corpus » ou « Entretien » reste prioritaire. Le réglage reste modifiable dans **Corpus → Pseudonymisation → Paramètres**.

- [x] Passer `prioriteValidation` à `'entretien'` dans [`paramsAnonDefaut()`](../../src/shared/format.ts) et vérifier que la création et la lecture utilisent ce même défaut. Ne pas distinguer les corpus selon leur ancienneté : ni migration, ni nouvelle version du format, ni réécriture à l’ouverture pour enregistrer ce défaut.
- [x] Vérifier dans les trois modes les nouveaux corpus et les corpus existants, avec et sans préférence explicite. Sans préférence, Entrée valide un nouveau pseudonyme dans l’entretien et Maj+Entrée permet de le partager. Conserver le fonctionnement de ✓ et du curseur, ainsi que les règles et décisions déjà enregistrées.

### 2. Rattacher une définition locale à une règle commune compatible

**Décision :** lorsque l’auteur choisit explicitement la portée Corpus, ne pas demander de confirmation supplémentaire si la règle commune propose déjà tous les pseudonymes locaux et que le rattachement est sans ambiguïté. La règle peut proposer d’autres variantes, quel que soit leur ordre.

**Exemple :** l’entretien utilise « Valmont → Montfleury » et le corpus propose « Valmont → Belleville / Montfleury ». Les passages déjà pseudonymisés gardent Montfleury. Belleville devient disponible sans être appliqué automatiquement. Les exceptions et leurs choix mémorisés restent inchangés. Aucun autre entretien n’est modifié.

- [x] Vérifier l’identité de la règle, les alias et l’éventuelle catégorie. Si un pseudonyme local manque dans la règle commune ou si le rapprochement est ambigu, conserver le dialogue de choix plutôt que de remplacer ou d’abandonner une variante.
- [x] Si rien ne doit changer dans la définition commune, rattacher les décisions de l’entretien sans lancer une écriture du catalogue. Conserver la commande protégée pour une création ou une modification réelle.
- [x] Maintenir la comparaison de toute la révision, l’annonce des nouveaux liens, la relecture des définitions et les protections contre un retrait concurrent. Ne pas se fier au seul miroir local.

**Validation :** 30/30 publications dans les deux modes simulés, avec puis sans variante supplémentaire en tête. Après réouverture, les passages et exceptions gardent leurs choix. Le [scénario Electron](../../e2e/multi-utilisateur.e2e.ts) passe sur les deux Nextcloud réels pendant qu’un autre compte tient la réservation du catalogue pour une publication ordinaire : aucune confirmation supplémentaire, catalogue inchangé et Montfleury conservé. Règle disparue ou modifiée depuis la lecture du miroir : refus sans recréation. Une catégorie locale différente ou un alias non couvert demande une vérification ; une variante active manquante conserve le dialogue de choix.

Points d’entrée : [promotion](../../src/renderer/composables/entretien/useAnonymisationEntretien.ts), [transactions](../../src/main/distant/transactions.ts), [annonces de publication](../../src/main/distant/usagesReglesWebDAV.ts).

### 3. Afficher les verrous d’édition, pas les consultations

**Décision :** sur Nextcloud, afficher uniquement qui a réservé l’entretien pour le modifier (🔒). Une consultation en lecture seule n’a pas à être signalée (👁). Le verrou indique un droit d’édition, pas une frappe en cours.

- [x] Retirer les badges de consultation des cartes, du tableau des données et des écrans de modification collective. Conserver le cadenas, le nom du détenteur et les indications de réservation périmée ou invérifiable.
- [x] Arrêter de publier, renouveler et lire les présences de consultation. Ignorer les anciens fichiers de `presence/` sans les effacer ni les intégrer aux données du corpus. Préserver les autres fournisseurs.
- [x] Conserver le renouvellement des verrous, les contrôles à l’ouverture et à la publication, la restitution à la fermeture et la protection des saisies locales. L’absence de cadenas à l’écran ne suffit jamais à autoriser l’écriture.
- [x] Sur deux postes, vérifier que l’ouverture en édition fait apparaître le cadenas chez l’autre utilisateur après actualisation, que la lecture seule n’ajoute aucun badge et que la fermeture de l’édition libère l’entretien même si un lecteur le garde ouvert.
- [x] Rejouer plusieurs cycles à 30 postes avec [le simulateur collectif](../../test/dimensionnement/serveurCollectif.ts), en distinguant consultation, édition et retour au corpus.

**Validation :** aucune requête de consultation ou de publication de présence, y compris si d’anciens fichiers subsistent. Vérifier la disparition des 870 lectures de présence observées sur 990 requêtes par actualisation collective stable, sans retarder l’affichage des changements de verrou.

Points d’entrée : [contexte Nextcloud](../../src/main/distant/contexte.ts), [observation des réservations](../../src/main/distant/observationVerrousWebDAV.ts), [actualisation](../../src/renderer/composables/corpus/useDistantCorpus.ts).

### 4. Suspendre l’actualisation générale en arrière-plan

**Décision :** conserver [l’actualisation existante](../../src/renderer/composables/corpus/useDistantCorpus.ts) pour les données et les cadenas. Ne pas créer de seconde minuterie ni de cache supplémentaire. SonalPi demande ou rend le verrou sans attendre la minuterie ; les autres postes voient le changement à leur prochaine actualisation.

| Situation | Comportement |
|---|---|
| Vue Corpus au premier plan | Conserver l’actualisation chaque minute. Éviter de la relancer si une actualisation vient de réussir. |
| SonalPi en arrière-plan | Ne pas déclencher d’actualisation générale périodique. Laisser finir les opérations engagées. |
| Retour au premier plan dans la vue Corpus | Actualiser si la dernière synchronisation réussie remonte à plus d’une minute ou si aucune n’est connue. |
| Retour d’un entretien au corpus | Actualiser immédiatement, même si la dernière synchronisation est récente. |
| Clic sur Actualiser | Conserver la demande manuelle sans délai de fraîcheur. |
| Entretien en édition | Conserver le fonctionnement actuel, y compris en arrière-plan : renouvellement chaque minute et publication des modifications toutes les cinq minutes. |

- [x] Appliquer les conditions de visibilité et de fraîcheur aux seuls déclenchements automatiques concernés. Éviter les doublons entre minuterie et retour au premier plan. Respecter les protections des opérations en cours.
- [x] Vérifier une absence courte ou longue et les événements rapprochés avec une [horloge simulée](../../test/distantRenderer.test.ts). Vérifier sur deux profils la conservation du brouillon après une [veille simulée sur le serveur coopératif réel](../../test/webdav/mesureEdition-nextcloud.test.ts). Vérifier la publication avant restitution dans Electron avec un lecteur toujours présent.
- [ ] Compléter en situation de cours par une mise en arrière-plan et une veille réelles sur deux ordinateurs. La durée d’expiration native dépend de l’hébergement.

## Chantier B — Mesures et optimisations conditionnelles

### Mesurer avant de décider

**[Mesures reproductibles](../reflexion/plan-dimensionnement-corpus.md#39-classe-de-30-sur-nextcloud-après-suppression-du-suivi-des-consultations)** : 30/30 partages réussis dans chacune des quatre simulations, sans réservation du catalogue. Douze cycles stables à 90 requêtes au lieu de 990 (−91 %). Les 30 copies convergent. La réouverture coopérative et le retour groupé restent à observer en cours avant de conclure sur leur coût réel.

- [x] Après le chantier A, rejouer les scénarios de partage à 30 postes dans les deux modes. Distinguer première ouverture, réouverture avec copie à jour, retour après 30 publications et plusieurs cycles sans changement. Comparer les résultats aux [mesures initiales](#ce-que-montre-la-première-exploration).
- [x] [Comparer les lectures évitables](../reflexion/plan-dimensionnement-corpus.md#40-classe-de-30-réservations-rendues-audios-et-créations). En coopératif après restitution, réouverture et recherche des reprises : 240 requêtes au lieu de 2 040. Pour 30 audios à jour dans un dossier, tirage seul : 90 au lieu de 960. Ces mesures portent sur des périmètres différents. Ni seconde minuterie ni conservation de la liste des médias entre deux tirages.
- [x] Télécharger les enregistrements Nextcloud à la demande : à l’ouverture d’un entretien sans copie, proposer de continuer sans, de télécharger cet enregistrement ou tous les fichiers manquants. Afficher la taille mémorisée dans l’entretien sans appel au serveur. Réserver le bilan complet (fichiers distincts, disponibilités et volume actuel) au choix collectif et attendre la confirmation. [Tests de la fenêtre](../../test/telechargementAudiosRenderer.test.ts), [tests du service](../../test/webdav/audiosNextcloud.test.ts) et [parcours sur deux postes Electron](../../e2e/audio-distant.e2e.ts).
- [ ] Mesurer le temps avant la première action possible, la synchronisation complète, la disparition d’un cadenas et l’apparition d’une modification publiée par un collègue. Vérifier que les 30 postes retrouvent les mêmes données. Confirmer sur 120 entretiens si la taille du corpus semble déterminante.
- [ ] Consigner les gênes restantes en situation de cours. Si les délais, la charge et les refus sont acceptables, garder le fonctionnement du chantier A. Sinon, tester une seule modification à la fois et comparer à ce nouveau témoin.

### Optimisations conditionnées aux résultats des mesures

| Gêne constatée après le chantier A | Piste à tester, uniquement si nécessaire |
|---|---|
| Actualisations trop coûteuses sans modification | Espacer l’actualisation générale, par exemple à cinq minutes. Mesurer aussi le retard d’affichage des cadenas. |
| Besoin de voir les cadenas plus vite que les données | Étudier une surveillance légère des verrous. Ne pas avancer la date de synchronisation des données après un simple contrôle des verrous. |
| Pics de charge aux échéances communes | Décaler légèrement les appels périodiques entre postes, sans retarder les actions explicites ni compromettre le renouvellement des droits. |
| Attente gênante à l’ouverture ou au retour collectif | Identifier d’abord l’étape bloquante. N’envisager l’affichage progressif de la copie locale que si le gain le justifie, avec une indication claire des données en cours d’actualisation. |

Dans tous les cas, conserver les contrôles de fraîcheur avant une édition ou une opération collective. Ne jamais présenter un bilan incomplet comme définitif.

### 5. Absorber les collisions brèves sur les définitions

**Essai sur les thèmes, non intégré.** Les simplifications réduisent certaines sollicitations, pas les collisions entre créations véritables. Une attente après refus certain évite quatre refus sur quatre dans une minute avec quatre paires rapprochées, mais seulement quatre sur douze dans une rafale de trois secondes. Deux autres répartitions sur une minute ont réussi sans attente. L’interface crée d’abord « Nouveau thème » puis le renomme : deux intitulés provisoires identiques ne justifient pas de fusion. Vérifier la création **et** le renommage, y compris si deux étudiants envisagent le même thème. Ne pas généraliser l’attente aux autres commandes.

- [ ] Rejouer les créations groupées sur 3 s et réparties sur 1 min, avec plusieurs répartitions des départs. Commencer par les règles, puis vérifier séparément thèmes, catégories de notes, modalités et variantes.
- [ ] Essayer une attente courte, bornée et décalée entre postes, exclusivement après un refus certain de réservation **avant toute modification**. Relire le catalogue et vérifier l’intention avant de poursuivre.
- [ ] Si un collègue a déjà créé une définition, la réutiliser seulement si elle convient ; sinon demander une décision. Ne jamais rejouer un envoi incertain ni attendre des deux côtés lorsqu’un entretien est déjà réservé.
- [ ] Mesurer les réussites sans second clic, les requêtes supplémentaires, le délai du dernier poste et les refus restants. Vérifier que les publications indépendantes continuent pendant l’attente.

**Validation :** retenir une attente seulement si le bénéfice dépasse le coût mesuré. Aucun doublon, aucune perte de saisie ; en cas de refus durable, expliquer comment poursuivre. Voir [les règles d’attente déjà étudiées](plan-publications-collectives.md#4-quand-le-corpus-est-nécessaire--attendre-plutôt-que-refuser-immédiatement).

## Chantier C — Passage de relais entre utilisateurs

**Décision distincte :** ne pas élargir les droits de reprise dans les chantiers A et B. Une édition interrompue et une édition active ne demandent pas la même réponse.

### 6. Reprendre une édition interrompue : décision à prendre

**Sept minutes sans communication ne sont pas sept minutes sans frappe.** Une édition coopérative est renouvelée chaque minute, même pendant la lecture. La reprise n’est actuellement proposée qu’au même compte sur un autre ordinateur, strictement après cinq minutes sans renouvellement et deux minutes de marge. En natif, Nextcloud fixe l’expiration : le banc A annonçait 60 heures. Ce n’est ni une valeur universelle ni une autorisation de forcer la libération.

- [ ] Choisir la politique : auteur seul, auteur ou responsable du corpus, ou tout éditeur autorisé. Préférence à discuter pour la classe : **auteur ou responsable**, avec confirmation. Conserver le comportement actuel par défaut en attendant la décision.
- [ ] Distinguer un rôle fonctionnel dans SonalPi d’un droit garanti par le serveur. Le champ `roles` du catalogue ne suffit pas à garantir l’autorité d’un responsable si tous peuvent modifier ce fichier. Définir qui désigne et révoque les responsables, et comment leur identité et leurs droits sont vérifiés.
- [ ] En coopératif, vérifier qu’un autre compte autorisé peut reprendre la dernière version publiée en invalidant les anciens envois. En natif, étudier les possibilités prises en charge par le serveur ; à défaut, maintenir la lecture seule et expliquer la marche à suivre.
- [ ] Afficher le détenteur, la dernière communication connue et la conséquence concrète : « Vous repartirez de la dernière version en ligne. Les modifications non publiées restent sur l’autre ordinateur. » Proposer Annuler et Reprendre l’édition.
- [ ] Limiter cette reprise aux éditions ordinaires reconnues. Exclure les commandes de catalogue, les lots en cours et les situations dont l’issue ne peut pas être vérifiée.

**Validation :** simuler un portable mis en veille, le retour de l’étudiant avec des modifications locales et deux demandes de reprise concurrentes. Vérifier sur les deux bancs qu’un seul auteur peut publier, qu’aucun ancien envoi ne peut écraser la nouvelle version et que l’ancien poste ne peut pas libérer le droit du nouveau. À défaut de preuve, ne pas étendre le droit.

Référence : [garanties et limites de la reprise actuelle](plan-reprise-reservations-webdav.md).

### 7. Demander la restitution d’une édition active

**Cas :** un étudiant a laissé SonalPi ouvert, ou l’enseignant souhaite reprendre la main pendant une écoute. La réservation est encore renouvelée : le délai de sept minutes ne s’applique pas.

- [ ] Étudier une demande adressée au détenteur, avec le nom du demandeur et trois choix : « Publier et libérer l’entretien », « Continuer mon travail », « Me le rappeler plus tard ».
- [ ] Si l’auteur accepte, confirmer la publication avant restitution. Si elle échoue, garder la saisie et ne pas annoncer que l’entretien est disponible.
- [ ] Prévoir l’annulation ou l’expiration de la demande, sans confondre absence de réponse et accord. Ne pas créer un nouveau contrôle permanent coûteux sur les 30 postes.

**Validation :** une demande ne donne aucun droit d’écriture. Le refus ou le silence de l’auteur ne le dépossède jamais. La révocation forcée d’une édition active est hors périmètre.

## Qualification en situation de cours

- [x] Conserver un scénario reproductible à 30 comptes dans [les tests de dimensionnement](../../test/dimensionnement/collectifWebDAV.test.ts). Rejouer les mêmes profils avant et après chaque optimisation, avec plusieurs passages. Consigner médiane, 95e centile, maximum, requêtes, octets, refus et intégrité des copies dans le [plan de dimensionnement](../reflexion/plan-dimensionnement-corpus.md).
- [x] Vérifier les parcours concernés dans Electron et sur les deux Nextcloud réels, avec des comptes distincts. Préparer les bancs existants avec `preparer_bancs_docker`, sans réinstallation. Ne pas assimiler ces essais ciblés à une classe réelle.
- [ ] Organiser un essai sur l’hébergement visé avant d’annoncer une capacité : ouverture collective, consigne de pseudonymisation, travail individuel, retour groupé, puis récupération d’un poste interrompu. N’augmenter à 40 postes que si cela éclaire une limite observée.
- [ ] Préparer une fiche enseignant : avant la séance, vérifier la portée si le corpus existe déjà, préparer les définitions utiles et attribuer les entretiens ; pendant la séance, distinguer choix personnels et règles communes ; à la fin, revenir au corpus et vérifier la publication avant de fermer les ordinateurs.

**Critère commun :** un gain de rapidité ne justifie jamais une saisie perdue, un doublon, une référence devenue invalide, une publication rejouée sans preuve ou la libération de l’édition d’un autre utilisateur.
