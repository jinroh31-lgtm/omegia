# IF-3 — HostGateway (v1, propriétaire : Dev B)

Contrats : `src/dotnet/Loriot.HostBridge.Core/Contracts.cs` (net8.0, testable sans Windows). Mise en œuvre : `HostGatewayCore` (file, garde, nouvel essai) + `Loriot.HostBridge` (COM, Win32).

- `IHostSession` : `ReadAsync` → `OmSnapshot` (points), `LightFingerprintsAsync` (N2). `ConversionPipeline.MapOm` l'adapte au DTO de `Loriot.Convert`.
- `IHostExport` : `ExportSlideAsync`, `ExportShapeAsync` (PNG ; SVG refusé `svgNotSupportedByThisBuild`), `SaveCopyAsAsync`, `CreateVideoAsync(VideoRequest)` : **toujours sur une copie jetable** ouverte sans fenêtre ; refus `authorPresentation` si on désigne l'original.
- `IHostCommands` : `GotoSlideAsync`, `SelectShapeAsync` (alimenté par `FidelityItem.selectRef`).
- `IHostWrites` : `Written` / `Queued` / `Refused(raison)`. `StartNewUndoEntry` avant chaque écriture, annonce à l'auteur, refus en lecture seule.
- Garde : boîte de dialogue, diaporama, enregistrement, hôte bloqué ⇒ rien n'est envoyé, mise en file.
