// IF-5 — API moteur ↔ coquille. Un seul moteur pour l'aperçu, le module et le banc (F-124).
import type { CoursePayload, SlidePayload } from '@loriot/model-types';
import { applyTiming, type TimingEdits } from '@loriot/narration';
import { bindMorph } from './morph';
import { renderSlide } from '@loriot/render';
import { SlidePlayer, type EngineEvent, type PlayerOptions } from './player';

export interface Clock { now(): number }
export class RealClock implements Clock { now() { return performance.now(); } }
/** Horloge du banc : avance uniquement par `seek`. */
export class VirtualClock implements Clock { t = 0; now() { return this.t; } }

// ---------- Protocole de données LRT.put (IF-4) ----------
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
const store = new Map<string, unknown>();
const pending = new Map<string, Pending[]>();
export interface LrtVault { read(key: string, v: unknown): Promise<unknown>; ready<X>(o: X): Promise<X>; has(path: string): boolean; url(path: string): Promise<string> }
export const LRT = {
  /** Module protégé (F-144) : déchiffre ce qui est chargé ; null sinon. */
  vault: null as LrtVault | null,
  /** Cours multilingue (F-156) : dossier de la langue en cours (« fr/ ») ; polices et liste des langues restent communes. */
  scope: '',
  put(key: string, json: string) {
    const v = JSON.parse(json); store.set(key, v);
    for (const p of pending.get(key) ?? []) p.resolve(v);
    pending.delete(key);
  },
  /** Charge `data/<key>.js` par un script classique (aucun fetch : lecture en file:// possible). */
  get<T>(key: string, base = 'data/'): Promise<T> {
    if (this.scope && key !== 'langs' && !key.startsWith('f/')) key = this.scope + key;
    const v = this.vault, p = this.raw<T>(key, base); return v ? p.then(x => v.read(key, x) as Promise<T>) : p;
  },
  raw<T>(key: string, base = 'data/'): Promise<T> {
    if (store.has(key)) return Promise.resolve(store.get(key) as T);
    return new Promise<T>((resolve, reject) => {
      const list = pending.get(key) ?? []; list.push({ resolve: resolve as (v: unknown) => void, reject }); pending.set(key, list);
      if (list.length > 1) return;
      const s = document.createElement('script'); s.src = `${base}${key}.js`; s.async = true;
      s.onerror = () => { for (const p of pending.get(key) ?? []) p.reject(new Error(`chargement impossible : ${key}`)); pending.delete(key); };
      document.head.appendChild(s);
    });
  },
};

// Polices d'auteur (IF-4 data/f/<clé>.js) chargées par FontFace avant le premier rendu (F-005, §4.4).
const loadedFonts = new Set<string>();
async function loadFonts(keys: string[], base?: string) {
  for (const k of keys) {
    if (loadedFonts.has(k)) continue;
    const f = await LRT.get<{ family: string; weight: string; style: string; data: string }>(`f/${k}`, base);
    const bin = atob(f.data); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const face = new FontFace(f.family, bytes, { weight: f.weight, style: f.style });
    await face.load(); document.fonts.add(face); loadedFonts.add(k);
  }
}

export interface EngineOptions extends Omit<PlayerOptions, 'onEvent'> { clock?: Clock; dataBase?: string }
type Listener = (e: EngineEvent) => void;

