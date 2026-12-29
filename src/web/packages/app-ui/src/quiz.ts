// Éditeur de quiz (F-064 à F-081, maquette l3a) : liste, contenu, propriétés ; tout changement passe par `edit` (annulation, contrôle, brouillon).
import { calm } from './calm';
import { cueBlock, cuesAnswer } from './cues';
import { check, contrast, DEFAULT_BOXES, isHex, place, renderObject, THEMES, themeVars, type Anim, type Box, type Layout, type QObject, type QuizTheme, correctText, draw, displayOrder, importRows, maxPoints, maxRange, normalize, parseCloze, parseCsv, PARTIAL_OK, plain, QuizView, rich, round2, SETTINGS, TEMPLATE, graded, type Branch, type Group, type MediaRef, type Problem, type Question, type QuestionType, type QuizFile, type Zone } from '@loriot/quiz';
import { el, onMessage, send, undoRedoKeys } from './bridge';
import { L, lang, type EKey } from './quiz-labels';
import { recordVoice } from './voice-rec';
import { A, type AKey } from './ai-labels';
import { answer, area, ask, chars, field as aiField, notice as aiNotice, type Engine } from './ai-core';

type Target = { kind: 'next' | 'end' | 'stay' } | { kind: 'slide'; slide: string };
interface Attach { slide: string; n: number; placed: boolean; where: 'new' | 'current'; gate: 'none' | 'attempt' | 'pass'; onPass: Target; onFail: Target; detach?: boolean }
interface Init { file: QuizFile | null; slides: { key: string; n: number; title: string }[]; attach: Attach | null; standalone: boolean; readOnly: boolean; isNew: boolean; hostTheme?: QuizTheme | null; defaultTheme?: QuizTheme | null }

const uid = () => 'i' + Array.from(crypto.getRandomValues(new Uint8Array(5)), b => b.toString(16).padStart(2, '0')).join('');
const TYPES: { g: EKey; t: QuestionType[] }[] = [{ g: 'gScored', t: ['single', 'truefalse', 'multiple', 'short', 'numeric', 'sequence', 'matching', 'cloze', 'hotspot', 'sort'] }, { g: 'gOther', t: ['likert', 'essay', 'info'] }];
const app = document.getElementById('app')!;
let f: QuizFile, init: Init, sel = 'settings', dirty = false, view: QuizView | null = null, problems: Problem[] = [];
const past: string[] = [], future: string[] = []; let lastKey = '', lastAt = 0;
const snap = () => JSON.stringify([f, init.attach]);

function blank(): QuizFile { return normalize({ format: 'omegia.quiz', version: 1, id: '', title: L('newTitle'), lang, kind: 'graded', intro: { show: false, title: '', text: '' }, settings: { ...SETTINGS, ...(base ? { theme: base } : {}) }, groups: [{ id: uid(), title: L('group') + ' 1', mode: 'all', questions: [] }] }); }
const multi = new Set<string>(); let tab: 'content' | 'layout' = 'content', picked: string | null = null;
function make(type: QuestionType): Question {
  const c = (text = '', correct = false) => ({ id: uid(), text, correct }), q: Question = { id: uid(), type, prompt: '', feedback: { mode: type === 'info' ? 'none' : 'result' } };
  switch (type) {
    case 'single': case 'multiple': q.choices = [c('', true), c(), c()]; if (type === 'multiple') q.partial = 'rightMinusWrong'; break;
    case 'truefalse': q.choices = [c(L('yes'), true), c(L('no'))]; break;
    case 'short': q.accept = []; break; case 'numeric': q.conditions = [{ op: 'eq', a: NaN }]; break;
    case 'sequence': q.items = [0, 1, 2].map(() => ({ id: uid(), text: '' })); break; case 'matching': q.pairs = [0, 1, 2].map(() => ({ id: uid(), left: '', right: '' })); q.decoys = []; break;
    case 'cloze': q.text = ''; q.clozeMode = 'type'; q.partial = 'proportion'; break; case 'hotspot': q.zones = []; break;
    case 'sort': q.targets = [0, 1].map(() => ({ id: uid(), text: '' })); q.objects = [0, 1, 2].map(() => ({ id: uid(), text: '' })); break;
    case 'likert': q.statements = [{ id: uid(), text: '' }]; q.scale = [L('l1'), L('l2'), L('l3'), L('l4')]; q.survey = true; break; case 'essay': q.survey = true; break;
  }
  return q;
}
const all = () => f.groups.flatMap(g => g.questions), byId = (id: string) => all().find(q => q.id === id), groupOf = (id: string) => f.groups.find(g => g.questions.some(q => q.id === id));

/** Point de passage unique des modifications. `key` : frappes successives dans un même champ regroupées en une annulation. */
function edit(fn: () => void, key = '', redraw = true) {
  if (init.readOnly) return; const now = Date.now();
  if (!key || key !== lastKey || now - lastAt > 1500) { past.push(snap()); if (past.length > 200) past.shift(); }
  lastKey = key; lastAt = now; future.length = 0; fn(); after(redraw);
}
let timer = 0;
function after(redraw: boolean) {
  dirty = true; problems = check(f); if (redraw) render(); else { renderList(); renderBar(); showProblems(); }
  window.clearTimeout(timer); timer = window.setTimeout(() => send({ type: 'draft', file: out(), attach: init.attach }), 300);
}
function step(from: string[], to: string[]) { if (!from.length) return; to.push(snap()); [f, init.attach] = JSON.parse(from.pop()!, revive) as [QuizFile, Attach | null]; lastKey = ''; if (!['settings', 'intro', 'results', 'attach'].includes(sel) && !byId(sel) && !f.groups.some(g => g.id === sel)) sel = 'settings'; after(true); }
const revive = (k: string, v: unknown) => ((k === 'a' || k === 'b') && v === null ? NaN : v);
/** Fichier écrit : réponses vides retirées, bilan du contrôle joint (lu par la publication). */
function out(): QuizFile {
  const o = JSON.parse(JSON.stringify(f)) as QuizFile;
  for (const q of o.groups.flatMap(g => g.questions)) { q.accept = q.accept?.filter(x => x.trim()); q.decoys = q.decoys?.filter(x => x.trim()); if (q.type !== 'truefalse') q.choices = q.choices?.filter(c => c.text.trim() || c.media); }
  const p = check(f), n = (x: Problem) => (x.q ? `${L('question').toLowerCase()} ${all().findIndex(q => q.id === x.q) + 1}, ` : '') + L(('e_' + x.code) as EKey, x.args); o.check = { errors: p.filter(x => x.level === 'error').map(n), warnings: p.filter(x => x.level === 'warning').map(n) };
  return o;
}
function save() { if (init.readOnly) return; window.clearTimeout(timer); send({ type: 'save', file: out(), attach: init.attach }); }

// ------------------------------------------------------------------ petites fabriques
const btn = (text: string, fn: () => void, cls = '', aria?: string) => { const b = el('button', { type: 'button', class: cls, ...(aria ? { 'aria-label': aria, title: aria } : {}) }, text); b.addEventListener('click', fn); return b; };
let seq = 0;
function labelled(host: HTMLElement, text: string, input: HTMLElement, help?: string) { const id = input.id || (input.id = 'e' + ++seq); const w = el('div', { class: 'qe-f' }); w.append(el('label', { for: id }, text), input); if (help) { const p = el('p', { class: 'muted qe-help', id: id + 'h' }, help); input.setAttribute('aria-describedby', id + 'h'); w.appendChild(p); } host.appendChild(w); return w; }
function text(host: HTMLElement, label: string, v: string, set: (v: string) => void, o: { area?: boolean; rows?: number; help?: string; ph?: string; key?: string } = {}) {
  const i = o.area ? el('textarea', { rows: String(o.rows ?? 2) }) : el('input', { type: 'text' }); i.value = v; if (o.ph) i.placeholder = o.ph; i.dataset.k = o.key ?? sel + label; i.addEventListener('input', () => edit(() => set(i.value), i.dataset.k, false)); labelled(host, label, i, o.help); return i;
}
function num(host: HTMLElement, label: string, v: number | undefined, set: (v: number | undefined) => void, ph = '', int = false) {
  const i = el('input', { type: 'text', inputmode: 'decimal', class: 'num' }); i.value = v === undefined || Number.isNaN(v) ? '' : String(v).replace('.', lang === 'fr' ? ',' : '.'); i.placeholder = ph; i.dataset.k = sel + label;
  i.addEventListener('input', () => { const s = i.value.trim().replace(',', '.').replace('−', '-'), n = Number(s), ok = s === '' || (Number.isFinite(n) && (!int || Number.isInteger(n))); i.setAttribute('aria-invalid', String(!ok)); if (ok) edit(() => set(s === '' ? undefined : n), i.dataset.k, false); }); labelled(host, label, i); return i;
}
function select(host: HTMLElement, label: string, v: string, options: [string, string][], set: (v: string) => void) { const s = el('select'); for (const [k, t] of options) s.appendChild(el('option', { value: k }, t)); s.value = v; s.addEventListener('change', () => { edit(() => set(s.value)); refocus(s.dataset.k!); }); s.dataset.k = sel + label; labelled(host, label, s); return s; }
function toggle(host: HTMLElement, label: string, v: boolean, set: (v: boolean) => void) { const id = 'e' + ++seq, w = el('div', { class: 'qe-c' }), i = el('input', { type: 'checkbox', id }); i.checked = v; i.dataset.k = sel + label; i.addEventListener('change', () => { edit(() => set(i.checked)); refocus(i.dataset.k!); }); w.append(i, el('label', { for: id }, label)); host.appendChild(w); return i; }
function segments(host: HTMLElement, label: string, v: string, options: [string, string][], set: (v: string) => void) {
  const id = 'e' + ++seq, g = el('div', { class: 'segments', role: 'radiogroup', 'aria-labelledby': id }); host.append(el('p', { class: 'label', id }, label), g);
  options.forEach(([k, t], i) => { const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(k === v), tabindex: k === v ? '0' : '-1' }, t); b.dataset.k = sel + label + k; b.addEventListener('click', () => { edit(() => set(k)); refocus(b.dataset.k!); }); b.addEventListener('keydown', e => { const d = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0; if (d) { e.preventDefault(); const n = options[(i + d + options.length) % options.length][0]; edit(() => set(n)); refocus(sel + label + n); } }); g.appendChild(b); });
}
const refocus = (k: string) => (Array.from(app.querySelectorAll<HTMLElement>('[data-k]')).find(x => x.dataset.k === k))?.focus({ preventScroll: true });
function section(host: HTMLElement, title: string) { const s = el('section', { class: 'qe-s' }); s.appendChild(el('h2', {}, title)); host.appendChild(s); return s; }

