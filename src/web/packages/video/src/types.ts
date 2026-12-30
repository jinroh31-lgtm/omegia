// Projet vidéo (lot L6) : une capture, ses pistes séparées et les réglages rejoués à l'export. Les fichiers d'origine ne sont jamais modifiés.
export type Range = [number, number];
/** `off` : retard de la piste sur le début de la capture, en ms. */
export interface Source { ref: string; ms: number; off: number; w?: number; h?: number; /** remontée automatique du niveau (facteur) */ lift?: number }
export type SourceKind = 'screen' | 'cam' | 'mic' | 'sys';
/** Dessins posés sur l'image. Positions en fraction de l'image filmée : ils suivent les zooms. */
export type NoteKind = 'click' | 'key' | 'text' | 'arrow' | 'box' | 'oval' | 'spot' | 'blur' | 'image';
export interface Note { id: string; kind: NoteKind; t: number; ms: number; text: string; /** centre (flèche : pointe) ; absent : en bas, au milieu */ x?: number; y?: number; /** flèche : départ */ x2?: number; y2?: number; w?: number; h?: number; ref?: string; color?: string; off?: boolean }
export interface Zoom { id: string; t: number; ms: number; x: number; y: number; /** grossissement */ k: number }
export type TransKind = 'none' | 'fade' | 'black' | 'white' | 'wipe' | 'push';
export interface Trans { kind: TransKind; ms: number }
/** Moment ajouté à l'instant `t` de la capture : il allonge la vidéo sans rien recouvrir. */
/** Partie gardée d'une image, en fraction de l'original. */
export interface Crop { x: number; y: number; w: number; h: number }
/** Portion de voix refaite au micro : elle remplace la piste d'origine, qui reste intacte. */
export interface Patch { id: string; t: number; ms: number; ref: string }
export type Lane = 'holds' | 'notes' | 'zooms' | 'cues' | 'sounds' | 'mic' | 'sys';
export const LANES: Lane[] = ['holds', 'notes', 'zooms', 'cues', 'sounds', 'mic', 'sys'];
export interface Hold { id: string; t: number; ms: number; kind: 'freeze' | 'image' | 'title' | 'clip'; ref?: string; name?: string; text?: string; /** clip : début lu dans le fichier (ms) */ from?: number; vol?: number; tin?: Trans; tout?: Trans; crop?: Crop; /** quarts de tour, en degrés */ turn?: number; /** sous-titres, dans le temps du moment */ cues?: Cue[] }
export interface Speed { id: string; a: number; b: number; k: number }
export interface Cue { id: string; t: number; ms: number; text: string }
export interface Sound { id: string; t: number; ms: number; ref: string; name: string; vol: number }
export interface VideoFile {
  format: 'omegia.video'; version: 1; id: string; title: string; w: number; h: number; ms: number;
  src: Partial<Record<SourceKind, Source>>; cuts: Range[]; notes: Note[]; zooms: Zoom[]; holds: Hold[]; speeds: Speed[]; cues: Cue[]; sounds: Sound[]; /** repères de découpe : ils ne changent rien à la vidéo, ils délimitent les morceaux à couper */ splits?: number[];
  /** transition de toutes les coupes, et exceptions repérées par un instant du passage coupé */ join: Trans; joins: (Trans & { t: number })[]; fade: { in: number; out: number }; burn: boolean;
  /** image filmée rognée (les annotations restent en fraction de l'image rognée) */ crop: Crop | null; patches: Patch[]; /** pistes masquées : exclues de la vidéo */ off: Lane[]; /** pistes verrouillées */ lock: Lane[];
  cam: { on: boolean; x: number; y: number; w: number; shape: 'rect' | 'round'; turn: number }; show: { clicks: boolean; keys: boolean }; color: string; vol: { mic: number; sys: number };
}
export const emptyVideo = (id: string, title: string): VideoFile => ({ format: 'omegia.video', version: 1, id, title, w: 1280, h: 720, ms: 0, src: {}, cuts: [], notes: [], zooms: [], holds: [], speeds: [], cues: [], sounds: [], join: { kind: 'none', ms: 500 }, joins: [], fade: { in: 0, out: 0 }, burn: true, crop: null, patches: [], off: [], lock: [], cam: { on: true, x: 0.98, y: 0.97, w: 0.22, shape: 'rect', turn: 0 }, show: { clicks: true, keys: true }, color: '#006a67', vol: { mic: 1, sys: 0.8 } });

