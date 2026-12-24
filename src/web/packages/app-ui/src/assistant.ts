// Fenêtre « Assistant » (F-158, F-161, F-165) : moteur, brouillon de cours, aide à la rédaction.
import { el, onMessage, send } from './bridge';
import { A, type AKey } from './ai-labels';
import { imageMessage, imagePanel, type ImageHost } from './images';
import { answer, area, ask, btn, chars, field, missing, notice, type Engine, type Msg } from './ai-core';

type Tab = 'draft' | 'write' | 'image' | 'engine'; const TABS: Tab[] = ['draft', 'write', 'image', 'engine'];
interface Part { title: string; points: string[] } interface Slide { title: string; bullets: string[]; notes: string; keep: boolean } interface Doc { name: string; text: string; error?: string }
const app = document.getElementById('app')!; let tab: Tab = 'draft', eng: Engine | null = null, course: { open: boolean; lang: string; review: { key: string; n: number }[]; slide?: number } = { open: false, lang: 'fr', review: [] };
let docs: Doc[] = [], pasted = '', wish = '', parts = 5, clang = '', plan: Part[] | null = null, base = '', slides: Slide[] | null = null, wText = '', versions: string[] | null = null, models: string[] = [], busy = false, status = ''; const LANGS = ['fr', 'en', 'es', 'de', 'it', 'pt'];
const name = (l: string) => { try { return new Intl.DisplayNames([document.documentElement.lang], { type: 'language' }).of(l) ?? l; } catch { return l; } };
const say = (t: string, bad = false) => { status = t; const s = app.querySelector<HTMLElement>('.ai-status'); if (s) { s.textContent = t; s.classList.toggle('is-bad', bad); } };
const source = () => [...docs.filter(d => d.text).map(d => `# ${d.name}\n${d.text}`), pasted.trim()].filter(Boolean).join('\n\n');

async function run(m: Msg): Promise<Msg | null> {
  if (busy) return null; busy = true; say(A('working')); render(); const r = await ask(m); busy = false; if (r.error) { status = String(r.error); render(); say(status, true); return null; } status = r.stopped ? A('stopped') : ''; render(); return r.stopped ? null : r;
}
function render() {
  const act = document.activeElement as HTMLElement | null, key = act?.dataset.k, top = app.querySelector('main')?.scrollTop ?? 0; app.className = 'ai'; const nav = el('div', { class: 'ai-tabs', role: 'tablist' }), main = el('main', { id: 'panel', role: 'tabpanel', 'aria-labelledby': 'tab-' + tab, tabindex: '-1' }), foot = el('footer', { class: 'ai-foot' });
  for (const [t, k] of [['draft', 'tDraft'], ['write', 'tWrite'], ['image', 'tImage'], ['engine', 'tEngine']] as [Tab, AKey][]) { const b = btn(A(k), () => show(t)); b.id = 'tab-' + t; b.dataset.k = 'tab-' + t; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(tab === t)); b.setAttribute('aria-controls', 'panel'); b.tabIndex = tab === t ? 0 : -1; b.addEventListener('keydown', e => { const o = TABS, d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); show(o[(o.indexOf(t) + d + o.length) % o.length]); } }); nav.appendChild(b); }
  const st = el('p', { class: 'ai-status', role: 'status' }, status); foot.append(st); if (busy) foot.appendChild(btn(A('stop'), () => send({ type: 'stop' }))); app.replaceChildren(nav, main, foot);
  if (eng) { if (tab === 'engine') enginePanel(main); else if (tab === 'write') writePanel(main); else if (tab === 'image') imagePanel(main, imgHost); else draftPanel(main); } if (busy) for (const x of Array.from(main.querySelectorAll<HTMLButtonElement>('button, input, select, textarea'))) x.disabled = true;
  main.scrollTop = top; if (key) app.querySelector<HTMLElement>(`[data-k="${key}"]`)?.focus();
}
const imgHost: ImageHost = { run: m => run(m), say, render, course: () => course };
function show(t: Tab) { if (tab !== t) { tab = t; if (!busy) status = ''; } render(); document.getElementById('tab-' + t)!.focus(); }
const K = <T extends HTMLElement>(e: T, k: string): T => { e.dataset.k = k; return e; };

