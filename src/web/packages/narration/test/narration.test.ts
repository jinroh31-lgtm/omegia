// @ts-nocheck — les modules de Node ne sont pas typés dans ce projet
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Effect, SlideTiming } from '@loriot/model-types';
import { alignScript, applyTiming, checkMarkup, clipMs, cuesFromText, cuesFromWords, denoise, effectKeys, lexicon, m4a, mix, parseVtt, renderClip, segments, sourceAt, splitClip, ssml, stepTimes, trimSilence, wordErrors, writeVtt, type Clip, type Word } from '../src';

const R = 8000, clip = (o: Partial<Clip> = {}): Clip => ({ id: 'c', name: 'c', ref: 'media/a.wav', at: 0, srcMs: 4000, from: 0, to: 4000, edits: {}, ...o });
const ramp = Float32Array.from({ length: 4 * R }, (_, i) => Math.sin(i / 7) * 0.4);
let seq = 0; const id = () => 'i' + ++seq;
const fx = (node: string, start: Effect['start'], x: Partial<Effect> = {}) => ({ id: node, kind: 'fade', cls: 'entr', options: {}, target: { node }, start, delayMs: 0, durMs: 500, restart: 'always', accel: 0, decel: 0, speed: 1, behaviors: [], fidelity: { status: 'exact' }, source: {}, ...x }) as unknown as Effect;
const timing = (...steps: Effect[][]): SlideTiming => ({ main: steps.map((effects, index) => ({ index, effects })), interactive: [], firstStepAutomatic: false });