/** Liste modifiable (réponses, éléments, paires…) : ajout en fin de liste, suppression, ordre aux flèches (Alt+↑/↓). */
function rows<T extends { id: string }>(host: HTMLElement, list: T[], add: () => T, addLabel: string, row: (line: HTMLElement, item: T, i: number) => void, min = 0) {
  const box = el('div', { class: 'qe-rows' });
  list.forEach((it, i) => {
    const line = el('div', { class: 'qe-row' }); row(line, it, i); const mv = (d: number) => { if (i + d < 0 || i + d >= list.length) return; edit(() => { list.splice(i, 1); list.splice(i + d, 0, it); }); refocus('row' + it.id); };
    const u = btn('↑', () => mv(-1), 'icon', `${L('up')} ${i + 1}`), d = btn('↓', () => mv(1), 'icon', `${L('down')} ${i + 1}`), x = btn('✕', () => { edit(() => list.splice(i, 1)); refocus('row' + (list[i] ?? list[i - 1])?.id); }, 'icon', `${L('del')} ${i + 1}`); u.disabled = i === 0; d.disabled = i === list.length - 1; x.disabled = list.length <= min; line.append(u, d, x);
    line.addEventListener('keydown', e => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); mv(e.key === 'ArrowUp' ? -1 : 1); } }); box.appendChild(line);
  });
  const a = btn('+ ' + addLabel, () => { const n = add(); edit(() => list.push(n)); refocus('row' + n.id); }); host.append(box, a);
}
function cell(line: HTMLElement, label: string, v: string, set: (v: string) => void, id?: string, next?: () => void) { const i = el('input', { type: 'text', 'aria-label': label, placeholder: label }); i.value = v; i.dataset.k = id ? 'row' + id : 'c' + ++seq; i.addEventListener('input', () => edit(() => set(i.value), i.dataset.k, false)); if (next) i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); next(); } }); line.appendChild(i); return i; }
let waiting: ((m: { ref: string; kind: MediaRef['kind'] }) => void) | null = null;
const pick = (kinds: string[], f2: typeof waiting) => { waiting = f2; send({ type: 'pickMedia', kinds }); };
const mediaUrl = (r: string) => '/content/' + r;
function mediaBlock(host: HTMLElement, get: () => MediaRef | undefined, set: (m: MediaRef | undefined) => void, kinds = ['image', 'audio', 'video'], label: EKey = 'mediaAdd') {
  const m = get(); if (!m) { host.appendChild(btn(L(label), () => pick(kinds, x => { edit(() => set({ kind: x.kind, ref: x.ref })); }))); if (kinds.includes('audio')) host.appendChild(btn(L('record'), () => record(x => edit(() => set({ kind: 'audio', ref: x.ref }))))); return; }
  const w = el('div', { class: 'qe-media' }); if (m.kind === 'image') w.appendChild(el('img', { src: mediaUrl(m.ref), alt: '' })); else w.appendChild(el(m.kind, { src: mediaUrl(m.ref), controls: '' }));
  const c = el('div'); text(c, L(m.kind === 'image' ? 'alt' : 'transcript'), m.alt ?? '', v => { m.alt = v; }, { area: m.kind !== 'image' }); if (m.kind !== 'image') num(c, L('plays'), m.maxPlays, v => { m.maxPlays = v && v > 0 ? v : undefined; }, '', true); if (m.kind !== 'image') cueBlock(c, m, v => { edit(() => { if (v) m.cues = v; else delete m.cues; }); refocus('cues' + m.ref); }); c.appendChild(btn(L('mediaDel'), () => edit(() => set(undefined)))); w.appendChild(c); host.appendChild(w);
}

// ------------------------------------------------------------------ rendu
function render() {
  const keep = (document.activeElement as HTMLElement | null)?.dataset?.k, scroll = app.querySelector('.qe-main')?.scrollTop ?? 0, prev = app.dataset.sel;
  if (!app.querySelector('.qe-bar')) app.append(el('header', { class: 'qe-bar', role: 'toolbar', 'aria-label': 'Quiz' }), el('div', { id: 'status', class: 'qe-status', role: 'status' }), el('nav', { class: 'qe-list', 'aria-label': L('questions') }), el('main', { class: 'qe-main' }), el('aside', { class: 'qe-side' }));
  renderBar(); renderList(); const main = app.querySelector<HTMLElement>('.qe-main')!, side = app.querySelector<HTMLElement>('.qe-side')!, told = prev === sel && !!main.querySelector('.qe-prob:not([hidden])'); main.replaceChildren(); side.replaceChildren();
  const q = byId(sel), g = f.groups.find(x => x.id === sel); if (q && multi.size > 1) group2(main); else if (q) { if (tab === 'layout' && q.type !== 'info') layoutTab(main, q); else question(main, q); props(side, q); } else if (g) group(main, g); else if (sel === 'intro') intro(main); else if (sel === 'results') results(main); else if (sel === 'attach' && init.attach) attach(main, init.attach); else settings(main);
  if (told) drawProblems(); showProblems(); app.dataset.sel = sel; /* liste déjà affichée : remise aussitôt, sinon la page saute */ if (init.readOnly) for (const x of Array.from(app.querySelectorAll<HTMLInputElement>('.qe-main :is(input,select,textarea,button), .qe-side :is(input,select,textarea,button)'))) x.disabled = true;
  if (prev === sel) { main.scrollTop = scroll; if (keep) refocus(keep); }
}
let msg = '';
function renderBar() {
  const b = app.querySelector<HTMLElement>('.qe-bar')!, act = (document.activeElement as HTMLElement | null)?.dataset?.b; b.replaceChildren();
  const add = el('select', { 'aria-label': L('add'), class: 'qe-add' }); add.appendChild(el('option', { value: '' }, L('add'))); for (const { g, t } of TYPES) { const og = el('optgroup', { label: L(g) }); for (const x of t) og.appendChild(el('option', { value: x }, L(('t_' + x) as EKey))); add.appendChild(og); }
  add.addEventListener('change', () => { if (!add.value) return; const q = make(add.value as QuestionType), g = groupOf(sel) ?? f.groups.find(x => x.id === sel) ?? f.groups[f.groups.length - 1], at = g.questions.findIndex(x => x.id === sel); edit(() => { g.questions.splice(at < 0 ? g.questions.length : at + 1, 0, q); tab = 'content'; sel = q.id; }); (app.querySelector<HTMLElement>('.qe-main textarea') ?? app.querySelector<HTMLElement>('.qe-main input'))?.focus(); });
  const u = btn('↶', () => step(past, future), 'icon', L('undo')), r = btn('↷', () => step(future, past), 'icon', L('redo')); u.disabled = !past.length; r.disabled = !future.length;
  const one = btn(L('previewQ'), () => preview(sel)); one.disabled = !byId(sel); const sv = btn(L('save'), save, 'primary'); add.disabled = sv.disabled = init.readOnly;
  b.append(add, btn(L('importTable'), () => send({ type: 'pickTable' })), btn(A('qTitle') + '…', () => { aiOpen = true; send({ type: 'aiEngine' }); }), btn(L('template'), () => send({ type: 'template', csv: '\ufeff' + TEMPLATE.map(l => l.map(c => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';')).join('\r\n') })), u, r, el('span', { class: 'qe-sp' }), one, btn(L('previewAll'), () => preview()), btn(L('exportPdf'), exportPdf), btn(L('exportOpen'), () => send({ type: 'open', file: f }))); if (init.standalone) b.append(btn(L('publish'), () => { save(); send({ type: 'publish' }); })); b.append(sv);
  Array.from(b.children).forEach((x, i) => { (x as HTMLElement).dataset.b = String(i); }); if (act) b.querySelector<HTMLElement>(`[data-b="${act}"]`)?.focus();
  app.querySelector('#status')!.textContent = init.readOnly ? L('readOnly') : msg || (dirty ? L('unsaved') : '');
}
let filter = '';
function renderList() {
  const nav = app.querySelector<HTMLElement>('.qe-list')!; let s = nav.querySelector<HTMLInputElement>('input'), box = nav.querySelector<HTMLElement>('.qe-items'), info = nav.querySelector<HTMLElement>('.qe-info');
  if (!s) { s = el('input', { type: 'search', 'aria-label': L('search'), placeholder: L('search') }); s.addEventListener('input', () => { filter = s!.value.toLocaleLowerCase(); renderList(); }); box = el('div', { class: 'qe-items' }); info = el('p', { class: 'muted qe-info' }); nav.append(s, box, info); }
  const had = box!.contains(document.activeElement); box!.replaceChildren(); const m = maxRange(f); info!.textContent = f.kind === 'survey' ? '' : m.min === m.max ? L('maxFixed', { max: m.max }) : L('maxVar', m);
  const item = (id: string, title: string, sub: string, pts = '', bad = false) => { const b = el('button', { type: 'button', class: 'qe-i', 'aria-current': String(sel === id), ...(multi.has(id) ? { 'data-multi': '1' } : {}) }); b.append(el('b', {}, title), el('span', {}, sub)); if (pts) b.appendChild(el('span', { class: 'num' }, pts)); if (bad) { b.classList.add('is-bad'); b.appendChild(el('span', { class: 'qe-bad' }, '!')); } b.addEventListener('click', e => { const q = byId(id); if (q && (e.ctrlKey || e.shiftKey)) { if (!multi.size && byId(sel)) multi.add(sel); if (e.shiftKey) { const l = all().map(x => x.id), a = l.indexOf(sel), z = l.indexOf(id); for (let k = Math.min(a, z); a >= 0 && k <= Math.max(a, z); k++) multi.add(l[k]); } else if (multi.has(id)) multi.delete(id); else multi.add(id); } else multi.clear(); sel = id; msg = ''; render(); app.querySelector<HTMLElement>('.qe-items [aria-current=true]')?.focus(); }); box!.appendChild(b); return b; };
  item('settings', L('settings'), f.title); if (init.attach) item('attach', L('attach'), init.attach.placed ? L('wIs', { n: init.attach.n }) : init.attach.where === 'new' ? L('wNew', { n: init.attach.n }) : L('wCur', { n: init.attach.n })); item('intro', L('intro'), L('introSub'));
  f.groups.forEach((g, gi) => {
    const n = g.questions.filter(q => q.type !== 'info').length, h = item(g.id, g.title || `${L('group')} ${gi + 1}`, g.mode === 'all' ? L('groupAll') : g.mode === 'draw' ? L('groupDraw', { n: g.draw ?? 1, t: n }) : L('groupOut')); h.classList.add('qe-g');
    g.questions.forEach((q, i) => {
      const title = plain(q.type === 'info' ? q.title || q.prompt : q.prompt) || '…'; if (filter && !(title + ' ' + (q.choices ?? []).map(c => c.text).join(' ')).toLocaleLowerCase().includes(filter)) return; const sc = graded(f, q);
      const b = item(q.id, title, L(('t_' + q.type) as EKey) + (sc || q.type === 'info' ? '' : ' · ' + L('survey')), sc ? L('pts', { p: round2(maxPoints(f, q)) }) : '', problems.some(p => p.q === q.id && p.level === 'error'));
      b.addEventListener('keydown', e => { if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return; e.preventDefault(); moveQ(q, g, gi, i, e.key === 'ArrowUp' ? -1 : 1); });
    });
  });
  if (!all().length) box!.appendChild(el('p', { class: 'muted' }, L('noQuestion'))); const ag = btn(L('addGroup'), () => { const g: Group = { id: uid(), title: `${L('group')} ${f.groups.length + 1}`, mode: 'all', questions: [] }; edit(() => { f.groups.push(g); sel = g.id; }); }); ag.disabled = init.readOnly; box!.appendChild(ag);
  if (f.kind === 'graded') item('results', L('results'), L('resultsSub', { v: f.settings.passing.kind === 'percent' ? f.settings.passing.value + ' %' : L('pts', { p: f.settings.passing.value }) })); else item('results', L('results'), ''); if (had) box!.querySelector<HTMLElement>('[aria-current=true]')?.focus();
}
function moveQ(q: Question, g: Group, gi: number, i: number, d: number) { edit(() => { g.questions.splice(i, 1); const j = i + d; if (j < 0 && gi > 0) f.groups[gi - 1].questions.push(q); else if (j > g.questions.length && gi < f.groups.length - 1) f.groups[gi + 1].questions.unshift(q); else g.questions.splice(Math.max(0, Math.min(j, g.questions.length)), 0, q); sel = q.id; }); app.querySelector<HTMLElement>('.qe-items [aria-current=true]')?.focus(); }
function showProblems() { calm('problems', drawProblems); }
function drawProblems() {
  let p = app.querySelector<HTMLElement>('.qe-main .qe-prob'); const mine = problems.filter(x => (byId(sel) ? x.q === sel : !x.q)); if (!p) { p = el('div', { class: 'issues qe-prob', role: 'status' }); app.querySelector('.qe-main')!.prepend(p); }
  p.replaceChildren(...mine.map(x => { const s = L(('e_' + x.code) as EKey, x.args); return el('p', { class: x.level }, s[0].toLocaleUpperCase() + s.slice(1)); })); p.hidden = !mine.length;
}

