# Plan — reprendre une réservation d’entretien WebDAV périmée

**Statut : proposé. Aucun changement de comportement activé par ce plan.**

Branche de préparation : `correction-baseV2-Max`, issue de `baseV2`.
Ce document décrit le périmètre retenu après investigation ; il ne constitue
ni une qualification serveur ni une autorisation de déverrouiller un corpus réel.

## 1. Problème et décision produit

Une réservation d’entretien peut rester sur Nextcloud après une interruption.
Aujourd’hui, une réservation d’un autre poste peut encore empêcher l’édition
et les commandes corpus plusieurs jours après sa péremption, même lorsque
son propriétaire utilise le même compte sur le nouveau poste.

L’utilisateur voit « ouvert par … depuis HH:MM », sans date complète ni
indication de péremption. Lors d’une suppression de variable ou de modalité,
le refus apparaît dans la bannière générale derrière la confirmation :
le bouton semble ne rien faire, alors que la commande a échoué.

**Décision : une réservation périmée doit pouvoir être récupérée explicitement
par une personne autorisée, sans retourner sur l’ancien ordinateur.**
La péremption ne prouve pas l’absence de saisies locales non publiées :
elle ne rend donc pas automatiquement l’entretien libre.

| Situation | Comportement attendu |
|---|---|
| Réservation active de notre session actuelle | Réutiliser la session, sans acquisition parallèle. |
| Réservation active d’une autre session, même compte ou non | Consultation seule ; expliquer comment terminer l’édition sur l’autre poste. |
| Réservation périmée, même compte Nextcloud | Action « Reprendre mon travail ici », avec explication courte des données disponibles. |
| Réservation périmée, autre utilisateur autorisé | Action « Récupérer l’accès », avec avertissement explicite sur le travail éventuellement resté sur l’autre poste. |
| Copie locale à récupérer sur le poste courant | Préserver cette copie et proposer sa récupération ; ne pas la remplacer par le serveur. |
| Réservation illisible, version invérifiable ou observation en panne | Aucun droit déduit de l’absence d’information ; refus expliqué et possibilité de réessayer. |

Le nouveau poste reprend la dernière version **publiée sur le serveur**.
Il ne peut pas récupérer des saisies conservées uniquement sur un autre disque,
ni les frappes perdues avant leur enregistrement local.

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

Valeurs actuelles, à conserver pour les sessions d’entretien :

- validité annoncée : 300 secondes ;
- marge d’horloge : 120 secondes ;
- battement : toutes les 60 secondes ;
- péremption : `refreshedAt + ttl + marge < maintenant`.

Une session qui renouvelle son droit reste protégée, même sans frappe.
Une fermeture normale le libère immédiatement. Après une interruption,
le délai rend la réservation **éligible à une récupération**, pas libre.
L’heure affichée pour le provider coopératif vient d’`acquiredAt` ;
les battements changent `refreshedAt`, pas cette heure d’acquisition.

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
La reprise guidée inter-postes d’un entretien n’est donc pas livrée.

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
- `src/main/distant/transactions.ts` : vérification des entretiens avant
  suppression de définitions ;
- `src/main/index.ts`, `src/preload/index.ts`, `src/shared/distant.ts` : commandes
  et résultats publics, à étendre seulement selon les besoins du parcours ;
- `src/renderer/components/distant/RepriseCrash.vue`, `DivergenceCopie.vue`,
  `ConflitDistant.vue` : récupération et conflits existants ;
- `src/renderer/components/traiter/partages/DialogueSuppression.vue`,
  `donnees/EditionVariables.vue`, `themes/EditionThemes.vue` : refus visibles.

### Points à fermer avant d’ouvrir la reprise inter-postes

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
6. **Anciennes versions en circulation.** Vérifier les garanties avec les clients
   installés avant ce changement. Si un ancien parcours de récupération peut
   contourner la reprise, prévoir une restriction ou une mise à jour requise ;
   ne pas annoncer une sécurité que le protocole mixte ne permet pas de prouver.

## 5. Lots de réalisation

### Lot A — rendre les refus visibles et les états justes

- Distinguer actif, périmé, libre et état inconnu à partir des informations
  observées, sans accorder de droit par le seul affichage.
