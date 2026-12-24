// Cours en vidéo (F-151) : la coquille du module, pilotée instant par instant. Même moteur et mêmes réglages que pour l'apprenant ;
// aucune horloge réelle : l'hôte demande un instant, la page se met dans cet état, puis elle est photographiée.
import { sequenceEnd, type EngineEvent, type SlidePlayer } from '@loriot/engine';
import type { SceneNode } from '@loriot/model-types';
import type { Shell } from './shell';

export interface FilmOptions { /** diapositive sans minutage (ms) */ still: number; /** attente avant une étape au clic (ms) */ click: number; /** quiz, activité, dialogue : image fixe (ms) */ quiz: number; captions: boolean }
export interface FilmSound { src: string; at: number; from: number; ms: number; gain: number; /** longueur d'un tour, pour un son en boucle */ loop?: number; /** baisse le fond sonore */ talk: boolean; /** son d'effet : `loop` jusqu'au son suivant ; `stop` : coupe les sons en cours */ fx?: boolean; stop?: boolean }
export interface FilmSlide { key: string; title: string; ms: number; warn: ('quiz' | 'activity' | 'dialogue' | 'book' | 'trigger' | 'link' | 'click')[]; sounds: FilmSound[]; music?: { src: string; volume: number; duck: number; loop: boolean } }
interface Shown { id: string; el: HTMLMediaElement; at: number; to: number; from: number; loop: number }

