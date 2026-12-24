// Génère la fixture « présentation à animations courantes » (modèle interne IF-1, contenu original)
// et ses actifs (PNG, SVG, WAV produits par programme). Sortie : fixtures/sample-model.json + fixtures/assets/.
import { writeFileSync, mkdirSync } from 'fs';
import { deflateSync } from 'zlib';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const E = (px) => Math.round(px * 9525);              // px CSS → EMU
const xf = (x, y, w, h, rot = 0) => ({ x: E(x), y: E(y), cx: E(w), cy: E(h), rot, flipH: false, flipV: false });
const solid = (c) => ({ type: 'solid', color: c });
const noLine = { fill: { type: 'none' }, w: 0 };
const ln = (c, w = 2) => ({ fill: solid(c), w: E(w) });
const font = { latin: 'DejaVu Sans' };
const run = (text, extra = {}) => ({ text, font, size: 2400, fill: solid('1F2A44FF'), ...extra });
const para = (runs, extra = {}) => ({ level: 0, align: 'l', indent: 0, marL: 0, spcBef: 0, spcAft: 0, lnSpc: { pct: 100000 }, runs, ...extra });
const body = (paragraphs, lines) => ({ bodyPr: { insets: [E(10), E(5), E(10), E(5)], anchor: 't', wrap: true }, paragraphs, ...(lines ? { layout: { source: 'host', lines } } : {}) });
const shape = (sid, id, name, x, geom, fill, line, extra = {}) => ({ kind: 'shape', id: `${sid}/o${id}`, name, origin: 'slide', xfrm: x, hidden: false, geometry: { preset: geom, adj: {} }, fill, line, fidelity: { status: 'exact' }, ...extra });
const base = { restart: 'always', accel: 0, decel: 0, speed: 100000, behaviors: [], fidelity: { status: 'exact' }, delayMs: 0, options: {} };
const fx = (sid, n, kind, node, start, durMs, extra = {}) => ({ ...base, id: `${sid}/e${n}`, kind, cls: kind.split('.')[0], target: { node }, start, durMs, source: { presetClass: kind.split('.')[0] }, ...extra });
const slide = (key, index, title, layers, main, extra = {}) => ({ key, index, fingerprint: `fp-${key}`, hidden: false, title: { auto: title, source: 'title' }, background: solid('F7F5F0FF'), layers, readingOrder: layers.map(l => l.id), timing: { main, interactive: [], firstStepAutomatic: false }, ...extra });
const tr = (kind, durMs, options = {}, advance = { onClick: true }) => ({ kind, options, durMs, advance, fidelity: { status: 'exact' }, source: { element: `p:${kind}` } });

