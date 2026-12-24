// Échelles automatiques des axes de valeurs (F-007), avec les règles du tableur : 0 inclus sauf si les données sont serrées, un peu d'air au-dessus.
export interface Scale { min: number; max: number; major: number; log?: number }
const nice = (v: number) => { const e = 10 ** Math.floor(Math.log10(v)), m = v / e; return (m <= 1 + 1e-9 ? 1 : m <= 2 + 1e-9 ? 2 : m <= 5 + 1e-9 ? 5 : 10) * e; };
const tidy = (v: number) => +v.toPrecision(12);
/** `room` : nombre maximal d'intervalles qui tiennent sur l'axe. */
export function autoScale(lo: number, hi: number, set: { min?: number; max?: number; major?: number; log?: number }, room: number, zero = true): Scale {
  if (set.log) { const b = set.log, a = set.min ?? b ** Math.floor(Math.log(Math.max(1e-300, lo > 0 ? lo : 1)) / Math.log(b) + 1e-9), z = set.max ?? b ** Math.ceil(Math.log(Math.max(hi, 1e-300)) / Math.log(b) - 1e-9); return { min: a, max: z > a ? z : a * b, major: b, log: b }; }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; } if (lo === hi) { if (lo === 0) hi = 1; else if (lo > 0) lo = 0; else hi = 0; }
  let a = lo, z = hi; const span = hi - lo; if (lo >= 0) a = zero || span / hi > 1 / 6 ? 0 : lo - span / 2; else if (hi <= 0) { z = zero || span / -lo > 1 / 6 ? 0 : hi + span / 2; }
  if (set.min !== undefined) a = set.min; if (set.max !== undefined) z = set.max; const wide = Math.max(z - a, 1e-300); let top = set.max ?? (hi > 0 || z !== 0 ? z + (z === 0 ? 0 : wide / 20) : 0), low = set.min ?? (a < 0 ? a - wide / 20 : a);
  const major = set.major ?? nice((top - low) / Math.max(1, room)); low = set.min ?? Math.floor(low / major + 1e-9) * major; top = set.max ?? Math.ceil(top / major - 1e-9) * major; if (!(top > low)) top = low + major; return { min: tidy(low), max: tidy(top), major };
}
export const ticks = (s: Scale): number[] => { const o: number[] = []; if (s.log) { for (let v = s.min; v <= s.max * (1 + 1e-9); v *= s.log) o.push(tidy(v)); return o; } const first = Math.ceil(s.min / s.major - 1e-9) * s.major, at = Math.abs(first - s.min) < s.major * 1e-6 ? first : s.min; for (let i = 0; i < 1000; i++) { const v = at + i * s.major; if (v > s.max + s.major * 1e-6) break; o.push(tidy(v)); } return o; };
export const place = (s: Scale, v: number) => (s.log ? Math.log(Math.max(v, 1e-300) / s.min) / Math.log(s.max / s.min) : (v - s.min) / (s.max - s.min));
/** Courbe de tendance : la fonction ajustée aux points, ou null si le calcul n'a pas de sens. */
export function fit(type: string, xs: number[], ys: number[], order = 2): ((x: number) => number) | null {
  const T: Record<string, [(x: number) => number, (y: number) => number]> = { exp: [x => x, Math.log], log: [Math.log, y => y], power: [Math.log, Math.log] }, [fx, fy] = T[type] ?? [(x: number) => x, (y: number) => y], p = xs.map((x, i) => [fx(x), fy(ys[i])]).filter(q => q.every(Number.isFinite)), n = (type === 'poly' ? Math.max(2, Math.min(6, order)) : 1) + 1; if (p.length < n) return null;
  const M = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => p.reduce((s, q) => s + q[0] ** (i + j), 0)), p.reduce((s, q) => s + q[1] * q[0] ** i, 0)]);
  for (let i = 0; i < n; i++) { let b = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[b][i])) b = j; [M[i], M[b]] = [M[b], M[i]]; if (Math.abs(M[i][i]) < 1e-12) return null; for (let j = 0; j < n; j++) if (j !== i) { const k = M[j][i] / M[i][i]; for (let c = i; c <= n; c++) M[j][c] -= k * M[i][c]; } }
  const c = M.map((r, i) => r[n] / r[i]); return x => { const v = c.reduce((s, q, i) => s + q * fx(x) ** i, 0); return type === 'exp' || type === 'power' ? Math.exp(v) : v; };
}
