// Parcours scénarisé : un graphe de blocs dit où mène « Suivant ». Pur et testé ; la coquille affiche les blocs qui parlent à l'apprenant.
// Facultatif : sans `cfg.scenario`, la navigation reste celle des réglages.
import type { Act, Cond, Logic, LVar } from './logic';

export interface Option { id: string; label: string }
export type EndResult = '' | 'pass' | 'fail';
type At = { id: string; x: number; y: number };
export type SNode =
  | (At & { kind: 'start' }) | (At & { kind: 'slide'; slide: string })
  | (At & { kind: 'ask'; text: string; options: Option[] }) | (At & { kind: 'message'; text: string })
  | (At & { kind: 'cond'; any?: boolean; if: Cond[] }) | (At & { kind: 'set'; do: Act[] })
  | (At & { kind: 'random'; n: number }) | (At & { kind: 'end'; text: string; result: EndResult })
  | (At & { kind: 'note'; text: string });
export type NodeKind = SNode['kind'];
export interface SLink { from: string; port: string; to: string }
export interface ScenarioFile { on: boolean; nodes: SNode[]; links: SLink[] }
/** Où s'arrête un déplacement : une diapositive, une question, un message, une fin, nulle part, ou un enchaînement sans fin. */
export type Stop = { kind: 'slide'; slide: string } | { kind: 'ask'; node: Extract<SNode, { kind: 'ask' | 'message' }> } | { kind: 'end'; node: Extract<SNode, { kind: 'end' }> } | { kind: 'none' } | { kind: 'loop' };
export interface PathSaved { /** diapositives traversées, la plus récente à la fin */ t?: string[]; /** une fin a été atteinte ; son résultat */ e?: EndResult | 'done' }

/** Sorties d'un bloc. Une diapositive qui porte un quiz ou un dialogue en a deux. */
export function ports(n: SNode, judged: (slide: string) => boolean): string[] {
  switch (n.kind) {
    case 'slide': return judged(n.slide) ? ['pass', 'fail'] : ['next'];
    case 'cond': return ['yes', 'no'];
    case 'ask': return n.options.map(o => o.id);
    case 'random': return Array.from({ length: Math.max(2, Math.min(6, n.n || 2)) }, (_, i) => String(i + 1));
    case 'end': case 'note': return [];
    default: return ['next'];
  }
}

export interface PathHost { has(slide: string): boolean; judged(slide: string): boolean; seen(slide: string): boolean; logic(): Logic | null; random?(): number }
const LIMIT = 100;

export class Scenario {
  private byId = new Map<string, SNode>(); private bySlide = new Map<string, SNode>(); private links = new Map<string, string>();
  /** Liens empruntés par le dernier déplacement (l'éditeur les montre pendant l'essai). */
  taken: SLink[] = [];
  constructor(readonly file: ScenarioFile, private host: PathHost) {
    for (const n of file.nodes) { this.byId.set(n.id, n); if (n.kind === 'slide' && !this.bySlide.has(n.slide)) this.bySlide.set(n.slide, n); }
    for (const l of file.links) this.links.set(l.from + '\n' + l.port, l.to);
  }
  private to(n: SNode, port: string) { return this.byId.get(this.links.get(n.id + '\n' + port) ?? ''); }
  /** Sortie d'une diapositive ; un quiz retiré ou ajouté depuis ne coupe pas le chemin. */
  private exit(n: SNode & { kind: 'slide' }, failed: boolean): string { if (failed && this.host.judged(n.slide)) return 'fail'; const l = this.host.judged(n.slide) ? ['pass', 'next'] : ['next', 'pass']; return l.find(p => this.to(n, p)) ?? l[0]; }

  start(live = true): Stop { const s = this.file.nodes.find(n => n.kind === 'start'); this.taken = []; return s ? this.walk(s, 'next', live) : { kind: 'none' }; }
  from(slide: string, failed = false, live = true): Stop { if (live) this.taken = []; const n = this.bySlide.get(slide); return n?.kind === 'slide' ? this.walk(n, this.exit(n, failed), live) : { kind: 'none' }; }
  /** Suite d'un bloc auquel l'apprenant vient de répondre. */
  answer(id: string, port: string): Stop { this.taken = []; const n = this.byId.get(id); return n ? this.walk(n, port, true) : { kind: 'none' }; }
  holds(slide: string) { return this.bySlide.has(slide); }

  private walk(n: SNode, port: string, live: boolean): Stop {
    for (let k = 0; k < LIMIT; k++) {
      const m = this.to(n, port); if (!m) return { kind: 'none' }; if (live) this.taken.push({ from: n.id, port, to: m.id }); n = m;
      switch (n.kind) {
        case 'slide': if (this.host.has(n.slide)) return { kind: 'slide', slide: n.slide }; port = this.exit(n, false); break; // diapositive supprimée ou hors de l'aperçu : on la traverse
        case 'ask': if (n.options.length) return { kind: 'ask', node: n }; return { kind: 'none' };
        case 'message': return { kind: 'ask', node: n };
        case 'end': return { kind: 'end', node: n };
        case 'cond': port = this.host.logic()?.check(n.if, n.any) ? 'yes' : 'no'; break;
        case 'set': { const go = live ? this.host.logic()?.apply(n.do) : null; if (go && this.host.has(go)) return { kind: 'slide', slide: go }; port = 'next'; break; }
        case 'random': port = this.draw(n, live); break;
        default: port = 'next';
      }
    }
    return { kind: 'loop' };
  }
  /** Tirage : d'abord les voies dont la diapositive n'a pas encore été vue, pour ne pas reposer la même. */
  private draw(n: SNode & { kind: 'random' }, live: boolean): string {
    const all = ports(n, () => false).filter(p => this.to(n, p)); if (!all.length) return '1'; if (!live) return all[0];
    const fresh = all.filter(p => { const t = this.to(n, p)!; return t.kind !== 'slide' || !this.host.seen(t.slide); }), l = fresh.length ? fresh : all; return l[Math.min(l.length - 1, Math.floor((this.host.random ?? Math.random)() * l.length))];
  }

