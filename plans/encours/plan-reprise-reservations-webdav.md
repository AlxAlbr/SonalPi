# Plan — reprendre une réservation d’entretien WebDAV périmée

**Statut : plan clos pour le périmètre retenu — même compte Nextcloud, un seul poste actif.**

Branche de préparation : `correction-baseV2-Max`, issue de `baseV2`.
Les essais concernent les bancs de développement et des corpus synthétiques.
Ils ne valent pas autorisation de déverrouiller un corpus utilisateur.

**Ordre de réalisation : A1 → A2 → B → C → D → E.** Le lot D couvre le
changement d’ordinateur après interruption, pas le partage actif d’un compte.
Les garanties plus fortes du lot C restent nécessaires pour envisager un
transfert concurrent ou une reprise par un tiers. Ces deux cas sont exclus.

**Hypothèse de départ :** cette version est en développement et n’a pas été
mise en production. Aucune réservation d’une version antérieure n’est à migrer.
Tous les postes utilisent le même nouveau protocole ; la coexistence avec
les anciens clients n’est pas à prendre en charge. Le « retour de l’ancien
poste » désigne le retour d’une session interrompue sous ce même protocole.

## 1. Problème et décision produit

Une réservation d’entretien peut rester sur Nextcloud après une interruption.
Avant correction, une réservation d’un autre poste pouvait empêcher l’édition
et les commandes corpus plusieurs jours après sa péremption, même lorsque
son propriétaire utilise le même compte sur le nouveau poste.

L’utilisateur voyait « ouvert par … depuis HH:MM », sans date complète ni
indication de péremption. Lors d’une suppression de variable ou de modalité,
le refus apparaissait derrière la confirmation : le bouton semblait inactif.

**Décision : une réservation périmée doit pouvoir être récupérée explicitement
par une personne autorisée, sans retourner sur l’ancien ordinateur.**
La péremption ne prouve pas l’absence de saisies locales non publiées :
elle ne rend donc pas automatiquement l’entretien libre.

| Situation | Comportement attendu |
|---|---|
| Réservation active de notre session actuelle | Réutiliser la session, sans acquisition parallèle. |
| Réservation active d’une autre session, même compte ou non | Consultation seule ; expliquer comment terminer l’édition sur l’autre poste. |
| Réservation périmée, même compte Nextcloud démontré et reprise autorisée | Action « Reprendre l’édition ici », avec explication courte des données disponibles. |
| Réservation périmée, autre compte ou identité incertaine | Lecture seule, aucune reprise. |
| Droits de reprise non vérifiables, opération technique ou nature de réservation inconnue | Aucune reprise d’entretien. Expliquer le refus ou orienter vers le parcours de l’opération concernée. |
| Copie locale à récupérer sur le poste courant | Préserver cette copie et proposer sa récupération ; ne pas la remplacer par le serveur. |
| Réservation illisible, version invérifiable ou observation en panne | Aucun droit déduit de l’absence d’information ; refus expliqué et possibilité de réessayer. |

Le nouveau poste reprend la dernière version **publiée sur le serveur**.
Il ne peut pas récupérer des saisies conservées uniquement sur un autre disque,
ni les frappes perdues avant leur enregistrement local.

**Périmètre retenu :** uniquement le même compte Nextcloud sur un autre
poste. L’utilisateur confirme qu’il a cessé de travailler sur le premier.
L’identité DAV doit correspondre à l’identité OCS authentifiée et Nextcloud
doit confirmer le droit de modifier l’entretien. Le fichier partagé seul
ne prouve ni l’identité ni les droits. Les vérifications supplémentaires
sont réservées à la confirmation ; aucune nouvelle minuterie.

### Hors périmètre

- Transfert coordonné entre deux postes encore actifs : pas de commande distante
  demandant à l’ancien poste de publier puis de céder la main.
- Reprise automatique et silencieuse de toutes les réservations expirées.
- Reprise d’une réservation active, même avec le même compte.
- Modification des réservations d’opérations longues, du verrou corpus ou des
  barrières de pseudonymisation au titre d’une simple reprise d’entretien.
- Extension implicite à GitLab ou au verrouillage natif Nextcloud.
- Suppression manuelle de fichiers dans Nextcloud, changement du format natif,
  fusion automatique de tous les conflits ou nouveau moteur général de synchronisation.

