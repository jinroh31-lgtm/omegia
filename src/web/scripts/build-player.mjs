// Runtime officiel du module (Dev B) : moteur + rendu (Dev A) + coquille @loriot/player + LMS, IIFE ES2020.
// Sortie : dist/player-runtime/{boot.<h>.js, lrt.<h>.js, lrt.<h>.css, runtime-manifest.json}
//          dist/lms-sim/{lms-sim.html, lms-sim.<h>.js, lms-sim.<h>.css} (plateforme simulée, F-209)
import { readGuide } from './guide.mjs';
import { build, transform } from 'esbuild';
import { createHash } from 'crypto';
import { cpSync, readFileSync, writeFileSync, mkdirSync, rmSync , existsSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { localize } from './ui-strings.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const blanche = resolve(root, '../..');
const h = (b) => createHash('sha256').update(b).digest('hex').slice(0, 10);
const alias = {
  '@loriot/engine': resolve(root, 'packages/engine/src/index.ts'),
  '@loriot/render': resolve(root, 'packages/render/src/index.ts'),
  '@loriot/model-types': resolve(root, 'packages/model-types/src/index.ts'),
  '@loriot/lms': resolve(root, 'packages/lms/src/index.ts'),
  '@loriot/lms-sim': resolve(root, 'packages/lms-sim/src/index.ts'),
  '@loriot/video': resolve(root, 'packages/video/src/index.ts'),
  '@loriot/book': resolve(root, 'packages/book/src/index.ts'),
  '@loriot/dialogue': resolve(root, 'packages/dialogue/src/index.ts'),
  '@loriot/activity': resolve(root, 'packages/activity/src/index.ts'),
  '@loriot/quiz': resolve(root, 'packages/quiz/src/index.ts'),
  '@loriot/narration': resolve(root, 'packages/narration/src/index.ts'),
  '@loriot/player': resolve(root, 'packages/player/src/index.ts'),
};
const HEADER = '/*! Omegia — runtime du module (licence MIT). Aucune dépendance tierce. */';
async function bundle(entry) {
  const r = await build({ entryPoints: [entry], bundle: true, format: 'iife', target: 'es2020', write: false, legalComments: 'eof', banner: { js: HEADER }, minify: true, alias });
  return Buffer.from(r.outputFiles[0].contents);
}
// Les URI d'espaces de noms XML (SVG, MathML…) ne sont pas des ressources : seules les autres URL sont refusées.
const NS = /http:\/\/www\.w3\.org\/(2000\/svg|1999\/xhtml|1999\/xlink|1998\/Math\/MathML|XML\/1998\/namespace|2001\/10\/synthesis)|http:\/\/adlnet\.gov\/expapi\/|https:\/\/w3id\.org\/xapi\/cmi5\//g;
// seules adresses permises : les lecteurs des services vidéo (F-063), utilisés quand l'auteur a posé une vidéo de ce service
const VIDEO = /https:\/\/(www\.youtube-nocookie\.com\/embed\/|player\.vimeo\.com\/video\/|geo\.dailymotion\.com\/player\.html)/g;
function noUrl(name, buf) { if (/https?:\/\/[a-z0-9]/i.test(buf.toString().replace(NS, '').replace(VIDEO, ''))) throw new Error(`URL http(s) dans ${name}`); }

// ---- runtime du module
const out = resolve(root, 'dist/player-runtime');
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const js = await bundle(resolve(root, 'packages/player/src/main.ts'));
const tokens = readFileSync(resolve(blanche, 'design/out/tokens.css'), 'utf8');
const css = Buffer.from([tokens, readFileSync(resolve(root, 'packages/render/src/lrt.css'), 'utf8'), readFileSync(resolve(root, 'packages/player/src/player.css'), 'utf8'), readFileSync(resolve(root, 'packages/quiz/src/quiz.css'), 'utf8'), readFileSync(resolve(root, 'packages/activity/src/activity.css'), 'utf8'), readFileSync(resolve(root, 'packages/dialogue/src/dialogue.css'), 'utf8'), readFileSync(resolve(root, 'packages/book/src/book.css'), 'utf8')].join('\n'));
const boot = readFileSync(resolve(root, 'packages/player/src/boot.es5.js'), 'utf8');
await transform(boot, { target: 'es5', loader: 'js' });
if (/=>|\bconst\b|\blet\b|`|\bclass\b|\.\.\./.test(boot.replace(/\/\*[\s\S]*?\*\//g, ''))) throw new Error('boot.es5.js : syntaxe ES2015+ détectée');
for (const [n, b] of [['lrt.js', js], ['lrt.css', css], ['boot.js', Buffer.from(boot)]]) noUrl(n, b);
const names = { lrt: `lrt.${h(js)}.js`, css: `lrt.${h(css)}.css`, boot: `boot.${h(boot)}.js` };
writeFileSync(resolve(out, names.lrt), js); writeFileSync(resolve(out, names.css), css); writeFileSync(resolve(out, names.boot), boot);
writeFileSync(resolve(out, 'runtime-manifest.json'), JSON.stringify(names, null, 2) + '\n');

// ---- plateforme simulée
const simOut = resolve(root, 'dist/lms-sim');
rmSync(simOut, { recursive: true, force: true }); mkdirSync(simOut, { recursive: true });
const simJs = await bundle(resolve(root, 'packages/lms-sim/src/page.ts'));
const simCss = Buffer.from(tokens + '\n' + readFileSync(resolve(root, 'packages/lms-sim/src/page.css'), 'utf8'));
noUrl('lms-sim.js', simJs);
const sn = { js: `lms-sim.${h(simJs)}.js`, css: `lms-sim.${h(simCss)}.css` };
writeFileSync(resolve(simOut, sn.js), simJs); writeFileSync(resolve(simOut, sn.css), simCss);
writeFileSync(resolve(simOut, 'lms-sim.html'), readFileSync(resolve(root, 'packages/lms-sim/src/page.html'), 'utf8').replace('%JS%', sn.js).replace('%CSS%', sn.css));
// ---- pages de l'application (WebView2) : réglages des diapositives, publication
const uiOut = resolve(root, 'dist/app-ui');
rmSync(uiOut, { recursive: true, force: true }); mkdirSync(uiOut, { recursive: true });
const uiCss = Buffer.from(tokens + '\n' + readFileSync(resolve(root, 'packages/app-ui/src/app-ui.css'), 'utf8') + '\n' + readFileSync(resolve(root, 'packages/quiz/src/quiz.css'), 'utf8') + '\n' + readFileSync(resolve(root, 'packages/activity/src/activity.css'), 'utf8') + '\n' + readFileSync(resolve(root, 'packages/dialogue/src/dialogue.css'), 'utf8') + '\n' + readFileSync(resolve(root, 'packages/book/src/book.css'), 'utf8'));
writeFileSync(resolve(uiOut, 'narration-rec.js'), readFileSync(resolve(root, 'packages/app-ui/src/narration-rec.js')));
// moteur PDF de l'éditeur de livre (Apache-2.0) : jamais dans un module publié
const pdf = resolve(root, 'node_modules/pdfjs-dist'), pdfOut = resolve(uiOut, 'pdf'); mkdirSync(pdfOut); for (const n of ['pdf', 'pdf.worker']) cpSync(resolve(pdf, `legacy/build/${n}.min.mjs`), resolve(pdfOut, n + '.mjs')); for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cpSync(resolve(pdf, d), resolve(pdfOut, d), { recursive: true }); cpSync(resolve(pdf, 'LICENSE'), resolve(pdfOut, 'LICENSE'));
const uiCssName = `app-ui.${h(uiCss)}.css`; writeFileSync(resolve(uiOut, uiCssName), uiCss);
const ui = {}; writeFileSync(resolve(uiOut, 'icons-data.js'), readFileSync(resolve(root, '../../design/icones-libres.js'))); const guides = { fr: readGuide(resolve(root, '../aide/guide.md'), 'help/'), en: readGuide(resolve(root, '../aide/guide.en.md'), 'help/en/') }; mkdirSync(resolve(uiOut, 'help/en'), { recursive: true }); for (const g of Object.values(guides)) for (const m of g.html.matchAll(/src="help\/([^"]+)"/g)) cpSync(resolve(root, '../aide/images', m[1]), resolve(uiOut, 'help', m[1])); for (const n of ['Guide-Omegia.pdf', 'Omegia-Guide.pdf']) if (existsSync(resolve(root, '../aide', n))) cpSync(resolve(root, '../aide', n), resolve(uiOut, 'help', n));
const en = JSON.parse(readFileSync(resolve(root, 'packages/app-ui/src/en.json'), 'utf8')); const untranslated = [];
for (const page of ['settings', 'publish', 'preview', 'fidelity', 'quiz', 'narration', 'activity', 'dialogue', 'video', 'course', 'book', 'assistant', 'review', 'logic', 'scenario', 'look', 'docs', 'web', 'people', 'alt', 'reading', 'help', 'tutorial', 'comments', 'resources']) {
  const b = await bundle(resolve(root, `packages/app-ui/src/${page}.ts`)); noUrl(page, b);
  const n = `${page}.${h(b)}.js`; writeFileSync(resolve(uiOut, n), b); ui[page] = n;
  const htmlSrc = readFileSync(resolve(root, `packages/app-ui/src/${page}.html`), 'utf8');
  for (const [lang, dict] of [['fr', null], ['en', en]]) {
    const r = localize(htmlSrc, dict); untranslated.push(...r.missing);
    writeFileSync(resolve(uiOut, `${page}.${lang}.html`), r.html.replace('%JS%', n).replace('%CSS%', uiCssName).replace('%GUIDE%', () => guides[lang].html));
  }
}
if (untranslated.length) throw new Error('textes sans traduction anglaise :\n' + [...new Set(untranslated)].join('\n'));
console.log(JSON.stringify({ ...names, sim: sn, ui }));
