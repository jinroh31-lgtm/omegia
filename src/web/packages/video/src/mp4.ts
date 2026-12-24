// Fichiers MP4 (ISO-BMFF) écrits et lus ici : images H.264, son AAC ou Opus, index complet placé en tête (lecture immédiate, déplacement précis).
// Les données sont écrites au fil de la capture dans un fichier brut ; l'en-tête, calculé à la fin, vient devant.
export interface VSample { /** position dans le fichier brut */ o: number; n: number; /** instant, en ms */ t: number; key: boolean }
export interface VideoTrack { kind: 'video'; w: number; h: number; /** AVCDecoderConfigurationRecord */ desc: Uint8Array; s: VSample[]; endMs: number }
export interface AudioTrack { kind: 'audio'; codec: 'aac' | 'opus'; rate: number; ch: number; desc: Uint8Array; s: { o: number; n: number }[]; /** échantillons par trame */ per: number; /** durée utile, en échantillons */ samples: number; priming: number; /** retard du son sur l'image, en ms */ off?: number }
export type Track = VideoTrack | AudioTrack;

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], u16 = (n: number) => [(n >> 8) & 255, n & 255], u64 = (n: number) => [...u32(Math.floor(n / 2 ** 32)), ...u32(n % 2 ** 32)], str = (s: string) => [...s].map(c => c.charCodeAt(0)), zero = (n: number) => new Array<number>(n).fill(0);
type B = number[];
const join = (c: B[]): B => { let n = 0; for (const x of c) n += x.length; const o = new Array<number>(n); let p = 0; for (const x of c) for (let i = 0; i < x.length; i++) o[p++] = x[i]; return o; };
const box = (t: string, ...c: B[]): B => join([u32(c.reduce((a, x) => a + x.length, 8)), str(t), ...c]), full = (t: string, v: number, f: number, ...c: B[]) => box(t, [v, ...u32(f).slice(1)], ...c);
const tag = (t: number, ...c: B[]): B => { const b = join(c); return [t, 0x80, 0x80, 0x80, b.length, ...b]; };
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32), MOVIE = 90000;