describe('retouches non destructives (F-042)', () => {
  it('sans retouche, échantillons identiques bit à bit', () => { const c = clip({ edits: { gain: 6, cuts: [[100, 200]] } }); renderClip(ramp, R, c); c.edits = {}; expect(renderClip(ramp, R, c)).toEqual(ramp); });
  it('silence de 2 s : durée augmentée de 2 s exactement', () => { const c = clip({ edits: { gaps: [[1000, 2000]] } }); expect(clipMs(c)).toBe(6000); expect(renderClip(ramp, R, c).length).toBe(6 * R); const x = renderClip(ramp, R, c); expect(Math.max(...x.slice(1.1 * R, 2.9 * R).map(Math.abs))).toBe(0); });
  it('durée annoncée = durée rendue, coupes et rognage mêlés', () => { for (const c of [clip({ from: 500, to: 3500, edits: { cuts: [[0, 700], [1000, 1500], [1400, 1800], [3400, 9000]], gaps: [[2000, 300]] } }), clip({ from: 1000, to: 1200 })]) expect(Math.abs(renderClip(ramp, R, c).length - (clipMs(c) * R) / 1000)).toBeLessThan(6); });
  it('muet, fondus, volume homogène sans saturation', () => {
    const x = renderClip(ramp, R, clip({ edits: { mutes: [[1000, 2000]], fadeIn: 200, norm: true } })); expect(Math.max(...x.slice(R, 2 * R).map(Math.abs))).toBe(0); expect(x[0]).toBe(0);
    const loud = renderClip(ramp.map(v => v * 0.01), R, clip({ edits: { norm: true } })), pk = loud.reduce((m, v) => Math.max(m, Math.abs(v)), 0); expect(pk).toBeGreaterThan(0.1); expect(pk).toBeLessThanOrEqual(0.9);
  });
  it('couper un clip en deux redonne la même suite', () => {
    const c = clip({ from: 200, edits: { cuts: [[500, 900]], gaps: [[1500, 400]] } }), s = splitClip(c, 1500, 'd')!; expect(clipMs(s[0]) + clipMs(s[1])).toBeCloseTo(clipMs(c), 3); expect(s[1].at).toBe(1500); expect(sourceAt(c, 1500)).toBe(s[1].from); expect(splitClip(c, 0, 'x')).toBeNull();
  });
  it('bruit de fond nettement réduit, voix gardée', () => {
    let r = 1; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1, n = 3 * R, x = Float32Array.from({ length: n }, (_, i) => rnd() * 0.02 + (i >= R ? 0.4 * Math.sin((2 * Math.PI * 440 * i) / R) : 0)), y = denoise(x, R, [0, 900], 0.7), rms = (z: Float32Array, a: number, b: number) => Math.sqrt(z.slice(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
    expect(rms(y, 1000, 6000) / rms(x, 1000, 6000)).toBeLessThan(0.2); expect(rms(y, 1.5 * R, 2.5 * R) / rms(x, 1.5 * R, 2.5 * R)).toBeGreaterThan(0.95);
  });
  it('piste : clips à leur instant, jamais saturée ; silences des segments rognés', () => { const m = mix([{ at: 0, data: ramp }, { at: 1000, data: ramp }, { at: 1000, data: ramp }], R); expect(m.length).toBe(5 * R); expect(m.reduce((a, v) => Math.max(a, Math.abs(v)), 0)).toBeLessThanOrEqual(1.0001); const z = new Float32Array(3 * R); z.fill(0.5, R, 2 * R); expect(trimSilence(z, R, 100).length).toBe(1.2 * R); });
});

describe('repères et animations (F-039, F-206)', () => {
  const a = fx('1', 'onClick'), b = fx('2', 'afterPrevious', { delayMs: 200 }), c = fx('3', 'onClick'), d = fx('3', 'withPrevious'), t = timing([a, b], [c, d]);
  it('clés stables même si les identifiants changent', () => { const k = [...effectKeys(t).values()]; expect(new Set(k).size).toBe(4); expect([...effectKeys(timing([{ ...a, id: 'z' }, b], [c, d])).values()]).toEqual(k); });
  it('étape calée, animation automatique devenue étape, clic devenu automatique, délai modifié', () => {
    const k = [...effectKeys(t).values()]; let r = applyTiming(t, { marks: [{ k: k[0], t: 1000 }, { k: k[1], t: 2500 }] }); expect(r.timing.main.map(s => s.effects.length)).toEqual([1, 1, 2]); expect(r.times).toEqual([1000, 2500, null]); expect(r.timing.main[1].effects[0].delayMs).toBe(200);
    r = applyTiming(t, { joins: [k[2]], delays: { [k[1]]: 700 } }); expect(r.timing.main.length).toBe(1); expect(r.timing.main[0].effects[1].delayMs).toBe(700); expect(r.timing.main[0].effects[2].start).toBe('afterPrevious'); expect(b.delayMs).toBe(200);
    r = applyTiming(t, { joins: [k[0]] }); expect(r.timing.firstStepAutomatic).toBe(true); r = applyTiming(t, { marks: [{ k: k[0], t: 3000 }, { k: k[2], t: 100 }, { k: 'disparu', t: 1 }] }); expect(r.times).toEqual([3000, 3000]); expect(r.orphans).toEqual(['disparu']);
  });
});

describe('sous-titres (F-047)', () => {
  it('aller-retour WebVTT identique, retour à la ligne et caractères spéciaux gardés', () => { const src = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nPremière ligne\nseconde & <suite>\n\n00:01:00.000 --> 00:01:02.000\nFin\n', x = parseVtt(src.replace('& <suite>', '&amp; &lt;suite&gt;'), id); expect(x.errors).toEqual([]); expect(x.cues[0].text).toBe('Première ligne\nseconde & <suite>'); const again = parseVtt(writeVtt(x.cues), id); expect(again.cues.map(({ id: _, ...c }) => c)).toEqual(x.cues.map(({ id: _, ...c }) => c)); });
  it('lignes en erreur signalées, le reste importé', () => { const r = parseVtt('WEBVTT\n\nNOTE rien\nici\n\n00:05.000 --> 00:01.000\nx\n\n1\n00:01.000 --> 00:02.000 align:start\n<b>ok</b>\n', id); expect(r.errors).toEqual([6]); expect(r.cues[0].text).toBe('ok'); expect(parseVtt('bonjour', id).errors).toEqual([1]); });
  it('sous-titres tirés du script : durée exacte, deux lignes au plus', () => { const c = cuesFromText('Il existe cinq moments où l’hygiène des mains est indispensable pour protéger chaque visiteur. [pause 1 s]Premier moment.', 500, 6000, id); expect(c[0].start).toBe(500); expect(c[c.length - 1].end).toBe(6500); const q = cuesFromText('Un deux. [pause 2 s] Trois quatre.', 0, 4000, id); expect(q[1].start - q[0].end).toBe(2000); expect(c.every(x => x.text.split('\n').length <= 2 && !x.text.includes('['))).toBe(true); });
});

describe('synthèse (F-043, F-046, F-207)', () => {
  const lex = lexicon([{ term: 'RSE', say: 'responsabilité sociale' }], [{ term: 'RSE', say: 'autre' }, { term: 'SHA', say: 'solution hydro-alcoolique' }]);
  it('dictionnaire : mots entiers, projet prioritaire, chevrons neutralisés', () => { const s = ssml('Le RSE <et> les RSEs, la SHA.', 'fr-FR', 1.1, lex); expect(s).toContain('<sub alias="responsabilité sociale">RSE</sub>'); expect(s).toContain('RSEs'); expect(s).toContain('&lt;et&gt;'); expect(s).toContain('rate="+10%"'); expect(s.match(/<sub/g)!.length).toBe(2); });
  it('balises : pause, débit, prononciation ; erreurs signalées avant génération', () => { const s = ssml('Un.[pause 1 s]Deux [lent]trois[/lent] [dire "ixe"]X[/dire]', 'fr-FR', 1, []); expect(s).toContain('<break time="1000ms"/>'); expect(s).toContain('<prosody rate="-25%">trois</prosody>'); expect(s).toContain('<sub alias="ixe">X</sub>'); expect(checkMarkup('ok [pause 2 s] [note] [lent]a[/lent]')).toEqual([]); expect(checkMarkup('[pause deux] [lent]a')).toEqual(['[pause deux]', '[lent]']); });
  it('20 000 caractères : segments aux phrases, rien de perdu, sigle remplacé partout', () => { const t = 'Le RSE contient les observations du jour. '.repeat(480), g = segments(t); expect(g.length).toBeGreaterThan(5); expect(g.every(x => x.length <= 2600 && /[.]$/.test(x.trim()))).toBe(true); expect(g.join(' ').match(/RSE/g)!.length).toBe(480); expect(g.every(x => ssml(x, 'fr-FR', 1, lex).includes('responsabilité sociale'))).toBe(true); });
});

describe('fichier audio publié', () => {
  it('m4a lisible par un décodeur indépendant, durée juste', () => {
    const d = mkdtempSync(join(tmpdir(), 'm4a')), f = (n: string) => join(d, n); execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=3', '-ac', '1', '-c:a', 'aac', '-f', 'adts', f('a.aac')]);
    const b = readFileSync(f('a.aac')), frames: Uint8Array[] = []; for (let p = 0; p + 7 < b.length;) { const n = ((b[p + 3] & 3) << 11) | (b[p + 4] << 3) | (b[p + 5] >> 5); frames.push(new Uint8Array(b.subarray(p + (b[p + 1] & 1 ? 7 : 9), p + n))); p += n; }
    writeFileSync(f('b.m4a'), m4a(frames, Uint8Array.from([0x11, 0x88]), 48000, 1, 3 * 48000, 1024)); const o = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f('b.m4a')]).toString()); expect(o.streams[0].codec_name).toBe('aac'); expect(Math.abs(Number(o.format.duration) - 3)).toBeLessThan(0.03); expect(o.streams[0].channels).toBe(1);
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', f('b.m4a'), '-f', 's16le', '-'], { maxBuffer: 1e8 }); expect(Math.abs(raw.length / 2 / 48000 - 3)).toBeLessThan(0.05);
  });
});

describe('intervenant filmé et reprise de PowerPoint', () => {
  const c = (e: object, o: object = {}) => ({ id: 'a', name: 'a', ref: 'a.wav', at: 500, srcMs: 6000, from: 1000, to: 6000, edits: e, video: { ref: 'v.mp4', off: 100 }, ...o }) as unknown as import('../src').Clip;
  it('F-036 : la vidéo suit rognages, coupes et silences du son', async () => {
    const { camsOf, camAt, clipMs, sourceAt } = await import('../src'), k = c({ cuts: [[2000, 3000]], gaps: [[4000, 700]] }), cams = camsOf([k]); expect(cams).toEqual([{ src: 'v.mp4', segs: [[500, 900, 1000], [1500, 2900, 1000], [3200, 3900, 2000]] }]);
    expect(camsOf([c({}, { video: undefined })])).toEqual([]); expect(camAt([], 0)).toBeNull(); expect(camAt(cams, 0)).toEqual({ src: 'v.mp4', t: 900, run: false }); expect(camAt(cams, 2800)).toEqual({ src: 'v.mp4', t: 3900, run: false });
    for (let t = 0; t < clipMs(k); t += 37) { const a = camAt(cams, 500 + t)!; if (a.run) expect(Math.abs(a.t + 100 - sourceAt(k, t))).toBeLessThan(2); }
  });
  it('F-041 : la narration de PowerPoint retirée, les étapes au clic restent au clic', async () => {
    const { applyTiming, withoutNodes, effectKeys } = await import('../src'), e = (node: string, start: string) => ({ id: node, kind: 'k', cls: 'entr', start, delayMs: 0, durMs: 500, target: { node } }); const t = { main: [{ index: 0, effects: [e('son', 'afterPrevious')] }, { index: 1, effects: [e('b', 'onClick'), e('c', 'withPrevious')] }], interactive: [{ id: 'q', trigger: { kind: 'shapeClick', shape: 'son' }, effects: [] }], firstStepAutomatic: true } as never;
    const w = withoutNodes(t, ['son']); expect(w.main.map(s => s.index)).toEqual([0]); expect(w.firstStepAutomatic).toBe(false); expect(w.interactive).toEqual([]); expect(withoutNodes(t, undefined)).toBe(t);
    const k = effectKeys(t).get(w.main[0].effects[0])!, a = applyTiming(t, { drop: ['son'], marks: [{ k, t: 1200 }] }); expect(a.times).toEqual([1200]); expect(a.orphans).toEqual([]);
  });
});

describe('F-169 transcription : mots entendus, sous-titres, script', () => {
  const W = JSON.parse(readFileSync(join(__dirname, 'data/mots.json'), 'utf8')) as Word[];
  it('sous-titres : phrases, deux lignes de 42 signes au plus, jamais superposés', () => {
    const c = cuesFromWords(W, id); expect(c[0].text).toBe('Bienvenue dans ce cours sur le jardin.'); expect(c.map(x => x.text.replace(/\n/g, ' ')).join(' ')).toBe(W.map(w => w.t).join(' ')); expect(c.length).toBeGreaterThanOrEqual(7);
    c.forEach((x, i) => { expect(x.text.split('\n').length).toBeLessThanOrEqual(2); expect(x.text.replace('\n', ' ').length).toBeLessThanOrEqual(84); expect(x.end).toBeGreaterThan(x.start); if (i) expect(x.start).toBeGreaterThanOrEqual(c[i - 1].end); });
    expect(cuesFromWords([], id)).toEqual([]); const run: Word[] = Array.from({ length: 60 }, (_, i) => ({ t: 'mot' + i + (i % 9 === 8 ? ',' : ''), s: i * 300, e: i * 300 + 280 })), l = cuesFromWords(run, id); expect(l.every(x => x.end - x.start <= 7200)).toBe(true); expect(l[0].text.endsWith(',')).toBe(true); expect(l.map(x => x.text.replace(/\n/g, ' ')).join(' ')).toBe(run.map(w => w.t).join(' '));
  });
  it('script : texte de l’auteur, instants de la voix, étapes au début des paragraphes', () => {
    const script = 'Bienvenue dans ce cours sur le jardin.\nLe compostage transforme les déchets de cuisine en terreau : il faut mélanger des matières vertes et des matières brunes. [pause 1 s]\n\nLe tas doit rester humide comme une éponge essorée. Brassez le compost toutes les deux semaines pour laisser entrer l’air.\nAprès 6 mois, le terreau est prêt. Vous pouvez alors l’utiliser au pied des arbres fruitiers.';
    const a = alignScript(W, script); expect(a.ratio).toBeGreaterThan(0.9); const said = cuesFromWords(a.words, id).map(c => c.text.replace(/\n/g, ' ')).join(' '); expect(said).toContain('terreau : il faut'); expect(said).toContain('Brassez'); expect(said).toContain('Après 6 mois'); expect(said).not.toContain('pause');
    for (let i = 1; i < a.words.length; i++) expect(a.words[i].s).toBeGreaterThanOrEqual(a.words[i - 1].s); const t = stepTimes(a, 3)!; expect(t.map(x => Math.round(x / 1000))).toEqual([3, 11, 19]); expect(stepTimes(a, 4)!.length).toBe(4); expect(stepTimes(a, 6)).toBeNull(); expect(stepTimes(a, 0)).toBeNull();
    expect(alignScript(W, 'Un tout autre propos, sans aucun rapport avec cet enregistrement.').ratio).toBeLessThan(0.5); expect(alignScript([], script).ratio).toBe(0); expect(wordErrors('un deux trois quatre', 'un deux toi quatre')).toBe(0.25);
  });
});
