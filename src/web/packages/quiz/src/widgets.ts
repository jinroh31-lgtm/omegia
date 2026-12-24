// Composants de réponse : chaque fabrique rend la question, tient la réponse et signale les changements. Souris, tactile et clavier.
import { displayOrder } from './run';
import { parseCloze } from './score';
import { inline } from './rich';
import type { QKey } from './labels';
import type { Answer, MediaRef, Question, QuizFile } from './types';

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text; return e;
}
export interface Ctx { f: QuizFile; q: Question; seed: number; a?: Answer; off: boolean; reveal: boolean; graded: boolean; t: (k: QKey, a?: Record<string, string | number>) => string; set: (a: Answer | undefined) => void; say: (s: string) => void; media: (m: MediaRef) => HTMLElement; vars: Record<string, string>; labelId: string }

export function widget(c: Ctx): HTMLElement {
  switch (c.q.type) {
    case 'single': case 'truefalse': case 'multiple': return choices(c);
    case 'short': case 'numeric': case 'essay': return field(c);
    case 'sequence': return sequence(c);
    case 'matching': return matching(c);
    case 'cloze': return cloze(c);
    case 'hotspot': return hotspot(c);
    case 'sort': return sort(c);
    case 'likert': return likert(c);
    default: return h('div');
  }
}

function choices(c: Ctx) {
  const { q, t } = c, multi = q.type === 'multiple', box = h('div', 'qz-choices', { role: multi ? 'group' : 'radiogroup', 'aria-labelledby': c.labelId });
  let sel = c.a?.t === 'ids' ? c.a.v.slice() : []; const name = 'qz-' + q.id;
  if (multi && !c.off) box.appendChild(h('p', 'qz-help', {}, q.maxSelect ? t('maxSel', { n: q.maxSelect }) : t('pickAll')));
  for (const id of displayOrder(c.f, q, c.seed)) {
    const ch = q.choices!.find(x => x.id === id)!; if (!ch.text.trim() && !ch.media) continue;
    const l = h('label', 'qz-choice'), i = h('input', '', { type: multi ? 'checkbox' : 'radio', name, value: id });
    i.checked = sel.includes(id); i.disabled = c.off; l.classList.toggle('is-on', i.checked);
    const tx = h('span', 'qz-choice-t'); inline(tx, ch.text); if (ch.media) tx.appendChild(c.media(ch.media));
    l.append(i, tx);
    if (c.reveal && c.graded) { if (ch.correct) { l.classList.add('is-ok'); l.appendChild(h('span', 'qz-tag', {}, '✓ ' + t('ok'))); } else if (i.checked) { l.classList.add('is-ko'); l.appendChild(h('span', 'qz-tag', {}, '✕ ' + t('ko'))); } }
    i.addEventListener('change', () => {
      if (multi && i.checked && q.maxSelect && sel.length >= q.maxSelect) { i.checked = false; c.say(t('maxSel', { n: q.maxSelect })); return; }
      sel = multi ? (i.checked ? [...sel, id] : sel.filter(x => x !== id)) : [id];
      box.querySelectorAll('.qz-choice').forEach(x => x.classList.toggle('is-on', x.querySelector('input')!.checked));
      c.set(sel.length ? { t: 'ids', v: sel } : undefined);
    });
    box.appendChild(l);
  }
  return box;
}

function field(c: Ctx) {
  const { q, t } = c, w = h('div', 'qz-field'), id = 'qz-in-' + q.id; const v = c.a?.t === 'text' ? c.a.v : '';
  w.appendChild(h('label', '', { for: id }, t(q.type === 'numeric' ? 'number' : 'answer')));
  const i = q.type === 'essay' ? h('textarea', '', { id, rows: '7', maxlength: '4000' }) : h('input', '', { id, type: 'text', autocomplete: 'off', spellcheck: 'false', maxlength: '250', ...(q.type === 'numeric' ? { inputmode: 'decimal' } : {}) });
  i.value = v; (i as HTMLInputElement).disabled = c.off; i.setAttribute('aria-describedby', c.labelId);
  i.addEventListener('input', () => c.set(i.value.trim() ? { t: 'text', v: i.value } : undefined)); w.appendChild(i); return w;
}

