# Travailler à plusieurs sur un corpus distant

Ce guide décrit le fonctionnement multi-utilisateur de SonalPi2 quand un corpus est ouvert
en **distant** (serveur Nextcloud/WebDAV, ou projet GitLab). Pour CRÉER un corpus directement sur le serveur et
le partager à l'équipe, voir [corpus-distant.md](corpus-distant.md). Il complète [la migration SonalPi1](migration-v1.md).

## Ce que chaque fournisseur sait faire

Les deux fournisseurs distant ne proposent pas les mêmes gestes : ce que l'un sait
garder cohérent, l'autre non. L'interface grise ce qui n'est pas possible, et le
refus porte toujours un nom — l'absence d'un bouton n'est jamais la seule protection.

| Geste | Nextcloud | GitLab |
|---|---|---|
| Thèmes, variables et modalités, catégories de note, tableau de bord, pseudonymisation | oui | oui |
| Recueils, cas, familles et attributs | oui | oui |
| Renommer un entretien, le trier par ordre d'ajout ou alphabétiquement | oui | oui |
| Tri par dernière modification ou par longueur | oui | oui, quand aucun entretien n'est tenu |
| Suppression d'un thème, d'une variable, d'une modalité, d'une catégorie de note, d'une règle | oui | oui, après décompte des usages publiés |
| Supprimer un entretien | oui | oui |
| Créer ou importer un entretien, l'éditer sous session | oui | oui |
| Valeurs dans la table de données, application de la pseudonymisation | oui | oui |
| Audio ou SRT d'un entretien fermé | oui | non |
| Liste des locuteurs, interventions, statistiques et détails | oui | oui |
| Corrections des locuteurs depuis le corpus | oui, après fermeture des éditions, avec suivi des interruptions | oui, après fermeture des éditions et dans les limites du corpus pris en charge |
| Renommer un locuteur dans ses entretiens depuis l’entretien ouvert | oui, après enregistrement des saisies et fermeture des autres éditions | oui, après enregistrement des saisies et fermeture des autres éditions |
| Créer un locuteur indépendant en saisissant son nom dans l’entretien | oui, sans fermer les autres éditions | oui, sans fermer les autres éditions |
| Confirmer un rapprochement depuis l’entretien ouvert | oui, après fermeture des autres éditions | oui, après fermeture des autres éditions |
| Notes du corpus, annulation d'une action du journal | non | non |
| Médias partagés, documents du projet | oui | non |