function samples(t: Track, base: number): B {
  // tronçons : échantillons qui se suivent dans le fichier
  const chunks: { o: number; c: number }[] = []; let end = -1; for (const s of t.s) { const l = chunks[chunks.length - 1]; if (l && s.o === end && l.c < 60) l.c++; else chunks.push({ o: s.o, c: 1 }); end = s.o + s.n; }
  const stsc: B = []; let runs = 0, prev = -1; chunks.forEach((c, i) => { if (c.c !== prev) { stsc.push(...u32(i + 1), ...u32(c.c), ...u32(1)); prev = c.c; runs++; } }); const wide = base + end > 0xfffffff0, co: B[] = chunks.map(c => (wide ? u64 : u32)(base + c.o));
  const stts: B = []; let n = 0; if (t.kind === 'audio') { stts.push(...u32(t.s.length), ...u32(t.per)); n = 1; } else { const at = t.s.map((s, i) => Math.round((i ? s.t : 0) * 90)); at.push(Math.max(Math.round(t.endMs * 90), (at[at.length - 1] ?? 0) + 1)); let c = 0, d = -1; for (let i = 0; i < t.s.length; i++) { const x = Math.max(1, at[i + 1] - at[i]); if (x === d) c++; else { if (c) { stts.push(...u32(c), ...u32(d)); n++; } c = 1; d = x; } } if (c) { stts.push(...u32(c), ...u32(d)); n++; } }
  const keys = t.kind === 'video' ? t.s.flatMap((s, i) => (s.key ? [i + 1] : [])) : [];
  return box('stbl', full('stsd', 0, 0, u32(1), entry(t)), full('stts', 0, 0, u32(n), stts), ...(t.kind === 'video' && keys.length < t.s.length ? [full('stss', 0, 0, u32(keys.length), join(keys.map(u32)))] : []), full('stsc', 0, 0, u32(runs), stsc), full('stsz', 0, 0, u32(0), u32(t.s.length), join(t.s.map(s => u32(s.n)))), full(wide ? 'co64' : 'stco', 0, 0, u32(co.length), join(co)));
}
function entry(t: Track): B {
  if (t.kind === 'video') return box('avc1', zero(6), u16(1), zero(16), u16(t.w), u16(t.h), u32(0x480000), u32(0x480000), u32(0), u16(1), zero(32), u16(24), [255, 255], box('avcC', [...t.desc]), box('colr', str('nclx'), u16(1), u16(1), u16(1), [0]), box('pasp', u32(1), u32(1)));
  const head = [...zero(6), ...u16(1), ...zero(8), ...u16(t.ch), ...u16(16), ...u32(0), ...u16(t.rate), ...u16(0)]; if (t.codec === 'opus') return box('Opus', head, box('dOps', [0, t.ch], u16(t.priming), u32(t.rate), [0, 0, 0]));
  return box('mp4a', head, full('esds', 0, 0, tag(3, u16(1), [0], tag(4, [0x40, 0x15, 0, 0, 0], u32(192000), u32(192000), tag(5, [...t.desc])), tag(6, [2]))));
}
function trak(t: Track, id: number, base: number): B {
  const scale = t.kind === 'video' ? 90000 : t.rate, media = t.kind === 'video' ? Math.max(Math.round(t.endMs * 90), t.s.length) : t.s.length * t.per, use = t.kind === 'video' ? media : Math.min(t.samples, media - t.priming), dur = Math.round((use * MOVIE) / scale), late = t.kind === 'audio' && t.off ? Math.round(Math.max(0, t.off) * 90) : 0;
  const edits = [...(late ? [[...u32(late), ...u32(0xffffffff), ...u32(0x10000)]] : []), [...u32(dur), ...u32(t.kind === 'audio' && t.codec === 'aac' ? t.priming : 0), /* Opus : l'amorce est déjà dans dOps */ ...u32(0x10000)]];
  return box('trak', full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(dur + late), zero(8), u16(0), u16(0), u16(t.kind === 'audio' ? 0x100 : 0), u16(0), MATRIX, u32(t.kind === 'video' ? t.w * 65536 : 0), u32(t.kind === 'video' ? t.h * 65536 : 0)), box('edts', full('elst', 0, 0, u32(edits.length), join(edits))),
    box('mdia', full('mdhd', 0, 0, u32(0), u32(0), u32(scale), u32(media), u16(0x55c4), u16(0)), full('hdlr', 0, 0, u32(0), str(t.kind === 'video' ? 'vide' : 'soun'), zero(12), str(t.kind === 'video' ? 'image\0' : 'son\0')), box('minf', t.kind === 'video' ? full('vmhd', 0, 1, zero(8)) : full('smhd', 0, 0, u32(0)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), samples(t, base))));
}
export const lengthMs = (t: Track) => (t.kind === 'video' ? t.endMs : (t.off ?? 0) + (Math.min(t.samples, t.s.length * t.per - t.priming) * 1000) / t.rate);
/** En-tête à placer devant le fichier brut de `size` octets. */
export function mp4Head(tracks: Track[], size: number): Uint8Array {
  const ftyp = box('ftyp', str('isom'), u32(0x200), str('isomiso2avc1mp41')), wide = size + 8 > 0xffffffff, mdat = wide ? [...u32(1), ...str('mdat'), ...u64(size + 16)] : [...u32(size + 8), ...str('mdat')], dur = Math.round(Math.max(0, ...tracks.map(lengthMs)) * 90);
  const moov = (base: number) => box('moov', full('mvhd', 0, 0, u32(0), u32(0), u32(MOVIE), u32(dur), u32(0x10000), u16(0x100), zero(10), MATRIX, zero(24), u32(tracks.length + 1)), ...tracks.map((t, i) => trak(t, i + 1, base)));
  let base = ftyp.length + moov(0).length + mdat.length, m = moov(base); if (ftyp.length + m.length + mdat.length !== base) { base = ftyp.length + m.length + mdat.length; m = moov(base); } return Uint8Array.from(join([ftyp, m, mdat]));
}

