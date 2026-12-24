// Page « Réglages des diapositives » (l1b) : tableau multisélection, inspecteur avec « valeurs mixtes », bandeaux.
import { el, onMessage, send, undoRedoKeys } from './bridge';

interface SlideRow { key: string; n: number; autoTitle: string; title: string | null; hidden: boolean; mode: string; afterMs: number | null; locked: boolean; quiz?: string | null;
  next: { kind: string; slide?: string } | null; prev: { kind: string; slide?: string } | null; stateOnReturn: string | null }
interface Field { mixed: boolean; value: unknown; count: number }
interface State { slides: SlideRow[]; selection: string[]; fields: Record<string, Field>; undo: string | null; redo: string | null; count: string; duration: string; notices: string[] }

const L = JSON.parse(document.getElementById('labels')!.textContent!) as Record<string, string>;
let st: State = { slides: [], selection: [], fields: {}, undo: null, redo: null, count: '', duration: '', notices: [] };
let anchor = -1;
const $ = (id: string) => document.getElementById(id)!;

function render() {
  $('count').textContent = st.count; $('duration').textContent = st.duration;
  const notices = $('notices'); notices.replaceChildren(...st.notices.map(n => el('p', { class: 'notice' }, n)));
  const undo = $('undo') as HTMLButtonElement, redo = $('redo') as HTMLButtonElement;
  undo.disabled = !st.undo; redo.disabled = !st.redo;
  undo.setAttribute('aria-label', st.undo ?? L.undoNone); undo.title = st.undo ?? L.undoNone;
  redo.setAttribute('aria-label', st.redo ?? L.redoNone); redo.title = st.redo ?? L.redoNone;
  const body = $('rows'); body.replaceChildren();
  st.slides.forEach((s, i) => {
    const tr = el('tr', { 'aria-selected': String(st.selection.includes(s.key)), 'data-key': s.key, tabindex: i === Math.max(0, anchor) ? '0' : '-1' });
    const title = s.title || s.autoTitle || `${L.slide} ${s.n}`;
    const t = el('td', { class: 'title', title }, title); if (s.quiz) t.appendChild(el('span', { class: 'tag' }, s.quiz));
    tr.append(el('td', {}, String(s.n)), t, el('td', {}, s.hidden ? L.yes : ''), el('td', {}, L['mode.' + s.mode] ?? s.mode),
      el('td', { class: 'num' }, s.afterMs != null ? fmt(s.afterMs) : ''), el('td', {}, s.locked ? L.yes : ''));
    tr.addEventListener('click', e => select(i, e.shiftKey, e.ctrlKey || e.metaKey));
    tr.addEventListener('keydown', e => rowKey(e, i));
    body.appendChild(tr);
  });
  renderInspector();
}
const fmt = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function select(i: number, range: boolean, toggle: boolean) {
  const keys = st.slides.map(s => s.key);
  let sel = new Set(st.selection);
  if (range && anchor >= 0) { sel = new Set(keys.slice(Math.min(anchor, i), Math.max(anchor, i) + 1)); }
  else if (toggle) { if (sel.has(keys[i])) sel.delete(keys[i]); else sel.add(keys[i]); anchor = i; }
  else { sel = new Set([keys[i]]); anchor = i; }
  send({ type: 'select', keys: keys.filter(k => sel.has(k)) });
}
function rowKey(e: KeyboardEvent, i: number) {
  let j = i;
  if (e.key === 'ArrowDown') j = Math.min(st.slides.length - 1, i + 1); else if (e.key === 'ArrowUp') j = Math.max(0, i - 1);
  else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = st.slides.length - 1;
  else if (e.key === ' ') { e.preventDefault(); select(i, e.shiftKey, true); return; }
  else return;
  e.preventDefault(); anchor = j; select(j, e.shiftKey, false);
  requestAnimationFrame(() => (document.querySelector(`tr[data-key="${st.slides[j].key}"]`) as HTMLElement)?.focus());
}