- Afficher la date complète et un bilan utilisateur court ; réserver les
  identifiants techniques et horodatages détaillés à une aide facultative.
- Montrer le refus directement dans la confirmation de suppression ;
  permettre Annuler et Réessayer, empêcher les doubles demandes.
- Distinguer les sessions actuellement détenues des copies interrompues dans
  le contrôle de suppression. Les usages réels d’une variable ou modalité
  restent bloquants selon la politique du corpus partagé.
- Conserver les protections d’un entretien ouvert sur ce poste, sans le
  republier ou le fermer implicitement pour réussir une suppression.

**Sortie :** aucun bouton apparemment inactif ; les refus sont compréhensibles
et les sessions courantes ne sont pas assimilées à des interruptions.
Ce lot n’active pas la reprise inter-postes.

### Lot B — préparer et confirmer la récupération d’un entretien

- Produire un aperçu lié à la destination, à l’entretien et à la réservation
  observée ; ne pas retenir une réservation pendant la réflexion utilisateur.
- Identifier « même compte » à partir de l’identité authentifiée sur la même
  instance Nextcloud, pas du nom d’affichage ou d’un paramètre renderer.
  Tenir compte des identifiants de connexion différents de l’identifiant DAV.
- Pour le même compte : « Reprendre mon travail ici ». Expliquer qu’il s’agit
  de la version en ligne et que des saisies peuvent rester sur l’ancien poste.
- Pour un autre compte autorisé : « Récupérer l’accès », avec avertissement
  explicite et confirmation. Pas de nouvelle confirmation technique inutile.
- À la confirmation, revérifier dans le main les droits, la destination,
  le membership, la signature observée, la péremption et la version serveur.
  Un renouvellement ou remplacement depuis l’aperçu impose une actualisation.
- Remplacer conditionnellement la réservation observée par un nouveau droit
  détenu par la session courante ; ne pas la supprimer puis tenter de la recréer.
- Après acquisition, relire la version distante fraîche avant toute édition,
  sans écraser une copie locale du poste courant encore à récupérer.
- Si deux personnes confirment simultanément, une seule acquiert le droit.
  Si la réponse est perdue, reconnaître notre signature avant de conclure
  à un échec ou de proposer une nouvelle tentative.
- Pour une suppression corpus bloquée, proposer la même récupération ciblée,
  puis refaire la vérification normale ; ne pas rejouer automatiquement une
  commande destructive ni récupérer tous les entretiens à l’aveugle.

**Sortie :** parcours complet par l’interface et contrôlé par le main.
Activation subordonnée à la qualification du lot C, pas à la seule réussite
technique du remplacement de la réservation.

### Lot C — préserver le travail de l’ancien poste

- Examiner le journal et les fichiers locaux avant tout remplacement du miroir.
  Distinguer copie identique au serveur, saisies locales non publiées et envoi
  dont le résultat est encore inconnu.
- Une session qui a perdu son droit ne publie ni automatiquement, ni par un
  ancien dialogue de reprise, sans retrouver un droit valide et revalider sa base.
- Préserver durablement une copie locale récupérable avant toute réconciliation.
  Ne promettre aucune récupération de frappes jamais enregistrées sur disque.
- Si la version distante a évolué, réutiliser les interfaces de comparaison et
  de fusion adaptées ; aucun écrasement par défaut, aucune fusion déclarée
  possible sans comparaison des données concernées.
- Auditer les sauvegardes, battements, publications périodiques, fermetures,
  reprises après arrêt et réconciliation d’envois incertains.
- Prendre en compte la reprise sans modification immédiate sur le nouveau
  poste : l’ancienne session ne doit pas retrouver un droit par le seul fait
  que l’ETag du fichier de données est encore inchangé.
- Qualifier les limites d’horloge et la durée du droit à partir des échanges
  réels, sans prolonger indûment un droit par une réponse réseau retardée.

**Sortie :** retour de l’ancien poste sans perte de copie récupérable ni
publication indue. Bloquer la livraison du lot B si cette propriété n’est
pas démontrée, notamment avec les versions de clients encore supportées.

## 6. Qualification

### Tests mémoire et renderer

Compléter les suites existantes plutôt que construire un second protocole :

