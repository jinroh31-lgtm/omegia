// Dégradés et motifs (F-002), calés sur les exports de l'hôte.
import type { Fill } from '@loriot/model-types';
import { PATTERNS } from './pattern-data';

const NS = 'http://www.w3.org/2000/svg', n = (v: number) => +v.toFixed(3), RAD = Math.PI / 180;
const el = (tag: string, a: Record<string, string | number>) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, typeof v === 'number' ? String(n(v)) : v); return e; };
type Grad = Extract<Fill, { type: 'grad' }>; type Stop = Grad['stops'][number];
const parts = (c: string) => [0, 2, 4, 6].map(i => parseInt(c.slice(i, i + 2) || 'FF', 16)), lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }, gam = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const css = (c: number[]) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${n(c[3] / 255)})`;
/** Fonction de répartition normale : la courbe en cloche de l'hôte (relevée : écart-type 0,23). */
const bell = (t: number) => { const z = (t - 0.5) / 0.23, k = 1 / (1 + 0.2316419 * Math.abs(z)), q = 0.39894228 * Math.exp((-z * z) / 2) * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429)))); return z > 0 ? 1 - q : q; };
/** Deux couleurs d'un bout à l'autre, ou un aller et retour symétrique : l'hôte adoucit le passage, en lumière. Sinon, passage simple. */
export function stopsOf(stops: Stop[]): { at: number; color: string }[] {
  const s = [...stops].sort((a, b) => a.pos - b.pos).map(x => ({ at: x.pos / 100000, c: parts(x.color) })); if (!s.length) return [];
  const two = s.length === 2 && s[0].at === 0 && s[1].at === 1, mirror = s.length === 3 && s[0].at === 0 && Math.abs(s[1].at - 0.5) < 1e-6 && s[2].at === 1 && s[0].c.join() === s[2].c.join(); if (!two && !mirror) return s.map(x => ({ at: x.at, color: css(x.c) }));
  const [a, b] = [s[0].c, s[1].c], N = 20, half = (i: number) => { const t = bell(i / N); return css([...[0, 1, 2].map(k => gam(lin(a[k]) + (lin(b[k]) - lin(a[k])) * t)), a[3] + (b[3] - a[3]) * t]); }, up = Array.from({ length: N + 1 }, (_, i) => ({ at: i / N, color: half(i) }));
  return two ? up : [...up.map(x => ({ at: x.at / 2, color: x.color })), ...up.slice(0, -1).reverse().map(x => ({ at: 1 - x.at / 2, color: x.color }))];
}
export const cssStops = (s: Stop[]) => stopsOf(s).map(x => `${x.color} ${n(x.at * 100)}%`).join(', ');

/** Ajoute à `defs` le dégradé `id`, pour une forme de w × h tournée de `rot` degrés. */
export function gradient(defs: Element, id: string, f: Grad, w: number, h: number, rot: number) {
  const fill = (g: Element) => { for (const s of stopsOf(f.stops)) g.appendChild(el('stop', { offset: String(n(s.at)), 'stop-color': s.color })); return g; }, U = { gradientUnits: 'userSpaceOnUse' }; w ||= 0.01; h ||= 0.01;
  if (f.kind === 'linear') {
    const a = (f.angle / 60000 - (f.fixed ? rot : 0)) * RAD, c = Math.cos(a), s = Math.sin(a);
    if (f.scaled) { const l = (Math.abs(c) + Math.abs(s)) / 2; defs.appendChild(fill(el('linearGradient', { id, x1: 0.5 - c * l, y1: 0.5 - s * l, x2: 0.5 + c * l, y2: 0.5 + s * l }))); return; }
    // dégradé fixe : il couvre le rectangle droit qui entoure la forme tournée
    const q = rot * RAD, W = f.fixed ? Math.abs(w * Math.cos(q)) + Math.abs(h * Math.sin(q)) : w, H = f.fixed ? Math.abs(w * Math.sin(q)) + Math.abs(h * Math.cos(q)) : h, a0 = (f.angle / 60000) * RAD, l = f.fixed ? (Math.abs(W * Math.cos(a0)) + Math.abs(H * Math.sin(a0))) / 2 : (Math.abs(w * c) + Math.abs(h * s)) / 2; defs.appendChild(fill(el('linearGradient', { id, ...U, x1: w / 2 - c * l, y1: h / 2 - s * l, x2: w / 2 + c * l, y2: h / 2 + s * l }))); return;
  }
  const [l, t, r, b] = (f.focus ?? [50000, 50000, 50000, 50000]).map(v => v / 100000), x0 = l * w, x1 = w - r * w, y0 = t * h, y1 = h - b * h, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (f.kind === 'circle') { // cercle passant par les coins ; un foyer décalé reste à l'intérieur
    const R = Math.hypot(w, h) / 2; let fx = cx - w / 2, fy = cy - h / 2; const d = Math.hypot(fx, fy), k = d > R * 0.999 ? (R * 0.999) / d : 1; fx = w / 2 + fx * k; fy = h / 2 + fy * k; defs.appendChild(fill(el('radialGradient', { id, ...U, cx: w / 2, cy: h / 2, r: R, fx, fy }))); return;
  }
  // Rectangles emboîtés : quatre trapèzes, chacun avec son dégradé droit.
  const p = el('pattern', { id, patternUnits: 'userSpaceOnUse', width: w, height: h }), o = 0.4;
  const side = (i: number, a: [number, number, number, number], pts: number[][]) => { if (Math.hypot(a[2] - a[0], a[3] - a[1]) < 0.01) return; const g = `${id}-${i}`; defs.appendChild(fill(el('linearGradient', { id: g, ...U, x1: a[0], y1: a[1], x2: a[2], y2: a[3] }))); p.appendChild(el('polygon', { points: pts.map(q => q.map(n).join(',')).join(' '), fill: `url(#${g})` })); };
  side(0, [0, y0, 0, 0], [[-o, 0], [w + o, 0], [x1 + o, y0], [x0 - o, y0]]); side(1, [0, y1, 0, h], [[-o, h], [w + o, h], [x1 + o, y1], [x0 - o, y1]]); side(2, [x0, 0, 0, 0], [[0, 0], [x0, y0], [x0, y1], [0, h]]); side(3, [x1, 0, w, 0], [[w, 0], [x1, y0], [x1, y1], [w, h]]);
  if (x1 > x0 && y1 > y0) p.appendChild(el('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: stopsOf(f.stops)[0]?.color ?? 'none' })); defs.appendChild(p);
}

/** Motif de 8 × 8 points ; un motif inconnu prend celui à 50 %. */
export function hatch(id: string, prst: string, fg: string, bg: string): Element {
  const p = el('pattern', { id, patternUnits: 'userSpaceOnUse', width: 8, height: 8 }), m = PATTERNS[prst] ?? PATTERNS.pct50; let d = '';
  for (let y = 0; y < 8; y++) { const row = parseInt(m.slice(y * 2, y * 2 + 2), 16); for (let x = 0; x < 8; x++) if (row & (128 >> x)) { let e = x; while (e < 8 && row & (128 >> e)) e++; d += `M${x} ${y}h${e - x}v1h${x - e}Z`; x = e; } }
  p.append(el('rect', { width: 8, height: 8, fill: bg }), el('path', { d, fill: fg, 'shape-rendering': 'crispEdges' })); return p;
}