function mixedText(f: Field | undefined) { return f?.mixed ? L.mixed.replace('{values}', String(f.count)) : ''; }
function renderInspector() {
  const has = st.selection.length > 0;
  ($('inspector') as HTMLElement).hidden = !has; ($('empty') as HTMLElement).hidden = has;
  if (!has) return;
  $('insp-title').textContent = st.selection.length === 1 ? L.oneSelected : L.manySelected.replace('{n}', String(st.selection.length));
  const f = st.fields;
  const title = $('f-title') as HTMLInputElement;
  title.value = f.titleOverride?.mixed ? '' : String(f.titleOverride?.value ?? ''); title.placeholder = f.titleOverride?.mixed ? L.mixedShort : L.autoTitle;
  $('m-title').textContent = mixedText(f.titleOverride);
  (['click', 'auto', 'both', 'none'] as const).forEach(m => { const b = $('mode-' + m); b.setAttribute('aria-checked', String(!f['advance.mode']?.mixed && f['advance.mode']?.value === m)); });
  $('m-mode').textContent = mixedText(f['advance.mode']);
  const dur = $('f-duration') as HTMLInputElement;
  dur.value = f['advance.afterMs']?.mixed || f['advance.afterMs']?.value == null ? '' : String(Number(f['advance.afterMs'].value) / 1000);
  dur.placeholder = f['advance.afterMs']?.mixed ? L.mixedShort : '';
  $('m-duration').textContent = mixedText(f['advance.afterMs']);
  for (const [id, field] of [['f-hidden', 'hidden'], ['f-locked', 'locked']] as const) {
    const b = $(id); const v = f[field]; b.setAttribute('aria-checked', v?.mixed ? 'mixed' : String(v?.value === true));
  }
  const next = $('f-next') as HTMLSelectElement;
  next.replaceChildren(el('option', { value: 'default' }, L.navDefault), el('option', { value: 'disabled' }, L.navDisabled),
    ...st.slides.map(s => el('option', { value: s.key }, `${s.n}. ${s.title || s.autoTitle}`)));
  const nv = f['nav.next']; next.value = nv?.mixed ? '' : (nv?.value as { kind: string; slide?: string } | null)?.kind === 'slide' ? (nv!.value as { slide: string }).slide : ((nv?.value as { kind: string } | null)?.kind ?? 'default');
  $('m-next').textContent = mixedText(nv);
}

const set = (field: string, value: unknown) => send({ type: 'set', keys: st.selection, field, value });
function wire() {
  ($('f-title') as HTMLInputElement).addEventListener('change', e => { const v = (e.target as HTMLInputElement).value.trim(); set('titleOverride', v || null); });
  (['click', 'auto', 'both', 'none'] as const).forEach(m => $('mode-' + m).addEventListener('click', () => set('advance.mode', m)));
  $('modes').addEventListener('keydown', e => {
    const order = ['click', 'auto', 'both', 'none']; const cur = order.findIndex(m => $('mode-' + m) === document.activeElement);
    if (cur < 0 || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault(); const j = (cur + (e.key === 'ArrowRight' ? 1 : 3)) % 4; $('mode-' + order[j]).focus(); set('advance.mode', order[j]);
  });
  ($('f-duration') as HTMLInputElement).addEventListener('change', e => {
    const v = (e.target as HTMLInputElement).value.replace(',', '.').trim();
    const n = Number(v); if (v && Number.isFinite(n) && n > 0) set('advance.afterMs', Math.round(n * 1000)); else if (!v) set('advance.afterMs', null);
  });
  for (const [id, field] of [['f-hidden', 'hidden'], ['f-locked', 'locked']] as const)
    $(id).addEventListener('click', () => set(field, $(id).getAttribute('aria-checked') !== 'true'));
  ($('f-next') as HTMLSelectElement).addEventListener('change', e => {
    const v = (e.target as HTMLSelectElement).value;
    set('nav.next', v === 'default' ? null : v === 'disabled' ? { kind: 'disabled' } : { kind: 'slide', slide: v });
  });
  $('undo').addEventListener('click', () => send({ type: 'undo' })); $('redo').addEventListener('click', () => send({ type: 'redo' }));
  undoRedoKeys(() => send({ type: 'undo' }), () => send({ type: 'redo' }));
}

onMessage(m => { if (m.type === 'state') { st = m as unknown as State; render(); } });
wire(); send({ type: 'ready' });
