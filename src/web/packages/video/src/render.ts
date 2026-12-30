// Export : la vidéo est recomposée image par image à partir des originaux, à cadence fixe, puis encodée en MP4.
import { AudioOut, Store, videoConfig, VideoOut, type Sink } from './codec';
import { demux, type Demuxed, type Read } from './mp4';
import { blend, edgeVeil, paint, paintHold, veil, type Pic } from './paint';
import { mixDown, weave, type Part } from './sound';
import { at, gainOf, lengthOf, liftOf, outCues, plan, shown, voiceLift, type VideoFile } from './types';

/** Images d'un fichier dans l'ordre du temps : décodage au plus juste, reprise à l'image clé après une coupe. */
export class Frames {
  private dec: VideoDecoder | null = null; private got: VideoFrame[] = []; private fed = 0; private wake: () => void = () => undefined; private buf: { a: number; b: Uint8Array } = { a: 0, b: new Uint8Array() }; private bad: Error | null = null;
  constructor(readonly d: Demuxed, private read: Read) {}
  static async open(read: Read) { const d = await demux(read); return d && new Frames(d, read); }
  private async bytes(o: number, n: number) { if (o < this.buf.a || o + n > this.buf.a + this.buf.b.length) this.buf = { a: o, b: await this.read(o, o + Math.max(n, 3_000_000)) }; return this.buf.b.subarray(o - this.buf.a, o - this.buf.a + n); }
  private restart(i: number) { this.close(); this.bad = null; this.fed = i; const d = (this.dec = new VideoDecoder({ output: f => { this.got.push(f); this.wake(); }, error: e => { this.bad ??= e; this.wake(); } })); d.configure({ codec: this.d.codec, description: this.d.desc, codedWidth: this.d.w, codedHeight: this.d.h, optimizeForLatency: true }); }
  private async feed() { const s = this.d.s[this.fed++], b = await this.bytes(s.o, s.n); this.dec!.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: Math.round(s.t * 1000), data: b })); }
  /** Image affichée à l'instant `ms` ; elle reste valable jusqu'à l'appel suivant. */
  async at(ms: number): Promise<VideoFrame | null> {
    const S = this.d.s; if (!S.length) return null; let i = 0, hi = S.length - 1; while (i < hi) { const m = (i + hi + 1) >> 1; if (S[m].t <= ms + 0.01) i = m; else hi = m - 1; } let key = i; while (key > 0 && !S[key].key) key--; const want = Math.round(S[i].t * 1000), have = () => this.got.find(f => Math.abs(f.timestamp - want) < 2);
    if (!this.dec || (this.got[0] && this.got[0].timestamp > want + 2) || (this.fed > i + 1 && !have() && !this.dec.decodeQueueSize) || key > this.fed) this.restart(key); let flushed = false;
    for (let guard = 0; !have() && guard < 4000; guard++) { if (this.bad) throw this.bad; if (this.fed <= i || (this.fed < S.length && this.fed < i + 12 && !this.dec!.decodeQueueSize)) { await this.feed(); this.trim(want); if (this.dec!.decodeQueueSize < 6) continue; } else if (!flushed && !this.dec!.decodeQueueSize) { flushed = true; void this.dec!.flush().then(() => this.wake(), () => this.wake()); } await new Promise<void>(r => { const t = setTimeout(r, 40); this.wake = () => { clearTimeout(t); r(); }; }); if (flushed && guard > 200) break; }
    this.trim(want); const f = have() ?? this.got[0] ?? null; if (flushed) this.fed = S.length + 1; return f;
  }
  private trim(want: number) { const keep: VideoFrame[] = []; for (const f of this.got.sort((a, b) => a.timestamp - b.timestamp)) if (f.timestamp < want - 2) f.close(); else keep.push(f); this.got = keep; }
  close() { for (const f of this.got) f.close(); this.got = []; if (this.dec && this.dec.state !== 'closed') this.dec.close(); this.dec = null; }
}

