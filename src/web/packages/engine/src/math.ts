// Fonctions mathématiques pures du moteur : courbes SMIL (I-02), rebond, PRNG, formules, trajectoires.
import type { PathCommand } from '@loriot/model-types';

/** Courbe accel/decel SMIL (manipulations temporelles : accélération constante, croisière, décélération).
 *  a et d en fraction [0,1] de la durée simple. Retourne la progression [0,1]. */
export function smilProgress(p: number, a: number, d: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  if (a + d <= 0) return p;
  if (a + d > 1) { const s = a + d; a /= s; d /= s; }
  const r = 1 / (1 - a / 2 - d / 2);
  // la vitesse monte et descend en cosinus (relevé sur le film de référence, écart ≤ 0,003)
  if (p < a) return (r / 2) * (p - (a / Math.PI) * Math.sin((Math.PI * p) / a));
  if (p <= 1 - d) return r * (p - a / 2);
  const q = 1 - p;
  return 1 - (r / 2) * (q - (d / Math.PI) * Math.sin((Math.PI * q) / d));
}

/** Rebond final (courbe amortie paramétrique, I-02) : sur la dernière fraction `b` de la durée,
 *  la valeur dépasse puis revient. Choix initial : 3 rebonds décroissants (|sin|, amortissement 0,35),
 *  à ajuster sur la famille C05 du banc. */
export function bounceEnd(p: number, b: number): number {
  if (b <= 0 || p <= 1 - b) return b <= 0 ? p : p / (1 - b);
  const u = (p - (1 - b)) / b;           // 0..1 dans la zone de rebond
  const amp = 0.25 * Math.pow(0.35, u * 3);
  return 1 - amp * Math.abs(Math.sin(u * Math.PI * 3));
}

/** Échantillonne une fonction de progression en `linear()` (CSS Easing 2). */
export function toCssLinear(f: (p: number) => number, n = 32): string {
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) { const p = i / n; pts.push(`${+f(p).toFixed(5)} ${+(p * 100).toFixed(3)}%`); }
  return `linear(${pts.join(', ')})`;
}

/** PRNG à graine fixe (mulberry32) : effets aléatoires identiques en aperçu, module et banc. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ---------- Formules des images clés (p:anim fmla et valeurs « #ppt_x ») ----------
/** Évalue une expression de valeur d'image clé : nombres, variables (#ppt_x, ppt_w, $ pour `fmla`),
 *  opérateurs + - * / ^, parenthèses, fonctions sin cos tan abs sqrt min max rand ln exp pi e.
 *  Lève une erreur sur un symbole inconnu (signalé par l'appelant comme écart). */
