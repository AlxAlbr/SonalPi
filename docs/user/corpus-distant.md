# Travailler à plusieurs : créer et partager un corpus distant

Ce guide explique comment démarrer un corpus **directement sur votre serveur
Nextcloud** quand vous savez d'emblée que vous serez plusieurs à travailler dessus.
Pour le quotidien du travail en équipe (verrous, badges, divergences, crash),
voir [multi-utilisateur.md](multi-utilisateur.md).

Le fichier racine s'appelle `corpus.crp`, comme pour les corpus locaux ; son
contenu reste du JSON. Il ne s'agit pas d'une archive autonome : les fichiers
`entretiens/` et les médias référencés sont également nécessaires.
Télécharger ce seul fichier depuis Nextcloud ne recrée pas une connexion au
serveur. Les miroirs gérés par l'application doivent être ouverts via les comptes
distants, jamais comme des dossiers locaux.

## Créer le corpus (« ☁️ Nouveau corpus distant »)

Depuis l'accueil, carte « ☁️ Nouveau corpus distant » (rubrique *En équipe*) :

1. Dans l'onglet **Nextcloud**, cliquez sur votre serveur (« Se connecter à… »).
   Si le vôtre n'est pas dans la liste, choisissez « Autre serveur… » et saisissez
   seulement son nom de domaine, par ex. `nuage.exemple.org` : Sonal vérifie qu'il
   s'agit d'un Nextcloud et le retient pour la prochaine fois.
2. Votre navigateur s'ouvre sur la page de Nextcloud : connectez-vous comme
   d'habitude, puis cliquez sur « Autoriser l'accès ». Revenez dans Sonal, qui
   continue tout seul. Aucun mot de passe n'est à créer ni à copier, et la
   connexion par l'établissement (SSO) fonctionne comme dans le navigateur.
   Si la page ne s'ouvre pas, « Copier le lien » permet de l'ouvrir à la main.
3. **Parcourez vos dossiers** jusqu'à l'endroit où le corpus doit être créé.
4. Donnez le **nom du projet** : un dossier de ce nom est créé à l'endroit choisi.

Une fois connecté sur un serveur, Sonal ne repasse plus par le navigateur pour
les autres corpus de ce serveur. « Changer de compte » force une nouvelle
connexion. L'accès accordé s'appelle « Sonal » : il peut être retiré à tout moment
depuis Nextcloud (Paramètres → Sécurité).

La saisie manuelle reste disponible (« Saisie manuelle » sous le formulaire) pour
un serveur qui n'offre pas la connexion par le navigateur : adresse complète du
dossier, par ex. `https://nuage.exemple.org/remote.php/dav/files/moi/MonProjet`,
login et mot de passe d'application (Paramètres → Sécurité → « Créer un nouveau mot
de passe d'app » — jamais votre mot de passe principal).

La connexion doit utiliser **HTTPS**, car les accès ne doivent jamais circuler en
clair. HTTP est accepté uniquement pour un serveur de développement sur
`localhost`, `127.0.0.1` ou `::1`.

Le bouton crée le corpus sur le serveur puis **l'ouvre aussitôt** — même
comportement que la création locale. Il réapparaîtra dans vos « Récents » avec
l'icône 🌐.

À savoir :

- Si un corpus existe déjà à cet emplacement, l'app **refuse sans rien écraser** —
  utilisez alors « Ouvrir un corpus distant ».
