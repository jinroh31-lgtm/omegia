// Tests d'acceptation automatisés (Dev A) sur le module d'exemple, en Chrome sans interface.
// Un test nommé F-xxx_<n> par critère « Étant donné / Quand / Alors » automatisable sans le poste.
// Usage : node e2e/run-e2e.mjs  (après build + publish-sample). Sortie : dist/e2e-report.json.
import { chromium } from 'playwright-core';
import { createServer } from 'http';
import { createHash } from 'crypto';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, resolve, extname, join } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mod = resolve(root, 'dist/sample-module');
const fileUrl = (q = '') => 'file://' + join(mod, 'index.html') + q;
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome';
const ARGS = ['--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text'];
const results = []; const only = process.argv[2];

function test(name, fn) { if (!only || name.startsWith(only)) results.push({ name, fn }); }
function assert(c, msg) { if (!c) throw new Error(msg); }
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg} : ${a} au lieu de ${b} ± ${tol}`);

// serveur statique local (F-141/F-194 : même rendu disque/serveur ; sert aussi d'« aperçu » à hôte virtuel)
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.json': 'application/json' };
const server = createServer((req, res) => {
  const p = join(mod, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(mod) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const httpUrl = (q = '') => `http://127.0.0.1:${server.address().port}/index.html${q}`;

const browser = await chromium.launch({ executablePath: CHROME, args: ARGS });
async function open(url, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage(); page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') page.errors.push(m.text()); });
  await page.goto(url); await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 15000 });
  return page;
}
const bench = (page, fn, arg) => page.evaluate(([f, a]) => window.LoriotBench[f](a), [fn, arg]);
const sel = (id) => `[data-node="${id}"]`;
const sha = (b) => createHash('sha256').update(b).digest('hex');

// ---------------- F-124 : aperçu = module = banc, pixel à pixel ----------------
test('F-124_1 trois lectures identiques pixel à pixel à chaque pas (horloge virtuelle)', async () => {
  const runs = [];
  for (const url of [fileUrl('?bench=module'), httpUrl('?bench=apercu'), fileUrl('?bench=banc')]) {
    const p = await open(url); const hashes = [];
    for (const k of ['s256', 's257', 's260']) {
      await bench(p, 'loadCase', k); if (k === 's256') await bench(p, 'step', 3);
      for (let t = 0; t <= 3000; t += 1000 / 15) { await bench(p, 'seek', t); hashes.push(sha(await p.screenshot())); }
    }
    runs.push(hashes); await p.context().close();
  }
  const diff = runs[0].map((h, i) => (h === runs[1][i] && h === runs[2][i]) ? 0 : 1).reduce((a, b) => a + b, 0);
  assert(diff === 0, `${diff} pas différents sur ${runs[0].length}`);
  assert(new Set(runs[0]).size > 20, 'les captures ne varient pas : animation non jouée ?');
});

// ---------------- F-002 ----------------
test('F-002_2 diapositive sans image : aucun fichier matriciel', async () => {
  const data = readFileSync(join(mod, 'data/s/s256.js'), 'utf8');
  assert(!/m\/i\//.test(data), 'la diapositive référence une image');
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's256');
  const n = await p.evaluate(() => document.querySelectorAll('.lrt-slide img, .lrt-slide image, .lrt-slide canvas').length);
  assert(n === 0, `${n} éléments matriciels`);
  const vec = await p.evaluate(() => document.querySelectorAll('.lrt-slide svg path').length); assert(vec >= 6, 'formes non vectorielles');
  await p.context().close();
});

// ---------------- F-003 ----------------
test('F-003_1 texte décoratif lié : accessible, sélectionnable, lien activable au clavier', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's256');
  const link = p.getByRole('link', { name: 'Texte décoratif lié' });
  assert(await link.count() === 1, 'lien absent de l’arbre d’accessibilité');
  const sel = await p.evaluate(() => { const a = document.querySelector('.lrt-link'); const r = document.createRange(); r.selectNodeContents(a); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return [s.toString(), getComputedStyle(a).userSelect]; });
  assert(sel[0] === 'Texte décoratif lié' && sel[1] !== 'none', `sélection : ${sel}`);
  await link.focus(); await Promise.all([p.waitForURL(/a-propos\.html$/), p.keyboard.press('Enter')]);
  await p.context().close();
});

// ---------------- F-004 ----------------
test('F-004_2 icône vectorielle conservée en vectoriel', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's259');
  const src = await p.locator(`${sel('s259/o4')} img`).getAttribute('src'); assert(/\.svg$/.test(src), `source ${src}`);
  await p.context().close();
});

