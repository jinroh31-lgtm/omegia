// Son du montage, calculé par tranches : l'écoute et l'export passent par ici, on entend donc ce qui sera produit.
import { stretch } from './sound';
import { envAt, speedOf, trackOf, type Clip, type Montage } from './montage';
import { denoise } from '@loriot/narration';
export type LoadSound = (ref: string, rate: number) => Promise<Float32Array[] | null>;
interface Line { c: Clip; data: Float32Array[]; from: number; gain: number; duck: boolean }
const DUCK = Math.pow(10, -14 / 20);
/** Partie la plus calme d'un son : modèle du bruit de fond. */
export function quietest(x: Float32Array, rate: number, ms = 300): [number, number] { const n = Math.round((rate * ms) / 1000), h = Math.round(n / 3); let best = 0, e0 = Infinity; for (let i = 0; i + n <= x.length; i += h) { let e = 0; for (let j = i; j < i + n; j += 4) e += x[j] * x[j]; if (e > 1e-9 && e < e0) { e0 = e; best = i; } } return [(best * 1000) / rate, ((best + n) * 1000) / rate]; }
export class Mixer {
  private lines: Line[] = []; private duck: Float32Array | null = null; readonly missing: string[] = [];
  /** Sons étirés ou nettoyés, gardés d'un calcul à l'autre. */
  static readonly cache = new Map<string, Float32Array[]>();
  constructor(private m: Montage, private load: LoadSound, private rate: number) {}
  get empty() { return !this.lines.length; }
  async open(stop?: () => boolean): Promise<this> {
    const m = this.m, R = this.rate, solo = m.tracks.some(t => t.kind === 'audio' && t.solo && !t.off); const used = new Set<string>();
    for (const c of m.clips) { const T = trackOf(m, c.tr), a = m.assets.find(x => x.id === c.asset); if (T?.kind !== 'audio' || T.off || (solo && !T.solo) || c.mute || c.off || !a || (c.vol ?? 1) <= 0) continue; if (stop?.()) return this;
      let d = await this.load(a.ref, R); if (!d?.[0]?.length) { if (a.kind === 'audio' && !this.missing.includes(a.name)) this.missing.push(a.name); continue; } let from = Math.round(((c.from ?? 0) * R) / 1000); const k = speedOf(c);
      if (c.clean) { const id = `n|${a.ref}|${R}|${c.clean}`; used.add(id); let x = Mixer.cache.get(id); if (!x) { x = d.map(q => denoise(q, R, quietest(q, R), c.clean!)); Mixer.cache.set(id, x); } d = x; }
      if (k !== 1) { const id = `s|${a.ref}|${R}|${c.from ?? 0}|${c.ms}|${k}|${c.clean ?? 0}`; used.add(id); let x = Mixer.cache.get(id); if (!x) { const n = Math.round((c.ms * R) / 1000); x = stretch(d.map(q => q.subarray(from, from + Math.round(n * k))), k, n, R); Mixer.cache.set(id, x); } d = x; from = 0; }
      this.lines.push({ c, data: d, from, gain: (c.vol ?? 1) * Math.max(1, a.lift ?? 1), duck: !!c.duck }); }
    for (const id of [...Mixer.cache.keys()]) if (!used.has(id) && Mixer.cache.size > 40) Mixer.cache.delete(id); if (this.lines.some(l => l.duck)) this.listenVoice(); return this;
  }
  /** Présence d'une voix, tous les 20 ms ; la musique descend un peu avant et remonte doucement. */
  private listenVoice() {
    const R = this.rate, step = 20, N = Math.ceil(this.m.clips.reduce((n, c) => Math.max(n, c.t + c.ms), 0) / step) + 2, on = new Uint8Array(N), out = new Float32Array(N).fill(1); for (const l of this.lines) { if (l.duck) continue; const s = l.data[0], w = Math.round((R * step) / 1000); let top = 0; for (let i = l.from, e = Math.min(s.length, l.from + Math.round((l.c.ms * R) / 1000)); i < e; i += 7) top = Math.max(top, Math.abs(s[i])); const T = Math.max(0.004, top * 0.06); for (let i = 0; i * step < l.c.ms; i++) { const a = l.from + i * w; let p = 0; for (let j = a; j < a + w && j < s.length; j += 5) p = Math.max(p, Math.abs(s[j])); if (p > T) { const q = Math.floor(l.c.t / step) + i; for (let j = Math.max(0, q - 12); j < Math.min(N, q + 25); j++) on[j] = 1; } } }
    let v = 1; for (let i = 0; i < N; i++) { const w = on[i] ? DUCK : 1; v += Math.max(-0.08, Math.min(0.03, w - v)); out[i] = v; } this.duck = out;
  }
  /** `n` échantillons à partir de `a`, sur deux voies. */
  chunk(a: number, n: number): Float32Array[] {
    const R = this.rate, k = 1000 / R, out = [new Float32Array(n), new Float32Array(n)], F = Math.round(R * 0.005);
    for (const l of this.lines) {
      const c = l.c, s0 = Math.round((c.t * R) / 1000), len = Math.round(((c.t + c.ms) * R) / 1000) - s0, i0 = Math.max(0, s0 - a), i1 = Math.min(n, s0 + len - a); if (i1 <= i0) continue; const fi = Math.max(F, Math.round(((c.fin ?? 0) * R) / 1000)), fo = Math.max(F, Math.round(((c.fout ?? 0) * R) / 1000)), L = l.data[0], Q = l.data[1] ?? L; let env = 1, dk = 1;
      for (let i = i0; i < i1; i++) { const p = a + i - s0, q = l.from + p; if (q < 0) continue; if (q >= L.length) break; if (c.env && (i === i0 || i % 64 === 0)) env = envAt(c, p * k); if (l.duck && this.duck && (i === i0 || i % 64 === 0)) { const x = ((a + i) * k) / 20, j = Math.floor(x), y = this.duck[j] ?? 1; dk = y + ((this.duck[j + 1] ?? y) - y) * (x - j); } const g = l.gain * env * dk * Math.min(1, (p + 1) / fi, (len - p) / fo); out[0][i] += L[q] * g; out[1][i] += Q[q] * g; }
    }
    for (const c of out) for (let i = 0; i < n; i++) { const v = Math.abs(c[i]); if (v > 0.9) c[i] = Math.sign(c[i]) * (0.9 + 0.1 * Math.tanh((v - 0.9) / 0.1)); } return out;
  }
}
