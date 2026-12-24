// Fenêtre « Ordre de lecture » (F-189) : l'ordre dans lequel un lecteur d'écran annonce les objets de chaque diapositive.
import { el, onMessage, send, undoRedoKeys } from './bridge';
import { btn, refocus, setRo, Steps } from './attach-core';
import { R, type RKey } from './reading-labels';
import { visual, type Spot } from './reading-order';

interface Item extends Spot { name: string; text: string; quiet?: string | null; theme: boolean; noAlt: boolean }
interface Slide { key: string; n: number; title: string; order: string[] | null; items: Item[] }
const app = document.getElementById('app')!; app.className = 'pe qe rd'; let slides: Slide[] = [], cur = 0, ro = false, msg = '', bad = false, ratio = 16 / 9, lang = 'fr', sel = '', pick: string[] | null = null, from = '';
const pics = new Map<string, string | null>(); let sent = new Map<string, string>(), voice: string | null = null;
const S = () => slides[cur], say = (t: string, b = false) => { msg = t; bad = b; const s = app.querySelector<HTMLElement>('.lg-msg'); if (s) { s.textContent = t; s.classList.toggle('is-bad', b); } };
/** Objets lus, dans l'ordre en vigueur. */
const read = (s: Slide) => { const l = s.items.filter(i => !i.quiet); if (!s.order) return l; const at = new Map(s.order.map((id, i) => [id, i])); return [...l].sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9)); };
const ids = (l: Item[]) => l.map(i => i.id), same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const steps = new Steps<{ cur: number; orders: (string[] | null)[] }>(() => ({ cur, orders: slides.map(s => s.order) }), d => { slides.forEach((s, i) => { s.order = d.orders[i] ?? null; }); cur = Math.min(d.cur, slides.length - 1); store(); render(); });
function store() { let n = 0; for (const s of slides) { const j = JSON.stringify(s.order); if (sent.get(s.key) === j) continue; sent.set(s.key, j); send({ type: 'save', slide: s.key, order: s.order }); n++; } if (n) say(R('saved')); }
function put(l: string[] | null) { if (ro) return; const s = S(); if (l && same(l, ids(s.items.filter(i => !i.quiet)))) l = null; if (JSON.stringify(l) === JSON.stringify(s.order)) { render(); return; } steps.mark(); s.order = l; store(); render(); }
function move(id: string, to: number) { const l = ids(read(S())), i = l.indexOf(id); to = Math.max(0, Math.min(l.length - 1, to)); sel = id; if (i < 0 || to === i) return; l.splice(to, 0, ...l.splice(i, 1)); put(l); say(R('moved', { t: label(S().items.find(x => x.id === id)!), i: to + 1, n: l.length })); }
/** Arrivé au bout de la liste, le bouton se désactive : le curseur passe à l'autre. */
const stay = (a: string, b: string, id: string) => { refocus(app, a + id); if ((document.activeElement as HTMLElement | null)?.dataset?.k !== a + id) refocus(app, b + id); };
const label = (i: Item) => i.text || i.name, role = (i: Item) => R(('r_' + i.role) as RKey);
function show(i: number) { hush(); cur = Math.max(0, Math.min(slides.length - 1, i)); sel = ''; pick = null; from = ''; render(); }

