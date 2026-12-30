// Export du montage : recomposé image par image à partir des originaux, à cadence fixe, puis encodé en MP4.
import { AudioOut, Store, videoConfig, VideoOut, type Sink } from './codec';
import { Mixer } from './mixer';
import { activeAt, frameAt, paintScene } from './scene';
import { assetOf, endOf, totalOf, type Montage } from './montage';
import type { Pic } from './paint';
import { Frames, type Media, type RenderOptions } from './render';
import type { Range } from './types';
export async function produce(m: Montage, media: Media, sink: Sink, o: RenderOptions & { range?: Range; cues?: boolean } = {}): Promise<{ ref: string; w: number; h: number; ms: number; frames: number }> {
  const fps = o.fps ?? m.fps, k = o.height && o.height < m.h ? o.height / m.h : 1, w = Math.round(m.w * k) & ~1, h = Math.round(m.h * k) & ~1, a0 = o.range?.[0] ?? 0, ms = (o.range?.[1] ?? totalOf(m)) - a0, N = Math.max(1, Math.round((ms * fps) / 1000)), R = 48000, stop = () => { if (o.signal?.aborted) throw new DOMException('abandon', 'AbortError'); };
  const cfg = await videoConfig(w, h, { live: false, q: o.quality ?? 1, fps }); if (!cfg) throw new Error('h264'); const store = new Store(sink, 4_000_000), v = new VideoOut(store, cfg), cv = new OffscreenCanvas(w, h), g = cv.getContext('2d', { alpha: false })!; g.imageSmoothingQuality = 'high'; const pics = new Map<string, Pic>(), open = new Map<string, Frames>();
  try {
    // son d'abord : une source illisible se voit tout de suite
    const raw = new Map<string, Promise<Float32Array[] | null>>(), mix = await new Mixer(m, (ref, r) => { let p = raw.get(ref); if (!p) raw.set(ref, (p = media.sound(ref, r))); return p; }, R).open(() => !!o.signal?.aborted); stop(); if (mix.missing.length) throw new Error(mix.missing.join(', ')); let a: AudioOut | null = null; if (!mix.empty) { a = new AudioOut(store); if (!(await a.open(R, 2, 160000))) throw new Error('aac'); }
    const off = new Set(m.tracks.filter(t => t.off).map(t => t.id)); for (const x of m.assets.filter(x => x.kind === 'image' && m.clips.some(c => c.asset === x.id && !off.has(c.tr)))) { const p = await media.image?.(x.ref); if (!p) throw new Error(x.name); pics.set(x.id, p); }
    const bed = Math.round((a0 * R) / 1000), S = Math.round((ms * R) / 1000); let fed = 0;
    for (let i = 0; i < N; i++) {
      stop(); const t = a0 + (i * 1000) / fps, got = new Map<string, Pic | null>(); for (const { c, prev } of activeAt(m, t)) for (const x of prev ? [prev, c] : [c]) { const s = assetOf(m, x); if (!s || got.has(x.id)) continue; if (s.kind === 'image') { got.set(x.id, pics.get(s.id) ?? null); continue; } let F = open.get(x.id); if (!F) { const n = await Frames.open(media.read(s.ref)); if (!n) throw new Error(s.name); F = n; open.set(x.id, F); } const q = await F.at(frameAt(m, x, t)); got.set(x.id, q && { img: q, w: q.displayWidth, h: q.displayHeight }); }
      for (const [id, F] of open) if (!got.has(id)) { const c = m.clips.find(x => x.id === id); if (!c || endOf(c) + 1500 < t) { F.close(); open.delete(id); } } g.setTransform(w / m.w, 0, 0, h / m.h, 0, 0); paintScene(g, m, t, c => got.get(c.id) ?? null, { cues: o.cues ?? m.burn });
      v.add(new VideoFrame(cv, { timestamp: 0, duration: Math.round(1e6 / fps) }), t - a0); if (v.error) throw v.error; if (store.error) throw store.error; await v.wait();
      if (a) { const to = i === N - 1 ? S : Math.min(S, Math.round(((i + 1) * R) / fps)); if (to - fed >= 9600 || (i === N - 1 && to > fed)) { a.add(mix.chunk(bed + fed, to - fed)); fed = to; } } if (i % 10 === 0) { o.progress?.(i / N); await new Promise(r => setTimeout(r, 0)); }
    }
    await v.end((N * 1000) / fps); await a?.end(); o.progress?.(1); return { ref: await store.done([v.track, ...(a ? [a.track] : [])]), w, h, ms: (N * 1000) / fps, frames: N };
  } finally { for (const F of open.values()) F.close(); }
}
