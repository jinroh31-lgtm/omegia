// Sous-titres d'un son ou d'une vidéo de quiz ou d'activité (F-203) : saisie, transcription locale, import et export WebVTT.
import { cuesFromWords, parseVtt, writeVtt } from '@loriot/narration';
import { cueAt, type MediaCue, type MediaRef } from '@loriot/quiz';
import { el, send } from './bridge';
import { speechAnswer, TR, transcribeDialog } from './transcribe';

const FR = {
  open: 'Sous-titres…', none: 'Aucun sous-titre.', count: '{n} sous-titre(s).', title: 'Sous-titres', add: 'Ajouter à cet instant', help: 'Lancez la lecture, puis ajoutez un sous-titre au moment voulu. Une ligne dans le texte fait une ligne à l’écran.', from: 'Début', to: 'Fin', text: 'Texte', play: 'Lire à partir d’ici', del: 'Supprimer', cut: 'Couper en deux', long: 'Long : plus de deux lignes à l’écran.', imp: 'Importer (WebVTT)…', exp: 'Exporter (WebVTT)…', cancel: 'Annuler', ok: 'Garder', over: 'Les sous-titres actuels seront remplacés.', got: '{n} sous-titre(s) importé(s).', errs: 'Lignes ignorées : {l}.', bad: 'Ce fichier ne contient aucun sous-titre lisible.',
};
const EN: typeof FR = {
  open: 'Captions…', none: 'No captions.', count: '{n} caption(s).', title: 'Captions', add: 'Add at this moment', help: 'Start playing, then add a caption at the right moment. One line in the text makes one line on screen.', from: 'Start', to: 'End', text: 'Text', play: 'Play from here', del: 'Delete', cut: 'Split in two', long: 'Long: more than two lines on screen.', imp: 'Import (WebVTT)…', exp: 'Export (WebVTT)…', cancel: 'Cancel', ok: 'Keep', over: 'The current captions will be replaced.', got: '{n} caption(s) imported.', errs: 'Lines ignored: {l}.', bad: 'This file holds no readable caption.',
};
const D = document.documentElement.lang.startsWith('en') ? EN : FR, C = (k: keyof typeof FR, a: Record<string, string | number> = {}) => D[k].replace(/\{(\w+)\}/g, (_, x: string) => String(a[x] ?? ''));
const btn = (t: string, f: () => void, cls = '', label = '') => { const b = el('button', { type: 'button', class: cls, ...(label ? { 'aria-label': label, title: label } : {}) }, t); b.addEventListener('click', f); return b; };
/** « 1:02,5 », « 62.5 » → ms ; null si illisible. */
export const readTime = (s: string) => { const m = /^\s*(?:(\d+):)?(\d+)(?:[.,](\d{1,3}))?\s*$/.exec(s); return m && (m[1] === undefined || Number(m[2]) < 60) ? (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000 + Number((m[3] ?? '').padEnd(3, '0')) : null; };
export const showTime = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(2).padStart(5, '0')}`.replace('.', D === FR ? ',' : '.');
const LINE = 42; export const tooLong = (t: string) => t.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / LINE)), 0) > 2;
/** Deux moitiés, coupées à la fin de phrase ou au mot le plus proche du milieu ; le temps suit la longueur du texte. */
export function split(c: MediaCue): MediaCue[] {
  const t = c.text.replace(/\n/g, ' ').trim(), mid = t.length / 2; let at = -1, best = Infinity; for (let i = 1; i < t.length - 1; i++) if (t[i] === ' ') { const d = Math.abs(i - mid) - (/[.!?…;:,]/.test(t[i - 1]) ? t.length / 5 : 0); if (d < best) { best = d; at = i; } }
  if (at < 0) return [c]; const k = Math.round(c.start + ((c.end - c.start) * at) / t.length); return [{ start: c.start, end: k, text: t.slice(0, at) }, { start: k, end: c.end, text: t.slice(at + 1) }];
}

let wait: ((t: string | null) => void) | null = null;
/** À appeler en premier dans la réception des messages ; vrai si le message concernait les sous-titres. */
export function cuesAnswer(m: Record<string, unknown>): boolean { if (m.type === 'cueText') { const f = wait; wait = null; f?.((m.text as string | null) ?? null); return true; } return speechAnswer(m); }

function layer(title: string) {
  const back = document.activeElement as HTMLElement | null, under = Array.from(document.body.children).filter(x => x instanceof HTMLElement && !x.inert && x.tagName !== 'SCRIPT') as HTMLElement[]; for (const x of under) x.inert = true; const id = 'cu' + Math.random().toString(36).slice(2), shut: (() => void)[] = [];
  const d = el('div', { class: 'qe-dlg cu-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id }), box = el('div', { class: 'cu-box' }), foot = el('div', { class: 'qe-row' }), close = () => { for (const f of shut) f(); d.remove(); for (const x of under) x.inert = false; back?.focus(); };
  d.append(el('h2', { id }, title), box, foot); d.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }); document.body.appendChild(d); return { box, foot, close, onClose: (f: () => void) => { shut.push(f); } };
}
/** Bouton et compte, à placer sous la transcription ; `keep` reçoit la liste gardée. */
export function cueBlock(h: HTMLElement, m: MediaRef, keep: (c: MediaCue[] | undefined) => void) {
  const n = m.cues?.length ?? 0, r = el('div', { class: 'qe-row' }), b = btn(C('open'), () => cueDialog(m, keep)); b.dataset.k = 'cues' + m.ref; r.append(b, el('span', { class: 'muted' }, n ? C('count', { n }) : C('none'))); h.appendChild(r);
}
function cueDialog(m: MediaRef, keep: (c: MediaCue[] | undefined) => void) {
  const d = layer(C('title')), url = '/content/' + m.ref, media = el(m.kind as 'audio' | 'video', { src: url, controls: '', preload: 'metadata' }), now = el('p', { class: 'cu-now', 'aria-hidden': 'true' }), list = el('div', { class: 'cu-list' }), st = el('p', { role: 'status', class: 'qe-calc' }); let l: MediaCue[] = (m.cues ?? []).map(c => ({ ...c }));
  const tell = (t: string, bad = false) => { st.textContent = t; st.classList.toggle('qe-warn', bad); }, at = () => Math.round(media.currentTime * 1000), live = () => { now.textContent = cueAt(l, at()); }; let raf = 0; const tick = () => { live(); raf = media.paused ? 0 : requestAnimationFrame(tick); }; media.addEventListener('play', () => { if (!raf) tick(); }); media.addEventListener('seeked', live); d.onClose(() => { media.pause(); cancelAnimationFrame(raf); });
  const draw = (focus?: MediaCue) => {
    l.sort((a, b) => a.start - b.start); list.replaceChildren(...l.map((c, i) => {
      const row = el('div', { class: 'cu-row', role: 'group', 'aria-label': `${C('title')} ${i + 1}` }), time = (k: 'start' | 'end', name: string) => { const x = el('input', { type: 'text', 'aria-label': `${name} ${i + 1}`, inputmode: 'decimal' }); x.value = showTime(c[k]); x.addEventListener('change', () => { const v = readTime(x.value); if (v === null || (k === 'end' && v <= c.start)) { x.value = showTime(c[k]); return; } const len = c.end - c.start; c[k] = v; if (c.end <= c.start) c.end = c.start + len; draw(); }); return x; };
      const t = el('textarea', { rows: '2', 'aria-label': `${C('text')} ${i + 1}` }); t.value = c.text; const side = el('div', { class: 'cu-side' }), warn = el('p', { class: 'qe-warn' }, C('long')), cut = btn(C('cut'), () => { const two = split(c); l.splice(l.indexOf(c), 1, ...two); draw(two[0]); }), size = () => { warn.hidden = cut.hidden = !tooLong(t.value); }; t.addEventListener('input', () => { c.text = t.value; size(); live(); }); size();
      side.append(btn('▶', () => { media.currentTime = c.start / 1000; void media.play().catch(() => undefined); }, 'icon', `${C('play')} ${i + 1}`), btn('✕', () => { l.splice(l.indexOf(c), 1); draw(); add.focus(); }, 'icon', `${C('del')} ${i + 1}`)); const mid = el('div'); mid.append(t, warn, cut); row.append(time('start', C('from')), time('end', C('to')), mid, side); if (c === focus) queueMicrotask(() => t.focus()); return row;
    })); live(); if (!l.length) list.appendChild(el('p', { class: 'muted' }, C('none')));
  };
  const add = btn(C('add'), () => { const s = at(), prev = l.filter(c => c.start < s && c.end > s); for (const c of prev) c.end = s; const next = Math.min(...l.filter(c => c.start > s).map(c => c.start), s + 3000), n = { start: s, end: Math.max(s + 300, next), text: '' }; l = l.filter(c => c.start !== s || c.text.trim()); l.push(n); draw(n); });
  const hear = btn(TR('go'), () => {
    media.pause(); const t = layer(TR('title')); void transcribeDialog(t, () => [{ seconds: Number.isFinite(media.duration) ? media.duration : 0, sound: async () => { try { const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await fetch(url)).arrayBuffer()), x = new Float32Array(a.length); for (let k = 0; k < a.numberOfChannels; k++) { const y = a.getChannelData(k); for (let i = 0; i < x.length; i++) x[i] += y[i] / a.numberOfChannels; } return { x, rate: a.sampleRate }; } catch { return null; } },
      done: w => { let i = 0; l = cuesFromWords(w, () => String(i++)).map(({ start, end, text }) => ({ start, end, text })); draw(); } }], h => { if (l.length) h.appendChild(el('p', { class: 'qe-warn' }, C('over'))); }, () => { const s = TR('done', { n: l.length }); setTimeout(() => { t.close(); tell(s); list.querySelector('textarea')?.focus(); }); return s; });
  });
  const imp = btn(C('imp'), () => { wait = t => { if (t === null) return; let i = 0; const r = parseVtt(t, () => String(i++)); if (!r.cues.length) { tell(C('bad'), true); return; } l = r.cues.map(({ start, end, text }) => ({ start, end, text })); draw(); tell(C('got', { n: l.length }) + (r.errors.length ? ' ' + C('errs', { l: r.errors.join(', ') }) : '')); }; send({ type: 'pickText' }); });
  const exp = btn(C('exp'), () => send({ type: 'saveText', name: C('title'), text: writeVtt(l.filter(c => c.text.trim()).map((c, i) => ({ ...c, id: String(i) }))) }));
  const tools = el('div', { class: 'qe-row cu-tools' }); tools.append(add, hear, imp, exp); d.box.append(media, now, el('p', { class: 'muted' }, C('help')), tools, list, st); draw();
  d.foot.append(btn(C('cancel'), d.close), btn(C('ok'), () => { const o = l.filter(c => c.text.trim()).map(c => ({ ...c, text: c.text.replace(/\r/g, '').replace(/\n{2,}/g, '\n').trim() })); d.close(); keep(o.length ? o : undefined); }, 'primary')); add.focus();
}
