// Opérations pures sur le schéma du parcours : premier schéma tiré des réglages, rangement, insertion, suppression.
import { ports, type NodeKind, type SNode, type ScenarioFile, type SLink } from '../../player/src/scenario';
import type { ContentTarget, NavTarget } from '../../player/src/config';

export interface SlideInfo { key: string; title: string; hidden?: boolean; content?: { kind: string; onPass?: ContentTarget; onFail?: ContentTarget }; next?: NavTarget }
export const uid = (c: string) => c + Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('');
export const STEP = 280, GAP = 40;

export function blank(kind: NodeKind, x: number, y: number, slide = ''): SNode {
  const at = { id: uid('b'), x: Math.round(x / 10) * 10, y: Math.round(y / 10) * 10 };
  switch (kind) {
    case 'slide': return { ...at, kind, slide }; case 'ask': return { ...at, kind, text: '', options: [{ id: uid('o'), label: '' }, { id: uid('o'), label: '' }] };
    case 'message': case 'note': return { ...at, kind, text: '' }; case 'cond': return { ...at, kind, if: [] }; case 'set': return { ...at, kind, do: [] };
    case 'random': return { ...at, kind, n: 2 }; case 'end': return { ...at, kind, text: '', result: '' }; default: return { ...at, kind: 'start' };
  }
}
export function put(f: ScenarioFile, from: string, port: string, to: string) { f.links = f.links.filter(l => !(l.from === from && l.port === port)); if (to && to !== from) f.links.push({ from, port, to }); }

/** Le cours tel qu'il se suit aujourd'hui, dessiné : ordre des diapositives, « Suivant » réglés, suites des quiz. */
export function draft(slides: SlideInfo[], judged: (k: string) => boolean): ScenarioFile {
  const f: ScenarioFile = { on: false, nodes: [blank('start', 0, 0)], links: [] }, by = new Map<string, SNode>(), end = blank('end', 0, 0), wanted = new Set<string>(); let ends = false;
  const aim = (t: ContentTarget | NavTarget | undefined) => { if (t?.kind === 'slide') wanted.add(t.slide); }; for (const s of slides) { aim(s.next); aim(s.content?.onPass); aim(s.content?.onFail); }
  const l = slides.filter(s => !s.hidden || wanted.has(s.key)); for (const s of l) { const n = blank('slide', 0, 0, s.key); by.set(s.key, n); f.nodes.push(n); }
  const finish = () => { ends = true; return end.id; }, after = (i: number) => { for (let j = i + 1; j < l.length; j++) if (!l[j].hidden) return by.get(l[j].key)!.id; return finish(); }, first = l.find(s => !s.hidden);
  if (first) put(f, f.nodes[0].id, 'next', by.get(first.key)!.id);
  l.forEach((s, i) => {
    const n = by.get(s.key)!, next = s.next?.kind === 'slide' && by.has(s.next.slide) ? by.get(s.next.slide)!.id : s.next?.kind === 'disabled' ? '' : after(i), to = (t: ContentTarget | undefined) => (t?.kind === 'slide' && by.has(t.slide) ? by.get(t.slide)!.id : t?.kind === 'end' ? finish() : t?.kind === 'stay' ? '' : next);
    if (judged(s.key)) { put(f, n.id, 'pass', to(s.content?.onPass)); put(f, n.id, 'fail', to(s.content?.onFail)); } else put(f, n.id, 'next', next);
  });
  if (ends) f.nodes.push(end); return f;
}