export function evalFormula(src: string, vars: Record<string, number>, rnd: () => number = Math.random): number {
  let i = 0;
  const s = src.replace(/\s+/g, '');
  const peek = () => s[i];
  function num(): number {
    const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s.slice(i));
    if (!m) throw new Error(`formule invalide « ${src} » à ${i}`);
    i += m[0].length; return parseFloat(m[0]);
  }
  function ident(): string {
    const m = /^[#$]?[A-Za-z_][A-Za-z_0-9.]*|^\$/.exec(s.slice(i));
    if (!m) throw new Error(`formule invalide « ${src} » à ${i}`);
    i += m[0].length; return m[0];
  }
  function primary(): number {
    const c = peek();
    if (c === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error(`parenthèse manquante dans « ${src} »`); i++; return v; }
    if (c === '-') { i++; return -primary(); }
    if (c === '+') { i++; return primary(); }
    if (c !== undefined && /[\d.]/.test(c)) return num();
    const id = ident();
    if (peek() === '(') {
      i++; const args: number[] = [];
      if (peek() !== ')') { args.push(expr()); while (peek() === ',') { i++; args.push(expr()); } }
      if (peek() !== ')') throw new Error(`parenthèse manquante dans « ${src} »`); i++;
      const f: Record<string, (...a: number[]) => number> = {
        sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, sqrt: Math.sqrt, ln: Math.log, exp: Math.exp,
        min: Math.min, max: Math.max, rand: (x: number) => rnd() * x, asin: Math.asin, acos: Math.acos, atan: Math.atan,
      };
      const fn = f[id.toLowerCase()]; if (!fn) throw new Error(`fonction inconnue « ${id} »`);
      return fn(...args);
    }
    const k = id.replace(/^#/, '');
    if (k === 'pi') return Math.PI;
    if (k === 'e') return Math.E;
    if (k in vars) return vars[k];
    throw new Error(`variable inconnue « ${id} »`);
  }
  function power(): number { let v = primary(); while (peek() === '^') { i++; v = Math.pow(v, primary()); } return v; }
  function term(): number {
    let v = power();
    for (;;) { const c = peek(); if (c === '*') { i++; v *= power(); } else if (c === '/') { i++; v /= power(); } else return v; }
  }
  function expr(): number {
    let v = term();
    for (;;) { const c = peek(); if (c === '+') { i++; v += term(); } else if (c === '-') { i++; v -= term(); } else return v; }
  }
  const v = expr();
  if (i !== s.length) throw new Error(`formule invalide « ${src} » (reste « ${s.slice(i)} »)`);
  return v;
}

// ---------- Trajectoires ----------
/** Analyse la chaîne de chemin de `p:animMotion` (M/L/C/Z/E, relatif ou absolu, fractions de diapositive). */
export function parseMotionPath(path: string): PathCommand[] {
  const toks = path.trim().split(/[\s,]+/).filter(Boolean);
  const out: PathCommand[] = []; let i = 0; let cur: [number, number] = [0, 0]; let start: [number, number] = [0, 0];
  let cmd = '';
  const n = () => parseFloat(toks[i++]);
  while (i < toks.length) {
    if (/^[A-Za-z]$/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const k = 100000;
    if (C === 'E') break;
    if (C === 'Z') { out.push(['Z']); cur = start; continue; }
    if (C === 'M' || C === 'L') {
      let x = n(), y = n(); if (rel) { x += cur[0]; y += cur[1]; }
      out.push([C as 'M', Math.round(x * k), Math.round(y * k)]); cur = [x, y]; if (C === 'M') start = cur; continue;
    }
    if (C === 'C') {
      const v = [n(), n(), n(), n(), n(), n()];
      if (rel) for (let j = 0; j < 6; j++) v[j] += cur[j % 2];
      out.push(['C', ...v.map(z => Math.round(z * k))] as PathCommand); cur = [v[4], v[5]]; continue;
    }
    i++; // commande inconnue : ignorée
  }
  return out;
}

/** Échantillonne un chemin (unités quelconques) en points, puis par longueur d'arc. */
export function flattenPath(cmds: PathCommand[], perCurve = 24): [number, number][] {
  const pts: [number, number][] = []; let cur: [number, number] = [0, 0]; let start: [number, number] = [0, 0];
  for (const c of cmds) {
    if (c[0] === 'M') { cur = [c[1], c[2]]; start = cur; pts.push(cur); }
    else if (c[0] === 'L') { cur = [c[1], c[2]]; pts.push(cur); }
    else if (c[0] === 'C') {
      const [x0, y0] = cur;
      for (let k = 1; k <= perCurve; k++) {
        const t = k / perCurve, u = 1 - t;
        pts.push([u * u * u * x0 + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5],
                  u * u * u * y0 + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6]]);
      }
      cur = [c[5], c[6]];
    } else { cur = start; pts.push(start); }
  }
  if (pts.length === 0) pts.push([0, 0]);
  if (cmds.length && cmds[0][0] !== 'M') pts.unshift([0, 0]);
  return pts;
}

export interface ArcSampler { at(u: number): [number, number]; angleAt(u: number): number; length: number }
/** Paramétrage par longueur d'arc (P03, R2). La longueur se mesure dans les unités des points (fractions de diapositive,
 *  comme l'hôte : constat du banc) ; `kx`, `ky` convertissent ensuite en pixels. */
export function arcSampler(pts: [number, number][], kx = 1, ky = 1): ArcSampler {
  const seg: number[] = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = seg[seg.length - 1];
  const locate = (u: number) => {
    const s = Math.min(Math.max(u, 0), 1) * L;
    let j = 1; while (j < seg.length - 1 && seg[j] < s) j++;
    const w = (s - seg[j - 1]) / ((seg[j] - seg[j - 1]) || 1);
    return { j: Math.min(j, pts.length - 1), w };
  };
  return {
    length: L,
    at(u) {
      if (pts.length === 1) return [pts[0][0] * kx, pts[0][1] * ky];
      const { j, w } = locate(u);
      return [(pts[j - 1][0] + w * (pts[j][0] - pts[j - 1][0])) * kx, (pts[j - 1][1] + w * (pts[j][1] - pts[j - 1][1])) * ky];
    },
    angleAt(u) {
      if (pts.length === 1) return 0;
      const { j } = locate(u);
      return Math.atan2((pts[j][1] - pts[j - 1][1]) * ky, (pts[j][0] - pts[j - 1][0]) * kx) * 180 / Math.PI;
    },
  };
}

/** "RRGGBBAA" → [r,g,b,a] (a en 0..1). */
export function parseRgba(c: string): [number, number, number, number] {
  const h = c.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
}
export function cssColor(c: string): string {
  const [r, g, b, a] = parseRgba(c);
  return a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+a.toFixed(4)})`;
}
export function mixRgba(a: string, b: string, p: number): string {
  const x = parseRgba(a), y = parseRgba(b);
  const h = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return h(x[0] + (y[0] - x[0]) * p) + h(x[1] + (y[1] - x[1]) * p) + h(x[2] + (y[2] - x[2]) * p) + h((x[3] + (y[3] - x[3]) * p) * 255);
}