## 2. Diagnostic établi et limites

Le cas observé concerne le provider coopératif WebDAV :
`verrous/<id>.lock.json`, distinct du fichier de données `entretiens/<id>.json`.
Le fichier fourni pendant l’investigation porte une ancienne acquisition,
un dernier renouvellement identique et un identifiant de poste différent du
profil courant. Cela explique le refus ; la cause initiale de l’absence de
libération et de renouvellement n’est pas établie.

Ne pas rattacher ce cas à une ancienne correction de locuteurs trouvée dans
le miroir sans preuve supplémentaire. La reproduction antérieure d’un problème
de nettoyage en mode natif ne démontre pas la cause du cas WebDAV coopératif.
Ne pas publier dans le dépôt les identifiants réels de compte, de poste, de
session, les adresses privées ou les documents du corpus ; utiliser des fixtures
synthétiques pour les tests.

### Pourquoi sept minutes ?

Valeurs à conserver pour déterminer l’éligibilité à la reprise d’un entretien :

- validité annoncée : 300 secondes ;
- marge d’horloge : 120 secondes ;
- battement : toutes les 60 secondes ;
- péremption : `refreshedAt + ttl + marge < maintenant`.

Une session qui renouvelle son droit reste protégée, même sans frappe.
Une fermeture normale le libère immédiatement. Après une interruption,
le délai rend la réservation **éligible à une récupération**, pas libre.
L’heure affichée pour le provider coopératif vient d’`acquiredAt` ;
les battements changent `refreshedAt`, pas cette heure d’acquisition.

**Sept minutes ne sont pas une garantie locale de publication.** Avant correction,
`ProviderPutConditionnel` renvoyait 420 secondes et `SessionsDEntretien` les
ajoutait à l’heure de réception de la réponse. Or `refreshedAt` a été fixé avant
l’échange. Même à horloges égales, une réponse retardée de 30 secondes peut
faire croire à A qu’il a encore un droit 30 secondes après que B juge la
réservation périmée. Le droit local est désormais borné séparément ; le
raccourcir ne suffit pas à annuler les envois déjà partis.

## 3. Ce que travail-julie a déjà corrigé

Les commits suivants appartiennent à `travail-julie` et sont intégrés dans
`baseV2`. Le problème observé ne signifie pas que leur fusion a été oubliée.

| Commit | Apport vérifié dans l’historique |
|---|---|
| `13b508a` | Réessais sur refus transitoires Nextcloud, sérialisation des gestes d’un poste, correction de la libération après déplacement d’un entretien en corbeille. |
| `fe5ef47` | Attente lorsque le serveur montre encore une réservation que ce poste vient de rendre. |
| `4297138` | Reprise de certaines opérations longues abandonnées sur le même poste, sans qu’elles se bloquent elles-mêmes. |
| `36b5bc6` | Fiabilisation des battements, des signatures et des reprises conditionnelles de réservations reconnues sur ce poste. |
| `ed34df2` | Réservation persistante réécrite « libre » à la libération, plutôt que suppression puis recréation ; adaptation des sessions et des badges. |

**Limite restante :** `reprendrePerimeDeCePoste()` exige le même `machineId`.
L’autorisation générale de reprise installée par `TransactionsCorpus` vise
le verrou des définitions, pas tous les entretiens. `orphelins()` et la
libération d’orphelin visent également les anciennes sessions du même poste.
La reprise guidée inter-postes utilise un parcours distinct, sans élargir ces autorisations.

Préserver ces corrections. En particulier, ne pas réintroduire le cycle
suppression/recréation des fichiers de réservation ni remplacer les gardes
conditionnelles par une écriture forcée.

## 4. Socle technique et points d’attention

Repères principaux :

- `src/main/verrous/types.ts` : péremption, marge et format libre ;
- `src/main/verrous/providerPutConditionnel.ts` : acquisition, battements,
  signature, versions serveur et libération conditionnelle ;
- `src/main/distant/sessions.ts` : droit temporaire, journal local,
  récupération, copies de divergence et publication ;
- `src/main/distant/contexte.ts` : exclusions du tirage et assemblage ;
- `src/main/distant/gardePublicationWebDAV.ts` : coordination des publications
  avec les définitions et traitement des envois incertains ;