/** Plages triées, bornées et fusionnées. */
export function merge(r: Range[], max = Infinity): Range[] { const o: Range[] = []; for (const [a, b] of r.map(([x, y]) => [Math.max(0, Math.min(x, y)), Math.min(max, Math.max(x, y))] as Range).filter(x => x[1] - x[0] >= 1).sort((p, q) => p[0] - q[0])) { const l = o[o.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else o.push([a, b]); } return o; }
/** Passages gardés, dans le temps de la capture. */
export function kept(f: VideoFile): Range[] { const o: Range[] = []; let p = 0; for (const [a, b] of merge(f.cuts, f.ms)) { if (a > p) o.push([p, a]); p = b; } if (p < f.ms) o.push([p, f.ms]); return o; }

/** Morceau de la vidéo finale : `o` début et `d` durée dans la vidéo, `s` début dans la capture, `k` vitesse. */
export interface Seg { o: number; d: number; s: number; k: number; hold?: Hold; tr?: Trans }
/** La vidéo finale, déduite des coupes, des vitesses et des moments ajoutés. */
export function plan(f: VideoFile): Seg[] {
  const out: Seg[] = [], K = kept(f), cuts = merge(f.cuts, f.ms); let o = 0, tr: Trans | undefined; const holds = (f.off.includes('holds') ? [] : f.holds).map(h => { const c = cuts.find(([a, b]) => h.t >= a && h.t < b); return { h, at: Math.min(f.ms, c ? c[1] : h.t) }; }).sort((x, y) => x.at - y.at);
  const push = (g: Omit<Seg, 'o' | 'tr'>) => { if (g.d < 1) return; const t = out.length && tr && tr.kind !== 'none' && tr.ms > 0 ? { kind: tr.kind, ms: Math.min(tr.ms, g.d) } : undefined; out.push({ ...g, o, ...(t ? { tr: t } : {}) }); o += g.d; tr = undefined; };
  const flush = (to: number) => { while (holds.length && holds[0].at <= to) { const { h, at } = holds.shift()!; tr = h.tin ?? tr; push({ d: h.ms, s: at, k: 0, hold: h }); tr = h.tout; } };
  for (const [a, b] of K) {
    const c = cuts.find(x => x[1] === a); if (c && out.length) tr = f.joins.find(j => j.t >= c[0] && j.t <= c[1]) ?? f.join;
    const pts = [...new Set([a, b, ...f.speeds.flatMap(v => [v.a, v.b]), ...holds.map(h => h.at)].filter(x => x >= a && x <= b))].sort((x, y) => x - y);
    for (let i = 0; i + 1 < pts.length; i++) { const p = pts[i], q = pts[i + 1]; flush(p); const v = f.speeds.find(x => p >= x.a && p < x.b)?.k ?? 1, l = out[out.length - 1]; if (l && !l.hold && !tr && l.k === v && Math.abs(l.s + l.d * l.k - p) < 1e-6) { l.d += (q - p) / v; o += (q - p) / v; } else push({ d: (q - p) / v, s: p, k: v }); }
  }
  flush(Infinity); return out;
}
export const lengthOf = (P: Seg[]) => (P.length ? P[P.length - 1].o + P[P.length - 1].d : 0);
/** Ce qui se voit à l'instant `t` de la vidéo finale ; `into` : temps écoulé dans le morceau. */
export function at(P: Seg[], t: number): { i: number; seg: Seg; s: number; into: number } | null { if (!P.length) return null; let i = 0, hi = P.length - 1; while (i < hi) { const m = (i + hi + 1) >> 1; if (P[m].o <= t + 1e-6) i = m; else hi = m - 1; } const seg = P[i], into = Math.max(0, Math.min(seg.d, t - seg.o)); return { i, seg, s: seg.s + into * seg.k, into }; }
export const outMs = (f: VideoFile) => lengthOf(plan(f));
/** Instant de la vidéo finale → instant de la capture. */
export function toSrc(f: VideoFile, t: number): number { return at(plan(f), t)?.s ?? 0; }
/** Instant de la capture → instant de la vidéo finale (un passage coupé donne l'instant de la coupe). */
export function toOut(f: VideoFile, s: number, P = plan(f)): number { let o = 0; for (const g of P) { if (g.hold) { if (g.s < s) o = g.o + g.d; continue; } if (s <= g.s) return g.o; const e = g.s + g.d * g.k; if (s < e) return g.o + (s - g.s) / g.k; o = g.o + g.d; } return o; }
/** Prochain instant gardé à partir de `s`. */
export const skip = (f: VideoFile, s: number) => { for (const [a, b] of merge(f.cuts, f.ms)) if (s >= a && s < b) return b; return s; };
export const addCut = (f: VideoFile, a: number, b: number) => { f.cuts = merge([...f.cuts, [a, b]], f.ms); };
/** Rend un passage coupé ; `at` : un instant dans ce passage. */
export const restore = (f: VideoFile, at: number) => { f.cuts = f.cuts.filter(([a, b]) => at < a || at >= b); };

export interface Input { t: number; kind: 'click' | 'key'; text: string; x?: number; y?: number }
/** Gestes captés → annotations éditables : clics doubles réunis, raccourcis répétés comptés (F-110). */
export function notesOf(list: Input[], uid: () => string): Note[] {
  const o: Note[] = []; let reps = 1; for (const i of [...list].sort((a, b) => a.t - b.t)) {
    const l = o[o.length - 1], near = l && l.kind === i.kind && i.t - (l.t + (l.kind === 'key' ? l.ms - 1600 : 0)) < (i.kind === 'key' ? 700 : 450); if (near && i.kind === 'click' && Math.hypot((l.x ?? 0) - (i.x ?? 0), (l.y ?? 0) - (i.y ?? 0)) < 0.02) { l.ms = i.t - l.t + 700; continue; }
    if (near && i.kind === 'key' && l.text.replace(/ ×\d+$/, '') === i.text) { reps++; l.text = `${i.text} ×${reps}`; l.ms = i.t - l.t + 1600; continue; } reps = 1; o.push({ id: uid(), kind: i.kind, t: Math.round(i.t), ms: i.kind === 'key' ? 1600 : 700, text: i.text, ...(i.x !== undefined ? { x: i.x, y: i.y } : {}) });
  } return o;
}
const clamp = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d);
const turnOf = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? (((Math.round(v / 90) * 90) % 360) + 360) % 360 : 0);
/** Rognage valable, ou rien quand l'image est entière. */
export function cropOf(c?: Crop | null): Crop | null { if (!c || ![c.x, c.y, c.w, c.h].every(Number.isFinite)) return null; const w = Math.max(0.02, Math.min(1, c.w)), h = Math.max(0.02, Math.min(1, c.h)); return w > 0.999 && h > 0.999 ? null : { x: Math.max(0, Math.min(1 - w, c.x)), y: Math.max(0, Math.min(1 - h, c.y)), w, h }; }
/** Rogne l'image filmée : la vidéo prend la taille de la partie gardée ; annotations et zooms restent sur ce qu'ils montrent. */
export function setCrop(f: VideoFile, c: Crop | null) {
  const all: Crop = { x: 0, y: 0, w: 1, h: 1 }, A = f.crop ?? all, B = cropOf(c) ?? all, m = f.src.screen ?? f.src.cam, W = m?.w ?? f.w / A.w, H = m?.h ?? f.h / A.h, X = (v: number) => (v * A.w + A.x - B.x) / B.w, Y = (v: number) => (v * A.h + A.y - B.y) / B.h, one = (v: number) => Math.max(0, Math.min(1, v));
  for (const n of f.notes) { if (n.x !== undefined) n.x = X(n.x); if (n.y !== undefined) n.y = Y(n.y); if (n.x2 !== undefined) n.x2 = X(n.x2); if (n.y2 !== undefined) n.y2 = Y(n.y2); if (n.w !== undefined) n.w *= A.w / B.w; if (n.h !== undefined) n.h *= A.h / B.h; }
  for (const z of f.zooms) { z.x = one(X(z.x)); z.y = one(Y(z.y)); z.k = Math.max(1.1, Math.min(8, (z.k * B.w) / A.w)); }
  f.crop = B === all ? null : B; f.w = Math.max(16, Math.round(W * B.w) & ~1); f.h = Math.max(16, Math.round(H * B.h) & ~1);
}
/** La vidéo sans ses pistes masquées. */
export function shown(f: VideoFile): VideoFile { if (!f.off.length) return f; const o = { ...f, vol: { ...f.vol } }; for (const k of f.off) if (k === 'mic' || k === 'sys') o.vol[k] = 0; else (o as unknown as Record<string, unknown[]>)[k] = []; return o; }
/** Après une modification : les pistes verrouillées sont rendues telles quelles et gardent leur instant dans la vidéo finale. Vrai si la modification en touchait une. */
export function guard(f: VideoFile, was: VideoFile): boolean {
  let hit = false; const locked = was.lock.filter((k): k is 'notes' => k !== 'mic' && k !== 'sys' && f.lock.includes(k)); if (!locked.length) return false; const J = (v: unknown) => JSON.stringify(v), moved = J(f.crop) !== J(was.crop);
  for (const k of locked) { if (moved && ((k as Lane) === 'notes' || (k as Lane) === 'zooms')) continue; if (J(f[k]) !== J(was[k])) hit = true; f[k] = JSON.parse(J(was[k])) as Note[]; }
  if (J([f.cuts, f.speeds, f.holds]) !== J([was.cuts, was.speeds, was.holds])) { const A = plan(was), B = plan(f); for (const k of locked) if ((k as Lane) !== 'holds') for (const x of f[k]) { const s = at(B, toOut(was, x.t, A)); if (s) x.t = Math.round(s.s); } } return hit;
}
export function normalize(x: Partial<VideoFile>): VideoFile {
  const d = emptyVideo(x.id ?? 'v', x.title ?? ''), f: VideoFile = { ...d, ...x, cam: { ...d.cam, ...x.cam }, show: { ...d.show, ...x.show }, vol: { ...d.vol, ...x.vol }, src: { ...x.src } }; f.w = clamp(f.w, 16, 8192, 1280); f.h = clamp(f.h, 16, 8192, 720); f.ms = clamp(f.ms, 0, 864e5, 0); f.cuts = merge((x.cuts ?? []).filter(c => Array.isArray(c) && c.every(Number.isFinite)), f.ms); const ok = <T extends { t: number }>(l?: T[]) => (Array.isArray(l) ? l : []).filter(n => n && Number.isFinite(n.t)); f.notes = ok(x.notes).map(n => ({ ...n, ms: clamp(n.ms, 100, 864e5, 1500), text: String(n.text ?? '') }));
  f.zooms = ok(x.zooms).map(z => ({ ...z, ms: clamp(z.ms, 300, 864e5, 3000), k: clamp(z.k, 1.1, 8, 2), x: clamp(z.x, 0, 1, 0.5), y: clamp(z.y, 0, 1, 0.5) })); f.holds = ok(x.holds).map(h => ({ ...h, ms: clamp(h.ms, 100, 36e5, 2000), ...(h.crop ? { crop: cropOf(h.crop) ?? undefined } : {}), ...(h.turn ? { turn: turnOf(h.turn) } : {}), ...(h.cues ? { cues: ok(h.cues).map(c => ({ ...c, ms: clamp(c.ms, 100, 6e5, 2000), text: String(c.text ?? '') })) } : {}) })); f.crop = cropOf(x.crop); f.patches = ok(x.patches).filter(p => p.ref && p.ms > 0); const tr = (l?: Lane[]) => (Array.isArray(l) ? LANES.filter(t => l.includes(t)) : []); f.off = tr(x.off); f.lock = tr(x.lock); f.cam.turn = turnOf(f.cam.turn); f.speeds = (Array.isArray(x.speeds) ? x.speeds : []).filter(v => v && v.b > v.a).map(v => ({ ...v, k: clamp(v.k, 0.25, 8, 1) })); f.cues = ok(x.cues).map(c => ({ ...c, ms: clamp(c.ms, 100, 6e5, 2000), text: String(c.text ?? '') })).sort((a, b) => a.t - b.t); f.sounds = ok(x.sounds).map(s => ({ ...s, vol: clamp(s.vol, 0, 3, 1) }));
  const sp = (Array.isArray(x.splits) ? x.splits : []).filter(t => Number.isFinite(t) && t > 0 && t < f.ms).map(Math.round); if (sp.length) f.splits = [...new Set(sp)].sort((a, b) => a - b); else delete f.splits; f.join = { ...d.join, ...x.join }; f.joins = ok(x.joins); f.fade = { ...d.fade, ...x.fade }; f.burn = x.burn !== false; f.cam.w = clamp(f.cam.w, 0.08, 0.6, 0.22); f.vol = { mic: clamp(f.vol.mic, 0, 3, 1), sys: clamp(f.vol.sys, 0, 3, 0.8) }; if (!/^#[0-9a-f]{6}$/i.test(f.color)) f.color = d.color; return f;
}

/** Windows livre le son de l'ordinateur après son réglage de volume : à 10 %, il est presque muet. Facteur qui le ramène vers -6 dB (1 : niveau déjà bon, ou silence). */
export function liftOf(data: Float32Array[]): number { let m = 0; for (const c of data) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > m) m = a; } return m < 3e-4 || m >= 0.25 ? 1 : Math.min(200, 0.5 / m); }
/** Volume réel d'une piste sonore : réglage de l'auteur et remontée automatique. */
export const gainOf = (f: VideoFile, k: 'mic' | 'sys') => f.vol[k] * Math.min(k === 'sys' ? 200 : 12, Math.max(1, Number(f.src[k]?.lift) || 1));
/** Remontée d'une voix enregistrée trop bas : d'après ses passages parlés, pas d'après un choc isolé ; un micro resté muet n'est pas amplifié. */
export function voiceLift(data: Float32Array[], rate: number): number {
  const d = data[0]; if (!d) return 1; const N = Math.max(1, Math.round(rate * 0.05)), p: number[] = []; for (let i = 0; i < d.length; i += N) { let m = 0; for (let j = i, e = Math.min(d.length, i + N); j < e; j++) { const a = Math.abs(d[j]); if (a > m) m = a; } p.push(m); }
  p.sort((a, b) => a - b); const loud = p[Math.floor(p.length * 0.92)] ?? 0, floor = p[Math.floor(p.length * 0.1)] ?? 0; if (loud < 0.004 || loud > 0.28 || loud < floor * 2) return 1; return Math.min(12, 0.4 / loud);
}

