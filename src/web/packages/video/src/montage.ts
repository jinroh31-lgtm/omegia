// Montage à pistes : des clips posés sur des pistes, dans le temps de la vidéo finale. Les fichiers d'origine ne sont jamais modifiés.
import { lengthOf, merge, normalize, notesOf, plan, toOut, type Crop, type Input, type Range, type SourceKind, type TransKind, type VideoFile } from './types';

export interface Asset { id: string; ref: string; kind: 'video' | 'audio' | 'image'; name: string; ms: number; w?: number; h?: number; /** la vidéo contient du son */ sound?: boolean; role?: SourceKind; /** remontée automatique du niveau */ lift?: number }
/** La première piste est au-dessus des autres à l'image. */
export interface MTrack { id: string; kind: 'visual' | 'audio' | 'cues'; name?: string; role?: 'screen' | 'cam' | 'notes' | 'zoom' | 'voice' | 'sys' | 'music'; off?: boolean; lock?: boolean; solo?: boolean; tall?: number }
export type ClipKind = 'media' | 'title' | 'text' | 'num' | 'arrow' | 'line' | 'box' | 'oval' | 'mark' | 'click' | 'key' | 'spot' | 'blur' | 'zoom' | 'cue';
export interface Pose { x: number; y: number; w: number; rot: number; op: number }
/** Image clé : `t` compté depuis le début du clip. */
export interface Key extends Pose { t: number }
export interface Look { bright?: number; contrast?: number; sat?: number; hue?: number; blur?: number; gray?: number }
export interface Chroma { color: string; tol: number; soft: number }
export type Move = 'none' | 'fade' | 'rise' | 'left' | 'zoom' | 'pop';
export type Turn = TransKind | 'slide' | 'zoom' | 'iris';
export interface Clip {
  id: string; tr: string; t: number; ms: number; kind: ClipKind; name?: string; /** clips qui bougent ensemble */ link?: string; off?: boolean;
  asset?: string; /** début lu dans le fichier */ from?: number; /** vitesse */ k?: number; /** arrêt sur image */ hold?: boolean;
  // image : centre et largeur en fraction de la vidéo ; sans largeur, l'image tient tout entière
  x?: number; y?: number; w?: number; h?: number; rot?: number; op?: number; crop?: Crop; turn?: number; flip?: boolean; shape?: 'round' | 'square'; radius?: number; border?: number; color?: string; shadow?: boolean; look?: Look; chroma?: Chroma; keys?: Key[];
  // flèche, ligne : départ
  x2?: number; y2?: number;
  text?: string; size?: number; ink?: string; bg?: string; align?: 'left' | 'center' | 'right'; bold?: boolean; italic?: boolean; font?: string;
  enter?: Move; leave?: Move; trans?: { kind: Turn; ms: number };
  // son
  vol?: number; mute?: boolean; /** points de volume, comptés depuis le début du clip */ env?: { t: number; v: number }[]; /** baisse quand une voix parle */ duck?: boolean; clean?: number;
  /** fondus d'entrée et de sortie : image et son */ fin?: number; fout?: number;
  /** zoom : grossissement */ zk?: number;
}
export interface Marker { id: string; t: number; name: string }
export interface Montage {
  format: 'omegia.video'; version: 2; id: string; title: string; w: number; h: number; fps: number; bg: string; color: string; assets: Asset[]; tracks: MTrack[]; clips: Clip[]; marks: Marker[];
  cueStyle: { size: number; pos: 'bottom' | 'top'; bg: number; ink: string }; burn: boolean; /** réglage : refermer les vides */ ripple: boolean; snap: boolean;
}
export const emptyMontage = (id: string, title: string): Montage => ({ format: 'omegia.video', version: 2, id, title, w: 1920, h: 1080, fps: 30, bg: '#101a1c', color: '#006a67', assets: [], tracks: [{ id: 'T1', kind: 'visual' }, { id: 'A1', kind: 'audio' }], clips: [], marks: [], cueStyle: { size: 1, pos: 'bottom', bg: 0.85, ink: '#ffffff' }, burn: true, ripple: true, snap: true });

const EPS = 0.5; let seq = 0; export const newId = (p = 'c') => p + (Date.now() % 1e9).toString(36) + (++seq).toString(36) + Math.floor(Math.random() * 1296).toString(36);
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
export const endOf = (c: Clip) => c.t + c.ms;
/** Durée de la vidéo : une musique plus longue que les images s'arrête avec elles. */
export const totalOf = (m: Montage) => { let a = 0, b = 0; for (const c of m.clips) { b = Math.max(b, endOf(c)); if (solid(m, c) || (c.link && c.kind === 'media')) a = Math.max(a, endOf(c)); } return a || b; };
export const assetOf = (m: Montage, c: Clip) => (c.asset ? m.assets.find(a => a.id === c.asset) : undefined);
export const trackOf = (m: Montage, id: string) => m.tracks.find(t => t.id === id);
export const lockedIn = (m: Montage, c: Clip) => !!trackOf(m, c.tr)?.lock;
export const onTrack = (m: Montage, id: string) => m.clips.filter(c => c.tr === id).sort((a, b) => a.t - b.t);
/** Fait partie de la prise principale : son retrait laisse un trou, à l'inverse d'une annotation ou d'une musique. */
const solid = (m: Montage, c: Clip) => (c.kind === 'media' || c.kind === 'title') && trackOf(m, c.tr)?.kind === 'visual';
/** Son libre (musique, bruitage) : jamais découpé par une coupe faite ailleurs. */
const loose = (m: Montage, c: Clip) => trackOf(m, c.tr)?.kind === 'audio' && !c.link;
/** Les clips choisis et ceux qui leur sont liés, sans les pistes verrouillées. */
export function family(m: Montage, ids: Iterable<string>): Clip[] { const s = new Set(ids), l = new Set(m.clips.filter(c => s.has(c.id) && c.link).map(c => c.link!)); return m.clips.filter(c => (s.has(c.id) || (c.link && l.has(c.link))) && !lockedIn(m, c)); }
export const speedOf = (c: Clip) => (c.hold ? 0 : c.k ?? 1);
/** Instant de la vidéo → instant du fichier. */
export const srcAt = (c: Clip, t: number) => (c.from ?? 0) + (t - c.t) * speedOf(c);
/** Partie du fichier encore disponible avant et après le clip, en temps de la vidéo. */
export function handles(m: Montage, c: Clip): [number, number] { const a = assetOf(m, c); if (!a || a.kind === 'image' || c.hold) return [Infinity, Infinity]; const k = speedOf(c); return [(c.from ?? 0) / k, Math.max(0, (a.ms - (c.from ?? 0)) / k - c.ms)]; }

