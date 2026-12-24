// Fenêtre « Descriptions » (F-165, F-208) : chaque image à côté de sa description ; le moteur d'IA peut proposer, l'auteur choisit.
import { el, onMessage, send } from './bridge';
import { A, type AKey } from './ai-labels';
import { answer, area, ask, btn, missing, notice, type Engine, type Msg } from './ai-core';

interface Item { slide: string; n: number; title: string; context: string; shape: number; name: string; kind: string; alt: string; decorative: boolean; src?: string | null; ideas?: string[]; deco?: boolean; error?: string }
const app = document.getElementById('app')!; app.className = 'ai'; let items: Item[] | null = null, eng: Engine | null = null, ro = false, only = true, status = '', bad = false, busy = false, halt = false, seen = ''; let kept = new Set<Item>();
const lacks = (i: Item) => !i.alt.trim() && !i.decorative, label = (i: Item) => `${A('altSlide', { n: i.n })}, ${i.name}`, K = <T extends HTMLElement>(e: T, k: string): T => { e.dataset.k = k; return e; }, key = (i: Item) => `${i.slide}-${i.shape}`;
const say = (t: string, b = false) => { status = t; bad = b; const s = app.querySelector<HTMLElement>('.ai-status'); if (s) { s.textContent = t; s.classList.toggle('is-bad', b); } };

function render() {
  const keep = (document.activeElement as HTMLElement | null)?.dataset.k, top = app.querySelector('main')?.scrollTop ?? 0, m = el('main', { tabindex: '-1' }), f = el('footer', { class: 'ai-foot' }); m.append(el('h1', {}, A('altTitle')), el('p', { class: 'muted' }, A('altHelp'))); f.appendChild(el('p', { class: 'ai-status' + (bad ? ' is-bad' : ''), role: 'status' }, status)); if (busy) f.appendChild(K(btn(A('stop'), () => { halt = true; send({ type: 'stop' }); }), 'stop')); f.appendChild(K(btn(A('altRefresh'), () => send({ type: 'refresh' })), 'again')); app.replaceChildren(m, f); if (!items) return;
  if (!items.length) { m.appendChild(el('p', { class: 'notice' }, A('altNoPic'))); return; } const n = items.filter(lacks).length, t = el('div', { class: 'al-top' }), l = el('label', { class: 'ver' }), c = K(el('input', { type: 'checkbox' }), 'only'); c.checked = only; c.addEventListener('change', () => { only = c.checked; kept = new Set(items!.filter(lacks)); render(); }); l.append(c, el('span', {}, A('altOnly'))); t.append(el('strong', {}, n ? A('altMissing', { n }) : A('altNone')), l); m.appendChild(t);
  if (eng && !ro) { if (!eng.ready) { if (n) m.appendChild(missing(() => send({ type: 'aiSettings' }))); } else { m.appendChild(notice(eng, A('altPics'))); if (n > 1) t.appendChild(K(btn(A('altAll', { n }), () => void propose(items!.filter(lacks)), 'primary'), 'all')); } }
  const u = el('ul', { class: 'al-list' }); for (const i of items) if (!only || kept.has(i)) u.appendChild(card(i)); m.appendChild(u); if (busy) for (const b of Array.from(m.querySelectorAll<HTMLButtonElement>('button.al-ask, [data-k=all]'))) b.disabled = true; m.scrollTop = top; if (keep) Array.from(app.querySelectorAll<HTMLElement>('[data-k]')).find(x => x.dataset.k === keep)?.focus({ preventScroll: true });
}
function card(i: Item) {
  const li = el('li', { class: 'al' }), pic = K(btn('', () => send({ type: 'goto', slide: i.slide, shape: i.shape }), 'al-pic', A('altGo', { t: label(i) })), 'g' + key(i)); if (i.src) { const g = el('img', { src: i.src, alt: '' }); g.addEventListener('error', () => pic.replaceChildren(el('span', { class: 'muted' }, A('altNoThumb')))); pic.appendChild(g); } else pic.appendChild(el('span', { class: 'muted' }, i.src === null ? A('altNoThumb') : '…'));
  const f = el('div', { class: 'al-f' }), r = el('div', { class: 'al-row' }), d = el('label', { class: 'ver' }), c = K(el('input', { type: 'checkbox', 'aria-label': `${A('altDeco')} : ${label(i)}` }), 'd' + key(i)); c.checked = i.decorative; c.disabled = ro; c.addEventListener('change', () => { void put(i, { decorative: c.checked }); }); d.append(c, el('span', {}, A('altDeco'))); r.append(el('strong', {}, `${A('altSlide', { n: i.n })}${i.title ? ' · ' + i.title : ''}`), el('span', { class: 'muted' }, `${A(('k_' + i.kind) as AKey)} · ${i.name}`), d); f.appendChild(r);
  const t = K(area(i.alt, 2), 't' + key(i)); t.setAttribute('aria-label', `${A('altText')} : ${label(i)}`); t.disabled = ro || i.decorative; const long = el('p', { class: 'muted' }), upd = () => { long.textContent = t.value.length > 200 ? A('altLong', { n: t.value.length }) : ''; long.hidden = !long.textContent; }; upd(); t.addEventListener('input', upd); t.addEventListener('change', () => { if (t.value.trim() !== i.alt) void put(i, { text: t.value.trim() }); }); f.append(t, long);
  if (eng?.ready && !ro && !i.decorative && i.src) { const b = K(btn(A('altAsk'), () => void propose([i]), 'al-ask', A('altAskOf', { t: label(i) })), 'a' + key(i)); const w = el('div'); w.appendChild(b); f.appendChild(w); }
  if (i.error) f.appendChild(el('p', { class: 'is-bad' }, i.error)); if (i.deco) f.appendChild(el('p', { class: 'muted' }, A('altDecoSaid'))); i.ideas?.forEach((v, x) => { const p = el('div', { class: 'al-p' }); p.append(el('p', {}, v), K(btn(A('altUse'), () => { delete i.ideas; delete i.deco; void put(i, { text: v }).then(() => app.querySelector<HTMLElement>(`[data-k="t${key(i)}"]`)?.focus()); }, '', A('altUseOf', { t: v })), `u${x}${key(i)}`)); f.appendChild(p); }); li.append(pic, f); return li;
}
/** Écrit dans PowerPoint ; en cas de refus, l'ancienne valeur revient. */
async function put(i: Item, o: { text?: string; decorative?: boolean }) { const was = { alt: i.alt, decorative: i.decorative }; if (o.text !== undefined) i.alt = o.text; if (o.decorative !== undefined) i.decorative = o.decorative; const r = await ask({ type: 'set', slide: i.slide, shape: i.shape, ...o }); if (r.error) { Object.assign(i, was); say(String(r.error), true); } else say(A(r.queued ? 'altQueued' : 'altSaved')); render(); }

