// Graphe du dialogue : accessibilité des scènes, issues, scores atteignables, contrôle (F-089, F-094, I-44).
import { contrast, isHex } from '@loriot/quiz';
import type { DialogueFile, DialogueResult, Reply, Scene, Step } from './types';

export const sceneOf = (f: DialogueFile, id: string) => f.scenes.find(s => s.id === id);
const linked = (f: DialogueFile, s: Scene) => s.replies.filter(r => sceneOf(f, r.to));
export function reachable(f: DialogueFile): Set<string> { const seen = new Set<string>(), todo = [f.start]; while (todo.length) { const id = todo.pop()!, s = sceneOf(f, id); if (!s || seen.has(id)) continue; seen.add(id); for (const r of s.replies) todo.push(r.to); } return seen; }
/** Scènes d'où une fin reste atteignable. */
export function closing(f: DialogueFile): Set<string> { const ok = new Set(f.scenes.filter(s => s.end).map(s => s.id)); for (let more = true; more;) { more = false; for (const s of f.scenes) if (!ok.has(s.id) && s.replies.some(r => ok.has(r.to))) { ok.add(s.id); more = true; } } return ok; }
function acyclic(f: DialogueFile): string[] | null {
  const mark = new Map<string, 1 | 2>(), order: string[] = []; let loop = false;
  const go = (id: string) => { if (mark.get(id) === 2) return; if (mark.get(id) === 1) { loop = true; return; } mark.set(id, 1); for (const r of linked(f, sceneOf(f, id)!)) go(r.to); mark.set(id, 2); order.push(id); };
  if (sceneOf(f, f.start)) go(f.start); return loop ? null : order.reverse();
}
export interface Reach { /** score le plus haut par fin atteignable */ ends: Map<string, number>; max: number; /** calcul complet ; faux si le graphe à boucles est trop vaste */ exact: boolean }
/** Meilleur score de chaque fin. Dans une boucle, chaque réponse ne rapporte ses points qu'une fois. */
export function reach(f: DialogueFile, cap = 60000): Reach {
  const ends = new Map<string, number>(), put = (s: Scene, v: number) => { const x = f.score.mode === 'end' ? s.points ?? 0 : v; ends.set(s.id, Math.max(ends.get(s.id) ?? -Infinity, x)); }; let exact = true;
  const order = acyclic(f);
  if (f.score.mode === 'end') { const r = reachable(f); for (const s of f.scenes) if (s.end && r.has(s.id)) put(s, 0); }
  else if (order) { const best = new Map<string, number>([[f.start, 0]]); for (const id of order) { const s = sceneOf(f, id)!, v = best.get(id)!; if (s.end) { put(s, v); continue; } for (const r of linked(f, s)) best.set(r.to, Math.max(best.get(r.to) ?? -Infinity, v + r.points)); } }
  else {
    const ids = new Map<string, number>(); f.scenes.forEach(s => s.replies.forEach(r => ids.set(r.id, ids.size))); const seen = new Set<string>(), todo: [string, bigint, number][] = [[f.start, 0n, 0]];
    while (todo.length) { const [id, used, v] = todo.pop()!, k = id + '|' + used.toString(36); if (seen.has(k)) continue; if (seen.size >= cap) { exact = false; break; } seen.add(k); const s = sceneOf(f, id); if (!s) continue; if (s.end) { put(s, v); continue; } for (const r of linked(f, s)) { const b = r.points ? 1n << BigInt(ids.get(r.id)!) : 0n, neu = b && !(used & b); todo.push([r.to, used | b, v + (neu ? r.points : 0)]); } }
  }
  return { ends, max: Math.max(0, ...ends.values()), exact };
}
export function score(f: DialogueFile, path: Step[], end?: Scene): number { if (f.score.mode === 'end') return end?.points ?? 0; const once = new Set<string>(); let n = 0; for (const p of path) { const r = sceneOf(f, p.s)?.replies.find(x => x.id === p.r); if (r && !once.has(r.id)) { once.add(r.id); n += r.points; } } return Math.round(n * 100) / 100; }
export function result(f: DialogueFile, path: Step[], end: Scene, max = reach(f).max): DialogueResult {
  const raw = score(f, path, end), percent = max > 0 ? Math.max(0, Math.min(100, (100 * raw) / max)) : raw > 0 ? 100 : 0, o = end.outcome ?? 'auto';
  const passed = !f.score.on ? (o === 'pass' ? true : o === 'fail' ? false : null) : o === 'pass' ? true : o === 'fail' ? false : (f.score.unit === 'points' ? raw : percent) + 1e-9 >= f.score.pass;
  return { percent: Math.round(percent * 100) / 100, raw, max, passed, end: end.id, ms: path.reduce((a, p) => a + p.ms, 0) };
}
/** Tournure de l'échange (I-44) : bilan des choix faits, sans chiffre. */
export function mood(f: DialogueFile, path: Step[]): 'good' | 'even' | 'tense' { const p = path.map(x => sceneOf(f, x.s)?.replies.find(r => r.id === x.r)?.points ?? 0), a = p.reduce((n, v) => n + Math.abs(v), 0), k = a ? p.reduce((n, v) => n + v, 0) / a : 0; return k > 0.25 ? 'good' : k < -0.25 ? 'tense' : 'even'; }
export const band = (f: DialogueFile, percent: number) => [...f.bands].sort((a, b) => b.from - a.from).find(b => percent + 1e-9 >= b.from && b.text.trim());

