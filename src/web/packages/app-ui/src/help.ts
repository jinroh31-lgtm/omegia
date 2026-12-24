// Fenêtre « Aide » (F-187) : guide complet hors ligne, plan et recherche sans accent ni casse.
import { el, onMessage, send } from './bridge';
const L = JSON.parse(document.getElementById('labels')!.textContent!) as Record<string, string>, $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const flat = (s: string) => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase(), guide = $('guide'), nav = $('toc'), box = $<HTMLInputElement>('q');
const parts = Array.from(guide.querySelectorAll<HTMLElement>('section')).map(s => {
  const h = s.querySelector<HTMLElement>('h2, h3')!, a = el('a', { href: '#' + h.id, class: s.className }, h.textContent!); h.tabIndex = -1;
  a.addEventListener('click', e => { e.preventDefault(); go(h); }); nav.appendChild(a); return { s, h, a, text: flat(s.textContent!) };
});
function go(h: HTMLElement) { h.scrollIntoView({ block: 'start' }); h.focus({ preventScroll: true }); }
let timer = 0;
function search() {
  const q = flat(box.value.trim()), words = q.split(/\s+/).filter(Boolean); let n = 0;
  for (const p of parts) { const hit = !words.length || words.every(w => p.text.includes(w)); p.a.hidden = p.s.hidden = !hit; if (hit) n++; }
  // une partie reste affichée quand une de ses rubriques répond
  if (words.length) for (const [i, p] of parts.entries()) if (p.s.classList.contains('g2') && p.s.hidden) { for (let k = i + 1; k < parts.length && !parts[k].s.classList.contains('g2'); k++) if (!parts[k].s.hidden) { p.a.hidden = p.s.hidden = false; break; } }
  guide.classList.toggle('is-found', !!words.length); guide.scrollTop = 0; $('status').replaceChildren(...(words.length ? [el('p', { class: 'notice' }, n ? L.found.replace('{n}', String(n)) : L.none.replace('{q}', box.value.trim()))] : []));
}
box.addEventListener('input', () => { window.clearTimeout(timer); timer = window.setTimeout(search, 150); });
box.addEventListener('keydown', e => { if (e.key === 'Escape' && box.value) { box.value = ''; search(); } });
document.addEventListener('keydown', e => { if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); box.select(); } });
for (const k of ['tutorial', 'pdf', 'news', 'log']) $(k).addEventListener('click', () => send({ type: k }));
guide.addEventListener('scroll', () => { const top = guide.getBoundingClientRect().top; let cur = parts[0]; for (const p of parts) if (!p.s.hidden && p.h.getBoundingClientRect().top - top < 60) cur = p; for (const p of parts) if (p === cur) p.a.setAttribute('aria-current', 'true'); else p.a.removeAttribute('aria-current'); }, { passive: true });
onMessage(m => { if (m.type === 'goto') { const p = parts.find(x => x.h.id === m.id); if (p) go(p.h); } });
send({ type: 'ready' });
