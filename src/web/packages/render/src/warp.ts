// Texte décoratif déformé (F-003) : courbes de l'hôte, déduites de ses exports (23/12/2026).
// Le vrai texte reste dans la page, transparent ; le dessin posé dessus est caché aux lecteurs d'écran.
import { EMU_PER_PX, type Fill, type Paragraph, type Run, type TextBody } from '@loriot/model-types';
import { stopsOf } from './fills';

type P = [number, number]; type Curve = P[]; export interface Band { top: Curve; bottom: Curve }
const N = 64, TAU = Math.PI * 2, clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const line = (a: P, b: P): Curve => [a, b], graph = (f: (x: number) => number, x0 = 0, x1 = 1): Curve => Array.from({ length: N + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / N, f(i / N)]);
/** Arc de l'ellipse de centre c et de rayons r, de l'angle a à l'angle b (en tours ; 0 à droite, sens des aiguilles). */
const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number): Curve => Array.from({ length: 2 * N + 1 }, (_, i) => { const t = (a + ((b - a) * i) / (2 * N)) * TAU; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]; });
const DEF: Record<string, number[]> = {
  textPlain: [50000], textStop: [25000], textTriangle: [50000], textTriangleInverted: [50000], textChevron: [25000], textChevronInverted: [75000], textRingInside: [50000], textRingOutside: [50000], textArchUp: [10800000], textArchDown: [0], textCircle: [10800000], textButton: [10800000], textArchUpPour: [10800000, 50000], textArchDownPour: [0, 50000], textCirclePour: [10800000, 50000], textButtonPour: [10800000, 50000], textCurveUp: [45977], textCurveDown: [45977], textCanUp: [85714], textCanDown: [14286], textWave1: [12500, 0], textWave2: [12500, 0], textDoubleWave1: [6500, 0], textWave4: [6500, 0], textInflate: [18750], textDeflate: [18750], textInflateBottom: [81250], textDeflateBottom: [81250], textInflateTop: [18750], textDeflateTop: [18750], textDeflateInflate: [35000], textDeflateInflateDeflate: [25000], textFadeRight: [33333], textFadeLeft: [33333], textFadeUp: [33333], textFadeDown: [33333], textSlantUp: [55556], textSlantDown: [44444], textCascadeUp: [44444], textCascadeDown: [44444],
};
export const isWarp = (prst?: string) => !!prst && prst in DEF;
const settings = (prst: string, adj: Record<string, number>) => DEF[prst].map((d, i) => adj[`adj${i + 1}`] ?? (i === 0 ? adj.adj : undefined) ?? d);