function sequence(c: Ctx) {
  const { q, t } = c, box = h('div'); let o = c.a?.t === 'ids' && c.a.v.length === q.items!.length ? c.a.v.slice() : displayOrder(c.f, q, c.seed);
  if (!c.off) box.appendChild(h('p', 'qz-help', {}, t('seqHelp')));
  const ol = h('ol', 'qz-seq', { 'aria-labelledby': c.labelId }); box.appendChild(ol); const txt = (id: string) => q.items!.find(x => x.id === id)!.text;
  const move = (id: string, to: number, focus?: string) => {
    const from = o.indexOf(id); to = Math.max(0, Math.min(o.length - 1, to)); if (from === to) return;
    o.splice(from, 1); o.splice(to, 0, id); draw(); c.set({ t: 'ids', v: o.slice() }); c.say(t('moved', { t: txt(id), n: to + 1, total: o.length }));
    const li = Array.from(ol.children).find(x => (x as HTMLElement).dataset.id === id)!; const b = li.querySelector<HTMLButtonElement>(focus ?? '.qz-up'); (b?.disabled ? li.querySelector<HTMLButtonElement>('button:not(:disabled)') : b)?.focus();
  };
  const draw = () => {
    ol.replaceChildren();
    o.forEach((id, i) => {
      const it = q.items!.find(x => x.id === id)!, li = h('li', 'qz-seq-i'); li.dataset.id = id; const s = h('span', 'qz-seq-t'); inline(s, it.text); if (it.media) s.appendChild(c.media(it.media)); li.append(h('span', 'qz-seq-n', { 'aria-hidden': 'true' }, String(i + 1)), s);
      if (c.reveal && c.graded) li.classList.add(q.items![i].text === it.text ? 'is-ok' : 'is-ko');
      if (!c.off) {
        const up = h('button', 'qz-mini qz-up', { type: 'button', 'aria-label': t('up', { t: it.text }) }, '↑'), dn = h('button', 'qz-mini qz-down', { type: 'button', 'aria-label': t('down', { t: it.text }) }, '↓');
        up.disabled = i === 0; dn.disabled = i === o.length - 1; up.addEventListener('click', () => move(id, o.indexOf(id) - 1, '.qz-up')); dn.addEventListener('click', () => move(id, o.indexOf(id) + 1, '.qz-down')); li.append(up, dn);
        li.addEventListener('keydown', e => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); move(id, o.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1), e.key === 'ArrowUp' ? '.qz-up' : '.qz-down'); } });
        drag(li, () => undefined, (x, y) => { const over = Array.from(ol.children).findIndex(k => { const r = k.getBoundingClientRect(); return y >= r.top && y <= r.bottom; }); void x; if (over >= 0) move(id, over); });
      }
      ol.appendChild(li);
    });
  };
  draw(); return box;
}

/** Glisser au pointeur (souris, stylet, doigt) : copie flottante, dépôt sous le pointeur. Un simple clic reste un clic. */
function drag(src: HTMLElement, start: () => void, drop: (x: number, y: number) => void) {
  src.addEventListener('pointerdown', d => {
    if (d.button !== 0 || (d.target as Element).closest('.qz-mini')) return;
    let ghost: HTMLElement | null = null; const r = src.getBoundingClientRect(), dx = d.clientX - r.left, dy = d.clientY - r.top;
    const mv = (e: PointerEvent) => {
      if (!ghost) { if (Math.hypot(e.clientX - d.clientX, e.clientY - d.clientY) < 6) return; start(); ghost = src.cloneNode(true) as HTMLElement; ghost.classList.add('qz-ghost'); ghost.style.width = r.width + 'px'; (src.closest('.qz') ?? document.body).appendChild(ghost); src.classList.add('is-dragged'); }
      e.preventDefault(); ghost.style.left = e.clientX - dx + 'px'; ghost.style.top = e.clientY - dy + 'px';
    };
    const end = (e: PointerEvent) => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); src.classList.remove('is-dragged');
      if (!ghost) return; ghost.remove(); const eat = (k: Event) => { k.stopPropagation(); k.preventDefault(); }; window.addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0);
      if (e.type === 'pointerup') drop(e.clientX, e.clientY);
    };
    window.addEventListener('pointermove', mv, { passive: false }); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  });
}