// ------------------------------------------------------------------ contenu d'une question
function question(m: HTMLElement, q: Question) {
  const g = groupOf(q.id)!, gi = f.groups.indexOf(g), i = g.questions.indexOf(q), top = el('div', { class: 'qe-top' }), sc = graded(f, q); top.append(el('h1', {}, L(('t_' + q.type) as EKey)), btn(L('duplicate'), () => { const c = JSON.parse(JSON.stringify(q), revive) as Question; c.id = uid(); edit(() => { g.questions.splice(i + 1, 0, c); sel = c.id; }); }), btn('↑', () => moveQ(q, g, gi, i, -1), 'icon', L('up')), btn('↓', () => moveQ(q, g, gi, i, 1), 'icon', L('down')), btn(L('del'), () => edit(() => { g.questions.splice(i, 1); sel = g.questions[i]?.id ?? g.questions[i - 1]?.id ?? g.id; }))); m.appendChild(top);
  if (q.type !== 'info') tabs(m); if (i > 0) toggle(m, L('linked'), !!q.linked, v => { q.linked = v; });
  if (q.type === 'info') { text(m, L('title'), q.title ?? '', v => { q.title = v; }); text(m, L('text'), q.prompt, v => { q.prompt = v; }, { area: true, rows: 6, help: L('richHelp') }); } else text(m, L('question'), q.prompt, v => { q.prompt = v; }, { area: true, help: L('richHelp') }).classList.add('qe-prompt');
  if (q.type !== 'hotspot') { const s = section(m, L('media')); mediaBlock(s, () => q.media, v => { q.media = v; if (!v) delete q.media; }); }
  const a = q.type === 'info' || q.type === 'essay' ? null : section(m, L(({ short: 'accepted', numeric: 'conditions', sequence: 'items', matching: 'pairs', cloze: 'clozeText', hotspot: 'zones', sort: 'targets', likert: 'statements' } as Record<string, EKey>)[q.type] ?? 'answers'));
  const help = (k: EKey) => a!.appendChild(el('p', { class: 'muted qe-help' }, L(k)));
  switch (q.type) {
    case 'single': case 'truefalse': case 'multiple': {
      help(sc ? 'answersHelp' : 'surveyHelp'); const ch = q.choices!, per = q.partial === 'perChoice', add = () => ({ id: uid(), text: '', correct: false });
      rows(a!, ch, add, L('addAnswer'), (line, c, k) => {
        if (sc) { const x = el('input', { type: q.type === 'multiple' ? 'checkbox' : 'radio', name: 'good' + q.id, 'aria-label': `${L('isRight')} : ${L('answerN', { n: k + 1 })}` }); x.checked = !!c.correct; x.dataset.k = 'ok' + c.id; x.addEventListener('change', () => { edit(() => { if (q.type !== 'multiple') ch.forEach(y => { y.correct = false; }); c.correct = x.checked; }); refocus('ok' + c.id); }); line.appendChild(x); }
        cell(line, L('answerN', { n: k + 1 }), c.text, v => { c.text = v; }, c.id, () => { if (ch[k + 1]) refocus('row' + ch[k + 1].id); else { const n = add(); edit(() => ch.push(n)); refocus('row' + n.id); } });
        if (sc && per) { const p = el('input', { type: 'text', class: 'num qe-pt', inputmode: 'decimal', 'aria-label': L('ptsN', { n: k + 1 }) }); p.value = String(c.points ?? 0); p.addEventListener('input', () => { const n = Number(p.value.replace(',', '.').replace('−', '-')); if (Number.isFinite(n)) edit(() => { c.points = n; }, 'pt' + c.id, false); }); line.appendChild(p); }
        const md = btn(c.media ? '🖼 ✕' : L('imageAdd'), () => (c.media ? edit(() => { delete c.media; }) : pick(['image'], x => edit(() => { c.media = { kind: 'image', ref: x.ref, alt: '' }; }))), '', `${L(c.media ? 'mediaDel' : 'imageAdd')} ${k + 1}`); line.appendChild(md);
      }, 2); break;
    }
    case 'short': { const t = el('textarea', { rows: '3' }); t.value = (q.accept ?? []).join('\n'); t.addEventListener('input', () => edit(() => { q.accept = t.value.split('\n'); }, 'acc' + q.id, false)); t.dataset.k = 'acc' + q.id; labelled(a!, L('accepted'), t, L('acceptedHelp')); textOptions(a!, q); break; }
    case 'numeric': {
      help('condHelp'); q.conditions!.forEach((c, k) => { const line = el('div', { class: 'qe-row' }), s = el('select', { 'aria-label': L('conditions') + ' ' + (k + 1) }); for (const [o, t] of [['eq', 'opEq'], ['between', 'opBetween'], ['ge', 'opGe'], ['gt', 'opGt'], ['le', 'opLe'], ['lt', 'opLt'], ['ne', 'opNe']] as [string, EKey][]) s.appendChild(el('option', { value: o }, L(t))); s.value = c.op; s.addEventListener('change', () => edit(() => { c.op = s.value as typeof c.op; if (c.op === 'between') c.b ??= NaN; }));
        const n = (lab: string, v: number | undefined, set: (x: number) => void) => { const x = el('input', { type: 'text', inputmode: 'decimal', class: 'num', 'aria-label': lab }); x.value = v === undefined || Number.isNaN(v) ? '' : String(v).replace('.', lang === 'fr' ? ',' : '.'); x.dataset.k = 'cd' + q.id + k + lab; x.addEventListener('input', () => { const y = x.value.trim() === '' ? NaN : Number(x.value.replace(',', '.').replace('−', '-')); edit(() => set(y), x.dataset.k, false); }); return x; };
        line.append(s, n(L('value'), c.a, v => { c.a = v; })); if (c.op === 'between') line.append(el('span', {}, L('and')), n(L('value2'), c.b, v => { c.b = v; })); const x = btn('✕', () => edit(() => q.conditions!.splice(k, 1)), 'icon', L('del')); line.appendChild(x); a!.appendChild(line); }); a!.appendChild(btn('+ ' + L('addCond'), () => edit(() => q.conditions!.push({ op: 'eq', a: NaN })))); break;
    }
    case 'sequence': help('itemsHelp'); rows(a!, q.items!, () => ({ id: uid(), text: '' }), L('addItem'), (line, x, k) => cell(line, `${k + 1}`, x.text, v => { x.text = v; }, x.id), 2); break;
    case 'matching': rows(a!, q.pairs!, () => ({ id: uid(), left: '', right: '' }), L('addPair'), (line, x) => { cell(line, L('left'), x.left, v => { x.left = v; }, x.id); line.appendChild(el('span', { 'aria-hidden': 'true' }, '→')); cell(line, L('right'), x.right, v => { x.right = v; }, x.id + 'r'); }, 2); decoys(a!, q); break;
    case 'cloze': {
      const t = text(a!, L('clozeText'), q.text ?? '', v => { q.text = v; }, { area: true, rows: 5, help: L('clozeHelp') }); const mk = btn(L('makeBlank'), () => { const e = t as HTMLTextAreaElement, s = e.selectionStart, n = e.selectionEnd, w = e.value.slice(s, n).trim() || '…'; edit(() => { q.text = e.value.slice(0, s) + '[[' + (q.clozeMode === 'list' ? '*' : '') + w + ']]' + e.value.slice(n); }); }); mk.addEventListener('mousedown', e => e.preventDefault()); a!.appendChild(mk);
      segments(a!, L('clozeMode'), q.clozeMode ?? 'type', [['type', L('cType')], ['list', L('cList')], ['bank', L('cBank')]], v => { q.clozeMode = v as Question['clozeMode']; }); if (q.clozeMode === 'bank') { decoys(a!, q); toggle(a!, L('sortBank'), !!q.sortBank, v => { q.sortBank = v; }); } if ((q.clozeMode ?? 'type') === 'type') textOptions(a!, q); break;
    }
    case 'hotspot': hotspot(a!, q); break;
    case 'sort': {
      rows(a!, q.targets!, () => ({ id: uid(), text: '' }), L('addTarget'), (line, x, k) => cell(line, `${L('targets')} ${k + 1}`, x.text, v => { x.text = v; }, x.id), 1); const o = section(m, L('objects'));
      rows<NonNullable<Question['objects']>[number]>(o, q.objects!, () => ({ id: uid(), text: '' }), L('addObject'), (line, x, k) => { cell(line, `${L('objects')} ${k + 1}`, x.text, v => { x.text = v; }, x.id); const s = el('select', { 'aria-label': L('targetOf') + ' ' + (k + 1) }); s.appendChild(el('option', { value: '' }, L('noTargetOpt'))); q.targets!.forEach((t, n) => s.appendChild(el('option', { value: t.id }, t.text || `${n + 1}`))); s.value = q.targets!.some(t => t.id === x.target) ? x.target! : ''; s.addEventListener('change', () => edit(() => { x.target = s.value || undefined; })); line.appendChild(s); }, 1); break;
    }
    case 'likert': { rows(a!, q.statements!, () => ({ id: uid(), text: '' }), L('addStatement'), (line, x, k) => cell(line, `${k + 1}`, x.text, v => { x.text = v; }, x.id), 1); const t = el('textarea', { rows: '4' }); t.value = q.scale!.join('\n'); t.dataset.k = 'sc' + q.id; t.addEventListener('input', () => edit(() => { q.scale = t.value.split('\n').map(s => s.trim()).filter(Boolean); }, 'sc' + q.id, false)); labelled(a!, L('scale'), t); toggle(a!, L('numbered'), !!q.numbered, v => { q.numbered = v; }); break; }
  }
  if (q.type !== 'info') {
    const s = section(m, L('feedback')), fb = q.feedback ?? { mode: 'result' as const }, keep = (fn: (v: string) => void) => (v: string) => { q.feedback = fb; fn(v); };
    if (!sc) text(s, L('fAny'), fb.any ?? '', keep(v => { fb.any = v; }), { area: true });
    else {
      const o: [string, string][] = [['none', L('fNone')], ['result', L('fResult')]]; if (q.choices) o.push(['choice', L('fChoice')]); segments(s, L('feedback'), fb.mode, o, keep(v => { fb.mode = v as typeof fb.mode; }));
      if (fb.mode === 'result') { const w = el('div', { class: 'qe-2' }); text(w, '✓ ' + L('fOk'), fb.correct ?? '', keep(v => { fb.correct = v; }), { area: true }); text(w, '✕ ' + L('fKo'), fb.incorrect ?? '', keep(v => { fb.incorrect = v; }), { area: true }); s.appendChild(w); if ((q.attempts ?? f.settings.attempts) !== 1) text(s, L('fRetry'), fb.retry ?? '', keep(v => { fb.retry = v; }), { area: true }); }
      if (fb.mode === 'choice') q.choices!.forEach((c, k) => text(s, `${L('fOf')} ${k + 1}${c.text ? ' : ' + plain(c.text) : ''}`, c.feedback ?? '', v => { c.feedback = v; }, { key: 'cf' + c.id }));
    }
  }
}
function textOptions(h: HTMLElement, q: Question) { toggle(h, L('caseS'), !!q.caseSensitive, v => { q.caseSensitive = v; }); toggle(h, L('accents'), !!q.ignoreAccents, v => { q.ignoreAccents = v; }); }
function decoys(h: HTMLElement, q: Question) { const t = el('textarea', { rows: '2' }); t.value = (q.decoys ?? []).join('\n'); t.dataset.k = 'dc' + q.id; t.addEventListener('input', () => edit(() => { q.decoys = t.value.split('\n'); }, 'dc' + q.id, false)); labelled(h, L('decoys'), t); }