export class Film {
  private o: FilmOptions = { still: 5000, click: 1000, quiz: 5000, captions: false }; private last = -1; private cap = ''; private shown: Shown[] = []; private fixed = false; private cam = false; private known = new Map<number, Shown[]>();
  constructor(private s: Shell) {}
  /** Diapositives filmées, dans l'ordre du cours (masquées exclues). */
  begin(o: FilmOptions): { slides: number[]; cues: boolean; w: number; h: number; cams: boolean } {
    this.o = o; this.s.pause(); this.s.filming = true; this.s.fx.stop(); this.s.root.querySelector('.lp-start')?.remove(); this.s.root.classList.add('is-film'); this.s.voice.film(o.captions); const { course, nav, cfg } = this.s, n = Object.values(cfg.slides).map(x => x.narration);
    return { slides: nav.slides.map((x, i) => (x.hidden ? -1 : i)).filter(i => i >= 0), cues: n.some(x => x?.cues?.length), w: course.slideSize.cx, h: course.slideSize.cy, cams: n.some(x => x?.cams?.length) };
  }
  /** Calcule la durée, les sons et les avertissements de la diapositive `i`. */
  async look(i: number): Promise<FilmSlide> {
    const S = this.s, { cfg, course } = S, key = course.slides[i].key, set = cfg.slides[key] ?? {}, heard: EngineEvent[] = [], off = S.engine.on(e => heard.push(e)); this.known.delete(i);
    try {
      await S.filmShow(i, false); const p = S.engine.current!, warn = new Set<FilmSlide['warn'][number]>(), sounds: FilmSound[] = []; const title = course.slides[i].title;
      if (set.content) return { key, title, ms: p.transitionDur + this.o.quiz, warn: [set.content.kind], sounds, music: this.music(key) };
      const media = [...p.rendered.nodes.values()].filter(n => n.media); await Promise.all(media.map(n => ready(n.media!, 1))); if (p.payload.slide.timing.interactive.some(q => q.effects.some(e => e.cls !== 'media' || e.target.node !== (q.trigger.kind === 'shapeClick' ? q.trigger.shape : '')))) warn.add('trigger'); if (links(p.payload.slide.layers)) warn.add('link');
      const voice = S.voice.on ? S.voice.ms : null, end = this.schedule(p, warn), after = p.payload.slide.transition?.advance.afterMs ?? (set.advance && set.advance.mode !== 'click' && set.advance.mode !== 'none' ? set.advance.afterMs : undefined);
      let total = p.transitionDur + (voice !== null ? Math.max(voice, end) : after !== undefined ? Math.max(after, end) : Math.max(this.o.still, end + (p.stepCount ? this.o.click : 0)));
      // tout ce que la diapositive déclenche, avec son instant exact ; une vidéo ou un son lancé seul se joue jusqu'au bout
      let shown: Shown[] = []; for (let turn = 0; turn < 4; turn++) { S.engine.seek(total); shown = plays(heard, p, total); const far = Math.max(0, ...shown.filter(x => !x.loop && x.to === Infinity).map(x => x.at + x.el.duration * 1000 - x.from)); if (!Number.isFinite(far) || far <= total + 1 || voice !== null || after !== undefined) break; total = far; }
      for (const x of shown) x.to = Math.min(x.to, total, x.loop ? Infinity : x.at + x.el.duration * 1000 - x.from);
      if (S.voice.src) sounds.push({ src: abs(S.voice.src), at: p.transitionDur, from: 0, ms: voice!, gain: 1, talk: true }); for (const x of shown) if (!x.el.muted && x.el.volume > 0 && x.to > x.at) sounds.push({ src: abs(x.el.currentSrc || x.el.src), at: x.at, from: x.from, ms: x.to - x.at, gain: x.el.volume, talk: true, ...(x.loop ? { loop: x.loop } : {}) });
      for (const e of heard) if (e.type === 'sound') { const u = e.media ? S.assetUrl(e.media) : ''; if (e.stop || u !== (e.media ?? '')) sounds.push({ src: u && u !== e.media ? abs(u) : '', at: e.t, from: 0, ms: 6e5, gain: 1, talk: false, fx: true, ...(e.loop ? { loop: 1e9 } : {}), ...(e.stop ? { stop: true } : {}) }); }
      this.known.set(i, shown);
      return { key, title, ms: total, warn: [...warn], sounds, music: this.music(key) };
    } finally { off(); }
  }
  /** Affiche la diapositive `i` à son premier instant, à la suite de la précédente. */
  async open(i: number, first: boolean): Promise<void> {
    const S = this.s, set = S.cfg.slides[S.course.slides[i].key] ?? {}; this.last = -1; await S.filmShow(i, !first); const p = S.engine.current!; this.cam = !!set.narration?.cams?.length; this.fixed = !!set.content; this.shown = []; if (this.fixed) { p.seek(0); await new Promise(r => setTimeout(r, 500)); return; }
    for (const n of p.rendered.nodes.values()) if (n.media) { n.media.controls = false; if (this.o.captions && n.media.textTracks.length) n.media.textTracks[0].mode = 'showing'; } this.schedule(p, new Set()); for (const x of this.known.get(i) ?? []) { const el = p.rendered.nodes.get(x.id)?.media; if (el) this.shown.push({ ...x, el }); } await Promise.all(this.shown.map(x => ready(x.el, 2)));
  }
  /** Place la page à l'instant `t` de la diapositive ; vrai : rien n'a bougé depuis l'image d'avant. */
  async frame(t: number): Promise<boolean> {
    const S = this.s, p = S.engine.current!; S.engine.seek(t); S.voice.tick(false); S.cam.tick(S.voice.at, false, 0.002); const V = this.shown.filter(x => x.el instanceof HTMLVideoElement), on = V.filter(x => t >= x.at - 0.5 && (t < x.to || x.at + x.el.duration * 1000 - x.from > this.last)), wait: Promise<void>[] = [];
    for (const x of on) { const k = x.from + Math.max(0, Math.min(t, x.to) - x.at), T = Math.min(x.el.duration - 0.02, (x.loop ? k % x.loop : k) / 1000); if (Math.abs(x.el.currentTime - T) > 0.004) { x.el.currentTime = T; wait.push(landed(x.el as HTMLVideoElement)); } }
    if (this.cam) { const v = S.cam.root.querySelector('video'); if (v) { if (v.readyState < 2) await ready(v, 2); S.cam.tick(S.voice.at, false, 0.002); if (v.seeking) wait.push(landed(v)); } } await Promise.all(wait);
    const c = S.voice.captions.dataset.t ?? '', same = this.last >= 0 && c === this.cap && !wait.length && (t < p.transitionDur ? false : this.fixed || !p.moving(this.last, t)); this.cap = c; this.last = t; return same;
  }
  /** Étapes au clic changées en minutage ; rend la fin de la dernière animation (ms après la transition). */
  private schedule(p: SlidePlayer, warn: Set<string>): number {
    const T: (number | null)[] = [...p.marks]; let end = 0; const auto = p.payload.slide.timing.firstStepAutomatic; for (let k = 0; k < p.stepCount; k++) { let a = T[k]; if (a === null || a === undefined) { a = k === 0 && auto ? 0 : end + this.o.click; if (!(k === 0 && auto)) warn.add('click'); } T[k] = a; const d = sequenceEnd(p.steps[k]); end = Math.max(end, a + (Number.isFinite(d) ? d : Math.max(0, ...p.steps[k].map(e => e.begin + (Number.isFinite(e.activeDur) ? e.activeDur : e.naturalEnd))))); }
    p.setTimes(T); S0(p); return end;
  }
  private music(key: string): FilmSlide['music'] { const k = this.s.cfg.music?.find(m => m.slides.includes(key)); return k ? { src: abs(k.src), volume: k.volume, duck: k.duck, loop: k.loop } : undefined; }
}
const S0 = (p: SlidePlayer) => { p.seek(0); };
const abs = (u: string) => new URL(u, document.baseURI).href;
const links = (l: SceneNode[]): boolean => l.some(n => !!n.action?.click || !!n.action?.hover || JSON.stringify((n as { text?: unknown }).text ?? '').includes('"link":') || (n.kind === 'group' && links(n.children)));
const ready = (e: HTMLMediaElement, lvl: number) => new Promise<void>(r => { if (e.readyState >= lvl || e.error) { r(); return; } const t = setTimeout(r, 8000), ok = () => { if (e.readyState >= lvl || e.error) { clearTimeout(t); r(); } }; for (const v of ['loadedmetadata', 'loadeddata', 'canplay', 'error']) e.addEventListener(v, ok); e.preload = 'auto'; if (e.networkState === 0) e.load(); });
/** Une fois le saut fait, l'image doit encore être présentée. */
const landed = (v: HTMLVideoElement) => new Promise<void>(r => { const t = setTimeout(r, 1500), done = () => { clearTimeout(t); r(); }; const after = () => { const q = setTimeout(done, 60); v.requestVideoFrameCallback?.(() => { clearTimeout(q); done(); }); }; if (v.seeking) v.addEventListener('seeked', after, { once: true }); else after(); });
/** Lectures des médias de la diapositive : de quel instant à quel instant, et depuis quel endroit du fichier. */
function plays(heard: EngineEvent[], p: SlidePlayer, total: number): Shown[] {
  const out: Shown[] = [], open = new Map<string, Shown>(), pos = new Map<string, number>(); for (const e of heard.filter((x): x is Extract<EngineEvent, { type: 'mediaCommand' }> => x.type === 'mediaCommand').sort((a, b) => a.t - b.t)) {
    const n = p.rendered.nodes.get(e.object), el = n?.media; if (!el || n.node.kind !== 'media' || !Number.isFinite(el.duration)) continue; const c = e.cmd.toLowerCase(), start = n.node.trim.startMs ?? 0, cur = open.get(e.object), stop = () => { if (cur) { cur.to = e.t; pos.set(e.object, cur.from + e.t - cur.at); open.delete(e.object); } };
    if (c === 'pause' || (c === 'togglepause' && cur)) stop(); else if (c === 'stop') { stop(); pos.delete(e.object); } else if (!cur) { const x = { id: e.object, el, at: e.t, to: Infinity, from: c.startsWith('playfrom') ? start : pos.get(e.object) ?? start, loop: el.loop ? el.duration * 1000 : 0 }; open.set(e.object, x); out.push(x); }
  } return out.filter(x => x.at < total);
}
