// Fichier .m4a (ISO-BMFF) écrit ici : une piste AAC, index complet (déplacement précis, lecture dans tous les navigateurs).
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], u16 = (n: number) => [(n >> 8) & 255, n & 255], str = (s: string) => [...s].map(c => c.charCodeAt(0));
type B = number[];
const box = (t: string, ...c: B[]): B => { const n = c.reduce((a, x) => a + x.length, 8); return ([] as B).concat(u32(n), str(t), ...c); };
const full = (t: string, v: number, f: number, ...c: B[]) => box(t, [v, ...u32(f).slice(1)], ...c);
const tag = (t: number, ...c: B[]): B => { const b = ([] as B).concat(...c); return [t, 0x80, 0x80, 0x80, b.length, ...b]; };
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);

/** `frames` : trames AAC brutes (1024 échantillons) ; `asc` : AudioSpecificConfig ; `priming` : échantillons d'amorçage à ignorer ; `samples` : durée utile. */
export function m4a(frames: Uint8Array[], asc: Uint8Array, rate: number, channels: number, samples: number, priming = 0, bitrate = 64000): Uint8Array {
  const total = frames.length * 1024, use = Math.min(samples, total - priming), per = 32, chunks = Math.ceil(frames.length / per);
  const stbl = (off: number): B => { const co: number[] = []; let p = off; frames.forEach((f, i) => { if (i % per === 0) co.push(p); p += f.length; });
    const last = frames.length - (chunks - 1) * per, stsc: B = chunks > 1 && last !== per ? [...u32(2), ...u32(1), ...u32(per), ...u32(1), ...u32(chunks), ...u32(last), ...u32(1)] : [...u32(1), ...u32(1), ...u32(chunks > 1 ? per : last), ...u32(1)];
    const esds = full('esds', 0, 0, tag(3, u16(1), [0], tag(4, [0x40, 0x15, 0, 0, 0], u32(bitrate), u32(bitrate), tag(5, [...asc])), tag(6, [2])));
    const mp4a = box('mp4a', [0, 0, 0, 0, 0, 0], u16(1), u32(0), u32(0), u16(channels), u16(16), u32(0), u16(rate), u16(0), esds);
    return box('stbl', full('stsd', 0, 0, u32(1), mp4a), full('stts', 0, 0, u32(1), u32(frames.length), u32(1024)), full('stsc', 0, 0, stsc), full('stsz', 0, 0, u32(0), u32(frames.length), frames.flatMap(f => u32(f.length))), full('stco', 0, 0, u32(co.length), co.flatMap(u32))); };
  const moov = (off: number): B => box('moov', full('mvhd', 0, 0, u32(0), u32(0), u32(rate), u32(use), u32(0x10000), u16(0x100), Array(10).fill(0), MATRIX, Array(24).fill(0), u32(2)),
    box('trak', full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(use), Array(8).fill(0), u16(0), u16(0), u16(0x100), u16(0), MATRIX, u32(0), u32(0)),
      box('edts', full('elst', 0, 0, u32(1), u32(use), u32(priming), u32(0x10000))),
      box('mdia', full('mdhd', 0, 0, u32(0), u32(0), u32(rate), u32(total), u16(0x55c4), u16(0)), full('hdlr', 0, 0, u32(0), str('soun'), Array(12).fill(0), str('voix\0')),
        box('minf', full('smhd', 0, 0, u32(0)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl(off)))));
  const ftyp = box('ftyp', str('M4A '), u32(0x200), str('M4A isommp42')), size = frames.reduce((n, f) => n + f.length, 0), head = ftyp.length + moov(0).length, m = moov(head + 8), out = new Uint8Array(head + 8 + size);
  out.set(ftyp, 0); out.set(m, ftyp.length); out.set([...u32(size + 8), ...str('mdat')], head); let p = head + 8; for (const f of frames) { out.set(f, p); p += f.length; } return out;
}

interface EncChunk { byteLength: number; copyTo(b: Uint8Array): void }
interface Enc { new (i: { output(c: EncChunk, m?: { decoderConfig?: { description?: BufferSource } }): void; error(e: Error): void }): { configure(c: object): void; encode(d: { close(): void }): void; flush(): Promise<void>; close(): void }; isConfigSupported(c: object): Promise<{ supported?: boolean }> }
/** Voix en AAC par l'encodeur du système ; null s'il n'existe pas (l'appelant garde alors un WAV). */
export async function encodeAac(x: Float32Array, rate = 48000, bitrate = 80000): Promise<Uint8Array | null> {
  const G = globalThis as unknown as { AudioEncoder?: Enc; AudioData?: new (o: object) => { close(): void } }, cfg = { codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 1, bitrate, aac: { format: 'aac' } }; if (!G.AudioEncoder || !G.AudioData) return null;
  try {
    if (!(await G.AudioEncoder.isConfigSupported(cfg)).supported) return null; const frames: Uint8Array[] = []; let asc: Uint8Array | null = null, bad: Error | null = null;
    const enc = new G.AudioEncoder({ output: (c, m) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); frames.push(b); const d = m?.decoderConfig?.description; if (d && !asc) asc = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array((d as ArrayBufferView).buffer, (d as ArrayBufferView).byteOffset, d.byteLength); }, error: e => { bad = e; } });
    enc.configure(cfg); const S = 1024 * 32; for (let i = 0; i < x.length; i += S) { const p = x.slice(i, i + S), d = new G.AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: p.length, numberOfChannels: 1, timestamp: Math.round((i * 1e6) / rate), data: p }); enc.encode(d); d.close(); }
    await enc.flush(); enc.close(); if (bad || !asc || !frames.length) return null; return m4a(frames, asc, rate, 1, x.length, Math.max(0, frames.length * 1024 - x.length >= 1024 ? 1024 : 0), bitrate);
  } catch { return null; }
}
