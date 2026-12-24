// Documents d'accompagnement (F-060) et contenus web isolés (F-062) : tout ce que l'auteur joint au cours en dehors de PowerPoint.
export interface DocItem { title: string; /** sous files/ */ path?: string; name?: string; url?: string; size?: number }
/** Contenu web posé sur une diapositive ; mesures en % de la diapositive. */
export interface WebItem {
  id: string; title: string; /** page en ligne */ url?: string; /** page du module, sous web/ */ src?: string; /** la même, dans une page qui l'isole */ alone?: string;
  show: 'frame' | 'window'; full?: boolean; size?: [number, number]; x: number; y: number; w: number; h: number; /** code d'intégration */ code?: boolean; /** apparition, en secondes */ delay?: number;
}
type T = (k: string, a?: Record<string, string | number>) => string;
const mk = <K extends keyof HTMLElementTagNameMap>(t: K, c = '', a: Record<string, string> = {}, x?: string) => { const e = document.createElement(t); if (c) e.className = c; for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (x !== undefined) e.textContent = x; return e; };

export const weight = (n: number, lang: string) => { const fr = lang.toLowerCase().startsWith('fr'), u = fr ? ['o', 'Ko', 'Mo', 'Go'] : ['B', 'KB', 'MB', 'GB'], i = n < 1000 ? 0 : n < 1e6 ? 1 : n < 1e9 ? 2 : 3; return `${(n / 1000 ** i).toLocaleString(lang, { maximumFractionDigits: i >= 2 ? 1 : 0 })} ${u[i]}`; };
/** Adresse d'une page du module : chaque nom de dossier ou de fichier est échappé. */
export const webPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');
/** Une page qui s'exécuterait avec les droits du module se télécharge au lieu de s'ouvrir. */
export const downloads = (name: string) => /\.(html?|xhtml|svgz?|xml|mhtml?)$/i.test(name);
/** Adresse d'une vidéo publique (F-063) → son lecteur intégrable. `ping` : question à laquelle ce lecteur répond quand il fonctionne. */
export interface OnlineVideo { service: 'youtube' | 'vimeo' | 'dailymotion' | 'peertube'; embed: string; ping?: unknown }
export function videoOf(url: string | undefined): OnlineVideo | null {
  let u: URL; try { u = new URL(url ?? ''); } catch { return null; } if (!/^https?:$/.test(u.protocol)) return null; const h = u.hostname.replace(/^(www|m)\./, ''), p = u.pathname.split('/').filter(Boolean), id = (x: string | null | undefined) => (x && /^[\w-]{5,40}$/.test(x) ? x : null);
  if (h === 'youtu.be' || h === 'youtube.com' || h === 'youtube-nocookie.com') { const v = id(h === 'youtu.be' ? p[0] : ['embed', 'shorts', 'live'].includes(p[0]) ? p[1] : u.searchParams.get('v')); if (!v) return null; const s = u.searchParams.get('start') ?? u.searchParams.get('t') ?? '', m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(s), t = m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0; return { service: 'youtube', embed: `https://www.youtube-nocookie.com/embed/${v}?rel=0&enablejsapi=1${t ? `&start=${t}` : ''}`, ping: { event: 'listening', id: 1 } }; }
  if (h === 'vimeo.com' || h === 'player.vimeo.com') { const i = p.findIndex(x => /^\d{5,}$/.test(x)); if (i < 0) return null; const k = u.searchParams.get('h') ?? (/^[0-9a-f]{6,}$/.test(p[i + 1] ?? '') ? p[i + 1] : ''); return { service: 'vimeo', embed: `https://player.vimeo.com/video/${p[i]}?dnt=1${k ? `&h=${encodeURIComponent(k)}` : ''}`, ping: { method: 'ping' } }; }
  if (h === 'dai.ly' || h === 'dailymotion.com' || h === 'geo.dailymotion.com') { const v = id(h === 'dai.ly' ? p[0] : u.searchParams.get('video') ?? p[p.indexOf('video') + 1]?.split('_')[0]); return v && (h === 'dai.ly' || p.includes('video') || u.searchParams.has('video')) ? { service: 'dailymotion', embed: `https://geo.dailymotion.com/player.html?video=${v}` } : null; }
  const w = p[0] === 'w' && /^[A-Za-z0-9]{21,23}$/.test(p[1] ?? '') ? p[1] : p[0] === 'videos' && (p[1] === 'watch' || p[1] === 'embed') && /^[\w-]{21,36}$/.test(p[2] ?? '') ? p[2] : null; return w ? { service: 'peertube', embed: `${u.origin}/videos/embed/${w}` } : null;
}
const BASE = 'allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-presentation';
/**
 * Droits du cadre : une page d'un autre site garde son origine ; tout le reste est privé d'origine, donc sans accès au lecteur.
 * Module ouvert depuis le disque : pour le navigateur, chaque fichier est déjà un étranger pour les autres ; sans origine, une page
 * du projet ne pourrait plus charger ses propres images. Un code d'intégration n'a pas de fichiers : il reste sans origine.
 */
