# IF-1 — Modèle interne (propriétaire : Dev A, revue : Dev B) — GELÉE v1.0.0 (21/12/2026)

- **Référence publiée** : `src/schema/loriot-model.schema.json` (JSON Schema draft-07, fermé : `additionalProperties: false`).
- **Types TS** : `src/web/packages/model-types/src/index.ts` ; le schéma est **généré** depuis ces types par
  `src/web/scripts/gen-schema.mjs` et un test (`model-types/test/schema.test.ts`) échoue s'il n'est pas à jour.
  Écart assumé par rapport à §3.2 (« source de vérité = JSON Schema ») : l'outil génère dans l'autre sens ; le schéma committé reste l'artefact publié et vérifié.
- **Types C#** : `src/dotnet/Loriot.Model/` (mêmes noms de propriétés en camelCase, sérialisation déterministe §3.3).
- Unités : EMU, 60 000es de degré, 100 000 = 100 %, millisecondes. Couleurs : chaîne `RRGGBBAA` (sRGB, résolue à la conversion).
- Ajouts compatibles par rapport au §3.2 (écrits explicitement) : `Fill`, `Line`, `PathCommand`, `Action`, `VisualEffects`, `PictureNode`, `TableNode`, `ChartNode`, `MathNode`, `StaticObjectNode` détaillés ; `FallbackSegmentRef.asset/columns/frames` (planche de sprites publiée) ; `PRODUCT_NAME = "Eapsilon"`.
- Toute rupture passe par une note de révision dans `coordination.md` et `architecture.md`.