/** Coupe un clip en deux ; rend la partie droite. */
function halve(m: Montage, c: Clip, t: number): Clip | null {
  const d = t - c.t; if (d < 10 || c.ms - d < 10) return null; const r = { ...copy(c), id: newId(), t, ms: c.ms - d }; if (c.asset && !c.hold) r.from = (c.from ?? 0) + d * speedOf(c); c.ms = d; delete c.fout; delete r.fin; delete r.trans; delete c.leave; delete r.enter;
  if (c.keys) { const at = poseAt(c, d); r.keys = [{ t: 0, ...at }, ...c.keys.filter(k => k.t > d).map(k => ({ ...k, t: k.t - d }))]; c.keys = [...c.keys.filter(k => k.t < d), { t: d, ...at }]; }
  if (c.env) { const v = envAt(c, d); r.env = [{ t: 0, v }, ...c.env.filter(k => k.t > d).map(k => ({ ...k, t: k.t - d }))]; c.env = [...c.env.filter(k => k.t < d), { t: d, v }]; } m.clips.push(r); return r;
}
/** Scinde à l'instant `t` : les clips donnés, ou toute la prise. Les deux moitiés restent liées chacune de leur côté. Rend les clips de droite. */
export function split(m: Montage, t: number, ids?: Iterable<string>): string[] {
  const L = (ids ? family(m, ids) : m.clips.filter(c => (c.kind === 'media' || c.kind === 'title') && !loose(m, c) && !lockedIn(m, c))).filter(c => t > c.t + 10 && t < endOf(c) - 10), out: string[] = [], map = new Map<string, string>();
  for (const c of L) { const r = halve(m, c, t); if (!r) continue; if (r.link) { if (!map.has(r.link)) map.set(r.link, newId('L')); r.link = map.get(r.link); } out.push(r.id); } return out;
}
/** Décale tout ce qui commence à partir de `from`, sauf les pistes verrouillées. */
function shift(m: Montage, from: number, by: number, but?: Set<string>) { for (const c of m.clips) if (c.t >= from - EPS && !lockedIn(m, c) && !but?.has(c.id)) c.t = Math.max(0, c.t + by); for (const k of m.marks) if (k.t >= from - EPS) k.t = Math.max(0, k.t + by); }
/** Ouvre un vide de `ms` à l'instant `t`. */
export function openGap(m: Montage, t: number, ms: number) { split(m, t); shift(m, t, ms, new Set(m.clips.filter(c => loose(m, c) && c.t <= t + EPS).map(c => c.id))); }
/** Retire le passage [a, b] de toutes les pistes déverrouillées ; `close` : referme le vide. Une musique posée à part n'est pas coupée. */
export function cutRange(m: Montage, a: number, b: number, close = true) {
  if (b - a < 1) return; const cut = new Set(m.clips.filter(c => c.link && !lockedIn(m, c) && !loose(m, c) && c.t < b && endOf(c) > a).map(c => c.link!)); for (const c of [...m.clips]) if (!lockedIn(m, c) && !loose(m, c)) { if (a > c.t && a < endOf(c)) halve(m, c, a); }
  for (const c of [...m.clips]) if (!lockedIn(m, c) && !loose(m, c) && b > c.t && b < endOf(c)) halve(m, c, b);
  m.clips = m.clips.filter(c => lockedIn(m, c) || (loose(m, c) ? !(close && c.t >= a - EPS && endOf(c) <= b + EPS) : !(c.t >= a - 10 && endOf(c) <= b + 10 && endOf(c) > a + EPS && c.t < b - EPS))); relink(m, cut);
  if (close) { for (const c of m.clips) if (loose(m, c) && !lockedIn(m, c) && c.t > a && c.t < b) c.t = b; m.marks = m.marks.filter(k => k.t < a || k.t >= b); shift(m, b, a - b); }
}
/** Après des découpes, les morceaux d'un même côté restent liés entre eux seulement. */
function relink(m: Montage, only: Set<string>) { const G = new Map<string, Clip[]>(); for (const c of m.clips) if (c.link && only.has(c.link)) G.set(c.link, [...(G.get(c.link) ?? []), c]); for (const l of G.values()) { l.sort((a, b) => a.t - b.t); let end = -1, id = l[0].link!, first = true; for (const c of l) { if (c.t >= end - EPS && !first) id = newId('L'); first = false; c.link = id; end = Math.max(end, endOf(c)); } } }
/** Plages sans aucune image de la prise principale, avant la fin de la vidéo. */
export function holes(m: Montage): Range[] { const o: Range[] = [], T = totalOf(m); let p = 0; for (const c of m.clips.filter(c => solid(m, c)).sort((a, b) => a.t - b.t)) { if (c.t > p + EPS) o.push([p, c.t]); p = Math.max(p, endOf(c)); } if (p && T > p + EPS && p > 0) o.push([p, T]); return o; }
/** Supprime des clips ; `close` : si cela laisse un trou à l'image, il est refermé sur toutes les pistes. */
export function erase(m: Montage, ids: Iterable<string>, close = m.ripple) {
  const L = family(m, ids), S = new Set(L.map(c => c.id)), main = L.filter(c => solid(m, c)); m.clips = m.clips.filter(c => !S.has(c.id)); if (!close) return;
  const kept = m.clips.filter(c => solid(m, c)); for (const g of merge(main.map(c => [c.t, endOf(c)] as Range)).reverse()) { let free: Range[] = [g]; for (const c of kept) free = free.flatMap(([x, y]) => (endOf(c) <= x || c.t >= y ? [[x, y] as Range] : [[x, c.t] as Range, [endOf(c), y] as Range].filter(q => q[1] - q[0] > EPS))); for (const [x, y] of free.reverse()) cutRange(m, x, y, true); }
}
const room = (m: Montage, tr: string, t: number, ms: number, but: Set<string>) => !m.clips.some(c => c.tr === tr && !but.has(c.id) && c.t < t + ms - EPS && endOf(c) > t + EPS);
/** Piste libre pour un clip : celle demandée, sinon une voisine du même genre, sinon une nouvelle. */
export function laneFor(m: Montage, kind: MTrack['kind'], t: number, ms: number, want?: string, but = new Set<string>()): string {
  const L = m.tracks.filter(x => x.kind === kind && !x.lock), w = want ? L.findIndex(x => x.id === want) : -1; if (w >= 0 && room(m, want!, t, ms, but)) return want!;
  const near = (kind === 'visual' ? L.slice(0, w < 0 ? undefined : w).reverse() : L.slice(w + 1)).find(x => room(m, x.id, t, ms, but) && !x.role); if (near) return near.id;
  return addTrack(m, kind, w >= 0 ? (kind === 'visual' ? m.tracks.findIndex(x => x.id === want) : m.tracks.findIndex(x => x.id === want) + 1) : undefined);
}
export function addTrack(m: Montage, kind: MTrack['kind'], at?: number, o: Partial<MTrack> = {}): string { const id = newId('T'), i = at ?? (kind === 'visual' ? m.tracks.findIndex(x => x.kind === 'visual') : kind === 'cues' ? 0 : m.tracks.length); m.tracks.splice(i < 0 ? 0 : i, 0, { id, kind, ...o }); return id; }
const kindNeeded = (m: Montage, c: Clip): MTrack['kind'] => trackOf(m, c.tr)?.kind ?? (c.kind === 'cue' ? 'cues' : 'visual');
/** Déplace des clips de `dt`, et de `up` pistes pour le clip `lead`. En refermant les vides, un clip de la prise lâché sur un autre s'insère entre ses voisins ; sinon il passe sur une piste libre. */
export function move(m: Montage, ids: Iterable<string>, dt: number, to?: { lead: string; tr: string }, close = m.ripple): void {
  const L = family(m, ids); if (!L.length) return; const S = new Set(L.map(c => c.id)), t0 = Math.min(...L.map(c => c.t)); dt = Math.max(-t0, dt); const lead = to && L.find(c => c.id === to.lead), from = lead?.tr, dest = to && trackOf(m, to.tr); if (lead && dest && !dest.lock && dest.kind === kindNeeded(m, lead)) lead.tr = dest.id;
  const main = L.filter(c => solid(m, c)); if (close && main.length && !(lead && lead.tr !== from)) {
    // réordonner : retirer le bloc, refermer, puis ouvrir sa place à la jointure la plus proche
    const a = Math.min(...main.map(c => c.t)), b = Math.max(...main.map(endOf)), rest = m.clips.filter(c => !S.has(c.id));
    if (!rest.some(c => solid(m, c) && c.t < b - EPS && endOf(c) > a + EPS)) { const free = rest.filter(c => loose(m, c)).map(c => [c, c.t] as [Clip, number]); m.clips = rest.filter(c => !loose(m, c)); cutRange(m, a, b, true); let best = 0, d = Infinity; for (const e of [0, ...onTrack(m, main[0].tr).filter(c => solid(m, c)).flatMap(c => [c.t, endOf(c)])]) { const g = Math.abs(e - a - dt); if (g < d) { d = g; best = e; } } openGap(m, best, b - a); for (const c of L) c.t = Math.max(0, c.t + best - a); m.clips.push(...L, ...free.map(([c, t]) => { c.t = t; return c; })); settle(m, S); return; }
  }
  for (const c of L) c.t += dt; settle(m, S);
}
/** Aucun clip n'en recouvre un autre : ceux qu'on vient de poser changent de piste s'il le faut. */
function settle(m: Montage, S: Set<string>) { for (const c of m.clips.filter(x => S.has(x.id))) { if (room(m, c.tr, c.t, c.ms, new Set([c.id]))) continue; c.tr = laneFor(m, kindNeeded(m, c), c.t, c.ms, c.tr, new Set([c.id])); } }
/** Tire un bord d'un clip. En refermant les vides, la suite de la vidéo suit quand le clip appartient à la prise. */
export function trim(m: Montage, id: string, edge: 'a' | 'b', dt: number, close = m.ripple): void {
  const me = m.clips.find(c => c.id === id); if (!me || lockedIn(m, me)) return; const L = family(m, [id]).filter(c => Math.abs(edge === 'a' ? c.t - me.t : endOf(c) - endOf(me)) < 60), main = close && L.some(c => solid(m, c)); let lo = -Infinity, hi = Infinity;
  for (const c of L) { const [h0, h1] = handles(m, c); if (edge === 'a') { lo = Math.max(lo, -h0); hi = Math.min(hi, c.ms - 50); if (!main) { lo = Math.max(lo, -c.t); const p = onTrack(m, c.tr).filter(o => endOf(o) <= c.t + EPS && o !== c).pop(); if (p) lo = Math.max(lo, endOf(p) - c.t); } } else { hi = Math.min(hi, h1); lo = Math.max(lo, 50 - c.ms); if (!main) { const n = onTrack(m, c.tr).find(o => o.t >= endOf(c) - EPS && o !== c); if (n) hi = Math.min(hi, n.t - endOf(c)); } } }
  dt = Math.max(lo, Math.min(hi, dt)); if (Math.abs(dt) < 0.01) return; const S = new Set(L.map(c => c.id)), end = endOf(me), start = me.t;
  for (const c of L) { if (edge === 'a') { if (c.asset && !c.hold) c.from = (c.from ?? 0) + dt * speedOf(c); c.ms -= dt; if (!main) c.t += dt; if (c.keys) c.keys = c.keys.map(k => ({ ...k, t: k.t - dt })); if (c.env) c.env = c.env.map(k => ({ ...k, t: k.t - dt })); } else c.ms += dt; fit(c); }
  if (main) { if (edge === 'a') { for (const c of m.clips) if (!S.has(c.id) && !lockedIn(m, c) && c.t >= start - EPS && (c.t >= end - EPS || !solid(m, c))) c.t = Math.max(c.t < end - EPS ? start : 0, c.t - dt); for (const k of m.marks) if (k.t > start) k.t = Math.max(start, k.t - dt); } else { if (dt < 0) { for (const c of m.clips) if (!S.has(c.id) && !lockedIn(m, c) && c.t >= end + dt - EPS && c.t < end - EPS) c.t = end; } shift(m, end, dt, S); } settle(m, new Set(m.clips.map(c => c.id))); }
}
const fit = (c: Clip) => { if (c.fin) c.fin = Math.min(c.fin, c.ms); if (c.fout) c.fout = Math.min(c.fout, c.ms); if (c.trans) c.trans.ms = Math.min(c.trans.ms, c.ms); };
/** Change la vitesse ; la suite se cale quand le clip appartient à la prise. */
export function setRate(m: Montage, id: string, k: number, close = m.ripple): void {
  const me = m.clips.find(c => c.id === id); if (!me || me.hold) return; const L = family(m, [id]).filter(c => c.asset && !c.hold), main = close && L.some(c => solid(m, c)), end = endOf(me), S = new Set(L.map(c => c.id)), r = speedOf(me) / k; for (const c of L) { const a = assetOf(m, c); if (a?.kind === 'image') continue; c.ms *= r; c.t = me.t + (c.t - me.t) * r; c.k = k; if (c.k === 1) delete c.k; if (c.keys) c.keys = c.keys.map(q => ({ ...q, t: q.t * r })); if (c.env) c.env = c.env.map(q => ({ ...q, t: q.t * r })); fit(c); }
  if (main) shift(m, end, endOf(me) - end, S); settle(m, new Set(m.clips.map(c => c.id)));
}
/** Arrêt sur image à l'instant `t` : la prise s'arrête `ms`, puis reprend. */
export function freeze(m: Montage, t: number, ms: number): string | null {
  const on = m.clips.filter(c => solid(m, c) && c.asset && !c.hold && !lockedIn(m, c) && t >= c.t && t < endOf(c)); if (!on.length) return null; const link = newId('L'), base = on.map(c => { const { trans: _, keys: _k, fin: _i, fout: _o, link: _l, ...x } = copy(c); return { ...x, ...(c.keys ? poseAt(c, t - c.t) : {}), id: newId(), t, ms, from: srcAt(c, t), hold: true, ...(on.length > 1 ? { link } : {}) } as Clip; }); openGap(m, t, ms); m.clips.push(...base); return base[base.length - 1].id;
}
export const unlink = (m: Montage, ids: Iterable<string>) => { for (const c of family(m, ids)) delete c.link; };
export const linkUp = (m: Montage, ids: Iterable<string>) => { const id = newId('L'); for (const c of family(m, ids)) c.link = id; };
/** Copie des clips à l'instant `t` : dans la prise si l'original en fait partie, sinon sur une piste libre. */
export function paste(m: Montage, list: Clip[], t: number, insert = m.ripple): string[] {
  if (!list.length) return []; const t0 = Math.min(...list.map(c => c.t)), links = new Map<string, string>(), L = list.map(c => { const n = { ...copy(c), id: newId(), t: t + c.t - t0 }; if (n.link) { if (!links.has(n.link)) links.set(n.link, newId('L')); n.link = links.get(n.link); } if (!trackOf(m, n.tr)) n.tr = m.tracks.find(x => x.kind === (n.kind === 'cue' ? 'cues' : 'visual'))?.id ?? addTrack(m, n.kind === 'cue' ? 'cues' : 'visual'); return n; });
  const main = L.filter(c => solid(m, c)); if (insert && main.some(c => !room(m, c.tr, c.t, c.ms, new Set()))) openGap(m, t, Math.max(...main.map(endOf)) - t); m.clips.push(...L); settle(m, new Set(L.map(c => c.id))); return L.map(c => c.id);
}
/** Pose un média : une vidéo avec du son donne deux clips liés. */
export function placeAsset(m: Montage, a: Asset, t: number, want?: string, insert = m.ripple): string[] {
  if (!m.assets.some(x => x.id === a.id)) m.assets.push(a); const first = !m.clips.some(c => c.kind === 'media' && trackOf(m, c.tr)?.kind === 'visual'); if (first && a.kind !== 'audio' && a.w && a.h && !totalOf(m)) { m.w = a.w & ~1; m.h = a.h & ~1; }
  const ms = a.kind === 'image' ? 5000 : a.ms, link = a.kind === 'video' && a.sound ? newId('L') : undefined, out: Clip[] = [], T = want ? trackOf(m, want) : undefined, vis = m.tracks.filter(x => x.kind === 'visual' && !x.lock && !['notes', 'zoom', 'cam'].includes(x.role ?? '')), aud = m.tracks.filter(x => x.kind === 'audio' && !x.lock);
  if (a.kind !== 'audio') out.push({ id: newId(), tr: T?.kind === 'visual' && !T.lock ? T.id : vis.find(x => x.role === 'screen')?.id ?? vis[vis.length - 1]?.id ?? addTrack(m, 'visual'), t, ms, kind: 'media', asset: a.id, from: 0, link });
  if (a.kind === 'audio' || link) out.push({ id: newId(), tr: T?.kind === 'audio' && !T.lock ? T.id : (a.kind === 'audio' ? aud.find(x => x.role === 'music') ?? aud.find(x => !x.role) : aud.find(x => !x.role))?.id ?? addTrack(m, 'audio', undefined, a.kind === 'audio' ? { role: 'music' } : {}), t, ms, kind: 'media', asset: a.id, from: 0, link, vol: 1 });
  const v = out.find(c => solid(m, c)); if (v && insert && !room(m, v.tr, t, ms, new Set())) { const E = [0, ...onTrack(m, v.tr).flatMap(c => [c.t, endOf(c)])], near = E.reduce((p, e) => (Math.abs(e - t) < Math.abs(p - t) ? e : p), t); openGap(m, near, ms); for (const c of out) c.t = near; }
  m.clips.push(...out.map(c => { if (!c.link) delete c.link; return c; })); settle(m, new Set(out.map(c => c.id))); return out.map(c => c.id);
}

