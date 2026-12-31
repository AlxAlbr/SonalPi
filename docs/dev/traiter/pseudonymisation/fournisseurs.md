# Pseudonymisation selon le fournisseur

Les moteurs de `src/shared/` décrivent les transformations métier. Le main leur
ajoute un protocole adapté au stockage local, à GitLab ou à WebDAV.

Toutes les capacités actuelles de pseudonymisation sont ouvertes sur les trois
fournisseurs : application dans les entretiens, renommage, dissociation,
suppression globale, ajout et retrait de variante. Chaque geste conserve toutefois
sa propre qualification et son propre journal ; la réussite d’un geste n’autorise
pas automatiquement les autres.

La matrice publique reste définie dans `src/main/politiqueGestes.ts` et
expliquée dans [gestes par fournisseur](../../distant/gestes.md).

Sans `paramsAnon.prioriteValidation`, Entrée valide un brouillon dans l’entretien,
quel que soit le fournisseur. Maj+Entrée inverse la portée. La lecture ne persiste
pas cette valeur de repli et ne remplace aucune préférence explicite.

## Cycle commun d’une opération globale

```text
lecture fraîche
→ inventaire complet
→ aperçu privé
→ consentement
→ revalidation
→ écritures gardées
→ contrôle final
→ installation ou reprise
```

Principes communs :

- le renderer ne fournit jamais les documents à publier ;
- les aperçus sont temporaires, liés au corpus et consommés à chaque tentative ;
- un refus ou un changement exige un nouvel aperçu et, si nécessaire, un nouveau
  consentement ;
- les réussites déjà prouvées ne sont pas compensées ni rejouées ;
- une issue inconnue bloque les envois suivants jusqu’à relecture ;
- les sources concurrentes ne sont jamais écrasées ;
- les journaux techniques restent privés au main et ne sont pas envoyés au
  renderer.

## Comparaison synthétique

| Sujet | Local | GitLab | WebDAV |
|---|---|---|---|
| Source de l’inventaire | fichiers du corpus | dépôt publié à un SHA | serveur et ETags forts |
| Protection d’écriture | empreintes et transaction fichiers | baux, gardes de commit et barrières | verrous, `If-Match` et barrières |
| Publication | remplacements locaux ordonnés | commits courts ciblés | PUT conditionnels ciblés |
| Atomicité multi-fichiers | transaction reprenable | non | non |
| Preuve d’un succès incertain | état du journal et fichiers | commit unique et octets attendus | relecture de l’image exacte |
| Copie locale distante | sans objet | miroir après preuve serveur | miroir après preuve serveur |
| Reprise | journal local | journal spécialisé | journal spécialisé |

## Local

Les opérations globales locales utilisent les fichiers du corpus comme autorité.
Elles préparent toutes les transformations avant le premier remplacement, puis
écrivent les entretiens ciblés avant `corpus.crp`.

`.transaction-fichiers.json` conserve les images nécessaires à une reprise
idempotente. Sa version dépend de l’opération afin que la lecture puisse
redériver précisément la seule transformation autorisée.

Avant la finalisation, le service recontrôle :

- les empreintes des sources ;
- les membres non ciblés ;
- les fichiers déjà acquis ;
- l’absence de nouvelle référence ou de nouveau choix incompatible.

Les opérations globales demandent en principe la fermeture des sessions locales.
Le raccourci depuis l’entretien automatise cette contrainte lorsque seul
l’entretien courant est concerné : sauvegarde, fermeture technique, opération et
réouverture.

Une interruption conserve le journal. Il ne faut pas le supprimer pour débloquer
artificiellement le corpus : la reprise doit soit confirmer les acquis, soit
signaler la source concurrente.

Services principaux :

- `src/main/renommagesAnon.ts` ;
- `src/main/dissociationsAnon.ts` ;
- `src/main/suppressionsAnon.ts` ;
- `src/main/retraitsVarianteAnon.ts`.

## GitLab

GitLab lit le corpus et ses membres publiés, jamais le miroir comme autorité de
préparation. Le renommage, la dissociation, la suppression d’une règle et le
retrait de variante utilisent des commits courts : définition ou barrière,
puis une cible à la fois, puis contrôle et finalisation. Le retrait d’alias
reste une publication atomique.