- `test/webdav/verrous.test.ts`, `verrous-concurrence.test.ts` ;
- `test/webdav/session.test.ts`, `scenario-e3b-divergence.test.ts` ;
- `test/webdav/suppressionDefinitions.test.ts` avec un vrai gestionnaire de
  sessions, pas seulement une doublure retournant `idsTenus()` ;
- tests renderer dédiés aux refus dans la confirmation et aux choix de reprise ;
- tests des appels IPC directs : droits, chemin, destination changée, aperçu
  périmé et tentative de reprise d’une réservation active.

Matrice minimale :

| Scénario | Preuve attendue |
|---|---|
| Poste A interrompu, même compte sur B | Reprise explicite ; seule la version publiée est promise sur B. |
| Poste A interrompu, autre compte autorisé sur B | Avertissement puis reprise contrôlée. |
| A renouvelle pendant la confirmation de B | Reprise refusée, droit de A intact. |
| B et C reprennent simultanément | Un seul détenteur, aucune écriture inconditionnelle. |
| A revient après des modifications publiées par B | Copie locale préservée et conflit proposé, pas de publication automatique. |
| A revient avant toute modification publiée par B | Perte de droit respectée malgré les données distantes inchangées. |
| A revient avec une copie identique | Pas de conflit artificiel ni de blocage permanent. |
| PUT ou battement de A retardé, reprise sur B | Aucun ancien envoi ne peut écraser le travail autorisé ; résultat tardif reconnu. |
| Réponse de reprise perdue, lecture périmée ou version instable | Résultat reconnu ou inconnu explicitement ; pas de seconde acquisition aveugle. |
| Variable/modalité inutilisée, entretien courant à nous | Vérification possible sans publication parallèle de cet entretien. |
| Variable/modalité utilisée ou entretien tiers actif | Refus conservé et visible dans la confirmation. |
| Annulation, hors ligne, lecture seule ou changement de corpus | Aucune acquisition ni mutation indue. |
| Ancien client redémarré après la reprise | Sa récupération ne contourne pas le nouveau droit ; sinon incompatibilité explicitement traitée. |

### Bancs réels et parcours Electron

- Qualifier d’abord le provider coopératif sur Nextcloud B avec deux profils
  indépendants et deux comptes partageant un dossier synthétique isolé.
- Couvrir les retours après arrêt réel et les écritures retardées, pas seulement
  des appels directs au provider ; vérifier serveur, miroirs et renderer.
- Faire une non-régression sur Nextcloud A sans activer implicitement la reprise
  inter-postes des verrous natifs. GitLab reste inchangé.
- Dans pi, appeler `preparer_bancs_docker` avant les tests réels avec uniquement
  les bancs requis ; pas de pull, de reprovisionnement ni d’arrêt inutile.
- Ne pas utiliser le corpus utilisateur pour une recette destructive et ne
  pas libérer une réservation tierce pour faire passer un test.
- Un test sauté ou un serveur simulé ne constitue pas une preuve serveur réelle.

Avant livraison : `npm run typecheck`, `npm run build`, tests ciblés de sessions,
réservations et suppressions, puis parcours Electron par les boutons normaux.

## 7. Documentation, livraison et suivi

Actualiser `docs/dev/distant/webdav.md`, le cycle des sessions et le guide
utilisateur. Décrire clairement « version en ligne » contre « copie locale »,
la récupération sur un autre poste et la conduite à tenir au retour du premier.
Ne pas présenter l’expiration comme une garantie qu’aucun travail ne reste ailleurs.

- [ ] Lot A : refus visibles et distinction correcte des sessions.
- [ ] Lot B : récupération guidée même compte et autre compte autorisé.
- [ ] Lot C : anciennes copies préservées et anciens droits effectivement révoqués.
- [ ] Courses, réponses perdues, publications tardives et clients anciens qualifiés.
- [ ] Nextcloud B réel et parcours Electron qualifiés ; non-régression Nextcloud A.
- [ ] Documentation et capacités publiques conformes au périmètre réellement livré.

Difficulté : lot A ciblé ; lots B/C transversaux mais fondés sur des briques
existantes. La sécurité du retour de l’ancien poste conditionne la livraison,
pas seulement le fonctionnement du bouton de récupération. Aucun calendrier
ferme n’est déduit de cette lecture et de l’historique.