/** Rangement de gauche à droite : chaque bloc après ceux qui y mènent, en face d'eux autant que possible. */
export function arrange(f: ScenarioFile, height: (n: SNode) => number) {
  const by = new Map(f.nodes.map(n => [n.id, n])), out = (id: string) => f.links.filter(l => l.from === id && by.has(l.to)).map(l => l.to), start = f.nodes.find(n => n.kind === 'start');
  const back = new Set<string>(), mark = new Map<string, 1 | 2>(), order: string[] = [];
  const dive = (root: string) => { const stack: [string, number][] = [[root, 0]]; mark.set(root, 1); while (stack.length) { const top = stack[stack.length - 1], l = out(top[0]); if (top[1] >= l.length) { mark.set(top[0], 2); order.unshift(top[0]); stack.pop(); continue; } const t = l[top[1]++], m = mark.get(t); if (m === 1) back.add(top[0] + '>' + t); else if (!m) { mark.set(t, 1); stack.push([t, 0]); } } };
  if (start) dive(start.id); const main = order.slice(); order.length = 0; for (const n of f.nodes) if (n.kind !== 'note' && !mark.has(n.id)) dive(n.id); const rest = order.slice();
  let floor = 0;
  for (const part of [main, rest]) {
    const col = new Map<string, number>(); for (const id of part) { const c = col.get(id) ?? (col.set(id, 0), 0); for (const t of out(id)) if (part.includes(t) && !back.has(id + '>' + t)) col.set(t, Math.max(col.get(t) ?? 0, c + 1)); }
    const cols: string[][] = []; for (const id of part) (cols[col.get(id)!] ??= []).push(id); const mid = new Map<string, number>(); let low = Infinity, high = -Infinity;
    for (const c of cols) {
      const want = c.map((id, i) => { const p = f.links.filter(l => l.to === id && mid.has(l.from) && !back.has(l.from + '>' + id)).map(l => { const o = ports(by.get(l.from)!, () => f.links.some(x => x.from === l.from && x.port === 'fail')); return mid.get(l.from)! + (o.indexOf(l.port) - (o.length - 1) / 2) * 60; }); return { id, i, y: p.length ? p.reduce((a, b) => a + b, 0) / p.length : 0 }; }).sort((a, b) => a.y - b.y || a.i - b.i);
      const hs = want.map(w => height(by.get(w.id)!)), tops: number[] = []; let y = -Infinity; want.forEach((w, i) => { y = Math.max(y, w.y - hs[i] / 2); tops.push(y); y += hs[i] + GAP; });
      const shift = want.reduce((a, w, i) => a + (w.y - hs[i] / 2 - tops[i]), 0) / want.length; want.forEach((w, i) => { const t = tops[i] + shift; mid.set(w.id, t + hs[i] / 2); by.get(w.id)!.x = col.get(w.id)! * STEP; by.get(w.id)!.y = t; low = Math.min(low, t); high = Math.max(high, t + hs[i]); });
    }
    for (const id of part) { const n = by.get(id)!; n.y = Math.round((n.y - low + floor) / 10) * 10; } if (part.length) floor += high - low + GAP * 2;
  }
}

/** Glisse un bloc sur un lien existant. */
export function splice(f: ScenarioFile, l: SLink, n: SNode, port: string) { const to = l.to; put(f, l.from, l.port, n.id); if (port) put(f, n.id, port, to); }
/** Retire des blocs ; ce qui passait par un bloc à une seule suite est relié à cette suite. */
export function remove(f: ScenarioFile, ids: Set<string>) {
  for (const id of ids) { const n = f.nodes.find(x => x.id === id); if (!n || n.kind === 'start') continue; const outs = [...new Set(f.links.filter(l => l.from === id).map(l => l.to))], ins = f.links.filter(l => l.to === id); f.nodes = f.nodes.filter(x => x !== n); f.links = f.links.filter(l => l.from !== id && l.to !== id); if (outs.length === 1 && outs[0] !== id) for (const l of ins) if (l.from !== id && l.from !== outs[0]) f.links.push({ from: l.from, port: l.port, to: outs[0] }); }
}
/** Un quiz posé ou retiré change les sorties d'une diapositive : les liens suivent. */
export function heal(f: ScenarioFile, judged: (k: string) => boolean): boolean {
  let done = false; for (const n of f.nodes) { if (n.kind !== 'slide') continue; const j = judged(n.slide), old = f.links.find(l => l.from === n.id && l.port === (j ? 'next' : 'pass')); if (!old && !(!j && f.links.some(l => l.from === n.id && l.port === 'fail'))) continue; const goal = j ? 'pass' : 'next'; if (old && !f.links.some(l => l.from === n.id && l.port === goal)) old.port = goal; f.links = f.links.filter(l => l.from !== n.id || (j ? l.port !== 'next' : l.port === 'next')); done = true; }
  return done;
}
