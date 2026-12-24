// Traduction par IA relue côte à côte (F-167) : chaque texte est validé avant d'entrer dans le cours traduit.
import { el, onMessage, send } from './bridge';
import { A } from './ai-labels';
import { answer, area, ask, btn, field, missing, notice, type Engine } from './ai-core';

interface Row { i: number; where: string; note?: string; s: string; t: string; same: boolean; ok: boolean; bad?: boolean }
const app = document.getElementById('app')!; let eng: Engine | null = null, info: { src: string; trg: string; trgTag: string; n: number; chars: number; glossary: string; out?: string } | null = null, rows: Row[] | null = null, gloss = '', busy = false, todo = false, made = false, note: string[] = [], bad = false;
function status() { const s = app.querySelector<HTMLElement>('.ai-status'); if (s) { s.textContent = note.join(' '); s.classList.toggle('is-bad', bad); } const c = app.querySelector('.ai-count'); if (c && rows) c.textContent = A('count', { k: rows.filter(r => r.ok).length, n: rows.length }); }
const say = (t: string[], b = false) => { note = t; bad = b; status(); };

function render() {
  const top = app.querySelector('main')?.scrollTop ?? 0; app.className = 'ai'; const main = el('main'), foot = el('footer', { class: 'ai-foot' }); app.replaceChildren(main, foot); if (!eng || !info) { say([A('working')]); return; }
  main.appendChild(el('h1', {}, A('rT', { n: info.n, a: info.src, b: info.trg }))); if (!eng.ready) { main.appendChild(missing(() => send({ type: 'aiSettings' }))); return; }
  const f = el('div', { class: 'ai-form' }), g = area(gloss, 3); field(f, A('gloss'), g); g.addEventListener('input', () => { gloss = g.value; }); f.append(notice(eng, A('rWhat', { n: info.n, c: info.chars.toLocaleString(document.documentElement.lang) })), ...(info.out ? [el('p', { class: 'muted' }, info.out)] : [])); const go = btn(A(rows ? 'rAgain' : 'rGo'), () => void translate(), rows ? '' : 'primary'); go.disabled = busy; f.appendChild(go); main.appendChild(f); if (rows) table(main);
  foot.appendChild(el('p', { class: 'ai-status', role: 'status' })); if (busy) foot.appendChild(btn(A('stop'), () => send({ type: 'stop' }))); if (rows && !busy) { const m = btn(A('make'), () => void create(), 'primary'); foot.append(el('span', { class: 'ai-count' }), m); if (made) foot.appendChild(btn(A('openIt'), () => send({ type: 'open' }))); } status(); main.scrollTop = top;
}
function table(p: HTMLElement) {
  const bar = el('div', { class: 'qe-row' }), l = el('label', { class: 'ver' }), only = el('input', { type: 'checkbox' }); only.checked = todo; only.addEventListener('change', () => { todo = only.checked; render(); }); l.append(only, el('span', {}, A('todo'))); bar.append(btn(A('all'), () => { for (const r of rows!) if (r.t.trim()) r.ok = true; render(); }), l); p.append(el('p', { class: 'muted' }, A('makeHelp')), bar);
  const t = el('table', { class: 'ai-tr' }), h = el('tr'); for (const x of [A('src'), A('trg'), A('ok')]) h.appendChild(el('th', { scope: 'col' }, x)); t.appendChild(el('thead')).appendChild(h); const b = t.appendChild(el('tbody')); let where = '';
  for (const r of rows!) {
    if (todo && r.ok) continue; if (r.where !== where) { where = r.where; const w = el('tr'); w.appendChild(el('th', { colspan: '3', scope: 'colgroup' }, where)); b.appendChild(w); }
    const tr = el('tr', r.bad ? { class: 'is-bad' } : {}), a = el('td', {}, r.s), c = el('td'), d = el('td'), e = area(r.t, Math.min(8, 1 + Math.floor(Math.max(r.s.length, r.t.length) / 48))), k = el('input', { type: 'checkbox', 'aria-label': A('okRow', { n: r.i + 1 }) }); if (r.note) a.appendChild(el('small', { class: 'muted' }, r.note)); e.setAttribute('aria-label', A('trRow', { n: r.i + 1 })); e.lang = info!.trgTag; e.dir = 'auto'; e.placeholder = A('missing'); k.checked = r.ok; e.addEventListener('input', () => { r.t = e.value; r.bad = false; tr.classList.remove('is-bad'); }); k.addEventListener('change', () => { r.ok = k.checked; status(); }); c.appendChild(e); d.appendChild(k); tr.append(a, c, d); b.appendChild(tr);
  }
  p.appendChild(t);
}
async function translate() { if (busy) return; busy = true; made = false; note = [A('working')]; bad = false; render(); const r = await ask({ type: 'translate', glossary: gloss }); busy = false; if (r.error) { note = [String(r.error)]; bad = true; } else if (r.stopped) note = [A('stopped')]; else { rows = (r.rows as Omit<Row, 'ok'>[]).map(x => ({ ...x, ok: x.same })); note = []; } render(); }
async function create() {
  const use = rows!.filter(r => r.ok && r.t.trim()); if (!use.length) { say([A('noneOk')], true); return; } busy = true; render(); const r = await ask({ type: 'create', rows: use.map(x => ({ i: x.i, t: x.t })) }); busy = false; for (const x of rows!) x.bad = ((r.bad as number[] | undefined) ?? []).includes(x.i);
  if (r.error) { note = [String(r.error)]; bad = true; } else { note = r.said as string[]; bad = false; made = !!r.file; } render(); if (r.bad) app.querySelector<HTMLElement>('tr.is-bad textarea')?.focus();
}
onMessage(m => { if (answer(m)) return; switch (m.type) { case 'engine': eng = m as unknown as Engine; if (!busy) render(); break; case 'texts': info = m as unknown as NonNullable<typeof info>; gloss = info.glossary; note = []; render(); break; case 'progress': say([A('step', { i: m.i as number, n: m.n as number })]); break; } });
send({ type: 'ready' });
