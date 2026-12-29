// Éditeur « Parcours » : les diapositives sont des blocs que l'on déplace et relie ; des blocs de choix, de condition ou de message s'intercalent.
import type { LVar, Op, Value, VarType } from '@loriot/player';
import { ports, troubles, type NodeKind, type SNode, type ScenarioFile, type SLink, type Trouble } from '../../player/src/scenario';
import { Thumbs } from '../../player/src/thumbs';
import { el, onMessage, send, undoRedoKeys } from './bridge';
import { G, type GKey } from './logic-labels';
import { S, type SKey } from './scenario-labels';
import { ICONS } from './scenario-icons';
import { arrange, blank, draft, heal, put, remove, splice, uid, type SlideInfo } from './scenario-graph';

interface Player { root: HTMLElement; course: { slides: { key: string; title: string }[]; slideSize: { cx: number; cy: number } }; engine: { still(k: string): Promise<HTMLElement> }; path: { taken: SLink[] } | null; onPath: ((s: string) => void) | null; onLogic: (() => void) | null; logic: { values: Map<string, Value>; show(v: Value): string } | null; pause(): void; rehearse(f: ScenarioFile, v: LVar[]): Promise<void> }
const app = document.getElementById('app')!, W = 200, NS = 'http://www.w3.org/2000/svg'; app.className = 'sc qe';
let f: ScenarioFile = { on: false, nodes: [], links: [] }, vars: LVar[] = [], slides: SlideInfo[] = [], jumps: [string, string][] = [], only = false, ro = false, host = true, ready = false;
let sel = new Set<string>(), link: SLink | null = null, view = { x: 60, y: 80, k: 0.8 }, msg = '', bad = false, trying = false, here = '', drawn = false;
let frame: HTMLIFrameElement | null = null, p: Player | null = null, thumbs: Thumbs | null = null;
type Wait = { x: number; y: number; on?: SLink; from?: [string, string] }; let waiting: Wait | null = null;
const past: string[] = [], future: string[] = []; let lastKey = '', lastAt = 0, timer = 0;
const JUDGED = ['quiz', 'dialogue'], ACTS = ['quiz', 'activity', 'dialogue', 'book'] as const;

// ------------------------------------------------------------------ données
const info = (k: string) => slides.find(s => s.key === k), judged = (k: string) => JUDGED.includes(info(k)?.content?.kind ?? ''), node = (id: string) => f.nodes.find(n => n.id === id), no = (k: string) => slides.findIndex(s => s.key === k) + 1;
const cut = (t: string, n = 60) => { const x = t.replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x; };
function name(n: SNode): string {
  if (n.kind === 'slide') return S('nodeSlide', { n: no(n.slide) || '?', t: info(n.slide)?.title || (info(n.slide) ? '…' : S('gone')) }); const k = S(('k_' + n.kind) as SKey);
  const t = n.kind === 'ask' || n.kind === 'message' || n.kind === 'end' || n.kind === 'note' ? n.text : ''; return t.trim() ? `${k} : ${cut(t, 40)}` : k;
}
const portName = (n: SNode, q: string) => { if (n.kind === 'ask') { const i = n.options.findIndex(o => o.id === q); return n.options[i]?.label.trim() || S('fOption', { n: i + 1 }); } return n.kind === 'random' ? S('p_n', { n: q }) : S(('p_' + q) as SKey); };
const target = (n: SNode, q: string) => f.links.find(l => l.from === n.id && l.port === q)?.to ?? '';
const say = (t: string, b = false) => { msg = t; bad = b; const s = app.querySelector<HTMLElement>('.sc-msg'); if (s) { s.textContent = t; s.classList.toggle('is-bad', b); } };

const state = () => JSON.stringify({ f, vars });
function edit(fn: () => void, key = '', redraw = true) {
  if (ro) return; const now = Date.now(); if (!key || key !== lastKey || now - lastAt > 1500) { past.push(state()); if (past.length > 200) past.shift(); } lastKey = key; lastAt = now; future.length = 0; const was = f.on; fn(); if (!drawn && !was) f.on = true; drawn = true; changed(redraw); if (!was && f.on && key !== 'on') say(S('turned'));
}
function changed(redraw: boolean) { window.clearTimeout(timer); if (redraw) { store(); render(); } else { timer = window.setTimeout(store, 350); issues(); } }
function store() { window.clearTimeout(timer); timer = 0; send({ type: 'save', scenario: f, vars }); say(S('saved')); }
window.addEventListener('blur', () => { if (timer) store(); });
function step(from: string[], to: string[]) { if (!from.length || ro) return; to.push(state()); const s = JSON.parse(from.pop()!) as { f: ScenarioFile; vars: LVar[] }; f = s.f; vars = s.vars; lastKey = ''; link = null; sel = new Set([...sel].filter(node)); changed(true); }

// ------------------------------------------------------------------ fabriques
const btn = (t: string, fn: () => void, o: { k?: string; label?: string; cls?: string; off?: boolean; free?: boolean } = {}) => { const b = el('button', { type: 'button', ...(o.cls ? { class: o.cls } : {}), ...(o.label ? { 'aria-label': o.label, title: o.label } : {}) }, t); b.dataset.k = o.k ?? t; b.disabled = !!o.off || (ro && !o.free); b.addEventListener('click', fn); return b; };
function icon(k: string) { const s = document.createElementNS(NS, 'svg'), d = document.createElementNS(NS, 'path'); s.setAttribute('viewBox', '0 0 256 256'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'sc-ico'); d.setAttribute('d', ICONS[k]); s.appendChild(d); return s; }
function choose(k: string, label: string, v: string, os: [string, string][], set: (v: string) => void) { const s = el('select', { 'aria-label': label }); s.dataset.k = k; if (!os.some(o => o[0] === v)) s.appendChild(el('option', { value: v }, G('choose'))); for (const [x, t] of os) s.appendChild(el('option', { value: x }, t)); s.value = v; s.disabled = ro; s.addEventListener('change', () => edit(() => set(s.value))); return s; }
function line(k: string, label: string, v: string, set: (v: string) => void, rows = 0, num = false) { const i = rows ? el('textarea', { rows: String(rows), 'aria-label': label }) : el('input', { type: 'text', 'aria-label': label, ...(num ? { class: 'num', inputmode: 'decimal' } : {}) }); i.value = v; i.dataset.k = k; i.disabled = ro; i.addEventListener('input', () => edit(() => { set(i.value); repaint(); }, k, false)); return i; }
const row = (...e: (Node | string)[]) => { const d = el('div', { class: 'lg-row' }); d.append(...e); return d; };
const zero = (t: VarType): Value => (t === 'number' ? 0 : t === 'bool' ? true : ''), number = (x: string): Value => (x.trim() !== '' && Number.isFinite(Number(x.replace(',', '.'))) ? Number(x.replace(',', '.')) : x);
const yesNo = (k: string, v: Value | undefined, set: (v: Value) => void) => choose(k, G('cVal'), v === false ? '0' : '1', [['1', G('yes')], ['0', G('no')]], x => set(x === '1'));

