# GitLab — repères développeur

GitLab est utilisé par ses API REST, **sans clone Git**. Une destination fixe
le compte, le projet, la branche et la racine du corpus. `ContexteGitLab` assemble
lecture, coordination, sessions et transactions au-dessus du miroir commun.
L’[authentification](authentification-gitlab.md) est un service séparé.

## Lecture cohérente du dépôt

`LecteurGitLab` résout la branche en commit avant l’inventaire. Toutes les lectures
d’un tirage utilisent ce commit ; les empreintes sont celles des blobs, pas des
ETags WebDAV. Les chemins, la pagination, les liens symboliques et sous-modules
sont contrôlés avant installation dans le miroir.

Le tirage conserve les candidats locaux protégés. Consulter une copie ou lire
un entretien ne crée ni corpus ni session d’écriture. La préparation d’ouverture
et la bascule utilisent les gardes du [contexte commun](README.md).

## Baux et publication gardée

L’édition courante utilise `BailGitLab`, pas un verrou LFS assimilé à une session.
Les marqueurs versionnés vivent sous `.sonal/verrous/` ; la ressource dépend de
la branche et du chemin distant, indépendamment du nom local de la destination.
Le détenteur comprend utilisateur, machine, session et génération.

**Le même compte GitLab sur deux postes ne donne pas le même droit d’édition.**
Un droit est produit par l’acquisition et revalidé avant publication. Une ancienne
identité ou un fichier local ne permet pas de s’en attribuer un. Les rythmes de
publication, renouvellement et expiration sont dans `parametresSession.ts`.

`SessionGitLab` relit le fichier après acquisition, conserve les modifications
locales et publie un plan sous droit valide. Le commit porte les gardes de fichiers
(`last_commit_id`) et la coordination attendue. La validation des références
empêche aussi une session de réintroduire une définition retirée entre-temps.

Deux files ont des rôles distincts : `FileOperationsContexte` ordonne les gestes,
tirages et fermetures ; `FileCommitsGitLab` sérialise les commits d’une destination,
même pour des ressources différentes. Ne pas les remplacer par un minuteur
qui regrouperait arbitrairement les écritures.

## Transactions et limites

Les transactions lisent une base serveur fraîche et préparent la mutation à
l’écart du miroir actif. Celui-ci n’est installé qu’après confirmation.

- Une définition simple protège `corpus.crp`.
- Un ajout dépendant de sources garde aussi les versions publiées qu’il utilise.
- Une suppression de définition contrôle les usages et les futures publications
  de session. Un tri par contenu est une lecture sur corpus calme, pas une prise
  de droit globale sur tous les entretiens.
- Supprimer un entretien protège corpus et entretien ; retrait et archivage
  distant font partie du même commit. La récupération locale reste séparée.
- Les lots depuis les vues corpus protègent chaque entretien ; ils ne sont pas
  un remplacement du corpus complet depuis le renderer.

Le nombre d’actions et la taille du corps HTTP sont bornés avant envoi, coordination
comprise. Un geste exigeant un seul commit ne peut pas être découpé implicitement
pour contourner sa garde. Les lots spécialisés ont leur propre protocole de
fractionnement et de reprise ; voir `limitesPublication.ts` et `publication.ts`.

## Réponse perdue et reprise

`PublieurGitLab` distingue confirmé, refusé et **indéterminé**. Une coupure ne
prouve pas que le commit a échoué. `JournalPublicationGitLab` conserve l’intention
et le candidat ; la réconciliation recherche une publication conforme avant
tout rejeu. Un refus de branche sans changement des gardes peut suivre le réessai
borné du publieur ; une publication inconnue ne relève pas de ce simple réessai.

Après interruption, la reprise contrôle destination, source, candidat et droit
courant. Elle n’hérite pas automatiquement d’un droit précédent encore actif.
Supprimer les marqueurs ou journaux pour forcer la reprise détruirait ces garanties.

## Médias et périmètre fonctionnel

Les médias du dépôt peuvent être téléchargés en flux, y compris depuis LFS,
puis servis par le lecteur local. Une base média WebDAV externe reste une
configuration du poste : ses secrets ne vont pas dans le dépôt. Les actions LFS
vers une autre origine sont refusées ; ne pas assimiler « LFS annoncé » et
« tout transfert média disponible ».

