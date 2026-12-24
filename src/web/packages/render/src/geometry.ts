// Géométries prédéfinies → tracés SVG (px) : formules de la norme (ECMA-376 partie 1, §20.1.9), interprétées à la taille de la forme.
import type { Geometry, PathCommand } from '@loriot/model-types';
import { EMU_PER_PX } from '@loriot/model-types';
import { PRESET_DATA } from './preset-data';

const n = (v: number) => +v.toFixed(3), RAD = Math.PI / 10800000;
/** `shade` : partie éclaircie (+) ou assombrie (−) par rapport au remplissage */
export interface GeometryPart { d: string; fill: boolean; stroke: boolean; shade: number }
export interface Shape { d: string; known: boolean; parts: GeometryPart[]; /** zone du texte */ rect?: { l: number; t: number; r: number; b: number } }
const SHADE: Record<string, number> = { darken: -0.4, darkenLess: -0.2, lighten: 0.4, lightenLess: 0.2 };

/** Valeurs des guides pour une boîte w×h. */
function guides(def: { a?: string; g?: string }, w: number, h: number, adj: Record<string, number>): (k: string) => number {
  const ss = Math.min(w, h), v: Record<string, number> = { l: 0, t: 0, r: w, b: h, w, h, hc: w / 2, vc: h / 2, ss, ls: Math.max(w, h), cd2: 10800000, cd4: 5400000, cd8: 2700000, '3cd4': 16200000, '3cd8': 8100000, '5cd8': 13500000, '7cd8': 18900000 };
  for (const i of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) { v['wd' + i] = w / i; v['hd' + i] = h / i; v['ssd' + i] = ss / i; }
  const get = (k: string) => v[k] ?? Number(k); const set = (list: string | undefined, over: boolean) => { for (const line of (list ?? '').split(';')) { if (!line) continue; const [name, op, ...q] = line.split(' '); if (over && adj[name] !== undefined) { v[name] = adj[name]; continue; } const [x, y, z] = q.map(get); v[name] = calc(op, x, y, z); } };
  set(def.a, true); set(def.g, false); return get;
}
function calc(op: string, x: number, y: number, z: number): number {
  switch (op) {
    case 'val': return x; case '*/': return z ? (x * y) / z : 0; case '+-': return x + y - z; case '+/': return z ? (x + y) / z : 0; case '?:': return x > 0 ? y : z; case 'abs': return Math.abs(x); case 'max': return Math.max(x, y); case 'min': return Math.min(x, y);
    case 'mod': return Math.hypot(x, y, z); case 'pin': return y < x ? x : y > z ? z : y; case 'sqrt': return Math.sqrt(Math.max(0, x)); case 'sin': return x * Math.sin(y * RAD); case 'cos': return x * Math.cos(y * RAD); case 'tan': return x * Math.tan(y * RAD); case 'at2': return Math.atan2(y, x) / RAD; case 'cat2': return x * Math.cos(Math.atan2(z, y)); case 'sat2': return x * Math.sin(Math.atan2(z, y));
    default: return 0;
  }
}
/** Angle de la norme (vu depuis le centre) → paramètre de l'ellipse, tours compris. */
const param = (ang: number, a: number, b: number) => { const q = ang * RAD, t = Math.atan2(a * Math.sin(q), b * Math.cos(q)); return t + 2 * Math.PI * Math.round((q - t) / (2 * Math.PI)); };
function trace(cmds: string, get: (k: string) => number, kx: number, ky: number): string {
  let o = '', x = 0, y = 0, x0 = 0, y0 = 0; const P = (q: string[]) => { const l = q.map(get); for (let i = 0; i < l.length; i += 2) { l[i] *= kx; l[i + 1] *= ky; } x = l[l.length - 2]; y = l[l.length - 1]; return l.map(n).join(' '); };
  for (const c of cmds.split(';')) { const [k, ...q] = c.split(' ');
    if (k === 'Z') { o += 'Z'; x = x0; y = y0; } else if (k !== 'A') { o += k + P(q); if (k === 'M') { x0 = x; y0 = y; } }
    else { const [a0, b0, s, w] = q.map(get), a = a0 * kx, b = b0 * ky; if (!w) continue; const full = Math.abs(w) >= 21599999, t0 = param(s, a0, b0), t1 = full ? t0 + Math.sign(w) * 2 * Math.PI : param(s + w, a0, b0), cx = x - a * Math.cos(t0), cy = y - b * Math.sin(t0), m = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI * 0.9)));
      for (let i = 1; i <= m; i++) { const t = t0 + ((t1 - t0) * i) / m; x = cx + a * Math.cos(t); y = cy + b * Math.sin(t); o += `A${n(Math.abs(a))} ${n(Math.abs(b))} 0 0 ${w > 0 ? 1 : 0} ${n(x)} ${n(y)}`; } } }
  return o;
}
export const isPreset = (k: string) => k in PRESET_DATA;