// ---- images clés, volume
export const fitW = (m: Montage, c: Clip): number => { const a = assetOf(m, c), k = c.crop ?? { w: 1, h: 1 }; if (!a?.w || !a.h) return 1; const side = ((c.turn ?? 0) / 90) % 2 === 1, w = a.w * k.w, h = a.h * k.h, r = c.shape ? 1 : side ? h / w : w / h; return Math.min(1, (r * m.h) / m.w); };
const base = (c: Clip): Pose => ({ x: c.x ?? 0.5, y: c.y ?? 0.5, w: c.w ?? -1, rot: c.rot ?? 0, op: c.op ?? 1 });
const soft = (p: number) => p * p * (3 - 2 * p);
/** Position, taille, rotation et opacité à `d` ms du début du clip. `w` = −1 : ajustée à la vidéo. */
export function poseAt(c: Clip, d: number): Pose { const K = c.keys; if (!K?.length) return base(c); if (d <= K[0].t) { const { t: _, ...p } = K[0]; return p; } const l = K[K.length - 1]; if (d >= l.t) { const { t: _, ...p } = l; return p; } let i = 0; while (K[i + 1].t < d) i++; const a = K[i], b = K[i + 1], p = soft((d - a.t) / Math.max(1, b.t - a.t)), q = (n: 'x' | 'y' | 'w' | 'rot' | 'op') => a[n] + (b[n] - a[n]) * p; return { x: q('x'), y: q('y'), w: q('w'), rot: q('rot'), op: q('op') }; }
/** Change la position : sur l'image clé la plus proche de `d`, ou pour tout le clip s'il n'est pas animé. */
export function setPose(m: Montage, c: Clip, d: number, p: Partial<Pose>) { if (!c.keys?.length) { if (p.x !== undefined) c.x = p.x; if (p.y !== undefined) c.y = p.y; if (p.w !== undefined) c.w = p.w; if (p.rot !== undefined) c.rot = p.rot; if (p.op !== undefined) c.op = p.op; return; } const k = c.keys.find(x => Math.abs(x.t - d) < 20); if (k) Object.assign(k, p); else { const n = { t: Math.round(d), ...poseAt(c, d), ...p }; if (n.w < 0) n.w = fitW(m, c); c.keys = [...c.keys, n].sort((a, b) => a.t - b.t); } }
export function addKey(m: Montage, c: Clip, d: number) { const p = poseAt(c, d); if (p.w < 0) p.w = c.kind === 'media' ? fitW(m, c) : 0.3; const k = { t: Math.round(Math.max(0, Math.min(c.ms, d))), ...p }; c.keys = [...(c.keys ?? []).filter(x => Math.abs(x.t - k.t) > 20), k].sort((a, b) => a.t - b.t); }
export function envAt(c: Clip, d: number): number { const E = c.env; if (!E?.length) return 1; if (d <= E[0].t) return E[0].v; const l = E[E.length - 1]; if (d >= l.t) return l.v; let i = 0; while (E[i + 1].t < d) i++; const a = E[i], b = E[i + 1]; return a.v + ((b.v - a.v) * (d - a.t)) / Math.max(1, b.t - a.t); }