Les capacités du parcours normal restent distinctes des services techniques :
le téléversement média général et les documents du projet ne sont pas ouverts
sur GitLab. La migration dispose d’un chemin de copie spécialisé, pas d’une
permission générale de téléversement. Voir [gestes.md](gestes.md) et
[migration SonalPi1](../migration/README.md#gitlab--publication-et-reprise).

## Conversion d'un corpus local

`src/main/conversionGitLab.ts` copie le corpus local ouvert dans un projet GitLab
existant, puis l'ouvre par `ServiceOuvertureGitLab.ouvrirCopie`.

- `verifierProjetVierge` n'admet que README, licence, `.gitignore` et
  `.gitattributes` ; un dépôt sans aucun commit est accepté.
- Les entretiens partent en commits bornés par `verifierBornesAnticipees`,
  puis `corpus.crp` seul dans un dernier commit : tant qu'il manque, le projet
  n'est pas un corpus.
- Les audios sont déposés en `If-None-Match: *` dans un sous-dossier de la base
  média WebDAV choisie, désignés par `audioDistant` avec le fournisseur `webdav`.
  La base média est enregistrée avec la destination à l'ouverture.
- Les documents du projet ne sont pas copiés ; le bilan les compte.
- En cas d'échec, `nettoyerConversionGitLab` supprime les fichiers créés, gardés
  par leur `last_commit_id`, `corpus.crp` d'abord, puis les audios déposés.

Le sens inverse passe par `copierVersLocal`, décrit dans [webdav.md](webdav.md).
Tests : `test/conversionGitLab.test.ts`.

## Charger le banc de qualification local

Le banc existant fournit `~/TestGitlabLocal/qualification.env`, hors du dépôt.
Le `.env` à la racine du projet utilise une ancienne configuration et ne suffit
pas à activer les qualifications actuelles. Réutiliser les comptes, projets et
jetons du banc ; ne pas les recréer et ne pas copier ses secrets dans le dépôt.

Dans pi, préparer le service avec `preparer_bancs_docker` avant les tests réels.
Charger ensuite sa configuration dans le terminal des tests :

```sh
set -a
. "$HOME/TestGitlabLocal/qualification.env"
set +a
export NODE_EXTRA_CA_CERTS="$GITLAB_CA"

npx vitest run test/gitlab/contrat-gitlab.test.ts
npx vitest run test/gitlab/qualification*.test.ts
npx playwright test e2e/gitlab-consultation.e2e.ts --project=local --workers=1
```

Le certificat du banc doit être explicitement approuvé ; ne pas désactiver la
vérification TLS. Avec `node --env-file`, les références comme `${GITLAB_CA}`
ne sont pas développées : fournir `NODE_EXTRA_CA_CERTS` avant le démarrage de Node.
Les scénarios OAuth tournent avec un seul worker, car le port de callback est fixe.
Les recettes d’ouverture utilisent un projet synthétique dédié à chaque corpus,
avec `corpus.crp` à sa racine. L’interface courante ne demande plus de sous-dossier
technique : adapter les fixtures plutôt que réintroduire ce réglage pour les tests.
Les reprises de migration passent par « Reprendre un passage à SonalPi2 ».
Sans coffre sécurisé, les recettes rétablissent d’abord la connexion après une
relance forcée ; elles ne placent jamais les secrets dans les fichiers de suivi.
Exécuter les campagnes REST et Electron l’une après l’autre : leurs amorçages
partagent les branches du banc, et les nouveaux droits dépendent aussi de ses
tâches d’arrière-plan. Des campagnes simultanées peuvent fausser ces préconditions.
La campagne longue des baux reste une qualification supplémentaire, activée par
`GITLAB_BAIL_CAMPAIGN=1` ; elle n’est pas incluse dans la commande de contrat ordinaire.

## Où intervenir et vérifier

Tout ce qui suit est sous `src/main/gitlab/` :

| Responsabilité | Modules |
|---|---|
| Transport et tirage figé | `client.ts`, `lecture.ts` |
| Ouverture et contexte | `ouverture.ts`, `contexte.ts` |
| Coordination et files | `bailGitLab.ts`, `fileOperations.ts` |
| Session et candidat local | `assemblageSession.ts`, `session.ts`, `journalSession.ts` |
| Préparation et mutations corpus | `transactions.ts`, `preparationDefinitions.ts`, `referencesDefinitions.ts` |
| Commits, journal et reprise | `publication.ts`, `journalPublication.ts`, `reprise.ts` |
| Transferts binaires | `transfert.ts`, `lfs.ts` |

Tests mémoire : `test/gitlab/session.test.ts`, `test/gitlab/transactions.test.ts`,
`test/gitlab/definitionsSources.test.ts`, `test/gitlab/bailPublication.test.ts`
et `test/gitlab/journal.test.ts`. Les tests `qualification*.test.ts`,
`test/gitlab/contrat-gitlab.test.ts` et `e2e/gitlab-consultation.e2e.ts` utilisent
le banc réel. Leur réussite locale ne certifie pas quotas, stockage objet externe,
charge maximale ou comportement de toutes les instances institutionnelles.
