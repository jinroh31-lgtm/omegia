// Fenêtre « Documents » (F-060) : fichiers et liens que l'apprenant ouvre à tout moment depuis le lecteur.
import { weight } from '@loriot/player';
import { el, onMessage, send, undoRedoKeys } from './bridge';
import { btn, calm, isUrl, refocus, setRo, Steps, text, tidy, uid } from './attach-core';
import { lang, Q } from './attach-labels';

interface Doc { id: string; title: string; ref?: string; name?: string; size?: number; url?: string; missing?: boolean; check?: string }
interface Term { term: string; text: string }
interface State { docs: Doc[]; terms: Term[] }
const app = document.getElementById('app')!; app.className = 'dc qe'; let docs: Doc[] = [], terms: Term[] = [], ro = false, msg = '', bad = false, timer = 0, busy = false;
const steps = new Steps<State>(() => ({ docs, terms }), s => { docs = s.docs; terms = s.terms; later(); render(); });
function later() { window.clearTimeout(timer); timer = window.setTimeout(save, 300); } function save() { window.clearTimeout(timer); timer = 0; send({ type: 'save', docs, glossary: terms }); say(Q('saved')); }
window.addEventListener('blur', () => { if (timer) save(); });
function edit(fn: () => void, key = '', redraw = true) { if (ro) return; steps.mark(key); fn(); later(); if (redraw) render(); }
const say = (t: string, b = false) => { msg = t; bad = b; const s = app.querySelector<HTMLElement>('.lg-msg'); if (s) { s.textContent = t; s.classList.toggle('is-bad', b); } };
const name = (d: Doc) => d.title || d.name || d.url || Q('untitled');