/** Trajets de base, dans une boîte de 1 × 1 : une ligne de texte s'y pose sans être étirée. Null si la déformation étire le texte. */
export function tracks(prst: string, adj: Record<string, number> = {}): Curve[] | null {
  if (!['textArchUp', 'textArchDown', 'textCircle', 'textButton'].includes(prst)) return null; const a = settings(prst, adj)[0] / 21600000, up = arc(.5, .5, .5, .5, a, 1.5 - a);
  if (prst === 'textArchUp') return [up]; if (prst === 'textArchDown') return [arc(.5, .5, .5, .5, .5 - a, a)]; if (prst === 'textCircle') return [arc(.5, .5, .5, .5, a, a >= .5 ? 2 - a : 1 - a)]; return [up, line([0, .5], [1, .5]), arc(.5, .5, .5, .5, 1 - a, a - .5)];
}
/** Bandes, dans une boîte de 1 × 1 : le texte est étiré entre la courbe du haut et celle du bas. */
export function bands(prst: string, adj: Record<string, number> = {}): Band[] {
  const s = settings(prst, adj), a = s[0] / 100000, q = (x: number) => (2 * x - 1) ** 2, one = (top: Curve, bottom: Curve): Band[] => [{ top, bottom }], T = line([0, 0], [1, 0]), B = line([0, 1], [1, 1]), mirror = (c: Curve): Curve => c.map(([x, y]) => [1 - x, y] as P).reverse();
  switch (prst) {
    case 'textStop': { const v = clamp(a, .14286, .5); return one([[0, v], [1 / 3, 0], [2 / 3, 0], [1, v]], [[0, 1 - v], [1 / 3, 1], [2 / 3, 1], [1, 1 - v]]); }
    case 'textTriangle': return one([[0, a], [.5, 0], [1, a]], B);
    case 'textTriangleInverted': return one(T, [[0, a], [.5, 1], [1, a]]);
    case 'textChevron': return one([[0, a], [.5, 0], [1, a]], [[0, 1], [.5, 1 - a], [1, 1]]);
    case 'textChevronInverted': return one([[0, 0], [.5, 1 - a], [1, 0]], [[0, a], [.5, 1], [1, a]]);
    case 'textRingInside': case 'textRingOutside': { const r = clamp(a, .5, .99) / 2, [u, v] = prst === 'textRingInside' ? [.5, 1.5] : [.5, -.5]; return one(arc(.5, .5 - (.5 - r), .5, .5 - r, u, v), arc(.5, .5 + (.5 - r), .5, .5 - r, u, v)).map(b => (r === .25 ? b : { top: arc(.5, .5 - r, .5, .5 - r, u, v), bottom: arc(.5, .5 + r, .5, .5 - r, u, v) })); }
    case 'textCurveUp': case 'textCurveDown': { const c = clamp(a, 0, .56338), top: Curve = Array.from({ length: N + 1 }, (_, i) => { const t = i / N; return [.16 * t * t + .84 * t, c * ((1 - t) ** 2 + 2.662 * t * (1 - t))] as P; }), d = .3634 * c; return one(prst === 'textCurveUp' ? top : mirror(top), graph(x => 1 - d * q(x))); }
    case 'textCanUp': { const d = 1 - clamp(a, .66667, 1), f = (x: number) => d * (1 - Math.sqrt(1 - q(x))); return one(graph(f), graph(x => 1 - d + f(x))); }
    case 'textCanDown': { const d = clamp(a, 0, .33333), f = (x: number) => d * Math.sqrt(1 - q(x)); return one(graph(f), graph(x => 1 - d + f(x))); }
    case 'textWave1': case 'textWave2': case 'textDoubleWave1': case 'textWave4': {
      const n = prst === 'textDoubleWave1' || prst === 'textWave4' ? 2 : 1, g = prst === 'textWave2' || prst === 'textWave4' ? -1 : 1, m = clamp(a, 0, n === 2 ? .125 : .2), k = clamp(s[1] / 100000, -.125, .125) * 2, f = (x: number) => { const t = x === 1 ? 1 : (x * n) % 1; return m - g * 10 * m * t * (1 - t) * (1 - 2 * t); };
      return one(graph(f, Math.max(0, -k), 1 - Math.max(0, k)), graph(x => 1 - 2 * m + f(x), Math.max(0, k), 1 - Math.max(0, -k)));
    }
    case 'textInflate': return one(graph(x => a * q(x)), graph(x => 1 - a * q(x)));
    case 'textDeflate': return one(graph(x => a * (1 - q(x))), graph(x => 1 - a * (1 - q(x))));
    case 'textInflateBottom': return one(T, graph(x => a + ((1 - a) / 2) * (1 - q(x))));
    case 'textDeflateBottom': return one(T, graph(x => 1 - (1 - a) * (1 - q(x))));
    case 'textInflateTop': return one(graph(x => a - (a / 2) * (1 - q(x))), B);
    case 'textDeflateTop': return one(graph(x => a * (1 - q(x))), B);
    case 'textDeflateInflate': { const c = (e: number, m: number) => graph(x => e + (m - e) * (1 - q(x))); return [{ top: T, bottom: c(.45, a - .05) }, { top: c(.55, a + .05), bottom: B }]; }
    case 'textDeflateInflateDeflate': { const c = (e: number, m: number) => graph(x => e + (m - e) * (1 - q(x))); return [{ top: T, bottom: c(.3, a - .03) }, { top: c(.36, a + .03), bottom: c(.64, 1 - a - .03) }, { top: c(.7, 1 - a + .03), bottom: B }]; }
    case 'textFadeRight': return one(line([0, 0], [1, a]), line([0, 1], [1, 1 - a]));
    case 'textFadeLeft': return one(line([0, a], [1, 0]), line([0, 1 - a], [1, 1]));
    case 'textFadeUp': return one(line([a, 0], [1 - a, 0]), B);
    case 'textFadeDown': return one(T, line([a, 1], [1 - a, 1]));
    case 'textSlantUp': return one(line([0, a], [1, 0]), line([0, 1], [1, 1 - a]));
    case 'textSlantDown': return one(line([0, 0], [1, 1 - a]), line([0, a], [1, 1]));
    case 'textCascadeUp': return one(line([0, (1 - a) / 4], [1, 0]), line([0, 1], [1, a]));
    case 'textCascadeDown': return one(line([0, 0], [1, (1 - a) / 4]), line([0, a], [1, 1]));
    case 'textArchUpPour': case 'textArchDownPour': case 'textCirclePour': case 'textButtonPour': {
      const g = s[0] / 21600000, r = clamp(s[1] / 100000, 0, .99) / 2, up = (R: number) => arc(.5, .5, R, R, g, 1.5 - g), down = (R: number, h: number) => arc(.5, .5, R, R, .5 - h, h);
      if (prst === 'textArchUpPour') return one(up(.5), up(r)); if (prst === 'textArchDownPour') return one(down(r, g), down(.5, g)); if (prst === 'textCirclePour') { const e = (g >= .5 ? 2 - g : 1 - g) - .004; return one(arc(.5, .5, .5, .5, g, e), arc(.5, .5, r, r, g, e)); }
      return [{ top: up(.5), bottom: up(r) }, { top: line([.5 - r, .5 - r / 2], [.5 + r, .5 - r / 2]), bottom: line([.5 - r, .5 + r / 2], [.5 + r, .5 + r / 2]) }, { top: down(r, g - .5), bottom: down(.5, g - .5) }];
    }
    default: { const k = clamp(2 * (.5 - a), -.4, .4); return one(line([Math.max(0, k), 0], [1 + Math.min(0, k), 0]), line([Math.max(0, -k), 1], [1 - Math.max(0, k), 1])); }
  }
}
/** Points régulièrement espacés le long d'une courbe, en px. */
export function along(c: Curve, w: number, h: number, n: number): P[] {
  const p = c.map(([x, y]) => [x * w, y * h] as P), L = [0]; for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); const all = L[L.length - 1]; let i = 1;
  return Array.from({ length: n + 1 }, (_, k) => { const s = (all * k) / n; while (i < p.length - 1 && L[i] < s) i++; const d = L[i] - L[i - 1] || 1, t = (s - L[i - 1]) / d; return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t]; });
}

