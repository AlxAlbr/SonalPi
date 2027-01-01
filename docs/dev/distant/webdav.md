# WebDAV / Nextcloud — repères développeur

WebDAV fournit des fichiers, des ETags et des écritures conditionnelles.
`ContexteCorpusDistant` assemble miroir, sessions et transactions.
Le [cycle commun](README.md) reste distinct du protocole de chaque requête.

## Verrou et garde de version sont complémentaires

`VerrouProvider` expose acquisition, battement, libération et observation.
La sonde Nextcloud choisit automatiquement le provider ; le code métier ne
choisit pas une variante selon l’action de l’utilisateur.

| Provider | Protection |
|---|---|
| `ProviderPutConditionnel` | Fichier `verrous/<id>.lock.json`, créé une seule fois avec `If-None-Match: *`, puis toujours modifié sous son ETag. Tant que l’entretien existe, le libérer consiste à le réécrire `{"libre": true}` ; le reprendre, c'est remplacer cette version libre sous `If-Match`. Certains Nextcloud continuent de servir un fichier supprimé et refusent de le recréer (412/423) : sans suppression, ce cas ne se présente plus. Une version de SonalPi antérieure à ce changement ne sait pas reprendre une réservation libre. Coordination entre clients qui respectent ce protocole. |
| `ProviderFilesLock` | Verrou natif du fichier `entretiens/<id>.json` lorsque `files_lock` est disponible ; le serveur refuse les écritures étrangères sous verrou. |

Le verrou réserve l’édition ; **l’ETag du fichier de données** protège sa
publication. Après acquisition, la session relit le serveur avant de mémoriser
cet ETag. Une observation de verrou n’accorde aucun droit, et l’absence de badge
après une erreur d’observation ne prouve pas qu’une source est libre.

`SessionsDEntretien` sérialise ouverture, battements, publications et fermeture
par entretien. Si un envoi a une réponse incertaine, la relecture compare le
contenu avant de conclure ; un conflit ou une perte de droit conserve une copie
locale et suspend l’édition. `JournalSessionsWebDAV` et les copies de divergence
restent locaux sous `sessions/`, pas dans les données partagées. Le journal
`.verrous-natifs.json` associe la date, la destination, la session, l’ETag et
l’empreinte de la base à l’entretien. Pour une prise native identifiable, il
conserve aussi l’empreinte du jeton, jamais le jeton lui-même. Les anciennes
traces natives et les prises sans identifiant conservent la date seule. Un journal illisible suspend le tirage. Au démarrage, le tirage
exclut les copies journalisées ; hors opération en attente, une copie privée
de sa réservation est comparée et, si nécessaire, isolée durablement avant de
réinstaller l’image en ligne. L’échec de la copie conserve la protection locale.
En cas d’arrêt entre ces deux écritures, la relance reconnaît une sauvegarde
identique octet par octet. « Garder ma version » et « Combiner les deux »
attendent l’écriture effective du résultat local avant d’effacer cette sauvegarde.

### Réservations d’édition coopératives

Les sessions d’édition posent `nature: "edition"`. Les opérations techniques
ne sont pas des éditions récupérables. Le compte désigne la personne, la session
identifie la détention et le poste aide à retrouver les interruptions locales.
Un renouvellement change `refreshedAt`, pas `acquiredAt`. La réservation est
signalée périmée strictement après 300 + 120 secondes sans renouvellement.
La fenêtre locale de publication est de 300 secondes à partir du début de
l’échange, pas de la réception. Après une veille qui dépasse cette fenêtre,
la session est suspendue sans renouvellement automatique. Revenir avant le
début du dernier échange invalide également le droit local. Avec réservation du
catalogue, la publication périodique réutilise le battement qui la précède ; pour un envoi à la demande,
la vérification de signature se fait en parallèle de la coordination avec les
définitions. Les badges réutilisent les lectures de même ETag et recalculent
l’expiration localement. La recherche d’éditions coopératives interrompues alimente
les badges, jamais l’inverse. Ces deux recherches redemandent la liste de `verrous/`.
Elles écartent les `.lock.json` de la taille exacte de `contenuVerrouLibre()` :
même un détenteur minimal aurait besoin de plus d’octets. La taille doit être unique,
confirmée avec la version et le droit de lecture dans la même réponse positive ;
sinon la lecture habituelle s’applique. Ce filtre ne décide jamais de la prise,
de la reprise ou de la restitution d’un droit. En mode natif, les badges omettent les seuls entretiens
détenus par cette session, pas les autres postes du même compte. La récupération
native consulte le journal local et vérifie chaque réservation auprès du serveur.

