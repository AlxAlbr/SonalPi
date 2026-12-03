# Empaquetage et CI — fabriquer une application installable

Le build de développement et le paquet distribué sont deux étapes distinctes :

```text
npm run build       electron-vite → out/
npm run pack:dir    build + electron-builder → dist/<plateforme>-unpacked/
npm run pack        build + electron-builder → dist/ et paquets natifs
```

La configuration vit dans le champ `build` de `package.json`.
Le paquet est fabriqué pour la plateforme de la machine ou du runner : un paquet
Linux validé sous WSL ne constitue pas une validation Windows ou macOS.

## Ressources à préserver

| Configuration | Pourquoi elle existe |
|---|---|
| `files: ["out/**"]` | Embarquer le code compilé ; electron-builder ajoute les dépendances de production nécessaires. |
| `asarUnpack: ["**/pdf.worker*.mjs"]` | Rendre le worker PDF accessible hors de `app.asar`, sinon l’aperçu peut rester noir. |
| `extraResources` pour `CorpusTest` | Fournir les sources et le modèle annoté des [corpus exemples](../accueil/exemples.md). |
| `extraResources` pour `ressources/docsCadreExemples` | Fournir les [documents exemples](../preparer/docs-cadre.md) hors asar. |

Les ressources sont lues depuis `resources/` en mode empaqueté ; ne pas utiliser
un chemin du dépôt de développement. Les scripts npm d’installation et de
fabrication restent ceux de `package.json`.

Les cibles sont AppImage et deb pour Linux, NSIS pour Windows et DMG pour
macOS. Les icônes viennent de `build/icon.ico` et `build/icon.png`.
Windows peut afficher « éditeur inconnu ». Sur macOS, le DMG est
universel (Intel et Apple Silicon), comme en V1. La signature locale « ad hoc »
(`identity: "-"`) scelle l'application finale sans certificat Apple. Elle ne
certifie pas l'identité de l'éditeur et ne remplace pas la notarisation : macOS
peut encore bloquer le premier lancement d'une application téléchargée.

Le hardened runtime est désactivé pour ce build de test sans certificat, afin
d'éviter le refus de chargement des bibliothèques signées localement. Contrairement
à la V1 (`identity: null`), la V2 est explicitement resignée après l'empaquetage.
La CI vérifie la signature et les deux architectures, puis monte le DMG final et
vérifie à nouveau la signature sur une copie de l'application avant l'upload.
Le nom du fichier exemple `Declaration traitement DPO.txt` est sans accent pour
éviter qu'un changement de normalisation Unicode invalide la signature à la copie.
Il faudra revoir ces réglages pour une distribution signée et notarisée par Apple.

Le lecteur PDF `pdfjs-dist` déclare la dépendance native optionnelle
`@napi-rs/canvas` pour le rendu et les compléments graphiques côté Node.js.
L'application utilise ce lecteur pour extraire le texte des transcriptions PDF ;
l'aperçu des documents PDF utilise, lui, les fonctions graphiques du navigateur.
La CI conserve pour l'instant Canvas et installe ses variantes macOS Intel et ARM,
à la version du module JavaScript installé, avant l'empaquetage. L'installation forcée se fait dans un dossier temporaire, sans
modifier les dépendances ni le verrou du projet. Les deux variantes sont ensuite
copiées dans `node_modules/@napi-rs/` ; cette préparation est aussi nécessaire
pour fabriquer localement un paquet universel.

Chaque variante porte un nom propre à son architecture et le chargeur Canvas
choisit celle du Mac au lancement. La règle `mac.x64ArchFiles`, malgré son nom,
autorise uniquement ces deux fichiers identiques entre les paquets intermédiaires
à rester séparés, sans fusion binaire. Les autres bibliothèques restent soumises
aux vérifications habituelles. La CI contrôle aussi l'architecture de chacun des
deux fichiers Canvas dans l'application finale, pour vérifier la présence des
deux variantes annoncées.

## CI GitHub

Le dépôt de référence est maintenant `AlxAlbr/SonalPi` (`origin`). `main` porte
encore la V1 ; cette page décrit les fichiers de workflow présents sur les
branches V2, pas le workflow V1 de la branche par défaut.

`.github/workflows/_package.yml` porte la fabrication commune V2 :

1. installer les dépendances avec `npm ci` sous Node.js 22 ;
2. exécuter le typage et les tests Vitest sur Linux ;
3. si ces vérifications réussissent, fabriquer les plateformes demandées,
   puis déposer leurs artefacts.

Le workflow **Build SonalPi V2 — toutes les plateformes**, défini dans
`.github/workflows/build.yml`, se déclenche à chaque push sur les trois branches :

- `baseV2` ;
- `max-suite-aide2` ;
- `essai-crp-multionglet`.

