// Révélations des effets (p:animEffect) par masque adouci. Loi unique, ajustée image par image sur le film de référence
// du banc (PowerPoint 16.0.17925, erreur moyenne ≈ 1 %) :
//     opacité(x, y) = borne((p·(1 + g) − d(x, y)) / g)
// où d ∈ [0, 1] est la distance normalisée au bord de départ et g la largeur du dégradé (1/7 ; prLst « gradientSize »).
// Les distances sont normalisées par la largeur et la hauteur de l'objet : « cercle » dessine donc une ellipse.
// « wipe(down) » part du bas. Aucun aléa non semé.
import { parseFilter } from './filters';
import { prng } from './math';

export interface MaskFrame { mask?: string; opacity?: number }
export const MASK_HIDDEN = 'linear-gradient(transparent, transparent)';
const G = 1 / 7;
type Pt = [number, number]; // (position 0..1 le long du dégradé, distance d)
const n4 = (v: number) => +v.toFixed(4);

/** Arrêts de dégradé exacts d'une distance affine par morceaux. */
function stops(pts: Pt[], a: (d: number) => number, cuts: number[], fmt: (s: number) => string): string {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    out.push([pts[i][0], pts[i][1]]);
    if (i + 1 < pts.length) {
      const [s0, d0] = pts[i], [s1, d1] = pts[i + 1];
      if (d0 !== d1) out.push(...cuts.map(c => [s0 + (s1 - s0) * (c - d0) / (d1 - d0), c] as Pt).filter(x => x[0] > s0 && x[0] < s1).sort((x, y) => x[0] - y[0]));
    }
  }
  return out.map(([s, d]) => `rgb(0 0 0/${n4(a(d))}) ${fmt(s)}`).join(', ');
}
const pct = (s: number) => `${+(s * 100).toFixed(3)}%`;