- Une copie de travail est tenue sur votre poste (invisible, gérée par l'app) ;
  le corpus de référence vit sur le serveur.
- Les opérations réseau ont un délai maximal. Si le serveur cesse de répondre,
  l’application rend la main sans supprimer les modifications locales non publiées.

## Renommer le corpus

Dans le menu Corpus, « Renommer le corpus… » change le nom affiché dans l'application
et les récents. Le dossier et son adresse serveur ne changent pas. Ce nom est
partagé : les autres utilisateurs le verront après leur prochaine actualisation.
Une connexion est nécessaire pour enregistrer le changement.

Pour un corpus local, le même bouton ne déplace pas non plus les fichiers.
Renommer le dossier dans l'explorateur ou dans Nextcloud n'est pas équivalent :
cela peut rendre les chemins de médias ou la connexion mémorisée invalides.

## Convertir un corpus local en corpus distant, et inversement

Dans le menu Corpus, « Convertir en corpus distant… » copie le corpus local
ouvert sur Nextcloud ou sur GitLab. « Convertir en corpus local… » fait l'inverse
pour un corpus distant ouvert, Nextcloud ou GitLab. Depuis l'accueil, le bouton ⇄
d'un corpus récent ouvre ce corpus puis propose la même conversion.

- La copie reprend les entretiens, leurs audios et les documents du projet,
  puis s'ouvre à la place du corpus d'origine.
- Le corpus d'origine n'est ni modifié ni supprimé : il reste dans vos corpus
  récents. Les deux corpus évoluent ensuite séparément.
- Le nouveau corpus est créé dans un nouveau dossier portant son nom. Si un
  dossier de ce nom existe déjà à l'emplacement choisi, rien n'est écrit :
  donnez un autre nom au nouveau corpus ou choisissez un autre emplacement.
- On peut reconvertir une copie (par exemple, revenir en local après un passage
  sur Nextcloud) : la règle du dossier neuf s'applique de la même façon.
- Un audio introuvable sur ce poste et sur le serveur n'empêche pas la copie ;
  le bilan affiché nomme les entretiens concernés, à qui associer l'audio ensuite.
- Après une conversion vers Nextcloud, pensez à partager le nouveau dossier
  (voir ci-dessous).

Vers GitLab, quelques règles s'ajoutent :

- Créez d'abord le projet dans GitLab. Il doit être vierge : seuls un README,
  une licence ou un fichier `.gitignore` y sont admis. Un projet qui contient
  autre chose est refusé, sans rien y écrire.
- Les audios ne vont pas dans GitLab : choisissez le dossier Nextcloud qui les
  recevra. Sonal y crée un sous-dossier au nom du corpus. Vos collègues devront
  avoir accès à ce dossier pour écouter les audios.
- Les documents du projet ne sont pas copiés : un corpus GitLab ne les gère pas
  encore. Le bilan indique combien sont restés sur le poste.
- Si la copie échoue en cours de route, Sonal retire ce qu'il a déjà envoyé.

## ⚠️ L'étape indispensable : partager le dossier

Le corpus créé est pour l'instant **visible de vous seul**. Pour que vos collègues
puissent l'ouvrir, vous devez **partager le dossier avec eux depuis Nextcloud** :

1. Connectez-vous à l'interface web de votre serveur Nextcloud.
2. Trouvez le dossier du corpus et partagez-le (menu « Partager ») avec le compte
   de chaque collègue — en leur donnant le droit **Modifier**.

Chaque collègue ouvre ensuite le corpus chez lui via « ☁️ Ouvrir un corpus distant » :
il se connecte à Nextcloud avec SON compte, puis parcourt ses dossiers : le dossier
partagé apparaît parmi eux (Nextcloud le présente à un emplacement propre à chacun ;
c'est normal), et Sonal propose « Ouvrir ce corpus » dès qu'il y reconnaît un corpus.
L'app mémorise ensuite le corpus pour ce compte.

## GitLab : préparer et créer un corpus

Dans « ☁️ Nouveau corpus distant », l’onglet GitLab suppose qu’un **projet GitLab
existe déjà**. Sonal ne crée pas de projet GitLab et ne demande pas son identifiant
numérique. Vous saisissez directement l’adresse du projet ; l’instance et le nom du
projet en sont déduits.

### Préparer le projet

1. Créez ou faites créer un projet GitLab privé pour le corpus. Initialisez le dépôt,
   par exemple en ajoutant un README dans GitLab, pour disposer d'une branche par défaut.
2. Vérifiez que votre compte peut lire le projet et écrire dans la branche par défaut.
   Si la branche est protégée, autorisez les développeurs à y pousser.
3. Utilisez OAuth lorsque l’instance le permet. Si OAuth n’est pas disponible, ouvrez
   « Settings → Access Tokens » dans le projet et créez un Project Access Token avec
   le rôle Developer et le scope `api`. Copiez sa valeur dès sa création.

Sonal ne crée aucun projet pendant cette étape. Il vérifie l’URL et les accès,
puis utilise automatiquement la branche par défaut du projet, à la création comme
à l'ouverture. Il n'y a pas de branche à choisir. Si le dépôt est vide ou archivé,
un message explique pourquoi il ne peut pas être utilisé.

### Créer le corpus Sonal

Dans « ☁️ Nouveau corpus distant » :

1. saisissez l’adresse du projet GitLab, par exemple
   `https://gitlab.exemple.org/mon-groupe/mon-corpus` ;
2. choisissez l’authentification OAuth (par défaut) ou « Jeton d’accès GitLab » ;
3. renseignez le Client ID OAuth s’il n’est pas déjà connu, ou le jeton du projet ;
4. ouvrez « Médias partagés » si vous souhaitez utiliser un dossier
   Nextcloud/WebDAV distinct, puis saisissez son adresse, votre identifiant et un mot
   de passe d’application ;
5. donnez un nom au corpus Sonal ;
6. cliquez sur « Créer le corpus et l’ouvrir ».

La création ajoute le squelette du corpus à la racine du projet sélectionné. Le projet
GitLab et son historique ne sont pas supprimés. Si le projet contient déjà un corpus,
utilisez « Ouvrir un corpus distant » plutôt que la création.

Le jeton GitLab est transmis au processus principal pour être vérifié, puis effacé
du formulaire. Il n’est jamais renvoyé à l’interface ni inscrit dans les logs ou les
messages d’erreur. Il est conservé dans le coffre chiffré du poste lorsqu’il est
disponible, sinon seulement en mémoire jusqu’à la fermeture de Sonal. GitLab associe
un Project Access Token à un compte technique dont le nom ressemble à
`project_123_bot_456`.

Les médias partagés restent hors de GitLab : Sonal vérifie le dossier WebDAV avant de
créer le corpus, mais son adresse et son mot de passe restent sur le poste. Chaque
collaborateur configure donc son propre accès au même dossier depuis le bouton
« Médias… » de l’accueil GitLab. Cette configuration peut aussi être ajoutée après la
création. Git LFS n’est pas nécessaire.

## Migrer un corpus SonalPi1 GitLab

Une carte distincte se trouve dans **« Migration SonalPi1 vers SonalPi2 »** à
l’accueil. Elle prépare un bilan, puis migre le corpus après votre confirmation
vers un **autre dépôt vierge**. Les médias sont réellement copiés dans le nouveau
dépôt GitLab ou dans l’espace Nextcloud/WebDAV choisi, sans supprimer les originaux.
Les résultats anciens et documents supplémentaires non convertis sont conservés
sous **`Autres/` dans le nouveau dépôt GitLab**, même lorsque les médias vont dans
un espace externe. Leur nombre et les éventuels éléments non repris sont signalés
avant confirmation ; les listes restent dans **« Voir les détails »**. Un ancien
résultat Lexico est conservé comme fichier, pas réimporté comme analyse utilisable.
Un arrêt conserve les copies acquises : la carte propose **« Vérifier et reprendre »**
sur le même poste et avec le même profil.

Le nouveau corpus s’ouvre automatiquement et s’ajoute aux récents. Sur un autre
profil, les médias du dépôt sont retrouvés avec les accès GitLab ; l’espace externe
demande sa propre configuration depuis **« Médias… »**. La lecture vidéo depuis
cet espace externe n’est pas encore disponible ; choisissez la copie dans GitLab
pour lire les vidéos dans l’application, selon les formats pris en charge.

Voir [migration-v1.md](migration-v1.md) pour le parcours et ses limites.
La migration accepte un dépôt entièrement vide et le prépare automatiquement ;
elle ne change pas les conditions de création et d’ouverture ordinaires décrites ci-dessus.

## Opérations portant sur tout un corpus GitLab

Certaines suppressions de définitions et certaines dérivations doivent vérifier
les versions publiées de tous les entretiens. Sonal affiche alors leur nombre
avant de commencer. Si des entretiens sont ouverts par d'autres utilisateurs,
le message le signale comme un risque, sans interdire l'opération : une édition
ouverte ne devient concurrente que si elle est publiée pendant la vérification.

Après votre confirmation, une bannière animée indique que la vérification est en
cours. Il n'y a pas de faux pourcentage et le geste ne peut pas être lancé une
seconde fois pendant l'attente. Les transcriptions sont lues pour contrôler
l'opération, mais ne sont pas recopiées dans `corpus.crp` ni dans la publication.
Si une publication concurrente est détectée, aucune partie de la modification
n'est appliquée ; attendez la fin des autres publications puis réessayez.

## Au quotidien

Sur Nextcloud, les enregistrements ne sont pas téléchargés à l’ouverture du corpus.
À l’ouverture d’un entretien, vous pouvez [continuer sans audio, récupérer son enregistrement
ou télécharger tous ceux qui manquent](multi-utilisateur.md#laudio-en-corpus-distant).
La conversion en copie locale complète reste distincte : elle recherche aussi les audios
qui ne sont pas encore sur cet ordinateur.

- Vos corpus d'équipe portent l'icône 🌐 dans « Récents » : un clic les rouvre.
- Les règles de travail à plusieurs (un éditeur à la fois par entretien, cadenas 🔒,
  publication, reprise après crash) sont décrites dans
  [multi-utilisateur.md](multi-utilisateur.md).
- Un corpus distant n'enferme en rien : rien n'empêche de continuer à consulter
  une copie hors ligne, et la connexion peut être oubliée (« ✕ » sur le compte)
  sans jamais effacer quoi que ce soit au serveur.
