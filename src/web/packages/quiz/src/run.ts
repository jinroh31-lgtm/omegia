// Tentative de quiz : tirage, ordre, soumissions, embranchements, temps, résultat, reprise. Horloge injectée, aucun DOM.
import { rng, shuffled, hash } from './rng';
import { evaluate, maxPoints, parseCloze, round2, rule, score, type Evaluation } from './score';
import { graded, type Answer, type Branch, type GradeLevel, type Question, type QuizFile } from './types';

export interface QState { a?: Answer; n: number; done: boolean; ok: boolean | null; pts: number; ms: number; mark?: boolean; skip?: boolean }
export interface RunState { seed: number; order: string[]; cur: number; q: Record<string, QState>; elapsed: number; done: boolean; late?: boolean; vars: Record<string, string>; start: number }
export interface Verdict { ev: Evaluation; correct: boolean | null; points: number; max: number; attemptsLeft: number; final: boolean }
export interface QuizResult { graded: boolean; raw: number; max: number; percent: number; passed: boolean | null; right: number; count: number; grade?: GradeLevel; late: boolean }

/** Questions retenues pour une tentative : groupes, tirages, mélange. Les diapositives d'information ne sont jamais tirées ni mélangées. */
export function draw(f: QuizFile, seed: number): Question[] {
  const r = rng(seed), s = f.settings; let groups = f.groups.filter(g => g.mode !== 'excluded' && g.questions.length);
  if (s.groupsDraw && s.groupsDraw < groups.length) { const keep = new Set(shuffled(groups, r).slice(0, s.groupsDraw)); groups = groups.filter(g => keep.has(g)); }
  const out: Question[] = [];
  for (const g of groups) {
    const qs = g.questions.filter(q => q.type !== 'info');
    // blocs : une question et celles qui lui sont liées restent ensemble, dans leur ordre
    let blocks: Question[][] = []; for (const q of qs) if (q.linked && blocks.length) blocks[blocks.length - 1].push(q); else blocks.push([q]);
    if (g.mode === 'draw') { let left = Math.max(0, Math.min(g.draw ?? qs.length, qs.length)); const keep = new Set<Question[]>(); for (const b of shuffled(blocks, r)) if (b.length <= left) { keep.add(b); left -= b.length; } blocks = blocks.filter(b => keep.has(b)); }
    if (s.shuffleQuestions || g.mode === 'draw') blocks = shuffled(blocks, r);
    const pick = blocks.flat();
    // place des informations conservée : même nombre de questions devant elles, dans la limite du tirage
    let k = 0, seen = 0; const infos = g.questions.map((q, i) => ({ q, before: g.questions.slice(0, i).filter(x => x.type !== 'info').length })).filter(x => x.q.type === 'info');
    for (const x of infos) { while (seen < Math.min(x.before, pick.length)) { out.push(pick[k++]); seen++; } out.push(x.q); }
    while (k < pick.length) out.push(pick[k++]);
  }
  return out;
}
/** Ordre d'affichage des réponses ; une séquence n'est jamais affichée dans le bon ordre (F-068). */
export function displayOrder(f: QuizFile, q: Question, seed: number): string[] {
  const r = rng(seed ^ hash(q.id)); const mix = q.shuffle ?? f.settings.shuffleAnswers;
  if (q.type === 'sequence') {
    const it = q.items ?? [], key = (id: string) => it.find(x => x.id === id)!.text; const ids = it.map(x => x.id), good = ids.map(key).join('\u0000');
    let o = shuffled(ids, r); for (let i = 0; i < 50 && o.map(key).join('\u0000') === good; i++) o = shuffled(ids, r);
    return o;
  }
  if (q.type === 'matching') return shuffled([...(q.pairs ?? []).map(p => p.right), ...(q.decoys ?? [])], r);
  if (q.type === 'cloze') { const w = [...parseCloze(q).blanks.map(b => b.answers[0]), ...(q.decoys ?? [])]; return q.sortBank ? w.sort((a, b) => a.localeCompare(b)) : shuffled(w, r); }
  if (q.type === 'sort') return mix ? shuffled((q.objects ?? []).map(o => o.id), r) : (q.objects ?? []).map(o => o.id);
  const ids = (q.choices ?? []).map(c => c.id);
  if (!mix || q.type === 'truefalse') return ids;
  return q.keepLast && ids.length > 1 ? [...shuffled(ids.slice(0, -1), r), ids[ids.length - 1]] : shuffled(ids, r);
}

export class QuizRun {
  readonly questions: Map<string, Question>;
  s: RunState;
  private runFrom: number | null = null;
  constructor(readonly f: QuizFile, seed: number, private readonly now: () => number = Date.now, saved?: RunState) {
    this.questions = new Map(f.groups.flatMap(g => g.questions).map(q => [q.id, q]));
    const ok = saved && Array.isArray(saved.order) && saved.order.every(id => this.questions.has(id));
    this.s = ok ? JSON.parse(JSON.stringify(saved)) as RunState
      : { seed, order: draw(f, seed).map(q => q.id), cur: 0, q: {}, elapsed: 0, done: false, vars: {}, start: now() };
  }
  // ---- temps : décompté sur l'horloge murale (onglet en arrière-plan compris, F-075)
  startClock() { if (this.runFrom === null && !this.s.done) this.runFrom = this.now(); }
  stopClock() { if (this.runFrom !== null) { this.s.elapsed += this.now() - this.runFrom; this.runFrom = null; } }
  get elapsed() { return this.s.elapsed + (this.runFrom === null ? 0 : this.now() - this.runFrom); }
  remaining(): number | null { return this.f.settings.timeLimit ? Math.max(0, this.f.settings.timeLimit * 1000 - this.elapsed) : null; }
  private qFrom: { id: string; at: number } | null = null;
  enter(id = this.s.order[this.s.cur]) { this.leave(); this.qFrom = { id, at: this.now() }; }
  leave() { if (this.qFrom) { this.st(this.qFrom.id).ms += this.now() - this.qFrom.at; this.qFrom = null; } }
  qRemaining(id: string): number | null {
    const l = this.questions.get(id)?.timeLimit; if (!l || this.st(id).done) return null;
    return Math.max(0, l * 1000 - this.st(id).ms - (this.qFrom?.id === id ? this.now() - this.qFrom.at : 0));
  }