**Reprise inter-postes limitée au même compte et à un seul poste actif.**
Pour le mode coopératif, le main utilise l’identifiant du chemin DAV et garde
le contenu brut et l’ETag du refus derrière une clé à usage unique. Après
confirmation seulement, il compare ce compte à l’identité OCS authentifiée,
vérifie les permissions de l’entretien et l’heure du serveur dans le même
PROPFIND. L’expiration doit être acquise pour les deux horloges. Une heure
serveur absente ou un écart supérieur à deux minutes bloque la reprise. Le
main prend la réservation du corpus sans forcer une opération en cours, puis
contrôle l’appartenance au corpus et la base.
Avant le transfert coopératif, `changerVersionPourReprise()` ajoute un saut de
ligne après le JSON par un seul envoi conditionnel. Les données et `lastModified`
restent identiques. Exiger les octets attendus et une version forte distincte
à la relecture, même après réponse perdue. Sans confirmation, ne pas transférer
ni rendre l’ancien droit. Si l’envoi précédent est arrivé le premier, repartir
d’une nouvelle lecture. Vérifier la garde du catalogue, puis `reprendreEdition()`
relit l’observation exacte, consigne la tentative localement, envoie un seul
remplacement de la réservation et relit sa propre signature avec un ETag distinct. La base est relue après la prise, avant de rendre l’éditeur
modifiable. Une tentative interrompue ne rend jamais l’ancien miroir publiable.
Une suppression bloquée reste à redemander séparément.

### Réservations d’édition natives

`files_lock` autorise le même compte à renouveler sa prise depuis plusieurs postes.
Une prise encore active reste donc bloquante, même pour ce compte. SonalPi ne
force pas son expiration. À l’ouverture, relever l’ETag du fichier libre, poser
le verrou sous cette condition puis lire la version réservée. Si le serveur
identifie la prise et que la version forte a changé, les nouveaux usages
ci-dessous peuvent être publiés sans réserver le catalogue. Aucun envoi de
contenu n’est nécessaire pour provoquer ce changement de version.

Comparer l’empreinte de `nc:lock-token` renvoyée par `LOCK` à celle de la
réservation courante, pas seulement au nom du compte. Vérifier également la
version observée avec cette prise : elle conditionne le renouvellement et la
libération, et doit correspondre à la base relue avant un envoi indépendant.
Une nouvelle prise du même compte ne doit pas être rendue par l’ancien poste,
même après un arrêt brutal. Le battement n’est pas une preuve de nouvelle prise.

### Publication des entretiens

**Corrections indépendantes.** [Comparer toute la révision](../../../src/main/distant/correctionLocaleWebDAV.ts)
à la base confirmée, jamais au seul geste annoncé. En édition ordinaire : modification,
réordonnancement ou suppression des [notes](../traiter/notes/entretien.md), y compris
leurs liens aux voix locales, texte d’un commentaire existant, temps d’une ancre,
brouillon d’anonymisation et correction du texte dans les paragraphes existants.
Seules certaines initialisations vides de l’éditeur sont admises.