- `src/main/webdav/client.ts` : conditions d’écriture, réessais et versions
  identiques après des écritures rapprochées ;
- `src/main/distant/transactions.ts` : vérification des entretiens avant
  suppression de définitions ;
- `src/main/index.ts`, `src/preload/index.ts`, `src/shared/distant.ts` : commandes
  et résultats publics, à étendre seulement selon les besoins du parcours ;
- `src/renderer/components/distant/RepriseCrash.vue`, `DivergenceCopie.vue`,
  `ConflitDistant.vue` : récupération et conflits existants ;
- `src/renderer/components/traiter/partages/DialogueSuppression.vue`,
  `donnees/EditionVariables.vue`, `themes/EditionThemes.vue` : refus visibles.

### Points de vigilance et limites de qualification

1. **Réservation et données sont deux fichiers distincts.** Remplacer le fichier
   de réservation sous sa version ne suffit pas à prouver qu’un ancien PUT
   d’entretien ne peut plus aboutir. Qualifier les publications déjà en vol,
   les réponses tardives et tous les chemins de retour de l’ancienne session.
2. **La récupération actuelle peut publier la copie locale.** Ne pas appeler
   `reprendreOrphelin()` comme un simple déverrouillage d’un autre poste.
   Auditer ce parcours avant et après toute reprise par une autre session.
3. **La réservation d’origine peut avoir disparu.** Au retour de l’ancien poste,
   la découverte d’une copie locale à préserver ne doit pas dépendre de la
   présence d’un verrou portant encore son ancienne signature.
4. **Le tirage précède certains dialogues.** Sauvegarder ou isoler la copie
   récupérable avant qu’un téléchargement puisse remplacer son contenu.
5. **Session ouverte et session interrompue sont confondues dans un contrôle.**
   `idsRecuperablesLocalement()` lit tout le journal, y compris les sessions
   courantes. La suppression de définitions teste actuellement cette liste
   comme si elle ne contenait que des interruptions. Reproduire avec un vrai
   gestionnaire de sessions, puis distinguer les états sans supprimer la garde.
6. **Nature de la réservation.** Marquer explicitement les réservations
   d’édition dès leur création. Le chemin du fichier et le préfixe de session
   ne suffisent pas à les distinguer des réservations d’opérations techniques.
   Ce changement concerne les fichiers de coordination, pas le format du corpus.

## 5. Lots de réalisation

### Lot A1 — rendre les refus visibles, sans changer les droits

- Distinguer actif, périmé, libre et état inconnu à partir des informations
  observées, sans accorder de droit par le seul affichage.
- Afficher la date complète et un bilan utilisateur court ; réserver les
  identifiants techniques et horodatages détaillés à une aide facultative.
- Montrer le refus directement dans la confirmation de suppression ;
  permettre Annuler et Réessayer, empêcher les doubles demandes.
- Transmettre au dialogue un motif et, si elle est connue, la cible du refus,
  sans déduire une action possible du texte d’une exception. Distinguer une
  réservation explicitement libre d’un fichier incomplet ou illisible.
- Pour l’affichage, exploiter le dernier renouvellement et la durée annoncée ;
  l’heure d’ouverture seule ne suffit pas à déterminer la péremption.

**Sortie :** aucun bouton apparemment inactif ; les refus sont compréhensibles.
Livrable indépendamment, sans modifier les règles de suppression ni proposer
un bouton de récupération tant que la capacité n’est pas disponible.

### Lot A2 — sécuriser la suppression avec des entretiens ouverts

- Reproduire le faux refus avec `SessionsDEntretien` et son vrai journal.
  Distinguer les sessions détenues et valides, les copies interrompues,
  les sessions dégradées ou en conflit et les opérations en cours.
  Ne pas retirer les sessions courantes des exclusions du tirage.
- Ne pas simplement soustraire `idsTenus()` du journal. Aujourd’hui les ids
  tenus échappent aussi aux relectures et aux contrôles finaux des réservations
  acquises par la transaction. Réutiliser leur session sans acquisition parallèle
  et revalider sa protection, sa base distante et sa révision locale avant envoi.
- Contrôler les usages dans **les deux versions**, publiée et locale, sans
  télécharger par-dessus la copie de travail. Une valeur supprimée localement
  mais encore publiée bloque la suppression de sa définition, tout comme une
  valeur ajoutée localement et pas encore publiée. Conserver les autres gardes
  du corpus partagé, notamment les usages dans les cas et les codages.