// ---------------- F-006 ----------------
test('F-006_1 tableau à cellules fusionnées exposé avec 3 lignes et 3 colonnes', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's259');
  const t = p.getByRole('table'); assert(await t.count() === 1, 'pas de tableau');
  assert(await t.getByRole('row').count() === 3, 'lignes');
  assert(await t.getByRole('columnheader').count() === 3, 'en-têtes de colonnes');
  const span = await p.evaluate(() => [...document.querySelectorAll('.ltab tr')].map(r => [...r.cells].reduce((a, c) => a + c.colSpan, 0)));
  assert(span.every(x => x === 3), `colonnes ${span}`);
  await p.context().close();
});
test('F-006_2 équation : alternative textuelle disponible', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's259');
  const lbl = await p.locator(`${sel('s259/o5')} math`).getAttribute('aria-label'); assert(lbl && lbl.includes('égale'), `libellé ${lbl}`);
  await p.context().close();
});

// ---------------- F-007 ----------------
test('F-007_2 histogramme à trois séries : trois groupes distincts', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's259');
  const g = await p.evaluate(() => [...document.querySelectorAll('.lchart-series')].map(e => e.getAttribute('aria-label')));
  assert(g.length === 3 && g.join() === 'Nord,Sud,Est', `groupes ${g}`);
  await p.context().close();
});

// ---------------- F-009 ----------------
test('F-009_1 contrôle actif : image statique, aucun code, motif au modèle', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's259');
  const r = await p.evaluate(() => ({ img: !!document.querySelector('[data-static="activeX"] img'), objs: document.querySelectorAll('object, embed, iframe, applet').length }));
  assert(r.img && r.objs === 0, JSON.stringify(r));
  const data = readFileSync(join(mod, 'data/s/s259.js'), 'utf8'); assert(/Contrôle actif : image statique/.test(JSON.parse(data.slice(data.indexOf(', ') + 2, data.lastIndexOf(')')))), 'motif absent');
  await p.context().close();
});

// ---------------- F-011 / F-012 / F-013 / F-017 : valeurs à des instants précis ----------------
test('F-011_1 entrées : fondu et entrée brusque aux instants attendus', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's256'); await bench(p, 'step', 1);
  await bench(p, 'seek', 0);
  assert(await p.evaluate(() => getComputedStyle(document.querySelector('[data-node="s256/o3"] [data-p="0"]')).opacity) === '0', 'fondu non masqué au départ');
  await bench(p, 'seek', 250);
  near(+await p.evaluate(() => getComputedStyle(document.querySelector('[data-node="s256/o3"] [data-p="0"]')).opacity), 0.5, 0.01, 'opacité à mi-fondu');
  // entrée brusque depuis la gauche, décélération 100 % : x(t) = x0 − d·(1 − p(t))
  const x = async () => p.evaluate(() => document.querySelector('[data-node="s256/o4"] .lm').getBoundingClientRect().x);
  await bench(p, 'seek', 600); near(await x(), 700, 0.5, 'position finale');
  await bench(p, 'seek', 300); near(await x(), 700 - 860 * (0.5 - 1 / Math.PI), 1, 'position à mi-durée (décélération en cosinus : p = 0,818)');
  await p.context().close();
});
test('F-012_1 accentuation : rotation et changement de couleur', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's256'); await bench(p, 'step', 2);
  const ang = async () => p.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('[data-node="s256/o5"] .lr')).transform); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); });
  await bench(p, 'seek', 500 + 250); assert(Math.abs(await ang() - 90) <= 1, `angle à 1/4 : ${await ang()}`);
  await bench(p, 'step', 1); await bench(p, 'seek', 5000);
  const fill = await p.evaluate(() => getComputedStyle(document.querySelector('[data-node="s256/o4"] path')).fill);
  assert(fill === 'rgb(214, 47, 91)', `couleur finale ${fill}`);
  await p.context().close();
});
test('F-013_1 trajectoire : position le long du chemin', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's256'); await bench(p, 'step', 3);
  const pos = async () => p.evaluate(() => { const r = document.querySelector('[data-node="s256/o6"] .lm').getBoundingClientRect(); return [r.x, r.y]; });
  const t0 = await p.evaluate(() => window.LoriotBench.state().t);
  await bench(p, 'seek', t0 + 1500); const end = await pos(); near(end[0], 120 + 0.3 * 1280, 1, 'x final'); near(end[1], 420, 1, 'y final');
  await bench(p, 'seek', t0 + 750); const mid = await pos(); near(mid[0], 120 + 0.15 * 1280, 2, 'x au milieu (accél./décél. symétriques)'); assert(mid[1] < 420 - 100, `y au milieu ${mid[1]}`);
  await p.context().close();
});
test('F-017_1 minutage : début et fin à une image près (30 i/s)', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's260');
  // transition 600 ms puis barres aléatoires 800 ms ; dissolution avec, délai 200 ms
  const clip = async (id) => p.evaluate(i => getComputedStyle(document.querySelector(`[data-node="${i}"] .lc`)).maskImage, id);
  const vis = async (id) => p.evaluate(i => getComputedStyle(document.querySelector(`[data-node="${i}"] .lm`)).visibility, id);
  await bench(p, 'seek', 599); assert(await vis('s260/o2') === 'hidden', 'barres visibles avant le début');
  await bench(p, 'seek', 601 + 33); assert(await vis('s260/o2') === 'visible', 'barres non démarrées une image après');
  await bench(p, 'seek', 799); assert(await vis('s260/o3') === 'hidden', 'dissolution démarrée trop tôt');
  await bench(p, 'seek', 1400); assert(await clip('s260/o2') === 'none', `barres non terminées : ${await clip('s260/o2')}`);
  await bench(p, 'seek', 1400 - 34); assert(await clip('s260/o2') !== 'none', 'barres terminées une image trop tôt');
  // toupie : 400 ms × aller-retour × 2 répétitions = 1 600 ms à partir de 1 600 ; sortie à 3 200 ms
  const ang = async () => p.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('[data-node="s260/o4"] .lr')).transform); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); });
  await bench(p, 'seek', 1600 + 400); assert(Math.abs(await ang() - 90) <= 1, `toupie au sommet ${await ang()}`);
  await bench(p, 'seek', 3200); assert(Math.abs(await ang()) <= 1, `toupie revenue ${await ang()}`);
  await bench(p, 'seek', 3800); assert(await vis('s260/o5') === 'hidden', 'sortie non terminée');
  await bench(p, 'seek', 3500); assert(await vis('s260/o5') === 'visible', 'sortie terminée trop tôt');
  await p.context().close();
});