// ---------- Dessin ----------
const px = (v: number) => v / EMU_PER_PX, n3 = (v: number) => +v.toFixed(3), css = (c: string) => `rgba(${parseInt(c.slice(0, 2), 16)},${parseInt(c.slice(2, 4), 16)},${parseInt(c.slice(4, 6), 16)},${n3(parseInt(c.slice(6, 8) || 'FF', 16) / 255)})`;
const sizeOf = (r: Run) => (r.size / 100) * (96 / 72), fontOf = (r: Run, k: number) => `${r.i ? 'italic ' : ''}${r.b ? '700 ' : ''}${n3(sizeOf(r) * k)}px "${r.font.latin}", sans-serif`, shown = (r: Run, t: string) => (r.cap === 'all' || r.cap === 'small' ? t.toLocaleUpperCase() : t);
interface Piece { run: Run; text: string; x: number; w: number } interface Row { para: number; pieces: Piece[]; w: number; y: number; h: number; align: string }
/** Lignes du texte sans déformation : l'hôte ne les coupe qu'aux retours écrits. */
function rowsOf(g: CanvasRenderingContext2D, ps: Paragraph[], k: number): Row[] {
  const out: Row[] = []; let y = 0;
  ps.forEach((p, para) => { let row: Row = { para, pieces: [], w: 0, y: 0, h: 0, align: p.align }; const end = (h: number) => { row.h = row.h || h; y += row.h * ('pct' in p.lnSpc ? (p.lnSpc.pct as number) / 100000 : 1); row.y = y - row.h * .22; out.push(row); row = { para, pieces: [], w: 0, y: 0, h: 0, align: p.align }; };
    for (const run of p.runs) run.text.split(/\n|\v/).forEach((t, i) => { if (i) end(sizeOf(run) * k * 1.2); if (!t) return; g.font = fontOf(run, k); const x = g as CanvasRenderingContext2D & { letterSpacing?: string }; x.letterSpacing = `${n3(((run.spc ?? 0) / 100) * (96 / 72) * k)}px`; const text = shown(run, t), w = g.measureText(text).width; row.pieces.push({ run, text, x: row.w, w }); row.w += w; row.h = Math.max(row.h, sizeOf(run) * k * 1.2); }); end(24 * k); });
  return out;
}
const paintOf = (g: CanvasRenderingContext2D, f: Fill, x: number, y: number, w: number, h: number): string | CanvasGradient => {
  if (f.type === 'solid') return css(f.color); if (f.type !== 'grad') return f.type === 'pattern' ? css(f.fg) : 'transparent'; const a = (f.angle / 60000) * (Math.PI / 180), c = Math.cos(a), s = Math.sin(a), l = (Math.abs(w * c) + Math.abs(h * s)) / 2, q = f.kind === 'linear' ? g.createLinearGradient(x + w / 2 - c * l, y + h / 2 - s * l, x + w / 2 + c * l, y + h / 2 + s * l) : g.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, Math.hypot(w, h) / 2); for (const t of stopsOf(f.stops)) q.addColorStop(clamp(t.at, 0, 1), t.color); return q;
};
/** Étire le texte d'une bande : le rectangle de l'encre va d'une courbe à l'autre. Rend une toile par paragraphe. */
function stretch(ps: Paragraph[], from: number, band: Band, w: number, h: number): { para: number; el: HTMLCanvasElement }[] {
  const mk = (W: number, H: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(W)); c.height = Math.max(1, Math.ceil(H)); return c; }, probe = mk(1, 1).getContext('2d'); if (!probe) return [];
  const big = Math.max(...ps.flatMap(p => p.runs.map(sizeOf)), 1), rough = rowsOf(probe, ps, 1), k = clamp(Math.min(2200 / Math.max(1, ...rough.map(r => r.w)), 300 / big), .5, 12), rows = rowsOf(probe, ps, k), W = Math.max(...rows.map(r => r.w)); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, edge = 0;
  for (const r of rows) { const o = r.align === 'ctr' ? (W - r.w) / 2 : r.align === 'r' ? W - r.w : 0; for (const p of r.pieces) { p.x += o; probe.font = fontOf(p.run, k); const m = probe.measureText(p.text); if (!p.text.trim()) continue; x0 = Math.min(x0, p.x - m.actualBoundingBoxLeft); x1 = Math.max(x1, p.x + m.actualBoundingBoxRight); y0 = Math.min(y0, r.y - m.actualBoundingBoxAscent); y1 = Math.max(y1, r.y + m.actualBoundingBoxDescent); if (p.run.outline && p.run.outline.fill.type !== 'none') edge = Math.max(edge, px(p.run.outline.w) * k); } }
  if (!(x1 > x0) || !(y1 > y0)) return []; const iw = x1 - x0, ih = y1 - y0, m = Math.ceil(edge / 2) + 2, z = clamp(Math.sqrt(4e6 / Math.max(1, w * h)), 1, 3), pad = Math.ceil(edge / k + 2), nu = 96, T = along(band.top, w * z, h * z, nu), B = along(band.bottom, w * z, h * z, nu), out: { para: number; el: HTMLCanvasElement }[] = [];
  for (const para of new Set(rows.map(r => r.para))) {
    const src = mk(iw + 2 * m, ih + 2 * m), g = src.getContext('2d', { willReadFrequently: true })!; g.textBaseline = 'alphabetic';
    for (const r of rows) if (r.para === para) for (const p of r.pieces) { const X = p.x - x0 + m, Y = r.y - y0 + m, f = g as CanvasRenderingContext2D & { letterSpacing?: string }; g.font = fontOf(p.run, k); f.letterSpacing = `${n3(((p.run.spc ?? 0) / 100) * (96 / 72) * k)}px`; g.fillStyle = paintOf(g, p.run.fill, 0, m, src.width, ih); g.fillText(p.text, X, Y); const s = sizeOf(p.run) * k; if (p.run.u && p.run.u !== 'none') g.fillRect(X, Y + s * .1, p.w, s * .06); if (p.run.strike && p.run.strike !== 'noStrike') g.fillRect(X, Y - s * .27, p.w, s * .05); const o = p.run.outline; if (o && o.fill.type !== 'none') { g.lineWidth = Math.max(1, px(o.w) * k); g.lineJoin = 'round'; g.strokeStyle = paintOf(g, o.fill, 0, m, src.width, ih); g.strokeText(p.text, X, Y); } }
    const c = mk((w + 2 * pad) * z, (h + 2 * pad) * z), q = c.getContext('2d')!, S = g.getImageData(0, 0, src.width, src.height), O = q.createImageData(c.width, c.height); warpInto(S, O, T, B, nu, m, iw, ih, pad * z); q.putImageData(O, 0, 0); Object.assign(c.style, { position: 'absolute', left: `${-pad}px`, top: `${-pad}px`, width: `${n3(c.width / z)}px`, height: `${n3(c.height / z)}px`, pointerEvents: 'none' }); out.push({ para: from + para, el: c });
  }
  return out;
}
/** Chaque tranche de texte (entre deux points voisins des courbes) est un quadrilatère : on cherche, pour chaque point de l'image, d'où il vient. */
function warpInto(S: ImageData, O: ImageData, T: P[], B: P[], nu: number, m: number, iw: number, ih: number, o: number) {
  const s = S.data, d = O.data, SW = S.width, SH = S.height, W = O.width, H = O.height, mu = m / iw, mv = m / ih;
  const box = (u0: number, u1: number, v0: number, v1: number): [number, number, number, number] => { let r = 0, g = 0, b = 0, a = 0, c = 0; const x0 = Math.max(0, Math.floor(u0)), x1 = Math.min(SW - 1, Math.max(x0, Math.ceil(u1) - 1)), y0 = Math.max(0, Math.floor(v0)), y1 = Math.min(SH - 1, Math.max(y0, Math.ceil(v1) - 1)), sx = Math.max(1, Math.floor((x1 - x0 + 1) / 4)), sy = Math.max(1, Math.floor((y1 - y0 + 1) / 4)); for (let y = y0; y <= y1; y += sy) for (let x = x0; x <= x1; x += sx) { const i = (y * SW + x) * 4, k = s[i + 3]; r += s[i] * k; g += s[i + 1] * k; b += s[i + 2] * k; a += k; c++; } return c ? [r / (a || 1), g / (a || 1), b / (a || 1), a / c] : [0, 0, 0, 0]; };
  for (let i = 0; i < nu; i++) {
    const [a, b, e, f] = [T[i], T[i + 1], B[i + 1], B[i]], ax = a[0] + o, ay = a[1] + o, bx = b[0] - a[0], by = b[1] - a[1], cx = f[0] - a[0], cy = f[1] - a[1], ex = a[0] - b[0] + e[0] - f[0], ey = a[1] - b[1] + e[1] - f[1], first = i === 0 ? -mu * nu : 0, last = i === nu - 1 ? 1 + mu * nu : 1;
    const Q: P[] = [[first, -mv], [last, -mv], [last, 1 + mv], [first, 1 + mv]].map(([u, v]) => [ax + bx * u + cx * v + ex * u * v, ay + by * u + cy * v + ey * u * v] as P), X0 = Math.max(0, Math.floor(Math.min(...Q.map(p => p[0])))), X1 = Math.min(W - 1, Math.ceil(Math.max(...Q.map(p => p[0])))), Y0 = Math.max(0, Math.floor(Math.min(...Q.map(p => p[1])))), Y1 = Math.min(H - 1, Math.ceil(Math.max(...Q.map(p => p[1]))));
    const du = (iw / nu) / Math.max(1, (Math.hypot(bx, by) + Math.hypot(e[0] - f[0], e[1] - f[1])) / 2) / 2, dv = ih / Math.max(1, Math.hypot(cx, cy)) / 2;
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const hx = x + .5 - ax, hy = y + .5 - ay; let u = .5, v = .5; for (let k = 0; k < 6; k++) { const fx = bx * u + cx * v + ex * u * v - hx, fy = by * u + cy * v + ey * u * v - hy, a11 = bx + ex * v, a12 = cx + ex * u, a21 = by + ey * v, a22 = cy + ey * u, D = a11 * a22 - a12 * a21; if (Math.abs(D) < 1e-9) break; const p = (fx * a22 - fy * a12) / D, q = (fy * a11 - fx * a21) / D; u -= p; v -= q; if (Math.abs(p) + Math.abs(q) < 1e-5) break; }
      if (!(u >= first - 1e-4 && u < last + 1e-4 && v >= -mv && v < 1 + mv)) continue; const U = m + ((i + u) / nu) * iw, V = m + v * ih, [r, g, l, k] = box(U - du, U + du, V - dv, V + dv); if (k < 1) continue; const j = (y * W + x) * 4, al = k / 255, w0 = (d[j + 3] / 255) * (1 - al), t = al + w0; d[j] = (r * al + d[j] * w0) / t; d[j + 1] = (g * al + d[j + 1] * w0) / t; d[j + 2] = (l * al + d[j + 2] * w0) / t; d[j + 3] = t * 255; }
  }
}
const NS = 'http://www.w3.org/2000/svg'; let uid = 0;
/** Pose une ligne sur un trajet, sans l'étirer ; trop longue, elle est réduite. */
function follow(rows: { ps: Paragraph; up: number }[], c: Curve, w: number, h: number): SVGElement {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('width', String(n3(w))); s.setAttribute('height', String(n3(h))); s.setAttribute('class', 'lwarp'); const pts = along(c, w, h, 128), len = pts.slice(1).reduce((l, p, i) => l + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0), g = document.createElement('canvas').getContext('2d'), id = `lw${++uid}`, d = document.createElementNS(NS, 'path'); d.id = id; d.setAttribute('d', 'M' + pts.map(p => `${n3(p[0])} ${n3(p[1])}`).join('L')); d.setAttribute('fill', 'none'); const defs = document.createElementNS(NS, 'defs'); defs.appendChild(d); s.appendChild(defs);
  const wide = g ? rows.map(r => rowsOf(g, [r.ps], 1).reduce((m, x) => Math.max(m, x.w), 0)) : rows.map(() => 0), k = Math.min(1, ...wide.map(x => (x > len ? len / x : 1)));
  rows.forEach((r, i) => { const t = document.createElementNS(NS, 'text'), tp = document.createElementNS(NS, 'textPath'), al = r.ps.align; tp.setAttribute('href', `#${id}`); const at = al === 'r' ? len : al === 'l' || al === 'just' ? 0 : len / 2; tp.setAttribute('startOffset', String(n3(at))); t.setAttribute('text-anchor', al === 'r' ? 'end' : al === 'l' || al === 'just' ? 'start' : 'middle'); void i;
    const big = Math.max(...r.ps.runs.map(sizeOf), 1) * k; t.setAttribute('dy', String(n3(big * SHIFT - r.up * big * 1.2)));
    for (const run of r.ps.runs) { const q = document.createElementNS(NS, 'tspan'); q.textContent = shown(run, run.text.replace(/[\n\v]/g, ' ')); q.style.cssText = `font-family:"${run.font.latin}",sans-serif;font-size:${n3(sizeOf(run) * k)}px;white-space:pre`; if (run.b) q.style.fontWeight = '700'; if (run.i) q.style.fontStyle = 'italic'; if (run.spc) q.style.letterSpacing = `${n3((run.spc / 100) * (96 / 72) * k)}px`; if (run.u && run.u !== 'none') q.style.textDecoration = 'underline'; const f = run.fill; let fill = 'none'; if (f.type === 'solid') fill = css(f.color); else if (f.type === 'pattern') fill = css(f.fg); else if (f.type === 'grad') { const gid = `${id}g${defs.childElementCount}`, a = (f.angle / 60000) * (Math.PI / 180), e = document.createElementNS(NS, 'linearGradient'); e.id = gid; for (const [n, v] of [['x1', .5 - Math.cos(a) / 2], ['y1', .5 - Math.sin(a) / 2], ['x2', .5 + Math.cos(a) / 2], ['y2', .5 + Math.sin(a) / 2]] as const) e.setAttribute(n, String(n3(v))); for (const x of stopsOf(f.stops)) { const o = document.createElementNS(NS, 'stop'); o.setAttribute('offset', String(n3(x.at))); o.setAttribute('stop-color', x.color); e.appendChild(o); } defs.appendChild(e); fill = `url(#${gid})`; } q.setAttribute('fill', fill); const o = run.outline; if (o && o.fill.type === 'solid') { q.setAttribute('stroke', css(o.fill.color)); q.setAttribute('stroke-width', String(n3(px(o.w)))); q.setAttribute('stroke-linejoin', 'round'); } tp.appendChild(q); }
    t.appendChild(tp); s.appendChild(t); }); return s;
}
/** La ligne de base passe un peu sous le trajet (relevé : 0,18 em). */
const SHIFT = 0.18;

/** Dessins à poser dans les paragraphes, pour une zone de texte de w × h px. */
export function drawWarp(body: TextBody, w: number, h: number): { para: number; el: Element }[] {
  const { prst, adj } = body.bodyPr.warp!, ps = body.paragraphs, n = ps.length, tr = tracks(prst, adj), out: { para: number; el: Element }[] = [];
  const share = (k: number) => Array.from({ length: k }, (_, i) => (i < k - 1 ? [i, Math.min(n, i + 1)] : [i, n]));   // un paragraphe par bande, le reste dans la dernière
  if (tr) { for (const [i, end] of share(tr.length)) for (let p = i; p < end; p++) if (ps[p].runs.length) out.push({ para: p, el: follow([{ ps: ps[p], up: end - 1 - p }], tr[i], w, h) }); return out; }
  const bs = bands(prst, adj); for (const [i, end] of share(bs.length)) if (end > i) out.push(...stretch(ps.slice(i, end), i, bs[i], w, h)); return out;
}
