// Page « Fidélité » (l1e, F-032) : éléments non exacts, motif, sélection dans PowerPoint. Aucun chiffre sans mesure du banc (§2.4).
import { el, onMessage, send } from './bridge';
const L = JSON.parse(document.getElementById('labels')!.textContent!) as Record<string, string>;
const $ = (id: string) => document.getElementById(id)!;
interface Item { name: string; status: string; reason?: string; selectRef: { slideId: number; shapeId?: number } }
interface Report { summary: Record<string, number>; slides: { index: number; title: string; items: Item[] }[] }
onMessage(m => {
  if (m.type === 'notice') { $('status').replaceChildren(el('p', { class: 'notice' }, String(m.text))); return; }
  if (m.type !== 'report') return;
  const r = m.report as Report; const s = r.summary;
  $('summary').textContent = L.summary.replace('{e}', String(s.exact)).replace('{a}', String(s.approx)).replace('{f}', String(s.fallback)).replace('{u}', String(s.unsupported));
  const main = $('list'); main.replaceChildren();
  for (const sl of r.slides) {
    const items = sl.items.filter(i => i.status !== 'exact'); if (!items.length) continue;
    main.appendChild(el('h2', {}, L.slide.replace('{n}', String(sl.index + 1)).replace('{t}', sl.title)));
    const ul = el('ul', { class: 'issues' });
    for (const i of items) {
      const li = el('li', { class: i.status === 'unsupported' ? 'error' : i.status === 'approx' ? 'warning' : 'info' });
      li.append(el('strong', {}, `${i.name} : ${L[i.status] ?? i.status}. `), document.createTextNode((i.reason ? i.reason + '. ' : '') + L.unmeasured + ' '));
      const b = el('button', { type: 'button', 'aria-label': `${L.select} : ${i.name}` }, L.select);
      b.addEventListener('click', () => send({ type: 'goto', slide: 's' + i.selectRef.slideId, shapeId: i.selectRef.shapeId ?? null }));
      li.appendChild(b); ul.appendChild(li);
    }
    main.appendChild(ul);
  }
  if (!main.childElementCount) main.appendChild(el('p', {}, L.none));
});
send({ type: 'ready' });