export function sandboxFor(i: WebItem, here: string, disk = false): string { if (!i.url) return disk && !i.code ? `${BASE} allow-same-origin` : BASE; try { const o = new URL(i.url).origin; return o !== 'null' && o !== here ? `${BASE} allow-same-origin allow-popups-to-escape-sandbox` : BASE; } catch { return BASE; } }
/** Pourquoi une page en ligne ne peut pas s'afficher dans la diapositive. */
export function blockedBy(i: WebItem, protocol: string, online: boolean): 'offline' | 'http' | 'disk' | null { if (!i.url) return null; if (!online) return 'offline'; if (protocol === 'file:' && videoOf(i.url)?.service === 'youtube') return 'disk'; /* ce service exige de connaître la page qui l'affiche */ return protocol === 'https:' && /^http:/i.test(i.url) ? 'http' : null; }
const DISK = typeof location !== 'undefined' && location.protocol === 'file:';
const WAIT = 12; // secondes laissées à un lecteur vidéo pour répondre
const safe = (i: WebItem) => (i.url ? /^https?:\/\//i.test(i.url) : !!i.src);

export class WebLayer {
  readonly root = mk('div', 'lp-web'); private items: WebItem[] = []; private boxes = new Map<string, { el: HTMLElement; of: string }>(); private timers: number[] = []; private late: number[] = []; private gone = new AbortController();
  constructor(private t: T) { this.root.addEventListener('click', e => e.stopPropagation()); window.addEventListener('online', () => this.redo(), { signal: this.gone.signal }); }
  /** Pose les contenus ; un cadre inchangé n'est pas rechargé (déplacement en direct dans l'éditeur). */
  set(items: WebItem[], wait = true) {
    this.items = items.filter(safe); this.late.forEach(clearTimeout); this.late = []; for (const [id, b] of this.boxes) if (!this.items.some(i => i.id === id)) { b.el.remove(); this.boxes.delete(id); }
    for (const i of this.items) { if (wait && i.delay && !this.boxes.has(i.id)) this.late.push(window.setTimeout(() => this.put(i), i.delay * 1000)); else this.put(i); }
  }
  dispose() { [...this.timers, ...this.late].forEach(clearTimeout); this.gone.abort(); this.root.remove(); this.boxes.clear(); }
  private redo() { for (const i of this.items) if (i.url && this.boxes.get(i.id)?.el.querySelector('.lp-web-off')) { this.boxes.get(i.id)!.el.remove(); this.boxes.delete(i.id); this.put(i); } }
  private put(i: WebItem) {
    const of = [i.show, i.url, i.src, i.title, i.full, i.size].join('|'); let b = this.boxes.get(i.id); if (b && b.of !== of) { b.el.remove(); b = undefined; }
    if (!b) { b = { el: i.show === 'window' ? this.opener(i) : this.framed(i), of }; this.boxes.set(i.id, b); this.root.appendChild(b.el); }
    Object.assign(b.el.style, { left: `${i.x}%`, top: `${i.y}%`, width: `${i.w}%`, height: `${i.h}%` });
  }
  private go(i: WebItem) {
    const w = i.full ? screen.availWidth : i.size?.[0], h = i.full ? screen.availHeight : i.size?.[1], f = w && h ? `,popup,width=${w},height=${h},left=${Math.max(0, Math.round((screen.availWidth - w) / 2))},top=${Math.max(0, Math.round((screen.availHeight - h) / 2))}` : '';
    window.open(i.url ?? webPath(DISK ? i.src! : i.alone ?? i.src!), '_blank', 'noopener' + f);
  }
  private opener(i: WebItem) { const b = mk('button', 'lp-web-open', { type: 'button' }); b.append(mk('span', 'lp-ico lp-ico-window', { 'aria-hidden': 'true' }), mk('span', '', {}, i.title || this.t('web.open')), mk('span', 'lp-sr', {}, ' ' + this.t('link.external'))); b.addEventListener('click', () => this.go(i)); return b; }
  private link(i: WebItem) { const b = mk('button', 'lp-web-link', { type: 'button' }, this.t('web.open')); b.addEventListener('click', () => this.go(i)); return b; }
  /** Un lecteur vidéo qui ne répond pas : la phrase s'ajoute sous le cadre, sans le remplacer (il peut n'être que lent). */
  private listen(f: HTMLIFrameElement, ping: unknown, box: HTMLElement) {
    let ok = false, n = 0; const hear = (e: MessageEvent) => { if (e.source === f.contentWindow) ok = true; }; window.addEventListener('message', hear, { signal: this.gone.signal });
    const ask = () => { if (ok || this.gone.signal.aborted || !box.isConnected) { window.removeEventListener('message', hear); return; } if (n++ >= WAIT) { box.insertBefore(mk('p', 'lp-web-silent', { role: 'status' }, this.t('web.silent')), box.lastChild); return; } f.contentWindow?.postMessage(JSON.stringify(ping), '*'); this.timers.push(window.setTimeout(ask, 1000)); }; this.timers.push(window.setTimeout(ask, 1000));
  }
  private framed(i: WebItem) {
    const box = mk('div', 'lp-web-box'), no = blockedBy(i, location.protocol, navigator.onLine);
    if (no) { const p = mk('div', 'lp-web-off', { role: 'note' }); p.append(mk('p', '', {}, this.t(`web.${no}`, { t: i.title || i.url! })), ...(no === 'offline' ? [] : [this.link(i)])); box.appendChild(p); return box; }
    const f = mk('iframe', '', { title: i.title || this.t('web.frame'), sandbox: sandboxFor(i, location.origin, DISK), allow: 'fullscreen; autoplay; encrypted-media; picture-in-picture', referrerpolicy: 'strict-origin-when-cross-origin' }); const v = videoOf(i.url); f.src = v?.embed ?? i.url ?? webPath(i.src!); box.appendChild(f); if (i.url) box.appendChild(this.link(i)); if (v?.ping && !location.hostname.endsWith('.example')) this.listen(f, v.ping, box); return box;
  }
}

/** Panneau « Documents » : des liens ordinaires, que chacun ouvre, copie ou enregistre comme il en a l'habitude. */
/** Nom du bouton et du panneau selon ce que le cours contient. */
export const docsName = (docs: boolean, terms: boolean, t: T) => t(docs && terms ? 'docs.both' : terms ? 'glossary' : 'docs');
/** Glossaire du cours : ordre alphabétique de la langue, recherche sans accent ni casse dans les termes et les définitions. */
function glossary(list: { term: string; text: string }[], t: T, lang: string, titled: boolean, fill: (t: string) => string): HTMLElement[] {
  const flat = (s: string) => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLocaleLowerCase(lang), dl = mk('dl', 'lp-gl'), none = mk('p', 'lp-gl-0', { role: 'status' }), box = mk('input', 'lp-gl-q', { type: 'search', 'aria-label': t('glossary.search'), placeholder: t('glossary.search') }) as HTMLInputElement;
  const rows = [...list].sort((a, b) => a.term.localeCompare(b.term, lang, { sensitivity: 'base' })).map(g => { const d = mk('div'), text = fill(g.text); d.append(mk('dt', '', {}, fill(g.term)), mk('dd', '', {}, text)); dl.appendChild(d); return { d, k: flat(g.term + ' ' + text) }; });
  box.addEventListener('input', () => { const q = flat(box.value.trim()); let n = 0; for (const x of rows) { x.d.hidden = !!q && !x.k.includes(q); if (!x.d.hidden) n++; } none.textContent = n ? '' : t('outline.noResult', { q: box.value.trim() }); });
  return [...(titled ? [mk('h3', 'lp-gl-t', {}, t('glossary'))] : []), ...(list.length > 6 ? [box] : []), dl, none];
}
export class DocsPanel {
  readonly root: HTMLElement; private title: HTMLElement;
  constructor(items: DocItem[], t: T, lang: string, o: { glossary: { term: string; text: string }[]; fill: (t: string) => string; prefix: string; close: HTMLButtonElement; secret?: (path: string, name: string) => void; toggle: (open: boolean) => void }) {
    const name0 = docsName(items.length > 0, o.glossary.length > 0, t); this.root = mk('section', 'lp-outline lp-docs', { id: 'lp-docs', 'aria-label': name0, hidden: '' }); this.title = mk('h2', 'lp-outline-title', { tabindex: '-1' }, name0); const list = mk('ul', 'lp-outline-list');
    for (const d of items) {
      const li = mk('li'), name = d.name ?? d.path?.split('/').pop() ?? '', ext = /\.([a-z0-9]{1,6})$/i.exec(name)?.[1].toUpperCase(); let a: HTMLElement;
      if (d.url) { if (!/^https?:\/\//i.test(d.url)) continue; a = mk('a', 'lp-outline-link', { href: d.url, target: '_blank', rel: 'noopener noreferrer' }); }
      else if (!d.path) continue; else if (o.secret) { a = mk('button', 'lp-outline-link', { type: 'button' }); a.addEventListener('click', () => o.secret!(d.path!, name)); }
      else a = mk('a', 'lp-outline-link', { href: `files/${o.prefix}${webPath(d.path)}`, target: '_blank', rel: 'noopener', ...(downloads(name) ? { download: name } : {}) });
      let host = ''; if (d.url) try { host = new URL(d.url).hostname; } catch { continue; }
      a.append(mk('span', 'lp-docs-t', {}, d.title || name || host), mk('span', 'lp-docs-i', {}, d.url ? host : [ext, d.size ? weight(d.size, lang) : ''].filter(Boolean).join(' · ')), mk('span', 'lp-sr', {}, ' ' + t('link.external'))); li.appendChild(a); list.appendChild(li);
    }
    this.root.append(this.title, o.close); if (items.length) this.root.append(list); if (o.glossary.length) this.root.append(...glossary(o.glossary, t, lang, items.length > 0, o.fill)); this.root.addEventListener('click', e => e.stopPropagation()); this.root.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); o.toggle(false); } });
  }
  open(on: boolean) { this.root.hidden = !on; if (on) this.title.focus(); }
}
