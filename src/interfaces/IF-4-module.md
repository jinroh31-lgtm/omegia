# IF-4 — Format du module publié et protocole de données (propriétaire : Dev A) — GELÉE v1 (21/12/2026)

Arborescence : architecture §4.2. Précisions figées :
- `data/course.js` : `LRT.put("course", "<json CoursePayload>")` — schéma `src/schema/loriot-course-payload.schema.json`.
- `data/s/<slideKey>.js` : `LRT.put("s/<slideKey>", "<json SlidePayload>")` — schéma `src/schema/loriot-slide-payload.schema.json`.
  `SlidePayload.slide` est un `SlideModel` (IF-1) ; `assets` associe l'identifiant d'actif du modèle au chemin publié (`m/i/<sha256-12>.<ext>`, `m/a/…`, `m/r/…`).
- `lrt/pre.js` (tampon `window.LRT.q`) est chargé **avant** `data/course.js` ; le runtime vide la file au démarrage.
  Ordre dans `index.html` : `lrt/pre.js`, `data/course.js`, `lrt/boot.<h>.js` (attribut `data-runtime="lrt/lrt.<h>.js"`).
- CSP de `index.html` : `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'`. Aucun attribut `style` ni script en ligne : styles posés par CSSOM uniquement.
- Point de montage de la coquille : `<main id="lrt-root">` ; section `#lrt-unsupported` (attribut `hidden`) ; `<noscript>`.
- Les textes visibles et `<meta name="generator">` portent le nom de produit **Eapsilon**.
- API de banc `window.LoriotBench` (seulement avec `?bench=<jeton>`) : `loadCase(slideKey, {transition?})`, `seek(ms)` (résolu après deux images), `step(n)`, `trigger(objectId)`, `state()` → `{ slide, step, steps, triggers, t, diagnostics, events }`, `versions()` (M-9 du jury : versions consignées par le banc).
- Implémentation de référence : runtime `src/web/scripts/build.mjs` ; publication de développement `src/web/scripts/publish-sample.mjs` (Dev B reprend l'assemblage officiel dans `Loriot.Publish/Module`, en consommant `Loriot.Publish/Scene` côté .NET).
