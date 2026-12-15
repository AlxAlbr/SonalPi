# Sources des corpus exemples

Ce dossier n’est plus livré avec l’application. Il sert à construire les archives
ZIP que l’utilisateur télécharge depuis l’accueil :

```sh
npm run exemples:construire   # résultat dans out/exemples/
```

- `CorpusSynth/` : quatre transcriptions dans `srt/`, leurs audios dans `audio/`
  et le guide d’entretien dans `docs/`. Ce dossier n’est pas un corpus Sonal :
  l’exemple « Entretiens à coder » importe ses SRT et recopie ces trois dossiers,
  qui servent ensuite au parcours « Importer et traiter ».
- `CorpusSynthAnnot/` : corpus SonalPi2 au format natif 2, pour découvrir l’espace
  **Analyser et interpréter**, avec les quatre entretiens annotés, 30 thèmes,
  trois variables et les notes issues des fichiers `.sonal`.
  Les entretiens sont dans `entretiens/` et les formes d’onde dans `png/`.
  Ses neuf participations conservent leurs ids et index et possèdent neuf identités
  corpus distinctes, sans rapprochement des noms égaux.

Il y a deux archives, une par exemple. Chacune contient un corpus marqué comme exemple
et ses audios dans `audio/`, référencés relativement au corpus. Les démos des parcours
ne sont pas archivées : l’application les prépare à partir de ces exemples. Le détail est décrit dans
[docs/dev/accueil/exemples.md](../docs/dev/accueil/exemples.md).

Ne pas ouvrir ni modifier directement `CorpusSynthAnnot/` pour travailler :
construire les archives, puis ouvrir une archive décompressée.