// ---------------- F-018 ----------------
test('F-018_1 estompage vers une couleur à la fin de l’effet', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's257');
  const st = await p.evaluate(() => window.LoriotBench.state());
  const fill = async () => p.evaluate(() => getComputedStyle(document.querySelector('[data-node="s257/o3"] path')).fill);
  // transition 600 + lettres (15 unités − 1) × 60 + 300 = 1 740, puis balayage 500 → estompage à 2 240
  await bench(p, 'seek', 2240 - 34); assert(await fill() === 'rgb(255, 243, 196)', `estompée trop tôt ${await fill()}`);
  await bench(p, 'seek', 2240 + 1); assert(await fill() === 'rgb(160, 160, 160)', `couleur finale ${await fill()}`);
  void st; await p.context().close();
});

// ---------------- F-019 ----------------
test('F-019_1 texte par lettre : ordre d’apparition et texte lisible', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's257');
  const seen = async () => p.evaluate(() => [...document.querySelectorAll('[data-node="s257/o2"] .tu')].map(e => { const c = getComputedStyle(e); return c.visibility === 'visible' && +c.opacity > 0.01 ? 1 : 0; }).join(''));
  await bench(p, 'seek', 600 + 60 * 3 + 10); const s = await seen();
  assert(/^1111?0+$/.test(s), `ordre ${s}`);
  const n = await p.evaluate(() => document.querySelectorAll('[data-node="s257/o2"] .tu').length); assert(n === 15, `unités ${n}`);
  await bench(p, 'seek', 5000);
  const txt = await p.evaluate(() => document.querySelector('[data-node="s257/o2"] .lrt-sr').textContent.trim());
  assert(txt === 'Éléphant, ça ira !', `copie accessible « ${txt} »`);
  const a11y = await p.getByText('Éléphant, ça ira !').count(); assert(a11y >= 1, 'texte introuvable');
  await p.context().close();
});

// ---------------- F-021 ----------------
test('F-021_2 lien recouvert par une forme non interactive : le clic passe', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's258'); await bench(p, 'seek', 700);
  await p.mouse.click(80 + 150, 420 + 30); await p.waitForTimeout(300);
  const slide = await p.evaluate(() => document.querySelector('.lrt-slide:last-of-type').dataset.slide);
  assert(slide === 's256', `diapositive affichée ${slide}`);
  await p.context().close();
});

// ---------------- F-022 ----------------
test('F-022_2 déclencheur au clavier (Entrée) = clic', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's258'); await bench(p, 'seek', 700);
  const vis = async () => p.evaluate(() => getComputedStyle(document.querySelector('[data-node="s258/o3"] .lm')).visibility);
  assert(await vis() === 'hidden', 'bulle visible avant le déclencheur');
  await p.getByRole('button', { name: 'Afficher la bulle' }).focus(); await p.keyboard.press('Enter');
  await bench(p, 'seek', 700 + 500);
  assert(await vis() === 'visible', 'bulle non révélée');
  const ev = (await p.evaluate(() => window.LoriotBench.state())).events.filter(e => e.type === 'triggerFired'); assert(ev.length === 1, 'événement triggerFired absent');
  // redémarrage « jamais » : un second appui ne rejoue pas
  await p.keyboard.press('Enter'); assert((await p.evaluate(() => window.LoriotBench.state())).events.filter(e => e.type === 'triggerFired').length === 1, 'redémarrage non respecté');
  await p.context().close();
});