- Coordonner la vérification avec l’éditeur, les sauvegardes automatiques,
  la publication et la fermeture. Une saisie en attente ou un changement non
  maîtrisé impose une nouvelle vérification ou un refus. Ne jamais restaurer
  un ancien instantané par-dessus une sauvegarde plus récente en cas d’échec.
- Ne pas publier ni fermer implicitement un entretien pour réussir la commande.
  Si la vérification n’est pas possible, indiquer ce que l’utilisateur doit
  enregistrer, publier ou fermer avant de réessayer.

**Sortie :** une définition inutilisée peut être supprimée avec une session
courante vérifiée, sans modifier l’entretien. Une interruption, un usage ou
une protection incertaine restent bloquants. Pas de reprise inter-postes.

### Lot B — préserver les copies locales indépendamment de la réservation

Le journal local initial `.verrous-natifs.json` contenait des couples
`id → date`. Il protégeait déjà des fichiers du premier tirage, mais ne décrivait
ni la base de travail ni l’issue d’une publication. Les traces de session
coopératives peuvent évoluer sans migration des anciennes réservations.
Préserver le fonctionnement du verrouillage natif qui utilise aussi ce journal.

- Avant tout remplacement du miroir, y compris à l’ouverture ordinaire,
  croiser le journal, le manifeste du miroir, les fichiers de travail et les
  intentions d’envoi. La découverte d’une copie ne dépend pas du maintien
  de l’ancienne réservation, même si le nouveau poste a déjà libéré la sienne.
- Définir les informations locales durables nécessaires : destination, entretien,
  session, version et empreinte de la base publiée, copie ou référence protégée,
  éventuel envoi incertain. Réutiliser les traces existantes quand elles suffisent.
  Distinguer copie identique, modifications locales, envoi incertain et état
  indéterminé. Un journal corrompu n’équivaut pas à un journal vide : isoler
  les fichiers potentiellement concernés avant tirage ou suspendre celui-ci.
- **Ne jamais remplacer une copie potentiellement modifiée ni retirer sa
  dernière protection avant confirmation de sa sauvegarde durable.**
  `degraderInterne()` doit contrôler le résultat d’`ecrireCopieRecuperation()`.
  Si la copie échoue, révoquer tout de même l’écriture distante, conserver
  l’original protégé au redémarrage et proposer de réessayer. Ne pas confondre
  cette protection locale avec la détention d’un droit distant.
- Prévoir une écriture atomique et vérifiable, la reprise après interruption
  entre copie et mise à jour du journal, et plusieurs copies successives sans
  écrasement. Une copie identique prouvée ne crée pas de conflit artificiel.
- Au retour de l’ancien poste, proposer comparaison et récupération adaptées
  aux contenus disponibles. Aucun écrasement par défaut ni fusion promise
  sans base suffisante. Une confirmation de récupération donnée sur la base
  d’un ETag inchangé ne suffit pas : exiger un droit valide et revalider la base.

**Résultat :** `JournalSessionsWebDAV` suit la base publiée et l’identité de
session. Les essais couvrent le retour sans réservation, la copie identique,
le journal illisible et l’échec d’une écriture. Un arrêt brutal entre sauvegarde
et remplacement du miroir ne crée plus deux exemplaires du même brouillon.
La reprise ou la combinaison d’une copie attend l’écriture locale avant de
retirer l’exemplaire de secours. La confirmation d’une publication interrompue
s’appuie sur le contenu exact et la garde enregistrée pour cet envoi. Un doute
sur l’issue ne permet ni de rejouer l’envoi ni de forcer cette garde.

**Sortie :** après arrêt, erreur disque ou disparition de la réservation,
le travail déjà enregistré reste retrouvable ou protégé contre le remplacement.
Cette protection s’applique même quand aucune reprise inter-postes n’est proposée.

### Lot C — risques du changement de détenteur et limites du protocole

**Scénario de référence :** A envoie une modification de V1, la requête tarde.
B reprend la réservation et lit V1. Le PUT de A arrive ensuite : sa condition
sur V1 peut encore être satisfaite. Même sans modification de B, ce résultat
n’est pas compatible avec la promesse de reprise exclusive.