Les sessions non ciblées peuvent rester ouvertes. Une cible ouverte, tenue,
modifiée ou devenue inaccessible est différée plutôt que fermée de force.

Les gardes principales sont :

- bail du corpus pour les changements de définition ;
- bail d’un entretien au moment de sa publication ;
- `last_commit_id` et contenu attendu ;
- barrière publiée pour dissociation, suppression ou retrait de variante ;
- contrôle final de tout le membership.

**Ajout de variante ou d’alias.** `executerDefinitions` lit et réserve le seul
catalogue. Aucun inventaire des entretiens n’est nécessaire.

**Retrait d’alias.** L’[aperçu](../../../../src/main/retraitAliasDistant.ts)
s’appuie sur les correspondances. La taille du bilan permet de refuser un lot
forcément trop grand avant de prendre un droit. Elle ne remplace jamais le
contrôle du nombre d’actions et des octets du plan calculé sur GitLab.

Sous le droit du catalogue, [la transaction](../../../../src/main/gitlab/transactions.ts)
relit `corpus.crp` et vérifie chaque membre au même commit. Pour les petits
textes publiés déjà en mémoire, une requête `HEAD` donne l’empreinte SHA-256,
le dernier commit du fichier et son mode exécutable. Si l’empreinte manque ou
diffère, le fichier est téléchargé sur ce commit. Sans copie ou au-delà de
1 Mio, le téléchargement est direct. Un refus d’accès bloque l’opération.
Le recalcul compare l’ensemble des textes et le catalogue à l’accord initial.
Le commit protège aussi les non-cibles, mais seuls les entretiens modifiés et
le catalogue sont réservés. La vérification d’un envoi incertain reste séparée
et n’utilise pas le cache. [Tests des gardes, limites et reprises](../../../../test/gitlab/retraitAliasAnon.test.ts).

**Renommage d’un pseudonyme.** Avant la définition puis après le lot,
`CorrespondancesGitLab.lireControle()` résout la tête de branche et lit directement
le catalogue à ce commit. `ouvrirBilanGitLab()` compare les textes publiés en
mémoire avec l’arbre de ce même commit. Le nom de fichier, l’identifiant du blob
mémorisé et celui recalculé sur les octets doivent correspondre. Sans preuve,
le lecteur télécharge le fichier à ce commit. Si l’arbre manque, il les relit tous.
Une source illisible bloque le départ ou empêche de conclure au succès final.

Les deux inventaires recalculent tous les usages. Chaque cible est toujours
relue directement sous son bail avant publication. Le contrôle final peut
alimenter l’aperçu suivant, jamais prouver un envoi incertain. Aucun contrôle
ne lit les fichiers de travail. En reprise, la préparation, le contrôle avant
poursuite et le contrôle final relisent directement tous les membres.
[Tests des contrôles et reprises](../../../../test/gitlab/renommagesAnon.test.ts).

**Dissociation, suppression et retrait de variante.** Avant la protection du catalogue
puis avant son retrait, [le lecteur commun](../../../../src/main/gitlab/correspondances.ts)
réexamine tous les membres au commit courant. Hors reprise, il peut réutiliser les
textes publiés après les mêmes vérifications que pour le renommage. Une cible reste
relue directement sous son droit. Au contrôle final, toute cible confirmée encore
membre est téléchargée directement, même si son contenu semble inchangé : son
`last_commit_id` et son mode exécutable servent à protéger le commit final.
Ces métadonnées ne viennent ni du cache ni d’une seconde lecture du même fichier.
En reprise, la préparation et les deux contrôles lisent tous les textes directement.
Une source manquante ou un nouvel usage ne permettent pas de conclure au retrait.
[Tests des contrôles et des gardes](../../../../test/gitlab/suppressionsAnon.test.ts).

Chaque opération longue possède un journal spécialisé, par exemple :

- `.renommage-anon-gitlab.json` ;
- `.dissociation-anon-gitlab.json` ;
- `.suppression-anon-gitlab.json` ;
- `.retrait-variante-anon-gitlab.json`.