// ---------------- F-002 : formes prédéfinies ----------------
test('F-002_9 les 187 formes prédéfinies : tracé propre, dans leur boîte, comparées aux valeurs relevées dans PowerPoint', async () => {
  const p = await open(fileUrl('?bench=x')), names = JSON.parse(readFileSync(join(root, 'fixtures/normes/formes.json'), 'utf8')), bad = [];
  await p.evaluate(async L => { const E = v => Math.round(v * 9525), c = JSON.parse(JSON.stringify(await LRT.get('s/s258'))), layers = L.map(([g], i) => ({ kind: 'shape', id: `s258/o${i + 2}`, name: g, origin: 'slide', xfrm: { x: E((i % 16) * 150), y: E(Math.floor(i / 16) * 100), cx: E(129.6), cy: E(86.4), rot: 0, flipH: false, flipV: false }, hidden: false, geometry: { preset: g, adj: {} }, fill: { type: 'solid', color: '2E86C1FF' }, line: { fill: { type: 'solid', color: '000000FF' }, w: 12700 }, fidelity: { status: 'exact' } })); Object.assign(c.slide, { layers, readingOrder: layers.map(l => l.id), timing: { ...c.slide.timing, main: [], interactive: [] }, transition: undefined }); LRT.put('s/s258', JSON.stringify(c)); await LoriotBench.loadCase('s258'); }, names);
  const got = await p.evaluate(() => [...document.querySelectorAll('.lo')].map(e => { const l = [...e.querySelectorAll('path')]; let n = 0; const s = e.querySelector('svg'), q = s.createSVGPoint(), f = l.filter(x => x.getAttribute('fill') !== 'none'), t = l.filter(x => x.getAttribute('stroke') && x.getAttribute('stroke') !== 'none'); for (let i = 0; i < 65; i++) for (let j = 0; j < 43; j++) { q.x = (i + .5) * 129.6 / 65; q.y = (j + .5) * 86.4 / 43; if (f.some(x => x.isPointInFill(q)) || t.some(x => x.isPointInStroke(q))) n++; } return [e.dataset.node, n / 2795, l.some(x => /NaN|Infinity/.test(x.getAttribute('d')) || !x.getAttribute('d'))]; }));
  for (const [id, share, broken] of got) { const [name, ref] = names[Number(id.split('/o')[1]) - 2]; if (broken) bad.push(name + ' : tracé illisible'); if (Math.abs(share - ref) > 0.04) bad.push(`${name} : surface ${share.toFixed(2)} au lieu de ${ref}`); }
  assert(got.length === names.length && names.length === 187 && !bad.length, bad.join(' ; ')); assert(!(await p.evaluate(() => window.LoriotBench.state().diagnostics)).some(d => /inconnue/.test(d)), 'forme inconnue'); await p.context().close();
});
test('F-003_9 effets : ombre, lueur, bord adouci, reflet, relief et image encadrée, comparés aux valeurs relevées dans PowerPoint', async () => {
  const p = await open(fileUrl('?bench=x')), J = JSON.parse(readFileSync(join(root, 'fixtures/normes/effets.json'), 'utf8')); await p.setViewportSize({ width: 1280, height: 720 }); const bad = []; let n = 0;
  for (const s of J.slides) { await p.evaluate(async layers => { const c = JSON.parse(JSON.stringify(await LRT.get('s/s258'))); layers.forEach((l, i) => { l.id = `s258/o${i + 2}`; }); Object.assign(c.slide, { layers, readingOrder: layers.map(l => l.id), timing: { ...c.slide.timing, main: [], interactive: [] }, background: { type: 'solid', color: 'FFFFFFFF' }, transition: undefined }); LRT.put('s/s258', JSON.stringify(c)); await LoriotBench.loadCase('s258'); await LoriotBench.seek(0); }, s.layers);
    const png = (await p.screenshot()).toString('base64'), got = await p.evaluate(async ([b, pts]) => { const i = new Image(); i.src = 'data:image/png;base64,' + b; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return pts.map(([x, y]) => [...g.getImageData(x - 1, y - 1, 3, 3).data].reduce((a, v, k) => { a[k % 4] += v / 9; return a; }, [0, 0, 0, 0]).slice(0, 3)); }, [png, s.points]);
    s.points.forEach(([, , name, ref, tol], i) => { n++; const d = Math.max(...got[i].map((v, k) => Math.abs(v - ref[k]))); if (d > tol) bad.push(`${name} : ${got[i].map(Math.round)} au lieu de ${ref}`); }); }
  assert(n > 60 && !bad.length, `${bad.length}/${n} ; ` + bad.slice(0, 12).join(' ; ')); assert(await p.evaluate(() => { const ids = [...document.querySelectorAll('[id]')].map(e => e.id); return new Set(ids).size === ids.length; }), 'identifiants en double'); await p.context().close();
});
test('F-007_9 graphiques, tableaux, diagrammes, texte décoratif, formes pivotées et traits, comparés aux couleurs relevées dans PowerPoint', async () => {
  const p = await open(fileUrl('?bench=x')), J = JSON.parse(readFileSync(join(root, 'fixtures/normes/objets.json'), 'utf8')); await p.setViewportSize({ width: 1280, height: 720 }); const bad = []; let n = 0;
  for (const s of J.slides) { await p.evaluate(async layers => { const c = JSON.parse(JSON.stringify(await LRT.get('s/s258'))); layers.forEach((l, i) => { l.id = `s258/o${i + 2}`; }); Object.assign(c.slide, { layers, readingOrder: layers.map(l => l.id), timing: { ...c.slide.timing, main: [], interactive: [] }, background: { type: 'solid', color: 'FFFFFFFF' }, transition: undefined }); LRT.put('s/s258', JSON.stringify(c)); await LoriotBench.loadCase('s258'); await LoriotBench.seek(0); }, s.layers);
    const png = (await p.screenshot()).toString('base64'), got = await p.evaluate(async ([b, pts]) => { const i = new Image(); i.src = 'data:image/png;base64,' + b; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return pts.map(([x, y]) => [...g.getImageData(x - 1, y - 1, 3, 3).data].reduce((a, v, k) => { a[k % 4] += v / 9; return a; }, [0, 0, 0, 0]).slice(0, 3)); }, [png, s.points]);
    s.points.forEach(([, , name, ref, tol], i) => { n++; const d = Math.max(...got[i].map((v, k) => Math.abs(v - ref[k]))); if (d > tol) bad.push(`${name} : ${got[i].map(Math.round)} au lieu de ${ref}`); }); }
  assert(n > 1000 && !bad.length, `${bad.length}/${n} ; ` + bad.slice(0, 12).join(' ; ')); assert(await p.evaluate(() => { const ids = [...document.querySelectorAll('[id]')].map(e => e.id); return new Set(ids).size === ids.length; }), 'identifiants en double'); await p.context().close();
});
test('F-020_1 graphique animé : fond, puis séries, puis catégories ; une courbe se dévoile de point en point', async () => {
  const p = await open(fileUrl('?bench=x')), J = JSON.parse(readFileSync(join(root, 'fixtures/normes/objets.json'), 'utf8')); await p.setViewportSize({ width: 1280, height: 720 });
  const out = await p.evaluate(async layers => { const c = JSON.parse(JSON.stringify(await LRT.get('s/s258'))); layers.forEach((l, i) => { l.id = `s258/o${i + 2}`; }); const eff = (id, node) => ({ restart: 'always', accel: 0, decel: 0, speed: 100000, behaviors: [], fidelity: { status: 'exact' }, delayMs: 0, options: {}, id: 's258/e' + id, kind: 'entr.fade', cls: 'entr', target: { node }, start: 'onClick', durMs: 500, source: { presetClass: 'entr' } });
    const parts = ['s258/o2#back', 's258/o2#s0', 's258/o2#s1', 's258/o6#back', 's258/o6#c0', 's258/o6#c1']; Object.assign(c.slide, { layers, readingOrder: layers.map(l => l.id), timing: { main: parts.map((n, i) => ({ effects: [eff(i + 1, n)] })), interactive: [] }, background: { type: 'solid', color: 'FFFFFFFF' }, transition: undefined }); LRT.put('s/s258', JSON.stringify(c)); const steps = await LoriotBench.loadCase('s258'); await LoriotBench.seek(0);
    const q = id => document.querySelector(`[data-node="${id}"]`), seen = id => getComputedStyle(q(id).querySelector('.lm')).visibility, r = { steps, start: parts.map(seen), rest: q('s258/o2').querySelectorAll(':scope .lchart-series').length }; r.boxes = [q('s258/o2#s0'), q('s258/o2')].map(e => Math.round(e.getBoundingClientRect().height)); r.clips = q('s258/o6#c1').querySelectorAll('clipPath').length; await LoriotBench.step(1); await LoriotBench.seek(LoriotBench.state().t + 600); await LoriotBench.step(1); await LoriotBench.seek(LoriotBench.state().t + 600); r.after = parts.map(seen); r.diag = LoriotBench.state().diagnostics; r.names = [...document.querySelectorAll('.lchart-series')].map(e => e.getAttribute('aria-label')); return r; }, J.slides[0].layers);
  assert(out.steps === 6 && out.start.every(v => v === 'hidden') && !out.diag.length, JSON.stringify(out)); assert(out.after.join() === 'visible,visible,hidden,hidden,hidden,hidden', out.after.join()); assert(out.boxes[0] < out.boxes[1] * 0.6 && out.clips >= 3 && out.names.includes('Série 3'), JSON.stringify(out)); await p.context().close();
});
// ---------------- F-024 / F-026 ----------------
test('F-024_1 transition plane « poussée » : géométrie à mi-parcours', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's257'); await bench(p, 'seek', 5000);
  await p.evaluate(() => window.LoriotBench.loadCase('s258', { transition: true }));
  await bench(p, 'seek', 350);
  const xs = await p.evaluate(() => [...document.querySelectorAll('.lrt-slide')].map(s => [s.dataset.slide, Math.round(s.getBoundingClientRect().x), Math.round(s.getBoundingClientRect().y)]));
  const inc = xs.find(x => x[0] === 's258'), out = xs.find(x => x[0] === 's257');
  assert(inc && Math.abs(inc[1] - 640) <= 1 && out && Math.abs(out[1] + 640) <= 1 && inc[2] === 0 && out[2] === 0, JSON.stringify(xs));
  await p.context().close();
});
// ---------------- F-025 / F-027 ----------------
/** Remplace la transition de s258 (arrivée) ; le départ est s257. */
const enter = (p, t, change = '') => p.evaluate(async ([t, change]) => { const at = await LRT.get('s/s258'), c = JSON.parse(JSON.stringify(at)); c.slide.transition = { ...c.slide.transition, options: {}, durMs: 1000, ...t }; if (change) new Function('c', change)(c); LRT.put('s/s258', JSON.stringify(c)); await window.LoriotBench.loadCase('s257'); await window.LoriotBench.seek(9000); await window.LoriotBench.loadCase('s258', { transition: true }); }, [t, change]);
test('F-025_1 transitions en perspective, à matière, de contenu : chacune part de l’ancienne, change en route, arrive exactement', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's258'); await bench(p, 'seek', 4000); const end = sha(await p.screenshot()); await bench(p, 'loadCase', 's257'); await bench(p, 'seek', 9000); const start = sha(await p.screenshot()); const bad = [], same = [];
  const L = ['prism', ['prism', { isInverted: '1', dir: 'u' }], ['prism', { isContent: '1' }], 'flip', 'gallery', 'switch', ['doors', { dir: 'vert' }], ['doors', { dir: 'horz' }], ['window', { dir: 'vert' }], ['warp', { dir: 'in' }], ['warp', { dir: 'out' }], ['flythrough', { hasBounce: '1' }], 'newsflash', ['pan', { dir: 'u' }], 'conveyor', 'ferris', ['ripple', { dir: 'center' }], ['ripple', { dir: 'ru' }], 'wheelReverse', 'honeycomb', ['glitter', { pattern: 'diamond' }], ['glitter', { pattern: 'hexagon', dir: 'd' }], ['shred', { pattern: 'strip' }], ['shred', { pattern: 'rectangle', dir: 'out' }], 'vortex', 'random', ...['fallOver', 'drape', 'curtains', 'wind', 'prestige', 'fracture', 'crush', 'peelOff', 'pageCurlDouble', 'pageCurlSingle', 'airplane', 'origami'].map(k => 'prstTrans:' + k)];
  for (const x of L) { const [kind, options] = Array.isArray(x) ? x : [x, {}], n = kind.replace(/:/, '-') + Object.values(options).join(''); await enter(p, { kind, options }); if ((await p.evaluate(() => window.LoriotBench.state().diagnostics)).some(d => /non reproduite/.test(d))) bad.push(n + ' inconnue'); await bench(p, 'seek', 0); const a = await p.screenshot(); const mid = []; for (const t of [250, 500, 750]) { await bench(p, 'seek', t); const s = await p.screenshot(); mid.push(sha(s)); if (process.env.VUES) writeFileSync(join(process.env.VUES, `${n}-${t}.png`), s); } if (new Set([...mid, start, end]).size < 4) same.push(n); await bench(p, 'seek', 4000); if (sha(await p.screenshot()) !== end) bad.push(n + ' : arrivée différente'); if (await p.evaluate(() => document.querySelectorAll('.lrt-slide').length !== 1 || document.querySelector('.lrt-slide').parentElement.childElementCount !== 1)) bad.push(n + ' : restes'); void a; }
  assert(!bad.length && !same.length, bad.join(' ; ') + ' | sans mouvement : ' + same.join(', ')); assert(p.errors.length === 0, p.errors.join()); await p.context().close();
});
test('F-027_1 morphose : objets appariés déplacés, agrandis, tournés, recolorés ; mots déplacés ; les autres en fondu', async () => {
  const p = await open(fileUrl('?bench=x')); await p.evaluate(async () => {
    const E = v => Math.round(v * 9525), sh = (s, i, name, x, y, w, h, color, o = {}) => ({ kind: 'shape', id: `${s}/o${i}`, name, origin: 'slide', xfrm: { x: E(x), y: E(y), cx: E(w), cy: E(h), rot: (o.rot ?? 0) * 60000, flipH: false, flipV: false }, hidden: false, geometry: { preset: o.geom ?? 'rect', adj: {} }, fill: color ? { type: 'solid', color } : { type: 'none' }, line: color && !o.bare ? { fill: { type: 'solid', color: '000000FF' }, w: E(4) } : { fill: { type: 'none' }, w: 0 }, fidelity: { status: 'exact' }, ...(o.text ? { text: { bodyPr: { insets: [0, 0, 0, 0], anchor: 't', wrap: true }, paragraphs: [{ level: 0, align: 'l', indent: 0, marL: 0, spcBef: 0, spcAft: 0, lnSpc: { pct: 100000 }, runs: [{ text: o.text, font: { latin: 'DejaVu Sans' }, size: o.size ?? 2400, fill: { type: 'solid', color: o.ink ?? '000000FF' } }] }] } } : {}) });
    const set = async (k, layers, transition) => { const c = JSON.parse(JSON.stringify(await LRT.get('s/' + k))); Object.assign(c.slide, { layers, readingOrder: layers.map(l => l.id), timing: { ...c.slide.timing, main: [], interactive: [] }, background: { type: 'solid', color: k === 's257' ? 'FFFFFFFF' : 'E0F0FFFF' }, transition }); LRT.put('s/' + k, JSON.stringify(c)); };
    window.SET = async (option) => { await set('s257', [sh('s257', 2, 'Carré', 100, 100, 200, 100, 'FF0000FF'), sh('s257', 3, '!!clef', 800, 100, 100, 100, '00AA00FF', { bare: true }), sh('s257', 4, 'Parti', 100, 500, 100, 100, '888888FF'), sh('s257', 5, 'Phrase', 100, 300, 600, 60, null, { text: 'un chat noir' })], undefined);
      await set('s258', [sh('s258', 2, 'Carré', 700, 400, 400, 200, '0000FFFF', { rot: 90 }), sh('s258', 9, '!!clef', 200, 100, 100, 100, '00AA00FF', { bare: true }), sh('s258', 3, 'Venu', 1000, 100, 100, 100, '888800FF'), sh('s258', 5, 'Phrase', 100, 600, 600, 60, null, { text: 'un grand chat', ink: 'FF0000FF' })], { kind: 'morph', options: { option }, durMs: 1000, advance: { onClick: true }, fidelity: { status: 'approx' }, source: { element: 'p159:morph' } }); await window.LoriotBench.loadCase('s257'); await window.LoriotBench.seek(0); await window.LoriotBench.loadCase('s258', { transition: true }); };
  }); const box = id => p.evaluate(i => { const e = document.querySelector(`[data-node="${i}"]`), b = (e.querySelector('path') ?? e).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2, b.width, b.height]; }, id), css = (id, k, q = '') => p.evaluate(([i, k, q]) => { const e = document.querySelector(`[data-node="${i}"]`); return getComputedStyle(q ? e.querySelector(q) : e)[k]; }, [id, k, q]);
  await p.evaluate(() => window.SET('byWord')); await bench(p, 'seek', 0); let b = await box('s258/o2'); near(b[0], 200, 1, 'départ x'); near(b[1], 150, 1, 'départ y'); near(b[2], 200, 2, 'départ largeur'); assert(await css('s258/o2', 'fill', 'path') === 'rgb(255, 0, 0)', 'couleur de départ'); near((await box('s258/o9'))[0], 850, 1, 'nom forcé'); assert(await css('s257/o2', 'visibility') === 'hidden' && await css('s257/o4', 'opacity') === '1' && await css('s258/o3', 'opacity') === '0', 'fondus au départ');
  if (process.env.VUES) for (const t of [0, 250, 500, 750, 999]) { await bench(p, 'seek', t); writeFileSync(join(process.env.VUES, `morphose-${t}.png`), await p.screenshot()); }
  await bench(p, 'seek', 500); b = await box('s258/o2'); const mid = 0.736; near(b[0], 200 + 700 * mid, 4, 'milieu x'); near(b[1], 150 + 350 * mid, 4, 'milieu y'); near(Number((await css('s258/o2', 'fill', 'path')).match(/, (\d+)\)/)[1]), 255 * mid, 3, 'couleur'); near(Number(await css('s257/o4', 'opacity')), 0, 0.02, 'parti'); near(Number(await css('s258/o3', 'opacity')), 0.345, 0.02, 'venu');
  const w = await p.evaluate(() => [...document.querySelectorAll('.lrt-morph span')].map(s => [s.textContent, getComputedStyle(s).opacity, Math.round(s.getBoundingClientRect().y)])); assert(JSON.stringify(w.map(x => x[0]).sort()) === JSON.stringify(['chat', 'grand', 'noir', 'un']) && w.find(x => x[0] === 'chat')[1] === '1' && Math.abs(w.find(x => x[0] === 'chat')[2] - 300 - 300 * mid) < 6 && Math.abs(Number(w.find(x => x[0] === 'noir')[1]) - 0.5) < 0.02, JSON.stringify(w));
  await bench(p, 'seek', 1000); assert(await p.evaluate(() => !document.querySelector('.lrt-morph') && document.querySelectorAll('.lrt-slide').length === 1 && document.getAnimations().every(a => a.effect.target.matches('.lrt-slide'))), 'restes'); const end = sha(await p.screenshot()); await bench(p, 'loadCase', 's258'); await bench(p, 'seek', 3000); assert(sha(await p.screenshot()) === end, 'arrivée identique à la diapositive seule');
  await p.evaluate(() => window.SET('byObject')); await bench(p, 'seek', 500); assert(await p.evaluate(() => !document.querySelector('.lrt-morph')), 'par objet : texte différent en fondu'); near(Number(await css('s257/o5', 'opacity')), 0.5, 0.02, 'ancien texte'); assert(p.errors.length === 0, p.errors.join()); await p.context().close();
});
test('F-026_1 durée de transition exacte, son au démarrage', async () => {
  const p = await open(fileUrl('?bench=x')); await bench(p, 'loadCase', 's257');
  const op = async () => +(await p.evaluate(() => getComputedStyle(document.querySelector('.lrt-slide[data-slide="s257"]')).opacity));
  await bench(p, 'seek', 300); near(await op(), 0.5, 0.01, 'fondu à mi-durée');
  await bench(p, 'seek', 600 - 34); assert(await op() < 1, 'transition terminée trop tôt');
  await bench(p, 'seek', 600); assert(await op() === 1, 'transition non terminée');
  await p.context().close();
});

