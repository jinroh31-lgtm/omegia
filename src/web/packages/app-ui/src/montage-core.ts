// Montage : état du projet, annulation, lecture. Le son est calculé par tranches comme à l'export et donne l'heure ; les images le suivent.
import { activeAt, assetOf, endOf, frameAt, liftOf, Mixer, paintScene, speedOf, totalOf, trackOf, voiceLift, type Asset, type Clip, type Montage, type Pic, type Range } from '@loriot/video';
import { route } from './devices';
import { el } from './bridge';
import { image, sound, url } from './video-kit';
import { X } from './montage-labels';

/** État partagé par les panneaux de l'éditeur. */
export const S = {
  m: null as unknown as Montage, pos: 0, playing: false, rate: 1, sel: new Set<string>(), zoom: 0, tool: 'select' as 'select' | 'razor', range: null as Range | null, loop: false, dirty: false, msg: '', open: false, /** vrai pendant un geste : les panneaux ne sont pas redessinés */ drag: false,
  past: [] as string[], future: [] as string[], lift: null as string | null, hint: [] as Range[],
};
type Part = 'all' | 'time' | 'head' | 'side' | 'view' | 'status'; const hooks = new Map<Part, Set<() => void>>();
export const on = (p: Part, f: () => void) => { hooks.set(p, (hooks.get(p) ?? new Set()).add(f)); };
export const tell = (...p: Part[]) => { for (const x of p) hooks.get(x)?.forEach(f => f()); };
export const say = (t: string) => { S.msg = t; tell('status'); };
export const total = () => totalOf(S.m), picked = (): Clip[] => S.m.clips.filter(c => S.sel.has(c.id)), one = (): Clip | null => (S.sel.size === 1 ? picked()[0] ?? null : null);
export const frameMs = () => 1000 / S.m.fps;

// ---- modifications
let lastKey = '', lastAt = 0;
/** `key` : modifications rapprochées du même réglage, annulées d'un coup. */
export function change(fn: (m: Montage) => void, key = '') {
  const was = JSON.stringify(S.m), now = Date.now(); fn(S.m); if (JSON.stringify(S.m) === was) return false; if (!key || key !== lastKey || now - lastAt > 1500) push(was); lastKey = key; lastAt = now; S.future.length = 0; after(); return true;
}
export function push(was: string) { S.past.push(was); if (S.past.length > 200) S.past.shift(); lastKey = ''; }
export function after() { S.dirty = true; S.msg = ''; for (const id of [...S.sel]) if (!S.m.clips.some(c => c.id === id)) S.sel.delete(id); S.pos = Math.min(S.pos, total()); soundChanged(); tell('all'); draw(); }
export function step(back: boolean) { const a = back ? S.past : S.future, b = back ? S.future : S.past; if (!S.open || !a.length) return; b.push(JSON.stringify(S.m)); S.m = JSON.parse(a.pop()!) as Montage; lastKey = ''; after(); }
export function select(ids: Iterable<string>, add = false) { if (!add) S.sel.clear(); for (const i of ids) if (add && S.sel.has(i)) S.sel.delete(i); else S.sel.add(i); tell('all'); draw(); }