export interface RenderOptions { height?: number; fps?: number; quality?: number; signal?: AbortSignal; progress?: (p: number) => void }
export interface Media { read(ref: string): Read; sound(ref: string, rate: number): Promise<Float32Array[] | null>; image?(ref: string): Promise<Pic | null> }
/** Sources sonores d'une vidéo, prêtes à mélanger : l'export et l'écoute du montage passent par là, on entend donc ce qui sera produit. `soft` : une source illisible est laissée de côté. */
export async function soundOf(f: VideoFile, media: Pick<Media, 'sound'>, R: number, soft = false) {
  const parts: Part[] = [], get = async (ref: string, name = 'son') => { const d = await media.sound(ref, R); if (!d?.length && !soft) throw new Error(name); return d?.length ? d : null; }, lift = (s: 'mic' | 'sys', d: Float32Array[]) => (f.src[s]!.lift === undefined ? f.vol[s] * (s === 'sys' ? liftOf(d) : voiceLift(d, R)) : gainOf(f, s));
  if (f.patches.length && f.vol.mic > 0) { const d = f.src.mic ? await get(f.src.mic.ref) : null, l = []; for (const p of f.patches) { const x = await get(p.ref); if (x) l.push({ ...p, data: x }); } const off = f.src.mic?.off ?? 0; parts.push({ data: weave(d, off, l, R, f.ms), gain: d ? lift('mic', d) : f.vol.mic, off }); }
  for (const s of ['mic', 'sys'] as const) if (f.src[s] && !(s === 'mic' && f.patches.length) && f.vol[s] > 0) { const d = await get(f.src[s]!.ref); if (d) parts.push({ data: d, gain: lift(s, d), off: f.src[s]!.off }); }
  const holds = new Map<string, Float32Array[]>(), sounds = new Map<string, Float32Array[]>(); for (const h of f.holds) if (h.kind === 'clip' && h.ref && h.vol !== 0) { const d = await media.sound(h.ref, R); if (d?.length) holds.set(h.id, d); } for (const x of f.sounds) { const d = await get(x.ref, x.name); if (d) sounds.set(x.id, d); }
  return { parts, holds, sounds };
}
export async function render(file: VideoFile, media: Media, sink: Sink, o: RenderOptions = {}): Promise<{ ref: string; w: number; h: number; ms: number; frames: number }> {
  const f = shown(file), fps = o.fps ?? 30, k = o.height && o.height < f.h ? o.height / f.h : 1, w = Math.round(f.w * k) & ~1, h = Math.round(f.h * k) & ~1, P = plan(f), ms = lengthOf(P), N = Math.max(1, Math.round((ms * fps) / 1000)), stop = () => { if (o.signal?.aborted) throw new DOMException('abandon', 'AbortError'); };
  const cfg = await videoConfig(w, h, { live: false, q: o.quality ?? 1, fps }); if (!cfg) throw new Error('h264'); const store = new Store(sink, 4_000_000), v = new VideoOut(store, cfg), R = 48000, open = async (s: 'screen' | 'cam') => (f.src[s] ? Frames.open(media.read(f.src[s]!.ref)) : null), scr = await open('screen'), cam = f.cam.on || !f.src.screen ? await open('cam') : null; if (f.src.screen && !scr) throw new Error('source');
  const cv = new OffscreenCanvas(w, h), g = cv.getContext('2d', { alpha: false })!; g.imageSmoothingQuality = 'high'; const pic = (x: VideoFrame | null): Pic | null => x && { img: x, w: x.displayWidth, h: x.displayHeight };
  const pics = new Map<string, Pic>(), clips = new Map<string, Frames>();
  try {
    // son d'abord : une source illisible se voit tout de suite
    const { parts, holds, sounds } = await soundOf(f, media, R);
    for (const r of new Set([...f.notes, ...f.holds].filter(x => x.kind === 'image' && x.ref).map(x => x.ref!))) { const p = await media.image?.(r); if (!p) throw new Error(r); pics.set(r, p); } for (const h of f.holds) if (h.kind === 'clip' && h.ref && !clips.has(h.ref)) { const c = await Frames.open(media.read(h.ref)); if (!c) throw new Error(h.name ?? h.ref); clips.set(h.ref, c); }
    let a: AudioOut | null = null, mix: Float32Array[] = [], fed = 0; if (parts.length || holds.size || sounds.size) { a = new AudioOut(store); if (!(await a.open(R, 2, 160000))) throw new Error('aac'); mix = mixDown(f, parts, R, { holds, sounds }); }
    const cues = f.burn ? outCues(f) : [], images = (r: string) => pics.get(r) ?? null; let seg = -1, prev: OffscreenCanvas | null = null;
    for (let i = 0; i < N; i++) {
      stop(); const t = (i * 1000) / fps, p = at(P, t)!, H = p.seg.hold; if (p.i !== seg) { if (p.seg.tr && i) { prev ??= new OffscreenCanvas(w, h); prev.getContext('2d')!.drawImage(cv, 0, 0); } seg = p.i; }
      g.setTransform(w / f.w, 0, 0, h / f.h, 0, 0); const cue = cues.find(c => t >= c.start - 0.5 && t < c.end)?.text;
      if (H && H.kind !== 'freeze') { paintHold(g, f, H, H.kind === 'clip' ? pic(await clips.get(H.ref!)!.at((H.from ?? 0) + p.into)) : H.ref ? images(H.ref) : null, cue); }
      else { const s = Math.min(p.s, f.ms - 1), A = scr && (await scr.at(s - f.src.screen!.off)), B = cam && (await cam.at(s - f.src.cam!.off)); paint(g, f, s, { screen: pic(A), cam: pic(B) }, { images, cue }); }
      if (p.seg.tr && prev && p.into < p.seg.tr.ms) blend(g, prev, p.seg.tr.kind, p.into / p.seg.tr.ms); veil(g, '#000000', edgeVeil(f, t, ms));
      v.add(new VideoFrame(cv, { timestamp: 0, duration: Math.round(1e6 / fps) }), t); if (v.error) throw v.error; if (store.error) throw store.error; await v.wait();
      if (a) { const to = Math.min(mix[0].length, Math.round(((i + 1) * R) / fps)); if (to - fed >= 9600 || i === N - 1) { const end = i === N - 1 ? mix[0].length : to; a.add(mix.map(c => c.slice(fed, end))); fed = end; } } if (i % 10 === 0) { o.progress?.(i / N); await new Promise(r => setTimeout(r, 0)); } }
    await v.end((N * 1000) / fps); await a?.end(); o.progress?.(1); return { ref: await store.done([v.track, ...(a ? [a.track] : [])]), w, h, ms: (N * 1000) / fps, frames: N };
  } finally { scr?.close(); cam?.close(); for (const c of clips.values()) c.close(); }
}