  private near(n: SNode): SNode[] { return ports(n, this.host.judged).map(p => this.to(n, p) ?? (n.kind === 'slide' ? this.to(n, this.exit(n, false)) : undefined)).filter((x): x is SNode => !!x); }
  /** Nombre de diapositives restantes au plus court jusqu'à une fin (barre de progression). */
  left(slide: string): number {
    const s = this.bySlide.get(slide); if (!s) return 0; const seen = new Map<string, number>([[s.id, 0]]), q: SNode[] = [s]; let best = Infinity;
    while (q.length) { const n = q.shift()!, d = seen.get(n.id)!; if (d >= best) continue; const out = this.near(n); if (n.kind === 'end' || (n.kind === 'slide' && !out.length)) { best = Math.min(best, d); continue; } for (const m of out) { const e = d + (m.kind === 'slide' ? 1 : 0); if (e < (seen.get(m.id) ?? Infinity)) { seen.set(m.id, e); if (m.kind === 'slide') q.push(m); else q.unshift(m); } } }
    return best === Infinity ? 0 : best;
  }
}

// ------------------------------------------------------------------ relecture (éditeur)
export type Trouble =
  | { code: 'start' | 'noEnd' | 'startAsk' } | { code: 'lost' | 'gone' | 'twice' | 'empty' | 'free'; node: string }
  | { code: 'open'; node: string; port: string } | { code: 'loop'; node: string };
const talks = (n: SNode) => n.kind === 'slide' || n.kind === 'ask' || n.kind === 'message' || n.kind === 'end';

export function troubles(f: ScenarioFile, keys: string[], judged: (s: string) => boolean, vars: LVar[], jumps: [string, string][] = []): Trouble[] {
  const out: Trouble[] = [], start = f.nodes.find(n => n.kind === 'start'), next = (n: SNode, p: string) => { const l = f.links.find(x => x.from === n.id && x.port === p); return l && f.nodes.find(x => x.id === l.to); };
  const step = (n: SNode) => ports(n, judged).map(p => next(n, p)).filter((x): x is SNode => !!x);
  if (!start || !next(start, 'next')) return [{ code: 'start' }];
  // blocs atteints, liens posés sur les diapositives compris
  const met = new Set<string>([start.id]), q: SNode[] = [start]; while (q.length) { const n = q.shift()!, far = n.kind === 'slide' ? jumps.filter(j => j[0] === n.slide).map(j => f.nodes.find(x => x.kind === 'slide' && x.slide === j[1])).filter((x): x is SNode => !!x) : []; for (const m of [...step(n), ...far]) if (!met.has(m.id)) { met.add(m.id); q.push(m); } }
  { let n: SNode | undefined = next(start, 'next'), k = 0; while (n && !talks(n) && k++ < LIMIT) n = step(n)[0]; if (n && n.kind !== 'slide') out.push({ code: 'startAsk' }); }
  if (!f.nodes.some(n => n.kind === 'end' && met.has(n.id))) out.push({ code: 'noEnd' });
  const twice = new Set<string>();
  for (const n of f.nodes) {
    if (n.kind === 'note') continue; if (n.kind === 'slide') { if (!keys.includes(n.slide)) { out.push({ code: 'gone', node: n.id }); continue; } if (twice.has(n.slide)) out.push({ code: 'twice', node: n.id }); twice.add(n.slide); }
    if (!met.has(n.id)) { out.push({ code: 'lost', node: n.id }); continue; }
    const known = (v: string) => (/^(seen|quiz|score):/.test(v) ? keys.includes(v.slice(v.indexOf(':') + 1)) : vars.some(x => x.id === v));
    if ((n.kind === 'cond' && (!n.if.length || n.if.some(c => !known(c.v)))) || (n.kind === 'set' && (!n.do.length || n.do.some(a => 'v' in a && !known(a.v)))) || (n.kind === 'ask' && (!n.text.trim() || n.options.length < 2 || n.options.some(o => !o.label.trim()))) || (n.kind === 'message' && !n.text.trim())) out.push({ code: 'empty', node: n.id });
    for (const p of ports(n, judged)) if (!next(n, p) && !(n.kind === 'slide' && p === 'fail') && !(n.kind === 'slide' && jumps.some(j => j[0] === n.slide))) out.push({ code: 'open', node: n.id, port: p });
  }
  // enchaînement sans fin : une boucle de blocs qui ne s'arrêtent jamais devant l'apprenant
  const state = new Map<string, 1 | 2>(); const dive = (n: SNode): boolean => { state.set(n.id, 1); for (const m of step(n)) { if (talks(m)) continue; const s = state.get(m.id); if (s === 1 || (!s && dive(m))) return true; } state.set(n.id, 2); return false; };
  for (const n of f.nodes) if (!talks(n) && met.has(n.id) && !state.has(n.id) && dive(n)) { out.push({ code: 'loop', node: n.id }); break; }
  return out;
}