// ------------------------------------------------------------------ moteur
function enginePanel(p: HTMLElement) {
  const s = eng!.settings, set = el('fieldset'); set.appendChild(el('legend', {}, A('e1')));
  for (const [v, k] of [['none', 'eNone'], ['local', 'eLocal'], ['service', 'eService']] as const) { const l = el('label', { class: 'ver' }), i = K(el('input', { type: 'radio', name: 'mode', value: v }), 'mode-' + v); i.checked = s.mode === v; i.addEventListener('change', () => { s.mode = v; models = []; if (v === 'none') { void save(''); return; } const d = eng!.presets.find(x => x.mode === v)!; if (!eng!.presets.some(x => x.mode === v && x.url === s.url)) { s.url = d.url; s.api = d.api; s.model = ''; eng!.hasKey = false; } render(); }); l.append(i, el('span', {}, A(k))); set.appendChild(l); }
  p.append(set, el('p', { class: 'muted' }, A(s.mode === 'none' ? 'noneHelp' : s.mode === 'local' ? 'localHelp' : 'serviceHelp'))); if (s.mode === 'none') return; const box = el('div', { class: 'ai-form' }); p.appendChild(box);
  const list = eng!.presets.filter(x => x.mode === s.mode), cur = list.find(x => x.url === s.url), ps = K(el('select'), 'preset'); for (const x of list) ps.append(new Option(A(('p_' + x.id) as AKey), x.id)); ps.append(new Option(A('other'), '')); ps.value = cur?.id ?? ''; field(box, A('preset'), ps); ps.addEventListener('change', () => { const x = list.find(y => y.id === ps.value); s.url = x?.url ?? ''; if (x) s.api = x.api; s.model = ''; models = []; eng!.hasKey = false; render(); });
  const url = K(el('input', { type: 'text', spellcheck: 'false' }), 'url'); url.value = s.url; field(box, A('url'), url); url.addEventListener('change', () => { s.url = url.value.trim(); eng!.hasKey = false; });
  if (!cur) { const a = K(el('select'), 'api'); a.append(new Option(A('apiO'), 'openai'), new Option(A('apiA'), 'anthropic')); a.value = s.api; field(box, A('api'), a); a.addEventListener('change', () => { s.api = a.value; }); }
  const key = K(el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false' }), 'key'); field(box, A('key'), key, [eng!.hasKey ? A('keyHave') : s.mode === 'local' ? A('keyLocal') : '', A('keyWhere')].filter(Boolean).join(' ')); if (eng!.hasKey) box.appendChild(K(btn(A('keyDel'), () => void save('')), 'keydel'));
  box.appendChild(K(btn(A('find'), async () => { if (!(await save(key.value || undefined))) return; const r = await run({ type: 'engineCheck' }); if (!r) return; models = r.models as string[]; if (models.length === 1) eng!.settings.model = models[0]; render(); say(models.length ? A('found', { n: models.length }) : A('foundNone'), !models.length); }), 'find'));
  let model: HTMLInputElement | HTMLSelectElement; if (models.length) { model = el('select'); if (!models.includes(s.model)) model.append(new Option('—', '')); for (const m of models) model.append(new Option(m, m)); } else model = el('input', { type: 'text', spellcheck: 'false' }); model.value = s.model; field(box, A('model'), K(model, 'model')); model.addEventListener('change', () => { s.model = model.value.trim(); });
  const row = el('div', { class: 'qe-row' }); row.append(K(btn(A('save'), async () => { if (await save(key.value || undefined)) say(A('saved')); }, 'primary'), 'save'), K(btn(A('tryIt'), async () => { if (!(await save(key.value || undefined))) return; const r = await run({ type: 'engineTry' }); if (r) say(String(r.text)); }), 'try')); box.append(row, el('p', { class: 'muted' }, A('logHelp')), K(btn(A('log'), () => send({ type: 'engineLog' })), 'log'));
}
/** `key` absent : clé inchangée ; vide : clé oubliée. */
async function save(key?: string) { const r = await ask({ type: 'engineSave', settings: eng!.settings, ...(key === undefined ? {} : { key }) }); if (r.error) { say(String(r.error), true); return false; } return true; }

// ------------------------------------------------------------------ brouillon de cours
function draftPanel(p: HTMLElement) {
  if (course.review.length) { const b = el('section', { class: 'ai-rev', 'aria-labelledby': 'rev' }), u = el('ul'); b.append(el('h2', { id: 'rev' }, A('rev')), u); for (const x of course.review) { const li = el('li'); li.append(btn(String(x.n), () => send({ type: 'goto', slide: x.key }), '', A('revGo', { n: x.n })), btn('✓', () => send({ type: 'reviewed', keys: [x.key] }), '', A('revOk', { n: x.n }))); u.appendChild(li); } b.appendChild(btn(A('revAll'), () => send({ type: 'reviewed', keys: course.review.map(x => x.key) }))); p.appendChild(b); }
  if (!eng!.ready) { p.appendChild(missing(() => show('engine'))); return; } p.appendChild(el('h2', {}, A('d1'))); const f = el('div', { class: 'ai-form' }); p.appendChild(f); f.append(K(btn(A('docs'), () => void pick()), 'docs'), el('p', { class: 'muted' }, A('docsHelp')));
  if (docs.length) { const u = el('ul', { class: 'ai-docs' }); docs.forEach((d, i) => { const li = el('li'); li.append(el('span', d.error ? { class: 'is-bad' } : {}, `${d.name} — ${d.error ?? chars(d.text.length)}`), btn('✕', () => { docs.splice(i, 1); render(); }, 'icon', A('remove', { n: d.name }))); u.appendChild(li); }); f.appendChild(u); }
  const t = K(area(pasted, 4), 'paste'); field(f, A('pasted'), t); const w = K(area(wish, 2), 'wish'); field(f, A('wish'), w); const two = el('div', { class: 'two' }), a = el('div'), b = el('div'); two.append(a, b); f.appendChild(two); const n = K(el('input', { type: 'number', min: '1', max: '20' }), 'parts'); n.value = String(parts); field(a, A('parts'), n); n.addEventListener('change', () => { parts = Math.max(1, Math.min(20, Math.round(Number(n.value)) || 5)); n.value = String(parts); });
  const l = K(el('select'), 'clang'); clang ||= course.lang; for (const x of [...new Set([course.lang, ...LANGS])]) l.append(new Option(name(x), x)); l.value = clang; field(b, A('clang'), l); l.addEventListener('change', () => { clang = l.value; });
  const info = el('div'), upd = () => { const c = source().length + wish.length, chunk = eng!.local ? 6000 : 24000; info.replaceChildren(notice(eng!, chars(c)), ...(source().length > chunk ? [el('p', { class: 'muted' }, A('long', { n: Math.ceil(source().length / chunk) }))] : [])); }; upd(); f.appendChild(info); t.addEventListener('input', () => { pasted = t.value; upd(); }); w.addEventListener('input', () => { wish = w.value; upd(); });
  f.appendChild(K(btn(A('plan'), async () => { if (!source() && !wish.trim()) { say(A('noSource'), true); return; } const r = await run({ type: 'plan', text: source(), wish, parts, lang: clang }); if (r) { base = r.text as string; plan = r.plan as Part[]; slides = null; render(); app.querySelector<HTMLElement>('#h-plan')?.focus(); } }, plan ? '' : 'primary'), 'plan'));
  if (plan) planPart(p); if (slides) slidePart(p);
}
function planPart(p: HTMLElement) {
  p.appendChild(el('h2', { id: 'h-plan', tabindex: '-1' }, A('d2'))); const f = el('div', { class: 'ai-form' }); p.appendChild(f);
  plan!.forEach((x, i) => { const c = el('section', { class: 'ai-card' }), t = K(el('input', { type: 'text' }), 'pt' + i), a = K(area(x.points.join('\n'), Math.max(2, x.points.length)), 'pp' + i), r = el('div', { class: 'qe-row' }); t.value = x.title; field(c, A('partT', { n: i + 1 }), t); field(c, A('partP', { n: i + 1 }), a); t.addEventListener('input', () => { x.title = t.value; }); a.addEventListener('input', () => { x.points = a.value.split('\n').map(y => y.trim()).filter(Boolean); }); if (i) r.appendChild(btn('↑', () => { plan!.splice(i - 1, 0, ...plan!.splice(i, 1)); render(); }, 'icon', A('up', { n: i + 1 }))); r.appendChild(btn('✕', () => { plan!.splice(i, 1); render(); }, 'icon', A('delPart', { n: i + 1 }))); c.appendChild(r); f.appendChild(c); });
  f.append(btn(A('addPart'), () => { plan!.push({ title: '', points: [] }); render(); app.querySelector<HTMLElement>(`[data-k="pt${plan!.length - 1}"]`)?.focus(); }), notice(eng!, chars((base.length + wish.length) * Math.max(1, plan!.length)))); f.appendChild(K(btn(A('write'), async () => { const use = plan!.filter(x => x.title.trim()); if (!use.length) return; const r = await run({ type: 'slides', text: base, plan: use, wish, lang: clang }); if (r) { slides = (r.slides as Omit<Slide, 'keep'>[]).map(s => ({ ...s, keep: true })); render(); app.querySelector<HTMLElement>('#h-slides')?.focus(); } }, slides ? '' : 'primary'), 'write'));
}
function slidePart(p: HTMLElement) {
  p.appendChild(el('h2', { id: 'h-slides', tabindex: '-1' }, A('d3'))); const f = el('div', { class: 'ai-form' }); p.appendChild(f); const go = K(btn('', async () => { const r = await run({ type: 'insert', slides: slides!.filter(s => s.keep) }); if (r) { slides = null; plan = null; render(); say(A('created', { n: r.made as number })); } }, 'primary'), 'create'), cnt = () => { const n = slides!.filter(s => s.keep).length; go.textContent = A('create', { n }); go.disabled = !n || !course.open; };
  slides!.forEach((s, i) => { const c = el('section', { class: 'ai-card' }), l = el('label', { class: 'ver' }), k = K(el('input', { type: 'checkbox' }), 'k' + i), t = K(el('input', { type: 'text' }), 'st' + i), b = K(area(s.bullets.join('\n'), Math.max(2, s.bullets.length)), 'sb' + i), n = K(area(s.notes, 3), 'sn' + i); k.checked = s.keep; l.append(k, el('span', {}, A('keep', { n: i + 1 }))); c.appendChild(l); t.value = s.title; field(c, A('sT', { n: i + 1 }), t); field(c, A('sB', { n: i + 1 }), b); field(c, A('sN', { n: i + 1 }), n); c.classList.toggle('is-off', !s.keep); k.addEventListener('change', () => { s.keep = k.checked; c.classList.toggle('is-off', !s.keep); cnt(); }); t.addEventListener('input', () => { s.title = t.value; }); b.addEventListener('input', () => { s.bullets = b.value.split('\n').map(y => y.trim()).filter(Boolean); }); n.addEventListener('input', () => { s.notes = n.value; }); f.appendChild(c); });
  cnt(); f.append(el('p', { class: 'muted' }, A(course.open ? 'createdAfter' : 'noPres')), go);
}
async function pick() {
  const r = await ask({ type: 'pickDocs' }); for (const d of r.docs as { name: string; text?: string; pdf?: string; error?: string }[]) { if (d.pdf) { say(A('reading', { n: d.name })); try { d.text = await pdfText(d.pdf); } catch (e) { d.error = String((e as Error).message ?? e); } } docs.push({ name: d.name, text: d.text ?? '', error: d.error ?? (d.text?.trim() ? undefined : A('noText')) }); } say(''); render();
}
/* eslint-disable @typescript-eslint/no-explicit-any */
async function pdfText(url: string): Promise<string> {
  const at = new URL('pdf/', location.href).href, lib = (await import(/* @vite-ignore */ at + 'pdf.mjs')) as any; lib.GlobalWorkerOptions.workerSrc = at + 'pdf.worker.mjs'; const task = lib.getDocument({ url: new URL(url, location.href).href, cMapUrl: at + 'cmaps/', cMapPacked: true, isEvalSupported: false });
  try { const pdf = await task.promise; let out = ''; for (let i = 1; i <= pdf.numPages; i++) { const c = await (await pdf.getPage(i)).getTextContent(); out += c.items.map((x: any) => (x.str ?? '') + (x.hasEOL ? '\n' : '')).join('') + '\n\n'; } return out.trim(); } finally { void task.destroy(); }
}

// ------------------------------------------------------------------ rédaction
function writePanel(p: HTMLElement) {
  if (!eng!.ready) { p.appendChild(missing(() => show('engine'))); return; } const f = el('div', { class: 'ai-form' }); p.appendChild(f); const t = K(area(wText, 8), 'wt'); field(f, A('wText'), t, A('wHelp')); const info = el('div'), upd = () => info.replaceChildren(notice(eng!, chars(wText.length))); upd(); t.addEventListener('input', () => { wText = t.value; upd(); }); f.appendChild(info);
  const r = el('div', { class: 'qe-row' }); for (const k of ['reword', 'shorten', 'simplify', 'correct'] as const) r.appendChild(K(btn(A(k), async () => { if (!wText.trim()) { say(A('empty'), true); t.focus(); return; } versions = null; const x = await run({ type: 'rewrite', kind: k, text: wText }); if (x) { versions = x.versions as string[]; render(); if (!versions.length) say(A('none')); } }), k)); f.appendChild(r);
  if (versions?.length) { f.appendChild(el('h2', {}, A('versions'))); versions.forEach((v, i) => { const c = el('section', { class: 'ai-card' }); c.append(el('p', { class: 'ai-v' }, v), btn(A('copy', { n: i + 1 }), () => { const a = area(v); a.className = 'ai-hidden'; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); say(A('copied')); })); f.appendChild(c); }); }
}

onMessage(m => {
  if (answer(m)) return; if (imageMessage(m, imgHost)) { if (m.type === 'images' && !busy) render(); return; }
  switch (m.type) { case 'engine': { eng = m as unknown as Engine; render(); break; } case 'course': course = m as unknown as typeof course; if (!busy) render(); break; case 'tab': show(m.tab as Tab); break; case 'progress': say(A('step', { i: m.i as number, n: m.n as number })); break; }
});
send({ type: 'ready' });