function render() {
  const keep = (document.activeElement as HTMLElement | null)?.dataset?.k; if (!app.firstChild) app.append(el('header', { class: 'qe-bar lg-bar' }), el('main', { tabindex: '-1' })); const links = docs.filter(d => d.ref === undefined && isUrl(d.url ?? ''));
  app.querySelector('header')!.replaceChildren(btn('↶', () => steps.undo(), { k: 'undo', label: Q('undo'), off: !steps.past.length, cls: 'icon' }), btn('↷', () => steps.redo(), { k: 'redo', label: Q('redo'), off: !steps.future.length, cls: 'icon' }), btn(Q('addFiles'), () => send({ type: 'pick' }), { cls: 'primary' }), btn(Q('addLink'), () => { const d: Doc = { id: uid('d'), title: '', url: '' }; edit(() => { docs.push(d); }); refocus(app, 't' + d.id); }), btn(Q('sort'), () => edit(() => { docs.sort((a, b) => name(a).localeCompare(name(b), lang, { numeric: true, sensitivity: 'base' })); }), { off: docs.length < 2 }), btn(Q('check'), () => { busy = true; for (const d of links) delete d.check; render(); say(Q('checking')); send({ type: 'check', links: links.map(d => ({ id: d.id, url: d.url })) }); }, { off: !links.length || busy }), el('p', { class: `lg-msg${bad ? ' is-bad' : ''}`, role: 'status' }, msg));
  const m = app.querySelector('main')!, top = m.scrollTop; m.replaceChildren(el('h1', {}, Q('docs')), el('p', { class: 'muted' }, Q('docsHelp'))); if (!docs.length) m.appendChild(el('p', { class: 'notice' }, Q('none'))); const l = el('ul', { class: 'dc-list' });
  docs.forEach((d, i) => {
    const li = el('li', { class: 'lg-card' }), r = el('div', { class: 'dc-row' }), isFile = d.ref !== undefined, of = (a: string) => Q('of', { a, t: name(d) }), at = String(i + 1); r.append(el('span', { class: 'dc-n', 'aria-hidden': 'true' }, at)); const f = el('div', { class: 'dc-f' });
    const box = (label: string, x: HTMLElement) => { x.id = `${x.dataset.k}i`; const w = el('div', { class: 'lk-f' }); w.append(el('label', { for: x.id }, label), x); f.appendChild(w); };
    box(Q('title'), text('t' + d.id, d.title, v => edit(() => { d.title = v; }, 't' + d.id, false), { ph: d.name ?? '' }));
    if (isFile) { const p = el('p', { class: 'dc-file' }, [d.name, d.size ? weight(d.size, lang) : ''].filter(Boolean).join(' · ')), w = el('div', { class: 'lk-f' }); w.append(el('span', { class: 'dc-l' }, Q('file')), p); f.appendChild(w); }
    else { const x = text('u' + d.id, d.url ?? '', v => { edit(() => { d.url = v.trim(); delete d.check; }, 'u' + d.id, false); }, { ph: 'https://' }); x.addEventListener('change', () => { const t = tidy(x.value); calm(() => { if (t !== d.url) edit(() => { d.url = t; }); else render(); }); }); if (d.url && !isUrl(d.url)) x.setAttribute('aria-invalid', 'true'); box(Q('address'), x); }
    const c = el('div', { class: 'dc-act' }); c.append(btn('↑', () => { edit(() => { docs.splice(i - 1, 0, ...docs.splice(i, 1)); }); refocus(app, 'up' + d.id); }, { k: 'up' + d.id, label: of(Q('up')), cls: 'icon', off: !i }), btn('↓', () => { edit(() => { docs.splice(i + 1, 0, ...docs.splice(i, 1)); }); refocus(app, 'dn' + d.id); }, { k: 'dn' + d.id, label: of(Q('down')), cls: 'icon', off: i === docs.length - 1 }), btn(Q('open'), () => send(isFile ? { type: 'open', ref: d.ref } : { type: 'open', url: d.url }), { k: 'op' + d.id, label: of(Q('open')), free: true, off: isFile ? !!d.missing : !isUrl(d.url ?? '') }), ...(isFile ? [btn(Q('replace'), () => send({ type: 'pick', replace: d.id }), { k: 'rp' + d.id, label: of(Q('replace')) })] : []), btn(Q('remove'), () => { edit(() => { docs.splice(i, 1); }); refocus(app, 'undo'); }, { k: 'rm' + d.id, label: of(Q('remove')) }));
    r.append(f, c); li.appendChild(r); const note = d.missing ? Q('missing') : !isFile && d.url && !isUrl(d.url) ? Q('badLink') : d.check === 'gone' ? Q('dead') : ''; if (note) li.appendChild(el('p', { class: 'is-bad' }, note)); else if (d.check) li.appendChild(el('p', { class: 'muted' }, Q(d.check === 'unreachable' ? 'noAnswer' : 'fine'))); l.appendChild(li);
  });
  if (docs.length) m.append(l, el('p', { class: 'muted' }, Q('linkTip'))); m.append(...glossary()); m.scrollTop = top; refocus(app, keep);
}
/** Glossaire du cours (F-216) : un terme, sa définition ; l'ordre alphabétique est celui du lecteur, aucun tri à faire ici. */
function glossary(): HTMLElement[] {
  const l = el('ul', { class: 'dc-list' }), add = btn(Q('addTerm'), () => { edit(() => { terms.push({ term: '', text: '' }); }); refocus(app, 'g' + (terms.length - 1)); }, { k: 'addTerm' }), seen = new Set<string>();
  terms.forEach((g, i) => {
    const li = el('li', { class: 'lg-card' }), r = el('div', { class: 'dc-row' }), f = el('div', { class: 'dc-f' }), box = (label: string, x: HTMLElement) => { x.id = `${x.dataset.k}i`; const w = el('div', { class: 'lk-f' }); w.append(el('label', { for: x.id }, label), x); f.appendChild(w); };
    box(Q('term'), text('g' + i, g.term, v => edit(() => { g.term = v; }, 'g' + i, false))); f.querySelector('input')!.addEventListener('change', () => calm(render)); const a = el('textarea', { rows: '2' }); a.dataset.k = 'gd' + i; a.value = g.text; a.disabled = ro; a.addEventListener('input', () => edit(() => { g.text = a.value; }, 'gd' + i, false)); r.append(el('span', { class: 'dc-n', 'aria-hidden': 'true' }, String(i + 1))); box(Q('definition'), a);
    const c = el('div', { class: 'dc-act' }); c.append(btn('✕', () => { edit(() => { terms.splice(i, 1); }); refocus(app, terms.length ? 'g' + Math.min(i, terms.length - 1) : 'addTerm'); }, { label: Q('of', { a: Q('remove'), t: g.term || Q('untitled') }), cls: 'icon' })); r.append(f, c); li.appendChild(r);
    const k = g.term.trim().toLowerCase(); if (k && seen.has(k)) li.appendChild(el('p', { class: 'is-bad' }, Q('termTwice'))); else if (!k !== !g.text.trim()) li.appendChild(el('p', { class: 'muted' }, Q('termHalf'))); seen.add(k); l.appendChild(li);
  });
  return [el('h2', {}, Q('glossary')), el('p', { class: 'muted' }, Q('glossaryHelp')), ...(terms.length ? [l] : []), add];
}
undoRedoKeys(() => steps.undo(), () => steps.redo());
onMessage(m => {
  switch (m.type) {
    case 'init': docs = (m.docs as Doc[]) ?? []; terms = (m.glossary as Term[]) ?? []; ro = !!m.readOnly; setRo(ro); render(); break; case 'said': say(String(m.text), !!m.bad); break;
    case 'files': { const f = (m.files as Omit<Doc, 'id'>[]) ?? []; if (!f.length) break; const old = m.replace ? docs.find(d => d.id === m.replace) : null; edit(() => { if (old) { Object.assign(old, { ref: f[0].ref, name: f[0].name, size: f[0].size }); delete old.missing; } else for (const x of f) docs.push({ id: uid('d'), ...x }); }); break; }
    // comme dans le lecteur, une page qui refuse d'être encadrée s'ouvre très bien dans un onglet
    case 'checked': { const d = docs.find(x => x.id === m.id && x.url === m.url); if (d) { d.check = m.state === 'refused' ? 'ok' : String(m.state); later(); render(); say(Q('checking')); } break; }
    case 'checkedAll': busy = false; if (timer) save(); render(); say(Q('checkedAll')); break;
  }
});
render(); send({ type: 'ready' });