function hotspot(a: HTMLElement, q: Question) {
  if (!q.media) { a.appendChild(btn(L('hotImage'), () => pick(['image'], x => edit(() => { q.media = { kind: 'image', ref: x.ref, alt: '' }; })))); return; }
  a.appendChild(el('p', { class: 'muted qe-help' }, L('zonesHelp'))); const fig = el('div', { class: 'qe-hot' }), img = el('img', { src: mediaUrl(q.media.ref), alt: q.media.alt ?? '', draggable: 'false' }), layer = el('div', { class: 'qe-hot-l' }); fig.append(img, layer); a.appendChild(fig);
  const place = (e: HTMLElement, z: { x: number; y: number; w: number; h: number }) => Object.assign(e.style, { left: z.x * 100 + '%', top: z.y * 100 + '%', width: z.w * 100 + '%', height: z.h * 100 + '%' });
  q.zones!.forEach((z, i) => { const d = el('div', { class: `qe-zone ${z.correct ? 'is-ok' : 'is-ko'} ${z.shape === 'ellipse' ? 'is-ellipse' : ''}` }, String(i + 1)); place(d, z); layer.appendChild(d); });
  layer.addEventListener('pointerdown', e => { if (init.readOnly || e.button !== 0) return; e.preventDefault(); layer.setPointerCapture(e.pointerId); const r = layer.getBoundingClientRect(), p = (v: PointerEvent) => [Math.min(1, Math.max(0, (v.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (v.clientY - r.top) / r.height))], [x0, y0] = p(e), g = el('div', { class: 'qe-zone is-new' }); layer.appendChild(g); let z = { x: x0, y: y0, w: 0, h: 0 };
    const mv = (v: PointerEvent) => { const [x, y] = p(v); z = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) }; place(g, z); }, up = () => { layer.removeEventListener('pointermove', mv); layer.removeEventListener('pointerup', up); g.remove(); if (z.w < .01 || z.h < .01) return; add(z); }; layer.addEventListener('pointermove', mv); layer.addEventListener('pointerup', up); });
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4; const add = (z: { x: number; y: number; w: number; h: number }) => { const n: Zone = { id: uid(), name: `${L('zones').replace(/s$/, '')} ${q.zones!.length + 1}`, shape: 'rect', x: r4(z.x), y: r4(z.y), w: r4(z.w), h: r4(z.h), correct: !q.zones!.some(x => x.correct) }; edit(() => q.zones!.push(n)); refocus('row' + n.id); };
  q.zones!.forEach((z, i) => { const line = el('div', { class: 'qe-row qe-zrow' }), ok = el('input', { type: 'checkbox', 'aria-label': `${L('isRight')} : ${z.name}` }); ok.checked = !!z.correct; ok.addEventListener('change', () => edit(() => { z.correct = ok.checked; })); line.append(el('span', { class: 'num' }, String(i + 1)), ok); cell(line, L('zoneName'), z.name, v => { z.name = v; }, z.id); const s = el('select', { 'aria-label': L('zones') }); s.append(el('option', { value: 'rect' }, L('rect')), el('option', { value: 'ellipse' }, L('ellipse'))); s.value = z.shape; s.addEventListener('change', () => edit(() => { z.shape = s.value as Zone['shape']; })); line.appendChild(s);
    for (const [k, l] of [['x', 'posX'], ['y', 'posY'], ['w', 'posW'], ['h', 'posH']] as ['x' | 'y' | 'w' | 'h', EKey][]) { const n = el('input', { type: 'number', min: '0', max: '100', step: '1', class: 'num qe-pt', 'aria-label': L(l), title: L(l) }); n.value = String(Math.round(z[k] * 100)); n.addEventListener('change', () => { const v = Number(n.value) / 100; if (Number.isFinite(v)) edit(() => { z[k] = Math.min(1, Math.max(k === 'w' || k === 'h' ? .01 : 0, v)); }); }); line.appendChild(n); } line.appendChild(btn('✕', () => edit(() => q.zones!.splice(i, 1)), 'icon', L('del') + ' ' + (i + 1))); a.appendChild(line); });
  a.appendChild(btn('+ ' + L('addZone'), () => add({ x: .4, y: .4, w: .2, h: .2 }))); mediaBlock(a, () => q.media, v => { if (v) q.media = v; else delete q.media; });
}

function branch(h: HTMLElement, q: Question, k: 'correct' | 'incorrect', label: string) { const b = q.branch?.[k], o: [string, string][] = [['next', L('bNext')], ['end', L('bEnd')], ...all().map((x, i) => ({ x, i })).filter(({ x }) => x.id !== q.id).map(({ x, i }) => ['q:' + x.id, `${i + 1}. ${plain(x.title || x.prompt).slice(0, 60)}`] as [string, string])]; select(h, label, b?.kind === 'question' ? 'q:' + b.id : b?.kind ?? 'next', o, v => { const n: Branch = v.startsWith('q:') ? { kind: 'question', id: v.slice(2) } : { kind: v as 'next' | 'end' }; q.branch = { ...q.branch, [k]: n.kind === 'next' ? undefined : n }; }); }
function props(s: HTMLElement, q: Question) {
  if (q.type === 'info') return; const sc = graded(f, q), st = f.settings, always = ['likert', 'essay'].includes(q.type);
  if (f.kind === 'graded' && !always) { const b = section(s, L('scoring')); toggle(b, L('asSurvey'), !!q.survey, v => { q.survey = v; if (!v && q.choices && !q.choices.some(c => c.correct)) q.choices[0].correct = true; });
    if (sc) { const modes = PARTIAL_OK[q.type] ?? ['none']; if (modes.length > 1) select(b, L('mode'), q.partial ?? 'none', modes.map(m => [m, L(({ none: 'mNone', proportion: 'mProp', rightMinusWrong: 'mRmw', perChoice: 'mPer' } as const)[m])] as [string, string]), v => { q.partial = v as Question['partial']; if (v === 'perChoice') { const n = q.choices!.filter(c => c.correct).length || 1; q.choices!.forEach(c => { c.points ??= c.correct ? (q.points ?? st.points) / n : 0; }); } });
      const w = el('div', { class: 'qe-2' }), d = (v: number) => L('def', { v }); if (q.partial !== 'perChoice') { num(w, L('points'), q.points, v => { q.points = v; }, d(st.points)); num(w, L('penalty'), q.penalty, v => { q.penalty = v; }, d(st.penalty)); } num(w, L('noAns'), q.noAnswerPenalty, v => { q.noAnswerPenalty = v; }, d(st.noAnswerPenalty)); num(w, L('reduction'), q.attemptReduction, v => { q.attemptReduction = v; }, d(st.attemptReduction)); b.append(w, el('p', { class: 'qe-calc', role: 'note' }, L(st.allowNegative ? 'calcNeg' : 'calc'))); } }
  const t = section(s, L('tries')), w = el('div', { class: 'qe-2' }); if (sc && st.submit === 'each') num(w, L('attempts'), q.attempts, v => { q.attempts = v; }, L('def', { v: st.attempts }), true); num(w, L('time'), q.timeLimit, v => { q.timeLimit = v && v > 0 ? v : undefined; }, L('noLimit'), true); if (q.type === 'multiple') num(w, L('maxSelect'), q.maxSelect, v => { q.maxSelect = v && v > 0 ? v : undefined; }, L('all'), true); t.appendChild(w);
  if (['single', 'multiple', 'sort'].includes(q.type)) toggle(t, L('shuffle'), q.shuffle ?? st.shuffleAnswers, v => { q.shuffle = v; }); if (['single', 'multiple'].includes(q.type)) toggle(t, L('keepLast'), !!q.keepLast, v => { q.keepLast = v; });
  if (sc && st.submit === 'each') { const b = section(s, L('branching')); branch(b, q, 'correct', L('ifOk')); branch(b, q, 'incorrect', L('ifKo')); }
}