// ---------- s256 : formes, texte à lignes figées, entrées/accentuations/trajectoire ----------
const S1 = 's256';
const titleLines = [{ paragraph: 0, start: 0, length: 27, box: { x: E(10), y: E(5), cx: E(680), cy: E(44) }, baseline: E(36) }];
const listLines = [
  { paragraph: 0, start: 0, length: 27, box: { x: E(40), y: E(5), cx: E(420), cy: E(36) }, baseline: E(28) },
  { paragraph: 1, start: 0, length: 30, box: { x: E(40), y: E(45), cx: E(420), cy: E(36) }, baseline: E(28) },
  { paragraph: 1, start: 30, length: 12, box: { x: E(40), y: E(81), cx: E(200), cy: E(36) }, baseline: E(28) },
];
const s1 = slide(S1, 0, 'Formes et texte', [
  shape(S1, 2, 'Titre', xf(60, 30, 700, 60), 'rect', { type: 'none' }, noLine, { text: body([para([run('Des formes qui bougent bien', { size: 3200, b: true })])], titleLines), placeholder: { type: 'title' } }),
  shape(S1, 3, 'Liste', xf(60, 120, 520, 140), 'rect', { type: 'none' }, noLine, { text: body([
    para([run('Apparition en fondu au clic')], { bullet: { kind: 'char', char: '•' }, marL: E(30), indent: E(-24) }),
    para([run('Une phrase assez longue qui se '), run('coupe ici.', { i: true })], { bullet: { kind: 'char', char: '•' }, marL: E(30), indent: E(-24) }),
  ], listLines) }),
  shape(S1, 4, 'Carré bleu', xf(700, 140, 160, 120), 'roundRect', solid('2E6FD8FF'), ln('163A7AFF', 3), { effects: { outerShadow: { color: '00000066', blur: E(8), dist: E(6), dir: 2700000 } } }),
  shape(S1, 5, 'Étoile', xf(940, 140, 140, 140), 'star5', { type: 'grad', kind: 'linear', angle: 5400000, stops: [{ pos: 0, color: 'FFC83DFF' }, { pos: 100000, color: 'E86A17FF' }] }, noLine),
  shape(S1, 6, 'Disque', xf(120, 420, 90, 90), 'ellipse', solid('1BA37AFF'), noLine),
  shape(S1, 7, 'Flèche', xf(700, 420, 220, 90), 'rightArrow', solid('8A4FD0FF'), noLine),
  shape(S1, 8, 'Texte décoratif', xf(700, 560, 480, 80), 'rect', { type: 'none' }, noLine, { text: body([para([run('Texte décoratif lié', { size: 3600, b: true, fill: { type: 'grad', kind: 'linear', angle: 0, stops: [{ pos: 0, color: 'D62F5BFF' }, { pos: 100000, color: '2E6FD8FF' }] }, effects: { outerShadow: { color: '00000055', blur: E(3), dist: E(2), dir: 2700000 } }, link: { kind: 'url', url: 'files/a-propos.html' } })])]) }),
], [
  { index: 0, effects: [fx(S1, 10, 'entr.fade', `${S1}/o3`, 'onClick', 500, { target: { node: `${S1}/o3`, text: { paragraphs: [0, 0] } } }), fx(S1, 11, 'entr.fly', `${S1}/o4`, 'withPrevious', 600, { options: { direction: 'l' }, decel: 100000 })] },
  { index: 1, effects: [fx(S1, 12, 'entr.fade', `${S1}/o3`, 'onClick', 500, { target: { node: `${S1}/o3`, text: { paragraphs: [1, 1] } } }), fx(S1, 13, 'emph.spin', `${S1}/o5`, 'afterPrevious', 1000, { options: { amount: 360 } })] },
  { index: 2, effects: [fx(S1, 14, 'path.custom', `${S1}/o6`, 'onClick', 1500, { options: { path: 'M 0 0 C 0.1 -0.3 0.2 -0.3 0.3 0 E' }, accel: 50000, decel: 50000 }),
    fx(S1, 15, 'emph.growShrink', `${S1}/o7`, 'withPrevious', 800, { options: { scale: 150000 }, autoReverse: true }),
    fx(S1, 16, 'emph.fillColor', `${S1}/o4`, 'afterPrevious', 500, { options: { color: 'D62F5BFF' }, after: { kind: 'none' } })] },
]);
s1.layers[1].fidelity = { status: 'exact' };

// ---------- s257 : texte par lettre (F-019), après animation estompée (F-018) ----------
const S2 = 's257';
const s2 = slide(S2, 1, 'Texte par lettre', [
  shape(S2, 2, 'Phrase', xf(100, 150, 900, 80), 'rect', { type: 'none' }, noLine, { text: body([para([run('Éléphant, ça ira !', { size: 4000 })])], [{ paragraph: 0, start: 0, length: 18, box: { x: E(10), y: E(5), cx: E(600), cy: E(64) }, baseline: E(50) }]) }),
  shape(S2, 3, 'Note', xf(100, 300, 600, 60), 'rect', solid('FFF3C4FF'), ln('C9A227FF', 1), { text: body([para([run('Cette note sera estompée.', { size: 2400 })])], [{ paragraph: 0, start: 0, length: 25, box: { x: E(10), y: E(8), cx: E(500), cy: E(40) }, baseline: E(30) }]) }),
], [
  { index: 0, effects: [fx(S2, 10, 'entr.fade', `${S2}/o2`, 'onClick', 300, { iterate: { unit: 'lt', delay: { ms: 60 }, backwards: false } }),
    fx(S2, 11, 'entr.wipe', `${S2}/o3`, 'afterPrevious', 500, { options: { direction: 'l' }, after: { kind: 'dim', color: 'A0A0A0FF' } })] },
], { transition: tr('fade', 600) });
s2.timing.firstStepAutomatic = true;
s2.timing.main[0].effects[0].start = 'afterPrevious';

