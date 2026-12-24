// Traitement du son : calcul pur sur des échantillons (testable sans navigateur). Voix en mono.
import { clipMs, merge, type Clip, type Edits, type Range } from './types';

const db = (x: number) => Math.pow(10, x / 20);
const RAMP = 3; // ms de raccord à chaque coupe : pas de claquement

/** Clip retouché, à partir de la source décodée. Sans retouche, les échantillons sont ceux de la source, bit à bit (F-042). */
export function renderClip(src: Float32Array, rate: number, c: Clip): Float32Array {
  const at = (ms: number) => Math.max(0, Math.min(src.length, Math.round((ms * rate) / 1000))), e = c.edits;
  let x = e.denoise && e.denoise.amount > 0 ? denoise(src, rate, e.denoise.sample, e.denoise.amount) : src;
  if (e.mutes?.length) { x = x.slice(); for (const [a, b] of merge(e.mutes)) x.fill(0, at(a), at(b)); }
  const plain = !e.cuts?.length && !e.gaps?.length;
  let out: Float32Array;
  if (plain) out = x.slice(at(c.from), at(c.to));
  else {
    const parts: Float32Array[] = []; let p = c.from; type P = { a: number; cut?: number; gap?: number }; const pts = ([
      
      ...merge(e.cuts ?? []).map(([a, b]) => ({ a: Math.max(a, c.from), cut: Math.min(b, c.to) })), ...(e.gaps ?? []).filter(g => g[0] >= c.from && g[0] <= c.to).map(([a, d]) => ({ a, gap: d }))] as P[]).filter(q => q.cut === undefined || q.cut > q.a).sort((m, n) => m.a - n.a);
    for (const q of pts) {
      if (q.a > p) { parts.push(x.slice(at(p), at(q.a))); p = q.a; }
      if (q.cut !== undefined) p = Math.max(p, q.cut); else parts.push(new Float32Array(Math.round((q.gap! * rate) / 1000)));
    }
    if (c.to > p) parts.push(x.slice(at(p), at(c.to)));
    const r = Math.round((RAMP * rate) / 1000);
    parts.forEach((s, i) => { const n = Math.min(r, s.length >> 1); if (i > 0) for (let k = 0; k < n; k++) s[k] *= k / n; if (i < parts.length - 1) for (let k = 0; k < n; k++) s[s.length - 1 - k] *= k / n; });
    out = concat(parts);
  }
  let g = db(e.gain ?? 0); if (e.norm) g *= normGain(out);
  if (g !== 1) for (let i = 0; i < out.length; i++) out[i] *= g;
  const fi = Math.min(out.length, Math.round(((e.fadeIn ?? 0) * rate) / 1000)), fo = Math.min(out.length, Math.round(((e.fadeOut ?? 0) * rate) / 1000));
  for (let i = 0; i < fi; i++) out[i] *= i / fi; for (let i = 0; i < fo; i++) out[out.length - 1 - i] *= i / fo;
  return out;
}
export function concat(parts: Float32Array[]) { const o = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; }

/** Volume homogène : niveau moyen des passages parlés ramené à −20 dB, crête sous −1 dB. */
export function normGain(x: Float32Array): number {
  const B = 2048, r: number[] = []; let peak = 0;
  for (let i = 0; i < x.length; i += B) { let s = 0; const n = Math.min(B, x.length - i); for (let k = 0; k < n; k++) { const v = x[i + k]; s += v * v; const a = Math.abs(v); if (a > peak) peak = a; } r.push(Math.sqrt(s / n)); }
  if (peak < 1e-4) return 1; const top = Math.max(...r), on = r.filter(v => v > top * 0.1), rms = Math.sqrt(on.reduce((s, v) => s + v * v, 0) / on.length); return Math.min(db(-20) / rms, db(-1) / peak);
}

/** Piste unique d'une diapositive : clips placés à leur instant, additionnés, écrêtage doux évité par réduction globale. */
export function mix(clips: { at: number; data: Float32Array }[], rate: number): Float32Array {
  const pos = clips.map(c => Math.round((c.at * rate) / 1000)), out = new Float32Array(Math.max(0, ...clips.map((c, i) => pos[i] + c.data.length)));
  clips.forEach((c, i) => { for (let k = 0; k < c.data.length; k++) out[pos[i] + k] += c.data[k]; });
  let peak = 0; for (let i = 0; i < out.length; i++) { const a = Math.abs(out[i]); if (a > peak) peak = a; } if (peak > 1) for (let i = 0; i < out.length; i++) out[i] /= peak; return out;
}

/** Silence en tête et en fin ramené à `keep` ms (raccord des segments de synthèse, F-207). */
export function trimSilence(x: Float32Array, rate: number, keep = 120, floor = 0.004): Float32Array {
  let a = 0, b = x.length; while (a < b && Math.abs(x[a]) < floor) a++; while (b > a && Math.abs(x[b - 1]) < floor) b--; const k = Math.round((keep * rate) / 1000); return a >= b ? new Float32Array(0) : x.slice(Math.max(0, a - k), Math.min(x.length, b + k));
}