// ---- images
interface Reel { e: HTMLVideoElement; asset: string; clip: string; }
const reels = new Map<string, Reel>(), idle: Reel[] = [], pics = new Map<string, Pic | null>(); let painted = false;
const wanted = new WeakMap<HTMLMediaElement, number>();
const put = (e: HTMLMediaElement, ms: number, tol = 5) => { if (e.seeking && !S.playing) { wanted.set(e, ms); return; } wanted.delete(e); if (Math.abs(e.currentTime * 1000 - ms) > tol) e.currentTime = Math.max(0, ms) / 1000; };
export function film(src: string) { const e = el('video'); e.muted = true; e.playsInline = true; e.preload = 'auto'; e.addEventListener('loadeddata', draw); e.addEventListener('seeked', () => { const n = wanted.get(e); wanted.delete(e); if (n !== undefined && !S.playing) put(e, n); draw(); }); e.src = src; return e; }
function reel(c: Clip, a: Asset): HTMLVideoElement {
  let r = reels.get(c.id); if (r && r.asset === a.id) return r.e; const i = idle.findIndex(x => x.asset === a.id); r = i >= 0 ? idle.splice(i, 1)[0] : { e: film(url(a.ref)), asset: a.id, clip: c.id }; if (i < 0) r.e.addEventListener('error', () => say(X('missing', { f: a.name }))); r.clip = c.id; reels.set(c.id, r); return r.e;
}
/** Un lecteur par clip proche : le suivant attend déjà à sa première image, une coupe se lit donc sans saut. */
function prepare() {
  const m = S.m, t = S.pos, near = new Set<string>(); for (const c of m.clips) { const T = trackOf(m, c.tr), a = assetOf(m, c); if (T?.kind !== 'visual' || T.off || c.off || a?.kind !== 'video') continue; if (c.t < t + 2500 && endOf(c) > t - 1200) near.add(c.id); }
  for (const [id, r] of reels) if (!near.has(id)) { r.e.pause(); reels.delete(id); idle.push(r); } while (idle.length > 4) { const r = idle.shift()!; r.e.removeAttribute('src'); r.e.load(); } for (const id of near) { const c = m.clips.find(x => x.id === id)!; const e = reel(c, assetOf(m, c)!); if (c.t > t + 1) { e.pause(); put(e, (c.from ?? 0) + 1); } }
}
export const still = (ref: string): Pic | null => { if (!pics.has(ref)) { pics.set(ref, null); void image(ref).then(p => { pics.set(ref, p); if (!p) say(X('missing', { f: ref })); draw(); tell('side', 'time'); }); } return pics.get(ref) ?? null; };
/** Image d'un clip pour le dessin ; rien tant qu'elle n'est pas prête. */
export const source = (c: Clip): Pic | null => { const a = assetOf(S.m, c); if (!a) return null; if (a.kind === 'image') { const p = still(a.ref); if (p && !a.w) { a.w = p.w; a.h = p.h; } return p; } const e = reels.get(c.id)?.e; return e && e.readyState >= 2 && e.videoWidth ? { img: e, w: e.videoWidth, h: e.videoHeight } : null; };
/** Clips dont l'image est nécessaire maintenant. */
const needed = () => activeAt(S.m, Math.min(S.pos, Math.max(0, total() - 1))).flatMap(x => (x.prev ? [x.prev, x.c] : [x.c])).filter(c => assetOf(S.m, c)?.kind === 'video');
export function show() { if (!S.open) return; prepare(); const t = Math.min(S.pos, Math.max(0, total() - 1)); if (!S.playing) for (const c of needed()) put(reel(c, assetOf(S.m, c)!), frameAt(S.m, c, t) + 1); tell('head'); draw(); }
export const canvas = () => document.querySelector<HTMLCanvasElement>('.mt-cv');
export function draw() {
  const c = canvas(); if (!c || !S.open) return; const g = c.getContext('2d', { alpha: false })!, t = Math.min(S.pos, Math.max(0, total() - 0.5)); if (painted && needed().some(x => (reels.get(x.id)?.e.readyState ?? 0) < 2)) return; painted = true; g.setTransform(c.width / S.m.w, 0, 0, c.height / S.m.h, 0, 0); g.imageSmoothingQuality = 'high'; const z = !S.playing && one(); paintScene(g, S.m, t, source, { skip: z && z.kind === 'zoom' ? z.id : undefined }); tell('view');
}
export const repaint = () => { painted = false; draw(); };

// ---- se déplacer
export function goto(ms: number) { S.pos = Math.max(0, Math.min(total(), ms)); show(); if (S.playing) void run(); }
export function nudge(n: number) { if (S.playing) play(false); const f = frameMs(); goto(Math.round((Math.round(S.pos / f) + n) * f * 1000) / 1000); }
/** Bord suivant ou précédent : clips, repères, passage. */
export function jump(d: 1 | -1) { const l = [0, total(), ...S.m.clips.flatMap(c => [c.t, endOf(c)]), ...S.m.marks.map(k => k.t), ...(S.range ?? [])].sort((a, b) => a - b), t = d > 0 ? l.find(x => x > S.pos + 5) : l.reverse().find(x => x < S.pos - 5); if (t !== undefined) { if (S.playing) play(false); goto(t); } }

