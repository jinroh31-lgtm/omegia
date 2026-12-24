// Voix, sous-titres et fond sonore du module (lot L2). La voix est l'horloge : la diapositive suit le son, jamais l'inverse.
import type { SlidePlayer } from '@loriot/engine';
import type { PublishedMusic, PublishedNarration } from '@loriot/narration';
import { capAuthor, capButton, capLook, onCap, readSound, saveSound } from '@loriot/quiz';
import type { PlayerConfig } from './config';

type T = (k: string, a?: Record<string, string | number>) => string;
export class Narrator {
  private a: HTMLAudioElement = new Audio();
  private m = new Audio();
  private n: PublishedNarration | undefined;
  private state: 'idle' | 'wait' | 'run' | 'done' = 'idle';
  private key = ''; private cfg!: PlayerConfig; private t!: T; private player: () => SlidePlayer | null = () => null; private blocked: () => void = () => undefined;
  private track: PublishedMusic | undefined; private level = 0; private vol = 1; private cc = false; private musicOn = true; muted = false; private playing = false; private turn = 0; private last = 0;
  private btn: Partial<Record<'mute' | 'cc' | 'music', HTMLButtonElement>> = {};
  private set: HTMLButtonElement | null = null; private withVideo = false;
  /** La diapositive montre une vidéo sous-titrée : l'aspect se règle aussi sans voix. */
  video(on: boolean) { this.withVideo = on; this.sync(); }
  readonly captions = document.createElement('div');

  attach(cfg: PlayerConfig, t: T, player: () => SlidePlayer | null, blocked: () => void) {
    this.cfg = cfg; this.t = t; this.player = player; this.blocked = blocked; const c = cfg.captions ?? {}; capAuthor(c); this.captions.hidden = true;
    const p = readSound(); this.cc = p.cc ?? c.on ?? false; this.musicOn = p.music ?? true; this.a.preload = 'auto'; this.sync();
  }
  /** Aspect en vigueur (auteur, puis apprenant), posé sur le lecteur : repris par les questions, les activités et les vidéos (F-203). */
  look(root: HTMLElement) { return onCap(() => { const l = capLook(); this.captions.className = `lp-cap is-${l.style} is-${l.pos}`; root.dataset.cap = l.style; if (l.size === 1) root.style.removeProperty('--cap'); else root.style.setProperty('--cap', String(l.size)); }); }
  /** Élément audio fourni par l'éditeur (son calculé sur place). */
  use(a: HTMLAudioElement) { if (a !== this.a) { this.a.pause(); this.a = a; a.muted = this.muted; this.speed(this.rate); } }
  private rate = 1;
  /** Vitesse (F-130) : hauteur de la voix conservée par le navigateur. */
  speed(r: number) { this.rate = r; for (const x of [this.a, this.m]) { x.defaultPlaybackRate = r; x.playbackRate = r; x.preservesPitch = true; } }
  controls(button: (cls: string, label: string, f: () => void, icon: string) => HTMLButtonElement, stage: (m: boolean) => void) {
    const all = Object.values(this.cfg.slides).map(s => s.narration).filter(Boolean) as PublishedNarration[], music = !!this.cfg.music?.length, o: HTMLButtonElement[] = [], save = () => { saveSound({ cc: this.cc, music: this.musicOn }); this.sync(); };
    if (all.some(n => n.cues?.length)) o.push((this.btn.cc = button('lp-cc', this.t('captions'), () => { this.cc = !this.cc; save(); this.caption(); }, 'cc')));
    o.push((this.set = capButton('lp-btn lp-capset')));
    if (music) o.push((this.btn.music = button('lp-music', this.t('music'), () => { this.musicOn = !this.musicOn; save(); }, 'music')));
    if (music || all.some(n => n.src)) o.push((this.btn.mute = button('lp-mute', this.t('mute'), () => { this.muted = !this.muted; this.a.muted = this.m.muted = this.muted; stage(this.muted); this.sync(); }, 'sound')));
    this.sync(); return o;
  }
  private sync() {
    this.btn.cc?.setAttribute('aria-pressed', String(this.cc)); if (this.set) this.set.hidden = !(this.cc && this.btn.cc) && !this.withVideo; this.btn.music?.setAttribute('aria-pressed', String(this.musicOn));
    const b = this.btn.mute; if (b) { const l = this.t(this.muted ? 'unmute' : 'mute'); b.setAttribute('aria-label', l); b.title = l; b.firstElementChild!.className = `lp-ico lp-ico-${this.muted ? 'muted' : 'sound'}`; }
  }

