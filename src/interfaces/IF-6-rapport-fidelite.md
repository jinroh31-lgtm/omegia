# IF-6 — Rapport de fidélité (propriétaire : Dev A) — GELÉE v1 (21/12/2026)

- Schéma : `src/schema/fidelity-report.schema.json` (type TS `FidelityReport`, C# `Loriot.Convert.Fidelity.FidelityReport`).
- Fichier `fidelity-report.json` produit à chaque conversion par `Loriot.Convert` ; statut par objet, effet et transition :
  `exact` / `approx` / `fallback` / `unsupported`, motif en français, `selectRef { slideId, shapeId?, effectId? }` (identifiants OOXML, utilisables par `IHostCommands.SelectShape` / `GotoSlide`).
- `benchRef` facultatif (architecture §2.4) : jamais rempli par la conversion seule ; ajouté seulement d'après `bench/latest.json`.
- `product` = "Eapsilon". Un export lisible (`fidelity-report.html`) est produit par `FidelityReportWriter.ToHtml`.