// ---------- s258 : déclencheurs (F-022), clic traversant (F-021), lien d'action ----------
const S3 = 's258';
const s3 = slide(S3, 2, 'Déclencheurs', [
  shape(S3, 2, 'Bouton Afficher', xf(80, 120, 220, 70), 'roundRect', solid('2E6FD8FF'), noLine, { altText: 'Afficher la bulle', text: body([para([run('Afficher', { fill: solid('FFFFFFFF') })], { align: 'ctr' })]) }),
  shape(S3, 3, 'Bulle', xf(380, 110, 420, 160), 'roundRect', solid('FFF3C4FF'), ln('C9A227FF', 2), { text: body([para([run('Bulle révélée par le bouton.')])]) }),
  shape(S3, 4, 'Lien vers diapositive 1', xf(80, 420, 300, 60), 'rect', solid('1BA37AFF'), noLine, { action: { click: { kind: 'slide', slide: 's256' } }, altText: 'Revenir à la première diapositive' }),
  shape(S3, 5, 'Voile transparent', xf(60, 400, 360, 100), 'rect', solid('FFFFFF33'), noLine, { decorative: true }),
], [], { transition: tr('push', 700, { dir: 'l' }) });
s3.timing.interactive = [{ id: 'seq1', trigger: { kind: 'shapeClick', shape: `${S3}/o2` }, effects: [fx(S3, 20, 'entr.wipe', `${S3}/o3`, 'onClick', 500, { options: { direction: 'b' }, restart: 'never' })] }];