const PLAIN: Record<string, string> = { wedgeRectCallout: 'rect', wedgeRoundRectCallout: 'roundRect', wedgeEllipseCallout: 'ellipse' };
type Preset = Extract<Geometry, { preset: string }>;
/** Bulle dont la pointe est rentrée dans le cadre : PowerPoint n'en dessine pas (relevé sur ses exports ; la norme, elle, creuserait une encoche). */
function tipInside(g: Preset): Preset {
  const plain = PLAIN[g.preset]; if (!plain) return g; const a = Math.abs(g.adj?.adj1 ?? -20833) / 50000, b = Math.abs(g.adj?.adj2 ?? 62500) / 50000;
  if (plain === 'ellipse' ? a * a + b * b > 1 : a > 1 || b > 1) return g; return { preset: plain, adj: plain === 'roundRect' ? { adj: g.adj?.adj3 ?? 16667 } : {} };
}

/** Tracés de la géométrie dans une boîte w×h (px). `known` = faux si la forme a été remplacée par un rectangle ; `d` : contour rempli, pour un découpage. */
export function geometryPath(g: Geometry, w: number, h: number): Shape {
  if (!('custom' in g)) g = tipInside(g);
  if ('custom' in g) {
    const sx = g.custom.w ? w / (g.custom.w / EMU_PER_PX) : 1, sy = g.custom.h ? h / (g.custom.h / EMU_PER_PX) : 1, l = g.custom.paths.map(p => pathToSvg(p, sx / EMU_PER_PX, sy / EMU_PER_PX)), set = g.custom.parts, q = g.custom.rect, rect = q && q.length === 4 ? { rect: { l: q[0] * w, t: q[1] * h, r: q[2] * w, b: q[3] * h } } : {};
    const parts = l.map((d, i) => ({ d, fill: set?.[i]?.fill !== 'none', stroke: set?.[i]?.stroke !== false, shade: SHADE[set?.[i]?.fill ?? ''] ?? 0 })), full = parts.filter(p => p.fill), lines = parts.filter(p => p.stroke);
    return { d: (full.length ? full : parts).map(p => p.d).join(''), known: true, parts: parts.length > 1 ? [...full.map(p => ({ ...p, stroke: false })), ...lines.map(p => ({ ...p, fill: false }))] : parts, ...rect };   // tous les fonds, puis tous les contours (relevé sur PowerPoint)
  }
  const def = PRESET_DATA[g.preset]; if (!def?.p) { const d = `M0 0L${n(w)} 0L${n(w)} ${n(h)}L0 ${n(h)}Z`; return { d, known: false, parts: [{ d, fill: true, stroke: true, shade: 0 }] }; }
  const get = guides(def, w, h, g.adj ?? {}), parts = def.p.map(([c, fill, stroke, pw, ph]) => ({ d: trace(c, get, pw ? w / pw : 1, ph ? h / ph : 1), fill: fill !== 'none', stroke: !!stroke, shade: SHADE[fill] ?? 0 })), r = def.r?.split(' ').map(get);
  if (g.preset.startsWith('chart')) parts.reverse();   // les traits passent par-dessus le fond
  return { d: (parts.filter(p => p.fill).length ? parts.filter(p => p.fill) : parts).map(p => p.d).join(''), known: true, parts, ...(r ? { rect: { l: r[0], t: r[1], r: r[2], b: r[3] } } : {}) };
}

export function pathToSvg(p: PathCommand[], sx: number, sy: number): string {
  return p.map(c => c[0] === 'Z' ? 'Z' : c[0] === 'C' ? `C${n(c[1] * sx)} ${n(c[2] * sy)} ${n(c[3] * sx)} ${n(c[4] * sy)} ${n(c[5] * sx)} ${n(c[6] * sy)}` : `${c[0]}${n(c[1] * sx)} ${n(c[2] * sy)}`).join('');
}
