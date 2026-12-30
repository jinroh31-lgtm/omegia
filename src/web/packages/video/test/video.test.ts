import { execFileSync } from 'node:child_process'; import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pieceAt, Placer, voiceLift, addCut, courseAt, CourseMix, demux, emptyVideo, gainOf, inkOn, kept, liftOf, mixDown, mp4Head, normalize, notesOf, guard, outCues, outMs, plan, setCrop, shown, weave, recover, restore, setSpeed, skip, toOut, toSrc, toVtt, viewAt, type AudioTrack, type VideoTrack } from '../src';
const cam = readFileSync(resolve(__dirname, '../../../fixtures/video/screen.mp4')), read = (b: Uint8Array) => async (a: number, e: number) => new Uint8Array(b.slice(a, e)), dir = mkdtempSync(join(tmpdir(), 'mp4-'));
const probe = (f: string, ...a: string[]) => execFileSync('ffprobe', ['-v', 'error', ...a, '-of', 'json', f], { encoding: 'utf8' });
describe('MP4', () => {
  it('F-118 : relu puis réécrit, conforme pour un outil indépendant ; journal d’une capture interrompue', async () => {
    const d = (await demux(read(cam)))!; expect([d.w, d.h, d.s.length, Math.round(d.ms)]).toEqual([640, 360, 200, 8000]); expect(d.codec).toMatch(/^avc1\.[0-9a-f]{6}$/); expect(d.s.filter(s => s.key).length).toBe(4);
    // même contenu, une image doublée en durée au milieu, dernière image prolongée
    const raw: Buffer[] = []; let o = 0; const s = d.s.map((x, i) => { raw.push(cam.subarray(x.o, x.o + x.n)); const r = { o, n: x.n, t: x.t + (i > 74 ? 40 : 0), key: x.key }; o += x.n; return r; }), v: VideoTrack = { kind: 'video', w: 640, h: 360, desc: d.desc, s, endMs: 8500 }, f = join(dir, 'a.mp4'); writeFileSync(f, Buffer.concat([mp4Head([v], o), ...raw]));
    const j = JSON.parse(probe(f, '-count_frames', '-show_streams', '-show_format')); expect([j.streams[0].codec_name, j.streams[0].nb_read_frames, +j.format.duration]).toEqual(["h264", "200", 8.5]); const p = JSON.parse(probe(f, '-show_entries', 'frame=pts_time')).frames.map((x: { pts_time: string }) => +x.pts_time * 1000); expect(Math.abs(p[80] - s[80].t)).toBeLessThan(1); expect(Math.abs(p[199] - s[199].t)).toBeLessThan(1);
    const again = (await demux(read(readFileSync(f))))!; expect(again.s.length).toBe(200); expect(Math.abs(again.s[100].t - s[100].t)).toBeLessThan(0.1);
    const log = [`v 640 360 ${Buffer.from(d.desc).toString('hex')}`, ...s.map(x => `f ${x.n} ${x.t} ${x.key ? 1 : 0}`)].join('\n'), cut = recover(log, s[100].o + 3) as VideoTrack; expect(cut.s.length).toBe(100); const g = join(dir, 'b.mp4'); writeFileSync(g, Buffer.concat([mp4Head([cut], s[100].o), Buffer.concat(raw).subarray(0, s[100].o)])); expect(JSON.parse(probe(g, '-count_frames', '-show_streams')).streams[0].nb_read_frames).toBe('100'); expect(recover('', 0)).toBeNull();
  });
  it('fichier de plus de 4 Go : positions sur 64 bits', async () => {
    const big: VideoTrack = { kind: 'video', w: 16, h: 16, desc: Uint8Array.of(1, 0x64, 0, 0x1f), s: [{ o: 0, n: 10, t: 0, key: true }, { o: 5e9, n: 10, t: 33, key: false }], endMs: 66 }, a: AudioTrack = { kind: 'audio', codec: 'aac', rate: 48000, ch: 2, desc: Uint8Array.of(0x11, 0x90), s: [{ o: 10, n: 5 }, { o: 15, n: 5 }], per: 1024, samples: 1024, priming: 1024, off: 20 }, h = mp4Head([big, a], 6e9), d = (await demux(async (x, y) => (x < h.length ? h.slice(x, y) : new Uint8Array())))!; expect(d.s[1].o).toBe(h.length + 5e9);
  });
});
describe('montage', () => {
  const f = normalize({ id: 'a', ms: 10000, cuts: [[4000, 5000], [2000, 3000], [2500, 4200]] });
  it('coupes fusionnées ; temps final et temps d’origine se répondent', () => {
    expect(kept(f)).toEqual([[0, 2000], [5000, 10000]]); expect(outMs(f)).toBe(7000); expect(toSrc(f, 1999)).toBe(1999); expect(toSrc(f, 2000)).toBe(5000); expect(toOut(f, 3000)).toBe(2000); expect(toOut(f, 6000)).toBe(3000); expect(skip(f, 2500)).toBe(5000); for (let t = 0; t < 7000; t += 97) expect(toOut(f, toSrc(f, t))).toBeCloseTo(t);
    addCut(f, 0, 500); expect(outMs(f)).toBe(6500); restore(f, 3000); expect(kept(f)).toEqual([[500, 10000]]); addCut(f, 0, 10000); expect([outMs(f), toSrc(f, 5), kept(f).length]).toEqual([0, 0, 0]); expect(normalize({ ms: 50, cuts: [[NaN, 2] as never] }).cuts).toEqual([]);
  });
  it('F-110 : double clic réuni, raccourci répété compté', () => {
    let n = 0; const u = () => 'n' + n++, l = notesOf([{ t: 1000, kind: 'click', text: '', x: 0.5, y: 0.5 }, { t: 1200, kind: 'click', text: '', x: 0.5, y: 0.5 }, { t: 1300, kind: 'click', text: '', x: 0.9, y: 0.5 }, { t: 2000, kind: 'key', text: 'Ctrl + V' }, { t: 2300, kind: 'key', text: 'Ctrl + V' }, { t: 2600, kind: 'key', text: 'Ctrl + V' }, { t: 6000, kind: 'key', text: 'Ctrl + V' }], u); expect(l.map(x => [x.kind, x.t, x.text])).toEqual([['click', 1000, ''], ['click', 1300, ''], ['key', 2000, 'Ctrl + V ×3'], ['key', 6000, 'Ctrl + V']]);
  });
  it('F-109 : pistes mises bout à bout, volumes, niveau maîtrisé', () => {
    const g = normalize({ ms: 1000, cuts: [[250, 500]] }), ramp = Float32Array.from({ length: 1000 }, (_, i) => i / 2000), [l, r] = mixDown(g, [{ data: [ramp], gain: 1, off: 0 }], 1000); expect(l.length).toBe(750); expect(l[100]).toBeCloseTo(0.05); expect(l[300]).toBeCloseTo(0.275); expect(r[300]).toBe(l[300]); expect(Math.max(...mixDown(g, [{ data: [new Float32Array(1000).fill(1)], gain: 3, off: 0 }], 1000)[0])).toBeLessThanOrEqual(1); expect(mixDown(g, [{ data: [ramp], gain: 1, off: 100 }], 1000)[0][150]).toBeCloseTo(0.025);
  });
  it('F-109 : son de l’ordinateur capté à faible volume remonté, silence et niveau correct inchangés', () => {
    const s = (a: number) => [Float32Array.from({ length: 800 }, (_, i) => a * Math.sin(i / 3))]; expect(liftOf(s(0.005))).toBeCloseTo(100, 0); expect(liftOf(s(0.0005))).toBe(200); expect(liftOf(s(0.4))).toBe(1); expect(liftOf(s(0.0001))).toBe(1);
    const f = normalize({ ms: 1000, src: { sys: { ref: 'a', ms: 1000, off: 0, lift: 100 } } }); expect(gainOf(f, 'sys')).toBeCloseTo(80); expect(gainOf(f, 'mic')).toBe(1);
  });
  it('F-114 F-115 : plan de la vidéo finale — coupe, vitesse, moments ajoutés, aller et retour', () => {
    const f = normalize({ ms: 10000, src: {}, cuts: [[5000, 6000]], speeds: [{ id: 's', a: 0, b: 2000, k: 2 }], holds: [{ id: 'h', t: 4000, ms: 1500, kind: 'freeze' }, { id: 'e', t: 10000, ms: 700, kind: 'title' }], join: { kind: 'fade', ms: 500 } });
    expect(plan(f).map(g => [g.o, g.d, g.s, g.k, g.hold?.id ?? '', g.tr?.kind ?? ''])).toEqual([[0, 1000, 0, 2, '', ''], [1000, 2000, 2000, 1, '', ''], [3000, 1500, 4000, 0, 'h', ''], [4500, 1000, 4000, 1, '', ''], [5500, 4000, 6000, 1, '', 'fade'], [9500, 700, 10000, 0, 'e', '']]); expect(outMs(f)).toBe(10200);
    for (const [s, o] of [[1000, 500], [3000, 2000], [4500, 5000], [5500, 5500], [6000, 5500], [7000, 6500]]) expect(toOut(f, s)).toBeCloseTo(o); for (const [o, s] of [[500, 1000], [3700, 4000], [5500, 6000], [6500, 7000]]) expect(toSrc(f, o)).toBeCloseTo(s);
    // moment placé dans un passage coupé : il reste, au raccord ; tout couper garde les ajouts
    expect(plan(normalize({ ms: 3000, cuts: [[1000, 2000]], holds: [{ id: 'h', t: 1500, ms: 400, kind: 'title' }] })).map(g => g.o)).toEqual([0, 1000, 1400]); expect(outMs(normalize({ ms: 3000, cuts: [[0, 3000]], holds: [{ id: 'h', t: 10, ms: 400, kind: 'title' }] }))).toBe(400);
    const g = normalize({ ms: 9000 }); let n = 0; const id = () => 'i' + n++; setSpeed(g, 1000, 5000, 2, id); setSpeed(g, 2000, 3000, 4, id); expect(g.speeds.map(v => [v.a, v.b, v.k])).toEqual([[1000, 2000, 2], [2000, 3000, 4], [3000, 5000, 2]]); setSpeed(g, 0, 9000, 1, id); expect(g.speeds).toEqual([]);
  });
  it('F-115_1 : 10 s à 2× → 5 s, hauteur du son conservée ; ralenti de même', () => {
    const R = 48000, hz = (d: Float32Array) => { let best = 0, at = 0; const N = 16384, x = d.subarray((d.length >> 1) - N / 2, (d.length >> 1) + N / 2); for (let f = 300; f <= 1000; f += 2) { let a = 0, b = 0; for (let i = 0; i < N; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N), p = (2 * Math.PI * f * i) / R; a += x[i] * w * Math.cos(p); b += x[i] * w * Math.sin(p); } const e = a * a + b * b; if (e > best) { best = e; at = f; } } return at; };
    const src = Float32Array.from({ length: 10 * R }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / R)); for (const [k, ms] of [[2, 5000], [0.5, 20000], [1.5, 6667]]) { const f = normalize({ ms: 10000, speeds: [{ id: 's', a: 0, b: 10000, k }] }), [l] = mixDown(f, [{ data: [src], gain: 1, off: 0 }], R); expect(Math.abs((l.length / R) * 1000 - ms)).toBeLessThan(1); expect(Math.abs(hz(l) - 440)).toBeLessThanOrEqual(4); let e = 0; const m = l.subarray(R, 2 * R); for (const v of m) e += v * v; expect(Math.sqrt(e / m.length)).toBeGreaterThan(0.24); }
  });
  it('F-112 F-117 : sons ajoutés et sous-titres dans le temps final', () => {
    const f = normalize({ ms: 4000, cuts: [[1000, 2000]], holds: [{ id: 'h', t: 0, ms: 1000, kind: 'clip', ref: 'c' }], sounds: [{ id: 'm', t: 3000, ms: 500, ref: 'm', name: 'm', vol: 0.5 }], cues: [{ id: 'a', t: 500, ms: 1000, text: 'Un < deux' }, { id: 'b', t: 1200, ms: 300, text: 'coupé' }, { id: 'c', t: 2500, ms: 500, text: 'Trois' }] });
    const [l] = mixDown(f, [], 1000, { holds: new Map([['h', [new Float32Array(5000).fill(0.3)]]]), sounds: new Map([['m', [new Float32Array(5000).fill(0.4)]]]) }); expect(l.length).toBe(4000); expect(l[500]).toBeCloseTo(0.3); expect(l[1500]).toBe(0); expect(l[3200]).toBeCloseTo(0.2); expect(l[3600]).toBe(0);
    expect(toVtt(f)).toBe('WEBVTT\n\n00:00:01.500 --> 00:00:02.000\nUn &lt; deux\n\n00:00:02.500 --> 00:00:03.000\nTrois\n');
  });
  it('F-110 : zoom progressif, borné à l’image, deux zooms enchaînés', () => {
    const z = [{ id: 'a', t: 1000, ms: 2000, x: 0.1, y: 0.5, k: 2 }, { id: 'b', t: 3000, ms: 2000, x: 0.9, y: 0.5, k: 2 }]; expect(viewAt(z, 500).k).toBe(1); expect(viewAt(z, 2000)).toEqual({ x: 0.25, y: 0.5, k: 2 }); expect(viewAt(z, 2990).k).toBe(2); expect(viewAt(z, 3300).k).toBeCloseTo(2); expect(viewAt(z, 4000).x).toBe(0.75); expect(viewAt(z, 4990).k).toBeLessThan(1.1);
  });
  it('F-151 : son du cours par tranches — voix à sa place, boucle, fond sonore baissé pendant la voix, continu d’une diapositive à l’autre', async () => {
    const R = 1000, d: Record<string, Float32Array[]> = { v: [new Float32Array(2000).fill(0.2)], b: [Float32Array.from({ length: 100 }, (_, i) => (i < 50 ? 0.1 : 0))], m: [new Float32Array(300000).fill(0.5)] }, music = { src: 'm', volume: 0.4, duck: 20, loop: true };
    const mix = new CourseMix([{ ms: 5000, sounds: [{ src: 'v', at: 1000, from: 500, ms: 1000, gain: 1, talk: true }], music }, { ms: 5000, sounds: [{ src: 'b', at: 3000, from: 0, ms: 1000, gain: 1, loop: 100, talk: false }, { src: 'x', at: 0, from: 0, ms: 10, gain: 1, talk: false }], music }, { ms: 1000, sounds: [] }], R, async s => d[s] ?? null); expect(mix.total).toBe(11000);
    const all = new Float32Array(11000); for (let o = 0; o < 11000; o += 700) { const n = Math.min(700, 11000 - o); all.set((await mix.chunk(o, n))[0], o); } expect(all[900]).toBeCloseTo(0.2, 2); expect(all[1700]).toBeCloseTo(0.2 + 0.02, 2); expect(all[4990]).toBeCloseTo(0.2, 2); expect(all[5010]).toBeCloseTo(0.2, 2); expect(all[8525]).toBeCloseTo(0.3, 2); expect(all[8575]).toBeCloseTo(0.2, 2); expect(Math.abs(all[10900])).toBeLessThan(0.01); expect([...mix.missing]).toEqual(['x']);
    const fx = (at: number, src: string, y = {}) => ({ src, at, from: 0, ms: 6e5, gain: 1, talk: false, fx: true, ...y }), m2 = new CourseMix([{ ms: 1000, sounds: [fx(0, 'l', { loop: 1e9 })] }, { ms: 1000, sounds: [fx(500, 'c')] }, { ms: 1000, sounds: [fx(200, '', { stop: true })] }], R, async s => (s === 'l' ? [new Float32Array(300).fill(0.1)] : [new Float32Array(5000).fill(0.3)])), h = (await m2.chunk(0, 3000))[0]; expect(h[1400]).toBeCloseTo(0.1); expect(h[1600]).toBeCloseTo(0.3); expect(h[2100]).toBeCloseTo(0.3); expect(h[2300]).toBe(0);
    expect(courseAt([{ ms: 1000 }, { ms: 500 }], 999).n).toBe(0); expect(courseAt([{ ms: 1000 }, { ms: 500 }], 1000)).toEqual({ n: 1, t: 0 }); expect(courseAt([{ ms: 1000 }, { ms: 500 }], 1500)).toEqual({ n: 1, t: 500 });
  });
  it('F-113_2 : rognage — taille, annotations et zooms suivent, retour à l’image entière', () => {
    const v = normalize({ id: 'c', ms: 5000, w: 1920, h: 1080, src: { screen: { ref: 'a', ms: 5000, off: 0, w: 1920, h: 1080 } }, notes: [{ id: 'n', kind: 'box', t: 0, ms: 1000, text: '', x: 0.5, y: 0.5, w: 0.2, h: 0.1 }], zooms: [{ id: 'z', t: 0, ms: 2000, x: 0.5, y: 0.5, k: 4 }] }), o = JSON.stringify(v);
    setCrop(v, { x: 0.25, y: 0.5, w: 0.5, h: 0.5 }); expect([v.w, v.h]).toEqual([960, 540]); expect([v.notes[0].x, v.notes[0].y, v.notes[0].w, v.notes[0].h]).toEqual([0.5, 0, 0.4, 0.2]); expect([v.zooms[0].x, v.zooms[0].k]).toEqual([0.5, 2]); setCrop(v, null); expect(JSON.stringify(v)).toBe(o); expect(normalize({ id: 'x', crop: { x: 0, y: 0, w: 1, h: 1 } }).crop).toBeNull();
  });
  it('F-113_3 : portion de voix refaite à sa place, l’original intact ailleurs ; sans micro, silence autour', () => {
    const R = 1000, mic = [new Float32Array(5000).fill(0.5)], p = [{ t: 2100, ms: 1000, data: [new Float32Array(1000).fill(-0.25)] }], w = weave(mic, 100, p, R, 5100)[0]; expect([w[1999], w[2500], w[3000], mic[0][2500]]).toEqual([0.5, -0.25, 0.5, 0.5]); const s = weave(null, 0, p, R, 5000)[0]; expect([s.length, s[1000], s[2500]]).toEqual([5000, 0, -0.25]);
  });
  it('F-114_2 : 2 s retirées — les pistes suivent, sauf la piste verrouillée ; piste masquée absente ; modification refusée', () => {
    const v = normalize({ id: 'l', ms: 10000, notes: [{ id: 'n', kind: 'text', t: 6000, ms: 500, text: 'a' }], cues: [{ id: 'c', t: 6000, ms: 500, text: 'b' }], sounds: [{ id: 's', t: 6000, ms: 500, ref: 'x', name: 'x', vol: 1 }], lock: ['sounds'] }), was = JSON.parse(JSON.stringify(v)); addCut(v, 1000, 3000); expect(guard(v, was)).toBe(false);
    expect([toOut(v, v.notes[0].t), toOut(v, v.cues[0].t), toOut(v, v.sounds[0].t)]).toEqual([4000, 4000, 6000]); const w2 = JSON.parse(JSON.stringify(v)); v.sounds = []; expect(guard(v, w2)).toBe(true); expect(v.sounds.length).toBe(1); v.off = ['cues', 'sounds']; expect(toVtt(v)).toBe('WEBVTT\n\n'); expect([shown(v).sounds.length, shown(v).notes.length]).toEqual([0, 1]);
  });
  it('F-117_3 : sous-titre posé sur une séquence ajoutée, dans le temps final', () => {
    const v = normalize({ id: 'h', ms: 4000, holds: [{ id: 'k', t: 2000, ms: 3000, kind: 'image', ref: 'a.png', cues: [{ id: 'q', t: 500, ms: 9000, text: 'Ici' }] }], cues: [{ id: 'c', t: 3000, ms: 500, text: 'Après' }] }); expect(outCues(v)).toEqual([{ start: 2500, end: 5000, text: 'Ici' }, { start: 6000, end: 6500, text: 'Après' }]);
  });
  it('texte lisible sur toute couleur', () => { expect(inkOn('#006a67')).toBe('#ffffff'); expect(inkOn('#ffd900')).toBe('#101a1c'); expect(emptyVideo('a', 'b').cuts).toEqual([]); });
});
describe('1.3 : son et découpe', () => {
  it('F-109 : la voix captée est placée à son heure même si la page la lit en retard', () => { const p = new Placer(); const late = [0, 0, 0, 140, 130, 120, 0]; const at = late.map((d, i) => p.at(5000 + i * 10, 1010 + i * 10 + d, 10)); at.forEach((x, i) => expect(x).toBeCloseTo(1000 + i * 10, 5)); });
  it('F-109 : voix basse remontée, choc isolé ignoré, silence et bon niveau inchangés', () => { const R = 8000, talk = (g: number) => Float32Array.from({ length: R * 4 }, (_, i) => (i % R < R * 0.6 ? g * Math.sin(i / 3) : g * 0.01)), a = talk(0.05); a[100] = 0.9; expect(voiceLift([a], R)).toBeCloseTo(8, 0); expect(voiceLift([talk(0.5)], R)).toBe(1); expect(voiceLift([new Float32Array(R)], R)).toBe(1); });
  it('F-112 : morceau sous la tête de lecture, repères gardés dans le projet', () => { const f = normalize({ ...emptyVideo('a', 'b'), ms: 10000, splits: [3000, 6000, 3000, NaN, 99999], cuts: [[7000, 8000]] }); expect(f.splits).toEqual([3000, 6000]); expect([pieceAt(f, 100), pieceAt(f, 3000), pieceAt(f, 6500), pieceAt(f, 7500), pieceAt(f, 9000)]).toEqual([[0, 3000], [3000, 6000], [6000, 7000], null, [8000, 10000]]); });
});