// ------------------------------------------------------------------ propositions
/** Image réduite à 1 024 pixels, sur fond blanc, en JPEG : ce que le moteur reçoit. */
async function jpeg(src: string) { const g = new Image(); g.src = src; await g.decode(); const w0 = g.naturalWidth || 800, h0 = g.naturalHeight || 600, k = Math.min(1, 1024 / Math.max(w0, h0)), c = el('canvas'); c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k)); const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(g, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.85).split(',')[1]; }
/** Un modèle sans vision peut ignorer l'image et inventer : il doit d'abord lire un nombre tiré au hasard. */
async function sees(): Promise<string | null> {
  const id = `${eng!.host}|${eng!.model}`; if (seen === id) return null; say(A('altSeeing')); const n = String(100 + (crypto.getRandomValues(new Uint16Array(1))[0] % 900)), c = el('canvas'); c.width = 480; c.height = 240; const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, 480, 240); x.fillStyle = '#000'; x.font = 'bold 150px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, 240, 125);
  const r = await ask({ type: 'see', image: c.toDataURL('image/jpeg', 0.9).split(',')[1] }); if (r.stopped) return A('stopped'); if (r.error) return String(r.error); if (!String(r.text).replace(/\D+/g, ' ').split(' ').includes(n)) return A('altBlind', { model: eng!.model }); seen = id; return null;
}
async function propose(l: Item[]) {
  if (busy) return; busy = true; halt = false; bad = false; status = ''; render(); const no = await sees(); if (no) { busy = false; status = no; bad = no !== A('stopped'); render(); return; } let done = 0;
  for (const i of l) { if (halt) break; say(A('altStep', { i: ++done, n: l.length })); delete i.error; delete i.ideas; delete i.deco; if (!i.src) continue; let img = ''; try { img = await jpeg(i.src); } catch { i.error = A('altNoThumb'); continue; } const r: Msg = await ask({ type: 'describe', image: img, context: [i.title, i.context].filter(Boolean).join('\n') }); if (r.stopped) break; if (r.error) i.error = String(r.error); else { i.ideas = r.versions as string[]; i.deco = !!r.decorative; } render(); }
  busy = false; const got = l.some(i => i.ideas?.length); status = halt ? A('stopped') : got ? A('altDone') : ''; render();
}
onMessage(m => {
  if (answer(m)) return; switch (m.type) {
    case 'engine': eng = m as unknown as Engine; render(); break; case 'loading': say(A('altLoading')); break; case 'failed': say(A('altFailed'), true); break;
    case 'items': { const old = new Map((items ?? []).map(i => [key(i), i])); items = (m.items as Item[]).map(i => { const o = old.get(key(i)); return o?.ideas && lacks(i) ? { ...i, ideas: o.ideas, deco: o.deco } : i; }); ro = !!m.readOnly; if (!items.some(lacks)) only = false; kept = new Set(items.filter(lacks)); status = ''; bad = false; render(); break; }
    case 'thumb': { const i = items?.[m.i as number]; if (i) { i.src = m.src as string | null; if (!(document.activeElement instanceof HTMLTextAreaElement)) render(); else { const b = app.querySelector(`[data-k="g${key(i)}"]`); if (b && i.src) b.replaceChildren(el('img', { src: i.src, alt: '' })); } } break; }
  }
});
render(); say(A('altLoading')); send({ type: 'ready' });