interface Chip { key: string; text: string; media?: MediaRef }
interface Slot { key: string; label: string; el: HTMLElement; many?: boolean }
/** Réserve d'éléments et emplacements : appariement, mots à placer, classement. */
function bank(c: Ctx, chips: Chip[], slots: Slot[], init: Map<string, string>, change: (at: Map<string, string>) => void) {
  const { t } = c, at = new Map(init), box = h('div', 'qz-bank', { role: 'group', 'aria-label': t('bank') }); let sel: string | null = null;
  const chip = (x: Chip) => {
    const b = h('button', 'qz-chip', { type: 'button', 'aria-pressed': String(sel === x.key) }); inline(b, x.text); if (x.media) b.appendChild(c.media(x.media)); b.disabled = c.off; b.dataset.chip = x.key;
    b.addEventListener('click', e => {
      e.stopPropagation(); const s = at.get(x.key);
      if (s !== undefined && !sel) { at.delete(x.key); c.say(t('removed', { v: x.text })); emit(); focusChip(x.key); return; }
      if (s !== undefined && sel) { place(s); return; }
      sel = sel === x.key ? null : x.key; draw(); focusChip(x.key);
    });
    if (!c.off) drag(b, () => { sel = null; }, (px, py) => { const s = document.elementsFromPoint(px, py).map(e => (e as Element).closest<HTMLElement>('[data-slot]')).find(Boolean); if (s) { sel = x.key; place(s.dataset.slot!); } else if (at.delete(x.key)) emit(); });
    return b;
  };
  const focusChip = (k: string) => (c.off ? null : (box.closest('.qz') ?? document).querySelector<HTMLElement>(`[data-chip="${k}"]`)?.focus());
  const place = (slot: string) => {
    if (!sel) return; const s = slots.find(z => z.key === slot)!, x = chips.find(z => z.key === sel)!;
    if (!s.many) for (const [k, v] of at) if (v === slot) at.delete(k);
    at.set(sel, slot); sel = null; c.say(t('placed', { v: x.text, l: s.label })); emit();
    (box.querySelector<HTMLElement>('.qz-chip') ?? s.el).focus?.();
  };
  const emit = () => { draw(); change(new Map(at)); };
  const draw = () => {
    box.replaceChildren(...chips.filter(x => !at.has(x.key)).map(chip));
    for (const s of slots) {
      const inside = chips.filter(x => at.get(x.key) === s.key); const hold = s.el.querySelector<HTMLElement>('.qz-hold') ?? s.el; hold.replaceChildren(...inside.map(chip));
      s.el.classList.toggle('is-target', !!sel); s.el.dataset.slot = s.key;
      if (!c.off) { s.el.setAttribute('role', 'group'); let go = s.el.querySelector<HTMLButtonElement>('.qz-put'); if (!go) { go = h('button', 'qz-put', { type: 'button' }); go.addEventListener('click', e => { e.stopPropagation(); place(s.key); }); s.el.appendChild(go); } go.setAttribute('aria-label', inside.length ? t('slotFull', { l: s.label, v: inside.map(x => x.text).join(', ') }) : t('slotEmpty', { l: s.label })); go.hidden = !s.many && inside.length > 0 && !sel; go.disabled = !sel; }
    }
  };
  for (const s of slots) if (!c.off) s.el.addEventListener('click', () => { if (sel) place(s.key); });
  draw(); return box;
}
/** Retrouve les jetons d'une réponse enregistrée (textes) sans confondre deux jetons identiques. */
function seat(chips: Chip[], want: [string, string][]): Map<string, string> { const m = new Map<string, string>(); for (const [slot, tx] of want) { const x = chips.find(k => k.text === tx && !m.has(k.key)); if (x) m.set(x.key, slot); } return m; }

