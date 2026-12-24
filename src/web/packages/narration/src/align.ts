// Transcription (F-169) : des mots horodatés aux sous-titres, au script de l'auteur et aux étapes d'animation.
import type { Cue } from './types';
import { spoken } from './speech';
/** Mot entendu, avec sa ponctuation ; instants en millisecondes. */
export interface Word { t: string; s: number; e: number }

const MAX = 84, LINE = 42, LONG = 7000, HOLE = 700;
const wrap = (p: string) => { if (p.length <= LINE) return p; const m = p.length / 2; let k = -1; for (let i = p.indexOf(' '); i >= 0; i = p.indexOf(' ', i + 1)) if (k < 0 || Math.abs(i - m) < Math.abs(k - m)) k = i; return k < 0 ? p : p.slice(0, k) + '\n' + p.slice(k + 1); };
/** Sous-titres : coupés aux phrases, aux silences, puis à la longueur ; deux lignes au plus, jamais superposés. */
export function cuesFromWords(w: Word[], id: () => string): Cue[] {
  const o: Word[][] = []; let c: Word[] = []; const len = () => c.reduce((n, x) => n + x.t.length + 1, -1), flush = () => { if (c.length) o.push(c); c = []; };
  for (const x of w) {
    if (c.length && (x.s - c[c.length - 1].e > HOLE || x.e - c[0].s > LONG || len() + 1 + x.t.length > MAX)) { // trop long : de préférence après une virgule de la seconde moitié
      const cut = x.s - c[c.length - 1].e > HOLE ? -1 : c.map(y => /[,;:]$/.test(y.t)).lastIndexOf(true); if (cut >= c.length / 2 && cut < c.length - 1) { const rest = c.slice(cut + 1); c = c.slice(0, cut + 1); flush(); c = rest; } else flush();
    }
    c.push(x); if (/[.!?…]["»”)]?$/.test(x.t) && len() >= 12) flush();
  }
  flush(); return o.map((g, i) => { const s = Math.round(g[0].s), next = o[i + 1]?.[0].s ?? Infinity, e = Math.min(next, Math.max(g[g.length - 1].e + 150, s + Math.min(1200, g.length * 350))); return { id: id(), start: s, end: Math.round(Math.max(s + 100, e)), text: wrap(g.map(x => x.t).join(' ')) }; });
}

const norm = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const near = (a: string, b: string) => { if (a === b) return 2; if (a.length < 4 || b.length < 4) return -1; let k = 0; while (k < a.length && a[k] === b[k]) k++; return k >= Math.min(a.length, b.length) - 2 && k >= 3 ? 1 : -1; };
export interface Aligned { words: (Word & { p: number })[]; /** part du script retrouvée dans la voix */ ratio: number }
/** Pose les mots du script sur la voix : le texte de l'auteur, les instants entendus. `p` : paragraphe du script. */
export function alignScript(heard: Word[], script: string): Aligned {
  const mine: { t: string; n: string; p: number }[] = []; script.split(/\n+/).filter(l => spoken(l).trim()).forEach((l, p) => { for (const t of spoken(l).trim().split(/\s+/)) { const n = norm(t); if (n) mine.push({ t, n, p }); else if (mine.length && mine[mine.length - 1].p === p) mine[mine.length - 1].t += ' ' + t; } });
  const h = heard.flatMap(x => { const n = norm(x.t); return n ? [{ ...x, n }] : []; }), A = mine.length, B = h.length; if (!A || !B || A * B > 40e6) return { words: [], ratio: 0 };
  const W = B + 1, d = new Int32Array((A + 1) * W), way = new Uint8Array((A + 1) * W); for (let j = 1; j <= B; j++) { d[j] = -j; way[j] = 2; } for (let i = 1; i <= A; i++) { d[i * W] = -i; way[i * W] = 1; for (let j = 1; j <= B; j++) { const k = i * W + j, x = d[k - W - 1] + near(mine[i - 1].n, h[j - 1].n), y = d[k - W] - 1, z = d[k - 1] - 1; if (x >= y && x >= z) { d[k] = x; way[k] = 0; } else if (y >= z) { d[k] = y; way[k] = 1; } else { d[k] = z; way[k] = 2; } } }
  const at = new Array<number>(A).fill(-1); let ok = 0; for (let i = A, j = B; i > 0 || j > 0;) { const w = way[i * W + j]; if (w === 0) { if (near(mine[i - 1].n, h[j - 1].n) > 0) { at[i - 1] = j - 1; ok++; } i--; j--; } else if (w === 1) i--; else j--; }
  // mots du script non entendus tels quels : répartis entre leurs voisins retrouvés
  const words = mine.map((m, i) => ({ t: m.t, p: m.p, s: at[i] < 0 ? NaN : h[at[i]].s, e: at[i] < 0 ? NaN : h[at[i]].e })); for (let i = 0; i < A; i++) if (Number.isNaN(words[i].s)) { let k = i; while (k < A && Number.isNaN(words[k].s)) k++; const a = i ? words[i - 1].e : h[0].s, b = k < A ? words[k].s : Math.max(a, h[B - 1].e), n = k - i; for (let q = i; q < k; q++) { words[q].s = a + ((b - a) * (q - i)) / n; words[q].e = a + ((b - a) * (q - i + 1)) / n; } i = k - 1; }
  return { words, ratio: ok / A };
}
/** Instants proposés pour `steps` étapes au clic : début des paragraphes du script, si leur nombre correspond ; sinon null. */
export function stepTimes(a: Aligned, steps: number): number[] | null { const s: number[] = []; for (const w of a.words) if (s[w.p] === undefined) s[w.p] = Math.max(0, Math.round(w.s - 80)); const n = s.length; return !steps ? null : n === steps + 1 ? s.slice(1) : n === steps ? s : null; }
export const paragraphs = (script: string) => script.split(/\n+/).filter(l => spoken(l).trim()).length;
/** Taux d'erreur sur les mots (mesure de la transcription). */
export function wordErrors(ref: string, got: string): number { const a = ref.split(/\s+/).map(norm).filter(Boolean), b = got.split(/\s+/).map(norm).filter(Boolean); let p = Array.from({ length: b.length + 1 }, (_, i) => i); a.forEach((x, i) => { const q = [i + 1]; b.forEach((y, j) => q.push(Math.min(p[j + 1] + 1, q[j] + 1, p[j] + (x === y ? 0 : 1)))); p = q; }); return a.length ? p[b.length] / a.length : 0; }