// ------------------------------------------------------------------ page
let canvas: HTMLElement, world: HTMLElement, wires: SVGSVGElement, side: HTMLElement;
function build() {
  app.replaceChildren(el('header', { class: 'qe-bar sc-bar' })); const pal = el('nav', { class: 'sc-pal', 'aria-label': S('blocks') }); canvas = el('main', { class: 'sc-canvas', 'aria-label': S('canvas') }); world = el('div', { class: 'sc-world' }); wires = document.createElementNS(NS, 'svg'); wires.setAttribute('class', 'sc-wires'); wires.setAttribute('aria-hidden', 'true');
  const defs = document.createElementNS(NS, 'defs'); for (const c of ['a', 'b']) { const m = document.createElementNS(NS, 'marker'); for (const [k, v] of Object.entries({ id: 'sc-m' + c, viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '8', markerHeight: '8', orient: 'auto', markerUnits: 'userSpaceOnUse' })) m.setAttribute(k, v); const d = document.createElementNS(NS, 'path'); d.setAttribute('d', 'M0 0 8 4 0 8z'); d.setAttribute('class', 'sc-m' + c); m.appendChild(d); defs.appendChild(m); }
  wires.append(defs); world.append(wires); side = el('aside', { class: 'sc-side', 'aria-label': S('check'), tabindex: '-1' }); const zoom = el('div', { class: 'sc-zoom', role: 'group' }); canvas.append(world, zoom); app.append(pal, canvas, side, el('div', { class: 'sc-try', hidden: '' }));
  zoom.append(btn('−', () => scale(view.k / 1.25), { label: S('zoomOut'), cls: 'icon', free: true }), el('output', { class: 'sc-pc' }), btn('+', () => scale(view.k * 1.25), { label: S('zoomIn'), cls: 'icon', free: true }), btn(S('fit'), () => fit(), { free: true }), btn(S('arrange'), () => { edit(() => arrange(f, tall)); fit(); }));
  pointers();
}
function render() {
  const keep = (document.activeElement as HTMLElement | null)?.dataset?.k; bar(); palette(); nodes(); panel(); issues(); apply(); if (keep) Array.from(app.querySelectorAll<HTMLElement>('[data-k]')).find(x => x.dataset.k === keep)?.focus({ preventScroll: true });
}
function check(k: string, t: string, help: string, v: boolean, set: (v: boolean) => void) { const l = el('label', { class: 'sc-on', title: help }), c = el('input', { type: 'checkbox' }); c.checked = v; c.disabled = ro; c.dataset.k = k; c.addEventListener('change', () => set(c.checked)); l.append(c, el('span', {}, t)); return l; }
function bar() {
  app.querySelector('.sc-bar')!.replaceChildren(btn('↶', () => step(past, future), { k: 'undo', label: S('undo'), off: !past.length, cls: 'icon' }), btn('↷', () => step(future, past), { k: 'redo', label: S('redo'), off: !future.length, cls: 'icon' }),
    check('on', S('use'), S('useHelp'), f.on, v => edit(() => { f.on = v; drawn = true; }, 'on')), check('only', S('only'), S('onlyHelp'), only, v => { only = v; send({ type: 'only', on: v }); say(S('saved')); }),
    el('p', { class: 'muted sc-msg' + (bad ? ' is-bad' : ''), role: 'status' }, ro ? S('readOnly') : msg), btn(S('refresh'), () => { stop(); send({ type: 'refresh' }); }, { free: true }), btn(trying ? S('tryStop') : S('try'), () => (trying ? stop() : void play()), { k: 'try', cls: 'primary', free: true, off: !p || !f.nodes.length }));
}

// ---- palette
const BLOCKS: NodeKind[] = ['ask', 'message', 'cond', 'set', 'random', 'end', 'note'];
function palette() {
  const b = app.querySelector<HTMLElement>('.sc-pal')!, top = b.scrollTop, item = (ico: string, t: string, what: string, help = '') => { const x = btn('', () => { if (Date.now() - dropped > 300) drop(what, null); }, { k: 'p' + what, cls: 'sc-item' }); x.append(icon(ico), el('span', {}, t)); if (help) x.title = help; x.addEventListener('pointerdown', e => { if (e.button === 0 && !ro) lift(e, what, x); }); return x; };
  const tray = slides.filter(s => !f.nodes.some(n => n.kind === 'slide' && n.slide === s.key));
  b.replaceChildren(el('h2', {}, S('blocks')), ...BLOCKS.map(k => item(k, S(('k_' + k) as SKey), k, S(('h_' + k) as SKey))), el('h2', {}, S('acts')), ...ACTS.map(k => item(k, S(('k_' + k) as SKey), 'new:' + k)), el('h2', {}, S('slides')), item('add', S('newSlide'), 'new:slide'), ...tray.map(s => item(ACTS.includes(s.content?.kind as 'quiz') ? s.content!.kind : 'slide', `${no(s.key)}. ${s.title || '…'}`, 'slide:' + s.key)), ...(tray.length ? [] : [el('p', { class: 'muted' }, S('noTray'))]), el('p', { class: 'muted' }, S('palHelp'))); b.scrollTop = top;
}