// ------------------------------------------------------------------ lecture
export interface Demuxed { codec: string; desc: Uint8Array; w: number; h: number; ms: number; s: VSample[] }
export type Read = (from: number, to: number) => Promise<Uint8Array>;
/** Piste vidéo H.264 d'un MP4 à index complet ; null si le fichier n'en a pas (ou est fragmenté). */
export async function demux(read: Read): Promise<Demuxed | null> {
  let p = 0, moov: DataView | null = null; for (let i = 0; i < 64 && !moov; i++) { const h = await read(p, p + 16); if (h.length < 8) return null; const v = new DataView(h.buffer, h.byteOffset, h.length); let n = v.getUint32(0); const t = String.fromCharCode(h[4], h[5], h[6], h[7]); if (n === 1) n = v.getUint32(8) * 2 ** 32 + v.getUint32(12); if (n < 8) return null; if (t === 'moov') { const b = await read(p + 8, p + n); moov = new DataView(b.buffer, b.byteOffset, b.length); } p += n; }
  if (!moov) return null; const V = moov; interface Bx { t: string; a: number; e: number } const kids = (a: number, e: number): Bx[] => { const o: Bx[] = []; for (let q = a; q + 8 <= e;) { const n = V.getUint32(q); if (n < 8) break; o.push({ t: String.fromCharCode(V.getUint8(q + 4), V.getUint8(q + 5), V.getUint8(q + 6), V.getUint8(q + 7)), a: q + 8, e: Math.min(e, q + n) }); q += n; } return o; }, find = (b: Bx, ...path: string[]): Bx | undefined => { let c: Bx | undefined = b; for (const t of path) c = c && kids(c.a, c.e).find(x => x.t === t); return c; };
  for (const k of kids(0, V.byteLength).filter(x => x.t === 'trak')) {
    const h = find(k, 'mdia', 'hdlr'); if (!h || V.getUint32(h.a + 8) !== 0x76696465) continue; const st = find(k, 'mdia', 'minf', 'stbl'), md = find(k, 'mdia', 'mdhd'); if (!st || !md) continue; const scale = V.getUint32(md.a + (V.getUint8(md.a) === 1 ? 20 : 12)), g = (t: string) => find(st, t), sd = kids(g('stsd')!.a + 8, g('stsd')!.e)[0]; if (sd.t !== 'avc1' && sd.t !== 'avc3') return null;
    const cc = kids(sd.a + 78, sd.e).find(x => x.t === 'avcC'), sz = g('stsz')!, co = g('stco') ?? g('co64')!, w8 = co.t === 'co64' ? 8 : 4, sc = g('stsc')!, ts = g('stts')!, ct = g('ctts'), ss = g('stss'); if (!cc) return null; const desc = new Uint8Array(V.buffer.slice(V.byteOffset + cc.a, V.byteOffset + cc.e)), N = V.getUint32(sz.a + 8), same = V.getUint32(sz.a + 4), s: VSample[] = [];
    const runs = (b: Bx) => Array.from({ length: V.getUint32(b.a + 4) }, (_, i) => [V.getUint32(b.a + 8 + i * 8), V.getInt32(b.a + 12 + i * 8)]), keys = ss ? new Set(Array.from({ length: V.getUint32(ss.a + 4) }, (_, i) => V.getUint32(ss.a + 8 + i * 4))) : null, times: number[] = []; let t = 0; for (const [c, d] of runs(ts)) for (let i = 0; i < c; i++) { times.push(t); t += d; } if (ct) { let i = 0; for (const [c, d] of runs(ct)) for (let j = 0; j < c; j++) times[i++] += d; }
    const cn = V.getUint32(co.a + 4), sn = V.getUint32(sc.a + 4); let r = 0, i = 0; for (let c = 0; c < cn && i < N; c++) { while (r + 1 < sn && V.getUint32(sc.a + 8 + (r + 1) * 12) <= c + 1) r++; let o = w8 === 8 ? V.getUint32(co.a + 8 + c * 8) * 2 ** 32 + V.getUint32(co.a + 12 + c * 8) : V.getUint32(co.a + 8 + c * 4); for (let j = 0; j < V.getUint32(sc.a + 12 + r * 12) && i < N; j++, i++) { const n = same || V.getUint32(sz.a + 12 + i * 4); s.push({ o, n, t: (times[i] * 1000) / scale, key: !keys || keys.has(i + 1) }); o += n; } }
    const hx = (n: number) => n.toString(16).padStart(2, '0'), first = Math.min(...s.slice(0, 8).map(x => x.t)); if (first) for (const x of s) x.t -= first; return { codec: `avc1.${hx(desc[1])}${hx(desc[2])}${hx(desc[3])}`, desc, w: V.getUint16(sd.a + 24), h: V.getUint16(sd.a + 26), ms: (t * 1000) / scale, s };
  }
  return null;
}