Objectifs de qualification pour une éventuelle reprise concurrente, non
couverte par l’hypothèse d’un seul poste actif :

1. **Coordination des publications.** Étudier en priorité `GardePublicationWebDAV` :
   elle coordonne déjà les envois avec les définitions et conserve une intention
   locale en cas d’incertitude. Vérifier ce que B peut réellement constater
   depuis un autre poste. Étudier une coordination brève entre reprise et
   publication, avec ordre d’acquisition explicite et sans attente utilisateur
   sous réservation. Ne jamais forcer le verrou corpus ni lever une barrière
   pour débloquer la reprise. Si une modification de ces mécanismes s’impose,
   la soumettre à une décision de périmètre distincte.
2. **Droit local plus court.** Calculer une échéance conservatrice à partir
   du début de l’échange, pas de la réception de sa réponse. Justifier que
   le droit de publier finit avant la première reprise admissible compte tenu
   des dérives, délais et réessais supportés. Traiter veille, saut d’horloge,
   réponse déjà trop ancienne et absence de référence temporelle fiable.
   En cas de doute, suspendre la publication et revalider. Ne pas modifier
   implicitement les durées des opérations longues ou du provider natif.
3. **Envois tardifs et incertains.** Auditer battements, sauvegardes, envois
   périodiques, fermetures, reprises après arrêt, résolution de conflit et
   réessais après refus de version. Distinguer requête retardée et réponse
   retardée. Une simple relecture avant PUT, un délai réseau côté client ou
   une version de données inchangée ne révoquent pas une requête déjà partie.
   Si son issue ne peut être rendue sûre, ne pas ouvrir l’édition sur B.
4. **Fiabilité des versions.** Vérifier les garanties de `If-Match` sur le
   serveur retenu, y compris quand une écriture ou un battement conserve le
   même ETag. Examiner `distinguerVersion()` et les réécritures qu’il déclenche.
   Une signature relue ne suffit pas si deux changements concurrents peuvent
   partager la même version. Sans arbitrage fiable, exclure la reprise concurrente.
5. **Reprise locale concurrente.** Vérifier le cas où A lance la récupération
   de sa session interrompue et B reprend entre le contrôle d’orphelin et la
   publication de A. La confirmation en cours sur A ne doit autoriser ni un
   envoi sans droit valide ni la libération de la réservation de B.

**Résultat sur Nextcloud B : arbitrage concurrent non garanti.** Sur cinq
réservations synthétiques distinctes, un renouvellement immédiat de même taille
a conservé l’ETag initial quatre fois. Dans ces quatre cas, un remplacement
sous cet ETag antérieur au renouvellement a été accepté (204) ; le cinquième
a été refusé (412). Dans six autres essais, deux comptes ont tenté le même
remplacement simultanément après changement de seconde : deux succès uniques
et quatre doubles refus temporaires (423). Ce dernier essai ne démontre ni
deux acquisitions réussies ni un arbitrage fiable dans toutes les courses.

**Décision pour D :** ne pas promettre un transfert concurrent. Le droit local
expire après 300 secondes depuis le début de l’échange. Au réveil après ce
délai, A suspend l’édition et protège sa copie au lieu de renouveler. B ne
propose la reprise qu’après 420 secondes, sans retenir de réservation pendant
la réflexion. Il prend ensuite la garde des publications sans forçage, vérifie
la version présentée et le contenu brut. Une publication qui retient la garde
bloque la reprise.

