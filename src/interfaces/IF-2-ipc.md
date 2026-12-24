# IF-2 — Canal complément ↔ application (v1.2, propriétaire : Dev B)

Source de vérité : `src/dotnet/Loriot.Ipc` (compilé aussi en source dans le complément).

- **Transport** : canal nommé `loriot-<16 hex du SHA-256 du SID>`, serveur = application, `PipeOptions.CurrentUserOnly` seul (il pose l'ACL au SID ; .NET lève une exception si on lui joint une `PipeSecurity`, contrairement à ce que le prototype P02 laissait croire).
- **Trame** : longueur 4 octets petit-boutiste + JSON UTF-8, 4 Mo au plus. JSON-RPC 2.0.
- **Session** : `%LOCALAPPDATA%\loriot\run\session.json` = `{appPid, sessionToken, pipeName, appPath}`. Premier message obligatoire `host.hello` portant le jeton ; sinon erreur −32001 et fermeture.

| Sens | Méthode | Forme |
|---|---|---|
| complément → app | `host.hello` (requête) | `HostHello` → `HostHelloResult` |
| complément → app | `host.event` | `HostEvent` ; `seq` croissant, un événement en retard est ignoré |
| complément → app | `ui.command` | `UiCommand` (commande, bascule, contexte) |
| app → complément | `ui.state` | `UiState` différentiel ; `theme` ∈ `light`, `dark`, `highContrastLight`, `highContrastDark` (jury T-6) |
| app → complément | `app.ping` (requête) | `{ok:true}` |

`presentationFullName` peut être une adresse `https://` (fichier ouvert dans un dossier OneDrive) : l'application la ramène au chemin local (`CloudPath`).
