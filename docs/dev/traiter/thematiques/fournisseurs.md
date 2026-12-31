# Thématiques selon le fournisseur

Les opérations de réaffectation partagent le même contrat métier, mais leur
publication dépend du stockage. Cette page décrit uniquement les garanties
propres aux thématiques ; les transports généraux sont détaillés dans
[gestes par fournisseur](../../distant/gestes.md),
[GitLab](../../distant/gitlab.md) et
[WebDAV](../../distant/webdav.md).

## Coder dans un entretien Nextcloud

En édition ordinaire, retirer un codage, en poser un autre du même thème ou
réunir deux passages peut se publier sans réserver le catalogue. Un changement
de thème à plage constante suit la même règle pour la destination.

- **Coopératif** : un premier usage peut aussi être publié sans réserver le
  catalogue. La reprise exceptionnelle change la version de l’entretien avant
  de transférer le droit. La suppression d’un thème exige toujours le contrôle
  des entretiens, y compris ceux où aucun usage n’est encore publié.
- **Natif** : le premier usage est également indépendant si la prise est
  identifiable et change la version de l’entretien. Sinon, le catalogue reste
  réservé pour tout thème absent de la dernière version **publiée de cet
  entretien**. Après publication du retrait du dernier usage, le remettre
  redevient un premier usage. Une réservation native active reste bloquante,
  même depuis un autre poste du même compte.

La suppression d’un thème utilisé est déjà refusée sur Nextcloud. Les transferts
et divisions conservent la définition source et vérifient la cible réservée contre
l’aperçu. Le [comparateur](../../../../src/main/distant/correctionLocaleWebDAV.ts)
examine le fichier complet : un autre changement peut imposer la publication
protégée. Les deux parcours vérifient les définitions en ligne ; un ancien codage
sans définition ne permet pas de copier ce thème sur un nouveau passage.

## Nom et couleur d’un thème

Renommer ou recolorer un thème ne réaffecte aucun passage. Les codages gardent
l’identifiant du thème. `useThemesCorpus.modifierTheme` transmet le changement
à `corpus:modifierCategorie` et actualise l’affichage avec le catalogue renvoyé.
Une couleur appliquée à plusieurs thèmes est transmise en une seule demande.

Sur GitLab, `theme.modifier` passe par `TransactionsGitLab.executerDefinitions`.
La transaction relit le seul `corpus.crp` sous réservation, puis publie le
catalogue modifié en un commit. Pas de lecture des entretiens, même pour
une couleur appliquée à plusieurs thèmes.

Sur WebDAV, `theme.modifier` passe par `TransactionsCorpus.executer` et non par
le service de transfert. Sous la réservation du corpus, le service relit
`corpus.crp`, applique la modification aux définitions à jour, vérifie qu’aucune
dissociation de pseudonyme ne bloque la publication et envoie le catalogue sous
condition de version. Il ne consulte ni le dossier des entretiens ni leurs fichiers.
Le [banc de mesure](../../../../test/dimensionnement/mesures.test.ts) vérifie que
les codages et les changements indépendants déjà publiés restent intacts.

## Cycle commun des réaffectations

Une opération globale suit les étapes suivantes :

1. lire les définitions et les entretiens prévus ;
2. construire un aperçu avec des empreintes de fraîcheur ;
3. observer les obstacles sans réserver les fichiers ;
4. faire confirmer la demande et les choix ;
5. protéger chaque écriture selon le fournisseur ;
6. publier les entretiens puis, si nécessaire, le codebook final ;
7. persister le résultat avant de poursuivre ;
8. réconcilier explicitement toute réponse inconnue.

Le miroir local n’est jamais une source de secours pour décider qu’un fichier
distant est libre ou à jour. Une session locale active ou récupérable interdit
également son écrasement par une opération globale.

## Comparaison synthétique

| Capacité | Local | WebDAV | GitLab |
|---|---:|---:|---:|
| Transfert avec source conservée | oui | oui | oui |
| Division avec source conservée | oui | oui | oui |
| Transfert retirant la source | oui | non | oui |
| Fusion | oui | non | oui |
| Division retirant la source | oui | non | oui |
| Bilan partiel et reprise | journal local | oui | oui |

WebDAV conserve toujours la source. Les variantes destructives exigent un
inventaire final de tout le membership et restent fermées tant que cette garantie
n’est pas fournie par le parcours.

## Local

`TransactionsFichiersCorpus` prépare les candidats en mémoire et vérifie toutes
les sources avant la première écriture.

| Cas | Ordre d’écriture |
|---|---|
| Destination existante, source conservée | entretiens seuls |
| Nouvelle destination, source conservée | corpus intermédiaire puis entretiens |
| Fusion ou suppression de source | entretiens puis corpus final |