// ---- blocs
const boxes = new Map<string, HTMLElement>(), tall = (n: SNode) => boxes.get(n.id)?.offsetHeight || 90;
function facts(n: SNode): string[] {
  if (n.kind === 'cond') return n.if.map(condText); if (n.kind === 'set') return n.do.map(a => ('v' in a ? `${vars.find(v => v.id === a.v)?.name ?? '?'} ${a.do === 'add' ? '+ ' + a.val : a.do === 'set' ? '= ' + shown(a.val) : '⇄'}` : '')); if (n.kind === 'end') return [...(n.result ? [S(('r_' + n.result) as SKey)] : []), ...(n.text ? [cut(n.text, 90)] : [])]; return n.kind === 'ask' || n.kind === 'message' ? (n.text ? [cut(n.text, 90)] : []) : n.kind === 'note' ? [cut(n.text, 300)] : [];
}
const shown = (v: Value | undefined) => (v === true ? G('yes') : v === false ? G('no') : String(v ?? ''));
function condText(c: { v: string; op: Op; val?: Value }): string {
  const [w, k] = c.v.includes(':') ? [c.v.slice(0, c.v.indexOf(':')), c.v.slice(c.v.indexOf(':') + 1)] : ['', '']; if (w === 'seen' || w === 'quiz') return G(w === 'seen' ? 'seenS' : 'quizS', { n: no(k) || '?' }) + (c.val === false ? ' : ' + G('no') : '');
  const s: Partial<Record<Op, string>> = { eq: '=', ne: '≠', lt: '<', le: '≤', gt: '>', ge: '≥' }; return `${w === 'score' ? S('scoreS', { n: no(k) || '?' }) : vars.find(v => v.id === c.v)?.name ?? '?'} ${s[c.op] ?? G(c.op as GKey)} ${c.op === 'empty' || c.op === 'filled' ? '' : shown(c.val)}`.trim();
}
function nodes() {
  const alive = new Set(f.nodes.map(n => n.id)); for (const [id, b] of boxes) if (!alive.has(id)) { b.remove(); boxes.delete(id); }
  for (const n of f.nodes) {
    let b = boxes.get(n.id); if (!b) { b = el('div', { role: 'button', tabindex: '0' }); b.dataset.id = n.id; b.dataset.k = 'n' + n.id; boxes.set(n.id, b); world.appendChild(b); }
    paint(n, b);
  }
  requestAnimationFrame(links); links();
}
function paint(n: SNode, b: HTMLElement) {
  const c = n.kind === 'slide' ? info(n.slide)?.content?.kind : undefined, out = ports(n, judged); b.className = `sc-n sc-${n.kind}` + (sel.has(n.id) ? ' is-sel' : '') + (here === n.id ? ' is-here' : ''); b.style.left = n.x + 'px'; b.style.top = n.y + 'px';
  const lead = out.map(q => target(n, q)).filter(Boolean).map(t => name(node(t) ?? n)); b.setAttribute('aria-pressed', String(sel.has(n.id)));
  const head = el('div', { class: 'sc-h' }); head.append(icon(n.kind === 'slide' && c && ICONS[c] ? c : n.kind), el('span', {}, n.kind === 'slide' ? `${no(n.slide) || '?'}. ${info(n.slide)?.title || (info(n.slide) ? '…' : S('gone'))}` : S(('k_' + n.kind) as SKey)));
  const kids: HTMLElement[] = []; if (n.kind === 'slide') { const t = el('div', { class: 'sc-t' }); t.append(thumbs && info(n.slide) ? thumbs.box(n.slide, false) : icon('slide')); if (c) t.append(el('span', { class: 'sc-tag' }, S(('k_' + c) as SKey))); kids.push(t); } kids.push(head); for (const x of facts(n)) kids.push(el('p', { class: 'sc-f' }, x));
  if (n.kind !== 'start' && n.kind !== 'note') kids.push(el('span', { class: 'sc-in' })); for (const q of out) { const r = el('div', { class: out.length === 1 && q === 'next' ? 'sc-o1' : 'sc-o' }), d = el('span', { class: 'sc-dot' + (target(n, q) ? ' is-on' : '') }); d.dataset.port = q; if (!(out.length === 1 && q === 'next')) r.append(el('span', {}, portName(n, q))); r.append(d); kids.push(r); }
  if (out.length) kids.push(el('span', { class: 'sc-sr' }, '. ' + (lead.length ? S('leads', { l: lead.join(', ') }) : S('leadsNo'))));
  b.replaceChildren(...kids);
}
/** Pendant la frappe : les blocs suivent sans refaire les champs. */
function repaint() { for (const n of f.nodes) paint(n, boxes.get(n.id)!); links(); }

// ---- liens
const spot = (id: string, q: string): [number, number] | null => { const n = node(id), b = boxes.get(id), d = b?.querySelector<HTMLElement>(`[data-port="${CSS.escape(q)}"]`); if (!n || !b || !d) return null; let y = 0; for (let e: HTMLElement | null = d; e && e !== b; e = e.offsetParent as HTMLElement | null) y += e.offsetTop; return [n.x + W, n.y + y]; };
const inlet = (id: string): [number, number] => { const n = node(id)!; return [n.x, n.y + 24]; };
function curve([a, b]: [number, number], [c, d]: [number, number]): string { const far = c < a - 10, k = far ? Math.min(220, 90 + (a - c) / 6) : Math.max(40, (c - a) / 2); if (!far) return `M${a} ${b}C${a + k} ${b} ${c - k} ${d} ${c - 2} ${d}`; const m = Math.abs(d - b) < 160 ? Math.max(b, d) + 190 : (b + d) / 2, h = (a + c) / 2; return `M${a} ${b}C${a + k} ${b} ${a + k} ${m} ${h} ${m}S${c - k} ${d} ${c - 2} ${d}`; }
const same = (a: SLink | null, b: SLink) => !!a && a.from === b.from && a.port === b.port;
function links() {
  wires.querySelectorAll('.sc-l').forEach(x => x.remove()); const taken = trying ? p?.path?.taken ?? [] : [];
  for (const [i, l] of f.links.entries()) {
    const a = spot(l.from, l.port); if (!a || !node(l.to)) continue; const g = document.createElementNS(NS, 'g'), hot = same(link, l) || taken.some(x => same(x, l)); g.setAttribute('class', 'sc-l' + (same(link, l) ? ' is-sel' : '') + (hot ? ' is-hot' : '') + (l.port === 'fail' || l.port === 'no' ? ' is-no' : '')); g.dataset.l = String(i); const d = curve(a, inlet(l.to));
    for (const c of ['sc-hit', 'sc-line']) { const q = document.createElementNS(NS, 'path'); q.setAttribute('d', d); q.setAttribute('class', c); if (c === 'sc-line') q.setAttribute('marker-end', `url(#sc-m${hot ? 'b' : 'a'})`); g.appendChild(q); } wires.appendChild(g);
  }
  for (const [a, b] of jumps) { const x = f.nodes.find(n => n.kind === 'slide' && n.slide === a), y = f.nodes.find(n => n.kind === 'slide' && n.slide === b); if (!x || !y || x === y) continue; const q = document.createElementNS(NS, 'path'); q.setAttribute('d', curve([x.x + W, x.y + 60], [y.x, y.y + 60])); q.setAttribute('class', 'sc-l sc-jump'); wires.appendChild(q); }
  tools();
}
/** Petit bouton au milieu du lien choisi : insérer, supprimer. */
function tools() {
  world.querySelector('.sc-tools')?.remove(); if (!link || ro) return; const i = f.links.findIndex(l => same(link, l)), q = wires.querySelector<SVGPathElement>(`[data-l="${i}"] .sc-line`); if (!q) return; const m = q.getPointAtLength(q.getTotalLength() / 2), l = f.links[i], b = el('div', { class: 'sc-tools' }); b.style.left = m.x + 'px'; b.style.top = m.y + 'px';
  b.append(btn('+', () => { const r = b.getBoundingClientRect(); menu(r.left, r.bottom + 4, w => drop(w, { x: m.x - W / 2, y: m.y - 40, on: l })); }, { k: 'lins', label: S('insert'), cls: 'icon' }), btn('✕', () => { link = null; edit(() => { f.links = f.links.filter(x => !same(l, x)); }); }, { k: 'ldel', label: S('delLink'), cls: 'icon' })); world.appendChild(b);
}