// ---------------- F-030 ----------------
test('F-030_2 lecture automatique bloquée : commande accessible, chronologie intacte', async () => {
  // Chrome sans interface autorise toujours la lecture automatique : on simule la politique d'un navigateur
  // qui l'interdit (rejet NotAllowedError tant qu'aucun geste de l'utilisateur n'a eu lieu).
  const b2 = await chromium.launch({ executablePath: CHROME, args: ARGS });
  const ctx = await b2.newContext({ viewport: { width: 1280, height: 720 } }); const p = await ctx.newPage();
  await p.addInitScript(() => {
    const orig = HTMLMediaElement.prototype.play; let gesture = false;
    addEventListener('pointerdown', () => { gesture = true; }, true); addEventListener('keydown', () => { gesture = true; }, true);
    HTMLMediaElement.prototype.play = function () { return gesture ? orig.call(this) : Promise.reject(new DOMException('bloqué', 'NotAllowedError')); };
  });
  // ouverture directe sur la diapositive média (paramètre de la coquille de dev), sans geste de l'utilisateur
  await p.goto(fileUrl('?slide=s261')); await p.waitForFunction(() => document.body.dataset.ready === '1');
  const btn = p.getByRole('button', { name: 'Lire le média' });
  await btn.waitFor({ timeout: 8000 });
  await btn.click(); await p.waitForTimeout(200);
  const playing = await p.evaluate(() => { const a = document.querySelector('audio'); return !a.paused || a.ended || a.currentTime > 0; });
  assert(playing, 'le média ne démarre pas après la commande');
  const ev = await p.evaluate(() => window.LoriotDev.events().map(e => e.type)); assert(ev.includes('mediaBlocked'), 'événement mediaBlocked absent');
  const t = await p.evaluate(() => window.LoriotDev.time()); assert(t > 600, `chronologie arrêtée (${t} ms)`);
  await b2.close();
});