// ---- son
let actx: AudioContext | null = null, out: GainNode | null = null, meterN: AnalyserNode | null = null, mix: Mixer | null = null, mixKey = '', turn = 0, t0 = 0, p0 = 0, fed = 0, live = false, lag = 0, clockByPage = true, feeder = 0; const voices = new Set<AudioBufferSourceNode>(), raw = new Map<string, Promise<Float32Array[] | null>>();
let volume = 1; try { volume = Math.max(0, Math.min(1, Number(localStorage.getItem('omegia.ecoute') ?? 1))); } catch { /* sans mémoire */ }
export const loud = (v?: number) => { if (v !== undefined) { volume = v; if (out) out.gain.value = v; try { localStorage.setItem('omegia.ecoute', String(v)); } catch { /* sans mémoire */ } } return volume; };
export const reroute = () => { if (actx) void route(actx); };
const listen = async () => { if (!actx) { actx = new AudioContext({ latencyHint: 'interactive' }); out = actx.createGain(); out.gain.value = volume; meterN = actx.createAnalyser(); meterN.fftSize = 1024; out.connect(actx.destination); await route(actx); } if (actx.state !== 'running') await Promise.race([actx.resume(), new Promise(r => setTimeout(r, 500))]); return actx; };
/** Qualité d'écoute : pleine pour un montage courant, allégée quand les fichiers sont très longs (mémoire). */
const rateOf = () => { const s = S.m.assets.reduce((n, a) => n + (a.kind === 'image' ? 0 : a.ms), 0); return s < 18e5 ? 48000 : s < 54e5 ? 24000 : 12000; };
const soundKey = () => JSON.stringify([S.m.clips.filter(c => trackOf(S.m, c.tr)?.kind === 'audio').map(c => [c.t, c.ms, c.asset, c.from, c.k, c.vol, c.mute, c.env, c.duck, c.clean, c.fin, c.fout, c.off, c.tr]), S.m.tracks.filter(t => t.kind === 'audio').map(t => [t.id, t.off, t.solo]), S.m.assets.map(a => a.lift)]);
export const pcm = (ref: string, rate: number) => { const id = rate + ref; let p = raw.get(id); if (!p) { p = sound(ref, rate); raw.set(id, p); } return p; };
async function mixer(): Promise<Mixer> { const k = soundKey(); if (mix && k === mixKey) return mix; const x = await new Mixer(JSON.parse(JSON.stringify(S.m)) as Montage, pcm, rateOf()).open(); if (soundKey() !== k) return mixer(); mix = x; mixKey = k; if (x.missing.length) say(X('missing', { f: x.missing.join(', ') })); return x; }
let again = 0; function soundChanged() { if (!S.playing) return; window.clearTimeout(again); again = window.setTimeout(() => { if (S.playing) void run(); }, 180); }
function halt() { window.clearInterval(feeder); for (const v of voices) { try { v.stop(); } catch { /* pas commencée */ } v.disconnect(); } voices.clear(); live = false; }
/** Heure de la lecture : celle du son que l'on entend ; sans sortie de son, celle de la page. */
const time = () => (clockByPage ? p0 + Math.max(0, performance.now() - t0) * S.rate : p0 + Math.max(0, actx!.currentTime - t0 - lag) * 1000);
const stopAt = () => (S.range && S.loop ? S.range[1] : total());
async function run() {
  const me = ++turn; halt(); const wait = window.setTimeout(() => { if (me === turn && S.playing) say(X('mixing')); }, 300); let x: Mixer | null = null, c: AudioContext | null = null; try { [x, c] = await Promise.all([mixer(), listen()]); } catch (e) { console.warn(e); } window.clearTimeout(wait); if (S.msg === X('mixing')) say(''); if (me !== turn || !S.playing) return;
  p0 = S.pos; if (x && !x.empty && c?.state === 'running' && out && S.rate === 1) {
    clockByPage = false; const R = rateOf(), n = Math.round(R * 0.25); t0 = c.currentTime + 0.08; lag = Math.min(0.4, c.outputLatency || c.baseLatency || 0); fed = Math.round((p0 * R) / 1000); const from = fed, end = Math.round((stopAt() * R) / 1000);
    const feed = () => { while (fed < end && (fed - from) / R + t0 < c.currentTime + 1.2) { const k = Math.min(n, end - fed), d = x.chunk(fed, k), b = new AudioBuffer({ length: k, sampleRate: R, numberOfChannels: 2 }); d.forEach((q, i) => b.copyToChannel(q as Float32Array<ArrayBuffer>, i)); const v = c.createBufferSource(); v.buffer = b; v.connect(out!); if (meterN) v.connect(meterN); v.start(t0 + (fed - from) / R); voices.add(v); v.addEventListener('ended', () => voices.delete(v)); fed += k; } }; feed(); feeder = window.setInterval(feed, 120);
  } else { if (x && !x.empty && c && c.state !== 'running') say(X('noOut')); clockByPage = true; t0 = performance.now(); } live = true;
}
/** Niveau de sortie, de 0 à 1. */
export function level(): number { if (!meterN || !live || clockByPage) return 0; const d = new Float32Array(1024); meterN.getFloatTimeDomainData(d); let p = 0; for (const v of d) p = Math.max(p, Math.abs(v)); return p; }
export function play(go: boolean, rate = 1) { if (!S.open || (go && total() < 50)) return; if (go && S.loop && S.range && (S.pos < S.range[0] || S.pos >= S.range[1] - 30)) S.pos = S.range[0]; if (go && S.pos >= total() - 30) S.pos = 0; const was = S.playing; S.playing = go; S.rate = rate; turn++; if (go) { prepare(); void run(); } else { halt(); for (const r of reels.values()) { r.e.pause(); r.e.playbackRate = 1; } if (was) nudge0(); } tell('head', 'status'); }
/** À l'arrêt, la tête se pose sur une image entière. */
function nudge0() { const f = frameMs(); S.pos = Math.min(total(), Math.round(Math.round(S.pos / f) * f * 1000) / 1000); show(); }
const jumped = new WeakMap<HTMLVideoElement, number>();
/** Fait suivre une image à l'heure du son : petite avance ou petit retard rattrapés en vitesse, saut seulement s'il est grand. */
function chase(e: HTMLVideoElement, ms: number, k: number) { if (e.seeking) return; const d = e.currentTime * 1000 - ms, n = performance.now(), far = Math.abs(d); if (far > 1500 || (far > 260 && n - (jumped.get(e) ?? 0) > 1200)) { jumped.set(e, n); e.currentTime = Math.max(0, ms + 80 * k) / 1000; } else e.playbackRate = Math.max(0.1, Math.min(16, far < 18 ? k : k * (1 - Math.max(-0.35, Math.min(0.35, d / 500))))); if (e.paused && !e.ended) void e.play().catch(() => undefined); }
let looked = 0; function tick() {
  if (S.open && S.playing && live) { const end = stopAt(); S.pos = Math.min(end, time()); const n = performance.now(); if (n - looked > 250) { looked = n; prepare(); } const now = new Set<string>(); for (const c of needed()) { now.add(c.id); const e = reel(c, assetOf(S.m, c)!), ms = frameAt(S.m, c, S.pos); if (c.hold || S.pos >= endOf(c) + 3000) { e.pause(); put(e, ms, 40); } else chase(e, ms, speedOf(c) * S.rate); } for (const [id, r] of reels) if (!now.has(id) && !r.e.paused) r.e.pause();
    if (S.pos >= end - 1) { if (S.loop && S.range) { S.pos = S.range[0]; void run(); } else { S.pos = end; play(false); } } tell('head'); draw(); } requestAnimationFrame(tick);
} tick();

