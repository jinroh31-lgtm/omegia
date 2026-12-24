import type { Page } from './types';
/** Pages montrées ensemble : la couverture seule, puis deux par deux (2-3, 4-5…). */
export function spreadOf(p: number, n: number, two: boolean): number[] { if (!two) return [p]; if (p <= 0) return [0]; const a = p % 2 ? p : p - 1; return a + 1 < n ? [a, a + 1] : [a]; }
export const nextOf = (p: number, n: number, two: boolean) => { const l = spreadOf(p, n, two), q = l[l.length - 1] + 1; return q < n ? q : null; };
export const prevOf = (p: number, n: number, two: boolean) => { const q = spreadOf(p, n, two)[0] - 1; return q >= 0 ? spreadOf(q, n, two)[0] : null; };
export function packSeen(s: Iterable<number>): string { const a = [...s].sort((x, y) => x - y), o: string[] = []; for (let i = 0; i < a.length; ) { let j = i; while (a[j + 1] === a[j] + 1) j++; o.push(j > i ? `${a[i]}-${a[j]}` : String(a[i])); i = j + 1; } return o.join(','); }
export function unpackSeen(s: string | undefined, n: number): Set<number> { const o = new Set<number>(); for (const p of (s ?? '').split(',')) { const m = /^(\d+)(?:-(\d+))?$/.exec(p); if (!m) continue; for (let i = +m[1]; i <= Math.min(n - 1, +(m[2] ?? m[1])); i++) o.add(i); } return o; }

/** Texte comparable : sans accents, sans casse, sans trait d'union (mot coupé en fin de ligne), espaces réunis. */
const flat = (c: string) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’‘ʼ]/g, "'").replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[ﬀ-ﬄ]/g, m => ({ ﬀ: 'ff', ﬁ: 'fi', ﬂ: 'fl', ﬃ: 'ffi', ﬄ: 'ffl' })[m]!).replace(/[-‐‑\u00ad]/g, '').replace(/\s/g, ' ');
export const needle = (q: string) => flat(q).replace(/ +/g, ' ').trim();
export interface Hit { line: number; a: number; b: number }
interface Index { s: string; at: [line: number, ch: number][] }
function index(p: Page): Index {
  let s = ''; const at: [number, number][] = [], push = (c: string, l: number, i: number) => { for (const x of c) { if (x === ' ' && (!s || s.endsWith(' '))) continue; s += x; at.push([l, i]); } };
  p.text.forEach(([t], l) => { for (let i = 0; i < t.length; i++) push(flat(t[i]), l, i); if (!/[-‐\u00ad]\s*$/.test(t)) push(' ', l, t.length); }); return { s, at };
}
const memo = new WeakMap<Page, Index>(); const of = (p: Page) => { let i = memo.get(p); if (!i) memo.set(p, (i = index(p))); return i; };
/** Passages d'une page qui contiennent le texte cherché ; un passage à cheval sur deux lignes donne deux morceaux. */
export function find(p: Page, query: string): { hits: Hit[]; count: number } {
  const q = needle(query), I = of(p), hits: Hit[] = []; let count = 0; if (!q) return { hits, count };
  for (let i = I.s.indexOf(q); i >= 0; i = I.s.indexOf(q, i + q.length)) { count++; let h: Hit | null = null; for (let k = i; k < i + q.length; k++) { const [l, c] = I.at[k]; if (h && h.line === l) h.b = Math.max(h.b, c + 1); else hits.push((h = { line: l, a: c, b: c + 1 })); } } return { hits, count };
}
/** Extrait autour du premier passage : avant, passage, après. */
export function excerpt(p: Page, h: Hit): [string, string, string] { const t = p.text[h.line][0], a = Math.max(0, h.a - 28), b = Math.min(t.length, h.b + 28); return [(a ? '…' : '') + t.slice(a, h.a).replace(/^\S*\s/, m => (a ? '' : m)), t.slice(h.a, h.b), t.slice(h.b, b) + (b < t.length ? '…' : '')]; }
