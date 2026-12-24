// Filtres de révélation (p:animEffect / transitions planes) → `clip-path` à une progression donnée.
// Convention : `p` = part révélée (0 = rien, 1 = tout). La sortie (reveal=false) utilise 1 − p.
// Toutes les géométries sont calculées en px dans la boîte w×h de l'élément ; aucun aléa non semé.
import { prng } from './math';

export interface FilterFrame { clip?: string; opacity?: number }
export const HIDDEN_CLIP = 'polygon(0px 0px, 0px 0px, 0px 0px)';

const f = (v: number) => +v.toFixed(3);
function rect(x: number, y: number, w: number, h: number): string {
  if (w <= 0 || h <= 0) return '';
  return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`;
}
function pathClip(d: string): string { return d ? `path('${d}')` : HIDDEN_CLIP; }
function poly(pts: [number, number][]): string { return `polygon(${pts.map(([x, y]) => `${f(x)}px ${f(y)}px`).join(', ')})`; }

/** Analyse « wipe(down) » → { name: "wipe", arg: "down" }. */
export function parseFilter(s: string): { name: string; arg: string } {
  const m = /^\s*([A-Za-z]+)\s*(?:\(\s*([A-Za-z0-9]*)\s*\))?/.exec(s);
  return { name: (m?.[1] ?? '').toLowerCase(), arg: (m?.[2] ?? '').toLowerCase() };
}

export const SUPPORTED_FILTERS = ['fade', 'wipe', 'barn', 'blinds', 'box', 'checkerboard', 'circle', 'diamond', 'dissolve', 'plus', 'randombar', 'strips', 'wedge', 'wheel', 'slide'];

/** Calcule l'image d'un filtre. Retourne null si le filtre est inconnu (voie générique impossible → repli). */
export function filterFrame(filter: string, p: number, w: number, h: number, seed = 1): FilterFrame | null {
  const { name, arg } = parseFilter(filter);
  p = Math.min(Math.max(p, 0), 1);
  if (p >= 1) return name === 'fade' ? { opacity: 1 } : { clip: 'none' };
  switch (name) {
    case 'fade': return { opacity: p };
    case 'image': case 'pixelate': return { opacity: p };
    case 'wipe': case 'slide': {
      // le bord se déplace dans la direction indiquée : wipe(down) révèle de haut en bas
      if (arg === 'up') return { clip: `inset(${f(h * (1 - p))}px 0px 0px 0px)` };
      if (arg === 'left') return { clip: `inset(0px 0px 0px ${f(w * (1 - p))}px)` };
      if (arg === 'right') return { clip: `inset(0px ${f(w * (1 - p))}px 0px 0px)` };
      return { clip: `inset(0px 0px ${f(h * (1 - p))}px 0px)` };
    }
    case 'barn': {
      const vertical = arg.includes('vertical'); const out = arg.startsWith('out');
      if (vertical) {
        return out ? { clip: `inset(0px ${f(w * (1 - p) / 2)}px 0px ${f(w * (1 - p) / 2)}px)` }
          : { clip: pathClip(rect(0, 0, w * p / 2, h) + rect(w - w * p / 2, 0, w * p / 2, h)) };
      }
      return out ? { clip: `inset(${f(h * (1 - p) / 2)}px 0px ${f(h * (1 - p) / 2)}px 0px)` }
        : { clip: pathClip(rect(0, 0, w, h * p / 2) + rect(0, h - h * p / 2, w, h * p / 2)) };
    }
    case 'blinds': {
      const n = 6; let d = '';
      for (let i = 0; i < n; i++) {
        if (arg === 'vertical') d += rect((w / n) * i, 0, (w / n) * p, h);
        else d += rect(0, (h / n) * i, w, (h / n) * p);
      }
      return { clip: pathClip(d) };
    }
    case 'checkerboard': {
      // damier : 8 cases dans le sens de progression, rangées décalées d'une demi-case
      const n = 8, m = 8; let d = '';
      for (let r = 0; r < m; r++) for (let c = -1; c < n; c++) {
        const shift = (r % 2) * 0.5;
        if (arg === 'down') {
          const ch = h / n, cw = w / m; const y0 = (c + shift) * ch; d += rect(r * cw, Math.max(0, y0), cw, Math.min(ch * 2 * p, ch * 2) - Math.max(0, -y0));
        } else {
          const cw = w / n, ch = h / m; const x0 = (c + shift) * cw; d += rect(Math.max(0, x0), r * ch, Math.min(cw * 2 * p, cw * 2) - Math.max(0, -x0), ch);
        }
      }
      return { clip: pathClip(d) };
    }
    case 'box': {
      if (arg === 'in') { // se referme vers le centre : visible = cadre extérieur
        const iw = w * (1 - p) / 2, ih = h * (1 - p) / 2;
        return { clip: pathClip(rect(0, 0, w, h) + `M${f(w / 2 - iw)} ${f(h / 2 - ih)}V${f(h / 2 + ih)}H${f(w / 2 + iw)}V${f(h / 2 - ih)}Z`) };
      }
      return { clip: `inset(${f(h * (1 - p) / 2)}px ${f(w * (1 - p) / 2)}px)` };
    }
    case 'circle': {
      const R = Math.hypot(w, h) / 2;
      if (arg === 'in') return { clip: pathClip(rect(0, 0, w, h) + circlePath(w / 2, h / 2, R * (1 - p), true)) };
      return { clip: `circle(${f(R * p)}px at ${f(w / 2)}px ${f(h / 2)}px)` };
    }
    case 'diamond': {
      const r = (w + h) / 2 * p, cx = w / 2, cy = h / 2;
      if (arg === 'in') { const q = (w + h) / 2 * (1 - p); return { clip: pathClip(rect(0, 0, w, h) + `M${f(cx)} ${f(cy - q)}L${f(cx - q)} ${f(cy)}L${f(cx)} ${f(cy + q)}L${f(cx + q)} ${f(cy)}Z`) }; }
      return { clip: poly([[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]]) };
    }
    case 'plus': {
      const a = w * p / 2, b = h * p / 2, cx = w / 2, cy = h / 2;
      if (arg === 'in') return { clip: pathClip(rect(0, 0, w * (1 - p) / 2 + 0, h * (1 - p) / 2) + rect(w - w * (1 - p) / 2, 0, w * (1 - p) / 2, h * (1 - p) / 2) + rect(0, h - h * (1 - p) / 2, w * (1 - p) / 2, h * (1 - p) / 2) + rect(w - w * (1 - p) / 2, h - h * (1 - p) / 2, w * (1 - p) / 2, h * (1 - p) / 2)) };
      return { clip: pathClip(rect(cx - a, 0, 2 * a, h) + rect(0, cy - b, w, 2 * b)) };
    }
    case 'dissolve': return { clip: pathClip(randomCells(p, w, h, 16, 12, seed)) };
    case 'randombar': {
      const n = 48; const order = shuffled(n, seed); const k = Math.floor(p * n); let d = '';
      for (let i = 0; i < k; i++) { const j = order[i]; d += arg === 'vertical' ? rect((w / n) * j, 0, w / n, h) : rect(0, (h / n) * j, w, h / n); }
      return { clip: pathClip(d) };
    }
    case 'strips': {
      // diagonale : le front avance du coin opposé ; downright = depuis le coin haut-gauche
      const t = p * 2; let pts: [number, number][];
      const fx = (x: number) => x * w, fy = (y: number) => y * h;
      pts = [[0, 0], [fx(Math.min(t, 1)), 0], ...(t > 1 ? [[w, fy(t - 1)] as [number, number], [w, h] as [number, number], [fx(t - 1), h] as [number, number]] : []), [0, fy(Math.min(t, 1))]];
      if (t > 1) pts = [[0, 0], [w, 0], [w, fy(t - 1)], [fx(t - 1), h], [0, h]];
      const flipX = arg.includes('left'), flipY = arg.includes('up');
      return { clip: poly(pts.map(([x, y]) => [flipX ? w - x : x, flipY ? h - y : y])) };
    }
    case 'wedge': return { clip: fan(w, h, p, 1, true) };
    case 'wheel': return { clip: fan(w, h, p, Math.max(1, parseInt(arg || '1', 10)), false) };
    default: return null;
  }
}

function circlePath(cx: number, cy: number, r: number, ccw: boolean): string {
  if (r <= 0) return '';
  const s = ccw ? 0 : 1;
  return `M${f(cx + r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 ${s} ${f(cx - r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 ${s} ${f(cx + r)} ${f(cy)}Z`;
}
function shuffled(n: number, seed: number): number[] {
  const r = prng(seed); const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function randomCells(p: number, w: number, h: number, nx: number, ny: number, seed: number): string {
  const order = shuffled(nx * ny, seed); const k = Math.floor(p * nx * ny); let d = '';
  for (let i = 0; i < k; i++) { const c = order[i]; d += rect((c % nx) * w / nx, Math.floor(c / nx) * h / ny, w / nx, h / ny); }
  return d;
}
/** Secteurs en éventail depuis le centre (roue à n rayons ; coin = symétrique depuis le haut). */
function fan(w: number, h: number, p: number, n: number, symmetric: boolean): string {
  const cx = w / 2, cy = h / 2, R = Math.hypot(w, h);
  const pts: [number, number][] = [];
  const at = (deg: number): [number, number] => [cx + R * Math.sin(deg * Math.PI / 180), cy - R * Math.cos(deg * Math.PI / 180)];
  let d = '';
  for (let i = 0; i < n; i++) {
    const base = (360 / n) * i; const span = (360 / n) * p;
    const a0 = symmetric ? -180 * p : base, a1 = symmetric ? 180 * p : base + span;
    pts.length = 0; pts.push([cx, cy]);
    for (let a = a0; a <= a1 + 1e-6; a += Math.max(1, (a1 - a0) / 24)) pts.push(at(a));
    pts.push(at(a1));
    d += `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
    if (symmetric) break;
  }
  return pathClip(d);
}