**Extension pour les publications indépendantes V2.** Avant le transfert,
changer la version de l’entretien par une écriture conditionnelle ajoutant un
saut de ligne, sans changer les données métier. Exiger la relecture exacte et
une version forte distincte ; sans preuve ou si le serveur refuse, l’ancien
poste garde sa réservation. Ne pas réessayer automatiquement. Vérifier ensuite
la garde et la réservation d’origine, enregistrer la tentative avant un seul
remplacement conditionnel de la réservation, exiger une signature conforme et
une version distincte, puis comparer l’entretien à sa nouvelle base. La
réutilisation d’une version dans une course demeure une limite du serveur.
[Essais de reprise et de transfert ralenti](plan-publications-collectives.md#codages-thématiques--distinguer-le-premier-usage-b).

### Lot D — préparer et confirmer la récupération d’un entretien

- Classer les réservations dans le main avec une règle commune aux aperçus,
  confirmations et parcours d’orphelins : édition ordinaire reconnue, opération
  technique, libre ou inconnue. Seule la première est éligible. Un chemin
  `verrous/<id>.lock.json` ne suffit pas : des opérations de thèmes,
  locuteurs, import ou pseudonymisation utilisent les mêmes fichiers.
  Vérifier la nature explicite de la réservation, conservée à chaque battement.
  Si elle manque ou est inconnue, refuser la reprise sans tenter de conversion
  ni de suppression. Ne pas déduire une session d’édition de l’absence de préfixe.
- Produire un aperçu lié à la destination, à l’entretien et à la réservation
  observée ; ne pas retenir une réservation pendant la réflexion utilisateur.
- Identifier « même compte » à partir de l’identité authentifiée sur la même
  instance Nextcloud, pas du nom d’affichage ou d’un paramètre renderer.
  Utiliser l’identifiant DAV plutôt que le nom de connexion et le comparer à
  l’identité authentifiée au moment de la reprise.
- Même compte démontré : **« Reprendre l’édition ici »**. « Vous pouvez reprendre
  l’édition à partir de la dernière version enregistrée en ligne. Des modifications
  plus récentes peuvent encore se trouver sur l’autre ordinateur. »
- Autre compte ou identité ambiguë : aucune reprise. La confirmation est
  annulable sans envoyer de demande de transfert.
- À la confirmation, revérifier dans le main les droits, la destination,
  le membership, la signature observée, la péremption et la version serveur.
  Un renouvellement ou remplacement depuis l’aperçu impose une actualisation.
- Prévoir une méthode dédiée, pas un appel direct à `forcer()` : cette méthode
  peut remplacer la version qu’elle vient de relire sans la comparer à l’aperçu.
  Lier contenu et version dans une même lecture, vérifier aussi `refreshedAt`
  et la durée, puis remplacer uniquement la version confirmée sous condition.
  Aucun repli vers une acquisition ordinaire après changement de détenteur.
- Après acquisition, relire ensemble le
  contenu et la version de l’entretien avant d’autoriser l’édition. Ne pas
  écraser une copie locale à récupérer. Prévoir l’échec ou l’arrêt entre
  acquisition et ouverture : reconnaître la tentative au redémarrage, sans
  publier une ancienne copie ni libérer le droit d’une autre session.
- Si la réponse est perdue, vérifier la signature sans second envoi.
  Une reprise interrompue n’autorise pas à publier le miroir précédent.
- Pour une suppression bloquée, annuler, ouvrir l’entretien concerné et
  reprendre depuis le bandeau si possible. Redemander ensuite la suppression ;
  aucune récupération en masse ni relance automatique.

**Sortie :** parcours piloté par le main, disponible dans la version de
travail pour les éditions coopératives éligibles uniquement.

## 6. Lot E — qualification de bout en bout

Écrire les tests de chaque lot au fil de sa réalisation. Le lot E vérifie
leur intégration, la compatibilité serveur et les parcours utilisateur réels.

### Tests mémoire et renderer

Compléter les suites existantes plutôt que construire un second protocole :

- `test/webdav/verrous.test.ts`, `verrous-concurrence.test.ts` ;
- `test/webdav/session.test.ts`, `scenario-e3b-divergence.test.ts` ;
- `test/webdav/suppressionDefinitions.test.ts` avec un vrai gestionnaire de
  sessions, pas seulement une doublure retournant `idsTenus()` ;
- tests renderer dédiés aux refus dans la confirmation et aux choix de reprise ;
- tests des appels IPC directs : droits, chemin, destination changée, aperçu
  périmé et tentative de reprise d’une réservation active.

Matrice de risques et critères attendus. Les essais effectivement réalisés
sont détaillés ci-dessous ; les cas concurrents hors périmètre ne sont pas
des garanties du protocole.

| Scénario | Preuve attendue |
|---|---|
| Poste A interrompu, même compte sur B | Reprise explicite ; seule la version publiée est promise sur B. |
| Poste A interrompu, autre compte sur B | Aucun bouton, aucun droit de reprise. |
| A renouvelle pendant la confirmation de B | Reprise refusée, droit de A intact. |
| B et C reprennent simultanément | Hors hypothèse ; tester les refus sans garantir l’exclusion sur les serveurs qui réutilisent les versions. |
| A revient après des modifications publiées par B | Copie locale préservée et conflit proposé, pas de publication automatique. |
| A revient avant toute modification publiée par B | Perte de droit respectée malgré les données distantes inchangées. |
| A revient avec une copie identique | Pas de conflit artificiel ni de blocage permanent. |
| A revient après reprise puis libération par B sans modification | Ancienne copie découverte sans l’ancienne réservation ; aucun envoi implicite. |
| Disque plein, journal corrompu ou arrêt entre copie et mise à jour du journal | Original protégé après redémarrage ; aucune purge ou réécriture silencieuse. |
| Plusieurs copies de récupération du même entretien | Chaque version distincte reste retrouvable sans écraser les précédentes. |
| PUT de A retardé avant traitement, puis réponse retardée après traitement | Reprise bloquée si la garde est retenue ou si la base change pendant la reprise. Après transfert confirmé, l’ancienne condition d’écriture est périmée ; si seule la réponse tarde, B conserve les données déjà publiées. |
| Battement tardif, veille ou décalage d’horloge | Droit mesuré depuis le début de l’échange ; arrêt si l’horloge revient avant cet échange. Reprise après 420 secondes révolues pour le poste et le serveur, avec au plus 120 secondes d’écart. |
| ETag conservé après battement ou acquisition | Relecture du contenu brut ; refus si le remplacement ne change pas la version. |
| B arrêté après acquisition, avant lecture ou avant ouverture | Reprise de la tentative sans publication d’un ancien miroir ni perte de copie. |
| Réponse de reprise perdue, lecture périmée ou version instable | Résultat reconnu ou inconnu explicitement ; pas de seconde acquisition aveugle. |
| Variable/modalité inutilisée, entretien courant à nous | Vérification possible sans publication parallèle de cet entretien. |
| Variable/modalité utilisée ou entretien tiers actif | Refus conservé et visible dans la confirmation. |
| Usage uniquement publié ou uniquement local | Refus dans les deux sens, sans publication forcée ni fermeture. |
| Sauvegarde, fermeture ou perte de droit pendant la suppression | Nouvelle vérification ou refus ; une restauration après échec ne détruit pas la dernière saisie. |
| Plusieurs réservations périmées bloquent une suppression | Choix ciblé, aucune reprise en masse, aucune suppression rejouée automatiquement. |
| Opération longue périmée, réservation inconnue ou illisible | Aucune reprise d’entretien, y compris par appel IPC direct. |
| Identifiants de connexion différents pour un même compte | Reconnaissance par l’identité authentifiée ; aucun privilège déduit du libellé. |
| Annulation, hors ligne, lecture seule ou changement de corpus | Aucune acquisition ni mutation indue. |
| B reprend pendant la récupération locale de A | A ne publie pas sur la seule foi de son contrôle initial et ne libère pas la réservation de B. |

Injecter les interruptions entre les étapes critiques : avant et après
écriture de la copie, mise à jour du journal, remplacement de la réservation,
lecture des données, autorisation d’éditer, publication et libération. Après
chaque redémarrage, vérifier les fichiers réellement présents, les droits et
les choix proposés, pas seulement la réponse de la commande.

### Bancs réels et parcours Electron

- Qualifier d’abord le provider coopératif sur Nextcloud B avec deux profils
  indépendants et deux comptes partageant un dossier synthétique isolé.
  Partir sans réservation préexistante et créer les réservations à tester
  avec la version de développement commune aux deux postes.
- Couvrir les retours après arrêt réel et les écritures retardées, pas seulement
  des appels directs au provider ; vérifier serveur, miroirs et renderer.
- Faire une non-régression sur Nextcloud A sans activer implicitement la reprise
  inter-postes des verrous natifs. GitLab reste inchangé.
- Dans pi, appeler `preparer_bancs_docker` avant les tests réels avec uniquement
  les bancs requis ; pas de pull, de reprovisionnement ni d’arrêt inutile.
- Ne pas utiliser le corpus utilisateur pour une recette destructive et ne
  pas libérer une réservation tierce pour faire passer un test.
- Un test sauté ou un serveur simulé ne constitue pas une preuve serveur réelle.

**Mesures sur Nextcloud B** (`test/webdav/mesureEdition-nextcloud.test.ts`,
corpus jetable, cinq tours par série). Comparaison avec la version de travail
avant optimisation, pas avec une version publiée. Médianes indicatives :

| Opération | Avant | Après |
|---|---|---|
| Badges, une réservation inchangée | 2 requêtes, 438 ms | 1 requête, 205 ms |
| Battement | 2 requêtes, 502 ms | 2 requêtes, 514 ms |
| Publication manuelle | 7 requêtes, 1 868 ms | 7 requêtes, 1 633 ms |

Le contrôle manuel est une lecture en parallèle, pas un renouvellement en
série. La publication périodique réutilise le battement. L’ouverture ordinaire
reste à trois requêtes sur ce cas. La reprise sur deux profils isolés avec
veille simulée a pris initialement environ 2,5 s à la confirmation (10 requêtes
DAV et une identification OCS). Après changement de version avant transfert :
3,95 s sur B (14 requêtes DAV et une identification OCS). Les quatre échanges
supplémentaires sont la lecture préalable de la réservation observée, l’écriture
neutre, sa relecture et la vérification de la garde du catalogue. Ce coût est
réservé à la reprise explicite. Les temps varient avec la charge. La vérification de
l’heure exploite la réponse de contrôle des droits, sans requête additionnelle.

### Bilan de qualification

- 1 075 tests ciblés hors bancs (49 fichiers), 7 tests réels Nextcloud A/B,
  8 parcours Electron, contrôle des types, compilation et `git diff --check`.
- `e2e/reservation-webdav.e2e.ts` : annulation puis confirmation, chargement
  de la dernière version en ligne et refus pour un autre compte. Deux profils
  indépendants sur B : arrêt réel de A après sauvegarde locale, reprise et deux
  publications sur B, puis deux arrêts réels de A, avant le remplacement du
  miroir et avant la mise à jour du journal. Après redémarrage, une seule copie
  du brouillon, comparaison, annulation puis récupération explicite depuis
  l’interface. Seul le délai de sept minutes est simulé en vieillissant la
  réservation synthétique après arrêt du processus.
- Deuxième scénario sur B : arrêt de A après acceptation de la publication
  mais avant traitement de la réponse. B ne peut pas forcer le transfert ; A
  retrouve le contenu accepté sans second envoi des données.
- `test/webdav/repriseEdition.test.ts` : requête ou réponse délibérément
  retardée, heure serveur absente ou incohérente, horloge locale reculée,
  renouvellement pendant la confirmation malgré une version réutilisée,
  garde remplacée, publication non arrivée et saisie locale postérieure.
  Ces injections sont réalisées en mémoire, pas sur un réseau de production.

Avant livraison : `npm run typecheck`, `npm run build`, tests ciblés de sessions,
réservations et suppressions, puis parcours Electron par les boutons normaux.

## 7. Documentation, livraison et suivi

Actualiser `docs/dev/distant/webdav.md`, le cycle des sessions et le guide
utilisateur. Décrire clairement « version en ligne » contre « copie locale »,
la récupération sur un autre poste et la conduite à tenir au retour du premier.
Ne pas présenter l’expiration comme une garantie qu’aucun travail ne reste ailleurs.

- [x] A1 : refus visibles et états fiables, sans modification des droits.
- [x] A2 : usages publiés et locaux contrôlés, sauvegardes concurrentes préservées.
- [x] B : copies locales protégées en cas d’arrêt, de disparition de la réservation ou d’échec disque.
- [x] C : délais, décalages d’horloge et envois retardés vérifiés dans le périmètre à un poste actif.
- [x] Avant D : même compte authentifié, un seul poste actif et contrôle des droits dans le main.
- [x] D : reprise guidée réservée aux sessions d’édition reconnues, sans rejeu destructif.
- [x] E : parcours sur Nextcloud B réel et Electron ; non-régression ciblée sur Nextcloud A.
- [x] Documentation et capacités publiques conformes au périmètre réellement livré.

**Limites maintenues :** pas de partage actif d’un compte, de reprise par un
tiers, ni de révocation serveur d’un envoi déjà parti. L’arbitrage concurrent
avec réutilisation d’ETag reste non démontré. Toute extension à ces cas devra
faire l’objet d’une décision distincte.