  // ------------------------------------------------------------------ diapositive en cours
  /** la voix avance (ni en attente de chargement, ni bloquée) */
  get moving() { return this.state !== 'wait'; }
  get on() { return !!this.n; }
  get src() { return this.n?.src; }
  /** Cours en vidéo : sous-titres dans l'image ou non, sans toucher à la préférence de l'apprenant. */
  film(cc: boolean) { this.cc = cc; capAuthor(this.cfg.captions, true); }
  get ms() { return this.n?.ms ?? 0; }
  get auto() { return !!this.n?.auto; }
  private get origin() { return this.player()?.transitionDur ?? 0; }
  /** instant de la narration (ms) */
  get at() { return Math.max(0, (this.player()?.time ?? 0) - this.origin); }
  get end() { return this.origin + this.ms; }
  leave() { this.a.pause(); this.n = undefined; this.state = 'idle'; this.turn++; this.captions.hidden = true; }
  enter(key: string, n: PublishedNarration | undefined) {
    this.key = key; this.n = n; this.state = n?.src ? 'idle' : 'done'; this.turn++;
    if (n?.src && this.a.getAttribute('src') !== n.src) { this.a.setAttribute('src', n.src); this.a.load(); }
    const k = this.cfg.music?.find(m => m.slides.includes(key)); if (k?.src !== this.track?.src) { this.m.pause(); this.level = 0; if (k) { this.m.setAttribute('src', k.src); this.m.load(); } } this.track = k; if (k) this.m.loop = k.loop;
    this.caption();
  }
  private marks(): (number | null)[] { return (this.player() as unknown as { times: (number | null)[] } | null)?.times ?? []; }
  nextMark(): number | null { const p = this.player(); return this.n && p ? this.marks()[p.step + 1] ?? null : null; }
  /** Repère précédent : début de l'étape en cours si elle est entamée, sinon étape d'avant ; null : diapositive précédente. */
  prevMark(): number | null {
    const p = this.player(); if (!this.n || !p) return null; const at = this.at, m = this.marks(), here = m[p.step] ?? 0; if (at - here > 1500) return here;
    for (let k = p.step - 1; k >= 0; k--) if (m[k] !== null && m[k] !== undefined) return m[k]; return here > 0 ? 0 : null;
  }
  jump(ms: number) { const p = this.player(); if (!p || !this.n) return; p.jump(ms); this.turn++; if (this.n.src) { this.state = 'idle'; if (this.playing) this.start(); else this.a.pause(); } this.caption(); }
  resume(step: number, ended: boolean) { const m = this.marks(); if (ended) { this.player()?.jump(this.ms); this.state = 'done'; this.a.pause(); } else this.player()?.jump(step >= 0 ? m[step] ?? 0 : 0); }

  play() { this.playing = true; if (this.state === 'run') this.start(); }
  pause() { this.playing = false; this.a.pause(); this.m.pause(); if (this.state === 'wait') this.state = 'idle'; }
  stop() { this.pause(); }
  private start() {
    const s = this.at / 1000, d = this.a.duration; if (Number.isFinite(d) && s >= d - 0.02) { this.state = 'done'; this.a.pause(); return; }
    this.state = 'wait'; const turn = ++this.turn; if (Math.abs(this.a.currentTime - s) > 0.05) this.a.currentTime = s;
    this.a.play().then(() => { if (turn === this.turn) this.state = 'run'; }, (e: Error) => { if (turn !== this.turn || e.name === 'AbortError') return; if (e.name === 'NotAllowedError') { this.state = 'idle'; this.blocked(); } else this.state = 'done'; });
  }
  /** Horloge imposée au moteur ; null : horloge réelle (transition, silence final, diapositive sans voix). */
  clock(playing: boolean): number | null {
    const p = this.player(); if (!p || !this.n || !this.n.src || !playing || this.state === 'done' || p.time < p.transitionDur) return null;
    if (this.state === 'idle') { this.start(); return p.time; } if (this.state === 'wait') return p.time;
    if (this.a.error) { this.state = 'done'; return null; } if (this.a.ended) { this.state = 'done'; return null; } return p.transitionDur + this.a.currentTime * 1000;
  }

  // ------------------------------------------------------------------ sous-titres et fond sonore
  private caption() {
    const at = this.at, c = this.cc && this.n?.cues ? this.n.cues.filter(q => at >= q.start && at < q.end).map(q => q.text).join('\n') : ''; if (this.captions.dataset.t === c) return;
    this.captions.dataset.t = c; this.captions.hidden = !c; this.captions.replaceChildren(...(c ? [Object.assign(document.createElement('p'), { textContent: c })] : []));
  }
  volume(v: number) { this.vol = v; this.a.volume = v; }
  tick(playing: boolean) {
    this.caption(); const k = this.track, now = performance.now(), dt = Math.min(100, now - this.last); this.last = now; if (!k) return;
    const run = playing && this.musicOn; if (run && this.m.paused && !this.m.ended) this.m.play().catch(() => undefined);
    const stage = Array.from(this.player()?.root.querySelectorAll<HTMLMediaElement>('audio, video') ?? []).some(x => !x.paused && !x.muted), talk = this.state === 'run' && !this.a.paused || stage, want = run ? k.volume * this.vol * (talk ? Math.pow(10, -Math.abs(k.duck) / 20) : 1) : 0;
    const step = dt / 400; this.level += Math.max(-step, Math.min(step, want - this.level)); this.m.volume = Math.max(0, Math.min(1, this.level)); if (!run && this.level < 0.01 && !this.m.paused) this.m.pause();
  }
}