Le [journal de renommage GitLab](../../../../src/main/gitlab/journalRenommageAnon.ts)
conserve les copies avant et après dans `.renommage-anon-gitlab.plan-<empreinte>.json`.
La progression contient les résultats et les octets exacts de l’envoi à vérifier,
date comprise. Le plan et la progression courante ne peuvent dépasser 128 Mio ensemble.
Les copies sont recalculées à la lecture et à chaque nouvel accord. Entre les envois,
les textes restent immuables et la version des deux fichiers est contrôlée.
Les suivis monolithiques restent lisibles. Un changement d’accord ou une clôture
ne supprime l’ancien plan qu’après remplacement durable de la progression.
Une panne d’écriture interrompt le lot ; la reprise vérifie tout envoi en attente.

Les [trois retraits GitLab](../../../../src/main/gitlab/journalRetraitAnon.ts)
utilisent aussi le stockage en deux fichiers. Le plan privé garde la demande,
le catalogue initial, les copies immuables des cibles et leurs bilans.
Le fichier principal conserve la progression, les cibles différées ou retirées,
l’état de la protection du catalogue et l’intention exacte du commit en attente.
Chaque geste vérifie sa transformation à la lecture et au nouvel accord.
La progression contrôle les choix, les versions des fichiers et l’envoi courant.
Une écriture impossible interrompt tout le lot. Un nouvel accord ne remplace
l’ancien plan qu’une fois la nouvelle progression enregistrée. La confirmation
du retrait final ne suffit pas pour supprimer le plan : le miroir doit aussi
être à jour. La relecture récupère les sources actuelles sans republier les acquis.
Les [tests de migration et de panne](../../../../test/gitlab/journauxRetraitsAnon.test.ts)
couvrent les anciens suivis monolithiques et les intentions non résolues.

Le journal de publication commun apporte séparément la preuve d’un commit. Une
réponse perdue est reconnue par l’identifiant de publication, les actions et les
octets attendus ; elle ne provoque pas un second commit.

Une nouvelle instance peut reconnaître un commit, mais ne déduit jamais du
journal qu’elle possède encore les baux de l’ancienne instance. Les droits
persistants sont conservés et le produit refuse de les voler ou de les libérer
sans provenance vivante.

Certaines finalisations gardent les versions des entretiens déjà acquis dans le
commit de retrait. La limite courante du publieur GitLab est alors présentée dans
l’aperçu ; elle ne constitue pas une limite métier du nombre d’entretiens que le
scan peut lire.

Services principaux : `src/main/gitlab/*Anon.ts` et leurs fichiers
`journal*Anon.ts`.

## WebDAV

WebDAV prépare depuis le serveur et exige des ETags forts. Le miroir local ne sert
jamais de source de secours pour autoriser une mutation.

### Occurrences dans un entretien ouvert

Le catalogue définit la règle, ses alias et les pseudonymes proposés. Dans la
transcription, une annotation peut masquer un passage ou le laisser en clair
(exception). Une exception peut mémoriser le choix précédent. « À pseudonymiser »
est un résultat du [repérage](../../../../src/shared/entretien/anon/classification.ts),
pas un troisième état enregistré. Retirer une décision rend le passage disponible
au repérage si le texte correspond toujours et qu’aucune autre décision ne le couvre.

Partager une règle depuis un entretien rattache les décisions choisies dans cet
entretien. Dans les autres, le repérage propose les passages une fois les règles
actualisées. Aucune annotation n’est ajoutée sans décision ou application explicite
en lot. Recalculer le repérage local ne télécharge pas le catalogue distant.

Lors d’un partage explicite, `reglePourPartage` vérifie la règle connue du miroir
sur le serveur, sans réservation. Si tous les alias et pseudonymes locaux sont
couverts et que la catégorie locale éventuelle correspond, la promotion évite
`regleAnonCreer`. Une variante supplémentaire, même en tête, n’est pas appliquée.
Les choix restent attachés à chaque passage, exceptions comprises. Cette première
vérification ne remplace ni l’annonce d’usage ni les contrôles à la publication.

En édition ordinaire, le [comparateur](../../../../src/main/distant/occurrencesAnonWebDAV.ts)
compare les décisions à celles déjà publiées **dans cet entretien**. En coopératif
et en natif avec prise identifiable et changement de version, tous les gestes
ci-dessous peuvent se passer de réservation du catalogue. Seuls ceux qui peuvent
ajouter une cible à un retrait ou à un renommage nécessitent une annonce.

