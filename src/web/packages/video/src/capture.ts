// Capture : chaque piste a son fichier, toutes suivent la même horloge ; une pause retire le temps, elle ne laisse pas de trou.
import { AudioOut, Store, videoConfig, VideoOut, type Sink } from './codec';
import type { Source, SourceKind } from './types';
declare class MediaStreamTrackProcessor<T> { constructor(o: { track: MediaStreamTrack; maxBufferSize?: number }); readable: ReadableStream<T> }
export interface Zone { x: number; y: number; w: number; h: number }

/** Horloge de la capture, sans les pauses. */
export class Clock { private t0 = 0; private off = 0; private stopped = 0; running = false; start() { this.t0 = performance.now(); this.off = 0; this.running = true; } pause() { if (this.running) { this.stopped = performance.now(); this.running = false; } } resume() { if (!this.running) { this.off += performance.now() - this.stopped; this.running = true; } } at(now = performance.now()) { return (this.running ? now : this.stopped) - this.t0 - this.off; } }

export class VideoTap {
  private last: VideoFrame | null = null; private out: VideoOut | null = null; private store!: Store; private lead = Infinity; private lastAt = 0; private beat = 0; private cv: OffscreenCanvas | null = null; private reader: ReadableStreamDefaultReader<VideoFrame>; private clock: Clock | null = null; w = 0; h = 0; dropped = 0; dead = false;
  constructor(readonly track: MediaStreamTrack, private zone: () => Zone | null = () => null) { this.reader = new MediaStreamTrackProcessor<VideoFrame>({ track, maxBufferSize: 3 }).readable.getReader(); void this.loop(); }
  private async loop() { for (;;) { const r = await this.reader.read().catch(() => ({ done: true, value: undefined })); if (r.done || !r.value) { this.dead = true; return; } const f = r.value, now = performance.now(); this.lead = Math.min(this.lead, now - f.timestamp / 1000); this.last?.close(); this.last = f; if (this.out && this.clock?.running) this.encode(this.clock.at(f.timestamp / 1000 + this.lead)); } }
  /** Dimensions paires de l'image enregistrée (zone choisie ou image entière). */
  size(): { w: number; h: number } | null { const z = this.zone(), f = this.last; return f ? { w: Math.max(16, (z?.w ?? f.displayWidth) & ~1), h: Math.max(16, (z?.h ?? f.displayHeight) & ~1) } : null; }
  private encode(t: number) { const o = this.out, f = this.last; if (!o || !f || t < 0) return; if (o.busy > 6) { this.dropped++; return; } if (o.add(this.shape(f), Math.max(0, t))) this.lastAt = performance.now(); }
  private shape(f: VideoFrame): VideoFrame { const z = this.zone(); if (!z && f.displayWidth === this.w && f.displayHeight === this.h) return f.clone(); this.cv ??= new OffscreenCanvas(this.w, this.h); const g = this.cv.getContext('2d', { alpha: false })!; if (z) g.drawImage(f, z.x, z.y, this.w, this.h, 0, 0, this.w, this.h); else { const k = Math.min(this.w / f.displayWidth, this.h / f.displayHeight), w = f.displayWidth * k, h = f.displayHeight * k; g.fillStyle = '#000'; g.fillRect(0, 0, this.w, this.h); g.drawImage(f, (this.w - w) / 2, (this.h - h) / 2, w, h); } return new VideoFrame(this.cv, { timestamp: f.timestamp }); }
  async prepare(sink: Sink) { for (let i = 0; i < 100 && !this.last; i++) await new Promise(r => setTimeout(r, 50)); const s = this.size(); if (!s) throw new Error('image'); this.w = s.w; this.h = s.h; const c = await videoConfig(s.w, s.h, { live: true }); if (!c) throw new Error('h264'); this.store = new Store(sink); this.out = new VideoOut(this.store, c); }
  /** Un écran immobile n'envoie pas d'image : la dernière est répétée chaque seconde. */
  start(clock: Clock) { this.clock = clock; this.encode(0); this.beat = window.setInterval(() => { if (clock.running && performance.now() - this.lastAt > 900) this.encode(clock.at()); this.store.flush(); }, 1000); }
  get error() { return this.out?.error ?? this.store?.error ?? null; }
  async stop(ms: number): Promise<Source> { window.clearInterval(this.beat); const o = this.out!; this.out = null; await o.end(ms); return { ref: await this.store.done([o.track]), ms: o.track.endMs, off: 0, w: this.w, h: this.h }; }
  close() { window.clearInterval(this.beat); void this.reader.cancel().catch(() => undefined); this.last?.close(); this.last = null; this.track.stop(); }
}
/** Instant de captation d'un paquet de son, dans le temps de la page. L'horodatage de la source avance régulièrement ; le plus petit retard constaté donne le décalage entre les deux horloges. */
export class Placer {
  private lead = Infinity; private last = -Infinity;
  /** `stamp` : horodatage du début du paquet ; `now` : heure de lecture ; `ms` : durée du paquet. */
  at(stamp: number, now: number, ms: number): number { if (stamp < this.last - 1000 || stamp > this.last + 5000) this.lead = Infinity; this.last = stamp; this.lead = Math.min(this.lead, now - ms - stamp); return stamp + this.lead; }
}
export class AudioTap {
  level = 0; muted = false; private out: AudioOut | null = null; private store!: Store; private beat = 0; private reader: ReadableStreamDefaultReader<AudioData>; private clock: Clock | null = null; private rate = 0; private ch = 1; private place = new Placer(); dead = false; /** le son est arrivé au moins une fois (un micro coupé par Windows n'envoie que des zéros) */ heard = false;
  constructor(readonly track: MediaStreamTrack, private stereo = false) { this.reader = new MediaStreamTrackProcessor<AudioData>({ track }).readable.getReader(); void this.loop(); }
  private async loop() {
    for (;;) { const r = await this.reader.read().catch(() => ({ done: true, value: undefined })); if (r.done || !r.value) { this.dead = true; return; } const d = r.value, n = d.numberOfFrames, C = d.numberOfChannels, planes: Float32Array[] = []; for (let c = 0; c < C; c++) { const p = new Float32Array(n); d.copyTo(p, { planeIndex: c, format: 'f32-planar' }); planes.push(p); } this.rate = d.sampleRate; const born = this.place.at(d.timestamp / 1000, performance.now(), (n * 1000) / d.sampleRate); d.close();
      let pk = 0; for (const p of planes) for (let i = 0; i < n; i += 4) pk = Math.max(pk, Math.abs(p[i])); this.level = Math.max(pk, this.level * 0.85); if (pk > 5e-4) this.heard = true; if (!this.out || !this.clock?.running) continue;
      // Le compte d'échantillons suit l'instant où le son a été capté, pas celui où la page le lit : un retard de la page ne troue plus la voix.
      const want = Math.round((this.clock.at(born) * this.rate) / 1000), gap = want - this.out.count; if (gap > this.rate * 0.06) this.quiet(gap); else if (gap < -this.rate * 0.2) continue;
      const mix = this.stereo ? [planes[0], planes[1] ?? planes[0]] : [C > 1 ? planes[0].map((v, i) => (v + planes[1][i]) / 2) : planes[0]]; this.out.add(this.muted ? mix.map(p => p.fill(0)) : mix); }
  }
  private quiet(n: number) { for (let k = n; k > 0; k -= 4800) this.out!.add(Array.from({ length: this.ch }, () => new Float32Array(Math.min(4800, k)))); }
  async prepare(sink: Sink) { for (let i = 0; i < 20 && !this.rate; i++) await new Promise(r => setTimeout(r, 50)); this.rate ||= 48000; this.ch = this.stereo ? 2 : 1; this.store = new Store(sink, 300_000); const o = new AudioOut(this.store); if (!(await o.open(this.rate, this.ch))) throw new Error('aac'); this.out = o; }
  start(clock: Clock) { this.clock = clock; this.beat = window.setInterval(() => this.store.flush(), 1000); }
  get error() { return this.out?.error ?? this.store?.error ?? null; }
  async stop(ms: number): Promise<Source> { window.clearInterval(this.beat); const o = this.out!, miss = Math.round((ms * this.rate) / 1000) - o.count; if (miss > 0) this.quiet(miss); this.out = null; await o.end(); return { ref: await this.store.done([o.track]), ms, off: 0 }; }
  close() { window.clearInterval(this.beat); void this.reader.cancel().catch(() => undefined); this.track.stop(); }
}
export class Session {
  readonly clock = new Clock(); constructor(readonly taps: Partial<Record<SourceKind, VideoTap | AudioTap>>) {}
  private get list() { return Object.entries(this.taps) as [SourceKind, VideoTap | AudioTap][]; }
  async prepare(sink: (k: SourceKind) => Sink) { await Promise.all(this.list.map(([k, t]) => t.prepare(sink(k)))); }
  start() { this.clock.start(); for (const [, t] of this.list) t.start(this.clock); }
  get error() { for (const [, t] of this.list) if (t.error) return t.error; return null; }
  /** Une piste qui ne peut pas être refermée ne fait pas perdre les autres : son nom est rendu dans `bad`. */
  async stop(): Promise<{ ms: number; src: Partial<Record<SourceKind, Source>>; bad: Partial<Record<SourceKind, unknown>> }> { const bad: Partial<Record<SourceKind, unknown>> = {}; this.clock.pause(); const ms = Math.round(this.clock.at()), src: Partial<Record<SourceKind, Source>> = {}; for (const [k, t] of this.list) { try { src[k] = await t.stop(ms); } catch (e) { bad[k] = e; } t.close(); } return { ms, src, bad }; }
  close() { for (const [, t] of this.list) t.close(); }
}
