// Cours en vidéo (F-151) : son du cours calculé par tranches (un cours d'une heure ne tient pas en mémoire).
export interface CourseSound { src: string; at: number; from: number; ms: number; gain: number; loop?: number; talk: boolean; fx?: boolean; stop?: boolean }
export interface CourseMusic { src: string; volume: number; duck: number; loop: boolean }
export interface CourseSlide { ms: number; sounds: CourseSound[]; music?: CourseMusic }
type Load = (src: string) => Promise<Float32Array[] | null>;
interface Bed { a: number; b: number; m: CourseMusic }

export class CourseMix {
  readonly total: number; private S: CourseSound[] = []; private beds: Bed[] = []; private data = new Map<string, Float32Array[]>(); private level = 0; readonly missing = new Set<string>();
  constructor(slides: CourseSlide[], private rate: number, private load: Load) {
    let o = 0; for (const s of slides) { for (const x of s.sounds) this.S.push({ ...x, at: o + x.at, ms: Math.min(x.ms, x.talk ? Infinity : s.ms - x.at + 6e5) }); const l = this.beds[this.beds.length - 1]; if (s.music) { if (l && l.b === o && l.m.src === s.music.src) l.b = o + s.ms; else this.beds.push({ a: o, b: o + s.ms, m: s.music }); } o += s.ms; } this.total = o;
    // sons d'effet : une boucle dure jusqu'au son suivant, un arrêt coupe ceux d'avant
    const X = this.S.filter(x => x.fx).sort((a, b) => a.at - b.at); X.forEach((x, i) => { const next = X.slice(i + 1).find(y => y.at > x.at && (y.stop || (x.loop && y.src))); x.ms = Math.min(x.ms, (next ? next.at : x.loop ? o : Infinity) - x.at, o - x.at); if (x.loop && !next) x.ms = o - x.at; }); this.S = this.S.filter(x => x.src && x.ms > 0);
  }
  get empty() { return !this.S.length && !this.beds.length; }
  private async get(src: string): Promise<Float32Array[] | null> { let d = this.data.get(src); if (!d && !this.missing.has(src)) { const n = await this.load(src); if (n?.[0]?.length) this.data.set(src, (d = n)); else this.missing.add(src); } return d ?? null; }
  /** Tranche suivante, de `a` à `a + n` échantillons ; les tranches se demandent dans l'ordre. */
  async chunk(a: number, n: number): Promise<Float32Array[]> {
    const R = this.rate, k = R / 1000, out = [new Float32Array(n), new Float32Array(n)], t0 = a / k, t1 = (a + n) / k, F = Math.round(R * 0.005), used = new Set<string>();
    for (const x of this.S) { if (x.at >= t1 || x.at + x.ms <= t0) continue; const d = await this.get(x.src); if (!d) continue; used.add(x.src); const s0 = Math.round(x.at * k), from = Math.round(x.from * k), L = x.loop ? Math.min(d[0].length, Math.round(x.loop * k)) : 0, len = Math.round(x.ms * k); for (let c = 0; c < 2; c++) { const S = d[c] ?? d[0], D = out[c]; for (let i = Math.max(0, s0 - a); i < n; i++) { const p = a + i - s0; if (p >= len) break; let q = from + p; if (L) q %= L; else if (q >= S.length) break; D[i] += S[q] * x.gain * Math.min(1, (p + 1) / F, (len - p) / F); } } }
    // fond sonore : baisse pendant la voix, comme dans le module (0,4 s d'un extrême à l'autre)
    const B = this.beds.filter(b => b.a < t1 && b.b > t0 - 500), step = Math.round(R / 100); if (this.beds.length) { const beds = await Promise.all(B.map(async b => ({ b, d: await this.get(b.m.src) }))); for (const { b } of beds) used.add(b.m.src); for (let i = 0; i < n; i += step) { const t = (a + i) / k, on = beds.find(x => t >= x.b.a && t < x.b.b), talk = this.S.some(x => x.talk && t >= x.at && t < x.at + x.ms), want = on ? on.b.m.volume * (talk ? Math.pow(10, -Math.abs(on.b.m.duck) / 20) : 1) : 0, was = this.level; this.level += Math.max(-0.025, Math.min(0.025, want - this.level)); const cur = on ?? beds.find(x => t >= x.b.b); if (!cur?.d || (!this.level && !was)) continue; const s0 = Math.round(cur.b.a * k), N = cur.d[0].length; for (let c = 0; c < 2; c++) { const S = cur.d[c] ?? cur.d[0]; for (let j = i; j < Math.min(n, i + step); j++) { let q = a + j - s0; if (q >= N) { if (!cur.b.m.loop) break; q %= N; } out[c][j] += S[q] * (was + ((this.level - was) * (j - i)) / step); } } } }
    for (const s of this.data.keys()) if (!used.has(s)) this.data.delete(s); for (const c of out) for (let i = 0; i < n; i++) { const m = Math.abs(c[i]); if (m > 0.9) c[i] = Math.sign(c[i]) * (0.9 + 0.1 * Math.tanh((m - 0.9) / 0.1)); } return out;
  }
}
/** Image `i` du cours → diapositive et instant dans la diapositive. */
export function courseAt(slides: { ms: number }[], t: number): { n: number; t: number } { let o = 0; for (let n = 0; n < slides.length; n++) { if (t < o + slides[n].ms - 1e-6 || n === slides.length - 1) return { n, t: Math.min(slides[n].ms, t - o) }; o += slides[n].ms; } return { n: 0, t: 0 }; }