Sur Nextcloud, un audio importé dans un entretien (création avec audio, « Assigner un audio »
ou remplacement depuis l'entretien ouvert) est aussi **envoyé sur le serveur**, dans le
dossier `medias/` du corpus, puis relié à l'entretien : les autres membres le reçoivent à leur
prochaine actualisation. L'envoi se fait en arrière-plan ; un fichier déjà présent sous le même
nom n'est jamais écrasé, l'audio est alors envoyé sous un nom voisin (`voix-2.wav`). Si l'envoi
échoue, un message l'indique et l'audio reste utilisable sur votre poste.

Une commande refusée par le fournisseur le dit explicitement, même appelée
directement : une interface grisée n'est pas la garde.

Chaque modification des définitions part dans un **commit unique** qui porte le
fichier du corpus, la nouvelle version et le droit de modification. Deux collègues
peuvent donc ajouter chacun un thème en même temps sans jamais s'écraser. Une
commande qui ne change rien n'écrit pas de commit.

Sur GitLab, une suppression vérifie toutes les versions publiées des entretiens.
Une session déjà ouverte ne peut pas republier ensuite une référence supprimée :
la publication est refusée, mais le candidat local reste éditable afin de retirer
la référence et de publier à nouveau.

Sur les deux fournisseurs, une valeur ou une pseudonymisation saisie depuis une vue
corpus prend un verrou bref sur chaque entretien fermé, un par entretien. Sur
GitLab, le même commit garde aussi les définitions sans les modifier : une
variable, une modalité ou une règle supprimée pendant l'opération fait refuser cet
entretien, sans bloquer les suivants. Si l'entretien est déjà ouvert par vous, sa
session existante est réutilisée et c'est elle qui publie.

Un entretien fermé suivi par un autre poste s'affiche avec 🔒, et sa ligne n'est
pas modifiable. Le badge est indicatif : c'est la tentative d'écriture qui vérifie
le verrou, et une ligne sans badge est réellement essayée. Un entretien indisponible
n'empêche pas les autres entretiens du même lot d'être modifiés.

Sur GitLab, supprimer un entretien ferme d'abord votre session sur lui — le
travail non publié est d'abord enregistré — puis prend deux verrous, celui du
corpus et celui de l'entretien. Un seul commit retire l'entretien du corpus et
déplace son fichier JSON dans le dossier `corbeille/` **du dépôt**, d'où il reste
consultable dans l'historique. Vos sauvegardes et vos images de forme d'onde sont
archivées **sur votre poste**, dans sa corbeille locale ; les audios référencés ne
bougent pas. La suppression **n'est pas annulable** depuis le Journal du corpus, ni
locale ni distante.

Si un collègue tient l'entretien, la suppression est refusée en le nommant, et
rien n'est modifié. Si l'entretien est repris entre-temps par un autre poste, la
suppression s'arrête également sans rien modifier.

## Le principe en trois phrases

- Le serveur garde les fichiers du corpus ; votre poste en garde une **copie de travail** (le
  miroir) mise à jour automatiquement.
- Pour modifier un entretien, il faut en tenir le **verrou** : une seule personne édite à la
  fois, les autres voient « 🔒 tenu par X » et ouvrent en lecture seule.
- Les définitions (thèmes, variables, règles d'anonymisation) se modifient par **transactions
  courtes** qui ne s'écrasent jamais — deux collègues peuvent ajouter chacun leur thème en même
  temps.

## Les badges que vous verrez

| Badge | Signification | Ce que vous pouvez faire |
|---|---|---|
| 🔒 Max (carte ou ligne de tableau) | Max tient le verrou de l'entretien | l'ouvrir en lecture seule ; le verrou se libère quand il ferme |
| 🔒 Max · expirée (Nextcloud) | La réservation n’a pas été renouvelée ; des modifications peuvent rester sur l’autre ordinateur | Si c’est votre compte, ouvrez l’entretien pour voir si vous pouvez reprendre l’édition. Sinon, demandez à Max de la terminer. |
| « publié à HH:MM » / « ● non publiées » | état de VOS modifications dans l'entretien ouvert | « Publier maintenant » pour forcer l'envoi |

Ces indicateurs viennent du serveur, jamais d'une supposition.

Le cadenas indique qui a réservé l’entretien pour l’éditer, pas qui est en train
de taper. Une simple consultation n’est pas signalée et ne bloque personne.

Sur Nextcloud, la vue Corpus s’actualise chaque minute au premier plan et dès
que vous revenez d’un entretien. Si vous revenez dans la fenêtre après plus
d’une minute sans actualisation, SonalPi vérifie les changements. Vous pouvez
aussi cliquer sur **Actualiser** à tout moment. En arrière-plan, les réservations
et la publication périodique de vos modifications continuent.

Si l'app n'a **pas** pu savoir qui tient quoi (serveur injoignable, droits
insuffisants, coupure pendant l'actualisation), la barre de synchronisation
affiche « 🔒 détenteurs : indisponible » : cette fois, l'absence de 🔒 ne veut
rien dire. Vous pouvez toujours ouvrir un entretien — c'est le serveur, à ce
moment-là, qui vérifiera si vous êtes le second. Le message disparaît dès
qu'une actualisation réussit.

### Changer d’ordinateur avec le même compte Nextcloud

Si vous le pouvez, fermez d’abord l’entretien sur le premier ordinateur pour
envoyer vos modifications. **Ne travaillez pas sur les deux postes à la fois.**

Après plus de sept minutes sans nouvelle activité, ouvrez de nouveau l’entretien
sur le second ordinateur. Si **Reprendre l’édition ici** apparaît dans le bandeau
de lecture seule, confirmez uniquement si vous avez cessé de travailler sur
l’autre poste. Vous repartez de la **dernière version en ligne**. Les modifications
non envoyées restent sur le premier ordinateur. À votre retour sur ce poste,
rouvrez le corpus puis l’entretien. Choisissez **Comparer** pour vérifier votre
copie avant de décider. Si vous souhaitez conserver les deux textes, utilisez
**Copier mon texte** et collez-le dans un document séparé avant de choisir.

Cette action n’est pas proposée pour le compte d’une autre personne ni lorsque
Nextcloud gère lui-même les réservations. Si vous restez bloqué, contactez
l’assistance. Ne supprimez pas de fichier sur le serveur.

Si un entretien empêche de supprimer un thème, une variable ou une modalité,
la confirmation explique pourquoi. Vous pouvez annuler pour ouvrir l’entretien
concerné. Reprendre son édition ne relance pas la suppression : redemandez-la
quand vous êtes prêt, ou choisissez **Réessayer** si la confirmation est encore ouverte. Un usage encore en ligne empêche la suppression même si vous
l’avez déjà effacé sur ce poste : publiez d’abord vos changements.

## Si l'entretien est modifié en ligne pendant que vous travaillez

Sans le verrouillage natif de Nextcloud, rien n'empêche de modifier un entretien ouvert dans
SonalPi **en dehors de l'application**, par exemple dans l'éditeur du site Nextcloud.
L'entretien ouvert ne change jamais tout seul : SonalPi garde la version que vous avez ouverte.
Il détecte la modification dans la minute, et au plus tard à l'envoi suivant.

Un bandeau jaune vous prévient. Vous pouvez continuer à travailler : vos modifications sont
enregistrées sur ce poste, mais **rien n'est envoyé** tant que vous n'avez pas choisi.
Les mêmes choix sont proposés partout :

- **Comparer** affiche l'autre version, avec les passages différents surlignés,
  et un bouton pour copier son texte ;
- **Combiner les deux**, proposé seulement si le texte est le même des deux côtés :
  les thèmes, commentaires, locuteurs et valeurs des deux versions sont réunis ;
- **Garder ma version** : les modifications faites en ligne sont effacées ;
- **Garder la version en ligne** : vos modifications sont effacées.

Ces deux derniers choix demandent une confirmation. Tant qu'aucun n'est fait, l'entretien
ne peut pas être fermé avec des modifications non envoyées.

Si la version en ligne ne peut pas être lue au moment du conflit, l'édition est mise en pause
par prudence ; la barre d'état propose alors **Choisir une version**. En rouvrant l'entretien,
une fenêtre propose les mêmes choix, à partir de votre version gardée sur ce poste.
Il faut choisir avant de continuer. Si quelqu'un d'autre travaille sur l'entretien à ce moment-là,
vous pouvez seulement consulter votre version ou l'effacer ; la question revient à la prochaine ouverture.

Le texte n'est jamais fusionné automatiquement. Pour empêcher ces modifications parallèles,
l'administrateur du serveur peut activer l'application Nextcloud *files_lock* :
SonalPi l'utilise alors de lui-même et Nextcloud bloque l'édition des entretiens ouverts.

## Après un crash ou une fermeture brutale

À la réouverture du corpus distant, l'application liste les entretiens dont les dernières
modifications n'ont pas été envoyées, et propose : **Envoyer ma version** (c'est le choix habituel)
ou **Garder la version en ligne** (une copie de votre version reste sur ce poste).
Une fois le choix appliqué, l'entretien redevient disponible pour tous.

Si Nextcloud avait déjà reçu vos modifications au moment de la coupure,
SonalPi peut reconnaître la version envoyée sans la publier une deuxième fois.
Si l’envoi reste à vérifier, rouvrez le corpus sur l’ordinateur d’origine
et actualisez-le. Ne supprimez aucun fichier pour débloquer la situation.

Si la fermeture brutale a eu lieu pendant une modification des définitions du corpus (règles,
thèmes…), la réservation correspondante est libérée automatiquement à la réouverture,
une fois expirée, pourvu qu'aucune opération ne reste à reprendre sur ce poste.
Si le serveur refuse de la libérer, SonalPi ne passe pas outre : actualisez le corpus puis réessayez.

Une copie locale détectée comme endommagée peut être remplacée par celle du serveur,
mais son contenu d'origine est d'abord conservé sur votre poste pour permettre une récupération.
Les copies d'entretiens ouverts ou restant à reprendre ne sont pas remplacées automatiquement.
Pour l'assistance, les sauvegardes portent une extension `.bak` dans le dossier
`recuperation-miroir/` de la copie de travail locale ; elles ne sont pas envoyées au serveur.

Si une modification des définitions a été envoyée au serveur sans que la réponse
ne revienne, l'application ne la rejoue pas et ne l'annule pas non plus : elle
vous le signale, et **toute nouvelle modification des définitions, création ou
import est refusé** jusqu'à ce que la réouverture du corpus ait réconcilié
l'opération. Une actualisation suffit généralement ; en cas de coupure pendant
l'installation locale, elle se termine toute seule.

## Être hors ligne

Sans connexion, l’édition peut continuer tant que l’accès reste valide.
Si SonalPi ne peut plus le renouveler, il suspend l’édition et garde le travail
enregistré sur ce poste. Les définitions (thèmes, variables…) attendent le retour du réseau.

## L'audio en corpus distant

Sur **Nextcloud**, ouvrir ou actualiser le corpus ne télécharge pas les enregistrements.
Si vous ouvrez un entretien dont l’enregistrement partagé manque sur cet ordinateur,
une petite fenêtre propose trois choix, même en lecture seule :

- **Continuer sans télécharger** : travaillez sur le texte. Vous pourrez changer d’avis
  en cliquant sur **Télécharger l’audio…** dans le lecteur.
- **Télécharger cet enregistrement** : seul ce fichier est vérifié puis récupéré.
  La taille affichée est celle enregistrée lors du partage. Si le volume a changé,
  SonalPi vous demande de confirmer avant de télécharger la nouvelle version.
- **Télécharger tous les enregistrements manquants…** : SonalPi prépare alors le bilan.
  Il compte les fichiers distincts, ceux déjà présents, ceux indisponibles et le volume à télécharger.
  Vérifiez ce volume avant de confirmer, surtout sur un ordinateur partagé.
  Le téléchargement commence par cet entretien, s’il est disponible.

Les copies restent sur cet ordinateur. Une taille inconnue ne signifie pas que le fichier est vide.
Vous pouvez continuer à travailler
pendant le transfert. **Arrêter** conserve les fichiers terminés. Un fichier inaccessible
ne bloque pas la transcription ; vous pouvez réessayer depuis le lecteur.

Si l’équipe utilise plutôt des fichiers locaux (clé USB, autre dossier…),
**Associer l’audio local…** mémorise uniquement sur ce poste l’emplacement de votre copie.
Si vous déplacez ce fichier, il faudra l’associer de nouveau.

## Remplir les valeurs sans ouvrir l'entretien (table de données)

Dans l’onglet **Données** du corpus, trois gestes permettent d'écrire des valeurs même quand
aucun entretien n'est ouvert chez vous :

- **« Par cellule » (saisie directe)** : chaque cellule d'une ligne libre est éditable
  directement dans la grille. Clavier type tableur : **Entrée** valide et descend la colonne
  (en sautant les lignes sans cellule et celles verrouillées — c'est le remplissage de
  colonne), **Shift+Entrée** remonte, **Tab / Shift+Tab** vont à droite/gauche, **Échap**
  annule la saisie en cours. Un entretien verrouillé par un collègue voit SA ligne grisée.
  Si le verrou arrive entre-temps (ou divergence réseau), LA cellule passe en bord rouge avec
  la raison nominative au survol (« ouvert par max… ») — jamais de blocage du reste de la
  saisie. Corpus local comme distant.
- **« Saisir… » (bouton de ligne, corpus distant)** : ouvre CET entretien directement sur son
  onglet Donnée. Le verrou ordinaire s'applique — entretien libre, vous pouvez saisir ;
  entretien déjà ouvert par un collègue, il s'ouvre en lecture seule avec son bandeau
  nominatif. La valeur part sur le serveur à la fermeture de l'entretien. En corpus **local**,
  le bouton n'apparaît pas : la grille y est directement éditable, le détour par l'entretien
  n'a pas d'intérêt.
- **« ⇊ » (bouton de colonne, variables d'entretien)** : « modifier en lot ». Vous choisissez
  UNE valeur et elle est appliquée à tous les entretiens non ouverts, l'un après l'autre,
  avec un verrou bref par entretien (quelques millisecondes). Un entretien ouvert entre-temps
  par quelqu'un d'autre est **refusé nommément** dans le récapitulatif (« Entretien partagé —
  ouvert par max… ») sans bloquer les autres. Les cadenas 🔒 affichés dans la fenêtre sont
  indicatifs : la décision a lieu au moment où le lot s'exécute. Une case « Seulement les
  entretiens **sans valeur** » permet de ne cibler que les cases vides : les exclus restent
  listés grisés avec leur raison (« verrou tenu par max », « valeur déjà présente »).

En lot, la portée **locuteur** n'est pas proposée : les locuteurs diffèrent d'un entretien à
l'autre — utilisez le bouton de ligne pour ces cas. Si une divergence survient pendant un lot
(rare), l'entretien concerné apparaît dans les refus : rien n'a été écrasé, relancez le lot.

## Ce qui diffère sur GitLab

- **La fusion après divergence n'existe pas encore.** Si quelqu'un a modifié un
  entretien hors de l'application, la réouverture est bloquée et votre copie est
  mise de côté : comparez avec l'historique du projet et reprenez à la main.
- **Les opérations de thématiques** traitent les entretiens un par un. Vous
  pouvez tenter tout le lot ou seulement ceux observés libres. Les succès restent
  acquis ; une fusion ne retire la source qu’après une vérification protégée de
  tous les entretiens, limitée à 248 membres.
- **La suppression d'un entretien** range son fichier dans `corbeille/` **du
  dépôt**, où il reste consultable dans l'historique du projet. Vos sauvegardes
  et vos images de forme d'onde sont rangées dans la corbeille **de votre poste**.
- **Médias partagés et documents du projet** ne sont pas encore pris en charge sur
  GitLab ; les documents exemples restent accessibles, et les documents du projet le
  restent sur Nextcloud.

## Résumé des bonnes pratiques

1. Fermez vos entretiens quand vous cessez d'y travailler (le verrou suit).
2. Un badge 🔒 n'est pas un blocage hostile : c'est l'assurance que personne n'écrase personne.
3. Ne modifiez pas les fichiers du corpus via l'interface web du serveur — c'est le seul
   scénario qui déclenche une divergence.