// ---- vue
function apply() { world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`; canvas.style.backgroundPosition = `${view.x}px ${view.y}px`; canvas.style.backgroundSize = `${20 * view.k * (view.k < 0.5 ? 2 : 1)}px ${20 * view.k * (view.k < 0.5 ? 2 : 1)}px`; canvas.querySelector('.sc-pc')!.textContent = S('zoom', { n: Math.round(view.k * 100) }); }
function scale(k: number, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) { k = Math.max(0.15, Math.min(2, k)); view.x = cx - ((cx - view.x) * k) / view.k; view.y = cy - ((cy - view.y) * k) / view.k; view.k = k; apply(); }
function fit(min = 0.15) {
  if (!f.nodes.length) return; const x0 = Math.min(...f.nodes.map(n => n.x)), y0 = Math.min(...f.nodes.map(n => n.y)), x1 = Math.max(...f.nodes.map(n => n.x)) + W, y1 = Math.max(...f.nodes.map(n => n.y + tall(n))), w = canvas.clientWidth, h = canvas.clientHeight; view.k = Math.max(min, 0.15, Math.min(1, (w - 80) / (x1 - x0), (h - 110) / (y1 - y0)));
  view.x = (x1 - x0) * view.k > w - 80 ? 40 - x0 * view.k : (w - (x1 - x0) * view.k) / 2 - x0 * view.k; view.y = (y1 - y0) * view.k > h - 80 ? 40 - y0 * view.k : (h - (y1 - y0) * view.k) / 2 - y0 * view.k; apply();
}
/** Déplace la vue juste assez pour que le bloc soit entier. */
function reveal(n: SNode) { const push = (a: number, len: number, max: number, end: number) => (a < 20 ? 20 - a : a + len > max - end ? Math.max(20 - a, max - end - a - len) : 0), dx = push(n.x * view.k + view.x, (W + 20) * view.k, canvas.clientWidth, 20), dy = push(n.y * view.k + view.y, tall(n) * view.k, canvas.clientHeight, 70); if (dx || dy) { view.x += dx; view.y += dy; apply(); } }
const at = (e: { clientX: number; clientY: number }) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k }; };
function pick(ids: string[], l: SLink | null = null) { sel = new Set(ids); link = l; for (const n of f.nodes) { const b = boxes.get(n.id)!; b.classList.toggle('is-sel', sel.has(n.id)); b.setAttribute('aria-pressed', String(sel.has(n.id))); } links(); panel(); }

// ------------------------------------------------------------------ poser un bloc
let dropped = 0;
function lift(e: PointerEvent, what: string, from: HTMLElement) {
  const x0 = e.clientX, y0 = e.clientY; let ghost: HTMLElement | null = null; const move = (m: PointerEvent) => { if (!ghost && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return; if (!ghost) { ghost = from.cloneNode(true) as HTMLElement; ghost.classList.add('sc-ghost'); ghost.removeAttribute('data-k'); app.appendChild(ghost); } ghost.style.left = m.clientX - 20 + 'px'; ghost.style.top = m.clientY - 16 + 'px'; aim(wire(m)); };
  const off = (u: PointerEvent) => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', off); window.removeEventListener('pointercancel', off); if (!ghost) return; ghost.remove(); dropped = Date.now(); const l = wire(u); aim(null); const r = canvas.getBoundingClientRect(); if (u.type === 'pointerup' && u.clientX > r.left && u.clientX < r.right && u.clientY > r.top && u.clientY < r.bottom) { const q = at(u); drop(what, { x: q.x - 30, y: q.y - 20, ...(l ? { on: l } : {}) }); } };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', off); window.addEventListener('pointercancel', off); e.preventDefault(); from.focus();
}
const wire = (e: { clientX: number; clientY: number }) => { const g = document.elementsFromPoint(e.clientX, e.clientY).map(x => x.closest<SVGGElement>('.sc-l[data-l]')).find(Boolean); return g ? f.links[Number(g.dataset.l)] : null; };
function aim(l: SLink | null) { wires.querySelectorAll('.is-aim').forEach(x => x.classList.remove('is-aim')); if (l) wires.querySelector(`[data-l="${f.links.indexOf(l)}"]`)?.classList.add('is-aim'); }
/** `what` : sorte de bloc, « slide:<clé> » ou « new:<contenu> » (créé dans PowerPoint). Sans endroit : à la suite du bloc choisi. */
function drop(what: string, w: Wait | null) {
  if (ro) return; if (!w) { const n = sel.size === 1 ? node([...sel][0]) : undefined, q = n && ports(n, judged).find(x => !target(n, x)); if (n) { w = { x: n.x + 280, y: n.y, ...(q && what !== 'note' ? { from: [n.id, q] as [string, string] } : {}) }; while (f.nodes.some(m => Math.abs(m.x - w!.x) < W && Math.abs(m.y - w!.y) < 120)) w.y += 130; } else w = { x: (canvas.clientWidth / 2 - view.x) / view.k - W / 2, y: (canvas.clientHeight / 2 - view.y) / view.k - 50 }; }
  if (what.startsWith('new:')) { if (!host) { say(S('noHost'), true); return; } waiting = w; const k = what.slice(4), near = w.on?.from ?? w.from?.[0] ?? [...sel][0], n = near ? node(near) : undefined, after = n?.kind === 'slide' && info(n.slide) ? n.slide : slides[slides.length - 1]?.key ?? ''; send({ type: 'create', kind: k, after }); say(S(k === 'slide' ? 'creating' : 'opening')); return; }
  const n = blank(what.startsWith('slide:') ? 'slide' : (what as NodeKind), w.x, w.y, what.slice(6)); place(n, w);
}
function place(n: SNode, w: Wait) {
  edit(() => {
    f.nodes.push(n); const q = ports(n, judged)[0] ?? ''; if (n.kind === 'note') return;
    if (w.on) { const l = f.links.find(x => same(w.on!, x)); if (l) { const to = node(l.to), was = node(l.from)!; if (n.x < was.x + STEPX && n.x > was.x - 40 && Math.abs(n.y - was.y) < 160) { n.x = was.x + STEPX; n.y = was.y; } splice(f, l, n, q); if (to && to.x < n.x + STEPX && to.x >= n.x - 60) shove(to, n.x + STEPX - to.x, n); } } else if (w.from) put(f, w.from[0], w.from[1], n.id);
  }); pick([n.id]); reveal(n); boxes.get(n.id)?.focus({ preventScroll: true });
}
const STEPX = 280;
/** Fait de la place : tout ce qui suit glisse vers la droite. */
function shove(from: SNode, dx: number, but: SNode) { const done = new Set([but.id]), q = [from]; while (q.length) { const n = q.pop()!; if (done.has(n.id) || n.x < from.x) continue; done.add(n.id); n.x = Math.round((n.x + dx) / 10) * 10; for (const l of f.links) if (l.from === n.id && node(l.to)) q.push(node(l.to)!); } }
function menu(x: number, y: number, go: (what: string) => void) {
  app.querySelector('.sc-menu')?.remove(); const m = el('div', { class: 'sc-menu', role: 'menu', 'aria-label': S('add') }), back = document.activeElement as HTMLElement | null, shut = () => { m.remove(); window.removeEventListener('pointerdown', out, true); }, out = (e: Event) => { if (!m.contains(e.target as Node)) shut(); }, add = (ico: string, t: string, w: string) => { const b = el('button', { type: 'button', role: 'menuitem' }); b.append(icon(ico), el('span', {}, t)); b.addEventListener('click', () => { shut(); go(w); }); m.append(b); };
  for (const k of BLOCKS) if (k !== 'note') add(k, S(('k_' + k) as SKey), k); for (const k of ACTS) add(k, S(('k_' + k) as SKey), 'new:' + k); add('add', S('newSlide'), 'new:slide'); for (const s of slides) if (!f.nodes.some(n => n.kind === 'slide' && n.slide === s.key)) add('slide', `${no(s.key)}. ${s.title || '…'}`, 'slide:' + s.key);
  m.addEventListener('keydown', e => { const l = Array.from(m.querySelectorAll('button')), i = l.indexOf(document.activeElement as HTMLButtonElement); if (e.key === 'Escape') { shut(); back?.focus(); } else if (e.key === 'ArrowDown') l[(i + 1) % l.length].focus(); else if (e.key === 'ArrowUp') l[(i + l.length - 1) % l.length].focus(); else return; e.preventDefault(); e.stopPropagation(); });
  app.appendChild(m); m.style.left = Math.max(4, Math.min(x, window.innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = Math.max(4, Math.min(y, window.innerHeight - m.offsetHeight - 8)) + 'px'; m.querySelector('button')!.focus(); window.addEventListener('pointerdown', out, true);
}

// ------------------------------------------------------------------ souris, doigt, clavier
function pointers() {
  let pan = false; const track = (e: PointerEvent, move: (m: PointerEvent) => void, up: (u: PointerEvent, moved: boolean) => void) => { const x = e.clientX, y = e.clientY; let far = false; const mv = (m: PointerEvent) => { if (!far && Math.hypot(m.clientX - x, m.clientY - y) < 4) return; far = true; move(m); }, end = (u: PointerEvent) => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); up(u, far); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); };
  canvas.addEventListener('pointerdown', e => {
    const t = e.target as Element; if (t.closest('.sc-zoom, .sc-tools') || (e.button !== 0 && e.button !== 1)) return; const dot = t.closest<HTMLElement>('.sc-dot'), box = t.closest<HTMLElement>('.sc-n'), wireEl = t.closest<SVGGElement>('.sc-l[data-l]');
    if (dot && box && !ro && e.button === 0) { e.preventDefault(); draw(e, box.dataset.id!, dot.dataset.port!); return; }
    if (box && e.button === 0) {
      const id = box.dataset.id!, extra = e.shiftKey || e.ctrlKey; if (extra) { const s = new Set(sel); if (s.has(id)) s.delete(id); else s.add(id); pick([...s]); } else if (!sel.has(id)) pick([id]); if (ro) return; const start = new Map([...sel].map(i => [i, { x: node(i)!.x, y: node(i)!.y }])), was = state();
      track(e, m => { const dx = (m.clientX - e.clientX) / view.k, dy = (m.clientY - e.clientY) / view.k; for (const [i, s] of start) { const n = node(i)!; n.x = Math.round((s.x + dx) / 10) * 10; n.y = Math.round((s.y + dy) / 10) * 10; const b = boxes.get(i)!; b.style.left = n.x + 'px'; b.style.top = n.y + 'px'; } links(); if (sel.size === 1 && !f.links.some(l => l.from === id || l.to === id) && node(id)!.kind !== 'note') aim(under(m, id)); },
        (u, moved) => { const l = moved && sel.size === 1 && !f.links.some(x => x.from === id || x.to === id) && node(id)!.kind !== 'note' ? under(u, id) : null; aim(null); if (!moved) { if (!extra && sel.size > 1) pick([id]); return; } past.push(was); future.length = 0; lastKey = ''; const n = node(id)!; if (l) splice(f, l, n, ports(n, judged)[0] ?? ''); if (l && !f.on) f.on = true; drawn = true; changed(true); }); return;
    }
    if (wireEl) { pick([], f.links[Number(wireEl.dataset.l)]); return; }
    if (e.shiftKey) { const a = at(e), r = el('div', { class: 'sc-lasso' }); world.appendChild(r); track(e, m => { const b = at(m); Object.assign(r.style, { left: Math.min(a.x, b.x) + 'px', top: Math.min(a.y, b.y) + 'px', width: Math.abs(a.x - b.x) + 'px', height: Math.abs(a.y - b.y) + 'px' }); }, u => { r.remove(); const b = at(u); pick(f.nodes.filter(n => n.x < Math.max(a.x, b.x) && n.x + W > Math.min(a.x, b.x) && n.y < Math.max(a.y, b.y) && n.y + tall(n) > Math.min(a.y, b.y)).map(n => n.id)); }); return; }
    const v = { ...view }; pan = true; canvas.classList.add('is-pan'); e.preventDefault(); track(e, m => { view.x = v.x + m.clientX - e.clientX; view.y = v.y + m.clientY - e.clientY; apply(); }, (_, moved) => { pan = false; canvas.classList.remove('is-pan'); if (!moved) pick([]); });
  });
  canvas.addEventListener('dblclick', e => { const id = (e.target as Element).closest<HTMLElement>('.sc-n')?.dataset.id, n = id ? node(id) : undefined; if (n?.kind === 'slide' && info(n.slide)) openSlide(n.slide); else if (n) side.querySelector<HTMLElement>('textarea, input, select')?.focus(); });
  canvas.addEventListener('wheel', e => { if (pan) return; e.preventDefault(); const r = canvas.getBoundingClientRect(); if (e.ctrlKey) scale(view.k * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 250), e.clientX - r.left, e.clientY - r.top); else { view.x -= e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX; if (!e.shiftKey) view.y -= e.deltaY; apply(); } }, { passive: false });
  canvas.addEventListener('focusin', e => { const id = (e.target as HTMLElement).dataset?.id; if (id && (e.target as HTMLElement).matches(':focus-visible')) reveal(node(id)!); });
  canvas.addEventListener('scroll', () => { canvas.scrollTop = 0; canvas.scrollLeft = 0; });
  canvas.addEventListener('keydown', e => {
    const id = (e.target as HTMLElement).dataset?.id, d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]; if (!id) { if (e.key === 'Delete' && link) { const l = link; link = null; edit(() => { f.links = f.links.filter(x => !same(l, x)); }); } return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick([id]); if (e.key === 'Enter') (side.querySelector<HTMLElement>('textarea, input, select') ?? side).focus(); return; }
    if (d) { e.preventDefault(); if (!sel.has(id)) pick([id]); edit(() => { for (const i of sel) { const n = node(i)!; n.x += d[0] * (e.shiftKey ? 100 : 20); n.y += d[1] * (e.shiftKey ? 100 : 20); } }, 'mv'); reveal(node(id)!); }
  });
  document.addEventListener('keydown', e => {
    if ((e.target as Element).closest('input, textarea, select, .sc-menu')) return; if (e.key === 'Delete' || e.key === 'Backspace') { if (sel.size) { e.preventDefault(); erase(); } else if (link) { const l = link; link = null; edit(() => { f.links = f.links.filter(x => !same(l, x)); }); } }
    else if (e.key === 'Escape') pick([]); else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); pick(f.nodes.map(n => n.id)); }
  });
}
/** Lien sous un bloc que l'on déplace (le bloc lui-même est ignoré). */
function under(e: PointerEvent, id: string) { const l = wire(e); return l && l.from !== id && l.to !== id ? l : null; }
function erase() { const ids = new Set([...sel].filter(i => node(i)?.kind !== 'start')); if (!ids.size) return; const near = f.links.find(l => ids.has(l.to) && !ids.has(l.from))?.from; edit(() => remove(f, ids)); pick(near ? [near] : []); if (near) boxes.get(near)?.focus({ preventScroll: true }); }
function draw(e: PointerEvent, id: string, port: string) {
  const g = document.createElementNS(NS, 'path'); g.setAttribute('class', 'sc-new'); wires.appendChild(g); const a = spot(id, port)!; let on: HTMLElement | null = null; const over = (m: PointerEvent) => { const b = document.elementsFromPoint(m.clientX, m.clientY).map(x => x.closest<HTMLElement>('.sc-n')).find(Boolean) ?? null, n = b && node(b.dataset.id!); return n && n.id !== id && n.kind !== 'start' && n.kind !== 'note' ? b : null; };
  const move = (m: PointerEvent) => { const q = at(m); g.setAttribute('d', curve(a, [q.x, q.y])); const b = over(m); if (b !== on) { on?.classList.remove('is-aim'); b?.classList.add('is-aim'); on = b; } };
  const up = (u: PointerEvent) => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); g.remove(); on?.classList.remove('is-aim'); if (u.type !== 'pointerup') return; const b = over(u); if (b) { edit(() => put(f, id, port, b.dataset.id!)); return; } const q = at(u); if (Math.hypot(q.x - a[0], q.y - a[1]) > 40 && document.elementFromPoint(u.clientX, u.clientY)?.closest('.sc-canvas')) menu(u.clientX, u.clientY, w => drop(w, { x: q.x, y: q.y - 24, from: [id, port] })); else pick([id]); };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}
const openSlide = (k: string) => send({ type: 'open', slide: k, kind: info(k)?.content?.kind ?? '' });

// ------------------------------------------------------------------ réglages du bloc choisi
function panel() {
  const top = side.scrollTop, n = sel.size === 1 ? node([...sel][0]) : undefined; side.replaceChildren();
  if (sel.size > 1) side.append(el('h2', {}, S('sel', { n: sel.size })), el('p', { class: 'muted' }, S('selHelp')), btn(S('del'), erase, { k: 'del' })); else if (n) one(n); else { side.append(el('h2', {}, S('check')), el('div', { class: 'sc-prob' }), el('h2', {}, S('help')), el('p', { class: 'muted' }, S('keys')), el('p', { class: 'muted' }, S('keys2'))); issues(); }
  side.scrollTop = n ? 0 : top;
}
const field = (t: string, i: HTMLElement) => { const l = el('div', { class: 'sc-fd' }); l.append(el('b', {}, t), i); return l; };
function one(n: SNode) {
  const s = n.kind === 'slide' ? info(n.slide) : undefined; side.append(el('h2', {}, n.kind === 'slide' ? name(n) : S(('k_' + n.kind) as SKey))); if (n.kind !== 'slide') side.append(el('p', { class: 'muted' }, S(('h_' + n.kind) as SKey)));
  const tip = () => side.append(el('p', { class: 'muted' }, S('varTip')));
  switch (n.kind) {
    case 'slide': if (s) { const c = s.content?.kind; side.append(btn(c ? S(('edit_' + c) as SKey) : S('toPpt'), () => openSlide(n.slide), { k: 'open', free: true, off: !host && !c })); if (!c) { const r = el('div', { class: 'sc-fd' }); r.append(el('b', {}, S('putOn'))); const l = row(); for (const k of ACTS) l.append(btn(S(('k_' + k) as SKey), () => send({ type: 'open', slide: n.slide, kind: k }), { k: 'on' + k })); r.append(l); side.append(r); } } break;
    case 'ask': { side.append(field(S('fQuestion'), line(n.id + 't', S('fQuestion'), n.text, v => { n.text = v; }, 2))); const b = el('div', { class: 'sc-fd' }); b.append(el('b', {}, S('fOptions'))); n.options.forEach((o, i) => b.append(row(line(o.id, S('fOption', { n: i + 1 }), o.label, v => { o.label = v; }), btn('✕', () => edit(() => { n.options.splice(i, 1); f.links = f.links.filter(l => !(l.from === n.id && l.port === o.id)); }), { k: o.id + 'x', label: S('delOption', { n: i + 1 }), cls: 'icon', off: n.options.length < 3 })))); b.append(btn(S('addOption'), () => { const id = uid('o'); edit(() => { n.options.push({ id, label: '' }); }); panel(); side.querySelector<HTMLElement>(`[data-k="${id}"]`)?.focus(); }, { off: n.options.length > 7 })); side.append(b); tip(); break; }
    case 'message': side.append(field(S('fMessage'), line(n.id + 't', S('fMessage'), n.text, v => { n.text = v; }, 4))); tip(); break;
    case 'note': side.append(field(S('fNote'), line(n.id + 't', S('fNote'), n.text, v => { n.text = v; }, 5))); break;
    case 'random': side.append(field(S('fWays'), choose(n.id + 'n', S('fWays'), String(n.n), ['2', '3', '4', '5', '6'].map(x => [x, x]), v => { n.n = Number(v); f.links = f.links.filter(l => l.from !== n.id || Number(l.port) <= n.n); }))); break;
    case 'end': side.append(field(S('fEnd'), line(n.id + 't', S('fEnd'), n.text, v => { n.text = v; }, 3)), field(S('fResult'), choose(n.id + 'r', S('fResult'), n.result, (['', 'pass', 'fail'] as const).map(x => [x, S(('r_' + x) as SKey)]), v => { n.result = v as ''; }))); tip(); break;
    case 'cond': conds(n); break; case 'set': sets(n); break;
  }
  const out = ports(n, judged); if (out.length) { const b = el('div', { class: 'sc-fd' }); b.append(el('b', {}, S('outs'))); const goals: [string, string][] = f.nodes.filter(m => m !== n && m.kind !== 'start' && m.kind !== 'note').map(m => [m.id, name(m)]); for (const q of out) { const c = choose(n.id + '>' + q, `${S('outs')}, ${portName(n, q)}`, target(n, q), [['', q === 'fail' ? S('failStay') : S('nothing')], ...goals], v => put(f, n.id, q, v)); const l = row(c); if (out.length > 1) l.prepend(el('span', { class: 'sc-pn' }, portName(n, q))); b.append(l); } side.append(b); }
  if (n.kind !== 'start') side.append(btn(S(n.kind === 'slide' ? 'takeOut' : 'del'), erase, { k: 'del' }));
}
function conds(n: SNode & { kind: 'cond' }) {
  const b = el('div', { class: 'sc-fd' }); b.append(el('b', {}, S('ifHelp'))); if (n.if.length > 1) b.append(choose(n.id + 'any', S('ifHelp'), n.any ? '1' : '0', [['0', G('all')], ['1', G('any')]], v => { if (v === '1') n.any = true; else delete n.any; }));
  const os: [string, string][] = [...vars.map(v => [v.id, v.name || '…'] as [string, string]), ...slides.filter(s => judged(s.key)).flatMap(s => [['quiz:' + s.key, G('quizS', { n: no(s.key) })], ['score:' + s.key, S('scoreS', { n: no(s.key) })]] as [string, string][]), ...slides.map(s => ['seen:' + s.key, G('seenS', { n: no(s.key) })] as [string, string])];
  n.if.forEach((c, i) => {
    const id = n.id + 'c' + i, w = c.v.split(':')[0], yes = c.v.startsWith('seen:') || c.v.startsWith('quiz:'), t: VarType = w === 'score' ? 'number' : vars.find(v => v.id === c.v)?.type ?? 'text', set = (v: string) => { c.v = v; const y = /^(seen|quiz):/.test(v), k = v.startsWith('score:') ? 'number' : vars.find(x => x.id === v)?.type ?? 'text'; c.op = v.startsWith('score:') ? 'ge' : 'eq'; c.val = y ? true : v.startsWith('score:') ? 80 : zero(k); };
    const r = row(choose(id + 'v', G('cVar'), c.v, os, set)); if (!yes && t !== 'bool') r.append(choose(id + 'o', G('cOp'), c.op, (t === 'number' ? ['eq', 'ne', 'lt', 'le', 'gt', 'ge'] : ['eq', 'ne', 'has', 'empty', 'filled']).map(o => [o, G(o as GKey)]), v => { c.op = v as Op; })); if (yes || t === 'bool') r.append(yesNo(id + 'y', c.val, v => { c.val = v; c.op = 'eq'; })); else if (c.op !== 'empty' && c.op !== 'filled') r.append(line(id + 'x', G('cVal'), String(c.val ?? ''), v => { c.val = t === 'number' ? number(v) : v; }, 0, t === 'number'));
    r.append(btn('✕', () => edit(() => { n.if.splice(i, 1); }), { k: id + 'd', label: S('delIf', { n: i + 1 }), cls: 'icon' })); b.append(r);
  });
  b.append(btn(S('addIf'), () => edit(() => { const v = os[0]?.[0] ?? '', y = /^(seen|quiz):/.test(v); n.if.push({ v, op: 'eq', val: y ? true : zero(vars[0]?.type ?? 'number') }); }), { off: !os.length })); side.append(b); newVar();
}
function sets(n: SNode & { kind: 'set' }) {
  const b = el('div', { class: 'sc-fd' }), os = vars.map(v => [v.id, v.name || '…'] as [string, string]); if (!vars.length) b.append(el('p', {}, S('noVar')));
  n.do.forEach((a, i) => { if (!('v' in a)) return; const id = n.id + 'd' + i, t = vars.find(v => v.id === a.v)?.type ?? 'number', ops: [string, string][] = t === 'bool' ? [['set', G('aSet')], ['toggle', G('aToggle')]] : [['add', G('aAdd')], ['set', G('aSet')]], put2 = (d: string, v: string) => { const k = vars.find(x => x.id === v)?.type ?? 'number'; n.do[i] = d === 'toggle' && k === 'bool' ? { do: 'toggle', v } : d === 'add' && k !== 'bool' ? { do: 'add', v, val: k === 'number' ? 1 : '' } : { do: 'set', v, val: zero(k) }; };
    const r = row(choose(id + 'o', S('op'), a.do, ops, v => put2(v, a.v)), choose(id + 'v', G('cVar'), a.v, os, v => put2(a.do, v))); if (a.do !== 'toggle') r.append(t === 'bool' ? yesNo(id + 'y', a.val, v => { a.val = v; }) : line(id + 'x', G('cVal'), String(a.val), v => { a.val = t === 'number' ? number(v) : v; }, 0, t === 'number')); r.append(btn('✕', () => edit(() => { n.do.splice(i, 1); }), { k: id + 'd', label: S('delDo', { n: i + 1 }), cls: 'icon' })); b.append(r); });
  b.append(btn(S('addDo'), () => edit(() => { const v = vars[0]; n.do.push(v.type === 'number' ? { do: 'add', v: v.id, val: 1 } : { do: 'set', v: v.id, val: zero(v.type) }); }), { off: !vars.length })); side.append(b); newVar(n);
}
function newVar(n?: SNode & { kind: 'set' }) {
  const d = el('details', { class: 'sc-fd' }); d.append(el('summary', {}, S('newVar'))); const i = el('input', { type: 'text', 'aria-label': S('varName'), placeholder: S('varName'), maxlength: '40' }), t = el('select', { 'aria-label': S('varKind') }); for (const [v, x] of [['number', S('numVar')], ['text', S('textVar')], ['bool', S('boolVar')]]) t.appendChild(el('option', { value: v }, x)); if (n && !vars.length) d.open = true;
  const go = () => { const x = i.value.trim(); if (!x || vars.some(v => v.name.trim().toLowerCase() === x.toLowerCase())) { i.setAttribute('aria-invalid', 'true'); i.focus(); return; } const k = t.value as VarType, id = uid('v'); edit(() => { vars.push({ id, name: x, type: k, init: k === 'bool' ? false : zero(k) }); n?.do.push(k === 'number' ? { do: 'add', v: id, val: 1 } : { do: 'set', v: id, val: zero(k) }); }); };
  i.disabled = t.disabled = ro; i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); d.append(row(i, t, btn(S('create'), go))); side.append(d);
}

// ---- à revoir
const list = () => (slides.length ? troubles(f, slides.map(s => s.key), judged, vars, jumps) : []);
function trouble(t: Trouble) { const n = 'node' in t ? node(t.node) : undefined; return S(('t_' + t.code) as SKey, { b: n ? name(n) : '', p: t.code === 'open' && n ? portName(n, t.port) : '' }); }
function issues() {
  const l = list(), ids = new Set(l.flatMap(t => ('node' in t ? [t.node] : []))); for (const [id, b] of boxes) b.classList.toggle('is-bad', ids.has(id)); const h = side.querySelector('.sc-prob'); if (!h) return; if (!l.length) { h.replaceChildren(el('p', {}, S('ok'))); return; }
  const u = el('ul', { class: 'issues' }); for (const t of l.slice(0, 40)) { const li = el('li', { class: t.code === 'start' || t.code === 'loop' ? 'error' : 'warning' }); if ('node' in t) li.append(btn(trouble(t), () => { pick([t.node]); const n = node(t.node); if (n) { reveal(n); boxes.get(n.id)!.focus({ preventScroll: true }); } }, { cls: 'sc-lk', free: true })); else li.textContent = trouble(t); u.append(li); } h.replaceChildren(u);
}

// ------------------------------------------------------------------ essai et miniatures
const until = (ok: () => boolean) => new Promise<boolean>(r => { const t0 = Date.now(), poll = () => { if (ok()) r(true); else if (Date.now() - t0 > 20000) r(false); else setTimeout(poll, 40); }; poll(); });
async function load() {
  p = null; stop(); const h = app.querySelector<HTMLElement>('.sc-try')!, w = (frame = el('iframe', { title: S('frame'), class: 'sc-frame' })); w.src = `/module/index.html?t=${Date.now()}`; h.replaceChildren(w); const got = () => (w.contentWindow as unknown as { OmegiaPlayer?: Player } | null)?.OmegiaPlayer; if (!(await until(() => got()?.root.dataset.ready === '1')) || frame !== w) return;
  const q = (p = got()!); q.pause(); for (const s of q.course.slides) { const i = info(s.key); if (i && s.title) i.title = s.title; }
  // Miniatures : chaque diapositive dans son ombre, avec les styles du lecteur ; elles ne touchent pas à ceux de la page.
  const css = Array.from(w.contentDocument!.styleSheets).map(x => { try { return Array.from(x.cssRules, r => r.cssText).join('\n'); } catch { return ''; } }).join('\n'), sheet = new CSSStyleSheet(); sheet.replaceSync(css.replace(/@import[^;]+;/g, '')); const wide = q.course.slideSize.cx / 9525, high = q.course.slideSize.cy / 9525; const fonts = new Set<FontFace>();
  thumbs?.dispose(); thumbs = new Thumbs({ width: wide, height: high, still: async k => { const s = await q.engine.still(k); (w.contentDocument!.fonts as unknown as Set<FontFace>).forEach(x => { if (!fonts.has(x)) { fonts.add(x); try { (document.fonts as unknown as Set<FontFace>).add(x); } catch { /* police de la page du lecteur seulement */ } } }); const d = el('div', { class: 'sc-still' }), sh = d.attachShadow({ mode: 'open' }); sh.adoptedStyleSheets = [sheet]; sh.append(document.adoptNode(s)); d.style.width = wide + 'px'; d.style.height = high + 'px'; return d; } }, W - 2, canvas);
  say(''); render();
}
async function play() {
  if (!p) { say(S('notReady')); return; } trying = true; app.classList.add('is-try'); app.querySelector<HTMLElement>('.sc-try')!.hidden = false; bar(); const q = p; q.onPath = k => { const n = k[0] === '#' ? node(k.slice(1)) : f.nodes.find(x => x.kind === 'slide' && x.slide === k); here = n?.id ?? ''; for (const [id, b] of boxes) b.classList.toggle('is-here', id === here); links(); if (n) { reveal(n); say(S('tried', { b: name(n) })); } values(); }; q.onLogic = values; await q.rehearse(JSON.parse(JSON.stringify(f)) as ScenarioFile, JSON.parse(JSON.stringify(vars)) as LVar[]); say(S('trying')); values();
}
function values() { const h = app.querySelector<HTMLElement>('.sc-try')!; let d = h.querySelector('.lg-vals'); if (!vars.length || !p?.logic) { d?.remove(); return; } if (!d) { d = el('dl', { class: 'lg-vals' }); h.append(d); } d.replaceChildren(...vars.flatMap(v => [el('dt', {}, v.name), el('dd', {}, p!.logic!.show(p!.logic!.values.get(v.id) ?? ''))])); }
function stop() { if (!trying) return; trying = false; here = ''; p?.pause(); if (p) p.onPath = p.onLogic = null; app.classList.remove('is-try'); app.querySelector<HTMLElement>('.sc-try')!.hidden = true; for (const b of boxes.values()) b.classList.remove('is-here'); say(''); bar(); links(); }

undoRedoKeys(() => step(past, future), () => step(future, past));
/** Liste des diapositives relue : la diapositive que l'on vient de créer prend la place choisie. */
function slidesNow(l: SlideInfo[], fresh: boolean) { const old = new Set(slides.map(s => s.key)); for (const s of l) if (!s.title) s.title = info(s.key)?.title ?? ''; slides = l; if (fresh || !f.nodes.length) return; const made = l.find(s => !old.has(s.key)), w = waiting; const h = !ro && heal(f, judged); if (made && w) { waiting = null; place(blank('slide', w.x, w.y, made.key), w); say(S('saved')); return; } if (h) store(); render(); }
onMessage(m => {
  switch (m.type) {
    case 'init': {
      ro = !!m.readOnly; host = m.host !== false; only = !!m.only; vars = (m.vars as LVar[]) ?? []; jumps = (m.jumps as [string, string][]) ?? []; slidesNow((m.slides as SlideInfo[]) ?? [], true); const g = m.scenario as ScenarioFile | null; drawn = !!g?.nodes?.length; f = drawn ? { on: !!g!.on, nodes: g!.nodes, links: g!.links ?? [] } : draft(slides, judged);
      if (!ready) { ready = true; build(); } render(); requestAnimationFrame(() => { if (!drawn) { arrange(f, tall); render(); } fit(0.6); }); say(S('loading')); break;
    }
    case 'slides': jumps = (m.jumps as [string, string][]) ?? jumps; if (ready) slidesNow((m.slides as SlideInfo[]) ?? [], false); break;
    case 'vars': vars = (m.vars as LVar[]) ?? vars; if (ready) render(); break;
    case 'converting': if (ready) say(S('loading')); break; case 'error': if (ready) say(S('error', { e: String(m.detail) }), true); break; case 'notice': waiting = null; if (ready) say(String(m.text), true); break;
    case 'stale': if (ready) say(S('stale')); break; case 'preview': if (ready) void load(); break;
  }
});
send({ type: 'ready' });