Une suppression contrôle également les entretiens sans mutation afin de vérifier
qu’aucune référence à la source n’a été ajoutée depuis l’aperçu.

Le journal `.transaction-fichiers.json` permet de reprendre après une coupure. Il
accepte uniquement les états initial, intermédiaire ou final prévus et refuse un
contenu inconnu. La transaction n’est pas atomique entre plusieurs fichiers,
mais son intention est persistée et terminée avant que le corpus soit de nouveau
exposé.

## Lectures des aperçus distants

Un nouvel aperçu ordinaire peut réutiliser les textes publiés du contexte,
comme les bilans de pseudonymisation et de locuteurs. À froid, seules les copies
du miroir dont [les octets et la version publiée sont vérifiés](../locuteurs/fournisseurs.md)
évitent un téléchargement. À chaud, les fichiers locaux ne sont plus relus. Ce cache en mémoire
(64 Mio au maximum pour un inventaire thématique) est indépendant des extraits
et des choix. Son dépassement ne bloque pas l’analyse. Les codages, obstacles et
détails sont recalculés. Une lecture partielle ne constitue pas un nouveau cache
complet. La reprise d’un lot relit tous les membres, même si les destinations
ne sont pas encore confirmées. Sur WebDAV, la publication relit directement
les cibles. Sur GitLab, hors reprise, elle peut vérifier les textes publiés
avec les métadonnées du fichier au commit contrôlé.