/** Morceau sous l'instant `t` : entre les repères, les coupes et les bords. */
export function pieceAt(f: VideoFile, t: number): Range | null { if (f.cuts.some(([a, b]) => t >= a && t < b)) return null; const e = [0, f.ms, ...(f.splits ?? []), ...f.cuts.flat()].sort((a, b) => a - b); let a = 0, b = f.ms; for (const x of e) if (x <= t) a = x; else { b = x; break; } return b - a >= 1 ? [a, b] : null; }

/** Règle la vitesse d'un passage ; les vitesses déjà posées dessous sont rognées, jamais superposées. */
export function setSpeed(f: VideoFile, a: number, b: number, k: number, uid: () => string): string | null {
  const o: Speed[] = []; for (const v of f.speeds) { if (v.b <= a || v.a >= b) { o.push(v); continue; } if (v.a < a) o.push({ ...v, b: a }); if (v.b > b) o.push({ ...v, id: uid(), a: b }); }
  let id: string | null = null; if (k !== 1) { id = uid(); o.push({ id, a, b, k }); } f.speeds = o.sort((x, y) => x.a - y.a); return id;
}
/** Sous-titres dans le temps de la vidéo finale, sans ceux qui tombent dans un passage coupé. */
/** Sous-titres de la vidéo finale ; le reste trop bref d'un sous-titre coupé n'est pas affiché. */
export function outCues(f: VideoFile): { start: number; end: number; text: string }[] { if (f.off.includes('cues')) return []; const P = plan(f), max = lengthOf(P); return [...f.cues.map(c => ({ start: toOut(f, c.t, P), end: Math.min(max, toOut(f, c.t + c.ms, P)), text: c.text.trim(), ms: c.ms })).filter(c => c.end - c.start >= Math.min(300, c.ms / 5)).map(({ ms: _, ...c }) => c), ...P.flatMap(g => (g.hold?.cues ?? []).map(c => ({ start: g.o + Math.min(g.d, c.t), end: g.o + Math.min(g.d, c.t + c.ms), text: c.text.trim() })))].filter(c => c.text && c.end - c.start >= 80).sort((a, b) => a.start - b.start); }
const stamp = (ms: number) => { const n = Math.round(ms), p = (v: number, l = 2) => String(v).padStart(l, '0'); return `${p(Math.floor(n / 3600000))}:${p(Math.floor(n / 60000) % 60)}:${p(Math.floor(n / 1000) % 60)}.${p(n % 1000, 3)}`; };
export const toVtt = (f: VideoFile) => 'WEBVTT\n\n' + outCues(f).map(c => `${stamp(c.start)} --> ${stamp(c.end)}\n${c.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n{2,}/g, '\n')}\n`).join('\n');
