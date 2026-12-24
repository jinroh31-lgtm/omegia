// Son de la vidéo finale : passages gardés bout à bout, vitesses sans changer la hauteur, séquences et sons ajoutés.
import { lengthOf, plan, toOut, type VideoFile } from './types';

/** Étire ou resserre un son sans changer sa hauteur : fenêtres recollées là où les ondes se ressemblent le plus. */
export function stretch(src: Float32Array[], k: number, n: number, rate: number): Float32Array[] {
  const out = src.map(() => new Float32Array(n)); if (!src[0]?.length || n < 1) return out; const N = Math.round(rate * 0.046) & ~1, H = N / 2, R = Math.round(rate * 0.01), len = src[0].length, win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const mono = src.length > 1 ? Float32Array.from(src[0], (v, i) => v + src[1][i]) : src[0]; let last = 0;
  for (let j = 0, o = 0; o < n; j++, o += H) {
    const want = Math.round(j * H * k); let at = want;
    if (j) { const ref = last + H; let best = -Infinity; const score = (c: number, step: number) => { let s = 0, e = 1e-9; for (let i = 0; i < H; i += step) { const a = mono[ref + i] || 0, b = mono[c + i] || 0; s += a * b; e += b * b; } return s / Math.sqrt(e); }; for (let c = want - R; c <= want + R; c += 4) { if (c < 0 || c >= len) continue; const s = score(c, 4); if (s > best) { best = s; at = c; } } const mid = at; best = -Infinity; for (let c = mid - 3; c <= mid + 3; c++) { if (c < 0 || c >= len) continue; const s = score(c, 2); if (s > best) { best = s; at = c; } } }
    last = at; for (let c = 0; c < src.length; c++) { const S = src[c], D = out[c]; for (let i = 0; i < N && o + i < n; i++) D[o + i] += (S[at + i] || 0) * (j === 0 && i < H ? 1 : win[i]); }
  } return out;
}
/** Voix d'origine où les portions refaites prennent la place de l'ancienne, avec un court fondu aux bords ; sans voix d'origine, le reste est muet. */
export function weave(mic: Float32Array[] | null, off: number, patches: { t: number; ms: number; data: Float32Array[] }[], rate: number, ms: number): Float32Array[] {
  const F = Math.round(rate * 0.01), out = mic ? mic.map(c => c.slice()) : [new Float32Array(Math.round((ms * rate) / 1000))];
  for (const p of patches) { const s = Math.round(((p.t - off) * rate) / 1000), n = Math.round((p.ms * rate) / 1000); out.forEach((d, c) => { const src = p.data[c] ?? p.data[0]; if (s + n > d.length) { const x = new Float32Array(s + n); x.set(d); d = out[c] = x; } for (let i = Math.max(0, -s); i < n; i++) { const w = Math.min(1, (i + 1) / F, (n - i) / F); d[s + i] = d[s + i] * (1 - w) + (src?.[i] ?? 0) * w; } }); } return out;
}
export interface Part { data: Float32Array[]; gain: number; off: number }
export interface Extra { /** séquences ajoutées, par moment */ holds?: Map<string, Float32Array[]>; sounds?: Map<string, Float32Array[]> }
/** Son final sur deux voies ; raccords adoucis (5 ms), niveau maîtrisé. */
export function mixDown(f: VideoFile, parts: Part[], rate: number, x: Extra = {}): Float32Array[] {
  const P = plan(f), n = Math.round((lengthOf(P) * rate) / 1000), out = [new Float32Array(n), new Float32Array(n)], F = Math.round(rate * 0.005);
  const lay = (data: Float32Array[], o: number, len: number, s: number, gain: number, soft = true) => { for (let c = 0; c < 2; c++) { const src = data[c] ?? data[0], dst = out[c]; for (let i = Math.max(0, -s, -o); i < len && s + i < src.length && o + i < n; i++) dst[o + i] += src[s + i] * gain * (soft ? Math.min(1, (i + 1) / F, (len - i) / F) : 1); } };
  for (const g of P) {
    const o = Math.round((g.o * rate) / 1000), len = Math.round(((g.o + g.d) * rate) / 1000) - o; if (g.hold) { const d = x.holds?.get(g.hold.id); if (d) lay(d, o, len, Math.round(((g.hold.from ?? 0) * rate) / 1000), g.hold.vol ?? 1); continue; }
    for (const p of parts) if (p.gain > 0) { const s = Math.round(((g.s - p.off) * rate) / 1000); if (g.k === 1) lay(p.data, o, len, s, p.gain); else { const want = Math.round(len * g.k), from = Math.max(0, s), lead = Math.round((from - s) / g.k), piece = p.data.map(c => c.subarray(from, s + want)); if (piece[0].length) lay(stretch(piece, g.k, Math.max(0, len - lead), rate), o + lead, len - lead, 0, p.gain); } }
  }
  for (const s of f.sounds) { const d = x.sounds?.get(s.id); if (d) { const len = Math.round((s.ms * rate) / 1000); lay(d, Math.round((toOut(f, s.t, P) * rate) / 1000), len, 0, s.vol); } }
  const fi = Math.round((f.fade.in * rate) / 1000), fo = Math.round((f.fade.out * rate) / 1000);
  for (const c of out) for (let i = 0; i < c.length; i++) { let v = c[i]; if (i < fi) v *= i / fi; if (n - i < fo) v *= (n - i) / fo; const m = Math.abs(v); c[i] = m > 0.9 ? Math.sign(v) * (0.9 + 0.1 * Math.tanh((m - 0.9) / 0.1)) : v; } return out;
}
