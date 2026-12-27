# Plan — publier des entretiens en parallèle sans bloquer le corpus

**Statut : consolidation validée pour les quatre familles, option A qualifiée sur les trois parcours. Prochaine expérience : cache du catalogue publié à protections constantes.**

**Préalable réalisé :** [consolidation et qualifications des publications distantes](plan-consolidation-publications-distantes.md). Reprendre ici avec l’étude du cache du catalogue publié. Les sections 3 et 4 sont des pistes à évaluer, pas une décision de mise en œuvre.

### Fiche de reprise après consolidation

- [x] Diagnostiquer les collisions WebDAV à quatre et cinq postes : [scénarios](../../test/dimensionnement/collectifWebDAV.test.ts), [serveur simulé](../../test/dimensionnement/serveurCollectif.ts) et [résultats détaillés](../reflexion/plan-dimensionnement-corpus.md#34-travail-collectif-webdav-simulé). Sept fois un refus entre auteurs, une fois deux refus au profit de l’ouverture. Aucun doublon après nouvel essai explicite. Garder deux téléchargements simultanés par défaut : ils ne causent pas le refus entre auteurs.
- [x] Cartographier les dépendances dans les deux sens et comparer [33 publications ordinaires](#où-les-publications-se-rejoignent). Conserver le modèle séparant corpus et entretiens. Ne pas déduire le niveau de protection du dernier bouton utilisé.
- [x] Reproduire [l’écart sur les définitions supprimées](#deux-ordres-de-concurrence-à-ne-pas-confondre). Le plan de consolidation prend en charge les tests durables puis la correction. Les résultats ci-dessous décrivent **l’état avant correction**.
- [x] Mesurer la taille du catalogue et identifier les mécanismes réutilisables. Aucun gain du cache en publication n’a encore été mesuré. L’[essai d’attente](#essai-exploratoire-retiré) n’est pas intégré.
- [x] Relever les nouveaux points d’entrée après déplacement des fichiers, les tests de référence et les résultats de la consolidation. Vérifier les refus attendus sur les trois parcours et les coûts nominaux après correction. **Prochaine expérience : [cache du catalogue à protections constantes](#cache-du-catalogue-publié).** Comparer au code consolidé, pas seulement aux chiffres historiques.

**Archives locales avant consolidation.** Les huit rapports `collectif-webdav-*.json`, les deux sondes `diagnosticTransversalTemp.test.ts.txt` et `publicationsCollectives.test.ts.txt` et le prototype `essai.patch` ont été copiés dans `test-results/dimensionnement/avant-consolidation/`. Ce dossier est ignoré par Git, propre à ce poste et susceptible d’être nettoyé. Ne pas dépendre de ces fichiers ni appliquer le patch sur le code réorganisé. Les scénarios, hypothèses et limites sont détaillés ci-dessous pour pouvoir reprendre sans ces archives. Les [tests comparatifs permanents](../../test/publicationsEntretienDistant.test.ts) reprennent les gestes représentatifs et les deux ordres de concurrence.

**Après correction.** Les [57 comparaisons](../../test/publicationsEntretienDistant.test.ts) passent sur les trois parcours. Les nouvelles références périmées sont refusées sans perte des saisies, y compris si une correction de note valide fait partie de la même publication. Les anomalies antérieures peuvent rester sur le même objet ; le retrait confirmé interdit toute réintroduction. Les protections temporaires restent prioritaires. Coûts nominaux inchangés en mémoire : 7 requêtes WebDAV coopératives, 6 en natif, une lecture et un commit GitLab à trois actions. 2 033 tests en mémoire. À deux comptes sur serveurs réels, la catégorie périmée est refusée et la valeur historique conservée après correction : [moteur GitLab](../../test/gitlab/qualificationSuppressions.test.ts), [Electron sur Nextcloud A et B](../../e2e/multi-utilisateur.e2e.ts). Le scénario Electron vérifie aussi la saisie retrouvée dans la note, la conservation du droit après refus et sa libération à la fermeture.

**Rejeu après réorganisation.** Huit scénarios collectifs réussis en 114,86 s, avec les mêmes refus, publications, octets mesurés et compteurs de requêtes par étape qu’avant les extractions. Les 2 011 tests ciblés et les typages ont réussi. Toujours 7 requêtes par publication coopérative nominale, 6 en natif et un commit GitLab à trois actions après lecture du catalogue. Ce n’est pas encore la référence après correction.

**Points d’entrée après réorganisation, avant correction.** Les [règles métier](../../src/shared/corpus/referencesDefinitions.ts) sont séparées des contrôles propres à [WebDAV](../../src/main/distant/referencesDefinitionsWebDAV.ts) et [GitLab](../../src/main/gitlab/referencesDefinitions.ts). Le couple contenu/révision appartient à la session, pas au futur cache. La [garde de publication](../../src/main/distant/gardePublicationWebDAV.ts) reste unique par contexte WebDAV, y compris pour les transactions. Les [lectures de badges](../../src/main/distant/observationVerrousWebDAV.ts) ne sont pas une preuve utilisable pour publier. L’[archivage](../../src/main/distant/corbeilleWebDAV.ts) a été isolé, sans supprimer la réservation à l’ouverture.

**Cas témoin :** Alice et Bernard corrigent chacun le texte d’une note existante dans deux entretiens différents. Ils cliquent en même temps sur « Publier maintenant ». Les deux notes doivent arriver sur le serveur sans deuxième clic. Une troisième personne qui ouvre le corpus ne devrait pas provoquer de refus.

**Deux résultats à mesurer séparément :** les deux publications ont-elles réussi sans intervention ? Ont-elles réellement pu se faire en parallèle ? Une attente automatique peut résoudre le premier problème tout en laissant subsister le second.

## 1. Point de départ vérifié

La séparation des données existe déjà. `corpus.crp` contient les définitions communes, notamment les catégories de notes. Le fichier `entretiens/<id>.json` contient la note, son texte, sa catégorie et les participations concernées. Enregistrer sur ce poste et publier sur le serveur sont deux actions différentes. La publication transmet **l’entretien entier**, pas la seule note modifiée.

- **WebDAV.** Dans les [sessions](../../src/main/distant/sessions.ts), une nouvelle version passe par [GardePublicationWebDAV](../../src/main/distant/gardePublicationWebDAV.ts). Sur le parcours ordinaire, SonalPi réserve `verrous/corpus.lock.json`, lit et contrôle `corpus.crp`, le relit avant envoi, consigne son intention, publie l’entretien puis libère la réservation si l’issue est connue. Il ne réécrit pas `corpus.crp` pour une note. La réservation empêche certaines autres publications, pas la saisie locale ni toutes les lectures.
- **La réservation a plusieurs rôles.** Elle stabilise notamment les identités de locuteurs, les règles de pseudonymisation et les protections temporaires des retraits. En mode coopératif, elle sert aussi à [reconnaître un envoi interrompu](../../docs/dev/distant/webdav.md). Retirer la réservation sans remplacer cette preuve pourrait rendre une note irrécupérable après une panne.
- **GitLab.** L’[assemblage de session](../../src/main/gitlab/assemblageSession.ts) lit `corpus.crp`, vérifie les références et prépare une action sur le catalogue avec son contenu inchangé et sa version. La [session](../../src/main/gitlab/session.ts) la joint au commit de l’entretien et sait déjà traiter certains conflits. Ce n’est pas la réservation WebDAV. Mesurer les refus réels avant de proposer un changement.
- **Interface.** Partir du [volet de l’entretien](../../src/renderer/components/traiter/entretien/Entretien.vue), de la publication périodique et de la fermeture. La [vue Notes du corpus](../../src/renderer/composables/corpus/useNotesCorpus.ts) refuse actuellement l’édition distante. Son ouverture à l’édition est un [autre chantier](plan-deblocages-distants.md), pas un prérequis.

### Référence avant modification

[Huit scénarios à quatre et cinq postes](../reflexion/plan-dimensionnement-corpus.md#34-travail-collectif-webdav-simulé), sur 120 ou 200 entretiens, WebDAV coopératif en mémoire. La collision est provoquée ; ces essais ne mesurent pas sa fréquence en usage courant.

| Situation | Résultat observé | Problème à isoler |
|---|---|---|
| Deux publications de notes distinctes, même sans cinquième poste | Une publication refusée ; note conservée, nouvel essai explicite réussi | Les deux auteurs demandent la même réservation du corpus. |
| Un cinquième poste télécharge les entretiens | Les autres peuvent travailler ; ralentissement sur le profil limité | Capacité du serveur, à distinguer d’un refus de publication. |
| Les deux auteurs publient pendant la vérification des fichiers orphelins à l’ouverture | Deux refus, alors qu’aucun fichier ne doit être archivé | L’ouverture réserve le corpus avant de savoir si elle a du travail à faire. |
| Cinq postes actualisent un corpus inchangé | Aucun entretien téléchargé, 40 requêtes dont 20 lectures de présence | Coût des badges, indépendant de la sûreté des écritures. |

## 2. Auditer les dépendances avant de choisir une solution

**Question à poser pour chaque geste :** si un autre poste modifie le corpus entre notre dernière vérification et l’arrivée de notre fichier sur le serveur, quelle incohérence devient possible ? Examiner aussi le sens inverse : une opération globale pourrait-elle se fonder sur un entretien que nous sommes en train de remplacer ?

- [ ] Reproduire le geste dans l’interface et suivre la sauvegarde jusqu’au fichier réellement envoyé. Inventorier les changements indirects : dates, normalisation, décalage d’annotations, liens de commentaires, notes liées à un locuteur, repères et définitions locales.
- [ ] Comparer la **dernière version publiée confirmée de cette session** à la **révision exacte à envoyer**. Ne pas se fier au dernier bouton utilisé, à la seule copie de travail, à la taille du fichier ou à la seule date. Une note et un changement de pseudonyme peuvent partir ensemble.
- [ ] Pour chaque référence, identifier qui peut la créer, la modifier ou la retirer pendant une édition. Lire aussi les transactions de suppression, fusion, dissociation, retrait et reprise. Relever les protections réellement prises et leur ordre, pas seulement celles prévues par le modèle.
- [ ] Vérifier séparément WebDAV coopératif, WebDAV avec verrou natif et GitLab. Préciser ce qui reste vrai si un autre poste fonctionne encore avec le protocole actuel.

### Diagnostic transversal — ce qui appartient à qui

Les [deux fichiers du format natif](../../src/shared/format.ts) séparent déjà définitions et usages. Distinguer quatre questions : **où la donnée est-elle écrite ?** quelle définition doit encore exister ? quel bilan faut-il recalculer ? quelle preuve faut-il conserver en cas de panne ? Une dépendance de lecture n’implique ni une écriture du corpus ni, par elle-même, une réservation exclusive.

| Domaine | Dans l’entretien | Dans `corpus.crp` | Conséquence dans l’autre sens |
|---|---|---|---|
| Transcription, audio, commentaires | Texte, ancres, référence du média, annotations et positions | Titre, date de l’entretien, appartenance et ordre | Corriger le texte peut déplacer ou rendre orphelins codages, commentaires, occurrences et repères. Ce n’est pas une modification des définitions. Renommer l’entretien est en revanche une opération du catalogue. |
| Notes | Corps, titre, statut, rang, catégorie choisie, liens aux commentaires et `participationIds` locaux | Catégories de notes | Renommer une catégorie ne réécrit pas les notes. Son retrait exige de vérifier les usages. Une note liée entre dans l’[inventaire des locuteurs](../../src/shared/corpus/inventaireLocuteurs.ts) : une confirmation de copie d’informations peut devenir caduque sans changement d’identité. |
| Locuteurs | Participation : nom local, rôle, couleur, pseudonyme d’étiquette, valeurs, `locuteurRef` éventuel et rapprochements refusés | Identité commune, règles de cas | Un nom local n’est pas un renommage global. Rapprocher, regrouper ou dissocier peut modifier des participations dans plusieurs entretiens, des refus réciproques et des cas. Avant de retirer une identité, contrôler aussi les non-cibles. |
| Thématiques | Plages codées, identifiant du thème | Arbre, intitulés, couleurs et paramètres | Une couleur ou un libellé ne déplace aucun codage. Transférer ou diviser modifie les entretiens visés. Retirer la source exige de vérifier les usages restants ; ce dernier parcours de réaffectation est ouvert sur GitLab, pas sur WebDAV. |
| Variables | Valeurs dans `meta.valeursGen` ou `participations[].valeursLoc` | Variables, portée, modalités ; règles et dérivations de cas | Choisir une modalité existante écrit une valeur. Créer une modalité à la saisie est une autre opération. Un retrait doit tenir compte des valeurs et des cas ; un libellé peut changer sans les réécrire. |
| Pseudonymisation | Plage `anon`, état, pseudo effectivement choisi ou mémorisé, lien `regle` facultatif ; brouillons et définitions locales | Règles communes, alias, variantes, paramètres et protections temporaires des retraits | Ajouter une variante ne réécrit aucune occurrence. Renommer un pseudo utilisé, retirer une variante ou un alias, dissocier ou supprimer peut transformer les décisions liées. Une occurrence indépendante ne devient pas liée par égalité de texte. |
| Cas et recueils | Repères avec positions vivantes | Rattachement par couple entretien/repère, règles, documents et attributs | Ici la référence va **du corpus vers l’entretien**. Le repère doit être publié avant le rattachement. Retirer un rattachement ne supprime pas le repère. Une plage effacée peut rester signalée comme orpheline. |

Sources : [participations](../../src/shared/locuteurs.ts), [notes](../../src/shared/entretien/notes.ts), [remappage](../../test/remap.test.ts), [locuteurs](../../docs/dev/traiter/locuteurs/fournisseurs.md), [thématiques](../../docs/dev/traiter/thematiques/fournisseurs.md), [variables](../../docs/dev/traiter/variables.md), [pseudonymisation](../../docs/dev/traiter/pseudonymisation/corpus.md), [cas](../../docs/dev/organiser/cas.md) et [recueils](../../docs/dev/organiser/recueils.md). La consolidation a mis à jour les descriptions du [pseudo mémorisé](../../src/shared/entretien/annotation.ts) et des [liens aux participations](../../docs/dev/traiter/notes/entretien.md).

### Où les publications se rejoignent

[La sauvegarde](../../src/renderer/composables/useEntretien.ts) assemble une révision complète, éventuellement issue de plusieurs gestes. Le [store](../../src/main/corpusStore.ts) la normalise, la valide et date **le fichier d’entretien**, sans recopier sa date dans `membership` à chaque saisie. Le serveur ne reçoit donc pas un ordre « changer le commentaire » mais une version de l’entretien. Les circuits de publication ordinaire ne classent pas cette version selon les dépendances effectivement modifiées.

Sondes temporaires sur un corpus synthétique à un membre, session déjà ouverte, sans Docker ni Electron. Onze changements successifs : corps de note, commentaire, ancre, transcription, nom local, pseudo de participation, codage, valeur de participation, brouillon, occurrence indépendante, variante liée. La sonde injecte les changements au niveau du fichier ou du store, pas par onze interactions de l’interface. Les coûts ci-dessous sont ceux d’une publication explicite nominale, hors acquisition initiale de l’entretien, sans contention.

| Parcours | Résultat pour chacun des onze changements |
|---|---|
| WebDAV coopératif | 7 requêtes : 1 contrôle de l’entretien détenu, 3 échanges de réservation du catalogue (lecture, prise, restitution), 2 lectures de `corpus.crp`, 1 envoi de l’entretien. |
| WebDAV natif | 6 requêtes : mêmes échanges sans le contrôle coopératif de l’entretien. La réservation du catalogue reste commune. |
| GitLab, session assemblée sur dépôt en mémoire | 1 lecture de `corpus.crp`, 1 commit de 3 actions : entretien, catalogue à contenu inchangé et droit d’édition. Ce n’est pas une prise de bail du catalogue ni une mesure HTTP. |

Ces 33 publications montrent une politique uniforme **par fournisseur**. Elles ne démontrent ni que tous les contrôles sont utiles à chaque geste, ni que deux commits GitLab se bloquent. Les huit simulations collectives de la section 1 mesurent les collisions WebDAV séparément.

### Deux ordres de concurrence à ne pas confondre

1. **Édition déjà ouverte, puis suppression directe d’une définition.** Un autre poste ne peut pas exclure un usage non encore publié. En simulation, les retraits d’un thème, d’une catégorie de note et d’une modalité inutilisés ont été refusés dans les deux modes WebDAV. La [transaction WebDAV](../../src/main/distant/transactions.ts) réserve les autres membres ; sur son propre poste elle sait contrôler la base publiée et la copie en cours sans l’envoyer. La [transaction GitLab](../../src/main/gitlab/transactions.ts) protège les membres et leurs droits ensemble, avec une limite de 124 entretiens pour ce parcours. Les opérations spécialisées ne suivent pas toutes cette règle.
2. **Suppression terminée, puis ouverture d’un entretien depuis un corpus non actualisé.** B charge le corpus. A retire une définition inutilisée. B ouvre ensuite l’entretien : le fichier est frais, mais le catalogue local contient toujours l’ancien choix. B introduit ce choix dans sa copie et publie. Quatre essais indépendants : thème, catégorie de note, variable d’entretien, modalité de participation. Dans les deux modes WebDAV, **8 publications sur 8 ont été acceptées avec la référence supprimée**, vérifiée dans le fichier serveur. La [session GitLab](../../src/main/gitlab/referencesDefinitions.ts) confrontée aux mêmes fichiers et catalogues a refusé les 8 candidats avant commit. Diagnostic initial dans le moteur ; le cas de la catégorie a depuis été vérifié après correction dans Electron sur les deux Nextcloud. Cela n’établit ni sa fréquence ni une perte de texte.

Avant correction, la garde WebDAV relisait bien le catalogue et vérifiait les identités, les règles liées, certains choix par rapport à la base publiée et les retraits en cours. **Elle ne vérifiait pas ces quatre familles de références sur ce chemin.** Réserver davantage ou attendre ne corrige pas cette omission. Une actualisation de l’écran réduit la possibilité de proposer un choix périmé, sans remplacer le contrôle avant publication.

**Anomalie antérieure à l’ouverture.** Avant correction, douze cas ajoutés aux 42 comparaisons initiales reproduisaient un second problème : sur un fichier déjà incohérent, une correction de note indépendante passait sur WebDAV (8/8) et était bloquée sur GitLab (4/4). Après réparation ou retrait de l’anomalie, la correction était publiée dans les douze sessions. Voir [la décision et les résultats](plan-consolidation-publications-distantes.md#b-corriger-dans-une-modification-distincte) pour la règle de conservation retenue. La protection temporaire d’un retrait reste prioritaire.

**Autre écart à examiner avant optimisation.** Le [test des validateurs](../../test/referencesDefinitions.test.ts) vérifie une exception liée à une règle toujours présente, hors retrait en cours. Un pseudonyme mémorisé nouvellement choisi mais absent de la règle est accepté sur WebDAV, pas sur GitLab. Il faut distinguer ce cas d’un choix antérieur conservé. Ce constat porte sur les validateurs, pas sur la possibilité d’effectuer précisément ce geste dans l’interface.

### Pourquoi une référence inchangée n’est pas une preuve suffisante

- Les [choix liés](../../src/shared/corpus/choixPseudosAnon.ts) distinguent une ancienne décision conservée d’un nouveau choix. Une [suppression engagée](../../test/webdav/suppressionsAnon-contexte.test.ts) peut cependant différer un entretien occupé et déjà interdire la republication de son ancien lien. Il peut donc être légitime de refuser la version complète malgré une correction de note seule. Cela ne signifie pas que la note utilise cette règle ni qu’une réservation exclusive est l’unique solution possible.
- Dans l’autre sens, une correction globale peut s’appuyer sur une note liée, un pseudonyme de participation ou la présence d’une référence dans un entretien qu’elle ne modifie pas. Les [contrôles des non-cibles](../../docs/dev/traiter/locuteurs/fournisseurs.md) supposent aujourd’hui que les publications ordinaires WebDAV respectent aussi la protection commune.
- La [reprise coopérative](../../test/webdav/repriseEdition.test.ts) utilise la réservation pour empêcher un transfert pendant un envoi et reconnaître une réponse perdue. Remplacer le contrôle du contenu sans remplacer cette preuve ne suffit pas.

### Quatre familles de modifications à distinguer

| Famille | Exemples | Question à trancher avant de réduire la protection |
|---|---|---|
| A — Donnée propre à l’entretien | Corps de note, commentaire, ancre, brouillon indépendant | Peut-on se limiter au droit de l’entretien sans fausser un bilan global ni compromettre un retrait en cours ou la reprise ? |
| B — Usage d’une définition | Codage, catégorie de note, valeur, choix lié à une règle | Quelle référence doit rester valide jusqu’à l’acceptation, et comment l’assurer sur ce fournisseur ? |
| C — Définition commune seule | Couleur, libellé, ajout de variante | Peut-on se limiter au catalogue sans consulter les entretiens ? Plusieurs gestes le font déjà. |
| D — Transformation transversale | Fusion, dissociation, suppression, renommage global | Quels membres modifier, lesquels seulement contrôler, et quel accord reste valable en cas de concurrence ? |

Ce classement sert à construire les tests, pas à autoriser une publication. Pour une note, partir de [l’édition réelle](../../src/renderer/composables/entretien/useNotesEntretien.ts) : le HTML est nettoyé, les participations filtrées et dédoublonnées, la date de modification actualisée. Vérifier aussi titre, catégorie, statut et liens. Comparer à la base publiée après les normalisations de sauvegarde. Tester une note seule puis la même note accompagnée d’une nouvelle décision liée, dans un seul envoi. En cas de doute, garder le parcours protégé.

### Ordre de décision proposé

1. Spécifier les invariants communs, puis pérenniser les deux ordres de concurrence en tests. Distinguer nouvelle référence invalide et anomalie antérieure à réparer, sans bloquer toute correction ni accepter silencieusement une nouvelle incohérence. Garder les particularités des opérations en cours, des imports et de la reprise chez chaque fournisseur.
2. Traiter séparément la cohérence du fichier et la gêne des collisions. Une attente bornée peut éviter un deuxième clic mais laisse les publications en série. L’ouverture sans archivage est une autre source de contention indépendante du modèle.
3. N’étudier un chemin parallèle que si le coût restant le justifie. Démontrer ce que les opérations de corpus peuvent observer pendant l’envoi, la compatibilité avec les anciens postes et la reprise après panne. Ne pas décider à partir du bouton utilisé. Aucun changement de format, découpage de fichier ou service de file commune n’est justifié par ces seules observations.

**Portée du diagnostic initial :** 13 scénarios temporaires et 631 tests existants sur 24 fichiers en mémoire, sans changement applicatif à ce stade. Les qualifications ultérieures de cohérence ne remplacent pas les essais de concurrence collective GitLab et sur serveurs réels.

### Cache du catalogue publié

**Trois questions distinctes :** peut-on éviter de transférer les octets ? Peut-on éviter une requête ? Peut-on publier sans réservation commune ? Un contrôle de métadonnées peut économiser le transfert mais garder le même nombre d’allers-retours. Une version conforme à l’instant du contrôle ne prouve pas qu’elle le sera encore à l’arrivée de l’entretien.

**Mesures de taille avant consolidation.** [Corpus synthétique](../../test/fixtures/corpusReference.ts), graine 2026, JSON indenté, hors médias. Pour reproduire : mesurer `Buffer.byteLength(corpusReference(n).fichiers.get('corpus.crp')!)` et rapporter cette taille à `manifeste.octets` du même jeu. Ce ne sont ni des plafonds ni des mesures sur serveur.

| Entretiens | Octets de `corpus.crp` | Taille | Part des fichiers métier |
|---:|---:|---:|---:|
| 120 | 40 471 | 39,5 Kio | 0,24 % |
| 200 | 61 555 | 60,1 Kio | 0,22 % |
| 250 | 74 734 | 73,0 Kio | 0,21 % |

À 200 membres, deux lectures complètes représentent environ 120 Kio par publication WebDAV. Hypothèse de 40 auteurs publiant chacun toutes les cinq minutes pendant une heure : 480 publications nominales, 960 lectures, environ 56 Mio de catalogue avant compression, hors en-têtes et entretiens. **Projection, pas essai à 40.** La taille seule ne justifie ni le découpage du fichier ni un nouveau protocole.

**Ce qui existe déjà et ce qui manque :**

- Le [miroir](../../src/main/distant/miroir.ts) peut ignorer un catalogue inchangé à l’actualisation. Pour `corpus.crp`, il associe actuellement le texte à l’empreinte de l’inventaire, contrairement à la [lecture versionnée des entretiens](../../src/main/distant/lecteurWebDAV.ts). Ne pas promouvoir cette copie de travail en preuve de publication. Retenir les octets effectivement publiés et la version fournie avec eux, séparément des préparations locales.
- **GitLab.** Les [bilans](../../src/main/gitlab/bilanGitLab.ts) réutilisent déjà le catalogue en aperçu au même commit. Le changement de branche peut provenir d’un autre entretien ou d’un bail. Étudier le contrôle du seul fichier par métadonnées : vérifier les octets mémorisés avec l’empreinte reçue et prendre la version de garde dans la même réponse. Une identité de contenu ne remplace pas le dernier commit du fichier. Garder la condition sur le catalogue dans le commit d’entretien. Mesurer aussi les octets envoyés : l’action actuelle transmet le catalogue inchangé.
- **WebDAV coopératif et natif.** Réutiliser les principes de [preuve de copie](../../src/main/distant/copieBilan.ts) et de [date stable](../../src/main/distant/bilanAnonWebDAV.ts). Nextcloud peut conserver [le même ETag pour deux contenus de même taille dans la même seconde](../../test/correctionsLocuteursWebDAV.test.ts). Ne pas remplacer les deux lectures par deux comparaisons d’ETag sans preuve équivalente. La condition de version du PUT d’entretien ne protège pas simultanément `corpus.crp` dans le protocole actuel.

**Expérience minimale après consolidation :**

- [ ] Sur un même contexte, comparer publication à froid puis à chaud, catalogue identique, catalogue modifié sans lien avec le geste, puis définition supprimée. Distinguer une modification du tableau de bord d’une suppression de règle entre le contrôle et l’envoi. Conserver les protections et la vérification finale durant cette expérience.
- [ ] Tester copie locale modifiée, même taille et même ETag, preuve absente ou contradictoire, refus d’accès, changement de destination, réponse de publication perdue et reprise. Sans preuve suffisante, relire directement ; un refus d’accès reste bloquant. Ne jamais valider le cache à partir d’une intention d’envoi ou d’une issue inconnue.
- [ ] Mesurer par fournisseur les lectures de contenu, les métadonnées, les octets reçus et envoyés, la durée de réservation, le délai total et les refus. Si l’économie de transfert ne compense pas les contrôles ajoutés, conserver le chemin simple. Ne pas déduire une accélération réelle d’une simulation.

**Piste différée :** calculer localement des empreintes par famille (thèmes, variables, catégories, identités, règles, protections temporaires, membres) uniquement si des changements sans rapport invalident trop de bilans. Avec une seule version distante pour `corpus.crp`, il faut encore récupérer le catalogue modifié pour savoir ce qui a changé. Ces empreintes ne protègent pas un envoi concurrent. Ne rien ajouter au format partagé pour cette hypothèse.

## 3. Essai minimal : publier deux notes indépendamment

Commencer par deux postes, deux entretiens et un serveur simulé. Reproduire le refus actuel avec un rendez-vous déterministe entre les requêtes. Ajouter ensuite un troisième poste qui modifie les définitions. Ne pas commencer par une infrastructure générale de files d’attente.

- [ ] Définir un cas admissible très étroit à partir des fichiers produits par une vraie saisie. Tout changement supplémentaire non expliqué, donnée inconnue, base absente ou doute sur la session reprend le parcours protégé. Une publication antérieure incertaine doit d’abord être vérifiée.
- [ ] Vérifier que le droit sur **l’entretien**, sa version distante et les contrôles métier suffisent face à chaque opération concurrente recensée. Une lecture fraîche de `corpus.crp` n’empêche pas à elle seule une modification juste après cette lecture. Ne pas contourner les protections d’une suppression en cours, même pour une référence inchangée.
- [ ] Décrire avant codage la reprise après arrêt avant envoi, envoi retardé, acceptation suivie d’une réponse perdue et nouvelle saisie après départ. Démontrer comment reconnaître les octets acceptés, conserver le brouillon suivant et empêcher une ancienne requête d’écraser une version plus récente. Tenir compte des [limites des ETags et de la reprise inter-postes](plan-reprise-reservations-webdav.md).
- [ ] Si ces conditions sont réunies, essayer un chemin sans réservation du corpus pour ce seul cas. Suspendre la réponse de A et vérifier que B peut publier avant de la libérer. Compter les réservations du catalogue, pas seulement les écritures de `corpus.crp`.

**Décision :** étendre geste par geste uniquement si les garanties restent équivalentes et le bénéfice est mesuré. Sinon, garder la réservation et traiter l’attente. Ne pas introduire un second protocole de récupération fragile pour économiser quelques requêtes.

## 4. Quand le corpus est nécessaire : attendre plutôt que refuser immédiatement

Le [service WebDAV](../../src/main/distant/gardePublicationWebDAV.ts) ordonne déjà les envois d’un même poste. Le [fournisseur de réservations](../../src/main/verrous/providerPutConditionnel.ts) gère déjà certaines réponses transitoires. Inventorier ces délais avant d’en ajouter. Entre postes, essayer d’abord une attente locale bornée, sans fichier de file commune, serveur supplémentaire ni promesse d’ordre d’arrivée.

| Situation | Comportement à viser |
|---|---|
| Réservation du catalogue temporairement occupée, avant tout envoi métier | Espacer les nouvelles demandes avec un léger décalage aléatoire entre postes. Borner la durée totale **et** le nombre de requêtes. |
| Même entretien détenu par un tiers, droit perdu ou accès interdit | Ne pas forcer, ne pas attendre une libération automatique. Conserver la lecture seule ou le parcours de récupération prévu. |
| Définitions, cibles ou conséquences modifiées pendant l’attente | Refaire les contrôles. Redemander l’accord si ce que l’utilisateur a confirmé n’est plus valable. |
| Serveur surchargé ou indisponible | Distinguer indisponibilité et occupation. Respecter les consignes du serveur ; ne pas multiplier les tentatives. |
| Envoi parti, résultat inconnu ou opération déjà partiellement publiée | Sortir du mécanisme d’attente. Utiliser exclusivement la vérification et la reprise propres à l’opération. |

- [ ] Premier essai sur une publication ordinaire qui exige le catalogue. **Ne réessayer que la prise de réservation**, pas toute la commande. Après attente, revalider le contexte, la révision, le droit d’édition et la base publiée. Ne pas réutiliser une preuve de détention obtenue avant l’attente.
- [ ] Tester le risque de blocage croisé : A tient un entretien et attend le corpus ; B tient le corpus et demande cet entretien. Ne pas faire attendre les deux côtés. Ne pas immobiliser d’autres réservations temporaires ni empêcher leur renouvellement. Ne jamais libérer l’édition de A pour débloquer B.
- [ ] Distinguer publication automatique, demande explicite et fermeture. Éviter les demandes en double. Une saisie arrivée pendant l’attente reste à publier si elle ne fait pas partie de la révision envoyée. Une fermeture ne doit jamais annoncer que tout est publié à tort.
- [ ] Hypothèse UX à tester : attente discrète jusqu’à 2 s, puis « Une autre modification est en cours. Votre travail est enregistré sur ce poste. » seulement si la copie locale est confirmée. Au-delà d’un budget initial de 10 s, rendre la main avec des choix explicites. Distinguer « Arrêter d’attendre » avant envoi et vérification d’un envoi déjà parti. Aucun seuil définitif avant mesure.
- [ ] Étendre aux modifications du corpus seulement après examen de chaque parcours. Une opération longue ou interrompue n’est pas une petite collision. Ne jamais répéter automatiquement des étapes déjà publiées.

### Essai exploratoire retiré

Un prototype WebDAV a été mis de côté pour reprendre d’abord le diagnostic transversal. **Il gardait la réservation commune : il visait deux succès sans deuxième clic, pas deux PUT simultanés.** Une première version a passé 52 tests sur trois fichiers. La dernière variante, avec prise uniquement après restitution explicite et contrôle du titulaire natif, n’a été ni retestée ni typée. Aucun résultat collectif après modification n’est acquis.

- Réserver cette attente à une édition ordinaire face à une garde courte identifiée d’un autre poste. Essai : trois pauses de 120, 300 et 650 ms, décalage aléatoire de 0 à 50 % en plus. La fenêtre de 2 s bornait le **départ** des nouvelles demandes, pas la fin des requêtes réseau. Ce ne sont pas des seuils validés.
- Après collision, relire la réservation et tenter un seul remplacement conditionnel de la version explicitement libre. Ne pas recréer une réservation absente, forcer une ancienne réservation ou reprendre une opération spécialisée. Une fois la garde obtenue, revérifier la session, le droit, la base distante et les définitions avant de consigner l’intention et d’envoyer.
- Reproduire en coopératif et en natif : suspendre l’envoi d’Alice, laisser Bernard rencontrer la garde, ajouter une saisie chez Bernard, puis libérer Alice. Une seule publication initiale par auteur ; la seconde saisie reste à publier puis part à la fermeture. Contre-épreuve : une suppression partielle de règle doit encore refuser l’ancien lien, même pour une note seule, sans perdre le brouillon.
- Restent à éprouver : garde durable ou illisible, perte ou expiration du droit, changement distant pendant l’attente, serveur indisponible, réponse perdue après acceptation, redémarrage, fermeture et publication périodique concurrentes. Ne jamais relancer l’envoi métier pour sortir d’une incertitude.

## 5. Deux causes de charge à traiter séparément

### Ouverture sans fichier orphelin

- [ ] Dans [la préparation du contexte](../../src/main/distant/contexte.ts) et [les transactions](../../src/main/distant/transactions.ts), vérifier si l’inventaire déjà obtenu permet d’écarter un archivage inutile. Ce contrôle ne peut qu’éviter du travail, **jamais autoriser un déplacement**. Attention : le parcours actuel rafraîchit aussi `corpus.crp` après le téléchargement.
- [ ] Tester ouverture propre, création interrompue entre fichier et inscription, suppression simultanée, inventaire incomplet, exclusions, source inaccessible et vrai orphelin. Si un candidat subsiste, relire sous protection avant d’archiver. Ne jamais déplacer un entretien devenu membre entre-temps. Vérifier la fraîcheur du corpus retourné et le rattrapage suivant.

### Présences

- [ ] Isoler le coût de [la liste des présences](../../src/main/distant/presence.ts) avec postes actifs, anciens fichiers et rafraîchissements décalés ou simultanés. Mesurer d’abord sans charger 40 corpus. Vérifier qu’une optimisation conserve l’expiration et les changements d’entretien affichés. Un badge ne donne jamais le droit d’écrire.

## 6. Qualification et critères de décision

1. **Régressions courtes et déterministes.** Partir des tests [garde](../../test/webdav/gardePublication.test.ts), [reprise](../../test/webdav/repriseEdition.test.ts), [transactions](../../test/webdav/transactions.test.ts) et [sessions GitLab](../../test/gitlab/session.test.ts). Ajouter les collisions et pannes aux moments critiques, sans tests ordinaires fondés sur des durées fragiles.
2. **Rejouer les témoins et les cinq postes** avec `TMPDIR=/dev/shm npm run test:dimensionnement:collectif:webdav`. Garder les [mesures initiales](../reflexion/plan-dimensionnement-corpus.md#34-travail-collectif-webdav-simulé). Adapter les assertions qui provoquent aujourd’hui une réservation ou attendent un refus : si la réservation disparaît, le test doit toujours déclencher les publications. Comparer les mêmes profils, puis décaler les départs et prolonger le ralentissement au-delà d’un vrai renouvellement.
3. **Vérifier sur les fournisseurs réels** avec deux comptes, sur petits corpus synthétiques : Nextcloud coopératif puis natif, GitLab séparément. Utiliser `preparer_bancs_docker`, un worker, un seul Nextcloud à la fois, sans réinstallation. Vérifier dans Electron la poursuite de la saisie, l’attente, la fermeture et la reprise. Ne pas déduire des durées réelles de la simulation dans un seul processus.
4. **Passer à 25 puis 40 postes si utile** : distinguer arrivées groupées, publications périodiques synchronisées et activité ordinaire décalée. Commencer par la coordination seule ; ne charger des miroirs complets que si la mémoire permet une mesure interprétable. Référence : 120 entretiens au quotidien, 200 pour confirmer, 250 pour rechercher une limite, hors médias.

| Critère | Condition pour retenir la modification |
|---|---|
| Intégrité | Aucune perte, aucun doublon, aucune référence interdite réintroduite ; copies conformes après rattrapage. Toute anomalie bloque la généralisation. |
| Deux notes | Deux succès sans intervention pour une collision courte. Pour conclure à l’indépendance, démontrer aussi le chevauchement des envois sans réservation commune. |
| Corpus occupé | Attente bornée, pas de blocage croisé, saisie récupérable et état exact à la fermeture. Mesurer les refus restants et le poste qui attend le plus. |
| Coût collectif | Par geste : durée, requêtes de contenu et de métadonnées, tentatives et durée de réservation, publications acceptées, reprises et octets. Vérifier que le gain ne repose pas sur une hausse excessive des requêtes. |
| Maintenabilité | Pas de nouveau service ni de changement de format par défaut. Si l’attente seule suffit en pratique, ne pas complexifier le protocole sans bénéfice supplémentaire démontré. |

**Suivi :** conserver ici les décisions et les cases à faire. Consigner les résultats chiffrés dans le [plan de dimensionnement](../reflexion/plan-dimensionnement-corpus.md) et les décisions par geste dans le [plan d’optimisation](../reflexion/plan-optimisation-operations-corpus.md). Ne pas publier de contenu de notes, de journaux privés ou d’identifiants dans les rapports.