export class Engine {
  private player: SlidePlayer | null = null;
  private listeners = new Set<Listener>();
  private playing = false; private rate = 1; private last = 0; private raf = 0;
  readonly clock: Clock;
  constructor(private host: HTMLElement, private opt: EngineOptions) {
    this.clock = opt.clock ?? new RealClock();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { this.last = this.clock.now(); });
  }
  /** horloge imposée (narration) : instant de la diapositive en ms, ou null pour l'horloge réelle */
  source: (() => number | null) | null = null;
  on(l: Listener) { this.listeners.add(l); return () => this.listeners.delete(l); }
  get current() { return this.player; }
  course(): Promise<CoursePayload> { return LRT.get<CoursePayload>('course', this.opt.dataBase); }

  /** La diapositive telle qu'elle est posée, inerte et sans média chargé (miniatures). */
  async still(key: string): Promise<HTMLElement> {
    const p = await LRT.get<SlidePayload>(`s/${key}`, this.opt.dataBase), media = new Set<string>(); const walk = (l: SlidePayload['slide']['layers']) => { for (const n of l) { if (n.kind === 'media') media.add(n.media); if (n.kind === 'group') walk(n.children); } }; walk(p.slide.layers); await loadFonts(p.fonts ?? [], this.opt.dataBase);
    const e = renderSlide(p.slide, { assetUrl: id => (media.has(id) ? 'link:' : p.assets[id] ?? this.opt.assetUrl(id)), slideSize: p.slideSize }).root; for (const x of e.querySelectorAll('[id]')) if (!x.closest('defs')) x.removeAttribute('id'); for (const x of e.querySelectorAll('audio, .lrt-hit')) x.remove(); for (const x of e.querySelectorAll('video')) x.controls = false; e.removeAttribute('aria-label'); return e;
  }

  private outgoing: { player: SlidePlayer; anims: Animation[]; end: () => void; until: number; added: HTMLElement[] } | null = null;
  /** Curseur temporel de l'aperçu (F-210) : la transition reste rejouable dans les deux sens. */
  hold = false;
  private dropOutgoing() { const o = this.outgoing; if (!o) return; this.outgoing = null; o.end(); o.player.destroy(); }
  /** Copie inerte d'une diapositive, pour les transitions en morceaux. */
  private copy(of: HTMLElement) { const c = of.cloneNode(true) as HTMLElement; for (const e of c.querySelectorAll('[id]')) if (!e.closest('defs')) e.removeAttribute('id'); for (const e of c.querySelectorAll('audio')) e.remove(); for (const e of c.querySelectorAll('video')) { e.removeAttribute('autoplay'); e.muted = true; } c.removeAttribute('id'); c.setAttribute('aria-hidden', 'true'); c.inert = true; Object.assign(c.style, { position: 'absolute', left: '0', top: '0' }); this.host.appendChild(c); return c; }
  private enter(prev: SlidePlayer, p: SlidePlayer) {
    const f = p.transitionFrames!, o = { duration: p.transitionDur, fill: 'both' as const, easing: 'linear' }, anims: Animation[] = [], added: HTMLElement[] = [], go = (e: Element, k: Keyframe[]) => { const a = e.animate(k, o); a.pause(); anims.push(a); }; let end = () => {};
    if (f.morph) { const m = bindMorph(prev.rendered, p.rendered, p.payload.slide.transition!, p.transitionDur); anims.push(...m.anims); end = m.end; }
    else {
      if (f.outParts) for (const k of f.outParts) { const c = this.copy(prev.root); added.push(c); go(c, k); } if (f.inParts) for (const k of f.inParts) { const c = this.copy(p.root); added.push(c); go(c, k); } go(prev.root, f.outgoing); if (f.onTop) go(p.root, [{ zIndex: '1' }, { zIndex: '1' }]);
      if (f.content) { const b = document.createElement('div'); b.setAttribute('aria-hidden', 'true'); b.style.cssText = `position:absolute;left:0;top:0;width:${p.rendered.widthPx}px;height:${p.rendered.heightPx}px;overflow:hidden`; for (const [i, r] of [prev.root, p.root].entries()) { const g = r.querySelector(':scope > .lrt-bg'); if (!g) continue; const c = g.cloneNode(true) as Element; b.appendChild(c); if (i) go(c, [{ opacity: '0' }, { opacity: '1' }]); } this.host.prepend(b); added.push(b); const no = [{ visibility: 'hidden' }, { visibility: 'hidden' }]; for (const r of [prev.root, p.root, ...added.filter(x => x !== b)]) { for (const g of r.querySelectorAll(':scope > .lrt-bg')) go(g, no); go(r, [{ backgroundColor: 'transparent' }, { backgroundColor: 'transparent' }]); } }
    }
    this.outgoing = { player: prev, anims, until: p.transitionDur, added, end: () => { end(); for (const a of anims) a.cancel(); for (const e of added) e.remove(); } };
  }
  /** Charge une diapositive. Avec `transition`, l'ancienne reste affichée et joue la partie « départ »
   *  de la transition de la nouvelle, pilotée par la même horloge (aperçu = module = banc). */
  async load(slideKey: string, opts: { transition?: boolean; narration?: TimingEdits } = {}): Promise<SlidePlayer> {
    let payload = await LRT.get<SlidePayload>(`s/${slideKey}`, this.opt.dataBase); let times: (number | null)[] | null = null;
    if (opts.narration) { const a = applyTiming(payload.slide.timing, opts.narration); times = a.times; const d = opts.narration.drop, cut = (l: typeof payload.slide.layers): typeof l => l.filter(x => !d!.includes(x.id)).map(x => (x.kind === 'group' ? { ...x, children: cut(x.children) } : x)); payload = { ...payload, slide: { ...payload.slide, timing: a.timing, ...(d?.length ? { layers: cut(payload.slide.layers), readingOrder: payload.slide.readingOrder.filter(i => !d.includes(i)) } : {}) } }; }
    await loadFonts(payload.fonts ?? [], this.opt.dataBase);
    const prev = this.player;
    if (getComputedStyle(this.host).position === 'static') this.host.style.position = 'relative';
    this.dropOutgoing();
    const p = new SlidePlayer(payload, { ...this.opt, onEvent: e => this.listeners.forEach(l => l(e)) }, this.host);
    if (times) p.setTimes(times);
    if (prev) {
      if (opts.transition && p.transitionFrames && p.transitionDur > 0) {
        const f = p.transitionFrames;
        if (f.incomingBelow) this.host.insertBefore(p.root, prev.root);
        this.enter(prev, p);
      } else prev.destroy();
    }
    this.player = p; this.syncOutgoing(); return p;
  }
  private syncOutgoing() {
    const o = this.outgoing; if (!o || !this.player) return;
    const t = this.player.time;
    if (this.hold) for (const e of [o.player.root, ...o.added]) e.style.visibility = t >= o.until ? 'hidden' : '';
    if (t >= o.until && !this.hold) { this.dropOutgoing(); return; }
    for (const a of o.anims) a.currentTime = Math.max(0, t);
  }
  /** Lecture en temps réel (horloge réelle). Onglet en arrière-plan : pas de dérive, l'horloge reprend où elle était. */
  play() {
    if (this.playing) return; this.playing = true; this.last = this.clock.now();
    const tick = () => {
      if (!this.playing) return;
      const now = this.clock.now(); const dt = Math.min(250, Math.max(0, now - this.last)); this.last = now;
      if (this.player && !(typeof document !== 'undefined' && document.hidden)) { const at = this.source?.() ?? null; this.player.seek(at === null ? this.player.time + dt * this.rate : Math.max(at, this.player.time)); this.syncOutgoing(); }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  pause() { this.playing = false; cancelAnimationFrame(this.raf); }
  dispose() { this.pause(); this.dropOutgoing(); this.player?.destroy(); this.player = null; this.listeners.clear(); }
  seek(ms: number) { this.player?.seek(ms); this.syncOutgoing(); }
  step(d: 1 | -1) { return d > 0 ? this.player?.next() ?? false : this.player?.prev() ?? false; }
  setRate(r: number) { this.rate = r; }
}
