// Règles communes aux fenêtres « Documents » et « Page web », et petites fabriques.
import { el } from './bridge';
export const isUrl = (u: string) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && !!x.hostname; } catch { return false; } };
/** « www.exemple.fr/page » → « https://www.exemple.fr/page ». */
export const tidy = (u: string) => { const t = u.trim(); return t && !/^[a-z][a-z0-9+.-]*:/i.test(t) && /^[^\s/]+\.[a-z]{2,}([/?#:]|$)/i.test(t) ? 'https://' + t : t; };
/** Un code qui ne contient qu'un cadre vers une page en ligne vaut cette adresse : il gagne à être montré directement. */
export function onlyFrame(code: string): string | null {
  const d = new DOMParser().parseFromString(code, 'text/html'), f = d.querySelectorAll('iframe'); if (f.length !== 1 || d.querySelector('script, object, embed, form, style, link')) return null; let u = f[0].getAttribute('src') ?? ''; if (u.startsWith('//')) u = 'https:' + u; f[0].remove(); return isUrl(u) && !d.body.textContent!.trim() && !d.querySelector('img, video, audio') ? u : null;
}
export const uid = (p: string) => p + Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('');
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export interface Box { x: number; y: number; w: number; h: number }
/** Cadre gardé entier dans la diapositive. */
export const inside = (b: Box): Box => { const r = (n: number) => Math.round(n * 100) / 100, w = clamp(b.w, 4, 100), h = clamp(b.h, 4, 100); return { x: r(clamp(b.x, 0, 100 - w)), y: r(clamp(b.y, 0, 100 - h)), w: r(w), h: r(h) }; };
let down = false, later: (() => void)[] = []; const flush = () => window.setTimeout(() => { down = false; const l = later; later = []; l.forEach(f => f()); }, 0);
document.addEventListener('pointerdown', () => { down = true; }, true); for (const e of ['pointerup', 'pointercancel']) document.addEventListener(e, flush, true);
/** Quitter un champ : la fenêtre n'est redessinée qu'une fois le clic fini, ou le curseur arrivé dans le champ suivant ; sinon l'un ou l'autre se perdrait. */
export const calm = (f: () => void) => { if (down) later.push(f); else window.setTimeout(f, 0); };
let ro = false; export const setRo = (v: boolean) => { ro = v; };
export function btn(t: string, fn: () => void, o: { k?: string; label?: string; cls?: string; off?: boolean; free?: boolean } = {}) { const b = el('button', { type: 'button', ...(o.cls ? { class: o.cls } : {}), ...(o.label ? { 'aria-label': o.label, title: o.label } : {}) }, t); b.dataset.k = o.k ?? t; b.disabled = !!o.off || (ro && !o.free); b.addEventListener('click', fn); return b; }
let seq = 0; export function field(h: HTMLElement, label: string, i: HTMLElement, help = '') { i.id ||= 'at' + ++seq; const w = el('div', { class: 'lk-f' }); w.append(el('label', { for: i.id }, label), i); if (help) { const x = el('p', { class: 'muted', id: i.id + 'h' }, help); i.setAttribute('aria-describedby', x.id); w.appendChild(x); } h.appendChild(w); return i; }
export function text(k: string, v: string, set: (v: string) => void, o: { ph?: string; type?: string; min?: number; max?: number; label?: string } = {}) { const i = el('input', { type: o.type ?? 'text', ...(o.ph ? { placeholder: o.ph } : {}), ...(o.min !== undefined ? { min: String(o.min) } : {}), ...(o.max !== undefined ? { max: String(o.max) } : {}), ...(o.label ? { 'aria-label': o.label } : {}) }); i.dataset.k = k; i.value = v; i.disabled = ro; i.addEventListener('input', () => set(i.value)); return i; }
/** Annuler et rétablir sur un instantané ; une même frappe ne compte qu'une fois. */
export class Steps<T> { past: string[] = []; future: string[] = []; private key = ''; private at = 0; constructor(private get: () => T, private put: (d: T) => void) {} mark(key = '') { const n = Date.now(); if (!key || key !== this.key || n - this.at > 1500) { this.past.push(JSON.stringify(this.get())); if (this.past.length > 200) this.past.shift(); } this.key = key; this.at = n; this.future.length = 0; } undo() { this.go(this.past, this.future); } redo() { this.go(this.future, this.past); } private go(a: string[], b: string[]) { if (!a.length || ro) return; b.push(JSON.stringify(this.get())); this.key = ''; this.put(JSON.parse(a.pop()!) as T); } }
export const refocus = (root: HTMLElement, k: string | undefined) => { if (k) Array.from(root.querySelectorAll<HTMLElement>('[data-k]')).find(x => x.dataset.k === k)?.focus({ preventScroll: true }); };
