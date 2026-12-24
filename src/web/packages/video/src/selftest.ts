// Autodiagnostic : encodeurs, écriture, relecture, recomposition et calage du son, avec une image et un son fabriqués. Rien n'est capté.
import { AudioOut, Store, videoConfig, VideoOut, type Sink } from './codec';
import { demux } from './mp4';
import { render } from './render';
import { emptyVideo } from './types';
const memory = () => { const p: Uint8Array[] = []; let all = new Uint8Array(); const sink: Sink = { write: async d => { p.push(d); }, finish: async h => { all = new Uint8Array(p.reduce((a, x) => a + x.length, h.length)); let o = 0; for (const x of [h, ...p]) { all.set(x, o); o += x.length; } return ''; } }; return { sink, get: () => all }; };
export async function selftest(): Promise<{ report: Record<string, unknown>; file: Uint8Array | null }> {
  const r: Record<string, unknown> = {}; try {
    const c = await videoConfig(1280, 720, { live: true }), big = await videoConfig(3840, 2160, { live: true }); r.video = c && c.codec; r.video4k = big && big.codec; if (!c) throw new Error('h264');
    const m = memory(), st = new Store(m.sink), v = new VideoOut(st, c), cv = new OffscreenCanvas(1280, 720), g = cv.getContext('2d')!; let t0 = performance.now(); for (let i = 0; i < 75; i++) { const y = 20 + i * 2; g.fillStyle = `rgb(${y},${y},${y})`; g.fillRect(0, 0, 1280, 720); v.add(new VideoFrame(cv, { timestamp: 0 }), i * 40); await v.wait(); } await v.end(3000); await st.done([v.track]); r.encodeMs = Math.round(performance.now() - t0); r.keys = v.track.s.filter(s => s.key).length; r.ordered = v.track.s.every((s, i, a) => !i || s.t > a[i - 1].t);
    const ma = memory(), sa = new Store(ma.sink), a = new AudioOut(sa); if (!(await a.open(48000, 1))) throw new Error('aac'); r.audio = a.track.codec; const x = new Float32Array(144000); for (let i = 48000; i < 48480; i++) x[i] = Math.sin(i / 7) * 0.8; for (let i = 0; i < x.length; i += 4800) a.add([x.slice(i, i + 4800)]); await a.end(); await sa.done([a.track]); r.frames = (await demux(async (p, q) => m.get().slice(p, q)))?.s.length;
    const f = emptyVideo('t', 't'); f.w = 1280; f.h = 720; f.ms = 3000; f.src = { screen: { ref: 'v', ms: 3000, off: 0 }, mic: { ref: 'a', ms: 3000, off: 0 } }; f.cuts = [[400, 800]]; const o = memory(), beep = async (b: Uint8Array) => { const d = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(b.slice().buffer), q = d.getChannelData(0); let k = 0; while (k < q.length && Math.abs(q[k]) < 0.2) k++; return { q, at: k / 48, ms: d.duration * 1000 }; };
    t0 = performance.now(); const first = await beep(ma.get()); r.beepAt = Math.round(first.at * 10) / 10; const done = await render(f, { read: () => async (p, q) => m.get().slice(p, q), sound: async () => [first.q] }, o.sink); r.rendered = done.frames; r.renderMs = Math.round(performance.now() - t0); r.beepAfterCut = Math.round((await beep(o.get())).at * 10) / 10; return { report: r, file: o.get() };
  } catch (e) { r.error = String((e as Error).message || e); return { report: r, file: null }; }
}
