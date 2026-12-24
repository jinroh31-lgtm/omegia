// Cours multilingue (F-156) : choix de la langue, une seule session de suivi pour toutes les langues,
// langue et position mémorisées ensemble. Une langue = un lecteur ; en changer remplace le lecteur sans recharger la page
// (une plateforme SCORM n'accepte qu'une ouverture de session par lancement).
import { LRT } from '@loriot/engine';
import { SUSPEND_LIMIT, type LmsSession } from '@loriot/lms';
import type { PlayerConfig } from './config';
import { openSession, safeStorage, type Shell } from './shell';

export interface LangEntry { lang: string; dir: string; name: string; title: string; family: number }
export interface LangsFile { format: 'eapsilon.langs'; version: 1; title: string; projectId: string; structureVersion: string; lms?: PlayerConfig['lms']; list: LangEntry[] }

/** « Choisissez votre langue », dans la langue proposée ; anglais à défaut. */
const PROMPT: Record<string, string> = { fr: 'Choisissez votre langue', en: 'Choose your language', es: 'Elija su idioma', de: 'Wählen Sie Ihre Sprache', it: 'Scelga la lingua', pt: 'Escolha o seu idioma' };
const short = (l: string) => l.toLowerCase().split('-')[0];

export interface SavedLangs { n: number; lang: string; states: Map<number, string> }
/** `m1.<numéro>.<langue>.<famille>=<état>~…` ; un état sans préfixe vient d'une publication à une seule langue. */
export function parseLangs(s: string | null | undefined): SavedLangs | null {
  if (!s) return null; const m = /^m1\.(\d+)\.([A-Za-z0-9-]+)\.(.*)$/s.exec(s); if (!m) return /^[dj]1\./.test(s) ? { n: 0, lang: '', states: new Map([[0, s]]) } : null;
  const states = new Map<number, string>(); for (const p of m[3].split('~')) { const i = p.indexOf('='); if (i > 0) states.set(Number(p.slice(0, i)), p.slice(i + 1)); } return { n: Number(m[1]), lang: m[2], states };
}
/** L'état de la langue en cours est toujours gardé ; ceux des autres versions, tant que la plateforme a la place. */
export function formatLangs(v: SavedLangs, family: number, limit: number): string {
  let out = `m1.${v.n}.${v.lang}.${family}=${v.states.get(family) ?? ''}`; for (const [f, s] of v.states) if (f !== family && s && out.length + s.length + 6 <= limit) out += `~${f}=${s}`; return out;
}

export class Languages {
  session: LmsSession | null = null; shell: Shell | null = null; cur!: LangEntry; /** le lecteur reprend sans question après un changement */ switched = false;
  private saved: SavedLangs = { n: 0, lang: '', states: new Map() }; private panel: HTMLElement | null = null; private moving = false; private was = false;
  constructor(readonly file: LangsFile, private mount: HTMLElement, private make: (l: Languages) => Shell) { }
  get limit() { return this.session ? (SUSPEND_LIMIT as Record<string, number>)[this.file.lms!.standard] ?? 1_000_000 : 1_000_000; }
  /** place laissée à l'état d'une langue */
  get budget() { return this.limit - 24 - this.cur.lang.length; }
  private get key() { return `eapsilon:${this.file.projectId}:langues`; }

  async start() {
    const f = this.file; this.session = await openSession(f.lms, { projectId: f.projectId, structureVersion: f.structureVersion, onConnectionLost: () => this.shell?.lost() }, f.title, f.list[0].lang);
    let a: SavedLangs | null = null, b: SavedLangs | null = null;
    if (this.session) { a = parseLangs(this.session.suspendData()); b = parseLangs(this.session.pendingLocal()); } else try { a = parseLangs(safeStorage()?.getItem(this.key)); } catch { /* stockage indisponible */ }
    const s = a && b ? (b.n > a.n ? b : a) : a ?? b; if (s) this.saved = s;
    window.addEventListener('pagehide', () => this.session?.terminate(true, true));
    const known = s && f.list.find(l => l.lang === s.lang); if (known) await this.open(known); else this.choose();
  }
  read(): string | null { return this.saved.states.get(this.cur.family) ?? null; }
  write(location: string, state: string, keep: boolean) {
    this.saved.n++; this.saved.lang = this.cur.lang; this.saved.states.set(this.cur.family, state); const out = formatLangs(this.saved, this.cur.family, this.limit);
    if (this.session) this.session.saveProgress(location, out); else if (keep) try { safeStorage()?.setItem(this.key, out); } catch { /* quota ou navigation privée */ }
  }
  private async open(l: LangEntry) {
    this.cur = l; LRT.scope = l.dir + '/'; this.shell = this.make(this); (window as unknown as { EapsilonPlayer: Shell }).EapsilonPlayer = this.shell; await this.shell.start();
  }
  async change(l: LangEntry) {
    if (this.moving) return; this.moving = true;
    try { if (this.shell) { if (l === this.cur) { this.close(); return; } this.switched = true; await this.shell.leave(); this.shell = null; } this.panel?.remove(); this.panel = null; await this.open(l); if (this.switched) this.shell!.focusStage(); } finally { this.moving = false; }
  }
  private close() { if (!this.panel || !this.shell) return; this.panel.remove(); this.panel = null; this.shell.root.inert = false; this.shell.langButton?.focus(); if (this.was) this.shell.play(); }

  /** Écran de choix : au premier lancement, puis à la demande depuis le lecteur. */
  choose() {
    if (this.panel) return; const h = <K extends keyof HTMLElementTagNameMap>(t: K, c: string, text = '', lang = '') => { const e = document.createElement(t); if (c) e.className = c; if (text) e.textContent = text; if (lang) e.lang = lang; return e; };
    const again = !!this.shell, box = h('main', 'lp-langs'), card = h('div', 'lp-langs-card'), title = h('h1', 'lp-langs-h'); title.id = 'lp-langs-h'; const list = h('ul', 'lp-langs-l'), seen = new Set<string>();
    for (const l of this.file.list) { const p = PROMPT[short(l.lang)] ? short(l.lang) : 'en'; if (!seen.has(p) && seen.size < 6) { seen.add(p); title.appendChild(h('span', '', PROMPT[p], p)); } }
    const wanted = (navigator.languages ?? [navigator.language]).map(short), best = again ? this.cur : wanted.map(w => this.file.list.find(l => short(l.lang) === w)).find(Boolean) ?? this.file.list[0]; let first: HTMLElement | null = null;
    for (const l of this.file.list) {
      const li = h('li', ''), b = h('button', 'lp-langs-b', '', l.lang); b.type = 'button'; b.dataset.lang = l.lang; b.append(h('strong', '', l.name)); const t = h('span', '', l.title); t.dir = 'auto'; b.append(t); if (again && l === this.cur) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => void this.change(l)); if (l === best) first = b; li.appendChild(b); list.appendChild(li);
    }
    card.append(title, list); box.appendChild(card); this.panel = box;
    if (again) { box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', title.id); this.was = this.shell!.isPlaying; this.shell!.pause(); this.shell!.root.inert = true; box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') this.close(); }); }
    else { document.title = this.file.title; document.documentElement.lang = this.file.list[0].lang; }
    this.mount.appendChild(box); first?.focus();
  }
}

export async function startLanguages(mount: HTMLElement, make: (l: Languages) => Shell) { const l = new Languages(await LRT.get<LangsFile>('langs'), mount, make); (window as unknown as { EapsilonLangs: Languages }).EapsilonLangs = l; await l.start(); return l.shell; }
