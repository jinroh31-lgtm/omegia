// Publication de DÉVELOPPEMENT (Dev A) d'un module HTML5 autonome à partir d'un modèle interne JSON.
// Arborescence conforme à IF-4 (architecture §4.2). L'assemblage officiel (Loriot.Publish/Module, lanceur
// modifiable, SCORM, contrôle pré-publication) est la tâche B6 de Dev B : ce script sert au module d'exemple,
// aux tests e2e et au banc. Usage : node scripts/publish-sample.mjs [modèle.json] [actifs.json] [sortie]
import { createHash } from 'crypto';
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, statSync, readdirSync } from 'fs';
import { dirname, resolve, extname, relative, join } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modelPath = resolve(process.argv[2] ?? resolve(root, 'fixtures/sample-model.json'));
const assetsPath = resolve(process.argv[3] ?? resolve(root, 'fixtures/sample-assets.json'));
const out = resolve(process.argv[4] ?? resolve(root, 'dist/sample-module'));
const PRODUCT = 'Eapsilon';
const model = JSON.parse(readFileSync(modelPath, 'utf8'));
const assetFiles = JSON.parse(readFileSync(assetsPath, 'utf8'));
const runtime = JSON.parse(readFileSync(resolve(root, 'dist/runtime/runtime-manifest.json'), 'utf8'));
const sha = (b) => createHash('sha256').update(b).digest('hex');

rmSync(out, { recursive: true, force: true });
for (const d of ['lrt', 'data/s', 'm/i', 'm/a', 'm/r', 'files']) mkdirSync(resolve(out, d), { recursive: true });

// actifs : nom par empreinte de contenu (dédoublonnage, publication incrémentale)
const published = {};
for (const [id, file] of Object.entries(assetFiles)) {
  const src = resolve(dirname(assetsPath), 'assets', file); const buf = readFileSync(src);
  const ext = extname(file).toLowerCase(); const dir = ['.mp4', '.m4a', '.mp3', '.wav'].includes(ext) ? 'a' : 'i';
  const rel = `m/${dir}/${sha(buf).slice(0, 12)}${ext}`; writeFileSync(resolve(out, rel), buf); published[id] = rel;
}
const usedAssets = (slide) => { const ids = new Set(); JSON.stringify(slide, (k, v) => { if (typeof v === 'string' && published[v]) ids.add(v); return v; }); return Object.fromEntries([...ids].map(i => [i, published[i]])); };
const put = (key, obj) => `LRT.put(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(obj))});\n`;

const course = {
  format: 'loriot.course', version: 1, title: model.slides[0]?.title.auto ?? 'Module', lang: 'fr', product: PRODUCT,
  slideSize: model.slideSize,
  slides: model.slides.map(s => ({ key: s.key, title: s.title.auto, hidden: s.hidden, file: `data/s/${s.key}.js` })),
  capabilities: ['steps', 'triggers', 'transitions', 'media'],
};
writeFileSync(resolve(out, 'data/course.js'), put('course', course));
for (const s of model.slides) writeFileSync(resolve(out, `data/s/${s.key}.js`), put(`s/${s.key}`, { format: 'loriot.slide', version: 1, slideSize: model.slideSize, slide: s, assets: usedAssets(s), fonts: [] }));

for (const f of [runtime.lrt, runtime.css, runtime.boot]) copyFileSync(resolve(root, 'dist/runtime', f), resolve(out, 'lrt', f));
writeFileSync(resolve(out, 'lrt/LICENCES.txt'), `${PRODUCT} — avis de licence du module publié\n\nRuntime ${PRODUCT} (moteur, rendu, coquille) : licence MIT.\nAucune bibliothèque tierce n'est incluse dans le runtime.\nPolices d'auteur embarquées : aucune dans ce module (la police est fournie par le système).\n`);
// fichier lié par chemin relatif (F-029)
writeFileSync(resolve(out, 'files/a-propos.html'), `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>À propos</title></head><body><p>Fichier lié depuis le module.</p></body></html>\n`);

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'">
<meta name="generator" content="${PRODUCT}">
<title>${esc(course.title)} — ${PRODUCT}</title>
<link rel="stylesheet" href="lrt/${runtime.css}">
<!-- ajouts de l'auteur : début (préservé à la republication) -->
<!-- ajouts de l'auteur : fin -->
</head>
<body>
<noscript><p>Ce module de formation a besoin de JavaScript pour s'afficher. Activez JavaScript dans votre navigateur puis rechargez la page.</p></noscript>
<section id="lrt-unsupported" hidden><h1>Navigateur non pris en charge</h1><p>Ce module nécessite une version récente de Chrome, Edge, Firefox ou Safari. Mettez votre navigateur à jour puis rouvrez ce fichier.</p></section>
<main id="lrt-root" aria-label="${esc(course.title)}"></main>
<script src="data/course.js"></script>
<script src="lrt/${runtime.boot}" data-runtime="lrt/${runtime.lrt}"></script>
</body>
</html>
`;
// L'amorce charge le runtime ; le runtime a besoin de LRT avant data/course.js : on fournit un tampon minimal.
writeFileSync(resolve(out, 'lrt/pre.js'), 'window.LRT=window.LRT||{q:[],put:function(k,j){this.q.push([k,j]);}};\n');
writeFileSync(resolve(out, 'index.html'), html.replace('<script src="data/course.js"></script>', '<script src="lrt/pre.js"></script>\n<script src="data/course.js"></script>'));

// inventaire (non lu à l'exécution)
const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
walk(out);
const manifest = { format: 'loriot.module-manifest', product: PRODUCT, toolVersion: '0.1.0', files: files.map(p => relative(out, p).split('\\').join('/')).sort().map(path => { const b = readFileSync(resolve(out, path)); return { path, size: b.length, sha256: sha(b) }; }) };
writeFileSync(resolve(out, 'LORIOT-MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`module publié : ${out} (${files.length + 1} fichiers)`);
