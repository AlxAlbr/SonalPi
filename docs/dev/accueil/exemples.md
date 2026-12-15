# Corpus exemples — repères développeur

Les exemples sont des **corpus de travail modifiables** que l’utilisateur télécharge
sous forme d’archive ZIP, décompresse où il veut, puis ouvre. L’application ne livre
plus aucun corpus exemple : elle reconnaît le corpus ouvert et le suit sur place.
Renommer ou supprimer un entretien dans un exemple reste effectif à la prochaine ouverture.

## Deux archives, une par exemple

`src/shared/exemples.ts` décrit les exemples téléchargeables (`ExempleId`) :

| Exemple | Archive | Contenu |
|---|---|---|
| `synth` | `Sonal-exemple-entretiens-importes.zip` | Quatre entretiens importés depuis les SRT, avec `audio/`, `srt/` et `docs/`. |
| `synth-annote` | `Sonal-exemple-corpus-annote.zip` | Corpus annoté et `audio/`. |

`ADRESSE_EXEMPLES` donne l’adresse de publication ; le bouton **Télécharger…** ouvre
`ADRESSE_EXEMPLES + nom de l’archive` dans le navigateur. Les parcours n’ont pas
d’archive propre : leurs démos sont préparées par l’application à partir de ces
exemples (voir plus bas).

Les audios sont référencés **relativement au corpus** (`audio/1Coordinatrice.mp3`).
`CorpusStore` résout ces chemins depuis le dossier du corpus et refuse ceux qui en sortent.
Le dossier décompressé peut donc être déplacé sans perdre ses enregistrements.

## Construire et publier les archives

```sh
npm run exemples:construire   # produit out/exemples/*.zip
```

`scripts/exemples/paquets.ts` construit chaque paquet à partir de `CorpusTest/`
(sources `CorpusSynth/` et modèle `CorpusSynthAnnot/`, validé par
`scripts/exemples/modeleExempleNatif.ts`). Les archives sont ensuite à publier à
l’adresse `ADRESSE_EXEMPLES`. Les tests et les recettes e2e utilisent le même module
pour simuler une archive décompressée.

## Deux marqueurs : l’origine et la copie

Le `corpus.crp` d’une archive porte un marqueur **figé**, posé à la construction :

```json
"exemple": { "version": 1, "contenu": "synth-annote" }
```

`paquetDuMarqueur()` le lit. Un marqueur inconnu ou d’une autre version est ignoré :
le corpus s’ouvre alors comme un corpus ordinaire.

À la **première ouverture**, `ExemplesLocaux.adopter()` ajoute le marqueur de copie
`corpus.crp.demo`, propre à ce dossier :

```text
id (nouveau), exemple, usage ('libre'), racineSources ('.'), parcours ({})
```

Une archive devient donc toujours une exploration libre. Les démos des parcours
portent en plus `parcoursApprentissage` et `dernierParcoursId`.

Le marqueur `exemple` est conservé. Deux décompressions de la même archive reçoivent
donc deux identités distinctes. Une archive décompressée par-dessus un exemple déjà
suivi remplace son entrée dans le registre. Un journal de transaction actif empêche
l’adoption. Un dossier en lecture seule produit un message invitant à décompresser
l’archive d’abord.

`identiteExemple()` vérifie le marqueur `demo` ; `ExemplesLocaux.reconnaitre()` vérifie
aussi le corpus qui le porte. Les corpus installés par les anciennes versions, dont le
`racineSources` est absolu, restent reconnus tels quels.

## Les trois entrées

- **Fenêtre des exemples** : `TelechargementExemple.vue` propose **Télécharger…**,
  puis **Ouvrir le corpus téléchargé…**. Le main (`exemples:choisirTelecharge`)
  refuse un corpus qui n’est pas un exemple, ou qui correspond à l’autre exemple,
  sans le modifier. Le corpus accepté est adopté, sélectionné, puis ouvert par le
  cycle ordinaire.
- **Ouvrir un corpus local** (`ouverture:preparer`, `corpus:choisirDossier`) : le
  corpus est adopté avant toute autre décision et rejoint la liste des copies
  d’exemples. Une démo de parcours déjà préparée est rattachée et le catalogue
  s’ouvre sur son parcours, sans bascule ni guide.
- **Reprendre** : `useExemples.reprendreTravail()` vérifie l’accès enregistré puis
  ouvre le corpus. Aucun contenu n’est réappliqué.

## Mémoire du poste

