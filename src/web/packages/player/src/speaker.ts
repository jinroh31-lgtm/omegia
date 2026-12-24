// Fiche de l'intervenant (F-061) : nom et photo dans l'en-tête, fiche complète à la demande, ou à côté de la diapositive selon la disposition.
export interface Speaker { name: string; role?: string; bio?: string; mail?: string; web?: string; photo?: string; logo?: string }
type T = (k: string, a?: Record<string, string | number>) => string;
const mk = <K extends keyof HTMLElementTagNameMap>(t: K, c = '', a: Record<string, string> = {}, x?: string) => { const e = document.createElement(t); if (c) e.className = c; for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (x !== undefined) e.textContent = x; return e; };
/** « Marie-Claire de la Tour » → « MT ». */
export const initials = (n: string) => { const w = n.trim().split(/\s+/).filter(x => /\p{L}/u.test(x)); if (!w.length) return '?'; const f = (x: string) => /\p{L}/u.exec(x)![0].toLocaleUpperCase(); return w.length === 1 ? f(w[0]) : f(w[0]) + f(w[w.length - 1]); };

export class SpeakerView {
  readonly badge: HTMLButtonElement; readonly card = mk('section', 'lp-who-card', { hidden: '', id: 'lp-who-card', tabindex: '-1' }); private who: Speaker | null = null; private beside = false;
  constructor(private t: T, private url: (r: string) => Promise<string>) {
    this.badge = mk('button', 'lp-who', { type: 'button', hidden: '', 'aria-expanded': 'false', 'aria-controls': 'lp-who-card' }); this.badge.addEventListener('click', e => { e.stopPropagation(); this.open(!!this.card.hidden); });
    this.card.addEventListener('click', e => e.stopPropagation()); this.card.addEventListener('keydown', e => { if (e.key === 'Escape' && !this.beside) { e.stopPropagation(); this.open(false); this.badge.focus(); } });
  }
  get name() { return this.who?.name ?? null; }
  /** @returns vrai si l'intervenant a changé */
  show(s: Speaker | null): boolean {
    if (s === this.who) return false; this.who = s; this.open(false); this.badge.hidden = !s || this.beside; if (!s) return true;
    this.badge.replaceChildren(this.face(s), mk('span', 'lp-who-n', {}, s.name)); this.badge.setAttribute('aria-label', this.t('speaker.open', { n: s.role ? `${s.name}, ${s.role}` : s.name })); this.badge.title = this.badge.getAttribute('aria-label')!;
    const c = this.card; c.setAttribute('aria-label', this.t('speaker', { n: s.name })); const h = mk('div', 'lp-who-h'), n = mk('div'); n.append(mk('h2', '', {}, s.name), ...(s.role ? [mk('p', 'lp-who-r', {}, s.role)] : [])); h.append(this.face(s), n); const close = mk('button', 'lp-btn lp-who-x', { type: 'button', 'aria-label': this.t('speaker.close'), title: this.t('speaker.close') }); close.appendChild(mk('span', 'lp-ico lp-ico-close', { 'aria-hidden': 'true' })); close.addEventListener('click', () => { this.open(false); this.badge.focus(); });
    c.replaceChildren(h, close); if (s.bio) for (const p of s.bio.split(/\n{2,}/)) c.appendChild(mk('p', 'lp-who-b', {}, p.trim()));
    const l = mk('ul', 'lp-who-l'); if (s.mail) { const i = mk('li'); i.appendChild(mk('a', '', { href: 'mailto:' + s.mail }, s.mail)); l.appendChild(i); } if (s.web && /^https?:\/\//i.test(s.web)) { const i = mk('li'); i.appendChild(mk('a', '', { href: s.web, target: '_blank', rel: 'noopener noreferrer' }, s.web.replace(/^https?:\/\/(www\.)?|\/$/gi, ''))); l.appendChild(i); } if (l.children.length) c.appendChild(l);
    if (s.logo) { const i = mk('img', 'lp-who-logo', { alt: '' }); void this.url(s.logo).then(u => { i.src = u; }); c.appendChild(i); } return true;
  }
  /** Photo, ou initiales si elle manque ou ne se charge pas. */
  private face(s: Speaker) { const f = mk('span', 'lp-face', { 'aria-hidden': 'true' }, initials(s.name)); if (s.photo) { const i = mk('img', '', { alt: '' }); i.addEventListener('load', () => f.replaceChildren(i)); void this.url(s.photo).then(u => { i.src = u; }, () => undefined); } return f; }
  open(on: boolean) { const v = !!this.who && (this.beside || on); this.card.hidden = !v; this.badge.setAttribute('aria-expanded', String(v)); if (on && !this.beside) this.card.focus(); }
  /** Fiche fixée à droite des diapositives ; rend la largeur prise (0 : fiche à la demande). */
  side(px: number): number { const on = px > 0 && !!this.who; if (on !== this.beside) { this.beside = on; this.card.classList.toggle('is-side', on); this.badge.hidden = !this.who || on; this.open(false); } if (on) this.card.style.width = px + 'px'; else this.card.style.width = ''; return on ? px : 0; }
}