// ---- silences
/** Passages sans parole d'un son : niveau comparé à celui de la voix elle-même. `top` : maxima toutes les 10 ms. */
export function silences(top: Float32Array, o: { min: number; keep: number; level?: number }): Range[] {
  const s = [...top].sort((a, b) => a - b), loud = s[Math.floor(s.length * 0.92)] ?? 0, floor = s[Math.floor(s.length * 0.1)] ?? 0; if (loud < 0.002) return []; const T = Math.max(floor * 1.6, loud * (o.level ?? 0.09)), out: Range[] = []; let a = -1; const end = (i: number) => { if (a >= 0) { const x = a * 10 + (a ? o.keep : 0), y = i * 10 - (i < top.length ? o.keep : 0); if (i * 10 - a * 10 >= o.min && y - x > 60) out.push([x, y]); } a = -1; };
  for (let i = 0; i < top.length; i++) { if (top[i] < T) { if (a < 0) a = i; } else if (a >= 0) { let n = 0; for (let j = i; j < Math.min(top.length, i + 5); j++) if (top[j] >= T) n++; if (n >= 3) end(i); } } end(top.length); return out;
}

// ---- lecture d'un projet
const num = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d);
const KINDS: ClipKind[] = ['media', 'title', 'text', 'num', 'arrow', 'line', 'box', 'oval', 'mark', 'click', 'key', 'spot', 'blur', 'zoom', 'cue'];
export function openMontage(x: unknown): Montage { const o = (x ?? {}) as Partial<Montage> & { version?: number }; return o.version === 2 ? tidy(o as Partial<Montage>) : fromCapture(normalize(o as unknown as Partial<VideoFile>)); }
export function tidy(x: Partial<Montage>): Montage {
  const d = emptyMontage(x.id ?? newId('v'), x.title ?? ''), m: Montage = { ...d, ...x, version: 2, cueStyle: { ...d.cueStyle, ...x.cueStyle } }; m.w = num(m.w, 16, 7680, 1920) & ~1; m.h = num(m.h, 16, 7680, 1080) & ~1; m.fps = [24, 25, 30, 50, 60].includes(m.fps) ? m.fps : 30; const hex = (c: unknown, e: string) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : e); m.bg = hex(m.bg, d.bg); m.color = hex(m.color, d.color); m.assets = (Array.isArray(x.assets) ? x.assets : []).filter(a => a?.id && a.ref); m.tracks = (Array.isArray(x.tracks) ? x.tracks : d.tracks).filter(t => t?.id && ['visual', 'audio', 'cues'].includes(t.kind)); if (!m.tracks.length) m.tracks = d.tracks;
  m.clips = (Array.isArray(x.clips) ? x.clips : []).filter(c => c?.id && KINDS.includes(c.kind) && Number.isFinite(c.t) && Number.isFinite(c.ms) && c.ms > 0 && m.tracks.some(t => t.id === c.tr) && (c.kind !== 'media' || m.assets.some(a => a.id === c.asset))).map(c => ({ ...c, t: Math.max(0, c.t), ...(c.k !== undefined ? { k: num(c.k, 0.1, 16, 1) } : {}), ...(c.vol !== undefined ? { vol: num(c.vol, 0, 4, 1) } : {}) })); m.marks = (Array.isArray(x.marks) ? x.marks : []).filter(k => k && Number.isFinite(k.t)); return m;
}
/** Capture terminée ou projet d'une version précédente → montage à pistes, image et son identiques. */
export function fromCapture(f: VideoFile): Montage {
  const m = emptyMontage(f.id, f.title), P = plan({ ...f, off: [] }), T = lengthOf(P); m.w = f.w & ~1; m.h = f.h & ~1; m.color = f.color; m.burn = f.burn; m.tracks = []; const S = f.src, off = (k: string) => f.off.includes(k as 'mic'), lock = (k: string) => f.lock.includes(k as 'mic'), tr = (kind: MTrack['kind'], role: MTrack['role'] | undefined, k: string) => { const id = (role ?? kind).toUpperCase() + (m.tracks.length + 1); m.tracks.push({ id, kind, ...(role ? { role } : {}), ...(off(k) ? { off: true } : {}), ...(lock(k) ? { lock: true } : {}) }); return id; };
  const Q = f.cues.length || f.holds.some(h => h.cues?.length) ? tr('cues', undefined, 'cues') : '', hasMain = !!(S.screen || S.cam) || f.holds.length > 0, camT = S.cam && S.screen ? tr('visual', 'cam', '') : '', Z = f.zooms.length ? tr('visual', 'zoom', 'zooms') : '', N = tr('visual', 'notes', 'notes'), V = hasMain ? tr('visual', 'screen', '') : '', A = S.mic || f.patches.length ? tr('audio', 'voice', 'mic') : '', B = S.sys ? tr('audio', 'sys', 'sys') : '';
  if (camT && !f.cam.on) trackOf(m, camT)!.off = true; const as: Partial<Record<SourceKind, Asset>> = {}; for (const k of ['screen', 'cam', 'mic', 'sys'] as const) if (S[k]) { const s = S[k]!; as[k] = { id: 'a-' + k, ref: s.ref, kind: k === 'mic' || k === 'sys' ? 'audio' : 'video', name: k, role: k, ms: s.ms, ...(s.w ? { w: s.w, h: s.h } : {}), ...(s.lift ? { lift: s.lift } : {}) }; m.assets.push(as[k]!); }
  const cw = f.cam.w, cam = S.cam, cr = cam?.w && cam.h ? (f.cam.turn % 180 ? cam.h / cam.w : cam.w / cam.h) : 16 / 9, ch = f.cam.shape === 'round' ? cw * f.w : (cw * f.w) / cr, extra = (ref: string, name: string, kind: Asset['kind'], ms: number): string => { const l = m.assets.find(a => a.ref === ref); if (l) return l.id; const a: Asset = { id: 'a-' + m.assets.length, ref, name, kind, ms, ...(kind === 'video' ? { sound: true } : {}) }; m.assets.push(a); return a.id; };
  const media = (k: SourceKind, g: { o: number; d: number; s: number; k: number }, link: string, hold = false): Clip | null => { const s = S[k]!; let from = g.s - s.off, t = g.o, ms = g.d; if (!hold) { if (from < 0) { const c = -from / g.k; t += c; ms -= c; from = 0; } ms = Math.min(ms, Math.max(0, (s.ms - from) / g.k + 40)); } if (ms < 1) return null; return { id: newId(), tr: '', t, ms, kind: 'media', asset: as[k]!.id, from: Math.max(0, from), link, ...(g.k !== 1 && !hold ? { k: g.k } : {}), ...(hold ? { hold: true } : {}) }; };
  const seenLinks = (l: (Clip | null)[]) => { const x = l.filter((c): c is Clip => !!c); if (x.length < 2) for (const c of x) delete c.link; m.clips.push(...x); };
  for (const g of P) {
    const H = g.hold, link = newId('L'), trans = g.tr && g.o > 0 ? { trans: { kind: g.tr.kind as Turn, ms: g.tr.ms } } : {}; if (H && H.kind !== 'freeze') { if (H.kind === 'title') m.clips.push({ id: newId(), tr: V, t: g.o, ms: g.d, kind: 'title', text: H.text ?? '', bg: f.color, ...trans }); else { const a = extra(H.ref!, H.name ?? H.ref!, H.kind === 'image' ? 'image' : 'video', H.kind === 'image' ? 0 : (H.from ?? 0) + H.ms), l = H.kind === 'clip' && H.vol !== 0 ? link : undefined; m.clips.push({ id: newId(), tr: V, t: g.o, ms: g.d, kind: 'media', asset: a, from: H.from ?? 0, ...(l ? { link: l } : {}), ...(H.crop ? { crop: H.crop } : {}), ...(H.turn ? { turn: H.turn } : {}), ...trans }); if (l) { let x = m.tracks.find(y => y.kind === 'audio' && !y.role); if (!x) { addTrack(m, 'audio'); x = m.tracks[m.tracks.length - 1]; } m.clips.push({ id: newId(), tr: x.id, t: g.o, ms: g.d, kind: 'media', asset: a, from: H.from ?? 0, link: l, vol: H.vol ?? 1 }); } } for (const c of H.cues ?? []) m.clips.push({ id: newId(), tr: Q, t: g.o + c.t, ms: Math.min(c.ms, g.d - c.t), kind: 'cue', text: c.text }); continue; }
    const L: (Clip | null)[] = []; const main = S.screen ? 'screen' : S.cam ? 'cam' : null; if (main) { const c = media(main, g, link, !!H); if (c) { c.tr = V; if (f.crop) c.crop = f.crop; if (main === 'cam' && f.cam.turn) c.turn = f.cam.turn; Object.assign(c, trans); L.push(c); } }
    if (camT) { const c = media('cam', g, link, !!H); if (c) { Object.assign(c, { tr: camT, x: ((1 - cw) * f.cam.x) + cw / 2, y: ((f.h - ch) * f.cam.y + ch / 2) / f.h, w: cw, border: 1, ...(f.cam.shape === 'round' ? { shape: 'round' } : { radius: 0.05 }), ...(f.cam.turn ? { turn: f.cam.turn } : {}), ...(g.tr?.kind === 'fade' ? trans : {}) }); L.push(c); } }
    if (!H) { if (S.mic) { const c = media('mic', g, link); if (c) { c.tr = A; c.vol = f.vol.mic; L.push(c); } } if (S.sys) { const c = media('sys', g, link); if (c) { c.tr = B; c.vol = f.vol.sys; L.push(c); } } } seenLinks(L);
  }
  const O = (t: number) => toOut(f, t, P), span = (t: number, ms: number) => { const a = O(t), b = Math.max(a, O(t + ms)); return { t: a, ms: Math.min(T - a, b - a) }; }, put = (c: Omit<Clip, 'id'>) => { if (c.ms >= 60) m.clips.push({ id: newId(), ...c }); };
  for (const p of f.patches) { const a = extra(p.ref, 'voix', 'audio', p.ms), s = span(p.t, p.ms); for (const c of m.clips.filter(c => c.tr === A && endOf(c) > s.t && c.t < s.t + s.ms)) { let x: Clip | null = c; if (s.t > c.t) x = halve(m, c, s.t); if (x && endOf(x) > s.t + s.ms) halve(m, x, s.t + s.ms); } m.clips = m.clips.filter(c => c.tr !== A || endOf(c) <= s.t + EPS || c.t >= s.t + s.ms - EPS); put({ tr: A, ...s, kind: 'media', asset: a, from: 0, vol: f.vol.mic }); }
  for (const n of [...f.notes].sort((a, b) => a.t - b.t)) { if (n.off || (n.kind === 'click' && !f.show.clicks) || (n.kind === 'key' && !f.show.keys)) continue; const s = span(n.t, n.ms); if (s.ms < 60) continue; const { id: _, t: _t, ms: _m, kind, ref, ...r } = n; const c: Clip = { id: newId(), tr: N, ...s, kind: kind === 'image' ? 'media' : kind, ...r }; if (kind === 'image') { c.asset = extra(ref!, ref!, 'image', 0); delete c.text; } c.tr = laneFor(m, 'visual', c.t, c.ms, N); m.clips.push(c); }
  for (const z of f.zooms) put({ tr: Z, ...span(z.t, z.ms), kind: 'zoom', x: z.x, y: z.y, zk: z.k }); for (const c of f.cues) put({ tr: Q, ...span(c.t, c.ms), kind: 'cue', text: c.text });
  for (const s of f.sounds) { const a = extra(s.ref, s.name, 'audio', s.ms), t = O(s.t), ms = Math.min(s.ms, T - t); if (ms < 50) continue; const x = m.tracks.find(y => y.role === 'music')?.id ?? tr('audio', 'music', 'sounds'); m.clips.push({ id: newId(), tr: laneFor(m, 'audio', t, ms, x), t, ms, kind: 'media', asset: a, from: 0, vol: s.vol }); }
  for (const c of m.clips) { if (c.kind === 'cue' || c.kind === 'zoom') continue; if (f.fade.in && c.t < 1 && trackOf(m, c.tr)) c.fin = Math.min(c.ms, f.fade.in); if (f.fade.out && endOf(c) > T - 1) c.fout = Math.min(c.ms, f.fade.out); } dropEmpty(m); return m;
}
/** Retire les pistes vides créées à la conversion, en gardant au moins une image et un son. */
function dropEmpty(m: Montage) { m.tracks = m.tracks.filter(t => m.clips.some(c => c.tr === t.id) || (t.role !== 'cam' && t.role !== 'zoom' && t.role !== 'notes' && t.kind !== 'cues')); }
/** Montage d'une capture qui vient d'être faite. */
export function freshCapture(f: VideoFile, list: Input[]): Montage { f.notes = notesOf(list, newId); return fromCapture(normalize(f)); }
export const cuesOf = (m: Montage) => { const off = new Set(m.tracks.filter(t => t.off).map(t => t.id)); return m.clips.filter(c => c.kind === 'cue' && !off.has(c.tr) && c.text?.trim()).map(c => ({ start: c.t, end: endOf(c), text: c.text!.trim() })).sort((a, b) => a.start - b.start); };
const stamp = (ms: number) => { const n = Math.round(ms), p = (v: number, l = 2) => String(v).padStart(l, '0'); return `${p(Math.floor(n / 3600000))}:${p(Math.floor(n / 60000) % 60)}:${p(Math.floor(n / 1000) % 60)}.${p(n % 1000, 3)}`; };
export const montageVtt = (m: Montage) => 'WEBVTT\n\n' + cuesOf(m).map(c => `${stamp(c.start)} --> ${stamp(c.end)}\n${c.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n{2,}/g, '\n')}\n`).join('\n');
/** Ajoute un autre montage à la suite de celui-ci : mêmes rôles, mêmes pistes. Rend l'instant où il commence. */
export function joinCapture(m: Montage, sub: Montage, at: number): number {
  const as = new Map<string, string>(), tr = new Map<string, string>(); for (const a of sub.assets) { const id = newId('a'); as.set(a.id, id); m.assets.push({ ...a, id }); }
  for (const t of sub.tracks) { let x = m.tracks.find(q => q.kind === t.kind && q.role === t.role && !q.lock); if (!x) { const i = t.kind === 'visual' ? (t.role === 'screen' ? m.tracks.reduce((n, q, j) => (q.kind === 'visual' ? j + 1 : n), 0) : Math.max(0, m.tracks.findIndex(q => q.kind === 'visual'))) : undefined; x = trackOf(m, addTrack(m, t.kind, i, t.role ? { role: t.role } : {}))!; } tr.set(t.id, x.id); }
  for (const c of sub.clips) { const n = { ...copy(c), id: newId(), tr: tr.get(c.tr)!, t: c.t + at, ...(c.asset ? { asset: as.get(c.asset)! } : {}), ...(c.link ? { link: sub.id + c.link } : {}) }; m.clips.push(n); if (!room(m, n.tr, n.t, n.ms, new Set([n.id]))) n.tr = laneFor(m, trackOf(m, n.tr)!.kind, n.t, n.ms, n.tr, new Set([n.id])); } return at;
}