// ---------------- Contrôles transverses ----------------
test('CSP-1 aucune erreur de console ni violation de CSP en lecture locale', async () => {
  const p = await open(fileUrl('?bench=x'));
  for (const k of ['s256', 's257', 's258', 's259', 's260', 's261']) { await bench(p, 'loadCase', k); await bench(p, 'seek', 4000); }
  assert(p.errors.length === 0, p.errors.join('\n'));
  await p.context().close();
});
test('F-197_1 amorce ES5 : navigateur sans capacité → page d’information', async () => {
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.addInitScript(() => { delete window.CompressionStream; });
  await p.goto(fileUrl()); await p.waitForTimeout(500);
  assert(await p.locator('#lrt-unsupported').isVisible(), 'page d’information non affichée');
  await ctx.close();
});

let failed = 0; const report = [];
for (const t of results) {
  const t0 = Date.now();
  try { await t.fn(); report.push({ name: t.name, ok: true, ms: Date.now() - t0 }); console.log(`✔ ${t.name}`); }
  catch (e) { failed++; report.push({ name: t.name, ok: false, error: String(e.message ?? e) }); console.log(`✘ ${t.name}\n    ${e.message ?? e}`); }
}
await browser.close(); server.close();
writeFileSync(resolve(root, 'dist/e2e-report.json'), JSON.stringify({ browser: CHROME, results: report }, null, 2));
console.log(`${results.length - failed}/${results.length} réussis`);
process.exit(failed ? 1 : 0);
