// Commun aux pages d'assistance : demandes numérotées à l'application, annonce de ce qui part, avancement.
import { el, send } from './bridge';
import { A } from './ai-labels';

export type Msg = Record<string, unknown>;
export interface Engine { ready: boolean; local: boolean; host: string; model: string; hasKey: boolean; settings: { mode: 'none' | 'local' | 'service'; api: string; url: string; model: string }; presets: { id: string; mode: string; api: string; url: string }[] }
let n = 0; const wait = new Map<number, (m: Msg) => void>();
export const ask = (m: Msg) => new Promise<Msg>(r => { const id = ++n; wait.set(id, r); send({ ...m, id }); });
/** Vrai si le message était une réponse attendue. */
export function answer(m: Msg): boolean { if (m.type !== 'r') return false; const f = wait.get(m.id as number); wait.delete(m.id as number); f?.(m); return true; }
export const btn = (t: string, f: () => void, cls = '', label = '') => { const b = el('button', { type: 'button', ...(cls ? { class: cls } : {}), ...(label ? { 'aria-label': label, title: label } : {}) }, t); b.addEventListener('click', f); return b; };
let fid = 0; export function field<T extends HTMLElement>(p: HTMLElement, label: string, i: T, help = ''): T { i.id ||= 'ai' + ++fid; p.append(el('label', { for: i.id }, label), i); if (help) { const h = el('p', { class: 'muted', id: i.id + 'h' }, help); i.setAttribute('aria-describedby', h.id); p.appendChild(h); } return i; }
export const area = (v: string, rows = 4) => { const t = el('textarea', { rows: String(rows) }); t.value = v; return t; };
/** Ligne « voici ce qui part, et où » : toujours à côté du bouton qui envoie. */
export const notice = (e: Engine, what: string) => el('p', { class: 'ai-send' }, A(e.local ? 'willSendLocal' : 'willSend', { host: e.host, model: e.model, what }));
export const chars = (k: number) => A('chars', { n: k.toLocaleString(document.documentElement.lang) });
export const missing = (go: () => void) => { const d = el('div', { class: 'ai-need' }); d.append(el('p', {}, A('needEngine')), btn(A('setEngine'), go, 'primary')); return d; };
