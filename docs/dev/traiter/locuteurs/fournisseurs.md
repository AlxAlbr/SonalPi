# Locuteurs selon le fournisseur

## État du raccord

Le modèle natif et les mutations métier sont communs. Les services métier et
journaux des thématiques ne sont pas utilisés pour publier les corrections des
locuteurs.

| Parcours | Local | GitLab | WebDAV / Nextcloud |
|---|---|---|---|
| Liste, interventions, statistiques et détails | Disponible. | Vue commune, parcours Electron réel vérifié. | Vue commune, parcours Electron réel vérifié sur A et B. |
| Corrections depuis le corpus | Disponible. | Commit gardé, seules les éditions concernées doivent être fermées. | Écritures conditionnelles, suivi privé et reprise explicite ; seules les éditions concernées doivent être fermées. |
| Renommage global depuis l’entretien ouvert | Moteur seulement. | Moteur seulement. | Moteur seulement. |
| Renommage dans le seul entretien ouvert | Disponible. | Sauvegarde ordinaire de la session. | Sauvegarde ordinaire de la session. |
| Création au nommage depuis l’entretien ouvert | Disponible. | Disponible, sans fermer les autres éditions. | Disponible, sans fermer les autres éditions. |
| Rapprochement depuis l’entretien ouvert | Disponible. | Disponible ; les éditions sans modification restent ouvertes. | Disponible avec reprise explicite ; les éditions sans modification restent ouvertes. |

Les composants `PersonnesCorpus.vue` et `RapprochementCorpus.vue` sont supprimés.
L’inventaire pur est dans `inventaireLocuteurs.ts`, sans relais vers les anciennes
fonctions métier. Les anciens points d’entrée et commandes, ainsi que leurs relais
WebDAV, sont supprimés. Les capacités ne conservent pas l’ancien drapeau générique.

## Renommage local et identité commune

Dans [Modifier les locuteurs](../../../../src/renderer/components/traiter/entretien/PanneauLocuteursEntretien.vue),
le nom saisi concerne uniquement l’entretien ouvert. Le [canal de renommage local](../../../../src/main/index.ts)
appelle `CorpusStore.renommerParticipationLocale`, puis marque la session distante
comme modifiée. Il ne lance pas la transaction distante `renommerParticipation`.
La publication suit la sauvegarde ordinaire. Le nom de l’identité du corpus et les
autres entretiens restent inchangés. Le moteur conserve ses méthodes de transaction
et ses contrôles de reprise, sans que cela indique la présence d’un bouton.

Pour renommer dans tous les entretiens, passer par [Locuteurs du corpus](../../../../src/renderer/components/traiter/corpus/CorrectionsLocuteursCorpus.vue) :
« Renommer… » puis « Renommer dans tous les entretiens ». Le service de renommage
global depuis une session n’est appelé par aucun écran actuel.

Ce parcours est couvert par `test/renommageParticipation.test.ts`, les tests de
session GitLab/WebDAV simulés, `test/webdav/locuteursSession-nextcloud.test.ts`
et les parcours Electron de renommage ouvert et Nextcloud.

## Consultation et aperçu sont distincts

La consultation utilise la copie du contexte courant. L’interface le signale et
indique la dernière synchronisation connue. Le bouton Actualiser déclenche le
tirage distant habituel ; un échec laisse le dernier résultat accompagné d’un
avertissement, sans le présenter comme une lecture serveur réussie.

`detailsLocuteursInventaire(false)` lit en une seule requête l’inventaire, les
variables et les catégories de notes. Les notes sont contextualisées par entretien
et id de participation ; des ids locaux identiques ne mélangent pas leurs notes.
Cette lecture n’acquiert pas de droit d’édition et ne modifie pas les sources.

Pour préparer une correction, `detailsLocuteursInventaire(true)` reconstruit
l’inventaire complet à partir des sources publiées. Les aperçus successifs,
y compris la relecture du dialogue avant validation, partagent avec la
pseudonymisation les textes publiés en mémoire, jamais les saisies locales.