// ---- ondes
export interface Wave { x: Float32Array; top: Float32Array }
export const waves = new Map<string, Wave | null>(); const asked = new Set<string>();
/** Onde à 8 kHz d'un fichier et ses maxima toutes les 10 ms. */
export function waveOf(a: Asset): Wave | null { if (!asked.has(a.ref)) { asked.add(a.ref); const file = S.m.id; void sound(a.ref, 8000).then(d => { if (S.m.id !== file) return; if (!d) { waves.set(a.ref, null); if (a.kind === 'audio') say(X('missing', { f: a.name })); return; } const x = d[0], top = new Float32Array(Math.ceil(x.length / 80)); for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]), k = (i / 80) | 0; if (v > top[k]) top[k] = v; } waves.set(a.ref, { x, top }); const l = S.m.assets.find(q => q.id === a.id); if (l && l.lift === undefined && l.role) l.lift = Math.round((l.role === 'sys' ? liftOf(d) : voiceLift(d, 8000)) * 100) / 100; tell('time', 'side'); }); } return waves.get(a.ref) ?? null; }

export function openProject(m: Montage) {
  play(false); for (const r of [...reels.values(), ...idle]) { r.e.pause(); r.e.removeAttribute('src'); } reels.clear(); idle.length = 0; pics.clear(); raw.clear(); waves.clear(); asked.clear(); Mixer.cache.clear(); mix = null; mixKey = ''; painted = false; Object.assign(S, { m, pos: 0, rate: 1, zoom: 0, tool: 'select', range: null, loop: false, past: [], future: [], hint: [], open: true }); S.sel.clear();
}
export function closeProject() { if (S.open) play(false); S.open = false; }
/** Coupe l'écoute pendant qu'on enregistre une voix, sans toucher au réglage du volume. */
export const hush = (q: boolean) => { if (out) out.gain.value = q ? 0 : volume; else if (q) void listen().then(() => { if (out) out.gain.value = 0; }); };
