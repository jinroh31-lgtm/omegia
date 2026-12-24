// Version à relire (F-214) : le relecteur note ses remarques diapositive par diapositive, puis enregistre un fichier à renvoyer. Aucun serveur.
type T = (k: string, a?: Record<string, string | number>) => string;
export interface Remark { id: string; slide: string; n: number; title: string; text: string; at: string }
export interface RemarkFile { format: 'omegia.comments'; version: 1; course: string; title: string; by: string; list: Remark[] }
function mk<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', a: Record<string, string> = {}, text?: string) { const e = document.createElement(tag); if (cls) e.className = cls; for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; }
export class ReviewPanel {
  readonly root: HTMLElement; private list = mk('ul', 'lp-rv-l'); private box = mk('textarea', 'lp-rv-t', { id: 'lp-rv-t', rows: '3' }); private by = mk('input', 'lp-rv-by', { id: 'lp-rv-by', type: 'text', autocomplete: 'name' }); private title: HTMLElement; private sum = mk('p', 'lp-rv-s', { role: 'status' }); private all: Remark[] = []; private at = { key: '', n: 0, title: '' };
  constructor(private course: string, private name: string, private t: T, o: { close: HTMLButtonElement; toggle: (on: boolean) => void; count: (n: number) => void }) {
    this.root = mk('section', 'lp-outline lp-docs lp-rv', { id: 'lp-review', 'aria-label': t('review'), hidden: '' }); this.title = mk('h2', 'lp-outline-title', { tabindex: '-1' }, t('review')); this.load();
    const add = mk('button', 'lp-rv-b', { type: 'button' }, t('review.add')), out = mk('button', 'lp-rv-b', { type: 'button' }, t('review.export')); add.addEventListener('click', () => { const text = this.box.value.trim(); if (!text) { this.box.focus(); return; } this.all.push({ id: Math.random().toString(36).slice(2, 10), slide: this.at.key, n: this.at.n, title: this.at.title, text, at: new Date().toISOString() }); this.box.value = ''; this.keep(); this.draw(); this.box.focus(); });
    out.addEventListener('click', () => { const f: RemarkFile = { format: 'omegia.comments', version: 1, course: this.course, title: this.name, by: this.by.value.trim(), list: this.all }, a = mk('a', '', { download: `${t('review.file')} - ${(this.by.value.trim() || t('review.anon')).replace(/[^\p{L}\p{N} _-]/gu, '')}.json` }); a.href = URL.createObjectURL(new Blob([JSON.stringify(f, null, 1)], { type: 'application/json' })); a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 4000); this.sum.textContent = t('review.exported'); });
    this.by.addEventListener('input', () => this.keep()); this.draw = this.draw.bind(this); this.changed = o.count; const l1 = mk('label', '', { for: 'lp-rv-by' }, t('review.name')), l2 = mk('label', '', { for: 'lp-rv-t' }, t('review.text'));
    this.root.append(this.title, o.close, l1, this.by, l2, this.box, add, this.list, out, this.sum); this.root.addEventListener('click', e => e.stopPropagation()); this.root.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') o.toggle(false); }); this.draw();
  }
  private changed: (n: number) => void = () => undefined;
  private key() { return `omegia:relecture:${this.course}`; }
  private load() { try { const x = JSON.parse(localStorage.getItem(this.key()) ?? 'null') as { by: string; list: Remark[] } | null; if (x && Array.isArray(x.list)) { this.all = x.list; this.by.value = x.by ?? ''; } } catch { /* stockage indisponible : les remarques vivent le temps de la page */ } }
  private keep() { try { localStorage.setItem(this.key(), JSON.stringify({ by: this.by.value, list: this.all })); } catch { this.sum.textContent = this.t('review.noStore'); } }
  private draw() {
    this.list.replaceChildren(...this.all.filter(r => r.slide === this.at.key).map(r => { const li = mk('li'), x = mk('button', 'lp-rv-x', { type: 'button', 'aria-label': this.t('review.del', { t: r.text.slice(0, 40) }) }, '✕'); x.addEventListener('click', () => { this.all = this.all.filter(y => y !== r); this.keep(); this.draw(); this.box.focus(); }); li.append(mk('p', '', {}, r.text), x); return li; }));
    this.sum.textContent = this.t('review.count', { n: this.all.length }); this.changed(this.all.length);
  }
  set(key: string, n: number, title: string) { this.at = { key, n, title }; this.title.textContent = this.t('review.slide', { n }); this.draw(); }
  open(on: boolean) { this.root.hidden = !on; if (on) this.box.focus(); }
}
