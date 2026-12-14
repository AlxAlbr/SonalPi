# Corpus exemples — repères développeur

Les exemples sont des **corpus de travail modifiables** que l’utilisateur télécharge
sous forme d’archive ZIP, décompresse où il veut, puis ouvre. L’application ne livre
plus aucun corpus exemple : elle reconnaît le corpus ouvert et le suit sur place.
Renommer ou supprimer un entretien dans un exemple reste effectif à la prochaine ouverture.

## Six archives, une par usage

`src/shared/exemples.ts` décrit les paquets téléchargeables (`PaquetExempleId`) :

| Paquet | Archive | Contenu |
|---|---|---|
| `preparation` | `Sonal-parcours-preparer-et-suivre.zip` | Corpus vierge, avec `srt/`, `audio/` et `docs/`. |
| `traitement` | `Sonal-parcours-importer-et-traiter.zip` | Corpus vide avec la variable « Ville », avec `srt/`, `audio/` et `docs/`. |
| `analyse` | `Sonal-parcours-analyser-et-interpreter.zip` | Corpus annoté et `audio/`. |
| `organisation` | `Sonal-parcours-organiser-et-exporter.zip` | Corpus annoté et `audio/`. |
| `synth` | `Sonal-exemple-entretiens-importes.zip` | Quatre entretiens importés depuis les SRT et `audio/`. |
| `synth-annote` | `Sonal-exemple-corpus-annote.zip` | Corpus annoté et `audio/`. |

`ADRESSE_EXEMPLES` donne l’adresse de publication ; le bouton **Télécharger…** ouvre
`ADRESSE_EXEMPLES + nom de l’archive` dans le navigateur. Chaque parcours a sa propre
archive, si bien qu’un corpus ouvert par le bouton standard sait seul à quel usage il sert.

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
"exemple": { "version": 1, "contenu": "synth-annote", "parcours": "analyse" }
```

`parcours` est absent pour une exploration libre. `paquetDuMarqueur()` vérifie que
contenu et parcours sont cohérents (`EXEMPLES_PAR_PARCOURS`). Un marqueur inconnu
ou d’une autre version est ignoré : le corpus s’ouvre alors comme un corpus ordinaire.

À la **première ouverture**, `ExemplesLocaux.adopter()` ajoute le marqueur de copie
`corpus.crp.demo`, propre à ce dossier :

```text
id (nouveau), exemple, usage, racineSources ('.'),
parcours, parcoursApprentissage?, dernierParcoursId?
```

Le marqueur `exemple` est conservé. Deux décompressions de la même archive reçoivent
donc deux identités distinctes. Une archive décompressée par-dessus un exemple déjà
suivi remplace son entrée dans le registre. Un journal de transaction actif empêche
l’adoption. Un dossier en lecture seule produit un message invitant à décompresser
l’archive d’abord.

`identiteExemple()` vérifie le marqueur `demo` ; `ExemplesLocaux.reconnaitre()` vérifie
aussi le corpus qui le porte. Les corpus installés par les anciennes versions, dont le
`racineSources` est absolu, restent reconnus tels quels.

## Les trois entrées

- **Fenêtre des exemples ou catalogue des parcours** : `TelechargementExemple.vue`
  propose **Télécharger…**, puis **Ouvrir le corpus téléchargé…**. Le main
  (`exemples:choisirTelecharge`) refuse un corpus qui n’est pas un exemple, ou qui
  correspond à un autre paquet, sans le modifier. Le corpus accepté est adopté,
  sélectionné, puis ouvert par le cycle ordinaire ; un parcours lance ensuite son étape.
- **Ouvrir un corpus local** (`ouverture:preparer`, `corpus:choisirDossier`) : le
  corpus est adopté avant toute autre décision. Une démo de parcours est rattachée
  et le catalogue s’ouvre sur son parcours, sans bascule ni guide ; une exploration
  libre s’ouvre normalement et rejoint la liste des copies d’exemples.
- **Reprendre** : `useExemples.reprendreTravail()` vérifie l’accès enregistré puis
  ouvre le corpus. Aucun contenu n’est réappliqué.

## Mémoire du poste

Le `settings.json.exemples` du profil mémorise les travaux, un accès d’apprentissage
par parcours et la dernière exploration choisie pour chaque contenu. Les progressions
sont relues dans les corpus. Un travail peut être `pret`, `absent` ou `illisible` ;
les deux derniers états conservent son accès. **Retrouver mon dossier…** vérifie
l’identité d’un dossier déplacé ; une copie manuelle ne remplace pas un original
toujours présent.

## Recommencer

Il n’y a plus de remise à zéro sur place. **Recommencer avec un nouveau téléchargement…**
ouvre la même fenêtre de téléchargement : la nouvelle démo prend la place de l’ancienne
dans le registre, et l’ancienne reste sur le disque avec sa progression.

## Fichiers d’exercice

Les étapes qui demandent des fichiers ouvrent un sous-dossier (`srt/`, `audio/`, `docs/`)
de `racineSources`, résolu depuis le dossier du corpus ouvert (`exemples:voirSources`).

## Où intervenir et vérifier

| Besoin | Fichier |
|---|---|
| Paquets, marqueur d’origine, identité | `src/shared/exemples.ts`, `src/shared/format.ts` |
| Registre, adoption, vérification du paquet attendu | `src/main/exemples.ts` |
| Branchement sur l’ouverture et téléchargement | `src/main/index.ts` (`ouverture:preparer`, `exemples:*`) |
| Choix, reprise, ouverture d’un téléchargement | `src/renderer/composables/useExemples.ts` |
| Fenêtres | `DecouverteExemples.vue`, `CatalogueParcours.vue`, `TelechargementExemple.vue` |
| Construction des archives | `scripts/exemples/paquets.ts`, `scripts/exemples/construire.ts` |

Tests de référence : `test/exemples.test.ts` (marqueur, paquets, adoption, registre,
audios relatifs), `e2e/demo.e2e.ts` (téléchargement, ouverture standard, refus d’un
autre paquet) et les recettes `e2e/*-pas-a-pas.e2e.ts`.