`test-new-design` est exclue des déclenchements automatiques, quel que soit
l'auteur du push. Un déclenchement manuel reste possible lorsque le workflow
est disponible. Cette exclusion n'annule pas une exécution déjà lancée.

Chaque exécution fabrique Windows (`.exe`), Linux (`.AppImage`, `.deb`) et macOS
(`.dmg`) après le typage et les tests. Si un nouveau push arrive sur la
même branche, son exécution remplace celle encore en cours ; les builds des
branches différentes restent indépendants. Cela peut consommer davantage de
minutes GitHub Actions, particulièrement pour Windows et macOS.

Les workflows V2 ne se déclenchent pas sur les tags et ne publient aucune release.
Le workflow réutilisable ne contient plus d'étape de publication et tous ses
appelants n'accordent que la permission `contents: read`. La commande
`npm run pack` utilise `--publish never`. Le workflow V1 sur `main` reste inchangé.

Des fichiers de workflow manuel existent aussi pour cibler une seule plateforme.
Sur `build-correct-mac`, chaque push déclenche uniquement le workflow macOS,
après le typage et les tests communs.
GitHub exige qu'un workflow avec `workflow_dispatch` soit présent sur la branche
par défaut pour proposer son déclenchement ; les nouveaux workflows V2 ne sont
donc pas tous disponibles dans l'interface après leur seul import sur `baseV2`.
Les artefacts des workflows V2 sont conservés sept jours. Pour les télécharger,
ouvrir l'onglet **Actions** du dépôt, sélectionner l'exécution correspondant à la
branche et au commit voulus, puis récupérer `sonalpi-windows`, `sonalpi-linux`
ou `sonalpi-macos` dans la section **Artifacts**. Ces archives servent à tester
les applications ; elles ne sont pas envoyées à l'updater des utilisateurs V1.

Un build de validation produit donc des artefacts sans créer de release stable.
La version applicative est `2.0.0`, sans tag ni release associés à ce changement.
Le format natif `2` est indépendant de cette version. Ne pas créer de tag V2 dans le circuit stable
V1 avant d'avoir validé la politique de publication et le passage des utilisateurs
vers la V2. La continuité des mises à jour et la migration des corpus sont des
chantiers distincts du déplacement du code source.

La CI n’exécute pas les recettes Electron ni ne démarre les bancs Docker.
Un paquet fabriqué et des tests serveur sautés ne qualifient donc pas le parcours
distant. Pour les règles de push et le rôle de GitHub, voir [remotes](git-remotes.md).

## Essai d'installation sur macOS

L'artefact `sonalpi-macos` contient uniquement
`Sonal V2-2.0.0-universal.dmg` : l'ouvrir, copier `Sonal V2.app` dans Applications,
puis lancer cette copie. GitHub enveloppe toujours l'artefact dans une archive ZIP,
mais il n'y a plus de seconde distribution ZIP de l'application à l'intérieur.
Pour le test, envoyer uniquement le DMG, sans recompresser l'application depuis Windows.

Si macOS refuse le lancement, essayer « Ouvrir quand même » dans Réglages système
→ Confidentialité et sécurité, uniquement si la provenance du paquet est sûre.
Ne pas désactiver Gatekeeper globalement. Ce build n'est pas notarisé : une
signature technique valide ne garantit pas son acceptation par Gatekeeper.

Si le message « endommagé » persiste, conserver son texte exact, le modèle du Mac,
la version de macOS et les sorties de ces commandes :

```sh
codesign --verify --deep --strict --verbose=2 "/Applications/Sonal V2.app"
spctl --assess --type execute --verbose=4 "/Applications/Sonal V2.app"
```

La première vérifie l'intégrité de la signature ; la seconde peut refuser ce
build même si cette intégrité est correcte, faute de notarisation.
Un build réussi dans la CI ne valide pas l'installation sur le Mac destinataire.

## Vérifier un paquet local

Après `npm run pack:dir`, contrôler :

- `resources/CorpusTest/CorpusSynth/` avec `srt/`, `audio/` et `docs/` ;
- `resources/CorpusTest/CorpusSynthAnnot/` avec `corpus.crp`, `entretiens/` et `png/` ;
- `resources/docsCadreExemples/` ;
- le worker PDF dans `resources/app.asar.unpacked/out/renderer/assets/`.

Les exemples peuvent être testés dans le paquet Linux sans Docker :

```sh
EXEMPLES_E2E_EXECUTABLE="$PWD/dist/linux-unpacked/sonalpi2" \
  npx playwright test e2e/exemples-paquet.e2e.ts --project=local --workers=1
```

Cette recette vérifie l’installation des deux exemples et leurs références audio,
avec un sélecteur de dossier simulé. Compléter sur la plateforme cible par un
contrôle manuel : installer, choisir un vrai dossier, ouvrir les documents du
projet et vérifier l’aperçu PDF. Sous WSLg, la recette simulée ne valide pas le
sélecteur natif Windows.