// ---------- s259 : tableau, images, équation, objet non convertible, graphique ----------
/** Histogramme à trois séries (F-007). */
function histogram() {
  const style = { bodyPr: { insets: [0, 0, 0, 0], anchor: 't', wrap: true }, paragraphs: [{ level: 0, align: 'l', indent: 0, marL: 0, spcBef: 0, spcAft: 0, lnSpc: { pct: 100000 }, runs: [{ text: 'x', font: { latin: 'DejaVu Sans' }, size: 1000, fill: { type: 'solid', color: '1F2A44FF' } }] }] }, thin = { fill: { type: 'solid', color: 'BFC5D2FF' }, w: 9525 };
  return { groups: [{ type: 'bar', grouping: 'clustered', gap: 60, overlap: 0, catAxis: 'c', valAxis: 'v', series: ['Nord', 'Sud', 'Est'].map((name, i) => ({ idx: i, name, cats: ['T1', 'T2'], values: [40, 70, 55, 90, 30, 60].slice(i * 2, i * 2 + 2), fill: { type: 'solid', color: ['2E6FD8FF', '1BA37AFF', 'E86A17FF'][i] } })) }],
    axes: [{ id: 'c', kind: 'cat', pos: 'b', cross: 'v', line: thin, tick: 'none', minorTick: 'none', labels: 'nextTo', style, crosses: 'autoZero' }, { id: 'v', kind: 'val', pos: 'l', cross: 'c', grid: thin, tick: 'none', minorTick: 'none', labels: 'nextTo', style, crosses: 'autoZero', between: true }], legend: { pos: 'b', style } };
}
const S4 = 's259';
const cell = (t, extra = {}) => ({ text: t === null ? undefined : body([para([run(t, { size: 1600 })])]), fill: solid('FFFFFFFF'), borders: { l: ln('7A7A7AFF', 1), r: ln('7A7A7AFF', 1), t: ln('7A7A7AFF', 1), b: ln('7A7A7AFF', 1) }, ...extra });
const s4 = slide(S4, 3, 'Tableau, images et équation', [
  { kind: 'table', id: `${S4}/o2`, name: 'Tableau', origin: 'slide', xfrm: xf(60, 60, 480, 160), hidden: false, fidelity: { status: 'exact' }, firstRowHeader: true, cols: [E(160), E(160), E(160)],
    rows: [ { h: E(40), cells: [cell('Mois', { fill: solid('DCE6F7FF') }), cell('Ventes', { fill: solid('DCE6F7FF') }), cell('Écart', { fill: solid('DCE6F7FF') })] },
            { h: E(40), cells: [cell('Janvier'), cell('120', { gridSpan: 2 }), cell(null, { hMerge: true })] },
            { h: E(40), cells: [cell('Février'), cell('95'), cell('−21 %')] } ] },
  { kind: 'picture', id: `${S4}/o3`, name: 'Photo recolorée', origin: 'slide', xfrm: xf(600, 60, 240, 160), hidden: false, fidelity: { status: 'exact' }, image: 'img-photo', altText: 'Dégradé de démonstration', srcRect: { l: 10000, t: 0, r: 10000, b: 0 }, geometry: { preset: 'ellipse', adj: {} }, adjust: { recolor: '2E6FD8FF' } },
  { kind: 'picture', id: `${S4}/o4`, name: 'Icône vectorielle', origin: 'slide', xfrm: xf(900, 60, 120, 120), hidden: false, fidelity: { status: 'exact' }, image: 'img-icon', vector: true, altText: 'Icône de coche' },
  { kind: 'math', id: `${S4}/o5`, name: 'Équation', origin: 'slide', xfrm: xf(60, 280, 300, 60), hidden: false, fidelity: { status: 'exact' }, mathml: '<math xmlns="http://www.w3.org/1998/Math/MathML"><msup><mi>a</mi><mn>2</mn></msup><mo>+</mo><msup><mi>b</mi><mn>2</mn></msup><mo>=</mo><msup><mi>c</mi><mn>2</mn></msup></math>', linear: 'a au carré plus b au carré égale c au carré' },
  { kind: 'static', id: `${S4}/o6`, name: 'Contrôle actif', origin: 'slide', xfrm: xf(400, 280, 200, 60), hidden: false, fidelity: { status: 'unsupported', reason: 'Contrôle actif : image statique, aucun code exécuté' }, objectKind: 'activeX', image: 'img-activex', altText: 'Bouton de formulaire (image statique)' },
  { kind: 'chart', id: `${S4}/o7`, name: 'Histogramme', origin: 'slide', xfrm: xf(660, 280, 420, 260), hidden: false, fidelity: { status: 'exact' }, ...histogram() },
], [], { transition: tr('wipe', 500, { dir: 'd' }) });

// ---------- s260 : minutage, effets aléatoires, sortie ; avance automatique ----------
const S5 = 's260';
const s5 = slide(S5, 4, 'Minutage', [
  shape(S5, 2, 'Barres', xf(80, 100, 300, 200), 'rect', solid('2E6FD8FF'), noLine),
  shape(S5, 3, 'Dissolution', xf(460, 100, 300, 200), 'rect', solid('E86A17FF'), noLine),
  shape(S5, 4, 'Toupie', xf(860, 140, 140, 140), 'diamond', solid('8A4FD0FF'), noLine),
  shape(S5, 5, 'Partante', xf(80, 400, 260, 120), 'hexagon', solid('1BA37AFF'), noLine),
], [{ index: 0, effects: [
  fx(S5, 10, 'entr.randomBars', `${S5}/o2`, 'afterPrevious', 800, { options: { direction: 'horizontal' } }),
  fx(S5, 11, 'entr.dissolve', `${S5}/o3`, 'withPrevious', 800, { delayMs: 200 }),
  fx(S5, 12, 'emph.spin', `${S5}/o4`, 'afterPrevious', 400, { options: { amount: 90 }, repeat: { count: 2000 }, autoReverse: true, accel: 30000, decel: 30000 }),
  fx(S5, 13, 'exit.fly', `${S5}/o5`, 'afterPrevious', 600, { options: { direction: 'b' }, accel: 100000 }),
] }], { transition: tr('split', 600, { orient: 'vert', dir: 'out' }, { onClick: true, afterMs: 4000 }) });
s5.timing.firstStepAutomatic = true;