Sur WebDAV, renommer un thème ne périme pas les textes déjà lus. Après un
transfert, l’[aperçu d’import de correspondances](../pseudonymisation/fournisseurs.md#import-ciblé-de-correspondances)
relit les entretiens dont la version a changé, ainsi que tout fichier dont la
lecture ne peut pas être vérifiée. Le [scénario avec deux comptes](../../../../test/dimensionnement/enchainement.test.ts)
contrôle les codages après le transfert puis après l’import des pseudonymes.

## WebDAV

`ApercusThemesWebDAV` lit `corpus.crp` sur le serveur et le relit après
l’inventaire pour détecter un changement des définitions ou de la liste des membres.
Entre ces lectures, si des textes sont disponibles en mémoire ou vérifiables sur disque, une consultation
du dossier vérifie l’accès et les ETags forts. Toute version absente, ambiguë ou
changée impose un GET individuel. Le contenu téléchargé et son ETag proviennent
alors de la même réponse ; un ETag absent ou faible rend la source indisponible.

À la reprise d’une division, le premier inventaire lit systématiquement tous les
entretiens sur le serveur. Quand l’utilisateur valide sa nouvelle répartition,
Sonal contrôle les versions du dossier. Seuls les textes en mémoire dont la date
de modification était déjà stable et reste identique sont réutilisables, sous
réserve des contrôles de lecture, d’ETag et de taille. Au moindre doute, la source
est téléchargée. Si un entretien déjà observé a changé, les choix sont à revoir.

Un aperçu peut rester partiel pour un transfert ou une division conservant la
source. Les compteurs portent alors uniquement sur les membres réellement lus,
et les indisponibles sont nommés dans le bilan.

`OperationsThemesWebDAV` traite chaque entretien séparément :

1. réserver l’entretien avec le verrou natif ou le fichier conditionnel ;
2. relire le catalogue et l’entretien, puis comparer l’empreinte à l’aperçu ;
3. préparer la réaffectation et renouveler le droit avant publication ;
4. enregistrer l’envoi à vérifier, relire la cible et comparer la version **et les octets** ;
5. contrôler les références sous protection du corpus et publier sous condition de version ;
6. mettre à jour le miroir seulement après confirmation.

La réservation initiale suffit pour commencer la lecture si sa durée restante est
suffisante. Un droit conservé après une coupure est toujours revérifié. Les deux
lectures de la cible sont intentionnelles : Nextcloud peut conserver le même ETag
pour deux contenus de même taille modifiés dans la même seconde.

Le journal `.themes-webdav.json` conserve l’intention et le candidat avant le
PUT. Un refus HTTP certain est inscrit au bilan et le lot peut continuer. Une
coupure ou une réponse ambiguë arrête le lot : la réconciliation relit le serveur
et confirme uniquement le candidat exact, sans rejouer aveuglément l’écriture.

Les choix de division sont copiés une fois en mémoire pour la tentative confirmée.
Le journal conserve les destinations et la progression, mais ne recopie pas toute
la répartition à chaque envoi. Le contenu exact de la publication en attente,
choix appliqués compris, reste enregistré avant l’envoi. Le format reste lisible
avec les anciens suivis : leurs choix ne valent pas accord pour une nouvelle tentative.

La reprise réinventorie les sources, conserve les identifiants des destinations
déjà créées et redemande seulement les choix encore nécessaires. Clôturer un
suivi n’annule jamais les succès déjà publiés.

## GitLab

`ApercusThemesGitLab` résout un commit unique à chaque analyse. Au même SHA,
les textes du contexte sont réutilisables. À un nouveau SHA, le corpus est relu
et seuls les entretiens dont le contenu est reconnu dans l’arbre de ce commit
sont réutilisés ; sans inventaire fiable, les fichiers sont relus individuellement.
Les entretiens effectivement modifiés font ensuite l’objet d’une
observation ciblée des baux. Cette observation n’est pas une réservation : la
disponibilité est vérifiée à nouveau pendant l’exécution.

`OperationsThemesGitLab` utilise des commits courts :

- création éventuelle d’une destination sous le bail de `corpus.crp` ;
- réaffectation d’un entretien sous son bail ;
- garde légère du codebook dans chaque commit d’entretien ;
- finalisation séparée pour retirer les sources.

Sous la réservation de chaque cible, le catalogue est relu et le texte de
l’entretien est contrôlé au même commit. Le [lecteur partagé](../../../../src/main/gitlab/bilanGitLab.ts)
compare les octets en mémoire à l’empreinte SHA-256 fournie par GitLab avec le
dernier commit du fichier et son mode exécutable. Sans texte vérifiable
(au-delà de 1 Mio notamment) ou si l’empreinte manque ou diffère, téléchargement
direct à ce commit. Un refus d’accès bloque le traitement du fichier. La
comparaison avec l’aperçu confirmé reste obligatoire.

Seul un envoi confirmé et enregistré peut remplacer le texte correspondant
dans un bilan existant, dans la limite de 64 Mio. Ce remplacement ne valide
pas les autres fichiers : le prochain aperçu revérifie l’arbre et relit le
catalogue. Un bilan déjà ouvert conserve ses propres versions.

Le journal `.themes-gitlab.json` fixe l’opération, les destinations créées, les
succès, la phase et le contenu exact d’un éventuel envoi à vérifier. Les choix
de division restent en mémoire pendant la tentative. La reprise conserve les
identifiants des destinations, mais redemande la répartition des passages
restants, même pour un ancien suivi contenant les choix. Elle lit directement
les fichiers, sans dépendre du bilan. Une réponse de commit perdue est
recherchée dans l’historique puis vérifiée au SHA retrouvé ; aucun commit de
données n’est rejoué automatiquement.

Une opération destructive ne retire les sources qu’après relecture du catalogue
et contrôle de tous les membres à un même SHA, y compris les nouveaux membres
et les entretiens déjà réaffectés. Chaque texte est vérifié comme pour une
cible, puis les références sont recalculées. La finalisation publie le codebook
final avec une garde par entretien. Elle est limitée à 248 membres. Une nouvelle
référence ou une garde périmée bloque seulement cette finalisation : les
réaffectations déjà confirmées restent acquises.

Le mode `observes-libres` traite seulement les entretiens observés libres lors de
la confirmation. Les autres restent différés jusqu’à une reprise explicite.

## Suivi et changement de contexte

Les aperçus et suivis appartiennent au contexte fournisseur courant. Fermer le
contexte, changer de corpus ou changer de destination invalide les réponses en
vol et vide les caches associés.

Après un succès ou un bilan partiel, le renderer actualise le codebook, les
usages et les résumés. Une erreur d’actualisation ne transforme pas un succès
distant en échec et ne déclenche aucune nouvelle publication.

## Carte du code et tests

| Responsabilité | Local | WebDAV | GitLab |
|---|---|---|---|
| Aperçu | `main/operationsThemes.ts` | `main/distant/apercusThemesWebDAV.ts` | `main/gitlab/apercusThemes.ts` |
| Publication | `main/transactionsFichiers.ts` | `main/distant/operationsThemesWebDAV.ts` | `main/gitlab/operationsThemes.ts` |
| Journal | `.transaction-fichiers.json` | `.themes-webdav.json` | `.themes-gitlab.json` |

Tests principaux :

- local : `test/operationsThemes.test.ts` et
  `test/transactionsFichiers.test.ts` ;
- WebDAV simulé : `test/apercusThemesWebDAV.test.ts` et
  `test/operationsThemesWebDAV.test.ts` ;
- WebDAV réel : `test/webdav/themes-apercus-nextcloud.test.ts` et
  `test/webdav/themes-publication-nextcloud.test.ts` ;
- GitLab simulé : `test/gitlab/apercusThemes.test.ts` et
  `test/gitlab/operationsThemes.test.ts` ;
- GitLab réel : `test/gitlab/qualificationApercusThemes.test.ts` et
  `test/gitlab/qualificationThemes.test.ts` ;
- renderer distant : `test/themesOpsWebDAVRenderer.test.ts` et
  `test/themesOpsRenderer.test.ts`.
