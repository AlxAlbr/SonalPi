# Sources des corpus exemples

Ce dossier n’est plus livré avec l’application. Il sert à construire les archives
ZIP que l’utilisateur télécharge depuis l’accueil :

```sh
npm run exemples:construire   # résultat dans out/exemples/
```

- `CorpusSynth/` : quatre transcriptions dans `srt/`, leurs audios dans `audio/`
  et le guide d’entretien dans `docs/`. Ce dossier n’est pas un corpus Sonal :
  les paquets de parcours le recopient tel quel, et l’exemple « Entretiens déjà
  importés » importe ses SRT.
- `CorpusSynthAnnot/` : corpus SonalPi2 au format natif 2, pour découvrir l’espace
  **Analyser et interpréter**, avec les quatre entretiens annotés, 30 thèmes,
  trois variables et les notes issues des fichiers `.sonal`.
  Les entretiens sont dans `entretiens/` et les formes d’onde dans `png/`.
  Ses neuf participations conservent leurs ids et index et possèdent neuf identités
  corpus distinctes, sans rapprochement des noms égaux.

Chaque archive contient un corpus marqué comme exemple, ses audios dans `audio/`
référencés relativement au corpus, et, pour les parcours de préparation et de
traitement, les fichiers d’exercice. Le détail est décrit dans
[docs/dev/accueil/exemples.md](../docs/dev/accueil/exemples.md).

Ne pas ouvrir ni modifier directement `CorpusSynthAnnot/` pour travailler :
construire les archives, puis ouvrir une archive décompressée.