// ---------------------------------------------------------------- réduction de bruit : porte spectrale
function fft(re: Float64Array, im: Float64Array, inv: boolean) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let l = 2; l <= n; l <<= 1) { const w = ((inv ? 2 : -2) * Math.PI) / l, h = l >> 1; for (let k = 0; k < h; k++) { const c = Math.cos(w * k), s = Math.sin(w * k); for (let i = k; i < n; i += l) { const j = i + h, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } } }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const N = 1024, HOP = 256;
let HANN: Float64Array | null = null; const hann = () => (HANN ??= Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)));
/** Durée minimale de l'échantillon de bruit seul (ms). */
export const MIN_NOISE = 200;
export function denoise(x: Float32Array, rate: number, sample: Range, amount: number): Float32Array {
  const w = hann(), H = N / 2 + 1, a = Math.max(0, Math.round((sample[0] * rate) / 1000)), b = Math.min(x.length, Math.round((sample[1] * rate) / 1000)), prof = new Float64Array(H); let m = 0;
  const re = new Float64Array(N), im = new Float64Array(N), load = (o: number) => { for (let i = 0; i < N; i++) { re[i] = (x[o + i] ?? 0) * w[i]; im[i] = 0; } fft(re, im, false); };
  for (let o = a; o + N <= b; o += HOP) { load(o); for (let k = 0; k < H; k++) prof[k] += Math.hypot(re[k], im[k]); m++; } if (!m) return x;
  for (let k = 0; k < H; k++) prof[k] /= m;
  const low = db(-6 - 24 * amount), out = new Float64Array(x.length + N), sum = new Float64Array(x.length + N), g = new Float64Array(H).fill(1), th = 2 + amount, knee = th * 0.75;
  for (let o = -N + HOP; o < x.length; o += HOP) {
    load(o); for (let k = 0; k < H; k++) { const mag = Math.hypot(re[k], im[k]), want = mag > prof[k] * th ? 1 : mag > prof[k] * knee ? low + ((1 - low) * (mag / (prof[k] || 1e-12) - knee)) / (th - knee) : low; g[k] = want > g[k] ? want : g[k] * 0.7 + want * 0.3; }
    for (let k = 0; k < H; k++) { const s = (g[Math.max(0, k - 1)] + g[k] + g[Math.min(H - 1, k + 1)]) / 3; re[k] *= s; im[k] *= s; if (k > 0 && k < N / 2) { re[N - k] *= s; im[N - k] *= s; } }
    fft(re, im, true); for (let i = 0; i < N; i++) if (o + i >= 0 && o + i < x.length) { out[o + i] += re[i] * w[i]; sum[o + i] += w[i] * w[i]; }
  }
  return Float32Array.from({ length: x.length }, (_, i) => (sum[i] > 1e-6 ? out[i] / sum[i] : 0));
}

// ---------------------------------------------------------------- WAV
export function wav(x: Float32Array, rate: number): Uint8Array<ArrayBuffer> {
  const v = new DataView(new ArrayBuffer(44 + x.length * 2)), s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true); return new Uint8Array(v.buffer);
}
/** Crêtes (min, max) par colonne pour dessiner la forme d'onde. */
export function peaks(x: Float32Array, cols: number): Float32Array { const o = new Float32Array(cols); for (let c = 0; c < cols; c++) { let m = 0; for (let i = Math.floor((c * x.length) / cols), e = Math.floor(((c + 1) * x.length) / cols); i < e; i++) { const a = Math.abs(x[i]); if (a > m) m = a; } o[c] = m; } return o; }

/** Coupe un clip à l'instant joué `ms` : deux clips sur la même source, retouches gardées. */
export function splitClip(c: Clip, ms: number, id: string): [Clip, Clip] | null {
  if (ms <= 20 || ms >= clipMs(c) - 20) return null; const s = sourceAt(c, ms), copy = (e: Edits): Edits => JSON.parse(JSON.stringify(e)) as Edits, a = copy(c.edits), b = copy(c.edits); delete a.fadeOut; delete b.fadeIn;
  return [{ ...c, to: s, edits: a }, { ...c, id, from: s, at: c.at + ms, edits: b }];
}
/** Instant de la source correspondant à un instant joué du clip. */
export function sourceAt(c: Clip, ms: number): number {
  let p = c.from, left = ms; const pts = [...merge(c.edits.cuts ?? []).map(([a, b]) => ({ a, to: b, d: 0 })), ...(c.edits.gaps ?? []).map(([a, d]) => ({ a, to: a, d }))].filter(q => q.to >= c.from && q.a <= c.to).sort((x, y) => x.a - y.a);
  for (const q of pts) { const run = Math.max(0, q.a - p); if (left <= run) return p + left; left -= run; p = Math.max(p, q.a); if (q.d) { if (left <= q.d) return q.a; left -= q.d; } p = Math.max(p, q.to); }
  return Math.min(c.to, p + left);
}
