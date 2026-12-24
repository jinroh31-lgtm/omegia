// Encodeurs du navigateur (ceux de Windows, matériels si possible) reliés à l'écriture MP4.
import { mp4Head, type AudioTrack, type VideoTrack } from './mp4';
/** Destination d'un fichier brut : morceaux, puis en-tête. `log` : lignes d'index, pour retrouver une capture interrompue. */
export interface Sink { write(data: Uint8Array, log: string): Promise<void>; finish(head: Uint8Array): Promise<string> }
const bytes = (d: BufferSource) => (d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength))), hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join(''), unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], x => parseInt(x, 16));

/** Écrit dans l'ordre, par paquets : jamais deux écritures en même temps. */
export class Store {
  size = 0; error: Error | null = null; private parts: Uint8Array[] = []; private log: string[] = []; private held = 0; private chain: Promise<void> = Promise.resolve();
  constructor(private sink: Sink, private step = 1_500_000) {}
  put(b: Uint8Array, line: string): number { const o = this.size; this.parts.push(b); this.log.push(line); this.size += b.length; this.held += b.length; if (this.held >= this.step) this.flush(); return o; }
  note(line: string) { this.log.push(line); }
  flush() { if (!this.parts.length && !this.log.length) return; const b = new Uint8Array(this.held); let p = 0; for (const x of this.parts) { b.set(x, p); p += x.length; } const l = this.log.join('\n') + '\n'; this.parts = []; this.log = []; this.held = 0; this.chain = this.chain.then(() => this.sink.write(b, l)).catch((e: Error) => { this.error ??= e; }); }
  async done(tracks: (VideoTrack | AudioTrack)[]): Promise<string> { this.flush(); await this.chain; if (this.error) throw this.error; return this.sink.finish(mp4Head(tracks, this.size)); }
  settle() { return this.chain; }
}
export const rateFor = (w: number, h: number, q = 1) => Math.round(Math.max(1e6, Math.min(24e6, w * h * 30 * 0.075 * q)));
const level = (w: number, h: number) => (w * h > 3840 * 2160 ? '3c' : w * h > 2048 * 1152 ? '33' : w * h > 1280 * 720 ? '2a' : '1f');
export async function videoConfig(w: number, h: number, o: { live: boolean; q?: number; fps?: number }): Promise<VideoEncoderConfig | null> {
  const base = { width: w, height: h, bitrate: rateFor(w, h, o.q), framerate: o.fps ?? 30, latencyMode: o.live ? 'realtime' : 'quality', avc: { format: 'avc' } } as const;
  for (const hw of ['no-preference', 'prefer-software'] as const) for (const p of ['6400', '4d00', '42e0']) { const c: VideoEncoderConfig = { ...base, codec: `avc1.${p}${level(w, h)}`, hardwareAcceleration: hw }; try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch { /* suivant */ } } return null;
}
export class VideoOut {
  readonly track: VideoTrack; private enc: VideoEncoder; private lastKey = -1e9; private last = -1; private times: number[] = []; error: Error | null = null; frames = 0;
  constructor(readonly store: Store, cfg: VideoEncoderConfig, private every = 2000) {
    this.track = { kind: 'video', w: cfg.width, h: cfg.height, desc: new Uint8Array(), s: [], endMs: 0 };
    this.enc = new VideoEncoder({ error: e => { this.error ??= e; }, output: (c, m) => { const d = m?.decoderConfig?.description; if (d && !this.track.desc.length) { this.track.desc = bytes(d as BufferSource); store.note(`v ${cfg.width} ${cfg.height} ${hex(this.track.desc)}`); } const b = new Uint8Array(c.byteLength); c.copyTo(b); const t = c.timestamp / 1000, key = c.type === 'key', o = store.put(b, `f ${b.length} ${Math.round(t * 1000) / 1000} ${key ? 1 : 0}`); this.track.s.push({ o, n: b.length, t, key }); } }); this.enc.configure(cfg);
  }
  get busy() { return this.enc.encodeQueueSize; }
  /** Image à l'instant `t` (ms) ; ignorée si elle ne suit pas la précédente. L'image est fermée. */
  add(frame: VideoFrame, t: number): boolean { if (t <= this.last || this.enc.state !== 'configured') { frame.close(); return false; } const k = t - this.lastKey >= this.every, f = new VideoFrame(frame, { timestamp: Math.round(t * 1000) }); frame.close(); this.enc.encode(f, { keyFrame: k }); f.close(); if (k) this.lastKey = t; this.last = t; this.frames++; return true; }
  wait() { return new Promise<void>(r => { if (this.enc.encodeQueueSize < 8 || this.error) r(); else this.enc.addEventListener('dequeue', () => r(), { once: true }); }); }
  async end(ms: number) { if (this.enc.state === 'configured') { await this.enc.flush(); this.enc.close(); } if (this.error) throw this.error; this.track.endMs = Math.max(ms, this.last + 1); this.store.note(`e ${this.track.endMs}`); }
}
export class AudioOut {
  track!: AudioTrack; private enc!: AudioEncoder; count = 0; error: Error | null = null;
  constructor(readonly store: Store) {}
  async open(rate: number, ch: number, bitrate = 128000): Promise<boolean> {
    for (const codec of ['mp4a.40.2', 'opus']) { const c: AudioEncoderConfig = { codec, sampleRate: rate, numberOfChannels: ch, bitrate }; try { if (!(await AudioEncoder.isConfigSupported(c)).supported) continue; } catch { continue; }
      const aac = codec !== 'opus'; this.track = { kind: 'audio', codec: aac ? 'aac' : 'opus', rate, ch, desc: new Uint8Array(), s: [], per: aac ? 1024 : Math.round(rate / 50), samples: 0, /* mesuré sur Windows : l'encodeur AAC ne met pas d'amorce */ priming: aac ? 0 : 312 };
      this.enc = new AudioEncoder({ error: e => { this.error ??= e; }, output: (k, m) => { const d = m?.decoderConfig?.description; if (d && !this.track.desc.length) { this.track.desc = bytes(d as BufferSource); if (!aac && this.track.desc.length > 11) this.track.priming = this.track.desc[10] | (this.track.desc[11] << 8); } if (!this.track.s.length) this.store.note(`a ${this.track.codec} ${rate} ${ch} ${this.track.per} ${this.track.priming} ${hex(this.track.desc)}`); const b = new Uint8Array(k.byteLength); k.copyTo(b); this.track.s.push({ o: this.store.put(b, `s ${b.length}`), n: b.length }); } }); this.enc.configure(c); return true; } return false;
  }
  /** Échantillons par voie. */
  add(ch: Float32Array[]) { const n = ch[0].length; if (!n || this.enc.state !== 'configured') return; const d = new Float32Array(n * ch.length); ch.forEach((c, i) => d.set(c, i * n)); const a = new AudioData({ format: 'f32-planar', sampleRate: this.track.rate, numberOfFrames: n, numberOfChannels: ch.length, timestamp: Math.round((this.count * 1e6) / this.track.rate), data: d }); this.enc.encode(a); a.close(); this.count += n; }
  async end() { const n = this.count; if (this.enc.state === 'configured') { this.add(Array.from({ length: this.track.ch }, () => new Float32Array(this.track.per * 2))); /* la dernière trame entamée sort aussi */ await this.enc.flush(); this.enc.close(); } if (this.error) throw this.error; this.track.samples = n; }
}
/** Pistes d'une capture interrompue, d'après son journal d'index ; `size` : octets réellement écrits. */
export function recover(log: string, size: number): VideoTrack | AudioTrack | null {
  let v: VideoTrack | null = null, a: AudioTrack | null = null, o = 0; for (const l of log.split('\n')) { const p = l.split(' '); if (p[0] === 'v' && p.length === 4) v = { kind: 'video', w: +p[1], h: +p[2], desc: unhex(p[3]), s: [], endMs: 0 }; else if (p[0] === 'a' && p.length >= 6) a = { kind: 'audio', codec: p[1] as 'aac', rate: +p[2], ch: +p[3], per: +p[4], priming: +p[5], desc: unhex(p[6] ?? ''), s: [], samples: 0 }; else if (p[0] === 'f' && v && p.length === 4) { const n = +p[1]; if (o + n > size) break; v.s.push({ o, n, t: +p[2], key: p[3] === '1' }); o += n; } else if (p[0] === 's' && a) { const n = +p[1]; if (o + n > size) break; a.s.push({ o, n }); o += n; } }
  if (v?.s.length && v.desc.length) { v.endMs = v.s[v.s.length - 1].t + 33; return v; } if (a?.s.length) { a.samples = a.s.length * a.per - a.priming; return a; } return null;
}