function matching(c: Ctx) {
  const { q, t } = c, w = h('div'), chips = displayOrder(c.f, q, c.seed).map((text, i) => ({ key: 'k' + i, text })); if (!c.off) w.appendChild(h('p', 'qz-help', {}, t('bankHelp')));
  const table = h('div', 'qz-pairs'), a = c.a?.t === 'map' ? c.a.v : {}, slots: Slot[] = [];
  for (const p of q.pairs!) { const row = h('div', 'qz-pair'), l = h('span', 'qz-left'), s = h('div', 'qz-slot'); inline(l, p.left); s.appendChild(h('span', 'qz-hold')); if (c.reveal && c.graded) { const ok = a[p.id] === p.right; s.classList.add(ok ? 'is-ok' : 'is-ko'); } row.append(l, s); table.appendChild(row); slots.push({ key: p.id, label: p.left, el: s }); }
  const b = bank(c, chips, slots, seat(chips, Object.entries(a)), at => { const v: Record<string, string> = {}; for (const [k, s] of at) v[s] = chips.find(x => x.key === k)!.text; c.set(at.size ? { t: 'map', v } : undefined); });
  w.append(table, b); return w;
}
function sort(c: Ctx) {
  const { q, t } = c, w = h('div'), chips = displayOrder(c.f, q, c.seed).map(id => { const o = q.objects!.find(x => x.id === id)!; return { key: id, text: o.text, media: o.media }; }); if (!c.off) w.appendChild(h('p', 'qz-help', {}, t('bankHelp')));
  const grid = h('div', 'qz-targets'), a = c.a?.t === 'map' ? c.a.v : {}, slots: Slot[] = q.targets!.map(x => { const e = h('div', 'qz-target'), n = h('p', 'qz-target-t'); inline(n, x.text); if (x.media) n.appendChild(c.media(x.media)); e.append(n, h('div', 'qz-hold')); grid.appendChild(e); return { key: x.id, label: x.text, el: e, many: true }; });
  const b = bank(c, chips, slots, new Map(Object.entries(a)), at => c.set(at.size ? { t: 'map', v: Object.fromEntries(at) } : undefined));
  w.append(grid, b);
  if (c.reveal && c.graded) w.querySelectorAll<HTMLElement>('[data-chip]').forEach(e => { const o = q.objects!.find(x => x.id === e.dataset.chip)!; e.classList.add((a[o.id] ?? '') === (o.target ?? '') ? 'is-ok' : 'is-ko'); });
  return w;
}
function cloze(c: Ctx) {
  const { q, t } = c, w = h('div'), { parts, blanks } = parseCloze(q), v = c.a?.t === 'blanks' ? c.a.v.slice() : blanks.map(() => ''), p = h('div', 'qz-cloze'), slots: Slot[] = [];
  const put = (s: string) => s.split('\n').forEach((x, i) => { if (i) p.appendChild(h('br')); const e = h('span'); inline(e, x); p.appendChild(e); });
  const emit = () => c.set(v.some(x => x.trim()) ? { t: 'blanks', v: v.slice() } : undefined);
  parts.forEach((s, i) => {
    put(s); if (i >= blanks.length) return; const label = t('blank', { n: i + 1 }), ok = blanks[i].answers.some(x => x.localeCompare(v[i], undefined, { sensitivity: q.caseSensitive ? 'variant' : 'accent' }) === 0);
    let e: HTMLElement;
    if (q.clozeMode === 'list') { const x = h('select', 'qz-blank', { 'aria-label': label }); x.appendChild(h('option', '', { value: '' }, t('choose'))); for (const o of blanks[i].options) x.appendChild(h('option', '', { value: o }, o)); x.value = v[i]; x.disabled = c.off; x.addEventListener('change', () => { v[i] = x.value; emit(); }); e = x; }
    else if (q.clozeMode === 'bank') { e = h('span', 'qz-slot qz-slot-in'); e.appendChild(h('span', 'qz-hold')); slots.push({ key: String(i), label, el: e }); }
    else { const x = h('input', 'qz-blank', { type: 'text', 'aria-label': label, autocomplete: 'off', spellcheck: 'false', maxlength: '120' }); x.style.width = Math.max(6, ...blanks[i].options.map(o => o.length + 3)) + 'ch'; x.value = v[i]; x.disabled = c.off; x.addEventListener('input', () => { v[i] = x.value; emit(); }); e = x; }
    if (c.reveal && c.graded) e.classList.add(ok ? 'is-ok' : 'is-ko'); p.appendChild(e);
  });
  w.appendChild(p);
  if (q.clozeMode === 'bank') { const chips = displayOrder(c.f, q, c.seed).map((text, i) => ({ key: 'k' + i, text })); if (!c.off) w.prepend(h('p', 'qz-help', {}, t('bankHelp'))); w.appendChild(bank(c, chips, slots, seat(chips, v.map((x, i) => [String(i), x] as [string, string]).filter(x => x[1])), at => { v.fill(''); for (const [k, s] of at) v[Number(s)] = chips.find(x => x.key === k)!.text; emit(); })); }
  return w;
}
function hotspot(c: Ctx) {
  const { q, t } = c, w = h('div'), max = c.graded ? q.zones!.filter(z => z.correct).length || 1 : q.zones?.length || 10; let pts: [number, number][] = c.a?.t === 'points' ? c.a.v.slice() : [], ids: string[] = c.a?.t === 'ids' ? c.a.v.slice() : [];
  if (!c.off) w.appendChild(h('p', 'qz-help', {}, t('hotHelp', { n: max })));
  const fig = h('div', 'qz-hot'), img = q.media ? c.media(q.media) : h('div'); fig.appendChild(img); const layer = h('div', 'qz-hot-l'); fig.appendChild(layer); w.appendChild(fig);
  const im = img as HTMLImageElement; if (im.tagName === 'IMG' && !im.complete) { layer.hidden = true; const on = () => { layer.hidden = false; }; im.addEventListener('load', on); im.addEventListener('error', on); } // pas de repère tant que l'image n'a pas sa taille
  const boxes: HTMLInputElement[] = [];
  const draw = () => {
    layer.replaceChildren();
    if (c.reveal && c.graded) for (const z of q.zones!) if (z.correct) { const e = h('div', 'qz-zone' + (z.shape === 'ellipse' ? ' is-ellipse' : '')); Object.assign(e.style, { left: z.x * 100 + '%', top: z.y * 100 + '%', width: z.w * 100 + '%', height: z.h * 100 + '%' }); layer.appendChild(e); }
    pts.forEach((p, i) => { const b = h('button', 'qz-marker', { type: 'button', 'aria-label': t('marker', { n: i + 1 }) }, String(i + 1)); b.style.left = p[0] * 100 + '%'; b.style.top = p[1] * 100 + '%'; b.disabled = c.off; b.addEventListener('click', e => { e.stopPropagation(); pts.splice(i, 1); emit(); }); layer.appendChild(b); });
    boxes.forEach(b => { b.checked = ids.includes(b.value); });
  };
  const emit = () => { draw(); c.set(pts.length ? { t: 'points', v: pts } : ids.length ? { t: 'ids', v: ids } : undefined); };
  if (!c.off) layer.addEventListener('click', e => { if (pts.length >= max) { c.say(t('markFull')); return; } const r = layer.getBoundingClientRect(); ids = []; pts.push([+((e.clientX - r.left) / r.width).toFixed(4), +((e.clientY - r.top) / r.height).toFixed(4)]); emit(); });
  const det = h('details', 'qz-hot-list'); det.appendChild(h('summary', '', {}, t('hotList'))); det.open = ids.length > 0;
  for (const z of q.zones!) { const l = h('label', 'qz-choice'), i = h('input', '', { type: 'checkbox', value: z.id }); i.disabled = c.off; i.addEventListener('change', () => { if (i.checked && ids.length >= max) { i.checked = false; c.say(t('maxSel', { n: max })); return; } pts = []; ids = i.checked ? [...ids, z.id] : ids.filter(x => x !== z.id); emit(); }); boxes.push(i); l.append(i, h('span', 'qz-choice-t', {}, z.name)); det.appendChild(l); }
  w.appendChild(det); draw(); return w;
}
function likert(c: Ctx) {
  const { q } = c, v: Record<string, string> = c.a?.t === 'map' ? { ...c.a.v } : {}, w = h('div', 'qz-likert');
  for (const s of q.statements!) {
    const fs = h('fieldset', 'qz-lk'), lg = h('legend'); inline(lg, s.text); fs.appendChild(lg); const row = h('div', 'qz-lk-row');
    q.scale!.forEach((lab, k) => { const l = h('label', 'qz-lk-o'), i = h('input', '', { type: 'radio', name: `qz-${q.id}-${s.id}`, value: String(k + 1) }); i.checked = v[s.id] === String(k + 1); i.disabled = c.off; i.addEventListener('change', () => { v[s.id] = i.value; c.set({ t: 'map', v: { ...v } }); }); l.append(i, h('span', '', {}, (q.numbered ? `${k + 1}. ` : '') + lab)); row.appendChild(l); });
    fs.appendChild(row); w.appendChild(fs);
  }
  return w;
}