**Transcription.** Le [remappage de l’éditeur](../../../src/renderer/editor/remap.ts)
reste responsable des positions. Le [contrôle avant publication](../../../src/main/distant/deplacementsTranscriptionWebDAV.ts)
compare les deux versions sans modifier le fichier à envoyer. Les paragraphes et leurs
locuteurs doivent rester les mêmes. Les bornes des annotations, des ancres audio et
des repères de recueil peuvent suivre la correction. Hors de la zone corrigée dans
chaque paragraphe, leur décalage doit correspondre à celui du texte. Un repère
peut devenir vide mais doit conserver son identifiant. Sa création, sa disparition
ou un changement de structure gardent la réservation commune.

Pour chaque décision liée à une règle, y compris une exception, comparer l’extrait
exact aux anciennes et aux nouvelles positions : le retrait d’un alias en dépend.
Une correction à l’intérieur de cet extrait reste protégée, même si sa longueur
ne change pas. Les changements de choix ou d’état sont contrôlés séparément.

**Pseudonymisation.** Les [décisions d’un entretien](../traiter/pseudonymisation/fournisseurs.md#occurrences-dans-un-entretien-ouvert)
ne réservent pas le catalogue, y compris le premier rattachement à une règle
existante, à un alias ou à une variante dans les modes éligibles ci-dessous.
Si la publication peut ajouter une cible à un retrait ou à un renommage, elle
[annonce ses règles](../../../src/main/distant/usagesReglesWebDAV.ts) avant de
vérifier la réservation du catalogue et les définitions. Les auteurs ne se
réservent pas la règle entre eux. La création d’une règle commune reste une
commande du catalogue ; elle ne traite pas les autres transcriptions.

**Usages de définitions.** Le [codage thématique](../traiter/thematiques/fournisseurs.md)
peut aussi emprunter ce parcours. En coopératif et en natif avec prise identifiable
et changement de version, cela inclut le premier usage d’un thème, la création
d’une note, son changement de catégorie et les valeurs des variables d’entretien
ou de locuteur. Les participations doivent garder leur identité et leurs autres champs.
Sans cette garantie, ces nouveaux usages réservent le catalogue ; le retrait ou
la réutilisation d’un thème déjà publié dans cet entretien restent indépendants.
Les [corrections de locuteurs](../traiter/locuteurs/fournisseurs.md) affichent les notes
mais ne les copient pas. La reprise d’informations contrôle les valeurs à transférer,
sans réserver l’entretien source pour le lire. Tout changement de rôle, d’identité,
le transfert d’une décision déjà liée vers une autre règle ou un écart non reconnu
conserve la réservation commune.

La session lit `corpus.crp` sans le réserver, vérifie l’appartenance et les
références, contrôle la réservation de l’entretien, puis compare les octets du
fichier distant à sa base. Elle inscrit l’intention et publie sous `If-Match`.
Ce parcours ajoute donc une relecture de l’entretien, pas une deuxième copie de travail.
Après un refus HTTP 412, même si les octets de la base sont identiques, ne pas
renvoyer directement sur la nouvelle version : la réservation a pu changer de
poste. La saisie reste à publier et la prochaine tentative reprend tous les contrôles.
La file locale et le compteur de révisions ne changent pas. Vérifier la disponibilité
du journal juste avant de l’écrire : une transaction locale peut avoir démarré
pendant les lectures. Une [reprise coopérative](../../../test/webdav/repriseEdition.test.ts)
confirmée invalide l’ancien envoi même si le second poste ferme sans saisir.

**Coordination avec les retraits de règles.** Un envoi qui ajoute une cible crée
`verrous/usage-regle-<UUID>.json` sous `If-None-Match: *` : identifiant d’entretien,
règles concernées et ETag initial, sans transcription ni pseudonyme. Ce fichier
n’est pas une réservation `.lock.json`. Le retrait prend `corpus.lock.json` en
précisant `regleProtegee`, puis vérifie les annonces avant l’inventaire décisif.
La valeur `null` identifie une commande sans retrait ; en l’absence du champ,
seules les opérations connues sans retrait sont admises. L’annonce précède la
lecture du droit corpus : soit le retrait voit l’envoi, soit l’auteur voit le
retrait ou ses effets. Les protections publiées dans le catalogue restent nécessaires
lorsque l’opération rend ce droit entre deux étapes.

L’auteur efface uniquement sa version de l’annonce après un résultat certain.
Une réponse perdue ne permet pas de rejouer l’envoi ni d’effacer l’annonce sur
la seule foi du temps écoulé. Une opération ultérieure peut l’écarter quand
une lecture directe confirme une version forte différente de celle de l’envoi.
Sinon, l’opération sur la règle reste suspendue. Cela suppose un dossier `verrous`
commun et lisible, une liste complète et à jour et des postes qui vérifient tous les
annonces avant un retrait. Mettre à jour tous les postes avant utilisation : un
ancien client ne connaît pas cette vérification.
Au réveil, le poste expiré protège sa copie. S’il ignore encore le résultat
d’un envoi indépendant et détient toujours le droit, il ne le restitue pas
avant d’avoir reconnu le résultat. Une reprise explicite reste possible sur un
autre poste après expiration. Ce mécanisme
suppose que le serveur respecte les écritures conditionnelles ; il ne rend pas
atomiques une vérification et une écriture sur deux fichiers différents.

**Autres publications.** La [garde de publication](../../../src/main/distant/gardePublicationWebDAV.ts)
reste exclusive pendant l’envoi. Une édition ordinaire peut attendre une autre garde
courte d’un poste identifié. Trois pauses maximales (120, 300, 650 ms, plus 0 à 50 %
de décalage) et deux secondes pour commencer les nouvelles demandes après le refus.
Les requêtes engagées gardent leurs propres délais. Seule une restitution explicite
autorise une tentative de prise sous la version lue. Une opération longue, une
réservation absente ou un changement de titulaire ne permettent pas cette prise.

Après acquisition tardive, la [session](../../../src/main/distant/sessions.ts) vérifie à nouveau
son droit, puis compare le fichier distant à sa dernière base confirmée. En natif,
le propriétaire doit être connu et correspondre au compte. La garde contrôle ensuite
les définitions et les retraits en cours comme pour une prise immédiate. La révision
capturée ne change pas. Une saisie ultérieure reste à publier. Ni les transactions
sur entretiens fermés ni la reprise d’une édition interrompue n’utilisent cette attente.

**Arrêt pendant une publication.** Pour une correction indépendante, le champ
facultatif `editionSeule` du même journal indique la session et la version remplacée.
`reconnaitreCorrection` exige une version forte différente et les octets envoyés
à l’identique. Sinon le suivi reste à vérifier, sans rejeu et sans acquisition du
catalogue. En natif, si le fichier reste réservé, la reprise explicite d’une
copie identique au serveur rend le droit sans renvoyer le contenu. Si le droit
a disparu, la recherche d’éditions interrompues protège d’abord une copie locale
différente ou impossible à comparer, avant d’enlever la trace de session.

Pour une édition coopérative ayant réservé le catalogue,
le [journal](../../../src/main/distant/journalGardePublicationWebDAV.ts) de [GardePublicationWebDAV](../../../src/main/distant/gardePublicationWebDAV.ts)
conserve son nom historique `.publication-pseudos-webdav.json` et mémorise les identifiants
de session d’édition et de réservation du corpus, ainsi que l’ETag de cette
dernière. Après relance sur le poste d’origine, une réponse perdue peut être
confirmée si les octets publiés et la réservation de ce poste correspondent
exactement. Aucun nouvel envoi de l’entretien. Une saisie locale postérieure
reste à récupérer. Si le serveur montre encore la version précédente, ce
n’est pas une preuve de refus : l’envoi peut être retardé. Le journal est
conservé et une reprise sur un autre poste ne force pas cette réservation.

**Limite de la coordination coopérative.** Un PUT conditionnel de réservation
ne révoque pas un PUT de données déjà parti. De plus, sur le banc Nextcloud B,
un battement immédiat de même longueur peut conserver l’ETag de l’acquisition.
Pour le reproduire dans un dossier jetable, créer une réservation, la renouveler
sous son ETag puis essayer de remplacer la version initiale sous ce même ETag.
Un succès du dernier PUT malgré le renouvellement interdit de s’appuyer sur
ce seul arbitrage. Une réécriture à la seconde suivante ne ferme pas la course.

## Transactions corpus et lots

Les définitions passent par `TransactionsCorpus` : verrou corpus conditionnel,
base serveur relue, mutation préparée, `PUT If-Match`, puis libération.
Une suppression de définition vérifie à la fois les usages du miroir local
et ceux des bases publiées des entretiens ouverts. Elle renouvelle leurs
réservations existantes, compare les révisions et suspend les changements de
session pendant l’envoi. Elle ne publie ni ne ferme ces entretiens.
Un refus certain et une réponse perdue n’ont pas le même traitement : après une
réponse inconnue, il faut reconnaître le contenu accepté avant de reprendre.

Créer ou importer un entretien publie d’abord son fichier exclusivement, puis
son appartenance au corpus. La suppression protège corpus et entretien dans
cet ordre et distingue le retrait du membership du déplacement en corbeille.
Ce n’est pas une transaction multi-fichiers atomique fournie par WebDAV.
`CorbeilleWebDAV` distingue déplacement confirmé, fichier absent et résultat incertain.
La transaction conserve la décision de modifier le miroir et libère la réservation
native au nouvel emplacement uniquement si le déplacement est confirmé.

À l’ouverture, [`reconcilierFichiersOrphelins`](../../../src/main/distant/transactions.ts)
rafraîchit le catalogue et inspecte le dossier des entretiens sans le réserver.
Sans candidat, aucune écriture de réservation ni création de corbeille. Si un
fichier paraît orphelin, le catalogue et le dossier sont relus sous réservation
avant de demander les droits sur les fichiers concernés. L’inventaire initial
n’autorise jamais un déplacement. Un retrait en cours reporte l’archivage.

`reservationsPour` crée une identité par réservation des opérations longues.
`autreOperationEnSuspens` vérifie les services dans l’ordre et exclut le suivi du
demandeur lors d’une reprise. Un suivi illisible, une garde retenue ou un envoi à
vérifier bloquent la reprise d’une réservation périmée. Les vérifications du miroir
et des cibles restent propres à chaque geste.

Les lots de valeurs ou de décisions textuelles travaillent entretien par
entretien, en réutilisant une session détenue ou un cycle court : acquisition,
lecture fraîche, mutation, publication conditionnelle et mise à jour du miroir.
Les échecs sont nommés sans annuler les réussites des autres sources.

Les opérations globales de pseudonymisation et de thématiques ont leurs propres
journaux et barrières de reprise. Ne pas les ramener à une boucle de PUT ou à
une compensation aveugle : un résultat inconnu doit d’abord être vérifié.
Voir [pseudonymisation](../traiter/pseudonymisation/fournisseurs.md) et
[thématiques](../traiter/thematiques/fournisseurs.md).

## Actualisation, médias et documents

- La vue Corpus actualise données et réservations chaque minute au premier plan.
  Le retour au premier plan rattrape une lecture absente ou vieille de plus d’une minute.
  Le retour d’un entretien et le bouton Actualiser n’attendent pas cette échéance.
  Les renouvellements et les publications des sessions restent indépendants de la fenêtre.
- Les consultations ne sont plus suivies. Les anciens fichiers `presence/` sont ignorés,
  sans suppression. Les réservations et annonces de règles dans `verrous/` restent nécessaires.
- `MiroirWebDAV.tirerCorpus` ouvre et actualise les textes sans téléchargement audio.
  Il contrôle les copies présentes, avec un inventaire par dossier pour ce tirage,
  et écarte les versions remplacées vers la corbeille du miroir. Le tirage complet
  de `MiroirDistant` reste distinct, notamment pour les médias du dépôt GitLab.
- `meta.audioDistant.taille` indique la taille en octets à la désignation. Elle provient
  de la liste du dossier ou du fichier envoyé, sans requête supplémentaire. La première
  fenêtre utilise uniquement la référence déjà chargée, sans inventaire ni appel distant.
  Pas de duplication dans `corpus.crp` ni de réservation du catalogue pour cette information.
- [AudiosNextcloud](../../../src/main/distant/audiosNextcloud.ts) vérifie un choix individuel
  sur le seul fichier demandé. Une différence de taille déclenche une confirmation.
  Seul le choix collectif inventorie les désignations du corpus local, les groupe par chemin
  et consulte les listes Nextcloud une fois par dossier nécessaire. Le bilan affiche le volume
  actuel et les indisponibilités avant confirmation. Le renderer choisit une demande et un rang,
  pas un chemin. Le fichier de l’entretien passe en premier.
  Chaque GET est conditionné par la version du bilan ; le fichier temporaire n’est installé
  qu’après contrôle du transfert et de la désignation. L’annulation conserve les copies terminées.
  Aucune édition ni écriture du catalogue n’est requise. La conversion en corpus local conserve
  son propre téléchargement des fichiers absents.
- Une association audio locale reste propre au poste dans `audio-locaux.json`.
  Elle référence le fichier sans publier son chemin dans les données partagées.
- Une référence média partagée et son accès local sont deux informations séparées.
  Pour une base WebDAV externe à un corpus GitLab, la lecture distante audio utilise
  le service de médias et ses contrôles de plages ; elle reste distincte du téléchargement
  proposé dans un corpus Nextcloud.
- Les documents du projet sont consultés directement sur WebDAV, sans miroir
  documentaire ni mutation par ce service ; voir [documents cadre](../preparer/docs-cadre.md).

Le client impose HTTPS, sauf boucle locale pour les bancs, refuse les redirections
et borne requêtes et transferts. Les copies binaires sont streamées et leurs
fichiers temporaires nettoyés en cas d’échec. Ne jamais désactiver TLS ou propager
les identifiants vers une URL reçue sans contrôle.

## Où intervenir et vérifier

| Responsabilité | Emplacement |
|---|---|
| Requêtes, conditions et transferts | `src/main/webdav/client.ts` |
| Contrat et deux providers | `src/main/verrous/` |
| Sessions et récupération | `src/main/distant/sessions.ts`, `journalSessionsWebDAV.ts`, `copiesDivergenceWebDAV.ts` |
| Badges et détection coopérative | `src/main/distant/observationVerrousWebDAV.ts` |
| Candidat et protection de l’envoi | `src/main/distant/referencesDefinitionsWebDAV.ts`, `gardePublicationWebDAV.ts` |
| Transactions et lots | `src/main/distant/transactions.ts`, `corbeilleWebDAV.ts` |
| Assemblage et exclusions de tirage | `src/main/distant/contexte.ts` |
| Actualisation | `src/renderer/composables/corpus/useDistantCorpus.ts` |
| Médias distants | `src/main/medias/`, `src/main/webdav/lectureMedia.ts` |

Tests mémoire : `test/webdav/session.test.ts`, `test/webdav/transactions.test.ts`,
`test/webdav/coordination.test.ts`, `test/webdav/gardePublication.test.ts`, `test/webdav/repriseEdition.test.ts`,
`test/webdav/verrous.test.ts`, `test/webdav/verrousFilesLock.test.ts` et
`test/distantRenderer.test.ts`. Tests réels des deux variantes :
`test/webdav/contrat-nextcloud.test.ts`, `test/webdav/scenario-deux-postes.test.ts`,
`test/webdav/scenario-e3b-divergence.test.ts` et `e2e/multi-utilisateur.e2e.ts`.
Préparer les bancs avant ces tests et respecter leur exécution séquentielle.

## Conversion local ↔ Nextcloud

`src/main/conversionCorpus.ts` copie le corpus ouvert dans un **nouveau** dossier,
sans jamais modifier l'original ; le renderer ouvre ensuite la copie par le parcours
habituel (`ouvrirCorpusWebDAV` ou ouverture d'un dossier local).

- La source est lue une seule fois par `lireSourceConversion` : entretiens illisibles
  ou opération de pseudonymisation inachevée refusent la conversion avant toute écriture.
- Vers Nextcloud : refus si le dossier existe déjà dans le parent, création de la
  racine (`PublieurCorpus.preparerRacine`), sonde des préconditions, puis envois en
  `If-None-Match: *`, `corpus.crp` en dernier. Les audios vont dans `medias/` et sont
  désignés par `audioDistant` ; le chemin local `audioRef` n'est pas publié.
  En cas d'échec, le dossier créé par la conversion est supprimé.
- Vers le poste : copie préparée dans un dossier voisin caché, puis renommée d'un coup.
  Les audios absents du miroir sont téléchargés ; `audioRef` désigne la copie sous
  `medias/`. Un audio impossible à récupérer est signalé dans le bilan, sans bloquer.
- Les documents du projet (`DocsPrepaProjet/`) sont copiés avec leurs sous-dossiers.
  Les dérivés locaux (formes d'onde, journal, `audio-locaux.json`) ne sont pas copiés.
- Le marqueur de corpus exemple n'est pas repris.
- Depuis un corpus GitLab, `copierVersLocal` reçoit un `AccesCorpusDistant` :
  les audios du dépôt passent par `TransfertGitLab`, ceux de la base média par WebDAV.
  Un corpus GitLab n'a pas de documents du projet à copier.
- Vers GitLab, voir `docs/dev/distant/gitlab.md` (conversion vers un projet vierge).

Interface : `ConversionCorpus.vue`, ouverte par le menu Corpus ou par le bouton ⇄
des récents de l'accueil. Tests : `test/conversionCorpus.test.ts` et `test/conversionGitLab.test.ts`.

## Connexion par le navigateur

La connexion à Nextcloud n'exige ni adresse WebDAV ni mot de passe saisi.
`connexionNavigateur.ts` suit le Login Flow v2 de Nextcloud : un POST sur
`/index.php/login/v2` renvoie l'adresse à ouvrir dans le navigateur et un jeton
de suivi, puis Sonal interroge le point de suivi jusqu'à la réponse (404 tant que
l'accès n'est pas autorisé, 200 une seule fois avec `loginName` et `appPassword`).
Les adresses renvoyées doivent rester sur l'origine saisie, et HTTP n'est admis que
sur l'hôte local. Le nom affiché sur la page d'autorisation vient de l'en-tête
`User-Agent` (« Sonal »).

- Le nom de connexion peut différer de l'identifiant des fichiers (e-mail, SSO) :
  l'adresse DAV utilise l'identifiant lu sur `/ocs/v2.php/cloud/user`.
- `parcoursNextcloud.ts` garde en mémoire du process principal une session par
  connexion (mot de passe compris, expiration après 30 min d'inactivité) ; le
  renderer ne voit qu'un identifiant de session. Il liste les dossiers par PROPFIND
  et repère `corpus.crp`.
- `serveursNextcloud.ts` réunit les serveurs fournis (`SERVEURS_NEXTCLOUD_DISTRIBUTION`,
  à compléter), les serveurs des comptes déjà enregistrés et ceux retenus dans
  `serveurs-nextcloud.json`. Un compte déjà enregistré sur le même site évite le
  navigateur.
- Une fois le dossier choisi, `webdav:choisirCorpus` et `webdav:creerCorpusDans`
  réutilisent `connecterWebDAV` et `creerWebDAV` : le coffre, les identifiants de
  corpus et les miroirs restent ceux de la saisie manuelle.
- Interface : `ConnexionNextcloud.vue`, partagé par « Ouvrir » et « Nouveau corpus
  distant ».

Tests : `test/webdav/connexionNavigateur.test.ts`,
`test/webdav/parcoursNextcloud.test.ts` et `test/connexionNextcloudRenderer.test.ts`.
