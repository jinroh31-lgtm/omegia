// Affichage d'une activité : cinq présentations, un seul suivi. Tout est en nœuds ; aucun HTML d'auteur n'est interprété.
import { captions, plain, rich, themeVars, type MediaRef } from '@loriot/quiz';
import { label } from './labels';
import { bins, initial, matches, mixed, sameText, numberOf, ordered, tree, type Node } from './logic';
import { modelOf, normalize, type ActivityFile, type ActivitySaved, type Item, type ModelDef } from './types';

export interface ActivityOptions { lang?: string; mediaUrl?: (ref: string) => string; saved?: ActivitySaved; onChange?: (s: ActivitySaved) => void; onDone?: () => void }
type A = Record<string, string>;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', attrs: A = {}, text?: string) { const e = document.createElement(tag); if (cls) e.className = cls; for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; }
let uid = 0;

export class ActivityView {
  readonly root: HTMLElement; readonly file: ActivityFile; readonly model: ModelDef; readonly items: Item[];
  private t; private id = 'ac' + ++uid; private seen = new Set<string>(); cur = -1; private count = h('p', 'ac-count'); private live = h('p', 'ac-sr', { 'aria-live': 'polite' });
  private body = h('div', 'ac-body'); private show: (i: number, focus: boolean) => void = () => undefined; private refresh: () => void = () => undefined; private finished = false; private won = new Set<string>();

