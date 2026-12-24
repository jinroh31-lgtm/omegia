// Lecture du dialogue (F-096) : décor, personnage, réplique, réponses ; état repris, échange relisible, bilan.
import { plain, rich, themeVars } from '@loriot/quiz';
import { backdrop, person } from './art';
import { band, mood, reach, result, sceneOf, score } from './graph';
import { label } from './labels';
import { normalize, type DialogueFile, type DialogueResult, type DialogueSaved, type Expr, type Scene, type Step } from './types';

export interface DialogueOptions { lang?: string; mediaUrl?: (r: string) => string; saved?: DialogueSaved; /** essai depuis une scène */ from?: string; onChange?: (s: DialogueSaved) => void; onDone?: (r: DialogueResult, path: Step[]) => void; /** présent dans un cours : bouton Continuer */ onContinue?: (r: DialogueResult) => void }
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', a: Record<string, string> = {}, text?: string) { const e = document.createElement(tag); if (cls) e.className = cls; for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; }
const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class DialogueView {
  readonly root: HTMLElement; readonly file: DialogueFile; path: Step[] = []; at = ''; private done = false; private t; private max: number; private t0 = 0; private audio = new Audio(); private queue: string[] = []; private note = '';
  private back = h('div', 'dg-back', { 'aria-hidden': 'true' }); private who = h('div', 'dg-who'); private box = h('div', 'dg-box'); private head = h('header', 'dg-head'); private moodEl = h('p', 'dg-mood', { role: 'status' }); private scoreEl = h('p', 'dg-score'); private logBtn: HTMLButtonElement; private size: ResizeObserver;

  constructor(file: DialogueFile, private o: DialogueOptions = {}) {
    const f = this.file = normalize(file); this.t = label(o.lang ?? f.lang); this.max = reach(f).max; const r = this.root = h('section', 'qz dg', { 'aria-label': f.title || 'Dialogue', lang: f.lang }); for (const [k, v] of Object.entries(themeVars(f.theme ?? {}))) r.style.setProperty(k, v);
    if (f.showTitle && f.title) this.head.appendChild(h('h2', '', {}, f.title)); this.logBtn = this.btn(this.t('log'), () => this.log()); this.head.append(this.moodEl, this.scoreEl, this.logBtn); r.append(this.back, this.head, this.who, this.box); this.size = new ResizeObserver(() => r.classList.toggle('is-narrow', r.offsetWidth < 680)); this.audio.addEventListener('ended', () => this.playNext());
  }
  private btn(t: string, fn: () => void, cls = '') { const b = h('button', 'qz-btn ' + cls, { type: 'button' }, t); b.addEventListener('click', fn); return b; }
  private url(r: string) { return (this.o.mediaUrl ?? (x => x))(r); }
  start() {
    this.size.observe(this.root); const s = this.o.saved, f = this.file;
    if (s && sceneOf(f, s.at)) { this.path = s.path.filter(p => sceneOf(f, p.s)?.replies.some(r => r.id === p.r)); this.done = !!s.done; this.show(s.at, false); return; }
    if (this.o.from) { this.show(this.o.from, true); return; } const first = sceneOf(f, f.start); if (!first) return; this.scenery(first); this.top();
    const go = this.btn(this.t('start'), () => this.show(f.start, true), 'is-main'); if (!f.intro.trim() && !f.scenes.some(x => x.voice || x.asideVoice)) { this.show(f.start, false); return; } this.box.replaceChildren(rich(h('div', 'dg-aside'), f.intro.trim() || f.title), this.foot(go));
  }
  dispose() { this.audio.pause(); this.audio.removeAttribute('src'); this.size.disconnect(); this.root.remove(); }
  private foot(...b: HTMLElement[]) { const x = h('div', 'qz-foot'); x.append(...b); return x; }
  private play(refs: (string | undefined)[]) { this.queue = refs.filter((x): x is string => !!x); this.playNext(); }
  private playNext() { const n = this.queue.shift(); if (!n) return; this.audio.src = this.url(n); this.audio.play().catch(() => { this.queue = []; }); }
  private character(id: string, e: Expr) { const c = this.file.cast.find(x => x.id === id); if (!c) return null; if (c.look) return person(c.look, e); const p = c.photos?.[e] ?? c.photos?.neutral; return p ? h('img', '', { src: this.url(p.ref), alt: '' }) : null; }
  private scenery(s: Scene) {
    const b = s.backdrop; if (this.back.dataset.k !== JSON.stringify(b)) { this.back.dataset.k = JSON.stringify(b); this.back.replaceChildren(b.kind === 'image' && b.media ? h('img', '', { src: this.url(b.media.ref), alt: '' }) : backdrop(b.id)); }
    const c = this.character(s.who, s.expr); this.who.replaceChildren(...(c ? [c] : [])); this.root.classList.toggle('no-who', !c); this.root.dataset.expr = s.expr;
  }
  private top() { const f = this.file, m = mood(f, this.path), n = score(f, this.path); this.moodEl.hidden = !f.mood || !this.path.length || this.done; if (this.moodEl.textContent !== this.t(`mood_${m}`)) this.moodEl.textContent = this.t(`mood_${m}`); this.moodEl.dataset.m = m; this.scoreEl.hidden = !(f.score.on && f.score.show && f.score.mode === 'sum') || this.done; this.scoreEl.textContent = this.t('scoreNow', { n }); this.logBtn.hidden = !f.history || !this.path.length; }
  private line(s: Scene): HTMLElement[] {
    const c = this.file.cast.find(x => x.id === s.who), o: HTMLElement[] = []; if (this.note) o.push(rich(h('div', 'dg-note'), this.note)); if (s.aside?.trim()) o.push(rich(h('div', 'dg-aside'), s.aside));
    if (s.line.trim()) { const q = h('div', 'dg-line'); if (c) { const n = h('p', 'dg-name', {}, c.name); n.appendChild(h('span', 'dg-sr', {}, ` (${this.t(`x_${s.expr}`)}) : `)); q.appendChild(n); } q.appendChild(rich(h('div'), s.line)); if (s.voice || s.asideVoice) { const b = h('button', 'dg-say', { type: 'button', 'aria-label': this.t('replay'), title: this.t('replay') }); b.addEventListener('click', () => this.play([s.asideVoice?.ref, s.voice?.ref])); q.appendChild(b); } o.push(q); } return o;
  }
  private show(id: string, speak: boolean) {
    const s = sceneOf(this.file, id); if (!s) return; this.at = id; this.t0 = performance.now(); this.scenery(s); if (s.end) { this.finish(s, speak); return; } this.top();
    const say = h('div', 'dg-say-box', { tabindex: '-1' }), list = h('ul', 'dg-replies', { 'aria-label': this.t('replies') }); say.append(...this.line(s)); this.note = '';
    for (const r of s.replies) { const li = h('li'), b = h('button', 'dg-r', { type: 'button' }); b.appendChild(h('span', '', {}, plain(r.text))); b.dataset.r = r.id; b.addEventListener('click', () => this.choose(s, r.id)); li.appendChild(b); if (r.voice) { const v = h('button', 'dg-say', { type: 'button', 'aria-label': this.t('listen', { t: plain(r.text) }), title: this.t('listen', { t: '' }).replace(/\s*:\s*$/, '') }); v.addEventListener('click', () => this.play([r.voice!.ref])); li.appendChild(v); } list.appendChild(li); }
    this.box.replaceChildren(say, h('p', 'dg-ask', { 'aria-hidden': 'true' }, this.t('replies')), list); this.box.scrollTop = 0; if (speak) { say.focus({ preventScroll: true }); this.play([s.asideVoice?.ref, s.voice?.ref]); }
  }
  private choose(s: Scene, id: string) { const r = s.replies.find(x => x.id === id)!; this.audio.pause(); this.queue = []; if (!sceneOf(this.file, r.to)) { this.root.querySelector('.dg-note')?.remove(); this.box.prepend(h('p', 'dg-note', { role: 'alert' }, this.t('broken'))); return; } this.path.push({ s: s.id, r: id, ms: Math.round(performance.now() - this.t0) }); this.note = r.feedback?.trim() ?? ''; this.show(r.to, true); if (!this.done) this.save(); }
  private save() { this.o.onChange?.({ at: this.at, path: this.path, ...(this.done ? { done: true } : {}) }); }
  result() { const s = sceneOf(this.file, this.at); return s?.end ? result(this.file, this.path, s, this.max) : null; }
  private finish(s: Scene, speak: boolean) {
    const f = this.file, r = result(f, this.path, s, this.max), fresh = !this.done; this.done = true; this.top(); const say = h('div', 'dg-say-box', { tabindex: '-1' }), res = h('div', `dg-res${r.passed === null ? '' : r.passed ? ' is-ok' : ' is-ko'}`); say.append(...this.line(s)); this.note = '';
    res.appendChild(h('h3', '', {}, s.title || this.t('done'))); if (r.passed !== null) res.appendChild(h('p', 'dg-state', {}, `${r.passed ? '✓' : '↻'} ${this.t(r.passed ? 'passed' : 'failed')}`)); if (f.score.on && f.score.show) res.appendChild(h('p', '', {}, `${this.t('score', { n: r.raw, m: r.max })} (${Math.round(r.percent)} %)`)); const b = band(f, r.percent); if (b) res.appendChild(rich(h('div'), b.text));
    if (f.history && this.path.length) { const d = h('details', 'dg-path'); d.append(h('summary', '', {}, `${this.t('path')} · ${this.t('time', { t: clock(r.ms) })}`), this.report()); res.appendChild(d); }
    const a: HTMLElement[] = []; if (f.restart) a.push(this.btn(this.t('again'), () => this.again())); const u = r.passed === false ? f.links?.fail : f.links?.pass; if (!this.o.onContinue && u && /^https?:\/\//i.test(u)) { const l = h('a', 'qz-btn is-main', { href: u, target: '_blank', rel: 'noopener' }, this.t('open')); a.push(l); } if (this.o.onContinue) a.push(this.btn(this.t('cont'), () => this.o.onContinue!(r), 'is-main'));
    this.box.replaceChildren(say, res, ...(a.length ? [this.foot(...a)] : [])); this.box.scrollTop = 0; if (speak) { say.focus({ preventScroll: true }); this.play([s.asideVoice?.ref, s.voice?.ref]); } if (fresh) { this.save(); this.o.onDone?.(r, this.path); }
  }
  private again() { this.path = []; this.done = false; this.note = ''; this.show(this.o.from ?? this.file.start, true); this.save(); }
  private report() { const f = this.file, ol = h('ol'); for (const p of this.path) { const s = sceneOf(f, p.s)!, r = s.replies.find(x => x.id === p.r)!, li = h('li'), n = f.cast.find(c => c.id === s.who)?.name ?? this.t('narrator'); li.append(h('p', '', {}, `${n} : ${plain(s.line || s.aside || '')}`), h('p', 'dg-mine', {}, `${this.t('you')} : ${plain(r.text)}${f.score.on && f.score.show && f.score.mode === 'sum' && this.done ? ` — ${this.t('pts', { n: (r.points > 0 ? '+' : '') + r.points })}` : ''}`)); ol.appendChild(li); } return ol; }
  private log() { const d = h('div', 'dg-log', { role: 'dialog', 'aria-modal': 'true', 'aria-label': this.t('log') }), rest = [this.head, this.box], close = () => { d.remove(); rest.forEach(x => { x.inert = false; }); this.logBtn.focus(); }, c = this.btn(this.t('logClose'), close, 'is-main'); rest.forEach(x => { x.inert = true; }); d.append(h('h3', '', {}, this.t('log')), this.report(), c); d.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(); }); this.root.appendChild(d); c.focus(); }
}
