# IF-7 — Magasin de projet (v1, propriétaire : Dev B)

Source : `src/dotnet/Loriot.Project`. Dossier `<présentation>.loriot/` : `project.json`, `media/`, `history/`, `.lock`.

- `IProjectStore.Open` rend une situation : `Ready`, `NoProject`, `DataElsewhere`, `DataMissing`, `CopiedPresentation`, `Locked`, et des avertissements (fichier en ligne seulement, copie de conflit, version plus récente, restauration, arrêt brutal, pièce jointe).
- `project.json` est tenu en nœuds JSON : tout champ inconnu est conservé. Sérialisation déterministe (`DeterministicJson`).
- Lien avec la présentation : partie XML personnalisée `<project xmlns="urn:loriot:project:1" id dataFolder>`.
- Archive : ZIP + `eapsilon-archive.json` (SHA-256 par fichier).
- Champs de `course` ajoutés par Dev B : `stepNavigation`, `skin`, `progressSeek`, `completion {kind, percent|count}`, `keyboard {singleKey, map}`, `indexNotes`, `linkTarget`, `lms {onPass12, onFail12}`.