/** @param p progression ; @param reveal vrai = apparition, faux = disparition ; @param params attribut prLst */
export function maskFrame(filter: string, p: number, reveal: boolean, h: number, w: number, seed = 1, params = '', soft?: { g: number; cosine: true; round?: boolean }): MaskFrame | null {
  const { name, arg } = parseFilter(filter);
  p = Math.min(Math.max(p, 0), 1);
  if (name === 'fade' || name === 'pixelate') return { opacity: reveal ? p : 1 - p };
  if (name === 'image') return { opacity: param(params, 'opacity') ?? 1 };
  const banded = name === 'strips' || name === 'blinds' || name === 'checkerboard' || name === 'dissolve' || name === 'randombar';
  let inv = false;
  if (!reveal) { if (banded) p = 1 - p; else inv = true; } // ces familles s'effacent à rebours ; les autres depuis le même bord
  const shown = inv ? 1 - p : p;
  const known = ['wipe', 'slide', 'barn', 'box', 'circle', 'diamond', 'plus', 'strips', 'wedge', 'wheel', 'blinds', 'checkerboard', 'randombar', 'dissolve'].includes(name);
  if (!known) return null;
  if (shown >= 1) return { mask: 'none' };
  if (shown <= 0) return { mask: MASK_HIDDEN };
  const g = Math.max(soft?.g ?? param(params, 'gradientSize') ?? G, 0.002), P = p * (1 + g);
  // transitions : dégradé en cosinus (ajusté sur le film, erreur ≤ 0,2 %), échantillonné ; effets : dégradé linéaire
  const cuts = soft ? Array.from({ length: 13 }, (_, i) => P - g + g * i / 12) : [P - g, P];
  const a = (d: number) => { let v = Math.min(Math.max((P - d) / g, 0), 1); if (soft) v = (1 - Math.cos(Math.PI * v)) / 2; return inv ? 1 - v : v; };
  const lin = (dir: string, pts: Pt[], pos = '') => `linear-gradient(${dir}, ${stops(pts, a, cuts, pct)})${pos}`;
  /** réunion (max) ou intersection (min) de couches ; l'inversion les échange. */
  const comb = (op: 'add' | 'intersect', l: string[]) => { const o = inv ? (op === 'add' ? 'intersect' : 'add') : op; return { mask: l.map((x, i) => i < l.length - 1 ? `${x} ${o}` : x).join(', ') }; };
  const IN: Pt[] = [[0, 0], [0.5, 1], [1, 0]], OUT: Pt[] = [[0, 1], [0.5, 0], [1, 1]], UP: Pt[] = [[0, 0], [1, 1]];
  const out = arg.startsWith('out'); const B = out ? OUT : IN;
  switch (name) {
    case 'wipe': case 'slide': { // l'argument nomme le bord de départ
      const to: Record<string, string> = { down: 'to top', up: 'to bottom', left: 'to right', right: 'to left' };
      return { mask: lin(to[arg] ?? 'to top', UP) };
    }
    case 'barn': return { mask: lin(arg.includes('vertical') ? 'to right' : 'to bottom', B) };
    case 'box': return comb(out ? 'intersect' : 'add', [lin('to right', B), lin('to bottom', B)]);
    case 'plus': return comb(out ? 'add' : 'intersect', [lin('to right', B), lin('to bottom', B)]);
    case 'circle': return { mask: `radial-gradient(${soft?.round ? 'circle ' : ''}farthest-corner at 50% 50%, ${stops(out ? UP : [[0, 1], [1, 0]], a, cuts, pct)})` };
    case 'diamond': { // chaque quart est un dégradé diagonal exact
      const pts: Pt[] = out ? UP : [[0, 1], [1, 0]];
      return { mask: ([['to bottom right', '100% 100%'], ['to bottom left', '0% 100%'], ['to top right', '100% 0%'], ['to top left', '0% 0%']]).map(([d, at]) => lin(d, pts, ` ${at} / 50.05% 50.05% no-repeat`)).join(', ') };
    }
    case 'strips': return { mask: lin(`to ${arg.includes('up') ? 'top' : 'bottom'} ${arg.includes('left') ? 'left' : 'right'}`, UP) };
    case 'wedge': return { mask: conic(t => (t <= 0.5 ? 2 * t : 2 - 2 * t), a, cuts, w, h, [0, 0.5, 1]) };
    case 'wheel': { const k = Math.max(1, parseInt(arg || '1', 10)); return { mask: conic((t, end) => { const x = t * k; const r = x - Math.floor(x + 1e-9); return end && r < 1e-6 ? 1 : r; }, a, cuts, w, h, Array.from({ length: k + 1 }, (_, i) => i / k)) }; }
    case 'blinds': { const v = arg === 'vertical'; return { mask: lin(v ? 'to right' : 'to bottom', UP, v ? ' 0 0 / 16.6667% 100%' : ' 0 0 / 100% 16.6667%') }; }
    case 'checkerboard': { // six rangées, une sur deux décalée d'une demi-case
      const down = arg === 'down'; const L: string[] = [];
      for (let r = 0; r < 6; r++) { const s = r % 2 ? 0.5 : 0; L.push(down ? lin('to bottom', UP, ` ${+(w * r / 6).toFixed(2)}px ${+(h / 6 * s).toFixed(2)}px / 16.6667% 16.6667% repeat-y`) : lin('to right', UP, ` ${+(w / 6 * s).toFixed(2)}px ${+(h * r / 6).toFixed(2)}px / 16.6667% 16.6667% repeat-x`)); }
      return { mask: L.join(', ') };
    }
    case 'randombar': {
      const v = arg === 'vertical', n = Math.min(160, Math.max(8, Math.round((v ? w : h) / 1.4))); const r = prng(seed); let s = '', prev = -1;
      for (let i = 0; i < n; i++) { const on = r() < p ? 1 : 0; if (on !== prev) { if (prev >= 0) s += `, rgb(0 0 0/${prev}) ${pct(i / n)}`; s += `${s ? ', ' : ''}rgb(0 0 0/${on}) ${pct(i / n)}`; prev = on; } }
      return { mask: `linear-gradient(${v ? 'to right' : 'to bottom'}, ${s}, rgb(0 0 0/${prev}) 100%)` };
    }
    default: return { mask: `url("${grain(Math.round(p * GRAINS))}") 0 0 / 86px 86px` };
  }
}
function param(s: string, k: string): number | undefined { const m = new RegExp(`${k}\\s*:\\s*([\\d.]+)`).exec(s); return m ? parseFloat(m[1]) : undefined; }