- GitLab (`gitlab/bilanGitLab.ts`) résout la branche à chaque demande. Au même
  commit, aucun fichier n’est retéléchargé. Sinon, le service relit `corpus.crp`
  et compare les identifiants de contenu dans l’arbre de ce commit. Au-delà de
  64 Mio, l’aperçu des locuteurs reste possible mais n’est pas gardé en mémoire.
- WebDAV (`distant/bilanAnonWebDAV.ts`) encadre la lecture par deux lectures de
  `corpus.crp`. Pour réutiliser un entretien, le dossier doit confirmer son droit
  de lecture et son ETag fort, sans ambiguïté ni taille contradictoire.

Lorsque le cache mémoire est vide, le premier aperçu peut utiliser les fichiers
du miroir après vérification. GitLab compare les octets locaux à l’identifiant
du fichier dans l’arbre du commit ; les gros documents restent lus sur le serveur.
WebDAV lit le manifeste une fois et compare chaque copie éligible à l’empreinte
du texte publié, liée à son chemin et à son ETag. Cette preuve provient du GET
qui a fourni le texte et sa version. Si elle manque dans un ancien manifeste,
le premier bilan complet la renseigne à partir des téléchargements vérifiés,
en une seule mise à jour après relecture du manifeste courant.

Les aperçus suivants utilisent la mémoire sans relire ni contrôler les fichiers
locaux tant que le cache reste disponible. Sans preuve, le service télécharge
le fichier sans écraser la copie de travail. Une source distante manquante
ou invalide bloque l’aperçu, sans repli local. Sur les deux fournisseurs, les
corrections depuis le corpus et le rapprochement depuis un entretien peuvent
réutiliser les textes vérifiés. La base de l’entretien ouvert reste lue directement
lors de la publication du rapprochement.
Les [renommages et retraits de pseudonymisation](../pseudonymisation/fournisseurs.md#webdav) partagent
le contrôle des versions, mais pas la sélection des fichiers à relire.
Les reprises conservent leurs contrôles propres.

## Corrections GitLab depuis le corpus

Le nouveau canal `corpus:corrigerLocuteurs` valide strictement les commandes et
contrôle leur geste précis. La capacité `correctionsLocuteurs` est distincte de
l’ancien drapeau `locuteurs`, supprimé avec les commandes historiques.

Le contexte refuse les éditions locales protégées et les copies récupérables
uniquement si leurs entretiens doivent être modifiés. La transaction lit les sources
sous le droit corpus, prépare les candidats puis réserve les seuls entretiens
modifiés, dans un ordre stable. Les modifications d’autres postes restent protégées par leurs
droits et par les gardes des fichiers ; une session n’est pas publiée pour faire
passer la correction.

Pour les huit corrections depuis le corpus, [la transaction GitLab](../../../../src/main/gitlab/transactions.ts)
relit directement le catalogue et vérifie chaque membre sur le même commit.
Le [lecteur de bilan](../../../../src/main/gitlab/bilanGitLab.ts) confronte à l’arbre du dépôt
l’identifiant du fichier en mémoire et celui recalculé sur son contenu. Sans preuve,
si le fichier dépasse 1 Mio ou si l’arbre manque, le service télécharge les sources
concernées à ce commit. Il ne consulte pas les fichiers de travail.

Après le calcul, une requête `HEAD` par fichier à protéger fournit le dernier
commit et le mode exécutable, sauf si la lecture directe les a déjà fournis.
Si GitLab fournit aussi une empreinte SHA-256, elle doit correspondre au texte
vérifié. Une garde manquante ou contradictoire empêche la publication.
Les [tests de concurrence](../../../../test/gitlab/correctionsLocuteurs.test.ts)
couvrent les changements de participation, les gardes des non-cibles et la reprise.
Le [rapprochement depuis une session](#création-et-rapprochement-depuis-une-session-gitlab) réutilise ce contrôle pour les autres entretiens.

`preparerCorrectionLocuteurs()` applique le métier existant à des copies des seules
sources serveur fournies. L’inventaire doit être complet et correspondre à la
confirmation. Les entretiens réellement modifiés portent leur nouvelle date ;
texte, codages, notes et champs étrangers à la commande restent inchangés.

Un seul commit porte les modifications et leurs droits, ainsi que la garde du
corpus. Les entretiens inchangés ne sont jamais réservés. Un retrait d’identité
ajoute toutefois leurs gardes au même commit : ils ne peuvent pas publier une
nouvelle référence vers l’identité retirée entre lecture et confirmation.
Sans retrait, ils ne figurent pas dans le commit.
La borne est de 124 entretiens modifiés, complétée par la limite totale d’actions
si un retrait exige ces gardes supplémentaires. Le service peut refuser un lot
déjà trop grand avant de demander les métadonnées manquantes. Avant de réserver
les entretiens, il vérifie le nombre d’actions et le volume prévu, droits et gardes compris.
Le publieur contrôle encore le corps exact avant l’envoi. Un dépassement est refusé,
pas transformé en lot partiel.

Le miroir n’est installé qu’après confirmation. Le journal de publication général
conserve les réponses inconnues. Les opérations préfixées `locuteurs-` sont
réconciliées avant le tirage suivant, sans renvoi du commit. Une issue encore
inconnue interdit une nouvelle correction. Aucun journal thématique n’est employé
et aucune annulation globale n’est promise.

## Corrections WebDAV depuis le corpus

`CorrectionsLocuteursWebDAV` utilise les mêmes candidats métier, sans emprunter
les services ou journaux thématiques. La publication protège le corpus, lit les
sources puis réserve seulement les entretiens réellement modifiés, avec `files_lock` ou les verrous conditionnels
existants. Les sessions locales ouvertes ou récupérables ne bloquent la correction
que si leur entretien doit être modifié ; les opérations incompatibles restent bloquantes.
Une nouvelle session ne peut pas contourner une correction en cours ou à reprendre.

Lorsque le service réutilise les textes d’un aperçu pour modifier des entretiens,
deux inventaires du dossier encadrent la réservation des cibles.
Le premier, sous protection du corpus, vérifie les droits,
les ETags forts et les tailles annoncées. Un texte en mémoire n’est réutilisable
que si sa date de modification est également confirmée et si le GET d’origine
a eu lieu après la seconde de modification (en-têtes serveur `Date` et `Last-Modified`).
Nextcloud peut en effet attribuer le même ETag à deux versions de même longueur
dans la même seconde. La preuve du miroir lie aussi cette date au contenu quand
elle est disponible. Sans cette garantie, le service retélécharge l’entretien.

La comparaison de l’inventaire complet avec la confirmation reste obligatoire.
Chaque cible nouvellement réservée est relue sous son droit, même si sa première
lecture ne venait pas du cache. En effet, [une correction indépendante](../../../../src/main/distant/correctionLocaleWebDAV.ts)
peut être publiée puis l’entretien fermé entre l’inventaire et la prise de la cible.
En cas de changement, le responsable doit vérifier à nouveau le bilan avant toute écriture.
Le second inventaire contrôle les autres entretiens : en cas de doute, relecture
et nouvelle comparaison métier si le texte a changé. Le service vérifie aussi
que `corpus.crp` n’a pas changé. Aucun de ces inventaires ne constitue une
transaction atomique sur le dossier. Le [retrait d’alias](../pseudonymisation/fournisseurs.md#webdav)
partage ces vérifications, mais compare toutes les données du bilan et ajoute un
contrôle des usages avant de modifier le catalogue.

Pour une dissociation, les entretiens qui gardent l’identité d’origine peuvent
aussi être modifiés : ils enregistrent les distinctions réciproques. Le service
réserve les fichiers réellement modifiés, pas seulement la sélection affichée.
Si un autre entretien change pendant la réservation, le nouveau contrôle reprend
les identifiants déjà préparés, dans l’ordre de la sélection. Les définitions sont
publiées avant toute association ; la reprise utilise les copies du journal sans
régénérer les identifiants. `individualiserSelection` suit le même protocole pour
les commandes historiques et n’est pas proposé par l’interface corpus.

Écarter un rapprochement inscrit la distinction dans les deux participations.
Rétablir le rapprochement retire les refus correspondants dans les deux groupes,
sans les fusionner ni effacer leurs autres distinctions.
Les cibles sont les entretiens qui portent effectivement un refus à modifier.

Pour `reprendreInformations`, la source reste en lecture seule, même si elle est
ouverte sur un autre poste. Le second contrôle couvre aussi cette source : si
son pseudonyme ou son association à une identité change, la confirmation ne vaut
plus. Seuls les champs choisis sont copiés, en respectant le choix de remplacement.
Sans changement, aucun entretien n’est réservé et aucune donnée n’est publiée.

Sur Nextcloud, les valeurs des variables de locuteur sont propres à chaque voix.
La [comparaison du bilan](../../../../src/shared/corpus/inventaireLocuteurs.ts)
retient les variables sélectionnées de la cible et de la source, pour une reprise
directe ou lors d’un rapprochement au nommage. Si la cible est déjà renseignée
et que le remplacement n’est pas demandé, la valeur source est sans effet.
Une autre variable, ou la même variable sur une autre voix, ne périme pas le bilan.

Après réservation des entretiens à écrire, la source des valeurs est relue directement,
même si la liste des fichiers annonce la même version. Une valeur à copier modifiée
depuis la confirmation impose une actualisation avant tout envoi. Une modalité
absente ne peut pas être recopiée. La copie est ponctuelle : un changement de la
source après cette relecture n’est pas répercuté. Une reprise après interruption
conserve le contenu déjà préparé, sans recopier une valeur plus récente.

Les [notes liées](../../../../src/shared/corpus/inventaireLocuteurs.ts) sont affichées,
mais aucune correction de locuteurs ne les copie. Sur Nextcloud seulement, les
notes sont donc exclues de la comparaison des bilans, y compris les ajouts,
suppressions, changements de rang et de voix associées. Les participations
elles-mêmes restent comparées. La préparation conserve les notes publiées. Si un
entretien à réécrire change ensuite, sa relecture sous réservation interdit tout
écrasement. Sur une source non réécrite, la note peut encore changer pendant la
[reprise d’informations](../../../../test/webdav/correctionsLocuteurs-nextcloud.test.ts).
Le retrait d’alias conserve ses propres contrôles.

Avant de retirer une identité, la réunion et la suppression d’un locuteur vide
vérifient les participations et les rapprochements refusés de tous les membres.
La réunion relit les entretiens publiés et contrôle à nouveau les versions des
non-cibles après ces lectures. La suppression d’une identité vide ne réserve
aucun entretien. Les règles des cas sont vérifiées dans le corpus : la réunion
les reporte sur l’identité conservée, la suppression refuse une identité utilisée.
Si un usage apparaît ou si un membre devient illisible, la définition reste en
place. À la reprise, tous les membres sont téléchargés avant le retrait, y compris
ceux dont le journal ne conserve que les références.

Les GET initiaux fournissent ensemble les contenus et leurs ETags forts. Chaque PUT
porte `If-Match` ; sa réponse fournit la version à utiliser pour une éventuelle étape
suivante du même fichier. Seuls les droits du corpus et de la cible courante sont
renouvelés avant chaque envoi. Après la dernière publication, une vérification
relit le corpus et les entretiens modifiés avant d’actualiser le miroir.
Nextcloud peut changer l’ETag lors d’un verrouillage natif : une seule relecture de
la cible juste après cette acquisition conserve sa garde sans masquer un changement.
Les fichiers sans modification ne sont jamais réinstallés dans le miroir : une
saisie dans un autre onglet reste intacte. Les nouvelles définitions précèdent les
associations ; les identités absorbées ne sont retirées qu’après traitement des références.

Le nombre de membres ne bloque plus la correction. L’inventaire est limité à
**64 Mio de sources** (`corpus.crp` compris), le plan privé à **128 Mio**.
Un dépassement est refusé avant publication ; aucune découpe cachée n’est pratiquée.
Ces limites ne changent pas celles des imports.

Le suivi privé v2 sépare deux fichiers liés à la racine distante et au compte :

- `.corrections-locuteurs-webdav.plan-<empreinte>.json` contient la commande,
  les identifiants générés et chaque version à reproduire, une seule fois.
  Les étapes désignent les fichiers dans l’ordre prévu. Pour un entretien inchangé,
  seules restent les références aux locuteurs, y compris les rapprochements refusés.
  Exceptions : l’entretien de la session locale et toutes les sources d’un retrait
  d’alias, indispensables pour reconstituer la session ou recalculer la commande.
- `.corrections-locuteurs-webdav.json` contient l’empreinte du plan, la position,
  l’envoi éventuel, la preuve de protection et les informations de neutralisation.
  Seul cet état est remplacé au fil des confirmations. Le plan est enregistré avant
  l’état et tous deux avant le premier envoi. Un suivi monofichier v1 est lu et
  validé, puis converti à la prochaine écriture, sans changer le format du corpus.

La reprise contrôle les empreintes des deux fichiers et revalide les étapes.
Le plan est supprimé après enregistrement de la fin ou de l’arrêt, sauf si une
session terminée peut encore devoir être reconnue au redémarrage. Dans ce cas,
il est remplacé à la correction suivante. Une autre destination, un journal
invalide ou un contenu serveur inattendu interdit toute nouvelle écriture.
Les contenus déjà confirmés ne sont jamais réinstallés par-dessus une modification
d’un autre poste ; le miroir n’est alimenté qu’avec des contenus confirmés.

Une réponse inconnue demande **Vérifier le résultat**. Si le candidat est reconnu,
aucun PUT n’est répété et la reprise publie seulement la suite, avec les mêmes ids.
Si le fichier est resté dans son état antérieur, la vérification le réécrit sous
`If-Match` en ajoutant uniquement des retours à la ligne. Cette nouvelle version
neutralise la condition d’une requête encore retardée, sans appliquer sa correction.
La reprise ou l’arrêt deviennent alors possibles. Cette représentation est conservée
avant l’envoi dans le journal privé ; une nouvelle coupure peut donc être vérifiée
après redémarrage. Les neutralisations successives ont des longueurs croissantes,
pour ne jamais réutiliser une ancienne représentation.
Un contenu extérieur inattendu reste protégé et suspend la reprise.
La protection conditionnelle du corpus reste alors en place : une autre session
ne peut pas publier de nouvelles références pendant qu’une ancienne requête peut
encore aboutir. Sa preuve est conservée dans le journal privé, y compris pour une
vérification après recréation du service. Reconnaître le candidat accepté ou la
version neutralisée autorise une libération conditionnelle de cette ancienne
protection, jamais sa réutilisation pour publier une nouvelle correction. La reprise acquiert ensuite de nouveaux droits.
Une protection remplacée ou perdue n’est ni forcée ni supprimée à l’aveugle.
Pour un progrès connu, **Arrêter cette correction…** demande confirmation, clôture
uniquement le suivi local et conserve les étapes déjà enregistrées. Ce n’est pas
une annulation ; les étapes restantes ne sont pas appliquées.

Le panneau de suivi bloque les nouvelles corrections et suspend les tirages
automatiques pendant la lecture du suivi ou sa reprise. Une tentative explicite
de vérification peut réessayer un réseau déclaré hors ligne, sans lever le mode
consultation ni la permission main.

Les publications ordinaires GitLab et WebDAV vérifient aussi les associations et
les distinctions vers les identités du corpus : une copie ancienne ne peut pas
réintroduire un id retiré. Ce contrôle porte sur les données publiées, pas seulement
sur les boutons de correction.

Quatre scénarios réels ciblés sur les deux bancs couvrent une requête de finalisation
retardée jusqu’après la réponse inconnue et une réponse perdue après acceptation.
Ils vérifient le blocage d’un autre poste, la reconnaissance après recréation du
service et la reprise sans doublon. Les deux parcours Electron Nextcloud restent
validés. Les tests simulés ajoutent protection remplacée, ancien suivi sans preuve
et réponse de libération perdue ; la série ciblée comporte 89 tests sur six fichiers.
Ces résultats recouvrent les qualifications précédentes.

## Renommage depuis une session GitLab

**Renommage global : service conservé, hors interface.** Les garanties ci-dessous
décrivent le moteur, pas le champ Nom de la transcription.

Le geste `locuteurs.renommer-depuis-entretien` et la capacité
`renommageLocuteurOuvert` sont distincts des corrections corpus et du nommage.
La création et le rapprochement possèdent leurs propres gestes et leur capacité
`nommageLocuteurs` ; l’ancien canal générique est supprimé.

L’aperçu relit toutes les sources publiées à un SHA et remplace uniquement la source
de la session autorisée par son candidat sauvegardé. Sa base publiée doit correspondre
au serveur. Il ne publie aucune saisie. Si ce service est appelé, la confirmation
publie seulement les saisies de notre session, puis prépare la correction complète.
Un inventaire périmé reste refusé, même si le nom ne concerne que cet entretien.

Le commit conserve le droit courant : aucun second bail ni fermeture/réouverture
pour contourner la session. Le corpus et les autres entretiens modifiés sont protégés dans
l’ordre existant ; une édition tierce ou locale ne bloque que si elle concerne
l’un de ces entretiens.
La correction confirmée devient la nouvelle base de la session avant toute sauvegarde
suivante. Le store refuse les anciens noms d’une sauvegarde retardée.

Avant envoi, le journal de session conserve l’id de l’opération et l’empreinte du
contenu attendu, sans changer le format natif. Une réponse inconnue conserve la copie
et bloque l’édition ; la fermeture peut reconnaître le commit, sans renvoi, puis
rendre les droits et permettre la réouverture. Au redémarrage, la résolution du journal
de publication précède celle de cette intention. Une copie extérieure inattendue
n’est jamais remplacée par l’ancien candidat.

Deux scénarios backend GitLab réels couvrent les autres comptes, le même compte
sur un autre poste, le maintien du droit, la publication suivante et la réponse perdue
reconnue à la fermeture. Le [parcours Electron GitLab](../../../../e2e/gitlab-consultation.e2e.ts)
distingue le renommage global depuis le corpus et le nom local depuis l’entretien.

## Création et rapprochement depuis une session GitLab

Les gestes `locuteurs.identifier-au-nommage` et
`locuteurs.rapprocher-depuis-entretien` conservent également le droit de la session.
Leur métier est commun au local, dans `nommageLocuteurs.ts`, et la préparation
produit des candidats natifs sans toucher au miroir.

Une création indépendante ne réserve que le corpus et sa voix courante : les autres
entretiens peuvent rester ouverts sur ce poste ou ailleurs. Le nom sauvegardé doit
correspondre à la demande ; le retrait volontaire reste bloquant. Aucun rôle n’est
déduit du nom, aucun homonyme n’est associé automatiquement. Répéter une création
confirmée retrouve son id, sans nouvel envoi ni nouvelle définition.

Le rapprochement exige toutes les sources et l’inventaire confirmé. Seules les
éditions des entretiens réellement modifiés doivent être fermées. Il conserve les noms locaux, redirige les cas et refus de
tiers et retire l’identité absorbée dans le même commit. Deux voix d’un même
entretien ne sont pas réunies. Seules les données choisies sont copiées ; les
variables doivent toujours appartenir aux participations.

Le clic « + Locuteur » crée une identité indépendante, sans suggestions. À la
validation du nom, les [propositions et leur refus](../../../../src/renderer/composables/entretien/useLocuteursEntretien.ts)
utilisent la copie locale. Seule la confirmation (« Oui, c’est le même » ou
« Valider ») demande un inventaire publié par `inventaireLocuteursDepuisEntretien`.
Il y substitue la saisie autorisée sans la publier ni la mémoriser dans le cache.
Une source indisponible diffère les propositions sans remettre en cause la création.

La session publie ensuite ses saisies en attente sous son droit courant. Pour la
réunion, la transaction relit directement cet entretien au commit du catalogue
et compare ses octets à la nouvelle base de session. Seuls les autres textes
peuvent être réutilisés après vérification dans l’arbre. Une identité supprimée
impose une garde sur chaque membre, sinon seuls les fichiers modifiés sont gardés
en plus du catalogue. La session relit sa version après le commit avant de poursuivre.
[Tests des saisies, de la concurrence et de la reprise](../../../../test/gitlab/renommageLocuteurOuvert.test.ts).

Les imports préparent leurs identités avec l’entretien ; WebDAV autorise ces
nouvelles références uniquement dans cette publication d’ajout.

La publication et la reprise utilisent le journal GitLab général et l’intention
privée de session, avec les mêmes candidats. Les protections d’autosauvegarde portent
sur les associations autant que les noms. Une réponse inconnue suspend l’édition ;
sa reconnaissance ne crée pas un nouvel id et ne répète pas une réunion.

Deux nouveaux scénarios backend réels vérifient les autres comptes et postes,
la création malgré leurs éditions, le refus du rapprochement tant qu’elles sont
tenues, la reprise de la saisie et les réponses perdues sur les deux gestes.
Le parcours Electron OAuth vérifie l’identité indépendante sur le serveur avant
confirmation, la réunion sans copie non demandée, puis la sauvegarde suivante.
Les onze parcours Electron locaux de nommage et renommage passent également.
Les séries ciblées de 85 puis 102 tests se recouvrent et ne doivent pas être additionnées.

## Qualification acquise et suite

Les tests ciblés couvrent la préparation sans mutation, les sources manquantes ou
périmées, les conflits de baux et de versions, les références des cas et des tiers,
les limites du commit, la réponse perdue et sa reconnaissance sans rejeu.

Deux scénarios de backend GitLab réel vérifient le refus d’une édition tierce,
le renommage après fermeture, l’aperçu périmé, la réunion et la suppression d’une
identité réellement vide. Un scénario Electron OAuth vérifie l’interface commune,
les notes contextualisées, le renommage depuis la sélection, les fichiers publiés
et le refus de l’ancienne commande par appel direct.

Onze scénarios Electron locaux de sélection, détails et renommage depuis
l’entretien passent également. Typage de l’application et des tests ciblés, ainsi
que build, sont validés. Il ne s’agit pas d’une qualification complète des lots
restants.

Sur les deux bancs Nextcloud, **six scénarios backend réels** vérifient les refus
entre comptes et entre postes d’un même compte, le renommage conservateur, la réponse
perdue suivie d’une reprise après recréation du service, puis la réunion interrompue,
la finalisation des cas et refus de tiers et la suppression vide. **Deux parcours
Electron réels** couvrent la vue commune, les notes contextualisées et la reprise
sans renvoi du succès. Leurs extensions vérifient aussi l’arrêt confirmé d’un lot
partiel connu, sans annulation des étapes déjà acceptées.

Sur chaque banc, deux essais réels supplémentaires couvrent les détails des locuteurs :
reprendre une distinction après perte de réponse puis la retirer sans fusionner les
identités, et copier un pseudonyme sans modifier la source réservée par un autre compte.

Les tests simulés couvrent notamment les trois phases de dissociation avant et
après acceptation, les ids stables, les modifications extérieures, la perte d’un
droit, les sources invalides et les suivis illisibles. Les totaux des séries ciblées
se recouvrent : ne pas les additionner. La série d’intégration ciblée passe avec
214 tests sur dix fichiers ; les derniers ajouts passent séparément avec 26 tests
WebDAV et 26 tests de suivi/politique. Le typage strict ciblé et le build passent.
Le parcours Electron GitLab commun a également été rejoué avec succès après
l’ajout du suivi, sans nouvelle campagne générale.

## Corrections depuis une session WebDAV

Les trois gestes précis et les capacités de session sont maintenant ouverts sur
les deux variantes Nextcloud. Le canal générique historique est supprimé.
`SessionsDEntretien.corrigerLocuteurs()` sérialise la sauvegarde récente, la
publication ordinaire, le prêt du droit courant et l’adoption du résultat. Le
service n’acquiert ni ne libère une seconde fois le droit de cet entretien. Son
renouvellement reste celui de la session ; les autres entretiens modifiés sont
protégés dans l’ordre habituel, après le corpus.

Les propositions de rapprochement viennent de la copie locale, sans requête réseau.
La création indépendante et le changement de nom local ne lisent ni ne réservent
les autres entretiens, même si d’autres éditions sont ouvertes.

Le rapprochement explicite exige un inventaire complet. Le service de renommage
global depuis la session suit aussi ce contrôle, mais reste hors interface.
L’aperçu y substitue la saisie autorisée de l’entretien ouvert sans la publier ni
la placer dans le cache partagé. Après publication ordinaire de cette saisie,
la correction relit directement l’entretien et compare son contenu et son ETag
à la base de session. Les autres textes publiés peuvent être réutilisés sous les
mêmes contrôles que depuis le corpus. Seules les autres cibles sont réservées ;
un changement sur un autre fichier entraîne une nouvelle comparaison de l’inventaire.

Si le rapprochement supprime une identité, un dernier contrôle vérifie que plus
aucune voix ni distinction ne la cite. À la reprise, il relit tous les membres
sans cache. Une simple association sans suppression n’exige pas cette étape.

Après confirmation, le contenu et l’ETag deviennent la nouvelle base de session.
Le renderer ne remplace que les champs attendus, sans recharger le document. Les
noms et associations corrigés sont protégés contre les sauvegardes retardées. Le
tirage automatique attend la fin de la correction pour ne pas interrompre ce retour.

Une correction engagée mais interrompue suspend l’édition et conserve le suivi du
corpus. Fermer l’entretien rend son droit sans republier l’ancien candidat. Depuis
le corpus, vérifier le résultat puis reprendre sont deux actions distinctes ; les
étapes reconnues ne sont pas renvoyées. La protection corpus reste conservée tant
qu’un envoi pourrait encore aboutir.

Au redémarrage, le suivi relie l’opération à la trace locale de la session. Seule
une copie exactement égale au contenu publié avant la correction ou au candidat
corrigé peut être écartée de la récupération ordinaire. Une autre saisie reste
préservée. Un verrou conditionnel n’est retiré que si ses trois identifiants
correspondent, sous son ETag. Un droit natif ne distingue pas deux postes du même
compte : il n’est jamais forcé par cette reprise automatique. S’il subsiste, la
reprise reste bloquée jusqu’à sa libération ou son expiration. Après une correction
terminée, de nouvelles saisies non publiées gardent leur récupération ordinaire.

Les [mesures de session](../../../../test/dimensionnement/locuteursSession.test.ts)
séparent l’aperçu de la confirmation et vérifient les lectures hors de l’entretien courant.
Les [essais Nextcloud A/B](../../../../test/webdav/locuteursSession-nextcloud.test.ts)
couvrent aussi la poursuite de la saisie et la reprise sans double envoi.

Qualification ciblée : 167 tests sur neuf fichiers, dont 14 scénarios simulés de
session et redémarrage ; quatre scénarios backend réels sur A et B ; deux parcours
Electron réels étendus aux trois gestes et à la reprise après fermeture. Les
scénarios réels comprennent deux comptes et le même compte sur deux postes. Typage
applicatif, typage strict des tests modifiés et build passent. Les premiers essais
Electron ont corrigé la référence attendue des annotations après saisie et le
ciblage de la réponse perdue, sans modifier les garanties ni élargir la campagne.

## Qualification finale du retrait historique

Les tests des méthodes historiques jamais ouvertes sont retirés avec ces méthodes.
Leurs garanties utiles sont vérifiées sur les parcours livrés : sources fraîches,
droits concurrents, ordre des définitions et associations, refus des inventaires
périmés, candidats stables, interruptions et reprise explicite. Les tests génériques
d’écriture courte conservent lecture fraîche, conflit, tiers et réutilisation d’une
session, avec une modification locale de pseudonyme plutôt qu’une ancienne commande.

La validation finale bornée comprend 323 tests ciblés sur quatorze fichiers et
22 parcours Electron locaux. Le parcours Locuteurs GitLab réel et celui de Nextcloud
B ont été rejoués avec succès après suppression des anciens accès. Les garanties
acquises séparément sur Nextcloud A restent valables : son protocole n’a pas été
modifié par ce nettoyage. Typage applicatif, typage strict ciblé et build passent.
Les résultats des lots précédents se recouvrent ; ne pas additionner leurs totaux.
Aucune nouvelle campagne générale n’est nécessaire pour ce retrait.
