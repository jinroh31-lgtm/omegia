// Construction du runtime du module (IIFE ES2020) et de l'amorce ES5, noms par empreinte de contenu.
// Sortie : dist/runtime/{boot.<h>.js, lrt.<h>.js, lrt.<h>.css, runtime-manifest.json}
import { build, transform } from 'esbuild';
import { createHash } from 'crypto';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'dist/runtime');
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const h = (b) => createHash('sha256').update(b).digest('hex').slice(0, 10);
const HEADER = '/*! Eapsilon — runtime du module (licence MIT). Aucune dépendance tierce. */';

const r = await build({
  entryPoints: [resolve(root, 'packages/bench-page/src/shell.ts')], bundle: true, format: 'iife', target: 'es2020',
  write: false, legalComments: 'eof', banner: { js: HEADER }, minify: false,
  alias: {
    '@loriot/engine': resolve(root, 'packages/engine/src/index.ts'),
    '@loriot/render': resolve(root, 'packages/render/src/index.ts'),
    '@loriot/model-types': resolve(root, 'packages/model-types/src/index.ts'),
  },
});
const js = r.outputFiles[0].contents;
const css = readFileSync(resolve(root, 'packages/render/src/lrt.css'));
const bootSrc = readFileSync(resolve(root, 'packages/bench-page/src/boot.js'), 'utf8');
// contrôle ES5 strict : esbuild refuse de produire de l'ES5 à partir d'une syntaxe ES2015+ non abaissable
await transform(bootSrc, { target: 'es5', loader: 'js' });
if (/=>|\bconst\b|\blet\b|`|\bclass\b/.test(bootSrc.replace(/\/\*[\s\S]*?\*\//g, ''))) throw new Error('boot.js : syntaxe ES2015+ détectée');
for (const [name, buf] of [['js', js], ['css', css]]) if (/https?:\/\//.test(buf.toString())) throw new Error(`URL http(s) dans le ${name} livré`);
const names = { lrt: `lrt.${h(js)}.js`, css: `lrt.${h(css)}.css`, boot: `boot.${h(bootSrc)}.js` };
writeFileSync(resolve(out, names.lrt), js); writeFileSync(resolve(out, names.css), css); writeFileSync(resolve(out, names.boot), bootSrc);
writeFileSync(resolve(out, 'runtime-manifest.json'), JSON.stringify(names, null, 2) + '\n');
console.log(JSON.stringify(names));