/** Dégradé angulaire dont l'angle est mesuré dans la boîte normalisée (t : fraction de tour depuis le haut, sens horaire). */
function conic(d: (t: number, end: boolean) => number, a: (d: number) => number, cuts: number[], w: number, h: number, breaks: number[]): string {
  const real = (t: number) => { const x = Math.sin(t * 2 * Math.PI) * w, y = Math.cos(t * 2 * Math.PI) * h; const r = Math.atan2(x, y) / (2 * Math.PI); return t >= 1 ? 1 : r < -1e-9 ? r + 1 : Math.max(r, 0); };
  const out: string[] = []; const push = (t: number, v: number) => out.push(`rgb(0 0 0/${n4(a(v))}) ${pct(real(t))}`);
  for (let i = 0; i + 1 < breaks.length; i++) {
    const [t0, t1] = [breaks[i], breaks[i + 1]], d0 = d(t0, false), d1 = d(t1, true);
    const ts = new Set<number>([t0, t1]); const m = Math.max(4, Math.ceil((t1 - t0) * 48)); for (let k = 1; k < m; k++) ts.add(t0 + (t1 - t0) * k / m);
    for (const c of cuts) { const q = (c - d0) / (d1 - d0); if (q > 0 && q < 1) ts.add(t0 + (t1 - t0) * q); }
    for (const t of [...ts].sort((x, y) => x - y)) push(t, d0 + (d1 - d0) * (t - t0) / (t1 - t0));
  }
  return `conic-gradient(${out.join(', ')})`;
}

// ---------- Grain de « dissoudre » : tuiles PNG 64×64 à 1 bit, une par niveau, fabriquées une seule fois ----------
export const GRAINS = 32;
let tiles: string[] | null = null;
export function grain(level: number): string {
  if (!tiles) {
    const N = 64, r = prng(20261221); const thr = Float32Array.from({ length: N * N }, () => r());
    tiles = Array.from({ length: GRAINS + 1 }, (_, l) => png1(N, i => thr[i] < l / GRAINS));
  }
  return tiles[Math.min(Math.max(level, 0), GRAINS)];
}
function png1(n: number, on: (i: number) => boolean): string {
  const row = n / 8, raw = new Uint8Array(n * (row + 1));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (on(y * n + x)) raw[y * (row + 1) + 1 + (x >> 3)] |= 128 >> (x & 7);
  const be = (v: number) => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255];
  const crc = (b: number[]) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1; } return ~c >>> 0; };
  const chunk = (t: string, d: number[]) => { const b = [...t].map(c => c.charCodeAt(0)).concat(d); return [...be(d.length), ...b, ...be(crc(b))]; };
  let A = 1, B = 0; for (const x of raw) { A = (A + x) % 65521; B = (B + A) % 65521; }
  const z = [0x78, 1, 1, raw.length & 255, raw.length >> 8, ~raw.length & 255, ~raw.length >> 8 & 255, ...raw, ...be((B * 65536 + A) >>> 0)];
  const all = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(n), ...be(n), 1, 3, 0, 0, 0]), ...chunk('PLTE', [0, 0, 0, 0, 0, 0]), ...chunk('tRNS', [0, 255]), ...chunk('IDAT', z), ...chunk('IEND', [])];
  return 'data:image/png;base64,' + btoa(String.fromCharCode(...all));
}