| Geste | Sans annonce |
|---|---|
| Gérer une décision ou une déclaration propre à l’entretien | Oui, sans changer la règle commune remplacée. |
| Rattacher la première décision à une règle existante, y compris depuis une déclaration locale | Non, même pour une exception. |
| Retirer une décision liée ou laisser en clair en conservant le choix | Oui. Le retrait de variante tient déjà compte du choix mémorisé. |
| Pseudonymiser de nouveau ou changer de pseudonyme actif | Si cette règle a déjà un usage actif du pseudonyme choisi parmi les annotations publiées conservées. Le renommage ne vise pas les exceptions. |
| Modifier le choix mémorisé d’une exception | Si cette règle utilise déjà le choix dans une décision active ou une exception conservée. |
| Traiter un nouveau passage avec une règle commune | Mêmes conditions sur le choix, et le même alias doit déjà être lié à cette règle sur un passage conservé. Un autre alias peut être retiré séparément. |

Deux auteurs peuvent [annoncer la même règle](../../distant/webdav.md#publication-des-entretiens)
sans attendre l’autre. Si le retrait a déjà commencé, une nouvelle décision sur
cette règle peut devoir attendre. Si la décision est en cours d’envoi, le retrait
s’arrête avant de modifier les données : refaire le bilan après publication.
La suppression simple d’une règle inutilisée vérifie les envois et relit les
entretiens publiés sans les réserver. Une seule décision liée suffit pour la refuser.
Elle ne se transforme jamais en suppression globale.

Sans garantie d’invalidation des anciens envois, les gestes nécessitant une annonce
réservent le catalogue à la place. Une révision contenant aussi un geste protégé
reste protégée en entier. Dans tous les cas, [relire les règles et les protections](../../../../src/main/distant/referencesDefinitionsWebDAV.ts)
avant l’envoi. Pour un lien nouveau, contrôler aussi le nom couvert : après le
retrait d’un alias, la règle et le pseudonyme peuvent encore exister. Une nouvelle
décision devenue invalide ne part pas et la saisie reste à corriger. Une simple
correction de texte peut déplacer une décision mais la modification de l’extrait
lié reste protégée. L’application en lot sur des entretiens fermés ne passe pas
par ce comparateur.

[Concurrence simulée](../../../../test/webdav/famillesPublications.test.ts),
[premiers liens simultanés](../../../../test/webdav/suppressionDefinitions-nextcloud.test.ts) et
[retrait concurrent sur Nextcloud](../../../../test/webdav/retraitsVarianteAnon-nextcloud.test.ts).

### Opérations globales WebDAV

Le protocole habituel est :

1. lire le corpus et tous les membres nécessaires ;
2. relire le corpus pour vérifier la stabilité de l’inventaire ;
3. acquérir le droit corpus, puis celui d’une cible ;
4. revalider les octets et ETags ;
5. enregistrer l’intention ;
6. envoyer un PUT avec `If-Match` ;
7. confirmer durablement avant d’installer le miroir.

WebDAV ne fournit pas d’atomicité commune à plusieurs fichiers. Un lot peut donc
être partiellement publié. Les succès confirmés restent acquis et la reprise ne
traite que les éléments restants.

Le **renommage, la dissociation, la suppression et le retrait de variante**
partagent `distant/inventaireAnonWebDAV.ts`. Lors d’une nouvelle opération,
ils refont deux inventaires complets sous réservation du corpus : avant la première
publication et après le traitement des cibles. Les cibles sont téléchargées à chaque fois.
Les autres textes publiés en mémoire peuvent être réutilisés si le dossier confirme
leur version et leur droit de lecture. `verifierVersionsPublieesWebDAV()` applique les
[mêmes précautions que pour les locuteurs](../locuteurs/fournisseurs.md#corrections-webdav-depuis-le-corpus),
notamment sur deux écritures de même taille dans la même seconde. Une seconde
consultation du dossier vérifie les textes réutilisés après la lecture des cibles.
Au moindre doute, le service relit le fichier. Chaque geste garde sa politique de
maintien des droits, appelée aux étapes de contrôle et avant chaque téléchargement,
pas pour chaque texte en mémoire.

Un nouvel usage avant la première publication exige un nouvel accord. Si le contrôle
final révèle un nouvel usage ou reste incomplet, le lot reste partiel. Le renommage
a déjà publié sa définition. Les trois autres gestes conservent au contraire la règle,
ses variantes et la barrière : aucun retrait tant que l’absence d’usage n’est pas établie.
Les lectures sous le droit de chaque cible, la confirmation après envoi et les inventaires
de reprise restent indépendants de cette optimisation. Le cache ne prouve jamais le succès d’un envoi.

**Supprimer partout, dissocier et retirer une variante.** Sur WebDAV, les deux
premiers gestes ciblent tous les entretiens ayant un lien publié à la règle. Le
[retrait de variante](../../../../src/main/distant/retraitsVarianteAnonWebDAV.ts)
ne cible que le choix retiré, y compris dans une exception. La variante conservée
seule ne suffit pas. Pour une nouvelle opération, l’aperçu observe les seules cibles et ne délivre pas d’accord utilisable si l’une est occupée. À partir de
trois cibles, le dossier fournit les détenteurs natifs ou la liste des réservations
coopératives dont il faut lire le contenu. Si cette consultation échoue, chaque
cible est interrogée séparément. Une absence dans la liste ne vaut jamais autorisation.
Après confirmation, les trois services réservent le catalogue puis
[les cibles par identifiant](../../../../src/main/distant/ciblesRetraitWebDAV.ts).
La [suppression](../../../../src/main/distant/suppressionsAnonWebDAV.ts) et la
[dissociation](../../../../src/main/distant/dissociationsAnonWebDAV.ts) gardent le catalogue
entre étapes. Le retrait de variante le rend et le reprend à chaque étape.
Une édition locale, récupérable ou distante suffit à refuser le démarrage. Le refus
`bloque` nomme les entretiens indisponibles et les titulaires connus, sans modification,
barrière ni lot partiel. Une restitution non confirmée est signalée séparément.

L’inventaire et les données consenties sont revérifiés avant engagement. La lecture
de chaque cible faite à cette étape, sous réservation, sert de référence pour la
comparaison des octets et de la version juste avant son envoi. Ni l’aperçu ni la
copie de travail ne la remplacent. Avec la confirmation et l’inventaire final,
cela représente quatre téléchargements par cible. Les droits sont contrôlés
avant engagement puis juste avant l’envoi concerné, après inscription au journal,
sans contrôle réseau supplémentaire au début de chaque étape de lecture. Les droits
encore nécessaires sont renouvelés à l’approche de leur échéance. Chaque cible est
rendue après son traitement, sauf envoi à vérifier. En natif, la date du droit et le
compte sont contrôlés, mais le serveur ne distingue pas deux postes du même compte.
En coopératif, `verifierDetention` compare compte, poste, session, date de prise et nature
avec l’écriture du fournisseur, pas avec un badge ou une autre observation.
Un arrêt avant la création du lot peut laisser plusieurs réservations sans aucun
retrait engagé. En coopératif, le même compte sur le poste d’origine peut alors
préparer à nouveau le même type de retrait. L’aperçu n’écrit rien. Après nouvel
accord, le [fournisseur](../../../../src/main/verrous/providerPutConditionnel.ts)
relit chaque réservation abandonnée, contrôle sa signature puis la remplace sous
condition. Ce parcours ne reprend pas une édition individuelle. En natif, une
réservation persistante continue de bloquer la cible, même pour le même compte.

Après interruption d’un retrait déjà engagé, la reprise conserve le bilan des
acquis, le consentement pour la suite et les protections antérieures. L’acquisition
préalable ne garantit pas une transaction atomique en cas d’incident.

**Retrait d’alias.** L’aperçu passe par `CorrespondancesWebDAV`. La publication
passe par les corrections de locuteurs, pas par le protocole de retrait de variante.
L’empreinte porte sur le corpus et toutes les données publiées. Toute divergence
avant le premier envoi exige un nouvel aperçu. Le service vérifie les versions des
non-cibles avant et après réservation et relit les cibles sous leur droit. Les
entretiens sont publiés avant le catalogue. Juste avant de retirer l’alias,
`lireInventaireRetraitWebDAV()` vérifie à nouveau tous les membres, y compris les
non-cibles. À la reprise, aucun texte de ce contrôle ne vient du cache. Si un
passage utilise encore l’alias ou qu’un entretien manque, le retrait reste suspendu.
Un ajout de variante ou d’alias ne consulte que le corpus et sa réservation.

Une réponse perdue est reconnue uniquement si une relecture retrouve exactement
l’image envoyée. Retrouver l’image originale ne prouve pas que le PUT a été
refusé : le résultat reste indéterminé et aucun rejeu n’est autorisé.

Une relance n’hérite pas des droits du processus arrêté. La reprise dépend du
type de réservation :

- **Fichier de réservation** (corpus sur les deux bancs, entretiens sur le banc B) :
  une opération autorisée peut reprendre une réservation abandonnée par ce poste
  (expirée ou posée avant le lancement actuel). Elle vérifie la signature et
  remplace la version lue sous condition, avec une nouvelle session. Rendre une
  réservation consiste à la marquer `libre`, pas à supprimer son fichier. À
  l’ouverture, une fois les opérations en suspens résolues, le poste peut ainsi
  rendre sa propre réservation du corpus laissée par un ajout de variante.
- **Verrou natif Nextcloud** (entretiens sur le banc A) : le compte ne permet pas
  de distinguer deux postes. Si la vérification exige ce verrou et qu’il est
  encore détenu, elle reste bloquée. Dans les scénarios d’interruption, seul le
  banc le rend après avoir vérifié l’arrêt du processus synthétique, le détenteur
  et l’état inchangé du verrou et du fichier.

La reconnaissance d’un retrait de variante relit l’envoi sans reprendre les
verrous. Après un nouveau bilan et un nouvel accord, seules les cibles restantes
sont publiées. Un verrou sur un entretien déjà traité n’est pas levé pour finir le lot.

Services principaux : `src/main/distant/*AnonWebDAV.ts` et leurs journaux
spécialisés.

### Journaux du renommage et des retraits WebDAV

Le renommage, la dissociation, la suppression et le retrait de variante utilisent
`JournalAvecPlanWebDAV`. Chaque journal lit encore son ancien suivi monofichier v1.
La prochaine écriture le convertit au format privé v2, sans changer le format du corpus.
Exemple pour le renommage :

- `.renommage-anon-webdav.plan-<empreinte>.json` contient la demande, le corpus,
  la règle et les copies consenties de chaque cible. Le service reconstitue et
  valide le résultat métier à la création du plan et à la relecture du suivi.
- `.renommage-anon-webdav.json` référence ce plan et conserve la progression,
  les acquis, les cibles nouvelles ou retirées et les octets exacts de l’envoi à
  vérifier. Le contrôle de cet envoi tient compte de la date de publication et
  de la mise en forme, sans réécrire les autres entretiens.

Le plan est durable avant la progression et tous deux avant le premier envoi.
Leur taille cumulée reste limitée à 128 Mio. Pendant l’application, le service
vérifie que les copies et les fichiers privés n’ont pas changé. Avant de rendre
les droits, il contrôle la version des fichiers du dernier état durable sans
recharger le lot. Une confirmation non enregistrée laisse l’envoi à vérifier.
Un nouvel accord peut remplacer le plan à la reprise. L’ancien plan n’est
supprimé qu’après remplacement durable de la progression, clôture du lot ou
abandon confirmé d’une suppression.

Pour les trois retraits, `JournalRetraitWebDAV` sépare les copies et bilans par
entretien des états de progression. Chaque journal spécialisé vérifie sa propre
barrière, ses transformations et les conditions du retrait final. Les fichiers
privés portent le préfixe `.dissociation-anon-webdav`, `.suppression-anon-webdav`
ou `.retrait-variante-anon-webdav`. Si le retrait final est acquis mais que le
miroir reste à actualiser, le plan est conservé jusqu’à cette actualisation.
La relecture réinstalle les sources courantes sans republier les entretiens.

## Suivi, miroir et ouverture

Un journal incomplet est validé avant le premier tirage du miroir. Selon son état :

- les cibles restantes sont exclues des ouvertures et des tirages ;
- les sources déjà acquises peuvent être réinstallées depuis leur version serveur
  actuelle ;
- une issue inconnue exige une relecture sans envoi ;
- une reprise ordinaire exige un inventaire frais et un nouveau consentement.

La panne d’installation du miroir après une publication confirmée est un succès
serveur incomplet localement, pas une raison de rejouer la publication.

Le renderer ne voit que les identifiants de cibles, états, compteurs et motifs de
blocage. Les avant/après natifs et les tables de correspondance restent privés.

## Import ciblé de correspondances

L’import ciblé possède son propre protocole, car il peut modifier des définitions
et les libellés de locuteurs d’entretiens explicitement choisis. Il ne pose
aucune annotation textuelle et ne réassigne pas les liens de personnes.

En local, les empreintes du corpus et des fichiers sont recontrôlées et les
sessions ciblées doivent être fermées. Toutes les copies sont préparées avant
le journal durable de remplacement. La reprise accepte uniquement les états
avant ou après connus, sans écraser une modification extérieure.

Sur GitLab, « Import règles » distingue deux parcours dès le décodage de la table :

- des règles communes seules (V1 ou V2) demandent uniquement le catalogue publié ;
- la présence d’une définition locale ou d’un locuteur déclenche l’inventaire
  des entretiens au même commit que le catalogue. Le bilan signale les membres
  indisponibles. L’utilisateur doit choisir et confirmer ses seules cibles.

La limite de **124 entretiens distincts** ne dépend pas du nombre de lignes.
L’inventaire ciblé est limité à 64 Mio, l’envoi à 250 actions et 2 Mio. Avant
réservation, les textes en mémoire conformes aux empreintes de l’aperçu servent
à calculer un minimum pour les seuls documents à modifier. Ce calcul peut
écarter un lot trop gros, jamais autoriser l’écriture. Sans preuve suffisante,
les contrôles complets restent décisifs.

L’[import ciblé](../../../../src/main/gitlab/correspondances.ts) réserve le
catalogue puis les cibles triées par identifiant. Les sessions locales ou
récupérables des cibles sont refusées. Le catalogue est relu et chaque cible
est contrôlée au même commit. Le [lecteur](../../../../src/main/gitlab/bilanGitLab.ts)
vérifie les octets en mémoire avec l’empreinte SHA-256 fournie par GitLab.
Sans preuve, lecture directe ; en cas de refus d’accès, arrêt du groupe.
Le format natif et la conformité à l’aperçu sont toujours vérifiés.

Définitions et cibles sont publiées dans **un seul commit gardé** après
[contrôle des limites](../../../../src/main/gitlab/publication.ts). Un entretien
sélectionné mais inchangé reste protégé sans être réécrit. Seuls les contenus
confirmés et installés remplacent les textes du bilan ; le prochain aperçu
vérifie à nouveau les versions. Une issue inconnue exige la réconciliation
avant un nouvel import ; une panne d’installation du miroir après confirmation
exige un tirage, pas un second commit.

Sur WebDAV :

- l’inventaire vient du serveur ;
- le corpus puis les entretiens sont verrouillés dans un ordre stable ;
- les définitions sont publiées avant les entretiens ;
- chaque PUT utilise `If-Match` ;
- le journal `.correspondances-webdav.json` enregistre la progression avant et après chaque envoi ;
- une reprise revalide tout le plan avant de publier les fichiers restants.

Dans le même contexte WebDAV, l’aperçu peut retrouver les textes publiés lors
[d’une analyse thématique](../thematiques/fournisseurs.md#lectures-des-aperçus-distants).
Il relit le catalogue avant et après l’inventaire et vérifie les droits de
lecture et les versions dans le dossier des entretiens. Si la vérification ne
suffit pas et que la lecture directe échoue, l’entretien est indisponible :
aucune proposition ne vient du texte précédent ou du brouillon local.

Un autre compte sur le même dossier partagé ouvre son propre client et son
propre miroir. Les copies vérifiées de ce miroir peuvent servir dès son premier
aperçu. `TablesCorrespondance` refuse un jeton associé à un autre `CorpusStore` ;
`CorrespondancesWebDAV.appliquer()` refuse également une sélection déjà préparée
pour cet autre corpus, avant toute réservation.

Les limites de sélection, d’inventaire et de journal sont contrôlées dans
`src/main/distant/correspondancesWebDAV.ts` et
`src/main/distant/journalCorrespondancesWebDAV.ts`. Le suivi public ne transmet
ni les copies avant/après ni la table d’origine ; celles-ci restent privées.
L’import ciblé reste distinct des opérations globales sur les règles.

Le [journal v2](../../../../src/main/distant/journalCorrespondancesWebDAV.ts)
utilise le même [stockage privé](../../../../src/main/distant/journalAvecPlan.ts)
que les retraits de pseudonymes, mais conserve les règles de l’import :

- `.correspondances-webdav.plan-<empreinte>.json` contient le bilan prévu, les
  chemins et les octets exacts avant et après import, catalogue compris. Le plan
  est écrit une seule fois. La progression ordonne les mêmes fichiers et conserve
  leurs états et leurs versions, sans recopier les transcriptions.
- Les copies sont validées à la création et à la relecture. Chaque mise à jour
  vérifie que le plan et les fichiers de suivi n’ont pas changé. Plan et
  progression courante se partagent les 64 Mio, indépendamment des 32 Mio
  d’inventaire et de la limite de 100 entretiens sélectionnés.
- Une reprise confirmée peut actualiser les versions sous réservation après
  contrôle de tout le lot, jamais étendre la sélection. Un suivi v1 reste lisible
  et n’est remplacé qu’une fois le plan écrit. Si la mise à jour du miroir ou le
  contrôle final échoue, le plan reste disponible. Après clôture, le journal
  conserve le bilan sans les copies, pour répondre à une nouvelle demande sur
  la même opération sans recommencer l’import.

Le [banc de dimensionnement](../../../../test/dimensionnement/mesures.test.ts)
sépare l’aperçu sur tout le corpus et la publication des seuls entretiens choisis.
Il compte le plan et chaque remplacement de la progression, y compris après perte
de réponse. Les contrôles réseau sont distincts des écritures locales.

### Contrôles de l’import avant chaque publication WebDAV

`CorrespondancesWebDAV` commence par télécharger la sélection sous réservation.
Ces lectures ne sont valables que pour cette tentative, jamais depuis un aperçu
ou un miroir. Avant chaque envoi, le catalogue et la cible sont lus directement,
la cible en dernier. Les autres fichiers, succès compris, restent contrôlés :
une consultation du dossier remplace plusieurs téléchargements si la lecture est
autorisée et que version forte, taille et date déjà stable concordent. Sinon,
le fichier est relu. Un envoi invalide immédiatement la lecture de sa cible.
La reprise et la clôture relisent directement tout le lot. La reprise utilise les
versions ainsi vérifiées pour remettre les succès dans le miroir sans nouveau GET.

[Réservations de l’import](../../../../src/main/distant/reservationsImportWebDAV.ts) :
le premier envoi renouvelle tous les droits. Ensuite, le corpus, le fichier à écrire
et les droits proches de leur échéance sont toujours renouvelés individuellement.
Si au moins trois autres droits peuvent être contrôlés ensemble, une consultation
non mise en cache vérifie les permissions de lecture et d’écriture :

- Pour un verrou natif, Nextcloud doit confirmer le détenteur et une durée restante
  suffisante, calculée avec l’heure du serveur, ou une durée illimitée.
- Pour un fichier de réservation, la première réutilisation exige une lecture de la
  signature et des octets écrits par ce poste. Les contrôles suivants comparent la
  version, la taille et la date stable. Tout renouvellement invalide cette preuve.

Une liste ne prolonge jamais un droit. Une preuve incomplète impose le contrôle
individuel ; une signature étrangère ou un renouvellement refusé interrompt le lot.
Les sessions locales et la marge avant expiration restent contrôlées avant l’envoi.

Code principal :

- `src/main/distant/correspondancesWebDAV.ts` ;
- `src/main/gitlab/correspondances.ts` ;
- `src/shared/corpus/importCorrespondancesEntretiens.ts`.

## Tests

Les tests sont répartis selon le même découpage :

- moteurs purs : `test/*Anon.test.ts` ;
- transaction locale : `test/*AnonLocal.test.ts` ;
- GitLab : `test/gitlab/*Anon*.test.ts` ;
- WebDAV en mémoire et Nextcloud réel : `test/webdav/*Anon*.test.ts` ;
- parcours produit : `e2e/*anon*.e2e.ts` et
  `e2e/correspondances-webdav.e2e.ts`.

Les scénarios distants vérifient notamment les publications partielles, réponses
perdues, relances, verrous persistants, sessions concurrentes et absence de rejeu.