Le `settings.json.exemples` du profil mémorise les travaux, un accès d’apprentissage
par parcours et la dernière exploration choisie pour chaque contenu. Les progressions
sont relues dans les corpus. Un travail peut être `pret`, `absent` ou `illisible` ;
les deux derniers états conservent son accès. **Retrouver mon dossier…** vérifie
l’identité d’un dossier déplacé ; une copie manuelle ne remplace pas un original
toujours présent.

**Supprimer** (liste « Mes copies ») place le dossier de la copie dans la corbeille du
système (`shell.trashItem`), puis la retire du registre ; la copie la plus récente
devient alors la dernière utilisée. Le corpus ouvert ne peut pas être supprimé, et un
dossier qui porte désormais une autre identité n’est jamais effacé. Une copie dont le
dossier est introuvable est seulement retirée de la liste.

## Démos des parcours

`exempleRequis()` indique l’exemple dont un parcours a besoin. Au lancement d’un
parcours sans démo, `useExemples.preparerDemo()` :

1. demande d’abord l’exemple par `TelechargementExemple.vue` s’il n’a jamais été
   ouvert (aucune copie `pret` dans le registre). Une fois le corpus téléchargé
   accepté, l’exemple n’est pas ouvert : la préparation de la démo enchaîne ;
2. ouvre `InstallationParcours.vue`, qui propose un dossier sous
   `Documents/Sonal/Apprentissage/<parcours>` (`emplacementsApprentissage`) ;
3. appelle `corpus:creerNouveau(dir, nom, parcours)`. Le main prépare la démo hors de
   la destination (`ExemplesLocaux.preparerParcours()`), ferme le contexte courant,
   puis la publie dans un dossier vide.

| Parcours | Exemple requis | Démo préparée |
|---|---|---|
| `preparation` | aucun | Corpus vierge et `docs/Guide-entretien-demo.txt`, livré dans `ressources/parcoursPreparation`. `racineSources` vaut `'.'`. |
| `traitement` | `synth` | Corpus vide avec la variable « Ville ». `racineSources` pointe vers la copie « Entretiens à coder », qui fournit `srt/`, `audio/` et `docs/`. |
| `analyse`, `organisation` | `synth-annote` | Copie propre de `corpus.crp`, `entretiens/`, `png/` et `audio/` de la copie « Entretiens déjà codés », avec une nouvelle identité. `racineSources` vaut `'.'`. |

La copie source est l’exploration libre utilisée en dernier (`copieSource()`). Elle
n’est jamais modifiée ; une démo d’analyse reprend toutefois les changements que
l’utilisateur y a faits. Une transaction inachevée sur la copie source, un dossier
de destination non vide ou déjà suivi bloquent la préparation.

**Recommencer dans une nouvelle démo…** relance la même préparation : la nouvelle démo
prend la place de l’ancienne dans le registre, et l’ancienne reste sur le disque avec
sa progression.

## Fichiers d’exercice

Les étapes qui demandent des fichiers ouvrent un sous-dossier (`srt/`, `audio/`, `docs/`)
de `racineSources`, résolu depuis le dossier du corpus ouvert (`exemples:voirSources`).
Pour la démo d’import, ce dossier est la copie « Entretiens à coder » : si elle est
supprimée ou déplacée, les fichiers d’exercice ne sont plus trouvés.

## Où intervenir et vérifier

| Besoin | Fichier |
|---|---|
| Paquets, marqueur d’origine, identité | `src/shared/exemples.ts`, `src/shared/format.ts` |
| Registre, adoption, vérification de l’exemple attendu, préparation des démos | `src/main/exemples.ts` |
| Branchement sur l’ouverture et téléchargement | `src/main/index.ts` (`ouverture:preparer`, `exemples:*`) |
| Choix, reprise, ouverture d’un téléchargement | `src/renderer/composables/useExemples.ts` |
| Fenêtres | `DecouverteExemples.vue`, `CatalogueParcours.vue`, `TelechargementExemple.vue`, `InstallationParcours.vue` |
| Construction des archives | `scripts/exemples/paquets.ts`, `scripts/exemples/construire.ts` |

Tests de référence : `test/exemples.test.ts` (marqueur, paquets, adoption, registre,
démos des parcours, audios relatifs), `e2e/demo.e2e.ts` (téléchargement, ouverture
standard, préparation des démos, refus de l’autre exemple) et les recettes `e2e/*-pas-a-pas.e2e.ts`.