// ------------------------------------------------------------------ disposition (F-064, F-085, F-086)
function tabs(m: HTMLElement) { const g = el('div', { class: 'segments qe-tabs', role: 'tablist' }); for (const [k, l] of [['content', 'tContent'], ['layout', 'tLayout']] as ['content' | 'layout', EKey][]) { const b = el('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === k) }, L(l)); b.dataset.k = 'tab' + k; b.addEventListener('click', () => { tab = k; render(); refocus('tab' + k); }); g.appendChild(b); } m.appendChild(g); }
function animFields(h: HTMLElement, get: () => Anim | undefined, set: (a: Anim | undefined) => void, seq: boolean) {
  const a = get() ?? { effect: 'none' as const }, up = (p: Partial<Anim>) => { const n = { ...a, ...p }; set(n.effect === 'none' ? undefined : n); };
  select(h, L('anim'), a.effect, [['none', L('aNone')], ['fade', L('aFade')], ['slide', L('aSlide')], ['zoom', L('aZoom')], ['wipe', L('aWipe')]], v => up({ effect: v as Anim['effect'] })); if (a.effect === 'none') return;
  if (a.effect === 'slide' || a.effect === 'wipe') select(h, L('aDir'), a.dir ?? 'l', [['l', L('dL')], ['r', L('dR')], ['t', L('dT')], ['b', L('dB')]], v => up({ dir: v as Anim['dir'] })); if (seq) select(h, L('aOrder'), a.order ?? 'together', [['together', L('oAll')], ['sequence', L('oSeq')]], v => up({ order: v as Anim['order'] }));
  const w = el('div', { class: 'qe-2' }); num(w, L('aDur'), a.dur, v => up({ dur: v }), '0,4'); num(w, L('aDelay'), a.delay, v => up({ delay: v }), '0'); h.appendChild(w);
}
function layoutTab(m: HTMLElement, q: Question) {
  m.appendChild(el('h1', {}, plain(q.prompt) || L(('t_' + q.type) as EKey))); tabs(m); const ly = (): Layout => (q.layout ??= { mode: 'flow' }), cur = q.layout ?? { mode: 'flow' as const };
  segments(m, L('lMode'), cur.mode, [['flow', L('lFlow')], ['free', L('lFree')]], v => { const l = ly(); l.mode = v as Layout['mode']; if (v === 'free') { l.boxes ??= JSON.parse(JSON.stringify(q.media && q.type !== 'hotspot' ? { ...DEFAULT_BOXES, answers: { x: .04, y: .27, w: .52, h: .68 }, media: { x: .6, y: .27, w: .36, h: .6 } } : DEFAULT_BOXES)) as Layout['boxes']; l.objects ??= []; } });
  if (cur.mode === 'flow') { if (q.media && q.type !== 'hotspot') select(m, L('lMedia'), cur.media ?? 'top', [['top', L('mTop')], ['left', L('mLeft')], ['right', L('mRight')]], v => { ly().media = v as Layout['media']; }); if (q.choices) select(m, L('lCols'), String(cur.columns ?? 1), [['1', '1'], ['2', '2'], ['3', '3']], v => { ly().columns = Number(v) as 1; }); }
  else canvas(m, q, cur as Layout); const a = section(m, L('animA')); animFields(a, () => q.anim, v => { q.anim = v; }, true); m.appendChild(btn(L('previewQ'), () => preview(q.id)));
}
function canvas(m: HTMLElement, q: Question, l: Layout) {
  m.appendChild(el('p', { class: 'muted qe-help' }, L('lHelp'))); const st = el('div', { class: 'qe-cv qz' }); for (const [k, v] of Object.entries(themeVars(theme()))) st.style.setProperty(k, v); m.appendChild(st); l.objects ??= []; const boxes = l.boxes!; if (q.media && q.type !== 'hotspot') boxes.media ??= { x: .6, y: .27, w: .36, h: .6 };
  const r3 = (n: number) => Math.round(n * 1000) / 1000, clamp = (b: Box) => { b.w = Math.max(.03, Math.min(1, b.w)); b.h = Math.max(.03, Math.min(1, b.h)); b.x = r3(Math.max(0, Math.min(1 - b.w, b.x))); b.y = r3(Math.max(0, Math.min(1 - b.h, b.y))); b.w = r3(b.w); b.h = r3(b.h); };
  const item = (id: string, b: Box, node: HTMLElement, name: string) => {
    const e = place(el('div', { class: 'qe-ci', tabindex: '0', role: 'group', 'aria-label': name, 'data-k': 'cv' + id }), b); if (picked === id) e.classList.add('is-on'); e.appendChild(node); const hd = el('span', { class: 'qe-hd' }); e.appendChild(hd); st.appendChild(e);
    e.addEventListener('keydown', ev => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key]; if (d) { ev.preventDefault(); const s = ev.ctrlKey ? .002 : .01; picked = id; edit(() => { if (ev.shiftKey) { b.w += d[0] * s; b.h += d[1] * s; } else { b.x += d[0] * s; b.y += d[1] * s; } clamp(b); }, 'cv' + id); refocus('cv' + id); } if (ev.key === 'Delete' && l.objects!.some(o => o.id === id)) { ev.preventDefault(); edit(() => l.objects!.splice(l.objects!.findIndex(o => o.id === id), 1)); } });
    e.addEventListener('focus', () => { if (picked !== id) { picked = id; window.setTimeout(() => { if (document.activeElement === e) { render(); refocus('cv' + id); } }, 0); } });
    e.addEventListener('pointerdown', ev => { if (ev.button || init.readOnly) return; ev.preventDefault(); e.setPointerCapture(ev.pointerId); const R = st.getBoundingClientRect(), o = { ...b }, size = (ev.target as Element).closest('.qe-hd') !== null, x0 = ev.clientX, y0 = ev.clientY; let moved = false; const n = { ...b };
      const mv = (v: PointerEvent) => { const dx = (v.clientX - x0) / R.width, dy = (v.clientY - y0) / R.height; if (!moved && Math.hypot(v.clientX - x0, v.clientY - y0) < 3) return; moved = true; Object.assign(n, o, size ? { w: o.w + dx, h: o.h + dy } : { x: o.x + dx, y: o.y + dy }); clamp(n); place(e, n); };
      const up = () => { e.removeEventListener('pointermove', mv); picked = id; if (moved) edit(() => { Object.assign(b, n); }); else render(); refocus('cv' + id); }; e.addEventListener('pointermove', mv); e.addEventListener('pointerup', up, { once: true }); });
  };
  for (const o of l.objects) item(o.id, o, renderObject(o, x => el('img', { src: mediaUrl(x.ref), alt: '', class: 'qz-img' })), L(('k_' + o.kind) as EKey));
  const lab = (s: string) => { const d = el('div', { class: 'qe-cb' }); rich(d, s); return d; }; item('question', boxes.question, lab(q.prompt || L('question')), L('question')); if (q.media && q.type !== 'hotspot') item('media', boxes.media!, q.media.kind === 'image' ? el('img', { src: mediaUrl(q.media.ref), alt: '', class: 'qe-cm' }) : lab(L('media')), L('media')); item('answers', boxes.answers, lab((q.choices ?? q.items ?? q.statements ?? []).map(c => '- ' + c.text).join('\n') || L('answers')), L('answers'));
  const bar = el('div', { class: 'qe-row' }), add = (k: QObject['kind'], x: Partial<QObject> = {}) => { const o: QObject = { id: uid(), kind: k, x: .35, y: .4, w: k === 'text' ? .3 : .2, h: k === 'arrow' ? .1 : .2, ...(k === 'text' ? { text: L('k_text'), size: 20, h: .1 } : {}), ...x }; picked = o.id; edit(() => l.objects!.push(o)); refocus('cv' + o.id); };
  bar.append(btn('+ ' + L('k_text'), () => add('text')), btn('+ ' + L('k_image'), () => pick(['image'], x => add('image', { media: { kind: 'image', ref: x.ref, alt: '' } }))), btn('+ ' + L('k_rect'), () => add('rect')), btn('+ ' + L('k_ellipse'), () => add('ellipse')), btn('+ ' + L('k_arrow'), () => add('arrow'))); m.appendChild(bar);
  const o = l.objects.find(x => x.id === picked); if (!o) return; const s = section(m, L(('k_' + o.kind) as EKey)), w = el('div', { class: 'qe-2' });
  if (o.kind === 'text') { text(s, L('text'), o.text ?? '', v => { o.text = v; }, { area: true, help: L('richHelp'), key: 'ot' + o.id }); num(w, L('size'), o.size, v => { o.size = v && v > 5 ? v : undefined; }, '20'); color(w, L('cText'), o.color, v => { o.color = v; }); } if (o.kind === 'image' && o.media) text(s, L('alt'), o.media.alt ?? '', v => { o.media!.alt = v; }, { key: 'oa' + o.id });
  if (o.kind !== 'image' && o.kind !== 'arrow') color(w, L('cFill'), o.fill, v => { o.fill = v; }); if (!['image', 'text'].includes(o.kind)) color(w, L('cLine'), o.line, v => { o.line = v; }); s.appendChild(w); animFields(s, () => o.anim, v => { o.anim = v; }, false);
  const k = l.objects.indexOf(o), r = el('div', { class: 'qe-row' }), back = btn(L('zBack'), () => edit(() => { l.objects!.splice(k, 1); l.objects!.unshift(o); })), front = btn(L('zFront'), () => edit(() => { l.objects!.splice(k, 1); l.objects!.push(o); })); back.disabled = k === 0; front.disabled = k === l.objects.length - 1; r.append(back, front, btn(L('duplicate'), () => add(o.kind, { ...(JSON.parse(JSON.stringify(o)) as QObject), id: uid(), x: Math.min(.95 - o.w, o.x + .03), y: Math.min(.95 - o.h, o.y + .03) })), btn(L('del'), () => edit(() => l.objects!.splice(k, 1)))); s.appendChild(r);
}
function color(h: HTMLElement, label: string, v: string | undefined, set: (v: string | undefined) => void) { const w = el('div', { class: 'qe-f' }), id = 'e' + ++seq, i = el('input', { type: 'color', id }), x = btn(L('defaultV'), () => edit(() => set(undefined))); i.value = v ?? '#006364'; i.dataset.k = sel + label; i.addEventListener('change', () => { edit(() => set(i.value)); }); x.disabled = !v; const r = el('div', { class: 'qe-row' }); r.append(i, x); w.append(el('label', { for: id }, label), r); h.appendChild(w); }

// ------------------------------------------------------------------ thème (F-084)
let base: QuizTheme | null = null;
const theme = (): QuizTheme => ({ ...(f.settings.accent ? { accent: f.settings.accent } : {}), ...f.settings.theme });
const clean = (t: QuizTheme): QuizTheme => ({ ...(isHex(t.accent) ? { accent: t.accent } : {}), ...(isHex(t.background) ? { background: t.background } : {}), ...(t.image?.ref ? { image: t.image } : {}), ...(typeof t.font === 'string' && t.font ? { font: t.font.slice(0, 60) } : {}) });
function themeSection(m: HTMLElement) {
  const s = section(m, L('look')), t = theme(), put = (n: QuizTheme) => edit(() => { f.settings.theme = clean(n); delete f.settings.accent; }), row = el('div', { class: 'qe-row', role: 'group', 'aria-label': L('look') });
  const chip = (name: string, x: QuizTheme) => { const b = btn(name, () => put({ ...x, ...(t.image ? { image: t.image } : {}) }), 'qe-th'); for (const [k, v] of Object.entries(themeVars(x))) b.style.setProperty(k, v); b.dataset.k = 'th' + name; row.appendChild(b); };
  for (const x of THEMES) chip(x[lang as 'fr'], x.theme); if (init.hostTheme) chip(L('thHost'), init.hostTheme); if (base) chip(L('thDefault'), base); s.appendChild(row); const w = el('div', { class: 'qe-2' }); color(w, L('cBack'), t.background, v => { f.settings.theme = clean({ ...t, background: v }); delete f.settings.accent; }); color(w, L('cAccent'), t.accent, v => { f.settings.theme = clean({ ...t, accent: v }); delete f.settings.accent; }); s.appendChild(w);
  const c = isHex(t.accent) ? contrast(t.accent, isHex(t.background) ? t.background : '#FCFEFE') : 9; if (c < 3) s.appendChild(el('p', { class: 'qe-warn' }, L('accentLow', { c: c.toFixed(1) })));
  const r = el('div', { class: 'qe-row' }); r.append(t.image ? btn(L('imgDel'), () => put({ ...t, image: undefined })) : btn(L('imgBack'), () => pick(['image'], x => put({ ...t, image: { kind: 'image', ref: x.ref, alt: '' } }))), btn(L('thSave'), () => send({ type: 'themeSave', theme: { ...clean(t), image: undefined } })), btn(L('thLoad'), () => send({ type: 'themeLoad' })), btn(L('thSetDef'), () => { base = { ...clean(t), image: undefined }; send({ type: 'themeDefault', theme: base }); render(); })); s.appendChild(r);
}

// ------------------------------------------------------------------ plusieurs questions à la fois (F-064)
function group2(m: HTMLElement) {
  const qs = all().filter(q => multi.has(q.id)), drop = () => { for (const g of f.groups) g.questions = g.questions.filter(q => !multi.has(q.id)); }; m.appendChild(el('h1', {}, L('nSel', { n: qs.length }))); m.appendChild(el('p', { class: 'muted' }, L('nHelp')));
  num(m, L('points'), undefined, v => { if (v !== undefined && v >= 0) for (const q of qs) if (graded(f, q) && q.partial !== 'perChoice') q.points = v; }, ''); num(m, L('attempts'), undefined, v => { for (const q of qs) if (graded(f, q)) q.attempts = v; }, '', true); num(m, L('time'), undefined, v => { for (const q of qs) if (q.type !== 'info') q.timeLimit = v && v > 0 ? v : undefined; }, '', true);
  select(m, L('moveTo'), '', [['', '—'], ...f.groups.map((g, i) => [g.id, g.title || `${L('group')} ${i + 1}`] as [string, string])], v => { if (!v) return; drop(); f.groups.find(g => g.id === v)!.questions.push(...qs); });
  const r = el('div', { class: 'qe-row' }); r.append(btn(L('duplicate'), () => edit(() => { const g = groupOf(qs[qs.length - 1].id)!; g.questions.push(...qs.map(q => ({ ...(JSON.parse(JSON.stringify(q), revive) as Question), id: uid() }))); })), btn(L('del'), () => { edit(() => { drop(); multi.clear(); sel = 'settings'; }); })); m.appendChild(r);
}

// ------------------------------------------------------------------ enregistrement de la voix (F-087)
const record = (done: (m: { ref: string }) => void) => recordVoice(app, data => { waiting = done; send({ type: 'voice', data }); });

// ------------------------------------------------------------------ pages du quiz
function settings(m: HTMLElement) {
  const s = f.settings; m.appendChild(el('h1', {}, L('settings'))); text(m, L('quizTitle'), f.title, v => { f.title = v; }); segments(m, L('kind'), f.kind, [['graded', L('kGraded')], ['survey', L('kSurvey')]], v => { f.kind = v as QuizFile['kind']; }); select(m, L('lang'), f.lang, [['fr', 'Français'], ['en', 'English']], v => { f.lang = v as 'fr' | 'en'; });
  const a = section(m, L('flow')); segments(a, L('submit'), s.submit, [['each', L('sEach')], ['end', L('sEnd')]], v => { s.submit = v as 'each' | 'end'; }); if (s.submit === 'each') { toggle(a, L('reveal'), s.reveal, v => { s.reveal = v; }); toggle(a, L('allowSkip'), s.allowSkip, v => { s.allowSkip = v; }); } toggle(a, L('showList'), s.showList, v => { s.showList = v; }); toggle(a, L('showPoints'), s.showPoints, v => { s.showPoints = v; }); toggle(a, L('shuffleQ'), s.shuffleQuestions, v => { s.shuffleQuestions = v; }); toggle(a, L('shuffleA'), s.shuffleAnswers, v => { s.shuffleAnswers = v; });
  const w = el('div', { class: 'qe-2' }); num(w, L('quizTime'), s.timeLimit, v => { s.timeLimit = v && v > 0 ? v : undefined; }, L('noLimit'), true); if (f.groups.length > 1) num(w, L('groupsDraw'), s.groupsDraw, v => { s.groupsDraw = v && v > 0 ? v : undefined; }, L('all'), true); a.appendChild(w);
  if (f.kind === 'graded') { const b = section(m, L('defaults')), g = el('div', { class: 'qe-2' }); num(g, L('points'), s.points, v => { s.points = v ?? SETTINGS.points; }); num(g, L('attempts'), s.attempts, v => { s.attempts = Math.max(0, v ?? 1); }, '1', true); num(g, L('penalty'), s.penalty, v => { s.penalty = v ?? 0; }, '0'); num(g, L('noAns'), s.noAnswerPenalty, v => { s.noAnswerPenalty = v ?? 0; }, '0'); num(g, L('reduction'), s.attemptReduction, v => { s.attemptReduction = v ?? 0; }, '0'); b.appendChild(g); toggle(b, L('allowNeg'), s.allowNegative, v => { s.allowNegative = v; }); b.appendChild(el('p', { class: 'qe-calc', role: 'note' }, L(s.allowNegative ? 'calcNeg' : 'calc'))); }
  themeSection(m);
}
function intro(m: HTMLElement) {
  m.appendChild(el('h1', {}, L('intro'))); toggle(m, L('showIntro'), f.intro.show, v => { f.intro.show = v; }); if (f.intro.show) { text(m, L('title'), f.intro.title, v => { f.intro.title = v; }, { ph: f.title }); text(m, L('text'), f.intro.text, v => { f.intro.text = v; }, { area: true, rows: 6, help: L('richHelp') }); }
  const s = section(m, L('form')), F = f.settings.learner; toggle(s, L('formOn'), !!F, v => { f.settings.learner = v ? { title: '', message: '', fields: [{ id: uid(), label: L('name'), type: 'text', mode: 'required', prefill: 'name' }] } : undefined; }); if (!F) return; s.appendChild(el('p', { class: 'muted qe-help' }, L('formHelp'))); text(s, L('message'), F.message, v => { F.message = v; }, { area: true });
  rows(s, F.fields, () => ({ id: uid(), label: '', type: 'text' as const, mode: 'optional' as const }), L('addField'), (line, x) => { cell(line, L('field'), x.label, v => { x.label = v; }, x.id); const t = el('select', { 'aria-label': L('type') }); t.append(el('option', { value: 'text' }, L('fText')), el('option', { value: 'email' }, L('fEmail')), el('option', { value: 'list' }, L('fList'))); t.value = x.type; t.addEventListener('change', () => edit(() => { x.type = t.value as typeof x.type; })); line.appendChild(t); if (x.type === 'list') { const o = cell(line, L('fOptions'), (x.options ?? []).join(' | '), v => { x.options = v.split('|').map(y => y.trim()).filter(Boolean); }); void o; } const mk = (lab: string, v: boolean, set: (v: boolean) => void) => { const l = el('label', { class: 'qe-inline' }), i = el('input', { type: 'checkbox' }); i.checked = v; i.addEventListener('change', () => edit(() => set(i.checked))); l.append(i, lab); line.appendChild(l); }; mk(L('required'), x.mode === 'required', v => { x.mode = v ? 'required' : 'optional'; }); if (x.type === 'text') mk(L('fPrefill'), x.prefill === 'name', v => { x.prefill = v ? 'name' : undefined; }); });
}
function group(m: HTMLElement, g: Group) {
  m.appendChild(el('h1', {}, L('group'))); text(m, L('groupTitle'), g.title, v => { g.title = v; }); segments(m, L('groupMode'), g.mode, [['all', L('gAll')], ['draw', L('gDraw')], ['excluded', L('gOut')]], v => { g.mode = v as Group['mode']; if (v === 'draw') g.draw ??= 1; }); if (g.mode === 'draw') num(m, L('drawN'), g.draw, v => { g.draw = Math.max(1, v ?? 1); }, '1', true);
  const d = btn(L('delGroup'), () => edit(() => { f.groups.splice(f.groups.indexOf(g), 1); sel = 'settings'; })); d.disabled = f.groups.length < 2; m.appendChild(d);
}
function results(m: HTMLElement) {
  const s = f.settings; m.appendChild(el('h1', {}, L('results')));
  if (f.kind === 'graded') { segments(m, L('threshold'), s.passing.kind, [['percent', L('thPercent')], ['points', L('thPoints')]], v => { s.passing.kind = v as 'percent' | 'points'; }); num(m, L(s.passing.kind === 'percent' ? 'thPercent' : 'thPoints'), s.passing.value, v => { s.passing.value = v ?? 0; }, '0'); }
  const page = (k: 'pass' | 'fail', l: EKey) => { const c = section(m, L(l)); segments(c, L(l), s[k].show, [['full', L('pFull')], ['summary', L('pSummary')], ['hidden', L('pHidden')]], v => { s[k] = { ...s[k], show: v as 'full' }; }); text(c, L('message'), s[k].message ?? '', v => { s[k] = { ...s[k], message: v }; }, { area: true, key: k + 'msg' }); }; page('pass', f.kind === 'graded' ? 'passPage' : 'results'); if (f.kind === 'graded') page('fail', 'failPage');
  toggle(m, L('allowPrint'), s.allowPrint, v => { s.allowPrint = v; });
  if (f.kind === 'graded') { toggle(m, L('showCorrect'), s.showCorrect, v => { s.showCorrect = v; }); num(m, L('retakes'), s.retakes, v => { s.retakes = v === undefined ? -1 : Math.max(-1, v); }, '-1', true); const g = section(m, L('grades')), list = ((s.grades ??= []) as (typeof s.grades[number] & { id: string })[]); list.forEach(x => { x.id ??= uid(); }); rows<typeof list[number]>(g, list, () => ({ id: uid(), label: '', min: 0 }), L('addGrade'), (line, x) => { cell(line, L('gradeLabel'), x.label, v => { x.label = v; }, x.id); const n = el('input', { type: 'text', inputmode: 'decimal', class: 'num qe-pt', 'aria-label': L('gradeMin'), title: L('gradeMin') }); n.value = String(x.min); n.addEventListener('input', () => { const v = Number(n.value.replace(',', '.')); if (Number.isFinite(v)) edit(() => { x.min = v; }, 'gm' + x.id, false); }); line.appendChild(n); cell(line, L('gradeComment'), x.comment ?? '', v => { x.comment = v; }); }); }
  const e = section(m, L('endAct')); segments(e, L('endAct'), s.end.kind, [['continue', L('eCont')], ['url', L('eUrl')]], v => { s.end = v === 'url' ? { kind: 'url', url: 'https://', newWindow: true } : { kind: 'continue' }; }); if (s.end.kind === 'url') { const u = s.end; text(e, L('url'), u.url, v => { u.url = v.trim(); }); toggle(e, L('newWin'), u.newWindow, v => { u.newWindow = v; }); }
}
function attach(m: HTMLElement, a: Attach) {
  m.appendChild(el('h1', {}, L('attach'))); m.appendChild(el('p', { class: 'muted' }, L('wHelp'))); if (a.placed) m.appendChild(el('p', {}, L('wIs', { n: a.n }))); else segments(m, L('where'), a.where, [['new', L('wNew', { n: a.n })], ['current', L('wCur', { n: a.n })]], v => { a.where = v as Attach['where']; });
  segments(m, L('gate'), a.gate, [['none', L('gNone')], ['attempt', L('gAttempt')], ...(f.kind === 'graded' ? [['pass', L('gPass')] as [string, string]] : [])], v => { a.gate = v as Attach['gate']; });
  const t = (k: 'onPass' | 'onFail', l: string) => { const v = a[k]; select(m, l, v.kind === 'slide' ? 's:' + v.slide : v.kind, [['next', L('tNext')], ['end', L('tEnd')], ['stay', L('tStay')], ...init.slides.map(x => ['s:' + x.key, L('tSlide', { n: x.n, t: x.title })] as [string, string])], x => { a[k] = x.startsWith('s:') ? { kind: 'slide', slide: x.slice(2) } : { kind: x as 'next' }; }); }; t('onPass', L(f.kind === 'graded' ? 'onPass' : 'endAct')); if (f.kind === 'graded') t('onFail', L('onFail'));
  if (a.placed) m.appendChild(btn(L('detach'), () => send({ type: 'detach' })));
}

// ------------------------------------------------------------------ aperçu, import, PDF
function preview(only?: string) {
  view?.dispose(); const box = el('div', { class: 'qe-pv', role: 'dialog', 'aria-modal': 'true', 'aria-label': L('previewAll') }), bar = el('div', { class: 'qe-pvb' }), stage = el('div', { class: 'qe-pvs' }), back = document.activeElement as HTMLElement | null; app.inert = true;
  const close = () => { view?.dispose(); view = null; box.remove(); app.inert = false; back?.focus(); }; bar.append(el('b', {}, only ? L('previewQ') : L('previewAll')), btn(L('closePreview'), close)); box.append(bar, stage); document.body.appendChild(box); box.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  view = new QuizView(out(), { lang: f.lang, mediaUrl, only, onContinue: close, onOpen: () => undefined }); stage.appendChild(view.root); view.start();
}
function importTable(rowsIn: string[][]) {
  const r = importRows(rowsIn, uid); if (r.questions.length) edit(() => { for (const { group: g, q } of r.questions) { const name = g || `${L('group')} ${f.groups.length + 1}`; let t = f.groups.find(x => x.title === name) ?? (g ? undefined : f.groups[f.groups.length - 1]); if (!t) { t = { id: uid(), title: name, mode: 'all', questions: [] }; if (f.groups.length === 1 && !f.groups[0].questions.length) f.groups.splice(0, 1); f.groups.push(t); } t.questions.push(q); } sel = r.questions[0].q.id; });
  msg = [L('imported', { n: r.questions.length }), ...r.rejected.slice(0, 8).map(x => L('rejected', { r: x.row, m: L(('e_' + x.reason) as EKey) }))].join(' '); renderBar();
}
// ------------------------------------------------------------------ questions proposées par l'IA (F-171)
let aiOpen = false, aiBox: { set: (e: Engine) => void; step: (i: number, n: number) => void } | null = null;
function aiDialog(first: Engine) {
  let eng = first, text = '', from: 'course' | 'paste' = init.standalone ? 'paste' : 'course', course: string | null = null, count = 5, busy = false; const types = new Set(['single', 'truefalse']), d = el('div', { class: 'qe-dlg ai-dlg ai', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'aiq' }), back = document.activeElement as HTMLElement | null, box = el('div'), st = el('p', { class: 'ai-status', role: 'status' }); d.style.height = 'fit-content'; d.style.display = 'block';
  const close = () => { if (busy) send({ type: 'aiStop' }); d.remove(); app.inert = false; aiBox = null; back?.focus(); }, say = (t: string, bad = false) => { st.textContent = t; st.classList.toggle('is-bad', bad); }; app.inert = true; d.append(el('h2', { id: 'aiq', tabindex: '-1' }, A('qTitle')), box, st); d.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  const form = () => {
    box.replaceChildren(); if (!eng.ready) { const r = el('div', { class: 'qe-row' }); r.append(btn(A('close'), close), btn(A('setEngine'), () => send({ type: 'aiSettings' }), 'primary')); box.append(el('p', {}, A('needEngine')), r); return; }
    const f0 = el('div', { class: 'ai-form' }); box.appendChild(f0); const cur = () => (from === 'course' ? course ?? '' : text), info = el('div'), upd = () => info.replaceChildren(aiNotice(eng, chars(cur().length))), t = area(text, 6);
    if (!init.standalone) for (const [v, k] of [['course', 'qCourse'], ['paste', 'qPaste']] as const) { const l = el('label', { class: 'ver' }), i = el('input', { type: 'radio', name: 'aifrom' }); i.checked = from === v; i.addEventListener('change', () => { from = v; t.hidden = v === 'course'; upd(); }); l.append(i, el('span', {}, A(k))); f0.appendChild(l); }
    t.setAttribute('aria-label', A('qFrom')); t.hidden = from === 'course'; t.addEventListener('input', () => { text = t.value; upd(); }); f0.appendChild(t); const n = el('input', { type: 'number', min: '1', max: '20' }); n.value = String(count); aiField(f0, A('qN'), n); n.addEventListener('change', () => { count = Math.max(1, Math.min(20, Math.round(Number(n.value)) || 5)); n.value = String(count); });
    const g = el('fieldset'); g.appendChild(el('legend', {}, A('qTypes'))); for (const k of ['single', 'multiple', 'truefalse', 'short', 'sequence', 'matching']) { const l = el('label', { class: 'ver' }), i = el('input', { type: 'checkbox' }); i.checked = types.has(k); i.addEventListener('change', () => { if (i.checked) types.add(k); else types.delete(k); }); l.append(i, el('span', {}, A(k as AKey))); g.appendChild(l); } f0.append(g, info); upd();
    const r = el('div', { class: 'qe-row' }); r.append(btn(A('close'), close), btn(A('qGo'), () => void go(), 'primary')); box.appendChild(r); if (from === 'course' && course === null) void ask({ type: 'aiText' }).then(x => { course = String(x.text ?? ''); upd(); });
    async function go() {
      if (busy) return; if (cur().trim().length < 200) { say(A('qShort'), true); return; } busy = true; say(A('working')); const stop = btn(A('stop'), () => send({ type: 'aiStop' })); r.replaceChildren(stop); f0.inert = true; const a = await ask({ type: 'aiQuestions', text: cur(), count, types: [...types], lang: f.lang, existing: all().map(q => q.prompt) }); busy = false; if (!d.isConnected) return; if (a.error || a.stopped) { form(); say(a.error ? String(a.error) : A('stopped'), !!a.error); return; } say(''); results(a.rows as string[][]);
    }
  };
  const results = (rows: string[][]) => {
    const rep = importRows([TEMPLATE[0], ...rows], uid), keep = new Set(rep.questions.map(x => x.q.id)), list = el('div', { class: 'ai-q' }), add = btn('', () => { const use = rep.questions.filter(x => keep.has(x.q.id)); close(); edit(() => { const g = groupOf(sel) ?? f.groups[f.groups.length - 1]; g.questions.push(...use.map(x => x.q)); sel = use[0].q.id; }); msg = A('qAdded', { n: use.length }); renderBar(); }, 'primary'), cnt = () => { add.textContent = A('qAdd', { n: keep.size }); add.disabled = !keep.size; };
    if (f.lang === 'en') for (const { q } of rep.questions) if (q.type === 'truefalse') { q.choices![0].text = 'True'; q.choices![1].text = 'False'; }
    for (const { q } of rep.questions) { const c = el('section', { class: 'ai-card' }), l = el('label', { class: 'ver' }), i = el('input', { type: 'checkbox' }); i.checked = true; i.setAttribute('aria-label', A('qPick') + ' : ' + plain(q.prompt)); i.addEventListener('change', () => { if (i.checked) keep.add(q.id); else keep.delete(q.id); cnt(); }); l.append(i, el('strong', {}, plain(q.prompt))); c.append(l, el('p', { class: 'muted' }, A(q.type as AKey)), el('p', {}, `${A('qRight')} : ${correctText(q)}`)); const w = q.choices?.filter(x => !x.correct).map(x => plain(x.text)).join(' · '); if (w && q.type !== 'truefalse') c.appendChild(el('p', { class: 'muted' }, w)); list.appendChild(c); }
    const r = el('div', { class: 'qe-row' }); r.append(btn(A('qBack'), () => { say(''); form(); }), add); cnt(); box.replaceChildren(list, r); if (rep.rejected.length) say(A('qBad', { n: rep.rejected.length })); d.querySelector<HTMLElement>('#aiq')!.focus();
  };
  aiBox = { set: e => { const was = eng.ready; eng = e; if (!busy && was !== e.ready) form(); }, step: (i, n) => say(A('step', { i, n })) }; form(); document.body.appendChild(d); d.querySelector<HTMLElement>('#aiq')!.focus();
}
function exportPdf() {
  const d = el('div', { class: 'qe-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': L('exportPdf') }), back = document.activeElement as HTMLElement | null; app.inert = true; const close = () => { d.remove(); app.inert = false; back?.focus(); };
  const mk = (v: string, t: string, on: boolean) => { const l = el('label', { class: 'qe-inline' }), i = el('input', { type: 'radio', name: 'pdf', value: v }); i.checked = on; l.append(i, t); d.appendChild(l); return i; }; d.appendChild(el('h2', {}, L('exportPdf'))); const rv = mk('review', L('pdfReview'), true); mk('paper', L('pdfPaper'), false); const n = el('input', { type: 'number', min: '1', max: '20', value: '1' }); labelled(d, L('pdfVersions'), n);
  const row = el('div', { class: 'qe-row' }); row.append(btn(L('cancel'), close), btn(L('pdfGo'), () => { const review = rv.checked, k = review ? 1 : Math.max(1, Math.min(20, Number(n.value) || 1)); close(); send({ type: 'pdf', title: f.title, count: k, review }); }, 'primary')); d.appendChild(row); d.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }); document.body.appendChild(d); rv.focus();
}
function askClose(question: string) {
  const d = el('div', { class: 'qe-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ask' }), r = el('div', { class: 'qe-row' }), done = (answer: string) => { d.remove(); app.inert = false; send({ type: 'close', answer }); }; app.inert = true; d.appendChild(el('h2', { id: 'ask' }, question));
  const ok = btn(L('save'), () => { window.clearTimeout(timer); send({ type: 'draft', file: out(), attach: init.attach }); done('save'); }, 'primary'); r.append(btn(L('cancel'), () => done('cancel')), btn(L('discard'), () => done('discard')), ok); d.appendChild(r); d.addEventListener('keydown', e => { if (e.key === 'Escape') done('cancel'); }); document.body.appendChild(d); ok.focus();
}
/** Mise en page imprimée (F-088) : relecture avec réponses, ou papier sans aucune réponse, une graine par version. */
export function printable(review: boolean, version: number, versions: number): HTMLElement {
  const h = el('div'), seed = 1000 + version * 7919, qf = out(); const list = review ? qf.groups.flatMap(g => g.questions) : draw(qf, seed); h.appendChild(el('h1', {}, f.title + (versions > 1 ? ' — ' + L('version', { v: String.fromCharCode(64 + version) }) : ''))); if (!review) h.appendChild(el('p', { class: 'pr-id' }, `${L('name')} : ____________________________    ${L('date')} : ______________`)); let n = 0;
  for (const q of list) {
    const b = el('section', { class: 'pr-q' }); if (q.type === 'info') { b.append(el('h2', {}, q.title ?? ''), rich(el('div'), q.prompt)); h.appendChild(b); continue; } const t = el('div', { class: 'pr-t' }); rich(t, `**${++n}.** ${q.prompt}${graded(qf, q) ? ` (${L('pts', { p: round2(maxPoints(qf, q)) })})` : ''}`); b.appendChild(t); if (q.media?.kind === 'image') b.appendChild(el('img', { src: mediaUrl(q.media.ref), alt: '' }));
    const ord = displayOrder(qf, q, seed), ul = el('ul', { class: 'pr-l' }), li = (s: string) => ul.appendChild(el('li', {}, s));
    switch (q.type) {
      case 'single': case 'truefalse': case 'multiple': for (const id of review ? q.choices!.map(c => c.id) : ord) { const c = q.choices!.find(x => x.id === id)!; if (c.text) li((review && c.correct ? '☑ ' : '☐ ') + plain(c.text)); } break;
      case 'sequence': for (const id of ord) li('___ ' + plain(q.items!.find(x => x.id === id)!.text)); break; case 'matching': for (const p of q.pairs!) li(plain(p.left) + ' → ____________________'); li('( ' + ord.map(plain).join(' · ') + ' )'); break;
      case 'cloze': { const c = parseCloze(q); li(c.parts.map((s, i) => plain(s) + (i < c.blanks.length ? (q.clozeMode === 'list' ? ` [ ${c.blanks[i].options.join(' / ')} ] ` : ' ______________ ') : '')).join('')); if (q.clozeMode === 'bank') li('( ' + ord.join(' · ') + ' )'); break; }
      case 'sort': for (const x of q.targets!) li(plain(x.text) + ' : ____________________________________'); li('( ' + ord.map(id => plain(q.objects!.find(o => o.id === id)!.text)).join(' · ') + ' )'); break; case 'hotspot': if (review) q.zones!.forEach(z => li((z.correct ? '☑ ' : '☐ ') + z.name)); break;
      case 'likert': for (const s of q.statements!) li(plain(s.text) + ' : ' + q.scale!.map(x => '☐ ' + x).join('   ')); break; default: for (let i = 0; i < (q.type === 'essay' ? 6 : 1); i++) li('______________________________________________________________');
    }
    b.appendChild(ul); if (review && graded(qf, q)) { const c = correctText(q); if (c) b.appendChild(el('p', { class: 'pr-a' }, `${L('isRight')} : ${c}`)); for (const x of [q.feedback?.correct, q.feedback?.incorrect]) if (x) b.appendChild(rich(el('div', { class: 'pr-f' }), x)); } h.appendChild(b);
  }
  return h;
}

