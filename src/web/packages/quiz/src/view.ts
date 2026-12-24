// Quiz joué dans le module, l'aperçu et le quiz autonome : accueil, questions, retours, temps, liste, résultats, revue.
import { captions } from './cues';
import { evaluate, maxPoints, parseCloze, parseNumber, round2 } from './score';
import { QuizRun, type QuizResult, type RunState } from './run';
import { hotspotText, plain } from './track';
import { quizLabels, type QKey } from './labels';
import { fill, rich } from './rich';
import { h, widget } from './widgets';
import { animate, freeStage, DEFAULT_BOXES, renderObject } from './layout';
import { themeVars } from './theme';
import { normalize, type Answer, type LearnerField, type MediaRef, type Question, type QuizFile } from './types';

export interface QuizSaved { run: RunState; used: number }
export interface QuizViewOptions {
  lang?: string; mediaUrl: (ref: string) => string; learnerName?: string; saved?: QuizSaved; seed?: () => number; now?: () => number;
  onChange?: (s: QuizSaved) => void; onDone?: (r: QuizResult, run: QuizRun) => void; onContinue?: (r: QuizResult) => void; onOpen?: (url: string, newWindow: boolean) => void;
  /** aperçu d'une seule question (éditeur) */ only?: string; retakesAllowed?: () => boolean;
}
const clock = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class QuizView {
  readonly root = h('section', 'qz'); run!: QuizRun; private f: QuizFile; private t: (k: QKey, a?: Record<string, string | number>) => string;
  private live = h('div', 'qz-sr', { 'aria-live': 'polite', 'aria-atomic': 'true' }); private body = h('div', 'qz-body'); private used = 0; private plays = new Map<string, number>();
  private timer = 0; private timeEl: HTMLElement | null = null; private said = new Set<string>(); private phase: 'intro' | 'question' | 'feedback' | 'results' | 'review' = 'intro'; private reviewing = 0;

  constructor(file: QuizFile, private o: QuizViewOptions) {
    this.f = normalize(file); this.t = quizLabels(o.lang ?? this.f.lang); this.root.setAttribute('aria-label', this.t('region', { t: this.f.title })); this.root.append(this.body, this.live);
    const th = { ...this.f.settings.theme }; if (!th.accent && this.f.settings.accent) th.accent = this.f.settings.accent; for (const [k, v] of Object.entries(themeVars(th))) this.root.style.setProperty(k, v);
    if (th.image) { this.root.style.backgroundImage = `url("${o.mediaUrl(th.image.ref).replace(/["\\\n]/g, '')}")`; this.root.classList.add('has-image'); }
    // Le module ne reçoit ni clic ni raccourci venu du quiz (F-133).
    this.root.addEventListener('click', e => e.stopPropagation()); this.root.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });
    this.used = o.saved?.used ?? 0; this.fresh(o.saved?.run);
  }
  private seed() { return this.o.seed?.() ?? Math.floor(Math.random() * 4294967296); }
  private fresh(saved?: RunState) { const vars = this.run?.s.vars; this.run = new QuizRun(this.f, this.seed(), this.o.now, saved); if (vars && !saved) this.run.s.vars = vars; }
  start() {
    if (this.o.only) { this.run.s.order = [this.o.only]; this.run.s.cur = 0; this.question(); return; }
    if (this.run.s.done) this.results();
    else if (Object.keys(this.run.s.q).length || this.run.elapsed) this.go();
    else if ((this.f.intro.show || this.f.settings.learner) && this.used === 0) this.intro();
    else this.go();
    this.timer = window.setInterval(() => this.tick(), 250);
  }
  dispose() { window.clearInterval(this.timer); this.run.leave(); this.run.stopClock(); this.save(); this.root.remove(); }
  private save() { this.o.onChange?.({ run: this.run.s, used: this.used }); }
  private say(s: string) { this.live.textContent = ''; this.live.textContent = s; }
  private page(title: HTMLElement, ...nodes: (HTMLElement | null)[]) {
    this.body.replaceChildren(...nodes.filter((x): x is HTMLElement => !!x)); title.tabIndex = -1; this.root.dataset.phase = this.phase; this.root.scrollTop = 0; this.body.scrollTop = 0; title.focus({ preventScroll: true });
  }
  private btn(cls: string, text: string, f: () => void) { const b = h('button', 'qz-btn ' + cls, { type: 'button' }, text); b.addEventListener('click', f); return b; }

  // ---------------------------------------------------------------- accueil et formulaire (F-079)
  private intro() {
    this.phase = 'intro'; const L = this.f.settings.learner, title = h('h2', 'qz-title', {}, this.f.intro.title || this.f.title), tx = h('div', 'qz-text'); if (this.f.intro.show) rich(tx, this.f.intro.text);
    const form = h('form', 'qz-form', { novalidate: '' }), get: (() => boolean)[] = [];
    if (L) { if (L.title) form.appendChild(h('h3', '', {}, L.title)); if (L.message) form.appendChild(rich(h('div', 'qz-text'), L.message)); for (const x of L.fields) get.push(this.field(form, x)); }
    const go = h('button', 'qz-btn is-main', { type: 'submit' }, this.t('start')); form.appendChild(go);
    form.addEventListener('submit', e => { e.preventDefault(); if (get.map(g => g()).every(Boolean)) this.go(); else form.querySelector<HTMLElement>('[aria-invalid=true]')?.focus(); });
    this.page(title, title, tx, form);
  }
  private field(form: HTMLElement, x: LearnerField): () => boolean {
    const id = 'qz-f-' + x.id, w = h('div', 'qz-field'), i = x.type === 'list' ? h('select', '', { id }) : h('input', '', { id, type: x.type === 'email' ? 'email' : 'text', maxlength: '200', autocomplete: x.type === 'email' ? 'email' : x.prefill ? 'name' : 'off' }), er = h('p', 'qz-err', { id: id + '-e' });
    w.append(h('label', '', { for: id }, x.label + (x.mode === 'optional' ? ` (${this.t('optional')})` : '')), i, er); if (x.type === 'list') { i.appendChild(h('option', '', { value: '' }, this.t('choose'))); for (const o of x.options ?? []) i.appendChild(h('option', '', { value: o }, o)); }
    if (x.prefill === 'name' && this.o.learnerName) i.value = this.o.learnerName; if (x.mode === 'required') i.required = true; i.setAttribute('aria-describedby', id + '-e'); form.appendChild(w);
    return () => {
      const v = i.value.trim(), bad = !v && x.mode === 'required' ? this.t('required') : v && x.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? this.t('email') : '';
      er.textContent = bad; i.setAttribute('aria-invalid', String(!!bad)); if (!bad) { this.run.s.vars[x.label.trim().toLowerCase()] = v; this.run.s.vars[x.id.toLowerCase()] = v; } return !bad;
    };
  }

  // ---------------------------------------------------------------- questions
  private go() { this.run.startClock(); const s = this.run.s; if (s.cur >= s.order.length) { this.done(); return; } this.question(); }
  private media(m: MediaRef, key: string): HTMLElement {
    const src = this.o.mediaUrl(m.ref); if (m.kind === 'image') return h('img', 'qz-img', { src, alt: m.alt ?? '' });
    const w = h('span', 'qz-media'), e = h(m.kind, '', { src, preload: 'metadata' }) as HTMLMediaElement;
    if (!m.maxPlays) { e.controls = true; w.appendChild(e); }
    else {
      const left = () => m.maxPlays! - (this.plays.get(key) ?? 0), lab = () => (left() > 0 ? this.t(m.kind === 'video' ? 'playV' : 'play', { n: left() }) : this.t('playEnd')); const b = h('button', 'qz-btn', { type: 'button' }, lab()); b.disabled = left() <= 0;
      b.addEventListener('click', ev => { ev.stopPropagation(); ev.preventDefault(); if (left() <= 0 || !e.paused) return; this.plays.set(key, (this.plays.get(key) ?? 0) + 1); b.disabled = true; e.currentTime = 0; void e.play().catch(() => undefined); });
      e.addEventListener('ended', () => { b.textContent = lab(); b.disabled = left() <= 0; if (left() <= 0) this.say(this.t('playEnd')); }); if (m.kind === 'video') w.appendChild(e); w.append(b);
    }
    if (m.cues?.length) { const [cc, on] = captions(e, m.cues, this.t('captions')); (m.kind === 'video' ? e : w.firstElementChild!).after(cc); w.appendChild(on); }
    if (m.alt) { const d = h('details'); d.append(h('summary', '', {}, this.t('transcript')), h('p', '', {}, m.alt)); w.appendChild(d); }
    return w;
  }
  private head(q: Question): HTMLElement {
    const hd = h('div', 'qz-head'); hd.appendChild(h('span', 'qz-count', {}, q.type === 'info' ? '' : this.t('count', { n: this.run.number(q.id), total: this.run.total })));
    if (this.f.settings.showPoints && this.run.isGraded(q)) hd.appendChild(h('span', 'qz-pts', {}, this.t('points', { p: round2(maxPoints(this.f, q)) })));
    this.timeEl = null; if (this.run.remaining() !== null || q.timeLimit) { this.timeEl = h('span', 'qz-time', { role: 'timer', 'aria-live': 'off' }); hd.appendChild(this.timeEl); }
    if (this.f.settings.showList && this.run.total > 1 && !this.o.only) hd.appendChild(this.btn('qz-list-b', this.t('list'), () => this.listDialog())); return hd;
  }
  private question() {
    const q = this.run.current!; this.phase = 'question'; if (q.type !== 'info') this.run.enter(q.id);
    const st = this.run.st(q.id), end = this.f.settings.submit === 'end', title = h('h2', 'qz-q', { id: 'qz-t-' + q.id }); let text: HTMLElement | null = null;
    if (q.type === 'info') { title.textContent = q.title || this.f.title; text = rich(h('div', 'qz-text'), q.prompt, this.run.s.vars); } else rich(title, q.prompt, this.run.s.vars);
    const media = q.media && q.type !== 'hotspot' ? this.media(q.media, q.id) : null; const err = h('p', 'qz-err', { role: 'alert' }), fb = h('div', 'qz-fb', { role: 'status' }), foot = h('div', 'qz-foot');
    let w: HTMLElement | null = null;
    const draw = (off: boolean, reveal: boolean) => { const n = q.type === 'info' ? h('div') : widget({ f: this.f, q, seed: this.run.s.seed, a: st.a, off, reveal, graded: this.run.isGraded(q), t: this.t, vars: this.run.s.vars, labelId: 'qz-t-' + q.id, say: s => this.say(s), media: m => this.media(m, q.id + m.ref), set: (a: Answer | undefined) => { this.run.answer(q.id, a); err.textContent = ''; this.save(); } }); w?.replaceWith(n); w = n; };
    draw(false, false);
    const advance = () => { const n = this.run.after(q.id); if (n === null) { if (this.o.only) { this.o.onContinue?.(this.run.result()); return; } this.done(); } else { this.run.s.cur = n; this.save(); this.question(); } };
    const submit = (force = false) => {
      const ev = evaluate(q, st.a);
      if (!force && !ev.answered && !q.survey && this.run.isGraded(q)) { err.textContent = this.t('needAnswer'); return; }
      if (!force && q.type === 'numeric' && st.a?.t === 'text' && parseNumber(st.a.v) === null) { err.textContent = this.t('notNumber'); return; }
      this.run.leave(); const v = this.run.submit(q.id, force); this.phase = v.final ? 'feedback' : 'question'; this.root.dataset.phase = this.phase; this.save(); const mode = q.feedback?.mode ?? 'result', g = this.run.isGraded(q);
      if (!g) { if (mode !== 'none' && q.feedback?.any) { fb.className = 'qz-fb is-info'; fb.replaceChildren(); rich(fb, q.feedback.any, this.run.s.vars); draw(true, false); foot.replaceChildren(this.btn('is-main', this.t('next'), advance)); foot.querySelector('button')!.focus(); } else advance(); return; }
      if (mode === 'none') { if (v.final) { advance(); return; } }
      const part = !v.correct && v.points > 0; fb.className = 'qz-fb ' + (v.correct ? 'is-ok' : v.final ? (part ? 'is-part' : 'is-ko') : 'is-info'); fb.replaceChildren(h('p', 'qz-fb-t', {}, v.final || v.correct ? (v.correct ? '✓ ' : part ? '◐ ' : '✕ ') + this.t(v.correct ? 'ok' : part ? 'partial' : 'ko') : this.t('ko')));
      if (mode === 'choice' && st.a?.t === 'ids') { for (const id of st.a.v) { const c = q.choices?.find(x => x.id === id); if (c?.feedback) rich(fb, c.feedback, this.run.s.vars); } } // plusieurs réponses : les retours s'ajoutent dans l'ordre choisi
      else { const s = v.correct ? q.feedback?.correct : v.final ? q.feedback?.incorrect : q.feedback?.retry || this.t('retry'); if (s) rich(fb, s, this.run.s.vars); }
      if (this.f.settings.showPoints && v.final) fb.appendChild(h('p', 'qz-fb-p', {}, this.t('got', { p: round2(v.points), m: round2(v.max) })));
      if (v.final) { const rev = this.f.settings.reveal; draw(true, rev); if (rev && !v.correct) { const a = correctText(q); if (a && !['single', 'truefalse', 'multiple'].includes(q.type)) fb.appendChild(h('p', '', {}, this.t('correctIs', { a }))); } foot.replaceChildren(this.btn('is-main', this.t('next'), advance)); foot.querySelector('button')!.focus(); }
      else { if (Number.isFinite(v.attemptsLeft)) fb.appendChild(h('p', '', {}, this.t('attempts', { n: v.attemptsLeft }))); this.run.enter(q.id); }
    };
    this.expire = () => { this.say(this.t('timeUp')); if (end) { this.run.submit(q.id, true); advance(); } else submit(true); };
    if (q.type === 'info') { foot.appendChild(this.btn('is-main', this.t('next'), () => { st.done = true; advance(); })); }
    else if (end) {
      const mk = this.btn('', this.t(st.mark ? 'marked' : 'mark'), () => { st.mark = !st.mark; mk.textContent = this.t(st.mark ? 'marked' : 'mark'); mk.setAttribute('aria-pressed', String(st.mark)); this.save(); }); mk.setAttribute('aria-pressed', String(!!st.mark)); mk.classList.add('qz-mark');
      const cur = this.run.s.cur, last = cur === this.run.s.order.length - 1; if (cur > 0) foot.appendChild(this.btn('qz-prev', this.t('prev'), () => { this.run.s.cur--; this.save(); this.question(); })); foot.appendChild(mk);
      foot.appendChild(last ? this.btn('is-main', this.t('finish'), () => this.confirm()) : this.btn('is-main', this.t('next'), () => { this.run.s.cur++; this.save(); this.question(); }));
    } else {
      if (this.f.settings.allowSkip && !this.o.only && this.run.list.some(x => x.id !== q.id && !this.run.st(x.id).done && !this.run.st(x.id).skip)) foot.appendChild(this.btn('qz-skip', this.t('skip'), () => { const i = this.run.after(q.id); if (i !== null) { this.run.s.cur = i; this.save(); this.question(); } }));
      foot.appendChild(this.btn('is-main', this.t('submit'), () => submit()));
      w!.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.target as Element).matches('input:not([type=checkbox]):not([type=radio])')) { e.preventDefault(); submit(); } });
    }
    this.save(); const ly = q.layout, head = this.head(q); this.root.classList.toggle('is-free', ly?.mode === 'free');
    if (ly?.mode === 'free') { const mount = h('div', 'qz-w'); mount.appendChild(w!); const st2 = freeStage(ly.boxes ?? DEFAULT_BOXES, title, text, mount, media, (ly.objects ?? []).map(x => renderObject(x, m => this.media(m, q.id + x.id), this.run.s.vars))); this.page(title, head, st2, err, fb, foot); }
    else {
      const side = media && (ly?.media === 'left' || ly?.media === 'right'), wrap = side ? h('div', 'qz-side' + (ly!.media === 'right' ? ' is-right' : '')) : null; if (wrap) { const c = h('div'); c.appendChild(w!); wrap.append(media!, c); }
      if (ly?.columns && ly.columns > 1) this.body.style.setProperty('--qz-cols', String(ly.columns)); else this.body.style.removeProperty('--qz-cols');
      this.page(title, head, title, text, wrap ?? media, wrap ? null : w, err, fb, foot);
    }
    if (st.n === 0 && !st.a) animate(this.body, q);
    this.tick();
  }
  private expire: () => void = () => undefined;
  private tick() {
    if (this.phase !== 'question' && this.phase !== 'feedback') return; const q = this.run.current; if (!q) return;
    const all = this.run.remaining(), mine = this.phase === 'question' ? this.run.qRemaining(q.id) : null;
    if (all !== null && all <= 0) { this.say(this.t('quizUp')); this.done(true); return; }
    if (mine !== null && mine <= 0) { this.expire(); return; }
    const m = Math.min(all ?? Infinity, mine ?? Infinity); if (this.timeEl) this.timeEl.textContent = Number.isFinite(m) ? this.t('left', { t: clock(m) }) : '';
    if (this.timeEl) this.timeEl.classList.toggle('is-low', m <= 10_000);
    for (const s of [60, 10]) { const k = `${mine !== null && m === mine ? q.id : ''}:${s}`; if (m <= s * 1000 && m > (s - 3) * 1000 && !this.said.has(k)) { this.said.add(k); this.say(this.t('leftSay', { t: clock(m) })); } } // deux annonces seulement
  }

  // ---------------------------------------------------------------- boîtes de dialogue
  private dialog(title: string, fill: (d: HTMLElement, close: () => void) => HTMLElement) {
    const back = document.activeElement as HTMLElement | null, d = h('div', 'qz-dlg', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'qz-dlg-t' }); d.appendChild(h('h3', '', { id: 'qz-dlg-t' }, title)); this.body.inert = true;
    const close = () => { d.remove(); this.body.inert = false; if (back?.isConnected) back.focus(); }; const first = fill(d, close);
    d.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Tab') { const b = Array.from(d.querySelectorAll<HTMLElement>('button:not(:disabled)')); const i = b.indexOf(document.activeElement as HTMLElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length]?.focus(); } });
    this.root.appendChild(d); first.focus();
  }
  private confirm() {
    const un = this.run.unanswered();
    this.dialog(this.t('confirmT'), (d, close) => { d.appendChild(h('p', '', {}, un.length ? this.t('confirmB', { n: un.length, l: un.map(q => this.run.number(q.id)).join(', ') }) : this.t('confirmB0'))); const r = h('div', 'qz-foot'), no = this.btn('', this.t('cancel'), close); r.append(no, this.btn('is-main', this.t('finish'), () => { close(); this.done(); })); d.appendChild(r); return no; });
  }
  private listDialog() {
    this.dialog(this.t('list'), (d, close) => {
      const ol = h('ol', 'qz-list'), end = this.f.settings.submit === 'end'; let cur: HTMLElement | null = null;
      this.run.s.order.forEach((id, i) => {
        const q = this.run.questions.get(id)!, st = this.run.st(id); if (q.type === 'info' || st.skip) return; const s: string[] = [];
        if (i === this.run.s.cur) s.push(this.t('stCur')); if (st.done && !end) s.push(st.ok === null || (q.feedback?.mode === 'none') ? this.t('stAnswered') : this.t(st.ok ? 'stOk' : 'stKo')); else s.push(this.t(evaluate(q, st.a).answered && end ? 'stAnswered' : 'stTodo')); if (st.mark) s.push('⚑ ' + this.t('stMark'));
        const b = this.btn('qz-li', '', () => { close(); this.run.leave(); this.run.s.cur = i; this.save(); this.question(); }); b.append(h('b', '', {}, `${this.run.number(id)}. ${plain(fill(q.prompt, this.run.s.vars))}`), h('span', '', {}, s.join(' · '))); b.disabled = st.done || (!end && !this.f.settings.allowSkip && i !== this.run.s.cur); if (i === this.run.s.cur) cur = b; const li = h('li'); li.appendChild(b); ol.appendChild(li);
      });
      const x = this.btn('', this.t('close'), close), r = h('div', 'qz-foot'); r.appendChild(x); if (end) r.appendChild(this.btn('is-main', this.t('finish'), () => { close(); this.confirm(); })); d.append(ol, r); return cur && !(cur as HTMLButtonElement).disabled ? cur : x;
    });
  }

  // ---------------------------------------------------------------- résultats (F-080, F-081)
  private done(late = false) { const r = this.run.finish(late); this.used++; this.save(); this.o.onDone?.(r, this.run); const p = r.passed === false ? this.f.settings.fail : this.f.settings.pass; if (p.show === 'hidden') { this.leave(r); return; } this.results(); }
  private leave(r: QuizResult) { const e = this.f.settings.end; if (e.kind === 'url' && /^https?:\/\//i.test(e.url)) (this.o.onOpen ?? ((u, n) => (n ? window.open(u, '_blank', 'noopener') : window.location.assign(u))))(e.url, e.newWindow); this.o.onContinue?.(r); }
  private retakesLeft() { const n = this.f.settings.retakes; return this.o.retakesAllowed?.() === false ? 0 : n < 0 ? Infinity : Math.max(0, n + 1 - this.used); }
  private results() {
    this.phase = 'results'; const r = this.run.result(), s = this.f.settings, pg = r.passed === false ? s.fail : s.pass, title = h('h2', 'qz-title', {}, r.graded ? this.t('results') : this.f.title), box = h('div', 'qz-res');
    if (r.graded) {
      const need = s.passing.kind === 'percent' ? s.passing.value : r.max ? (100 * s.passing.value) / r.max : 0; const st = h('p', 'qz-status ' + (r.passed ? 'is-ok' : 'is-ko'), {}, (r.passed ? '✓ ' : '✕ ') + this.t(r.passed ? 'passed' : 'failed'));
      const fmt = (n: number) => n.toLocaleString(this.o.lang ?? this.f.lang); const bar = h('div', 'qz-bar', { role: 'img', 'aria-label': `${fmt(r.percent)} %. ${this.t('need', { v: fmt(round2(need)) + ' %' })}` }), fill = h('span', 'qz-bar-f'), th = h('span', 'qz-bar-t'); fill.style.width = Math.max(0, Math.min(100, r.percent)) + '%'; th.style.left = Math.max(0, Math.min(100, need)) + '%'; bar.append(fill, th);
      box.append(st, h('p', 'qz-big', {}, fmt(r.percent) + ' %'), bar, h('p', '', {}, [this.t('score', { r: fmt(r.raw), m: fmt(r.max) }), this.t('need', { v: s.passing.kind === 'percent' ? fmt(s.passing.value) + ' %' : fmt(s.passing.value) + ' pts' }), this.t('right', { r: r.right, n: r.count })].join(' · ')));
      if (r.late) box.appendChild(h('p', '', {}, this.t('late'))); if (r.grade) { box.appendChild(h('p', 'qz-grade', {}, this.t('level', { l: r.grade.label }))); if (r.grade.comment) rich(box, r.grade.comment, this.run.s.vars); }
    } else box.appendChild(h('p', '', {}, this.t('done')));
    if (pg.message) rich(box, pg.message, this.run.s.vars);
    const foot = h('div', 'qz-foot'), left = this.retakesLeft();
    if (pg.show === 'full') foot.appendChild(this.btn('qz-review', this.t('review'), () => { this.reviewing = 0; this.review(); })); if (s.allowPrint && pg.show === 'full') foot.appendChild(this.btn('qz-print', this.t('print'), () => window.print()));
    if (left > 0 && r.graded && !(r.passed && r.percent >= 100)) foot.appendChild(this.btn('qz-again', Number.isFinite(left) ? this.t('againN', { n: left }) : this.t('again'), () => { this.fresh(); this.said.clear(); this.plays.clear(); this.save(); this.go(); }));
    foot.appendChild(this.btn('is-main qz-continue', this.t('cont'), () => this.leave(r)));
    let det: HTMLElement | null = null;
    if (pg.show === 'full') {
      det = h('div', 'qz-detail'); det.appendChild(h('h3', '', {}, this.t('detail'))); const tb = h('table'), hd = h('tr'); for (const k of ['q', 'a', 'r', 'p'] as QKey[]) hd.appendChild(h('th', '', { scope: 'col' }, this.t(k))); const thd = h('thead'); thd.appendChild(hd); const b = h('tbody'); tb.append(thd, b);
      for (const q of this.run.list) { const st = this.run.st(q.id); if (q.type === 'info' || st.skip) continue; const g = this.run.isGraded(q), tr = h('tr'), a = answerText(q, st.a) || this.t('noAnswer'), res = !g ? '—' : st.ok ? '✓ ' + this.t('ok') : st.pts > 0 ? '◐ ' + this.t('partial') : '✕ ' + this.t('ko'); tr.append(h('th', '', { scope: 'row' }, `${this.run.number(q.id)}. ${plain(fill(q.prompt, this.run.s.vars))}`), h('td', '', {}, a), h('td', g ? (st.ok ? 'is-ok' : 'is-ko') : '', {}, res), h('td', 'num', {}, g ? `${round2(st.pts)} / ${round2(maxPoints(this.f, q))}` : this.t('notScored'))); b.appendChild(tr); }
      det.append(tb, h('p', 'qz-when', {}, this.t('when', { d: new Date(this.run.s.start + this.run.elapsed).toLocaleString(this.o.lang ?? this.f.lang), t: clock(this.run.elapsed) })));
    }
    this.page(title, title, box, foot, det);
  }
  private review() {
    this.phase = 'review'; const qs = this.run.list.filter(q => q.type !== 'info' && !this.run.st(q.id).skip), q = qs[this.reviewing], st = this.run.st(q.id), g = this.run.isGraded(q), show = this.f.settings.showCorrect;
    const title = h('h2', 'qz-q', { id: 'qz-t-' + q.id }); rich(title, q.prompt, this.run.s.vars); this.timeEl = null; const hd = h('div', 'qz-head'); hd.appendChild(h('span', 'qz-count', {}, this.t('count', { n: this.reviewing + 1, total: qs.length })));
    const w = widget({ f: this.f, q, seed: this.run.s.seed, a: st.a, off: true, reveal: show, graded: g, t: this.t, vars: this.run.s.vars, labelId: 'qz-t-' + q.id, say: () => undefined, media: m => this.media({ ...m, maxPlays: undefined }, q.id), set: () => undefined }), fb = h('div', 'qz-fb ' + (g ? (st.ok ? 'is-ok' : 'is-ko') : 'is-info'));
    fb.appendChild(h('p', 'qz-fb-t', {}, g ? (st.ok ? '✓ ' + this.t('ok') : '✕ ' + this.t('ko')) : this.t('notScored'))); if (g && show && !st.ok) { const a = correctText(q); if (a) fb.appendChild(h('p', '', {}, this.t('correctIs', { a }))); }
    const foot = h('div', 'qz-foot'); if (this.reviewing > 0) foot.appendChild(this.btn('', this.t('prev'), () => { this.reviewing--; this.review(); })); foot.appendChild(this.btn('', this.t('back'), () => this.results())); if (this.reviewing < qs.length - 1) foot.appendChild(this.btn('is-main', this.t('next'), () => { this.reviewing++; this.review(); }));
    this.page(title, hd, title, q.media && q.type !== 'hotspot' ? this.media({ ...q.media, maxPlays: undefined }, q.id) : null, w, fb, foot);
  }
}
const NUM = { eq: '=', ne: '≠', gt: '>', ge: '≥', lt: '<', le: '≤', between: '' } as const;
export function correctText(q: Question): string {
  switch (q.type) {
    case 'single': case 'truefalse': case 'multiple': return (q.choices ?? []).filter(c => c.correct).map(c => plain(c.text)).join(' ; ');
    case 'short': return q.accept?.[0] ?? '';
    case 'numeric': return (q.conditions ?? []).map(c => (c.op === 'between' ? `${c.a} – ${c.b}` : c.op === 'eq' ? String(c.a) : `${NUM[c.op]} ${c.a}`)).join(' ; ');
    case 'sequence': return (q.items ?? []).map((i, n) => `${n + 1}. ${plain(i.text)}`).join(' ; ');
    case 'matching': return (q.pairs ?? []).map(p => `${plain(p.left)} → ${plain(p.right)}`).join(' ; ');
    case 'cloze': return parseCloze(q).blanks.map(b => b.answers[0]).join(' ; ');
    case 'hotspot': return (q.zones ?? []).filter(z => z.correct).map(z => z.name).join(' ; ');
    case 'sort': return (q.objects ?? []).filter(o => o.target).map(o => `${plain(o.text)} → ${plain(q.targets?.find(t => t.id === o.target)?.text ?? '')}`).join(' ; ');
    default: return '';
  }
}
export function answerText(q: Question, a: Answer | undefined): string {
  if (!a) return ''; const c = (id: string) => plain((q.choices ?? q.items ?? []).find(x => x.id === id)?.text ?? '');
  switch (a.t) {
    case 'text': return a.v.trim(); case 'blanks': return a.v.map(x => x || '—').join(' ; '); case 'points': return hotspotText(q, a);
    case 'ids': return q.type === 'hotspot' ? hotspotText(q, a) : a.v.map((x, i) => (q.type === 'sequence' ? `${i + 1}. ` : '') + c(x)).join(' ; ');
    case 'map': return q.type === 'matching' ? (q.pairs ?? []).filter(p => a.v[p.id]).map(p => `${plain(p.left)} → ${plain(a.v[p.id])}`).join(' ; ') : q.type === 'likert' ? (q.statements ?? []).filter(s => a.v[s.id]).map(s => `${plain(s.text)} : ${q.scale?.[Number(a.v[s.id]) - 1]}`).join(' ; ') : (q.objects ?? []).filter(o => a.v[o.id]).map(o => `${plain(o.text)} → ${plain(q.targets?.find(t => t.id === a.v[o.id])?.text ?? '')}`).join(' ; ');
  }
}