  constructor(file: ActivityFile, private o: ActivityOptions = {}) {
    this.file = normalize(file); this.model = modelOf(this.file); this.items = ordered(this.file, this.model); this.t = label(o.lang ?? this.file.lang);
    for (const s of o.saved?.seen ?? []) if (this.items.some(i => i.id === s)) this.seen.add(s); for (const s of o.saved?.won ?? []) if (this.seen.has(s)) this.won.add(s); this.cur = Math.min(this.items.length - 1, o.saved?.cur ?? -1); this.finished = this.done;
    const r = this.root = h('section', `qz ac av-${this.model.view}${this.model.shape ? ' is-' + this.model.shape : ''}`, { 'aria-label': this.file.title || this.model.label[this.file.lang], lang: this.file.lang });
    for (const [k, v] of Object.entries(themeVars(this.file.theme ?? {}))) r.style.setProperty(k, v); const bg = this.file.theme?.image; if (bg?.ref) r.style.backgroundImage = `url("${encodeURI(this.url(bg.ref))}")`;
    const w = h('div', 'ac-wrap'), head = h('header', 'ac-head'); if (this.file.showTitle && this.file.title) head.appendChild(h('h2', '', {}, this.file.title)); head.appendChild(this.count); w.appendChild(head); if (this.file.intro.trim()) w.appendChild(rich(h('div', 'ac-intro'), this.file.intro)); w.append(this.body, this.live); r.appendChild(w);
  }
  private url(ref: string) { return (this.o.mediaUrl ?? (x => x))(ref); }
  get done() { return this.items.every(i => this.seen.has(i.id)); }
  /** Ordre imposé : seul l'élément suivant du dernier vu s'ouvre. */
  private open(i: number) { return this.file.nav === 'free' || i <= 0 || this.seen.has(this.items[i].id) || this.seen.has(this.items[i - 1].id); }
  private size = new ResizeObserver(() => this.root.classList.toggle('is-narrow', this.root.offsetWidth < 680));
  start() {
    this.size.observe(this.root);
    ({ toggle: () => this.toggles(), tabs: () => this.tabs(), cards: () => this.cards(), guided: () => this.guided(), gallery: () => this.gallery(), sort: () => this.sorting(), game: () => this.game(), sim: () => this.sim(), page: () => this.page() })[this.model.view]();
    if (this.cur >= 0 && !['gallery', 'sort', 'game', 'sim', 'page'].includes(this.model.view)) this.go(this.cur, false); else if (this.items.length && ['tabs', 'guided'].includes(this.model.view)) this.go(0, false); this.progress();
  }
  dispose() { this.size.disconnect(); this.eye?.disconnect(); for (const m of Array.from(this.root.querySelectorAll('audio, video')) as HTMLMediaElement[]) { m.pause(); m.removeAttribute('src'); } this.root.remove(); }
  /** Ouvre un élément ; vrai si l'activité l'a pris en charge. */
  go(i: number, focus = true) { if (i < 0 || i >= this.items.length || !this.open(i)) return false; this.show(i, focus); this.mark(i); return true; }
  /** Précédent et Suivant du module (I-45). */
  advance(d: 1 | -1) { return this.go(this.cur + d); }
  private mark(i: number) { this.cur = i; this.seen.add(this.items[i].id); this.progress(); this.o.onChange?.({ cur: this.cur, seen: [...this.seen], ...(this.won.size ? { won: [...this.won] } : {}) }); if (this.done && !this.finished) { this.finished = true; this.live.textContent = this.t('all'); this.o.onDone?.(); } }
  private progress() { const n = this.items.length, k = this.items.filter(i => this.seen.has(i.id)).length; this.count.textContent = k === n && n ? '✓ ' + this.t('all') : this.t('seen', { k, n }); this.count.classList.toggle('is-done', k === n && n > 0); this.refresh(); }
  private lock(b: HTMLElement, i: number) { const ok = this.open(i); if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); b.classList.toggle('is-seen', this.seen.has(this.items[i].id)); b.title = ok ? '' : this.t('later'); }

  // ------------------------------------------------------------------ contenu d'un élément (F-098)
  private media(m: MediaRef) {
    const f = h('figure', `ac-m is-${m.kind}`);
    if (m.kind === 'image') f.appendChild(h('img', '', { src: this.url(m.ref), alt: m.alt ?? '' })); else { f.appendChild(h(m.kind, '', { src: this.url(m.ref), controls: '', preload: 'metadata', ...(m.kind === 'video' ? { playsinline: '' } : {}) })); if (m.cues?.length) f.append(...captions(f.lastElementChild as HTMLMediaElement, m.cues, this.t('captions'))); if (m.alt?.trim()) { const d = h('details'); d.append(h('summary', '', {}, this.t('transcript')), rich(h('div'), m.alt)); f.appendChild(d); } }
    return f;
  }
  private content(i: Item, media = true) { const c = h('div', 'ac-c'); if (media && i.media) c.appendChild(this.media(i.media)); if (i.text.trim()) c.appendChild(rich(h('div', 'ac-t'), i.text)); c.classList.toggle('has-m', !!(media && i.media) && !!i.text.trim() && i.media!.kind !== 'audio'); return c; }
  private title(i: Item) { return i.title.trim() ? plain(i.title) : '…'; }
  private stop(host: Element) { for (const m of Array.from(host.querySelectorAll('audio, video')) as HTMLMediaElement[]) m.pause(); }
  private searchBox(apply: (q: string) => number) {
    if (!this.model.searchFrom || this.items.length < this.model.searchFrom) return null; const w = h('div', 'ac-search', { role: 'search' }), i = h('input', 'qz-input', { type: 'search', id: this.id + 'q', autocomplete: 'off' }), s = h('p', 'ac-res', { role: 'status' });
    i.addEventListener('input', () => { const q = i.value.trim(), n = apply(q); s.textContent = !q ? '' : n ? this.t('results', { n }) : this.t('none', { q }); }); i.addEventListener('keydown', e => e.stopPropagation()); w.append(h('label', '', { for: i.id }, this.t('search')), i, s); return w;
  }

  // ------------------------------------------------------------------ volets, lexique, niveaux
  private toggles() {
    const btns: HTMLButtonElement[] = [], regs: HTMLElement[] = [], lines: HTMLElement[] = [], heads = new Map<string, HTMLElement>(), m = this.model;
    const line = (i: number, host: HTMLElement, node?: Node) => {
      const it = this.items[i], b = h('button', 'ac-b', { type: 'button', 'aria-expanded': 'false', 'aria-controls': `${this.id}r${i}`, id: `${this.id}b${i}` }), r = h('div', 'ac-r', { id: `${this.id}r${i}`, role: 'region', 'aria-labelledby': b.id }), w = h('div', 'ac-i'), H = h(node?.depth ? 'h4' : 'h3');
      if (!m.sort && !m.tree && this.file.numbering !== 'none') b.appendChild(h('span', 'ac-n', {}, numberOf(i, this.file.numbering))); b.appendChild(h('span', 'ac-l', {}, this.title(it))); if (node) b.appendChild(h('span', 'ac-sr', {}, ', ' + this.t('level', { l: node.depth + 1, k: node.pos, n: node.size }))); b.appendChild(h('span', 'ac-chev', { 'aria-hidden': 'true' }));
      r.hidden = true; r.appendChild(this.content(it)); H.appendChild(b); w.append(H, r); host.appendChild(w); btns[i] = b; regs[i] = r; lines[i] = w;
      b.addEventListener('click', () => { if (r.hidden) this.go(i); else { r.hidden = true; b.setAttribute('aria-expanded', 'false'); this.stop(r); } });
    };
    const box = h('div', 'ac-list');
    if (m.tree) { const put = (l: Node[], host: HTMLElement) => { const u = h('ul', 'ac-tree'); for (const n of l) { const li = h('li'); line(n.index, li, n); if (n.children.length) put(n.children, li); u.appendChild(li); } host.appendChild(u); }; put(tree(this.items), box); }
    else this.items.forEach((it, i) => { if (m.sort) { const k = initial(it.title); if (!heads.has(k)) { const g = h('p', 'ac-init', { tabindex: '-1' }, k === '#' ? this.t('other') : k); heads.set(k, g); box.appendChild(g); } } line(i, box); });
    const s = this.searchBox(q => { let n = 0; this.items.forEach((it, i) => { const ok = !q || matches(it, q); lines[i].hidden = !ok; if (m.tree) lines[i].parentElement!.classList.toggle('is-off', !ok); if (ok) n++; }); for (const [k, g] of heads) g.hidden = !this.items.some((it, i) => initial(it.title) === k && !lines[i].hidden); return n; }); if (s) this.body.appendChild(s);
    if (heads.size > 3) { const nav = h('nav', 'ac-az', { 'aria-label': this.t('initials') }); for (const [k, g] of heads) { const b = h('button', '', { type: 'button', ...(k === '#' ? { 'aria-label': this.t('other') } : {}) }, k); b.addEventListener('click', () => { if (g.hidden) return; g.focus(); g.scrollIntoView({ block: 'start' }); }); nav.appendChild(b); } this.body.appendChild(nav); }
    this.body.appendChild(box); this.refresh = () => btns.forEach((b, i) => this.lock(b, i));
    this.show = (i, focus) => { regs[i].hidden = false; btns[i].setAttribute('aria-expanded', 'true'); if (focus) btns[i].focus(); };
  }

  // ------------------------------------------------------------------ onglets
  private tabs() {
    const list = h('div', 'ac-tabs', { role: 'tablist', 'aria-label': this.file.title || this.t('list') }), panel = h('div', 'ac-p', { role: 'tabpanel', tabindex: '0', id: this.id + 'p' });
    const b = this.items.map((it, i) => { const x = h('button', '', { type: 'button', role: 'tab', id: `${this.id}t${i}`, 'aria-controls': panel.id, 'aria-selected': 'false', tabindex: '-1' }, this.title(it)); x.addEventListener('click', () => this.go(i)); x.addEventListener('keydown', e => { const n = this.items.length, k = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key]; if (k === undefined) return; e.preventDefault(); e.stopPropagation(); this.go((k + n) % n); }); list.appendChild(x); return x; });
    this.body.append(list, panel); this.refresh = () => b.forEach((x, i) => this.lock(x, i));
    this.show = (i, focus) => { b.forEach((x, k) => { x.setAttribute('aria-selected', String(k === i)); x.tabIndex = k === i ? 0 : -1; }); panel.setAttribute('aria-labelledby', b[i].id); panel.replaceChildren(this.content(this.items[i])); if (focus) b[i].focus(); b[i].scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
  }

  // ------------------------------------------------------------------ cartes à retourner
  private cards() {
    const g = h('ul', 'ac-cards'), turn: ((on: boolean, focus: boolean) => void)[] = [], fronts: HTMLElement[] = [];
    this.items.forEach((it, i) => {
      const li = h('li', 'ac-card'), f = h('button', 'ac-front', { type: 'button', 'aria-expanded': 'false', 'aria-controls': `${this.id}k${i}` }), back = h('div', 'ac-back', { id: `${this.id}k${i}`, role: 'group', 'aria-label': this.title(it) }), again = h('button', 'qz-btn', { type: 'button' }, this.t('back'));
      if (it.media?.kind === 'image') f.appendChild(h('img', '', { src: this.url(it.media.ref), alt: it.media.alt ?? '' })); f.appendChild(h('span', 'ac-l', {}, this.title(it))); back.hidden = true; back.append(h('p', 'ac-mini', {}, this.title(it)), this.content(it, it.media?.kind !== 'image'), again);
      turn[i] = (on, focus) => { f.hidden = on; back.hidden = !on; f.setAttribute('aria-expanded', String(on)); li.classList.toggle('is-on', on); if (!on) this.stop(back); if (focus) (on ? again : f).focus(); }; f.addEventListener('click', () => this.go(i)); again.addEventListener('click', () => turn[i](false, true)); fronts[i] = f; li.append(f, back); g.appendChild(li);
    });
    this.body.appendChild(g); this.refresh = () => fronts.forEach((b, i) => this.lock(b, i)); this.show = (i, focus) => turn[i](true, focus);
  }

  // ------------------------------------------------------------------ parcours guidé : étapes, cycle, image commentée, frise
  private guided() {
    const shape = this.model.shape!, n = this.items.length, word = ({ line: 'step', ring: 'step', image: 'mark', axis: 'event' } as const)[shape], map = h('div', 'ac-map'), panel = h('div', 'ac-p', { role: 'group' }), btns: HTMLButtonElement[] = [];
    const list = h(shape === 'image' ? 'ul' : 'ol', 'ac-dots', { 'aria-label': this.t('list') });
    this.items.forEach((it, i) => {
      const li = h('li'), num = numberOf(i, shape === 'image' && this.file.numbering === 'none' ? 'num' : this.file.numbering), b = h('button', 'ac-d', { type: 'button' }), name = h('span', 'ac-sr', {}, this.t(word, { k: i + 1, n }) + (it.group?.trim() && shape === 'axis' ? `, ${it.group.trim()}` : '') + ' : '), dot = h('span', shape === 'axis' ? 'ac-when' : 'ac-n', shape === 'axis' && it.when?.trim() ? {} : { 'aria-hidden': 'true' }, shape === 'axis' ? it.when?.trim() || num || '•' : num || '•');
      if (shape === 'axis' && it.group?.trim() && it.group.trim() !== this.items[i - 1]?.group?.trim()) li.appendChild(h('p', 'ac-per', { 'aria-hidden': 'true' }, it.group.trim()));
      b.append(name, dot, h('span', shape === 'image' ? 'ac-sr' : 'ac-l', {}, this.title(it)));
      if (shape === 'ring') { const a = (2 * Math.PI * i) / n - Math.PI / 2; li.style.setProperty('--x', `${50 + 40 * Math.cos(a)}%`); li.style.setProperty('--y', `${50 + 40 * Math.sin(a)}%`); }
      if (shape === 'image') { li.style.left = `${100 * (it.x ?? 0.5)}%`; li.style.top = `${100 * (it.y ?? 0.5)}%`; }
      b.addEventListener('click', () => this.go(i)); li.appendChild(b); list.appendChild(li); btns.push(b);
    });
    if (shape === 'image') { const f = h('div', 'ac-img'); if (this.file.image) f.appendChild(h('img', '', { src: this.url(this.file.image.ref), alt: this.file.image.alt ?? '' })); f.appendChild(list); map.appendChild(f); } else map.appendChild(list);
    this.body.append(map, panel); this.refresh = () => { btns.forEach((b, i) => this.lock(b, i)); const nx = panel.querySelector<HTMLElement>('.ac-next'); if (nx) nx.hidden = shape !== 'ring' && this.cur >= n - 1; };
    this.show = (i, focus) => {
      const it = this.items[i], H = h('h3', '', { tabindex: '-1' }), foot = h('div', 'ac-foot'), pos = h('p', 'ac-pos', {}, this.t(word, { k: i + 1, n })); btns.forEach((b, k) => { if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
      H.append(h('span', 'ac-sr', {}, this.t(word, { k: i + 1, n }) + (it.group?.trim() && shape === 'axis' ? `, ${it.group.trim()}` : '') + ' : '), this.title(it)); const p = h('button', 'qz-btn', { type: 'button' }, this.t('prev')), x = h('button', 'qz-btn is-main ac-next', { type: 'button' }, this.t('next')), wrap = shape === 'ring' && n > 1;
      p.disabled = i === 0 && !(wrap && this.done); x.hidden = !wrap && i === n - 1; p.addEventListener('click', () => this.go((i - 1 + n) % n)); x.addEventListener('click', () => this.go((i + 1) % n)); foot.append(p, pos, x);
      panel.replaceChildren(...(shape === 'axis' && (it.when?.trim() || it.group?.trim()) ? [h('p', 'ac-mini', {}, [it.group?.trim(), it.when?.trim()].filter(Boolean).join(' · '))] : []), H, this.content(it), ...(n > 1 ? [foot] : [])); panel.setAttribute('aria-label', this.title(it));
      if (focus) H.focus({ preventScroll: true }); if (shape === 'axis' || shape === 'line') { const d = btns[i].parentElement!; map.scrollTo({ left: d.offsetLeft - map.clientWidth / 2 + d.offsetWidth / 2 }); }
    };
  }

  // ------------------------------------------------------------------ tri par catégories (F-216)
  private sorting() {
    const names = bins(this.items), say = h('p', 'ac-say', { role: 'status' }, this.t('sortHelp')), pool = h('ul', 'ac-pool', { 'aria-label': this.t('toSort') }), boxes = h('div', 'ac-bins', { role: 'group', 'aria-label': this.t('bins') }), cards = new Map<number, HTMLElement>(), into = new Map<string, HTMLElement>(), puts: HTMLButtonElement[] = []; let held = -1;
    const hold = (i: number) => { held = i; for (const [k, c] of cards) c.querySelector('button')!.setAttribute('aria-pressed', String(k === i)); for (const b of puts) b.disabled = i < 0; };
    const place = (i: number, focus: boolean) => {
      const it = this.items[i], c = cards.get(i); if (!c) return; cards.delete(i); c.remove(); const li = h('li', 'ac-in'), d = it.text.trim() || it.media ? h('details') : null; if (d) { d.append(h('summary', '', {}, this.title(it)), this.content(it)); li.appendChild(d); } else li.textContent = this.title(it); into.get(it.group?.trim() ?? '')?.appendChild(li); hold(-1); pool.hidden = !cards.size;
      if (focus) (pool.querySelector<HTMLElement>('button') ?? say).focus();
    };
    const drop = (i: number, b: string) => { const it = this.items[i]; if (!cards.has(i)) return; const ok = it.group?.trim() === b; say.classList.toggle('is-bad', !ok); say.textContent = this.t(ok ? 'well' : 'wrong', { t: this.title(it), b }); if (ok) { place(i, true); this.mark(i); } else { const c = cards.get(i)!; c.classList.remove('is-no'); void c.offsetWidth; c.classList.add('is-no'); } };
    for (const it of mixed(this.items, this.file.id)) {
      const i = this.items.indexOf(it), li = h('li'), b = h('button', 'ac-tag', { type: 'button', 'aria-pressed': 'false' }); if (it.media?.kind === 'image') b.appendChild(h('img', '', { src: this.url(it.media.ref), alt: it.media.alt ?? '', draggable: 'false' })); b.appendChild(h('span', '', {}, this.title(it))); li.draggable = true;
      li.addEventListener('dragstart', e => { hold(i); e.dataTransfer?.setData('text/plain', it.id); }); b.addEventListener('click', () => hold(held === i ? -1 : i)); li.appendChild(b); pool.appendChild(li); cards.set(i, li);
    }
    for (const n of names) { const s = h('section', 'ac-bin', { 'aria-label': n }), u = h('ul'), b = h('button', 'qz-btn', { type: 'button', 'aria-label': this.t('putIn', { b: n }) }, '↓'); b.disabled = true; b.title = this.t('putIn', { b: n }); b.addEventListener('click', () => { if (held >= 0) drop(held, n); }); puts.push(b); const H = h('div', 'ac-bh'); H.append(h('h3', '', {}, n), b); s.append(H, u); into.set(n, u); s.addEventListener('dragover', e => { if (held >= 0) { e.preventDefault(); s.classList.add('is-over'); } }); s.addEventListener('dragleave', () => s.classList.remove('is-over')); s.addEventListener('drop', e => { e.preventDefault(); s.classList.remove('is-over'); if (held >= 0) drop(held, n); }); boxes.appendChild(s); }
    say.tabIndex = -1; this.body.append(say, pool, boxes); this.items.forEach((it, i) => { if (this.seen.has(it.id)) place(i, false); }); this.show = i => place(i, false);
  }

  // ------------------------------------------------------------------ jeu à points par thèmes (F-216) : l'apprenant juge sa réponse
  private game() {
    const pts = (i: Item) => i.points ?? 100, total = this.items.reduce((n, i) => n + pts(i), 0), names = [...new Set(this.items.map(i => i.group?.trim() ?? ''))], board = h('div', 'ac-board'), one = h('div', 'ac-p'), score = h('p', 'ac-score', { role: 'status' }), cells: HTMLButtonElement[] = []; one.hidden = true;
    for (const g of names) { const c = h('section', 'ac-col', g ? { 'aria-label': g } : {}); if (g) c.appendChild(h('h3', '', {}, g)); this.items.map((it, i) => ({ it, i })).filter(x => (x.it.group?.trim() ?? '') === g).sort((a, b) => pts(a.it) - pts(b.it)).forEach(({ it, i }) => { const b = h('button', 'ac-pt', { type: 'button' }, String(pts(it))); b.addEventListener('click', () => this.show(i, true)); cells[i] = b; c.appendChild(b); }); board.appendChild(c); }
    this.refresh = () => { score.textContent = this.t('score', { k: this.items.filter(i => this.won.has(i.id)).reduce((n, i) => n + pts(i), 0), n: total }); this.items.forEach((it, i) => { const p = this.seen.has(it.id), w = this.won.has(it.id), b = cells[i]; b.textContent = (w ? '✓ ' : p ? '– ' : '') + pts(it); b.classList.toggle('is-won', w); b.classList.toggle('is-played', p); b.setAttribute('aria-label', this.t('cell', { g: it.group?.trim() || this.t('item', { k: i + 1, n: this.items.length }), n: pts(it) }) + (p ? ', ' + this.t('played') : '')); }); };
    const back = (i: number) => { this.stop(one); one.hidden = true; board.hidden = false; const k = cells.findIndex((_, j) => !this.seen.has(this.items[j].id)); (cells[k < 0 ? i : k]).focus(); };
    this.show = (i, focus) => {
      const it = this.items[i], H = h('h3', '', { tabindex: '-1' }, this.title(it)), a = h('div', 'ac-ans'), ask = h('button', 'qz-btn is-main', { type: 'button' }, this.t('reveal')), out = h('button', 'qz-btn', { type: 'button' }, this.t('board')), foot = h('div', 'ac-foot'); a.hidden = true; if (it.text.trim()) a.appendChild(rich(h('div', 'ac-t'), it.text));
      const judge = (ok: boolean) => { if (ok) this.won.add(it.id); else this.won.delete(it.id); this.mark(i); back(i); }, yes = h('button', 'qz-btn is-main', { type: 'button' }, `${this.t('knew')} (+${pts(it)})`), no = h('button', 'qz-btn', { type: 'button' }, this.t('missed')); yes.addEventListener('click', () => judge(true)); no.addEventListener('click', () => judge(false)); out.addEventListener('click', () => back(i));
      ask.addEventListener('click', () => { a.hidden = false; foot.replaceChildren(no, yes); yes.focus(); }); foot.append(out, ask); one.replaceChildren(h('p', 'ac-mini', {}, [it.group?.trim(), this.t('points', { n: pts(it) })].filter(Boolean).join(' · ')), H, ...(it.media ? [this.media(it.media)] : []), a, foot); board.hidden = true; one.hidden = false; if (focus) H.focus();
    };
    this.body.append(score, board, one);
  }

  // ------------------------------------------------------------------ simulation d'un logiciel à partir de captures d'écran (F-216)
  private sim() {
    const one = h('div', 'ac-sim'), n = this.items.length; this.body.appendChild(one);
    const end = () => { const H = h('h3', '', { tabindex: '-1' }, this.t('simDone')), b = h('button', 'qz-btn is-main', { type: 'button' }, this.t('restart')); b.addEventListener('click', () => this.show(0, true)); const p = h('div', 'ac-p'); p.append(H, b); one.replaceChildren(p); H.focus(); };
    this.show = (i, focus) => {
      const it = this.items[i], z = it.zone ?? { x: 0, y: 0, w: 1, h: 1 }, typed = !!it.expect?.trim(), H = h('h3', '', { tabindex: '-1' }, this.title(it)), say = h('p', 'ac-say', { role: 'status' }, this.t(typed ? 'typeHere' : 'simHelp')), box = h('div', 'ac-img ac-shot'), help = h('button', 'qz-btn', { type: 'button' }, this.t('showMe')), foot = h('div', 'ac-foot');
      const no = (k: 'notHere' | 'notThat') => { say.classList.add('is-bad'); say.textContent = it.text.trim() ? plain(it.text) : this.t(k); }, yes = () => { this.mark(i); if (i + 1 < n) this.show(i + 1, true); else end(); };
      if (it.media?.kind === 'image') box.appendChild(h('img', '', { src: this.url(it.media.ref), alt: it.media.alt ?? '', draggable: 'false' }));
      const spot = typed ? h('input', 'ac-zone', { type: 'text', 'aria-label': this.t('field'), autocomplete: 'off', spellcheck: 'false' }) : h('button', 'ac-zone', { type: 'button', 'aria-label': this.t('zone') }); Object.assign(spot.style, { left: `${100 * z.x}%`, top: `${100 * z.y}%`, width: `${100 * z.w}%`, height: `${100 * z.h}%` });
      if (typed) spot.addEventListener('keydown', e => { e.stopPropagation(); if ((e as KeyboardEvent).key !== 'Enter') return; if (sameText((spot as HTMLInputElement).value, it.expect!)) yes(); else no('notThat'); }); else spot.addEventListener('click', e => { e.stopPropagation(); yes(); });
      spot.addEventListener('click', e => e.stopPropagation()); box.addEventListener('click', () => no('notHere')); help.addEventListener('click', () => { spot.classList.add('is-shown'); spot.focus(); }); box.appendChild(spot); foot.append(h('p', 'ac-pos', {}, this.t('screen', { k: i + 1, n })), help); one.replaceChildren(H, say, box, foot); if (focus) H.focus();
    };
    if (n) { if (this.done) end(); else this.show(Math.max(0, this.items.findIndex(i => !this.seen.has(i.id))), false); }
  }

  // ------------------------------------------------------------------ page à faire défiler (F-215) : un bloc est lu quand sa fin a été à l'écran
  private eye: IntersectionObserver | null = null;
  private page() {
    const box = h('div', 'ac-page'), ends: HTMLElement[] = [], blocks: HTMLElement[] = [], bar = h('div', 'ac-pbar', { role: 'progressbar', 'aria-label': this.t('read'), 'aria-valuemin': '0', 'aria-valuemax': '100' }), fill = h('span'); bar.appendChild(fill);
    this.items.forEach((it, i) => {
      const s = h('section', 'ac-block'), end = h('span', 'ac-end', { 'aria-hidden': 'true' }); if (it.title.trim()) { const H = h('h3', '', { tabindex: '-1', id: `${this.id}g${i}` }, this.title(it)); s.setAttribute('aria-labelledby', H.id); s.appendChild(H); }
      const c = this.content(it); c.classList.remove('has-m'); if (c.childElementCount) s.appendChild(c); s.appendChild(end); box.appendChild(s); ends.push(end); blocks.push(s);
    });
    this.body.append(bar, box); this.refresh = () => { const p = this.items.length ? Math.round(100 * this.items.filter(i => this.seen.has(i.id)).length / this.items.length) : 0; fill.style.width = `${p}%`; bar.setAttribute('aria-valuenow', String(p)); };
    // une image pas encore chargée laisserait croire que tout tient à l'écran : l'observation commence quand elles sont prêtes
    const pics = Array.from(box.querySelectorAll('img')).filter(x => !x.complete).map(x => new Promise(ok => { x.addEventListener('load', ok); x.addEventListener('error', ok); }));
    void Promise.all(pics).then(() => { if (!this.root.isConnected) return; this.eye = new IntersectionObserver(l => { for (const e of l) if (e.isIntersecting) { const i = ends.indexOf(e.target as HTMLElement); if (!this.seen.has(this.items[i].id)) this.mark(i); this.eye?.unobserve(e.target); } }, { threshold: 0 }); for (const [i, e] of ends.entries()) if (!this.seen.has(this.items[i].id)) this.eye.observe(e); });
    this.show = (i, focus) => { blocks[i].scrollIntoView({ block: 'start' }); if (focus) blocks[i].querySelector<HTMLElement>('h3')?.focus({ preventScroll: true }); }; if (this.cur > 0) requestAnimationFrame(() => this.show(this.cur, false));
  }

  // ------------------------------------------------------------------ galerie
  private gallery() {
    const g = h('ul', 'ac-grid'), list = h('div', 'ac-glist'), one = h('div', 'ac-p'), cells: HTMLElement[] = [], btns: HTMLButtonElement[] = []; one.hidden = true;
    this.items.forEach((it, i) => {
      const li = h('li'), b = h('button', 'ac-cell', { type: 'button' }), th = h('span', 'ac-th'); if (it.media?.kind === 'image') th.appendChild(h('img', '', { src: this.url(it.media.ref), alt: it.media.alt ?? '', loading: 'lazy' })); else if (it.media?.kind === 'video') { const v = h('video', '', { src: this.url(it.media.ref) + '#t=0.1', preload: 'metadata', muted: '', playsinline: '', tabindex: '-1', 'aria-hidden': 'true' }); v.muted = true; th.appendChild(v); } if (it.media && it.media.kind !== 'image') th.classList.add('is-play');
      b.append(th, h('span', 'ac-l', {}, this.title(it))); b.addEventListener('click', () => this.go(i)); li.appendChild(b); g.appendChild(li); cells.push(li); btns.push(b);
    });
    const s = this.searchBox(q => { let n = 0; this.items.forEach((it, i) => { const ok = !q || matches(it, q); cells[i].hidden = !ok; if (ok) n++; }); return n; }); if (s) list.appendChild(s); list.appendChild(g); this.body.append(list, one); this.refresh = () => btns.forEach((b, i) => this.lock(b, i));
    const near = (i: number, d: 1 | -1) => { for (let k = i + d; k >= 0 && k < cells.length; k += d) if (!cells[k].hidden) return k; return -1; };
    this.show = (i, focus) => {
      const it = this.items[i], H = h('h3', '', { tabindex: '-1' }, this.title(it)), foot = h('div', 'ac-foot'), a = near(i, -1), z = near(i, 1), back = h('button', 'qz-btn', { type: 'button' }, '← ' + this.t('gallery')), p = h('button', 'qz-btn', { type: 'button' }, this.t('prev')), x = h('button', 'qz-btn is-main', { type: 'button' }, this.t('next')); p.disabled = a < 0; x.disabled = z < 0; p.addEventListener('click', () => this.go(a)); x.addEventListener('click', () => this.go(z));
      back.addEventListener('click', () => { this.stop(one); one.hidden = true; list.hidden = false; btns[i].focus(); }); foot.append(p, h('p', 'ac-pos', {}, this.t('item', { k: i + 1, n: this.items.length })), x); this.stop(one); one.replaceChildren(back, H, this.content(it), foot); list.hidden = true; one.hidden = false; if (focus) H.focus();
    };
  }
}