function render() {
  const keep = (document.activeElement as HTMLElement | null)?.dataset?.k; if (!app.firstChild) app.append(el('header', { class: 'qe-bar lg-bar' }), el('main', { tabindex: '-1' }), el('aside', { tabindex: '-1' })); const head = app.querySelector('header')!, main = app.querySelector('main')!, side = app.querySelector('aside')!, top = side.scrollTop, s = S();
  const said = el('p', { class: 'lg-msg' + (bad ? ' is-bad' : ''), role: 'status' }, msg); if (!s) { head.replaceChildren(btn(R('refresh'), () => send({ type: 'refresh' }), { free: true }), said); main.replaceChildren(); side.replaceChildren(); return; }
  const at = el('select', { 'aria-label': R('slide') }); at.dataset.k = 'at'; slides.forEach((x, i) => at.add(new Option(`${x.n}. ${x.title || R('untitled')}${x.order ? ' ✎' : ''}`, String(i), false, i === cur))); at.addEventListener('change', () => show(Number(at.value)));
  head.replaceChildren(btn('↶', () => steps.undo(), { k: 'undo', label: R('undo'), off: !steps.past.length, cls: 'icon' }), btn('↷', () => steps.redo(), { k: 'redo', label: R('redo'), off: !steps.future.length, cls: 'icon' }), btn('‹', () => show(cur - 1), { k: 'prev', label: R('prev'), off: !cur, cls: 'icon', free: true }), at, btn('›', () => show(cur + 1), { k: 'next', label: R('next'), off: cur === slides.length - 1, cls: 'icon', free: true }), said, btn(R('refresh'), () => send({ type: 'refresh' }), { k: 'again', free: true }));
  const l = read(s), quiet = s.items.filter(i => i.quiet), rank = new Map(l.map((i, k) => [i.id, k + 1])), chosen = pick;
  // image de la diapositive, objets numérotés
  const fig = el('div', { class: 'rd-fig' }); fig.style.aspectRatio = String(ratio); if (!pics.has(s.key)) { pics.set(s.key, null); send({ type: 'picture', slide: s.key }); } const src = pics.get(s.key); if (src) fig.appendChild(el('img', { src, alt: '', draggable: 'false' }));
  [...l].sort((a, b) => b.w * b.h - a.w * a.h).forEach(i => {   // les petits objets restent au-dessus des grands
    const n = chosen ? chosen.indexOf(i.id) + 1 : rank.get(i.id)!, b = el('button', { type: 'button', class: 'rd-box' + (sel === i.id ? ' is-sel' : '') + (chosen && !n ? ' is-wait' : ''), 'aria-label': `${n || '–'}. ${label(i)}`, title: label(i) }); b.dataset.k = 'b' + i.id; Object.assign(b.style, { left: `${i.x}%`, top: `${i.y}%`, width: `${i.w}%`, height: `${i.h}%` }); b.appendChild(el('span', { class: 'rd-n' }, n ? String(n) : '')); b.addEventListener('click', () => tap(i)); fig.appendChild(b);
  });
  main.replaceChildren(el('h1', {}, R('title')), el('p', { class: 'muted' }, R('help')), fig); const act = el('div', { class: 'dc-act rd-act' });
  if (chosen) act.append(el('p', { class: 'notice', role: 'status' }, R('picking', { i: chosen.length, n: l.length })), btn(R('done'), finish, { k: 'pick', cls: 'primary' }), btn(R('cancel'), () => { pick = null; render(); }, { k: 'pickno' }));
  else act.append(btn(R('pick'), () => { hush(); pick = []; sel = ''; render(); }, { k: 'pick', off: l.length < 2 }), btn(R('visual'), () => put(visual(l)), { k: 'visual', off: l.length < 2 }), btn(R('reset'), () => put(null), { k: 'reset', off: !s.order }), ...(canSpeak() ? [btn(R(voice ? 'hush' : 'listen'), () => (voice ? hush() : listen()), { k: 'listen', free: true, off: !l.length })] : []));
  main.appendChild(act);
  // liste
  const o = el('ol', { class: 'rd-list' }); l.forEach((i, k) => {
    const li = el('li', { class: 'lg-card rd-row' + (sel === i.id ? ' is-sel' : '') }), of = (a: string) => R('of', { a, t: label(i).slice(0, 80) }); li.draggable = !ro && !chosen; li.dataset.id = i.id;
    li.addEventListener('dragstart', e => { from = i.id; e.dataTransfer?.setData('text/plain', i.id); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; }); li.addEventListener('dragover', e => { if (!from) return; e.preventDefault(); li.classList.add('is-over'); }); li.addEventListener('dragleave', () => li.classList.remove('is-over')); li.addEventListener('drop', e => { e.preventDefault(); const f = from; from = ''; if (f) move(f, k); }); li.addEventListener('dragend', () => { from = ''; li.classList.remove('is-over'); });
    li.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('button') && !chosen) { sel = sel === i.id ? '' : i.id; render(); } });
    const t = el('div', { class: 'rd-t' }), info = el('p', { class: 'muted' }, role(i) + (i.theme ? ` · ${R('theme')}` : '')); t.append(el('p', { class: 'rd-say' }, label(i)), info); if (i.noAlt) { const w = el('p', { class: 'rd-warn' }, R('noAlt') + ' '); w.appendChild(btn(R('describe'), () => send({ type: 'describe', slide: s.key }), { k: 'alt' + i.id, label: of(R('describe')) })); t.appendChild(w); }
    const up = btn('↑', () => { move(i.id, k - 1); stay('up', 'dn', i.id); }, { k: 'up' + i.id, label: of(R('up')), cls: 'icon', off: !k || !!chosen }), dn = btn('↓', () => { move(i.id, k + 1); stay('dn', 'up', i.id); }, { k: 'dn' + i.id, label: of(R('down')), cls: 'icon', off: k === l.length - 1 || !!chosen }), a = el('div', { class: 'dc-act' }); a.append(up, dn); li.append(el('span', { class: 'rd-n', 'aria-hidden': 'true' }, String(k + 1)), t, a); o.appendChild(li);
  });
  side.replaceChildren(el('h2', {}, R('list')), el('p', { class: 'muted' }, R(s.order ? 'own' : 'host')), l.length ? o : el('p', { class: 'notice' }, R('nothing')));
  if (quiet.length) { const u = el('ul', { class: 'rd-quiet' }); for (const i of quiet) u.appendChild(el('li', {}, `${i.name} · ${R(i.quiet === 'decorative' ? 'q_decorative' : 'q_empty')}`)); side.append(el('h2', {}, R('quiet', { n: quiet.length })), el('p', { class: 'muted' }, R('quietHelp')), u); }
  side.scrollTop = top; refocus(app, keep); if (sel) side.querySelector('.is-sel')?.scrollIntoView({ block: 'nearest' });
}
function tap(i: Item) { if (!pick) { sel = sel === i.id ? '' : i.id; render(); return; } const k = pick.indexOf(i.id); if (k >= 0) pick.splice(k, 1); else pick.push(i.id); if (pick.length === read(S()).length) finish(); else render(); }
/** Les objets non cliqués suivent, dans leur ordre d'avant. */
function finish() { const p = pick; pick = null; if (!p?.length) { render(); return; } put([...p, ...ids(read(S())).filter(x => !p.includes(x))]); }

