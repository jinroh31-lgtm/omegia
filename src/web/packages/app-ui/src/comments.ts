// Fenêtre « Relecture » (F-214) : version à relire, remarques importées et rangées diapositive par diapositive.
import { el, onMessage, send } from './bridge';
interface R { id: string; slide: string; now: number; title: string; text: string; at: string; by: string; done: boolean }
const L = JSON.parse(document.getElementById('labels')!.textContent!) as Record<string, string>, $ = (id: string) => document.getElementById(id)!, only = $('only') as HTMLInputElement; let list: R[] = [];
function render() {
  const keep = (document.activeElement as HTMLElement | null)?.id, box = $('list'), show = list.filter(r => !only.checked || !r.done), groups = new Map<string, R[]>(); for (const r of show) groups.set(r.slide, [...(groups.get(r.slide) ?? []), r]); box.replaceChildren(); $('left').textContent = list.length ? L.left.replace('{n}', String(list.filter(r => !r.done).length)).replace('{t}', String(list.length)) : L.none;
  for (const g of groups.values()) {
    const s = el('section', { class: 'lg-card' }), h = el('div', { class: 'cm-h' }); h.appendChild(el('h2', {}, (g[0].now ? L.slide.replace('{n}', String(g[0].now)) : L.gone) + (g[0].title ? ` : ${g[0].title}` : ''))); if (g[0].now) { const b = el('button', { type: 'button' }, L.go); b.addEventListener('click', () => send({ type: 'goto', slide: g[0].slide })); h.appendChild(b); } s.appendChild(h);
    for (const r of g) { const d = el('div', { class: 'cm-r' + (r.done ? ' is-done' : '') }), lb = el('label', { class: 'ver' }), c = el('input', { type: 'checkbox', id: 'c' + r.id }) as HTMLInputElement, x = el('button', { type: 'button', class: 'icon', 'aria-label': L.del }, '✕'); c.checked = r.done; c.addEventListener('change', () => { r.done = c.checked; send({ type: 'done', id: r.id, on: r.done }); render(); }); x.addEventListener('click', () => { list = list.filter(y => y !== r); send({ type: 'delete', id: r.id }); render(); $('import').focus(); }); lb.append(c, el('span', {}, L.done)); const at = new Date(r.at); d.append(el('p', {}, r.text), el('p', { class: 'muted' }, L.from.replace('{by}', r.by || L.anon).replace('{d}', isNaN(+at) ? '' : at.toLocaleDateString(document.documentElement.lang))), lb, x); s.appendChild(d); }
    box.appendChild(s);
  }
  if (keep) document.getElementById(keep)?.focus();
}
only.addEventListener('change', render); for (const k of ['make', 'import']) $(k).addEventListener('click', () => send({ type: k }));
onMessage(m => { if (m.type === 'init') { list = m.list as R[]; render(); } else if (m.type === 'said') $('status').replaceChildren(el('p', { class: 'notice' }, String(m.text))); });
render(); send({ type: 'ready' });