export interface Problem { level: 'error' | 'warning'; code: string; scene?: string; reply?: string; args?: Record<string, string | number> }
export const stale = (text: string, v?: { of?: string }) => !!v && v.of !== undefined && v.of.trim() !== text.trim();
export function check(f: DialogueFile): Problem[] {
  const p: Problem[] = [], add = (level: Problem['level'], code: string, scene?: string, reply?: string, args?: Problem['args']) => p.push({ level, code, scene, reply, args }), r = reachable(f), c = closing(f);
  if (!f.scenes.length) { add('error', 'empty'); return p; } if (!f.scenes.some(s => s.end)) add('error', 'noEnd');
  for (const s of f.scenes) {
    if (!r.has(s.id)) add('warning', 'unreachable', s.id); if (!s.line.trim() && !s.aside?.trim()) add(s.end ? 'warning' : 'error', 'noLine', s.id);
    if (!s.end) { if (!s.replies.length) add('error', 'noReply', s.id); else if (r.has(s.id) && !c.has(s.id) && s.replies.every(x => sceneOf(f, x.to))) add('error', 'noWayOut', s.id); if (s.replies.length > 4) add('warning', 'manyReplies', s.id, undefined, { n: s.replies.length }); }
    for (const x of s.replies) { if (!sceneOf(f, x.to)) add('error', 'unlinked', s.id, x.id, { t: x.text }); if (!x.text.trim()) add('error', 'noText', s.id, x.id); if (stale(x.text, x.voice)) add('warning', 'stale', s.id, x.id); }
    if (stale(s.line, s.voice) || stale(s.aside ?? '', s.asideVoice)) add('warning', 'stale', s.id); const who = f.cast.find(x => x.id === s.who); if (who?.photos && !who.look && !who.photos[s.expr]) add('warning', 'noExpr', s.id, undefined, { n: who.name });
  }
  for (const x of f.cast) if (x.photos && !x.look && !x.photos.neutral) add('error', 'noNeutral', undefined, undefined, { n: x.name });
  if (f.score.on) { const q = reach(f); if (q.max <= 0) add('error', 'noPoints'); else if (f.score.unit === 'points' && f.score.pass > q.max) add('error', 'passHigh', undefined, undefined, { p: f.score.pass, m: q.max }); if (!q.exact) add('warning', 'tooBig'); }
  const from = f.bands.map(b => b.from); if (new Set(from).size !== from.length) add('error', 'bands'); const t = f.theme; if (t && isHex(t.accent) && contrast(t.accent, isHex(t.background) ? t.background : '#FCFEFE') < 3) add('warning', 'contrast');
  return p;
}
/** Rangement automatique : une colonne par étape, dans l'ordre des réponses. */
export function arrange(f: DialogueFile, dx = 300, dy = 40, height: (s: Scene) => number = s => 120 + 34 * s.replies.length) {
  const depth = new Map<string, number>([[f.start, 0]]), todo = [f.start], order: string[] = []; while (todo.length) { const id = todo.shift()!; order.push(id); for (const r of sceneOf(f, id)?.replies ?? []) if (sceneOf(f, r.to) && !depth.has(r.to)) { depth.set(r.to, depth.get(id)! + 1); todo.push(r.to); } }
  const last = Math.max(0, ...depth.values()), col = new Map<number, number>(); for (const s of f.scenes) if (!depth.has(s.id)) { depth.set(s.id, 0); order.push(s.id); } else if (s.end) depth.set(s.id, Math.max(last, depth.get(s.id)!));
  for (const id of order) { const s = sceneOf(f, id)!, d = depth.get(id)!, y = col.get(d) ?? 40; s.x = 40 + d * dx; s.y = y; col.set(d, y + height(s) + dy); }
}
/** Nom de fichier de chaque réplique, pour enregistrer ailleurs puis importer en lot (F-093). */
export function script(f: DialogueFile): { file: string; who: string; text: string; scene: string; reply?: Reply; kind: 'aside' | 'line' | 'reply' }[] {
  const o: ReturnType<typeof script> = []; f.scenes.forEach((s, i) => { const n = 'S' + String(i + 1).padStart(2, '0'); if (s.aside?.trim()) o.push({ file: n + '-narrateur', who: '', text: s.aside, scene: s.id, kind: 'aside' }); if (s.line.trim()) o.push({ file: n, who: f.cast.find(c => c.id === s.who)?.name ?? '', text: s.line, scene: s.id, kind: 'line' }); s.replies.forEach((r, k) => { if (r.text.trim()) o.push({ file: `${n}-R${k + 1}`, who: '', text: r.text, scene: s.id, reply: r, kind: 'reply' }); }); }); return o;
}