// ------------------------------------------------------------------ écoute avec la voix de l'ordinateur
const canSpeak = () => 'speechSynthesis' in window && speechSynthesis.getVoices().length > 0;
function hush() { if (voice === null) return; voice = null; speechSynthesis.cancel(); render(); }
function listen() {
  const l = read(S()); speechSynthesis.cancel(); voice = S().key; const mine = voice, next = (k: number) => { if (voice !== mine) return; if (k >= l.length) { voice = null; sel = ''; render(); return; } sel = l[k].id; render(); const u = new SpeechSynthesisUtterance(`${label(l[k])}`); u.lang = lang; const v = speechSynthesis.getVoices().find(x => x.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()) && x.localService); if (v) u.voice = v; u.onend = () => next(k + 1); u.onerror = () => next(l.length); speechSynthesis.speak(u); }; next(0);
}
if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', () => { if (slides.length && voice === null) render(); });

undoRedoKeys(() => { if (!ro) steps.undo(); }, () => { if (!ro) steps.redo(); });
document.addEventListener('keydown', e => {   // Alt + flèche : déplace l'objet choisi
  if (e.key === 'Escape' && pick) { pick = null; render(); return; } if (!e.altKey || e.ctrlKey || !['ArrowUp', 'ArrowDown'].includes(e.key) || pick || !slides.length) return; const id = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.rd-row')?.dataset.id ?? sel; if (!id) return; e.preventDefault(); move(id, ids(read(S())).indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1));
});
onMessage(m => {
  switch (m.type) {
    case 'loading': hush(); say(R('loading')); break; case 'failed': say(R('failed'), true); render(); break;
    case 'init': { const was = S()?.key ?? m.active; slides = m.slides as Slide[]; ro = !!m.readOnly; setRo(ro); ratio = Number(m.ratio) || ratio; lang = String(m.lang ?? lang); sent = new Map(slides.map(s => [s.key, JSON.stringify(s.order)])); pics.clear(); steps.past.length = steps.future.length = 0; pick = null; cur = Math.max(0, slides.findIndex(s => s.key === was)); msg = ''; bad = false; render(); break; }
    case 'slide': { const i = slides.findIndex(s => s.key === m.slide); if (i >= 0 && i !== cur) show(i); break; }
    case 'picture': pics.set(String(m.slide), (m.src as string | null) ?? null); if (S()?.key === m.slide) { if (m.src) { const f = app.querySelector('.rd-fig'); f?.querySelector('img')?.remove(); f?.prepend(el('img', { src: String(m.src), alt: '', draggable: 'false' })); } else say(R('noPic')); } break;
  }
});
render(); say(R('loading')); send({ type: 'ready' });