// ---------- s261 : média à lecture automatique (F-030) ----------
const S6 = 's261';
const s6 = slide(S6, 5, 'Média', [
  { kind: 'media', id: `${S6}/o2`, name: 'Son de démonstration', origin: 'slide', xfrm: xf(100, 100, 300, 60), hidden: false, fidelity: { status: 'exact' }, media: 'aud-beep',
    trim: { startMs: 0, endMs: 0 }, fade: { inMs: 0, outMs: 0 }, volume: 80000, muted: false, bookmarks: [],
    playback: { start: 'auto', fullScreen: false, hideWhileNotPlaying: false, loop: false, rewind: false, pauseSlideshow: false, showControls: true }, captions: [] },
], [], { transition: tr('cover', 500, { dir: 'u' }) });

const model = {
  format: 'loriot.model', schemaVersion: '1.0.0', converterVersion: '0.1.0-fixture', slideSize: { cx: E(1280), cy: E(720) },
  theme: { colors: { accent1: '2E6FD8FF' }, fonts: { major: font, minor: font } },
  fonts: [{ name: 'DejaVu Sans', embeddable: true, present: true, embeddedInPptx: false }],
  media: [{ id: 'aud-beep', type: 'audio', source: { embeddedHash: 'fixture' }, mime: 'audio/wav', durationMs: 500, browserPlayable: true }],
  slides: [s1, s2, s3, s4, s5, s6], customShows: [], diagnostics: [],
};

// ---------- actifs générés ----------
const A = resolve(here, 'assets'); mkdirSync(A, { recursive: true });
function png(w, h, pix) {
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; for (let x = 0; x < w; x++) { const p = pix(x, y); p.forEach((v, i) => raw[y * (w * 4 + 1) + 1 + x * 4 + i] = v); } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
writeFileSync(resolve(A, 'photo.png'), png(240, 160, (x, y) => [Math.round(255 * x / 239), Math.round(255 * y / 159), 160, 255]));
writeFileSync(resolve(A, 'activex.png'), png(200, 60, (x, y) => (x < 2 || y < 2 || x > 197 || y > 57) ? [90, 90, 90, 255] : [225, 225, 225, 255]));
writeFileSync(resolve(A, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#1BA37A"/><path d="M6 12.5l4 4 8-9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>\n');
{ // WAV 0,5 s, 440 Hz
  const sr = 22050, n = sr / 2, d = Buffer.alloc(44 + n * 2);
  d.write('RIFF', 0); d.writeUInt32LE(36 + n * 2, 4); d.write('WAVEfmt ', 8); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22);
  d.writeUInt32LE(sr, 24); d.writeUInt32LE(sr * 2, 28); d.writeUInt16LE(2, 32); d.writeUInt16LE(16, 34); d.write('data', 36); d.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) d.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / sr) * 8000), 44 + i * 2);
  writeFileSync(resolve(A, 'beep.wav'), d);
}
const assets = { 'img-photo': 'photo.png', 'img-icon': 'icon.svg', 'img-activex': 'activex.png', 'aud-beep': 'beep.wav', 'vid-essai': 'video.mp4' };
writeFileSync(resolve(here, 'sample-model.json'), JSON.stringify(model, null, 2) + '\n');
writeFileSync(resolve(here, 'sample-assets.json'), JSON.stringify(assets, null, 2) + '\n');
console.log(`fixture : ${model.slides.length} diapositives`);