  st(id: string): QState { return (this.s.q[id] ??= { n: 0, done: false, ok: null, pts: 0, ms: 0 }); }
  get current(): Question | undefined { return this.questions.get(this.s.order[this.s.cur]); }
  get list(): Question[] { return this.s.order.map(id => this.questions.get(id)!); }
  isGraded(q: Question) { return graded(this.f, q); }
  /** rang parmi les questions (hors informations) */
  number(id: string) { return this.list.filter(q => q.type !== 'info').findIndex(q => q.id === id) + 1; }
  get total() { return this.list.filter(q => q.type !== 'info').length; }

  answer(id: string, a: Answer | undefined) { const s = this.st(id); if (s.done || this.s.done) return; if (a) s.a = a; else delete s.a; }
  attemptsLeft(id: string): number { const q = this.questions.get(id)!; const m = rule(this.f, q).attempts; return m === 0 ? Infinity : Math.max(0, m - this.st(id).n); }

  /** Soumet la réponse en cours. `force` : temps écoulé, plus aucune tentative. */
  submit(id: string, force = false): Verdict {
    const q = this.questions.get(id)!, st = this.st(id), ev = evaluate(q, st.a), g = this.isGraded(q);
    if (!st.done) {
      st.n++; st.ok = g ? ev.correct : null; st.pts = score(this.f, q, ev, st.n);
      st.done = force || !g || ev.correct || this.attemptsLeft(id) === 0 || this.f.settings.submit === 'end';
    }
    return { ev, correct: st.ok, points: st.pts, max: maxPoints(this.f, q), attemptsLeft: st.done ? 0 : this.attemptsLeft(id), final: st.done };
  }
  unanswered(): Question[] { return this.list.filter(q => q.type !== 'info' && !this.st(q.id).skip && !this.st(q.id).done && !evaluate(q, this.st(q.id).a).answered); }

  /** Rang suivant après une question soumise, ou null pour la fin. L'embranchement écarte les questions sautées (ni comptées, ni pénalisées). */
  after(id: string): number | null {
    const i = this.s.order.indexOf(id), q = this.questions.get(id)!, st = this.st(id);
    const b: Branch | undefined = st.done && this.isGraded(q) && this.f.settings.submit === 'each' ? (st.ok ? q.branch?.correct : q.branch?.incorrect) : undefined;
    if (b?.kind === 'end') { this.skip(i + 1, this.s.order.length); return null; }
    if (b?.kind === 'question') { const j = this.s.order.indexOf(b.id); if (j > i) { this.skip(i + 1, j); this.st(b.id).skip = false; return j; } if (j >= 0 && !this.st(b.id).done) return j; }
    for (let j = i + 1; j < this.s.order.length; j++) if (!this.st(this.s.order[j]).skip && !this.isPassed(j)) return j;
    for (let j = 0; j < i; j++) if (!this.st(this.s.order[j]).skip && !this.isPassed(j)) return j; // questions reportées
    return null;
  }
  private isPassed(j: number) { const q = this.questions.get(this.s.order[j])!; return this.st(q.id).done; }
  private skip(a: number, b: number) { for (let k = a; k < b; k++) { const st = this.st(this.s.order[k]); if (!st.done) st.skip = true; } }

  /** Termine : réponses en cours évaluées, questions sans réponse à 0 point (ou pénalité d'absence). */
  finish(late = false): QuizResult {
    if (!this.s.done) {
      this.leave(); this.stopClock();
      for (const q of this.list) { const st = this.st(q.id); if (st.done || st.skip || q.type === 'info') continue; if (st.n > 0 && !late && this.f.settings.submit === 'each') { st.done = true; continue; } this.submit(q.id, true); }
      this.s.done = true; if (late) this.s.late = true;
    }
    return this.result();
  }
  /** Questions comptées : tirées, notées, non écartées par un embranchement. */
  counted(): Question[] { return this.list.filter(q => this.isGraded(q) && !this.st(q.id).skip); }
  result(): QuizResult {
    const qs = this.counted(), raw = qs.reduce((a, q) => a + this.st(q.id).pts, 0), max = qs.reduce((a, q) => a + maxPoints(this.f, q), 0);
    const g = this.f.kind === 'graded' && qs.length > 0, p = this.f.settings.passing, pc = max > 0 ? (raw / max) * 100 : 0, E = 1e-9;
    const passed = !g ? null : p.kind === 'points' ? raw + E >= p.value : pc + E >= p.value;
    const grade = g ? (this.f.settings.grades ?? []).slice().sort((a, b) => b.min - a.min).find(x => pc + E >= x.min) : undefined;
    return { graded: g, raw: round2(raw), max: round2(max), percent: round2(pc), passed, right: qs.filter(q => this.st(q.id).ok).length, count: qs.length, grade, late: !!this.s.late };
  }
}
