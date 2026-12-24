// Fenêtre « Intervenants » (F-061) : les fiches à gauche, qui parle sur chaque diapositive à droite.
import { initials } from '@loriot/player';
import { el, onMessage, send, undoRedoKeys } from './bridge';
import { btn, calm, field, isUrl, refocus, setRo, Steps, text, tidy, uid } from './attach-core';
import { Q, type AKey } from './attach-labels';

interface Person { id: string; name: string; role?: string; bio?: string; mail?: string; web?: string; photo?: string; logo?: string; photoSrc?: string; logoSrc?: string }
interface Doc { list: Person[]; def: string; own: Record<string, string> }
const app = document.getElementById('app')!; app.className = 'pe qe'; let d: Doc = { list: [], def: '', own: {} }, slides: { key: string; n: number; title: string }[] = [], ro = false, msg = '', bad = false, timer = 0; const ticked = new Set<string>(); let given = '';
const steps = new Steps<Doc>(() => d, x => { d = x; later(); render(); });
function later() { window.clearTimeout(timer); timer = window.setTimeout(save, 300); } function save() { window.clearTimeout(timer); timer = 0; send({ type: 'save', speakers: { list: d.list.map(({ photoSrc: _a, logoSrc: _b, ...p }) => p), def: d.def }, slides: d.own }); say(Q('saved')); }
window.addEventListener('blur', () => { if (timer) save(); });
function edit(fn: () => void, key = '', redraw = true) { if (ro) return; steps.mark(key); fn(); later(); if (redraw) render(); }
const say = (t: string, b = false) => { msg = t; bad = b; const s = app.querySelector<HTMLElement>('.lg-msg'); if (s) { s.textContent = t; s.classList.toggle('is-bad', b); } };
const nameOf = (id: string) => { const p = d.list.find(x => x.id === id); return p ? p.name || Q('untitled') : Q('gone'); }, mailOk = (m: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(m);
function select(k: string, v: string, os: [string, string][], set: (v: string) => void, label = '') { const s = el('select', label ? { 'aria-label': label } : {}); s.dataset.k = k; for (const [x, t] of os) s.appendChild(el('option', { value: x }, t)); s.value = v; s.disabled = ro; s.addEventListener('change', () => set(s.value)); return s; }
const choices = (): [string, string][] => [['', d.def ? Q('asCourseN', { n: nameOf(d.def) }) : Q('asCourse')], ['none', Q('nobody')], ...d.list.map(p => [p.id, p.name || Q('untitled')] as [string, string])];

function render() {
  const keep = (document.activeElement as HTMLElement | null)?.dataset?.k; if (!app.firstChild) app.append(el('header', { class: 'qe-bar lg-bar' }), el('main', { tabindex: '-1' }), el('aside', { tabindex: '-1', 'aria-label': Q('who') })); const add = () => { const p: Person = { id: uid('p'), name: '' }; edit(() => { d.list.push(p); }); refocus(app, 'n' + p.id); };
  app.querySelector('header')!.replaceChildren(btn('↶', () => steps.undo(), { k: 'undo', label: Q('undo'), off: !steps.past.length, cls: 'icon' }), btn('↷', () => steps.redo(), { k: 'redo', label: Q('redo'), off: !steps.future.length, cls: 'icon' }), btn(Q('addPerson'), add, { cls: 'primary' }), btn(Q('import'), () => send({ type: 'import' })), btn(Q('export'), () => { if (timer) save(); send({ type: 'export' }); }, { free: true, off: !d.list.length }), el('p', { class: `lg-msg${bad ? ' is-bad' : ''}`, role: 'status' }, msg));
  const m = app.querySelector('main')!, a = app.querySelector('aside')!, tm = m.scrollTop, ta = a.scrollTop; m.replaceChildren(el('h1', {}, Q('people')), el('p', { class: 'muted' }, Q('peopleHelp'))); if (!d.list.length) m.appendChild(el('p', { class: 'notice' }, Q('noPerson'))); const l = el('ul', { class: 'pe-list' }); for (const p of d.list) l.appendChild(card(p)); m.appendChild(l); table(a); m.scrollTop = tm; a.scrollTop = ta; refocus(app, keep);
}
function card(p: Person) {
  const li = el('li', { class: 'lg-card pe-card' }), face = el('span', { class: 'pe-face', 'aria-hidden': 'true' }), f = el('div', { class: 'pe-f' }), of = (k: AKey) => Q('of', { a: Q(k), t: p.name || Q('untitled') }); if (p.photoSrc) face.appendChild(el('img', { src: p.photoSrc, alt: '' })); else face.textContent = initials(p.name);
  const put = (k: 'name' | 'role' | 'mail' | 'web', label: AKey, h: HTMLElement, ph = '') => { const i = field(h, Q(label), text(k[0] + p.id, p[k] ?? '', v => { edit(() => { if (v || k === 'name') p[k] = v; else delete p[k]; }, k + p.id, false); if (k === 'name' && !p.photoSrc) face.textContent = initials(v); }, { ph })) as HTMLInputElement; i.addEventListener('change', () => calm(() => { if (k === 'web' && p.web && tidy(p.web) !== p.web) edit(() => { p.web = tidy(p.web!); }); else render(); })); return i; };
  const two = el('div', { class: 'two' }); put('name', 'pname', two); put('role', 'role', two); f.appendChild(two); if (!p.name.trim()) f.appendChild(el('p', { class: 'is-bad' }, Q('needName')));
  const b = el('textarea', { rows: '3' }); b.dataset.k = 'b' + p.id; b.value = p.bio ?? ''; b.disabled = ro; b.addEventListener('input', () => edit(() => { if (b.value) p.bio = b.value; else delete p.bio; }, 'b' + p.id, false)); field(f, Q('bio'), b);
  const t2 = el('div', { class: 'two' }), mail = put('mail', 'mail', t2), web = put('web', 'site', t2, 'https://'); f.appendChild(t2); if (p.mail && !mailOk(p.mail)) { mail.setAttribute('aria-invalid', 'true'); f.appendChild(el('p', { class: 'is-bad' }, Q('badMail'))); } if (p.web && !isUrl(p.web)) { web.setAttribute('aria-invalid', 'true'); f.appendChild(el('p', { class: 'is-bad' }, Q('badLink'))); }
  for (const k of ['photo', 'logo'] as const) { const r = el('div', { class: 'pe-img' }), src = p[`${k}Src`]; r.append(el('strong', {}, Q(k))); if (k === 'logo' && src) r.appendChild(el('img', { src, alt: '' })); r.appendChild(btn(Q(p[k] ? 'change' : 'choose'), () => send({ type: 'pick', id: p.id, kind: k }), { k: k + p.id, label: `${of(k)} — ${Q(p[k] ? 'change' : 'choose')}` })); if (p[k]) r.appendChild(btn(Q('drop'), () => edit(() => { delete p[k]; delete p[`${k}Src`]; }), { k: 'x' + k + p.id, label: `${of(k)} — ${Q('drop')}` })); f.appendChild(r); }
  const n = slides.filter(s => (d.own[s.key] ?? d.def) === p.id).length, foot = el('div', { class: 'pe-img' }); foot.append(btn(Q('remove'), () => { edit(() => { d.list = d.list.filter(x => x.id !== p.id); if (d.def === p.id) d.def = ''; for (const [k, v] of Object.entries(d.own)) if (v === p.id) delete d.own[k]; }); refocus(app, 'undo'); }, { k: 'rm' + p.id, label: of('remove') }), el('span', { class: 'muted' }, n ? Q(n > 1 ? 'used' : 'used1', { n }) : Q('used0'))); f.appendChild(foot); li.append(face, f); return li;
}
function table(a: HTMLElement) {
  a.replaceChildren(el('h2', {}, Q('who'))); if (!d.list.length) return; field(a, Q('def'), select('def', d.def, [['', Q('nobody')], ...d.list.map(p => [p.id, p.name || Q('untitled')] as [string, string])], v => edit(() => { d.def = v; })), Q('defHelp'));
  const all = el('input', { type: 'checkbox', 'aria-label': Q('tickAll') }); all.dataset.k = 'all'; all.checked = slides.length > 0 && ticked.size === slides.length; all.indeterminate = ticked.size > 0 && !all.checked; all.addEventListener('change', () => { ticked.clear(); if (all.checked) slides.forEach(s => ticked.add(s.key)); render(); });
  if (!choices().some(c => c[0] === given)) given = ''; const g = el('div', { class: 'pe-give' }); g.append(select('given', given, choices(), v => { given = v; }, Q('speaker1')), btn(ticked.size ? Q('give', { n: ticked.size }) : Q('give0'), () => edit(() => { for (const k of ticked) if (given) d.own[k] = given; else delete d.own[k]; ticked.clear(); }), { k: 'give', off: !ticked.size }));
  const t = el('table', { class: 'pe-tab' }), h = el('tr'), c0 = el('th'); c0.appendChild(all); h.append(c0, el('th', {}, '#'), el('th', {}, Q('at')), el('th', {}, Q('speaker1'))); const th = el('thead'), tb = el('tbody'); th.appendChild(h);
  for (const s of slides) { const r = el('tr'), c = el('td'), x = el('input', { type: 'checkbox', 'aria-label': Q('tickOne', { n: s.n }) }); x.dataset.k = 'c' + s.key; x.checked = ticked.has(s.key); x.addEventListener('change', () => { if (x.checked) ticked.add(s.key); else ticked.delete(s.key); render(); }); c.appendChild(x); const w = el('td'), v = d.own[s.key] ?? '', os = choices(); if (!os.some(o => o[0] === v)) os.push([v, Q('gone')]); w.appendChild(select('s' + s.key, v, os, y => edit(() => { if (y) d.own[s.key] = y; else delete d.own[s.key]; }), Q('whoOn', { n: s.n }))); r.append(c, el('td', {}, String(s.n)), el('td', {}, s.title), w); tb.appendChild(r); }
  t.append(th, tb); a.append(g, t);
}
undoRedoKeys(() => steps.undo(), () => steps.redo());
onMessage(m => {
  switch (m.type) {
    case 'init': slides = (m.slides as typeof slides) ?? []; d = { list: (m.people as Person[]) ?? [], def: String(m.def ?? ''), own: Object.fromEntries(((m.slides as { key: string; speaker?: string }[]) ?? []).filter(s => s.speaker).map(s => [s.key, s.speaker!])) }; ro = !!m.readOnly; setRo(ro); render(); break;
    case 'image': { const p = d.list.find(x => x.id === m.id), k = m.kind as 'photo' | 'logo'; if (p) edit(() => { p[k] = String(m.ref); p[`${k}Src`] = String(m.src); }); break; }
    case 'imported': edit(() => { d.list.push(...((m.people as Person[]) ?? []).map(p => ({ ...p, name: p.name ?? '' }))); }); break; case 'said': say(String(m.text), !!m.bad); break;
  }
});
render(); send({ type: 'ready' });