// ------------------------------------------------------------------ échanges avec l'application
onMessage(m => {
  if (answer(m) || cuesAnswer(m)) return;
  switch (m.type) {
    case 'engine': if (aiBox) aiBox.set(m as unknown as Engine); else if (aiOpen) { aiOpen = false; aiDialog(m as unknown as Engine); } break;
    case 'progress': aiBox?.step(m.i as number, m.n as number); break;
    case 'init': { const i = m as unknown as Init; init = i; if (!f || i.isNew !== undefined) { if (i.defaultTheme) base = i.defaultTheme; f = i.file ? normalize(JSON.parse(JSON.stringify(i.file), revive) as QuizFile) : blank(); if (i.file && !f.groups.length) f.groups = blank().groups; past.length = future.length = 0; dirty = false; sel = i.isNew ? f.groups[0].id : f.groups.flatMap(g => g.questions)[0]?.id ?? 'settings'; if (i.isNew && i.file === null) sel = 'settings'; } problems = check(f); msg = ''; render(); break; }
    case 'saved': dirty = false; if (m.id) f.id = m.id as string; if (m.attach !== undefined) init.attach = m.attach as Attach | null; msg = L('saved') + (problems.some(p => p.level === 'error') ? ' ' + L('problems', { n: problems.filter(p => p.level === 'error').length }) : ''); render(); break;
    case 'media': { const w = waiting; waiting = null; w?.({ ref: m.ref as string, kind: m.kind as MediaRef['kind'] }); break; }
    case 'theme': edit(() => { f.settings.theme = clean(m.theme as QuizTheme); delete f.settings.accent; }); break;
    case 'table': importTable(m.csv ? parseCsv(m.csv as string) : (m.rows as string[][])); break;
    case 'print': { const p = document.getElementById('print')!; p.replaceChildren(printable(!!m.review, m.version as number, m.count as number)); void Promise.all(Array.from(p.querySelectorAll('img')).map(i => i.decode().catch(() => undefined))).then(() => requestAnimationFrame(() => send({ type: 'printReady', version: m.version }))); break; }
    case 'askClose': askClose(m.text as string); break;
    case 'notice': msg = m.text as string; renderBar(); break;
  }
});
undoRedoKeys(() => step(past, future), () => step(future, past));
document.addEventListener('keydown', e => { if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } });
send({ type: 'ready' });
