// Coquille officielle du module (@loriot/player, Dev B) : commandes, plan et recherche, progression, navigation
// par étape, types de navigation, verrouillage, destinations, clavier, reprise (local ou LMS), messages accessibles.
// Le moteur (IF-5, Dev A) est le même que dans l'aperçu et le banc (F-124).
import { Engine, LRT, sequenceEnd, type EngineEvent } from '@loriot/engine';
import type { Action, CoursePayload, SlidePayload } from '@loriot/model-types';
import { EMU_PER_PX } from '@loriot/model-types';
import { AiccSession, aiccParams, type InteractionRecord, decodeState, encodeWithinBudget, findApi, pickNewest, launchParams, ScormSession, SUSPEND_LIMIT, XapiSession, type LmsSession, type Outcome, type ResumeState } from '@loriot/lms';
import type { PublishedNarration } from '@loriot/narration';
import { choices, DialogueView, type DialogueFile, type DialogueResult, type DialogueSaved, type Step } from '@loriot/dialogue';
import { BookView, type BookFile, type BookSaved } from '@loriot/book';
import { ActivityView, type ActivityFile, type ActivitySaved } from '@loriot/activity';
import { interactions, QuizView, type QuizFile, type QuizResult, type QuizRun, type QuizSaved } from '@loriot/quiz';
import { defaultConfig, type SlideContent, type ContentTarget, type PlayerConfig, type SlideSettings } from './config';
import { type LVar, Logic, LogicView, type LogicFile, type LogicSaved } from './logic';
import { Scenario, type EndResult, type PathSaved, type ScenarioFile, type SNode, type Stop } from './scenario';
import { docsName, DocsPanel, WebLayer, type WebItem } from './attach';
import { NotesPanel } from './notes';
import { ReviewPanel } from './review';
import { Thumbs } from './thumbs';
import { SpeakerView } from './speaker';
import { backdropCss, COMMANDS, type Layout, type Look, layoutFor, lookVars, outlineWidth, stageOf } from './look';
import { Narrator } from './narrator';
import { Camera } from './camera';
import { Effects } from './effects';
import { Film } from './film';
import { NavModel, type NavVia, type Refusal } from './nav';
import { inEditable, keyName, KeyMap } from './keyboard';
import { formatClock, labelsFor } from './labels';
import { highlight, search, type SearchIndex } from './search';
import { unlock } from './vault';
import { startLanguages, type Languages } from './langs';

/** Bilan conservé d'un quiz attaché : meilleure note (jamais dégradée), réussite acquise, dernière tentative. */
interface QuizMemo { r?: { pc: number; ok: boolean | null; raw: number; max: number }; s?: QuizSaved }

type Memo = { step: number; triggers: string[] };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, attrs: Record<string, string> = {}, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
export class Shell {
  readonly engine: Engine;
  course!: CoursePayload;
  cfg!: PlayerConfig;
  nav!: NavModel;
  private t!: (k: string, a?: Record<string, string | number>) => string;
  private assets: Record<string, string> = {};
  private memo = new Map<string, Memo>();
  private stepAt = new Map<number, number>();
  private playing = false;
  private lms: LmsSession | null = null;
  private seq = 0;
  private keys!: KeyMap;
  private searchIdx: SearchIndex | null = null;
  private busy = false;
  private lastReport = '';
  private earned = { completed: false, passed: false, score: 0 };
  private quizzes = new Map<string, QuizMemo>();
  private quiz: QuizView | null = null; private act: ActivityView | null = null; private talk: DialogueView | null = null; private book: BookView | null = null;
  /** Un quiz ou une activité tient la place de la diapositive. */
  private get attached() { return !!(this.quiz || this.act || this.talk); }
  private frame!: HTMLElement;
  /** Variables et conditions (F-200) ; null quand l'auteur ne s'en sert pas. */
  logic: Logic | null = null; private view: LogicView | null = null; onLogic: (() => void) | null = null;
  private quizSave = 0;
  readonly voice = new Narrator();
  readonly film = new Film(this);
  readonly fx = new Effects();
  assetUrl(id: string) { return this.assets[id] ?? id; }
  filming = false;
  /** Cours en vidéo : diapositive à son état initial, avec sa transition d'entrée. */
  async filmShow(i: number, transition: boolean) { this.memo.clear(); await this.show(i, { via: 'resume', transition }); }
  readonly cam = new Camera(); private layout: () => void = () => undefined;
  private barAt = 0;
  private lastLiveAt = 0;

  // éléments
  readonly root: HTMLElement;
  private stage: HTMLElement;
  private live: HTMLElement;
  private lockBadge!: HTMLElement;
  private counter!: HTMLElement;
  private courseBar!: HTMLElement;
  private slideBar!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private outline!: HTMLElement;
  private outlineList!: HTMLOListElement;
  private outlineBtn!: HTMLButtonElement;
  private searchInput!: HTMLInputElement;
  private searchStatus!: HTMLElement;
  private titleEl!: HTMLElement;

  /** Cours multilingue : session, mémoire et changement de langue ; null pour un module à une langue. */
  private readonly langs: Languages | null; langButton: HTMLButtonElement | null = null;
  private readonly gone = new AbortController();
  constructor(readonly mount: HTMLElement, opts: { dataBase?: string; langs?: Languages } = {}) {
    this.langs = opts.langs ?? null;
    this.root = el('div', 'lp', { role: 'region' });
    this.stage = el('div', 'lp-stage');
    this.live = el('div', 'lp-sr', { 'aria-live': 'polite', 'aria-atomic': 'true' });
    this.engine = new Engine(this.stage, { assetUrl: id => this.assets[id] ?? id, labels: {}, dataBase: opts.dataBase });
  }

  async start() {
    this.course = await this.engine.course();
    this.cfg = { ...defaultConfig({ lang: this.course.lang }), ...(await LRT.get<PlayerConfig>('player').catch(() => ({}) as PlayerConfig)) };
    this.t = labelsFor(this.cfg.lang, this.cfg.labels);
    (this.engine as unknown as { opt: { labels: Record<string, string> } }).opt.labels = { 'media.play': this.t('media.play') };
    this.nav = new NavModel(this.course.slides.map(s => ({ key: s.key, hidden: s.hidden })), this.cfg);
    this.nav.gateOpen = k => { const m = this.quizzes.get(k)?.r, c = this.cfg.slides[k]?.content; return !c || c.gate === 'none' || (!!m && (c.gate === 'attempt' || m.ok !== false)); };
    this.keys = new KeyMap(this.cfg.keyboard);
    document.documentElement.lang = this.cfg.lang;
    document.title = this.course.title;
    this.voice.attach(this.cfg, this.t, () => this.engine.current, () => this.blocked()); this.engine.source = () => this.voice.clock(this.playing);
    this.setPath(this.cfg.scenario); this.setLogic(this.cfg.logic);
    this.build();
    this.engine.on(e => this.onEngine(e));
    await this.connectLms();
    const resumed = await this.tryResume();
    if (!resumed) {
      const first = this.first();
      await this.show(first, { via: 'resume', transition: false });
      if (this.cfg.look?.cover && this.cfg.skin === 'full') this.startScreen(true); else if (this.cfg.autoStart) this.play(); else this.startScreen();
    }
    this.watch();
    window.addEventListener('pagehide', () => { this.voice.stop(); if (this.quiz) { this.quiz.run.leave(); this.quiz.run.stopClock(); } void this.persist(); }, { signal: this.gone.signal });
    // Toujours « à reprendre » : en SCORM 2004, une sortie « normale » efface note et réussite à la réouverture (constaté dans Moodle 5.2).
    if (!this.langs) window.addEventListener('pagehide', () => this.lms?.terminate(true, true));
    this.root.dataset.ready = '1';
  }

  // ------------------------------------------------------------------ construction du DOM
  private build() {
    const W = this.course.slideSize.cx / EMU_PER_PX, H = this.course.slideSize.cy / EMU_PER_PX;
    this.root.setAttribute('aria-label', this.t('player.region'));
    this.root.dataset.skin = this.cfg.skin;
    const header = el('header', 'lp-head');
    this.titleEl = el('h1', 'lp-title', {}, this.course.title);
    this.titleEl.title = this.course.title;
    this.counter = el('p', 'lp-counter');
    this.lockBadge = el('p', 'lp-lock', { hidden: '' });
    if (this.cfg.speakers && this.cfg.skin === 'full') this.who = new SpeakerView(this.t, r => (LRT.vault && !r.startsWith('data:') ? LRT.vault.url(r) : Promise.resolve(r)));
    header.append(this.titleEl, ...(this.who ? [this.who.badge] : []), this.counter, this.lockBadge);
    const frame = el('main', 'lp-frame');
    this.stage.style.width = `${W}px`; this.stage.style.height = `${H}px`;
    this.gone.signal.addEventListener('abort', this.voice.look(this.root));
    this.cam.attach(this.cfg.camera, frame, k => this.t(k), () => this.layout()); frame.append(this.stage, this.cam.root, this.voice.captions, ...(this.who ? [this.who.card] : [])); this.frame = frame; void this.watermark(frame);
    this.stage.addEventListener('click', ev => this.onStageClick(ev));
    this.stage.addEventListener('lrt-sound', ev => { const u = this.assets[(ev as CustomEvent).detail.media as string]; if (u) this.fx.play(u, false, true); });
    this.stage.addEventListener('lrt-action', ev => this.onAction((ev as CustomEvent).detail.action as Action));
    this.root.append(header, frame);
    if (this.cfg.skin === 'full') this.root.append(this.buildControls(), this.buildOutline(), ...(this.docs ? [this.docs.root] : []), ...(this.review ? [this.review.root] : []), ...(this.notes ? [this.notes.root] : [])); this.setLook(this.cfg.look);
    this.root.appendChild(this.live);
    this.mount.appendChild(this.root);
    const fit = () => {
      frame.style.setProperty('--cam', '0px'); const r = frame.getBoundingClientRect(), g = this.insets, sk = stageOf(this.cfg.look); // mesurée sans la place de l'intervenant
      const fw = (r.width || window.innerWidth) - 2 * g.x, cw = this.cam.width(fw) || (this.who?.side(this.besideWidth(fw)) ?? 0); frame.style.setProperty('--cam', cw + 'px'); const k = Math.min((fw - cw) / W, ((r.height || window.innerHeight) - g.t - g.b) / H);
      this.stage.style.transform = `scale(${+Math.max(0.05, k).toFixed(5)})`; if (this.cfg.look) this.stage.style.borderRadius = sk.radius ? `${(sk.radius / Math.max(0.05, k)).toFixed(1)}px` : '';
    };
    for (const e of ['pointermove', 'pointerdown', 'keydown', 'focusin']) this.root.addEventListener(e, this.stir, { signal: this.gone.signal, passive: true });
    this.layout = fit; window.addEventListener('resize', () => { this.arrange(); fit(); }, { signal: this.gone.signal }); requestAnimationFrame(fit); fit();
    document.addEventListener('keydown', ev => this.onKey(ev), { signal: this.gone.signal });
  }

  private button(cls: string, label: string, onClick: () => void, icon: string) {
    const b = el('button', `lp-btn ${cls}`, { type: 'button', 'aria-label': label, title: label });
    b.appendChild(el('span', `lp-ico lp-ico-${icon}`, { 'aria-hidden': 'true' }));
    b.addEventListener('click', ev => { ev.stopPropagation(); onClick(); });
    return b;
  }

  /** Filigrane (F-144) : posé sur les diapositives, cliquable seulement s'il porte un lien. */
  private async watermark(frame: HTMLElement) {
    const m = this.cfg.mark; if (!m) return; const i = el('img', 'lp-mark', { alt: m.alt, src: LRT.vault ? await LRT.vault.url(m.src) : m.src, draggable: 'false' }); let e: HTMLElement = i;
    if (m.link && /^https?:/i.test(m.link)) { e = el('a', 'lp-mark', { href: m.link, target: '_blank', rel: 'noopener noreferrer' }); i.className = ''; if (!m.alt) e.setAttribute('aria-label', new URL(m.link).hostname); e.appendChild(i); } e.dataset.pos = m.pos; e.style.opacity = String(m.opacity / 100); frame.appendChild(e);
  }

  private buildControls() {
    const bar = (this.bar = el('div', 'lp-controls', { role: 'toolbar', 'aria-label': this.t('controls') })); this.timeEl = el('p', 'lp-time', { 'aria-hidden': 'true', hidden: '' });
    this.outlineBtn = this.button('lp-outline-btn', this.t('outline'), () => this.toggleOutline(), 'outline');
    this.outlineBtn.setAttribute('aria-expanded', 'false');
    this.outlineBtn.setAttribute('aria-controls', 'lp-outline');
    this.outlineBtn.append(el('span', 'lp-bl', { 'aria-hidden': 'true' }, this.t('outline')));
    const prev = (this.prevBtn = this.button('lp-prev', this.t('prev'), () => void this.prev(), 'prev')); prev.append(el('span', 'lp-bl', { 'aria-hidden': 'true' }, this.t('prev')));
    this.playBtn = this.button('lp-play', this.t('pause'), () => this.togglePlay(), 'pause');
    const next = (this.nextBtn = this.button('lp-next', this.t('next'), () => void this.next(), 'next')); next.prepend(el('span', 'lp-bl', { 'aria-hidden': 'true' }, this.t('next')));
    const replay = this.button('lp-replay', this.t('replay'), () => void this.replay(), 'replay');
    const progress = el('div', 'lp-progress');
    this.slideBar = el('div', 'lp-slidebar', { role: this.cfg.progressSeek ? 'slider' : 'progressbar', 'aria-label': this.t('progress.slide'), tabindex: this.cfg.progressSeek ? '0' : '-1', 'aria-valuemin': '0' });
    this.slideBar.appendChild(el('span', 'lp-fill'));
    if (this.cfg.progressSeek) {
      this.slideBar.addEventListener('click', ev => { ev.stopPropagation(); const r = this.slideBar.getBoundingClientRect(); void this.seekFraction((ev.clientX - r.left) / Math.max(1, r.width)); });
      this.slideBar.addEventListener('keydown', ev => this.onSliderKey(ev));
    }
    this.courseBar = el('div', 'lp-coursebar', { role: 'progressbar', 'aria-valuemin': '0' });
    this.courseBar.appendChild(el('span', 'lp-fill'));
    progress.append(this.slideBar, this.courseBar);
    bar.append(this.outlineBtn, prev, this.playBtn, next, replay, progress, this.timeEl, ...this.voice.controls((c, l, f, i) => this.button(c, l, f, i), m => { this.muteStage(m); this.fx.mute(m); }), ...(Object.values(this.cfg.slides).some(s => s.narration?.cams?.length) ? [this.cam.control((l, f) => this.button('lp-camera', l, f, 'camera'), k => this.t(k))] : []), ...this.speedControl(), ...this.langControl());
    bar.append(...this.reviewControl(), ...this.notesControl(), ...this.docsControl());
    if (document.fullscreenEnabled) bar.appendChild(this.button('lp-fs', this.t('fullscreen'), () => void (this.langs ? this.mount : this.root).requestFullscreen?.().catch(() => undefined), 'fullscreen'));
    return bar;
  }

  private langControl() {
    if (!this.langs) return []; const c = this.langs.cur, l = this.t('language', { l: c.name }), b = (this.langButton = el('button', 'lp-btn lp-lang', { type: 'button', 'aria-label': l, title: l }, c.lang.split('-')[0].toUpperCase()));
    b.addEventListener('click', ev => { ev.stopPropagation(); this.langs!.choose(); }); return [b];
  }
  /** Changement de langue : position enregistrée, puis lecteur entièrement retiré. */
  async leave() {
    this.pause(); this.quiz?.run.leave(); this.quiz?.run.stopClock(); window.clearTimeout(this.quizSave); await this.persist(); this.gone.abort(); this.voice.stop(); this.fx.stop();
    this.quiz?.dispose(); this.act?.dispose(); this.talk?.dispose(); this.book?.dispose(); this.web?.dispose(); this.web = null; this.quiz = null; this.act = null; this.talk = null; this.book = null; this.thumbs?.dispose(); this.engine.dispose(); this.root.remove();
  }
  get isPlaying() { return this.playing; }
  lost() { this.say(this.t('lms.lost')); }
  focusStage() { if (!this.root.querySelector('.lp-start, .lp-dialog')) (this.langButton ?? this.stage).focus(); }

  private buildOutline() {
    this.outline = el('nav', 'lp-outline', { id: 'lp-outline', 'aria-label': this.t('outline'), hidden: '' });
    const h = el('h2', 'lp-outline-title', { tabindex: '-1' }, this.t('outline'));
    const close = this.button('lp-outline-close', this.t('outline.close'), () => this.toggleOutline(false), 'close');
    const label = el('label', 'lp-search-label', { for: 'lp-search' }, this.t('outline.search')); this.sumEl = el('p', 'lp-sum', { hidden: '' }); this.sumEl.append(el('span', 'lp-sum-t'), el('span', 'lp-sum-b', { 'aria-hidden': 'true' }, '')); this.sumEl.lastElementChild!.append(el('i'));
    this.searchInput = el('input', 'lp-search', { id: 'lp-search', type: 'search', autocomplete: 'off' });
    this.searchStatus = el('p', 'lp-search-status', { role: 'status' });
    this.searchInput.addEventListener('input', () => void this.renderOutline());
    this.outlineList = el('ol', 'lp-outline-list');
    this.outline.append(h, close, this.sumEl, label, this.searchInput, this.searchStatus, this.outlineList);
    this.outline.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.stopPropagation(); this.toggleOutline(false); } });
    return this.outline;
  }

  private async renderOutline() {
    if (!this.outlineList) return;
    const q = this.searchInput?.value ?? '';
    let keys: Set<string> | null = null;
    if (q.trim()) {
      if (!this.searchIdx) this.searchIdx = await LRT.get<SearchIndex>('search').catch(() => ({ format: 'loriot.search', version: 1, entries: [] }) as SearchIndex);
      const hits = search(this.searchIdx, q);
      keys = new Set(hits.map(h => h.key));
      this.searchStatus.textContent = hits.length ? this.t('outline.results', { n: hits.length }) : this.t('outline.noResult', { q });
    } else this.searchStatus.textContent = '';
    const active = this.outlineList.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined; const wide = this.thumbWidth(); if (this.thumbs && this.thumbs.wide !== wide) { this.thumbs.dispose(); this.thumbs = null; } if (wide && !this.thumbs) this.thumbs = new Thumbs({ still: k => this.engine.still(k).then(e => { if (this.logic) for (const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); w.nextNode();) { const x = w.currentNode; if (x.nodeValue!.includes('{{')) x.nodeValue = this.logic.fill(x.nodeValue!); } return e; }), width: this.course.slideSize.cx / EMU_PER_PX, height: this.course.slideSize.cy / EMU_PER_PX }, wide, this.outline); const keepX = this.outlineList.scrollLeft;
    this.outlineList.replaceChildren();
    this.course.slides.forEach((s, i) => {
      // Masquées : absentes du plan (F-051) ; une recherche ne les fait pas apparaître non plus.
      if ((s.hidden && !this.path) || (keys && !keys.has(s.key))) return;
      // Parcours : le plan montre le chemin fait, pas les branches que l'apprenant n'a pas prises.
      if (this.path && this.cfg.navigation !== 'free' && i !== this.nav.current && !this.nav.seen.has(s.key) && !this.nav.trail.includes(s.key)) return;
      const li = el('li', 'lp-outline-item');
      const b = el('button', 'lp-outline-link', { type: 'button' });
      const n = el('span', 'lp-outline-n', { 'aria-hidden': 'true' }, String(this.nav.rank(i)));
      const title = el('span', 'lp-outline-t');
      for (const [part, hit] of highlight(this.fill(s.title), q)) title.appendChild(hit ? el('mark', undefined, {}, part) : document.createTextNode(part));
      b.append(n, title);
      const states: string[] = [];
      if (i === this.nav.current) { b.setAttribute('aria-current', 'true'); states.push(this.t('outline.current')); li.classList.add('is-current'); }
      if (this.nav.seen.has(s.key)) { states.push(this.t('outline.seen')); li.classList.add('is-seen'); }
      const refusal = this.nav.check(i, 'outline');
      if (refusal) { b.setAttribute('aria-disabled', 'true'); if (refusal === 'notSeen') states.push(this.t('outline.unavailable')); }
      if (states.length) b.appendChild(el('span', 'lp-sr', {}, ', ' + states.join(', ')));
      b.addEventListener('click', ev => { ev.stopPropagation(); void this.go(i, 'outline'); });
      b.dataset.key = s.key; if (this.thumbs) { const th = this.thumbs.box(s.key, refusal === 'notSeen' || refusal === 'quiz'); li.classList.add('has-thumb'); li.appendChild(th); li.onclick = ev => { ev.stopPropagation(); void this.go(i, 'outline'); }; }
      li.appendChild(b); this.outlineList.appendChild(li);
    });
    this.outlineList.scrollLeft = keepX; this.summary(); if (active) this.outlineList.querySelector<HTMLElement>(`button[data-key="${active}"]`)?.focus({ preventScroll: true });
    // la diapositive en cours reste visible dans un sommaire fixé
    const now = this.course.slides[this.nav.current]?.key, at = this.outlineList.querySelector<HTMLElement>('.is-current'); if (at && now !== this.outlineAt && this.root.dataset.pin) { this.outlineAt = now; const strip = this.strip, box = strip ? this.outlineList : this.outline, a = at.getBoundingClientRect(), b = box.getBoundingClientRect(); if (strip) box.scrollLeft += a.left - b.left - (b.width - a.width) / 2; else if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += a.top - b.top - (b.height - a.height) / 2; }
  }

  private get strip() { return this.root.dataset.pin === 'top' || this.root.dataset.pin === 'bottom'; }
  /** Largeur des miniatures du sommaire ; 0 : aucune. */
  private thumbWidth() { const m = this.lay?.thumbs ?? (this.cfg.thumbs === false ? 'none' : 'small'); return m === 'none' ? 0 : m === 'small' ? 96 : this.strip ? 148 : Math.min(400, ((this.lay && outlineWidth(this.lay)) ?? 300) - 56); }
  /** Avancement en tête du sommaire. */
  private summary() { if (!this.sumEl || this.sumEl.hidden) return; const n = this.path ? this.nav.seen.size : this.nav.seenVisibleCount(), of = this.nav.visible.length, k = this.path ? this.along().part : of ? n / of : 0; this.sumEl.firstElementChild!.textContent = this.path ? this.t('path.step', { n: this.along().n }) : this.t('outline.sum', { n, total: of, p: Math.round(100 * k) }); (this.sumEl.querySelector('i') as HTMLElement).style.width = `${Math.round(100 * k)}%`; }
  private toggleOutline(force?: boolean) {
    if (!this.outline) return;
    const open = force ?? this.outline.hidden; if (this.root.dataset.pin) this.folded = !open; else if (this.outlineBtn.hidden && open) return;
    this.outline.hidden = !open;
    this.outlineBtn.setAttribute('aria-expanded', String(open));
    if (open && this.docs && !this.docs.root.hidden && !this.root.dataset.pin) { this.docs.open(false); this.docsBtn!.setAttribute('aria-expanded', 'false'); }
    if (open) { void this.renderOutline(); (this.outline.querySelector('.lp-outline-title') as HTMLElement).focus(); }
    else this.outlineBtn.focus(); this.grid(); this.layout();
  }

  // ------------------------------------------------------------------ navigation
  private settings(i = this.nav.current): SlideSettings { return this.nav.settings(i); }

  private lay: Layout | null = null; private worn: string[] = []; private folded = false; private foldedFor = ''; private force = false; private logoEl: HTMLElement | null = null; private linksEl: HTMLElement | null = null; private outlineAt?: string;
  private bar!: HTMLElement; private prevBtn!: HTMLButtonElement; private nextBtn!: HTMLButtonElement; private timeEl: HTMLElement | null = null; private sumEl!: HTMLElement;
  /** Place prise autour de la diapositive : marge choisie, flèches latérales, barre flottante. */
  private insets = { x: 0, t: 0, b: 0 };
  /** Pose l'habillage (au départ, ou depuis l'éditeur qui le montre en direct). */
  setLook(k: Look | undefined) {
    this.cfg.look = k; const v = lookVars(k), s = this.root.style, c = this.root.classList; for (const n of this.worn) s.removeProperty(n); this.worn = Object.keys(v); for (const [n, x] of Object.entries(v)) s.setProperty(n, x); c.toggle('has-look', !!k); c.toggle('has-bar', '--lb-surface' in v); const y = stageOf(k); c.toggle('has-shadow', y.shadow); c.toggle('has-border', y.border); if (!y.radius) this.stage.style.borderRadius = '';
    for (const [a, x] of [['btn', k?.buttons], ['big', k?.large && 'on'], ['titleat', k?.titleAt]] as const) if (x) this.root.dataset[a] = x; else delete this.root.dataset[a];
    if (this.titleEl) { void this.logo(); void this.backdrop(); this.links(); this.foldedFor = ''; this.force = true; this.arrange(); this.force = false; }
  }
  private async backdrop() { const k = this.cfg.look, b = k?.backdrop; let src = b?.src; if (src && LRT.vault && !src.startsWith('data:')) src = await LRT.vault.url(src); if (this.cfg.look === k) this.frame.style.background = this.cfg.skin === 'full' && (b || k?.motif) ? backdropCss(k, src) : ''; }
  private async logo() {
    this.logoEl?.remove(); this.logoEl = null; const g = this.cfg.look?.logo; if (!g?.src || this.cfg.skin !== 'full') return; const src = LRT.vault && !g.src.startsWith('data:') ? await LRT.vault.url(g.src) : g.src; if (this.cfg.look?.logo !== g) return; const i = el('img', 'lp-logo', { src, alt: g.alt }); let e: HTMLElement = i;
    if (g.link && /^https?:/i.test(g.link)) { e = el('a', 'lp-logo-a', { href: g.link, target: '_blank', rel: 'noopener noreferrer' }); if (!g.alt) e.setAttribute('aria-label', new URL(g.link).hostname); e.appendChild(i); } i.addEventListener('load', () => this.layout()); (this.logoEl as HTMLElement | null)?.remove();
    if (g.at === 'outline') this.outline.prepend(e); else if (g.at === 'bar') this.bar.prepend(e); else if (g.at === 'end') this.titleEl.parentElement!.append(e); else this.titleEl.before(e); this.logoEl = e;
  }
  /** Liens de l'auteur (contact, intranet…) : dans la barre de titre, ou au bas du sommaire quand elle manque ou que l'écran est étroit. */
  private links() {
    this.linksEl?.remove(); this.linksEl = null; const l = (this.cfg.look?.links ?? []).filter(x => x.label && /^(https?:\/\/|mailto:)/i.test(x.url)); if (!l.length || this.cfg.skin !== 'full') return;
    const n = (this.linksEl = el('nav', 'lp-links', { 'aria-label': this.t('links') })); for (const x of l) { const a = el('a', undefined, { href: x.url, ...(/^http/i.test(x.url) ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }, x.label); if (/^http/i.test(x.url)) a.append(el('span', 'lp-sr', {}, ' ' + this.t('link.external'))); a.addEventListener('click', ev => ev.stopPropagation()); n.append(a); }
  }
  /** Disposition de la diapositive en cours : zones et commandes présentes, sommaire fixé sur un côté si la place le permet. */
  private arrange() {
    if (this.cfg.skin !== 'full' || !this.outline) return; const l = (this.lay = layoutFor(this.cfg.look, this.settings().look)), d = this.root.dataset, vw = this.root.clientWidth || window.innerWidth, wide = vw >= 900, busy = !!this.settings().content, pin = wide && !this.attachedWide() && l.outline !== 'drawer' && l.outline !== 'none' ? l.outline : '', was = d.pin ?? '';
    d.layout = l.id; d.title = l.title ? 'on' : 'off'; d.progress = l.progress; d.pin = pin; const lone = !l.title; this.counter.hidden = !l.counter; const spot = lone ? this.courseBar.parentElement! : null; if (spot) { if (this.counter.previousElementSibling !== spot) spot.after(this.counter, this.lockBadge); if (this.who) spot.after(this.who.badge); } else if (this.counter.parentElement !== this.titleEl.parentElement) this.titleEl.after(...(this.who ? [this.who.badge] : []), this.counter, this.lockBadge);
    for (const [c, k] of [['play', 'lp-play'], ['replay', 'lp-replay'], ['sound', 'lp-mute'], ['speed', 'lp-speed'], ['fullscreen', 'lp-fs']] as [typeof COMMANDS[number], string][]) { const b = this.root.querySelector<HTMLElement>('.lp-controls .' + k); if (b) b.hidden = !!l.hide?.includes(c); }
    // Un quiz ou une activité a ses propres boutons en bas : ni barre posée dessus, ni flèches sur les côtés.
    const roomy = vw >= 600, set = (k: string, v: string | false | undefined) => { if (v) d[k] = v; else delete d[k]; }, float = l.bar === 'float' && roomy && !busy, fade = !!l.fade && roomy && !busy, sides = !!l.sides && roomy && !busy;
    set('bar', float ? 'float' : l.bar === 'top' ? 'top' : ''); set('fade', fade && 'on'); set('sides', sides && 'on'); set('names', l.names && roomy && 'on'); set('line', l.line && 'on'); set('align', l.align); set('drawer', l.side); set('strip', this.strip && 'on'); set('thumbs', l.thumbs); for (const x of ['num', 'seen', 'find'] as const) set('no' + x, l.bare?.includes(x) && 'on'); if (!fade) delete d.idle;
    const w = outlineWidth(l); if (w) this.outline.style.setProperty('--lp-plan', `${w}px`); else this.outline.style.removeProperty('--lp-plan'); this.sumEl.hidden = !l.sum; if (this.timeEl) this.timeEl.hidden = !l.time || !this.voice.on;
    if (sides !== (this.prevBtn.parentElement === this.root)) { const f = document.activeElement as HTMLElement | null; if (sides) { this.frame.before(this.prevBtn); this.frame.after(this.nextBtn); } else { this.outlineBtn.after(this.prevBtn); (this.playBtn.parentElement === this.bar ? this.playBtn : this.prevBtn).after(this.nextBtn); } if (f === this.prevBtn || f === this.nextBtn) f.focus(); }
    if (this.linksEl) { const up = l.title && vw >= 700; const to = up ? this.titleEl.parentElement! : this.outline; if (this.linksEl.parentElement !== to) { if (up) this.titleEl.after(this.linksEl); else to.append(this.linksEl); } }
    this.outlineBtn.hidden = l.outline === 'none'; const show = (on: boolean) => { this.outline.hidden = !on; this.outlineBtn.setAttribute('aria-expanded', String(on)); if (on) void this.renderOutline(); };
    if (l.outline === 'none') this.outline.hidden = true; else if (pin && (pin !== was || this.force)) { if (this.foldedFor !== l.id) { this.foldedFor = l.id; this.folded = !!l.shut; } this.outlineAt = undefined; show(!this.folded); } else if (!pin && was) show(false); else if (!this.outline.hidden) void this.renderOutline();
    const m = stageOf(this.cfg.look).margin; this.insets = { x: Math.max(m, sides ? (l.names ? 128 : 72) : 0), t: m, b: Math.max(m, float && !fade ? 84 : 0) }; const s = this.frame.style; for (const [k, v] of [['--in-x', this.insets.x], ['--in-t', this.insets.t], ['--in-b', this.insets.b]] as const) if (v) s.setProperty(k, `${v}px`); else s.removeProperty(k);
    this.cam.prefer(l.cam, this.cfg.camera); this.grid(); this.layout();
  }
  /** Zones de la fenêtre : titre, sommaire, diapositive, commandes. Rien n'est écrit pour la disposition d'origine. */
  private grid() {
    const s = this.root.style, d = this.root.dataset, pin = this.outline.hidden ? '' : d.pin, bar = d.bar, over = bar === 'float' || d.fade === 'on'; for (const k of ['grid-template-areas', 'grid-template-columns', 'grid-template-rows']) s.removeProperty(k); d.grid = pin || bar || over || d.sides ? 'on' : ''; if (!d.grid) return;
    const side = pin === 'left' || pin === 'right', row = (x: string) => (side ? (x === 'frame' ? (pin === 'left' ? 'out frame' : 'frame out') : `${x} ${x}`) : x), rows: [string, string][] = [['head', 'auto']]; if (bar === 'top' && !over) rows.push(['bar', 'auto']); if (pin === 'top') rows.push(['out', 'auto']); rows.push(['frame', 'minmax(0, 1fr)']); if (pin === 'bottom') rows.push(['out', 'auto']); if (bar !== 'top' && !over) rows.push(['bar', 'auto']);
    const w = 'var(--lp-plan, clamp(220px, 24vw, 320px))'; s.gridTemplateAreas = rows.map(x => `"${row(x[0])}"`).join(' '); s.gridTemplateRows = rows.map(x => x[1]).join(' '); s.gridTemplateColumns = side ? (pin === 'left' ? `${w} minmax(0, 1fr)` : `minmax(0, 1fr) ${w}`) : 'minmax(0, 1fr)'; const pw = this.lay && outlineWidth(this.lay); if (side && pw) s.gridTemplateColumns = s.gridTemplateColumns.replace(w, `${pw}px`);
  }
  /** Barre qui s'efface : visible au moindre geste, à la pause, et tant que le clavier est dedans. */
  private stir = () => { window.clearTimeout(this.idle); delete this.root.dataset.idle; if (this.root.dataset.fade === 'on') this.idle = window.setTimeout(() => { if (this.playing && this.root.dataset.fade === 'on' && !this.bar.contains(document.activeElement) && !this.bar.matches(':hover') && this.outline.hidden) this.root.dataset.idle = '1'; }, 2600); };
  private idle = 0;
  private attachedWide() { return !!this.settings().content && (this.root.clientWidth || window.innerWidth) < 1200; }

  /** Pose les règles (au départ, à la reprise, ou depuis l'éditeur qui les essaie). */
  setLogic(f: LogicFile | undefined, saved?: LogicSaved) {
    if (this.cfg.scenario?.on && !f?.on) f = { on: true, vars: f?.vars ?? [], states: {}, rules: [] }; this.cfg.logic = f; this.view = null;
    this.logic = f?.on ? new Logic(f, { lang: this.cfg.lang, yes: this.t('logic.yes'), no: this.t('logic.no'), seen: k => this.nav.seen.has(k), passed: k => { const r = this.quizzes.get(k)?.r; return !!r && r.ok !== false; }, score: k => this.quizzes.get(k)?.r?.pc ?? 0, changed: () => { this.view?.refresh(); this.onLogic?.(); void this.persist(); }, say: t => this.note(t) }, saved) : null;
  }
  /** Joue les règles d'un événement ; vrai si elles emmènent ailleurs. */
  private rules(on: 'click' | 'hover' | 'enter' | 'end' | 'next', obj?: string): boolean {
    if (!this.logic || this.filming) return false; if (on === 'click' || on === 'hover' || on === 'next') this.logic.fresh();
    const to = this.logic.fire(on, { slide: this.nav.slides[this.nav.current]?.key, obj }); if (this.logic.looped) { this.root.dataset.logic = 'loop'; console.warn('Omegia : des règles se relancent sans fin, elles ont été arrêtées.'); return false; }
    return this.follow(to);
  }
  private follow(to: string | null): boolean {
    if (!to) return false; if (to === 'end') { this.close(); return true; } if (to === 'next' && this.path) { void this.travel(this.path.from(this.nav.slides[this.nav.current].key, this.quizzes.get(this.nav.slides[this.nav.current].key)?.r?.ok === false)); return true; } const i = to === 'next' ? this.nav.nextTarget() : to === 'prev' ? this.nav.prevTarget() : this.nav.indexOf(to); if (i === null || i < 0) return false; void this.go(i, 'link'); return true;
  }

  // ------------------------------------------------------------------ parcours scénarisé
  path: Scenario | null = null; /** fin atteinte (« » : sans avis), null avant */ private ended: EndResult | null = null; onPath: ((slide: string) => void) | null = null;
  /** Pose le parcours (au départ, ou depuis l'éditeur qui l'essaie). */
  setPath(f: ScenarioFile | undefined) {
    this.cfg.scenario = f; this.nav.trail = []; this.nav.grant = -1; this.ended = null;
    this.path = f?.on ? new Scenario(f, { has: k => this.nav.indexOf(k) >= 0, judged: k => ['quiz', 'dialogue'].includes(this.cfg.slides[k]?.content?.kind ?? ''), seen: k => this.nav.seen.has(k), logic: () => this.logic }) : null;
    this.nav.path = this.path ? { peek: k => { const s = this.path!.from(k, false, false); return s.kind === 'slide' ? s.slide : null; } } : null;
  }
  /** Première diapositive : celle du parcours, sinon la première qui n'est pas masquée. */
  private first(): number {
    if (this.path) { let s = this.path.start(); for (let k = 0; k < 20 && s.kind === 'ask'; k++) s = this.path.answer(s.node.id, s.node.kind === 'ask' ? s.node.options[0].id : 'next'); if (s.kind === 'slide') return this.nav.indexOf(s.slide); }
    return this.nav.slides[0]?.hidden ? this.nav.linear(-1, 1) ?? 0 : 0;
  }
  /** Étape en cours et part du chemin parcourue, au plus court jusqu'à une fin. */
  private along() { const k = this.nav.slides[this.nav.current]?.key ?? '', n = this.nav.trail.length + 1, left = this.path!.left(k); return { n, left, part: n / (n + left + (left ? 0 : 0.25)) }; }
  /** Avancer : règles d'abord, puis parcours ou ordre des diapositives. `ok` : résultat du quiz que l'apprenant vient de finir. */
  private async onward(via: NavVia, ok?: boolean | null) {
    if (this.busy) return; const open = this.frame.querySelector<HTMLElement>('.lp-ask h2'); if (open) { open.focus(); return; } const asked = via === 'next' || via === 'keyboard', key = this.nav.slides[this.nav.current]?.key ?? '';
    if (this.nav.locked() && asked) { this.refuse('locked'); return; }
    if (this.path && ok === undefined) { const c = this.settings().content, r = this.quizzes.get(key)?.r; if (c && !r && (c.kind === 'quiz' || c.kind === 'dialogue' || c.gate !== 'none')) { this.refuse('quiz'); return; } ok = r ? r.ok : null; }
    if (this.rules('next')) return;
    if (!this.path) { const to = this.nav.nextTarget(); if (to === null && this.cfg.look?.end) { if (this.nav.gateOpen(key)) this.close(); else this.refuse('quiz'); return; } await this.go(to, via); return; }
    if (!this.path.holds(key)) { const t = this.nav.trail.length ? this.nav.prevTarget() : this.first(); this.nav.grant = t ?? -1; await this.go(t, 'prev'); return; } // diapositive hors du parcours, ouverte par un lien : retour au chemin
    await this.travel(this.path.from(key, ok === false));
  }
  private async travel(s: Stop) {
    if (s.kind === 'slide') { this.nav.grant = this.nav.indexOf(s.slide); if (this.nav.grant === this.nav.current) { await this.replay(); return; } await this.go(this.nav.grant, 'advance'); }
    else if (s.kind === 'ask') this.ask(s.node); else if (s.kind === 'end') this.arrive(s.node);
    else if (s.kind === 'loop') { this.root.dataset.logic = 'loop'; console.warn('Omegia : le parcours tourne en rond, il a été arrêté.'); this.refuse('disabled'); }
    else if (this.quizzes.get(this.nav.slides[this.nav.current].key)?.r?.ok === false) this.refuse('quiz'); else { this.finish(''); this.refuse('outOfRange'); }
  }
  private panel(title: string, text: string, buttons: [string, string, () => void][], back: boolean) {
    this.frame.querySelector('.lp-ask')?.remove(); const box = el('div', 'lp-ask', { role: 'dialog', 'aria-labelledby': 'lp-ask-t' }), h = el('h2', undefined, { id: 'lp-ask-t', tabindex: '-1' }, this.fill(title)), shut = () => { box.remove(); this.stage.inert = !!this.settings().content; };
    box.append(h); if (text.trim()) box.append(el('p', undefined, {}, this.fill(text))); const l = el('div', 'lp-ask-b'); for (const [cls, t, fn] of buttons) { const b = el('button', cls, { type: 'button' }, this.fill(t)); b.addEventListener('click', ev => { ev.stopPropagation(); shut(); fn(); }); l.append(b); } box.append(l);
    const quit = () => { shut(); this.stage.focus?.(); }; if (back) { const b = el('button', 'lp-ask-back', { type: 'button' }, this.t('path.back')); b.addEventListener('click', ev => { ev.stopPropagation(); quit(); }); box.append(b); box.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.stopPropagation(); quit(); } }); }
    box.addEventListener('click', ev => ev.stopPropagation()); this.stage.inert = true; this.frame.appendChild(box); h.focus();
  }
  private ask(n: Extract<SNode, { kind: 'ask' | 'message' }>) {
    const go = (p: string) => () => { this.logic?.fresh(); void this.travel(this.path!.answer(n.id, p)); }; this.onPath?.('#' + n.id);
    if (n.kind === 'message') this.panel(n.text, '', [['lp-btn-primary', this.t('path.continue'), go('next')]], true); else this.panel(n.text || this.t('path.choose'), '', n.options.map(o => ['lp-btn-secondary lp-ask-o', o.label, go(o.id)]), true);
  }
  private finish(r: EndResult) { if (this.ended !== 'pass') this.ended = r; this.nav.markEnded(); this.checkCompletion(); this.updateUi(); void this.persist(); }
  /** Fin du parcours : bilan transmis, puis l'apprenant choisit de fermer ou de recommencer. */
  private arrive(n: Extract<SNode, { kind: 'end' }>) {
    this.onPath?.('#' + n.id); this.pause(); this.finish(n.result); this.root.dataset.end = n.id;
    this.panel(this.t('path.end'), n.text, [['lp-btn-primary', this.t('path.close'), () => this.endModule()], ['lp-btn-secondary', this.t('path.again'), () => { void this.restart(); }]], true);
  }
  private async restart() { this.memo.clear(); this.nav.seen.clear(); this.nav.trail = []; delete this.root.dataset.end; if (this.logic) this.setLogic(this.cfg.logic); await this.show(this.first(), { via: 'resume', transition: false }); this.play(); this.stage.focus?.(); }

  /** Essai dans l'éditeur : le parcours en cours d'écriture, depuis le départ, sans rien garder de l'essai précédent. */
  async rehearse(f: ScenarioFile, vars: LVar[]) { const l = this.cfg.logic; this.quizzes.clear(); this.setPath({ ...f, on: true }); this.setLogic({ on: true, vars, states: l?.states ?? {}, rules: l?.rules ?? [] }); this.frame.querySelector('.lp-ask')?.remove(); await this.restart(); }

  private async show(i: number, o: { via: NavVia; transition?: boolean; forceFinal?: boolean; restore?: Memo }) {
    this.busy = true;
    try {
      const prev = this.engine.current;
      if (prev && this.nav.current >= 0) this.memo.set(this.nav.slides[this.nav.current].key, prev.state());
      this.quiz?.dispose(); this.quiz = null; this.act?.dispose(); this.act = null; this.talk?.dispose(); this.talk = null; this.book?.dispose(); this.book = null; this.web?.dispose(); this.web = null;
      this.nav.enter(i, o.via); this.arrange(); this.frame.querySelector('.lp-note')?.remove(); this.frame.querySelector('.lp-ask')?.remove(); this.onPath?.(this.course.slides[i].key); this.view = null;
      const key = this.course.slides[i].key;
      const payload = await LRT.get<SlidePayload>(`s/${key}`);
      this.assets = { ...this.assets, ...payload.assets }; this.notes?.set(payload.slide.notes);
      const narr = this.settings().content ? undefined : this.settings().narration; if (LRT.vault) { await LRT.vault.ready(narr); await LRT.vault.ready(this.cfg.music?.find(m => m.slides.includes(key))); }
      this.voice.leave(); const p = await this.engine.load(key, { transition: o.transition ?? true, narration: narr });
      this.voice.enter(key, narr); this.cam.enter(narr?.cams); this.stepAt.clear();
      if (p.step >= 0) this.stepAt.set(p.step, p.transitionDur);
      const mode = this.settings().stateOnReturn ?? this.cfg.stateOnReturn;
      const memo = o.restore ?? this.memo.get(key);
      // Retour sur une diapositive vue : même règle pour le bouton, le plan, les liens, le clavier et la reprise (F-023, I-15).
      if (memo && (o.restore || mode === 'final')) { p.restore(memo.step, memo.triggers); if (memo.step >= 0) this.stepAt.set(p.step, -Infinity); }
      else if (o.forceFinal && mode === 'final') { p.restore(p.stepCount - 1, memo?.triggers ?? []); this.stepAt.set(p.step, -Infinity); }
      if (this.nav.seen.has(key) && (o.forceFinal || (memo && mode === 'final'))) this.nav.currentEnded = true;
      // diapositive narrée déjà terminée : affichée à la fin de sa narration ; reprise en cours de route : à l'étape atteinte
      if (narr && memo && (o.restore || mode === 'final')) this.voice.resume(memo.step, !o.restore || this.nav.seen.has(key) && memo.step >= p.stepCount - 1 && !!p.stepCount);
      else if (narr && o.forceFinal && mode === 'final') this.voice.resume(p.stepCount - 1, true);
      await this.openQuiz(i); this.view = this.logic && !this.attached ? new LogicView(this.logic, p.rendered.nodes, (on, obj) => this.rules(on, obj)) : null;
      this.setWeb(this.settings().web);
      this.announce();
      this.updateUi();
      this.prefetch(i);
      void this.persist();
    } finally { this.busy = false; }
    if (!o.restore) this.rules('enter');
  }

  private web: WebLayer | null = null;
  /** Contenus web de la diapositive en cours (F-062) ; `wait` faux dans l'éditeur : tout se voit tout de suite. */
  setWeb(items: WebItem[] | undefined, wait = true) {
    const l = this.settings().content ? [] : (items ?? []).filter(i => !this.filming || (!i.url && i.show === 'frame')); if (!l.length) { this.web?.dispose(); this.web = null; return; }
    if (!this.web) { this.web = new WebLayer(this.t); this.stage.appendChild(this.web.root); } this.web.set(l, wait && !this.filming);
  }
  private thumbs: Thumbs | null = null; private notes: NotesPanel | null = null; private notesBtn: HTMLButtonElement | null = null;
  private notesControl(): HTMLElement[] {
    if (!this.cfg.notes) return []; const b = (this.notesBtn = this.button('lp-notes-btn', this.t('notes'), () => this.toggleNotes(), 'notes')); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'lp-notes');
    this.notes = new NotesPanel(this.t, this.button('lp-notes-x', this.t('notes.close'), () => this.toggleNotes(false), 'close'), t => this.fill(t)); return [b];
  }
  /** Sous la diapositive, qui rétrécit d'autant ; le panneau reste ouvert d'une diapositive à l'autre. */
  private toggleNotes(on = !!this.notes?.root.hidden) { if (!this.notes) return; this.notes.root.hidden = !on; this.root.classList.toggle('has-notes', on); this.notesBtn!.setAttribute('aria-expanded', String(on)); this.layout(); if (on) this.notes.focus(); else this.notesBtn!.focus(); }
  private review: ReviewPanel | null = null; private reviewBtn: HTMLButtonElement | null = null;
  private reviewControl(): HTMLElement[] {
    if (!this.cfg.review) return []; const b = (this.reviewBtn = this.button('lp-review-btn', this.t('review'), () => this.toggleReview(), 'review')); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'lp-review');
    this.review = new ReviewPanel(this.cfg.review.course, this.course.title, (k, a) => this.t(k, a), { close: this.button('lp-outline-close', this.t('docs.close'), () => this.toggleReview(false), 'close'), toggle: o => this.toggleReview(o), count: n => { b.dataset.n = n ? String(n) : ''; } }); return [b];
  }
  private toggleReview(on = !!this.review?.root.hidden) { if (!this.review) return; if (on) { if (this.docs && !this.docs.root.hidden) this.toggleDocs(false); if (!this.root.dataset.pin && !this.outline.hidden) this.toggleOutline(false); } this.review.open(on); this.reviewBtn!.setAttribute('aria-expanded', String(on)); if (!on) this.reviewBtn!.focus(); }
  private docs: DocsPanel | null = null; private docsBtn: HTMLButtonElement | null = null;
  private docsControl(): HTMLElement[] {
    const l = this.cfg.docs ?? [], g = this.cfg.glossary ?? []; if (!l.length && !g.length) return []; const b = (this.docsBtn = this.button('lp-docs-btn', docsName(l.length > 0, g.length > 0, this.t), () => this.toggleDocs(), 'docs')); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'lp-docs');
    this.docs = new DocsPanel(l, this.t, this.cfg.lang, { glossary: g, fill: t => this.fill(t), prefix: this.langs ? this.langs.cur.dir + '/' : '', close: this.button('lp-outline-close', this.t('docs.close'), () => this.toggleDocs(false), 'close'), secret: LRT.vault ? (p, n) => void this.secretFile(p, n) : undefined, toggle: o => this.toggleDocs(o) }); return [b];
  }
  private toggleDocs(on = !!this.docs?.root.hidden) { if (!this.docs) return; if (on && !this.root.dataset.pin && !this.outline.hidden) this.toggleOutline(false); this.docs.open(on); this.docsBtn!.setAttribute('aria-expanded', String(on)); if (!on) this.docsBtn!.focus(); }

  // ------------------------------------------------------------------ quiz attaché (F-058, F-076, F-080, F-147)
  private async openQuiz(i: number) {
    const key = this.course.slides[i].key, c = this.cfg.slides[key]?.content; this.stage.inert = !!c; this.root.classList.toggle('has-quiz', !!c);
    if (!c) return;
    if (c.kind === 'activity') { await this.openActivity(key, c.activity!); return; }
    if (c.kind === 'book') { await this.openBook(key, c.book!); return; }
    if (c.kind === 'dialogue') { await this.openDialogue(key, c); return; }
    const file = await LRT.get<QuizFile>(`q/${c.quiz}`), memo = this.quizzes.get(key) ?? {}; this.quizzes.set(key, memo);
    this.quiz = new QuizView(file, {
      lang: this.cfg.lang, mediaUrl: r => r, learnerName: this.lms?.learnerName(), saved: memo.s,
      onChange: s => { memo.s = s; if (this.logic && this.quiz) this.logic.absorb(this.quiz.run.s.vars); window.clearTimeout(this.quizSave); this.quizSave = window.setTimeout(() => void this.persist(), 400); },
      onDone: (r, run) => this.quizDone(key, r, run),
      onContinue: r => { const t: ContentTarget = r.passed === false ? c.onFail : c.onPass; void this.quizGo(t, r.passed); },
    });
    if (memo.r) this.nav.currentEnded = true;
    this.frame.appendChild(this.quiz.root); this.quiz.start();
  }
  /** Activité (F-106) : état repris, achèvement quand tous les éléments ont été ouverts. */
  private async openActivity(key: string, id: string) {
    const file = await LRT.get<ActivityFile>(`a/${id}`), memo: QuizMemo = this.quizzes.get(key) ?? {}; this.quizzes.set(key, memo); if (memo.r) this.nav.currentEnded = true;
    const done = () => { if (!memo.r) memo.r = { pc: 100, ok: null, raw: 0, max: 0 }; this.nav.markEnded(); this.checkCompletion(); this.updateUi(); void this.persist(); this.root.dataset.activity = 'done'; };
    this.act = new ActivityView(file, { lang: this.cfg.lang, saved: memo.s as unknown as ActivitySaved | undefined, onDone: done, onChange: s => { memo.s = s as unknown as QuizSaved; window.clearTimeout(this.quizSave); this.quizSave = window.setTimeout(() => void this.persist(), 400); } });
    this.frame.appendChild(this.act.root); this.act.start(); if (this.act.done && !memo.r) done();
  }
  /** Livre à feuilleter (F-122) : page reprise, lecture comptée dans le suivi du module. */
  private async openBook(key: string, id: string) {
    const file = await LRT.get<BookFile>(`b/${id}`), memo: QuizMemo = this.quizzes.get(key) ?? {}; this.quizzes.set(key, memo); if (memo.r) this.nav.currentEnded = true;
    const done = () => { if (!memo.r) memo.r = { pc: 100, ok: null, raw: 0, max: 0 }; this.nav.markEnded(); this.checkCompletion(); this.updateUi(); void this.persist(); this.root.dataset.book = 'done'; };
    this.book = new BookView(file, { lang: this.cfg.lang, saved: memo.s as unknown as BookSaved | undefined, onDone: done, onChange: s => { memo.s = s as unknown as QuizSaved; window.clearTimeout(this.quizSave); this.quizSave = window.setTimeout(() => void this.persist(), 400); } });
    this.frame.appendChild(this.book.root); this.book.start(); if (this.book.done && !memo.r) done();
  }
  /** Dialogue à choix (F-094 à F-096) : même bilan qu'un quiz, chaque choix transmis dans l'ordre. */
  private async openDialogue(key: string, c: SlideContent) {
    const file = await LRT.get<DialogueFile>(`d/${c.dialogue}`), memo: QuizMemo & { n?: number } = this.quizzes.get(key) ?? {}; this.quizzes.set(key, memo); if (memo.r) this.nav.currentEnded = true;
    const done = (r: DialogueResult, path: Step[]) => { memo.n = (memo.n ?? 0) + 1; this.contentDone(key, { percent: r.percent, passed: r.passed, raw: r.raw, max: r.max }, choices(file, path, `${key}_${memo.n}`)); };
    this.talk = new DialogueView(file, { lang: this.cfg.lang, saved: memo.s as unknown as DialogueSaved | undefined, onDone: done, onContinue: r => void this.quizGo(r.passed === false ? c.onFail : c.onPass, r.passed), onChange: s => { memo.s = s as unknown as QuizSaved; window.clearTimeout(this.quizSave); this.quizSave = window.setTimeout(() => void this.persist(), 400); } });
    this.frame.appendChild(this.talk.root); this.talk.start();
  }
  private quizDone(key: string, r: QuizResult, run: QuizRun) { this.contentDone(key, r, interactions(run, `${key}_${this.quizzes.get(key)!.s?.used ?? 1}`)); }
  private contentDone(key: string, r: { percent: number; passed: boolean | null; raw: number; max: number }, list: InteractionRecord[]) {
    const m = this.quizzes.get(key)!, prev = m.r;
    if (!prev || r.percent >= prev.pc) m.r = { pc: r.percent, ok: r.passed || prev?.ok === true ? r.passed === null ? null : true : r.passed, raw: r.raw, max: r.max };
    else if (r.passed) prev.ok = true;
    this.lms?.interactions(list);
    this.nav.markEnded(); this.checkCompletion(); this.updateUi(); void this.persist();
    this.root.dataset.quiz = r.passed === null ? 'done' : r.passed ? 'passed' : 'failed';
  }
  private async quizGo(t: ContentTarget, ok: boolean | null) {
    if (this.path) { await this.onward('advance', ok); return; }
    if (t.kind === 'stay') return;
    if (t.kind === 'end') { this.close(); return; }
    if (t.kind === 'next' && this.rules('next')) return;
    const i = t.kind === 'slide' ? this.nav.indexOf(t.slide) : this.nav.nextTarget();
    if (i === null || i < 0) { if (this.cfg.look?.end) this.close(); else this.say(this.t('end')); return; }
    await this.go(i, 'advance');
  }
  /** Bilan du module : achèvement (diapositives, quiz notés compris), réussite et note (moyenne des quiz notés, 0 si non fait). */
  outcome(): Outcome {
    const met = (k: string) => !this.path || this.quizzes.has(k); // parcours : seuls comptent les quiz rencontrés
    const g = Object.entries(this.cfg.slides).filter(([k, s]) => s.content?.graded && this.nav.indexOf(k) >= 0 && met(k)).map(([k]) => this.quizzes.get(k)?.r), s = this.cfg.success ?? { kind: 'all' as const };
    let completed = this.path ? this.ended !== null : this.nav.completed(), passed: boolean | null = null;
    const main = Object.keys(this.cfg.slides).filter(k => this.cfg.slides[k].content?.graded && k !== s.pretest && this.nav.indexOf(k) >= 0 && met(k)).map(k => this.quizzes.get(k)?.r);
    const pre = s.pretest ? this.quizzes.get(s.pretest)?.r : undefined, use = main.length ? main : g, avg = use.length ? use.reduce((a, r) => a + (r?.pc ?? 0), 0) / use.length : 0;
    if (use.length && use.every(Boolean)) passed = s.kind === 'average' ? avg + 1e-9 >= (s.percent ?? 80) : use.every(r => r!.ok !== false);
    if (use.length && !use.every(Boolean) && !this.path) completed = false;                  // un quiz retenu non fait n'achève pas le module
    let score = use.some(Boolean) ? avg : undefined;
    if (this.path && completed && (this.ended === 'pass' || this.ended === 'fail')) passed = this.ended === 'pass';
    if (pre?.ok) { completed = true; passed = true; score = Math.max(score ?? 0, pre.pc); }
    return { completed, passed, ...(score === undefined ? {} : { score: { raw: score, min: 0, max: 100 } }), progress: completed ? 1 : this.path ? this.along().part : this.nav.visible.length ? this.nav.seenVisibleCount() / this.nav.visible.length : 0 };
  }

  private prefetch(i: number) {
    const n = this.nav.nextTarget(i);
    if (n !== null) void LRT.get(`s/${this.course.slides[n].key}`).catch(() => undefined);
  }

  /** Navigation contrôlée : refus annoncé de façon accessible (F-054, F-131). */
  async go(i: number | null, via: NavVia, o: { forceFinal?: boolean } = {}): Promise<boolean> {
    if (this.busy) return false;
    const r = this.nav.check(i, via);
    if (r) { this.refuse(r); return false; }
    if (this.outline && !this.outline.hidden && via === 'outline' && !this.root.dataset.pin) this.toggleOutline(false);
    await this.show(i!, { via, transition: via !== 'prev', forceFinal: o.forceFinal });
    if (this.playing) this.engine.play();
    return true;
  }

  private fill(t: string) { return this.logic ? this.logic.fill(t) : t; }
  private refuse(r: Refusal) {
    let msg = this.t(`refuse.${r}`);
    if (r === 'locked') { const rem = this.lockRemaining(); if (Number.isFinite(rem)) msg = this.t('refuse.lockedIn', { t: formatClock(rem) }); }
    this.say(msg);
    this.root.dataset.refused = r;
  }

  /** Avance d'une étape ; une étape calée se rejoint en avançant la narration jusqu'à elle. */
  private forward(): boolean { const at = this.voice.nextMark(); if (at === null) return this.engine.step(1); if (this.nav.locked()) { this.refuse('locked'); return true; } this.jump(at); return true; }
  /** Place la diapositive narrée à l'instant `ms`. */
  jump(ms: number) { this.voice.jump(ms); this.stepAt.clear(); const p = this.engine.current; if (p && p.step >= 0) this.stepAt.set(p.step, p.time); this.updateUi(); void this.persist(); }

  async next() {
    if (this.act && this.settings().content?.drive && this.act.advance(1)) return;
    // Navigation par étape (F-132) : d'abord les étapes de la diapositive (avance prévue par la diapositive).
    if (!this.attached && this.cfg.stepNavigation && this.engine.current && this.engine.current.step < this.engine.current.stepCount - 1) { this.forward(); return; }
    await this.onward('next');
  }
  async prev() {
    const open = this.frame.querySelector<HTMLElement>('.lp-ask-back'); if (open) { open.click(); return; }
    if (this.act && this.settings().content?.drive && this.act.advance(-1)) return;
    const back = !this.attached && this.cfg.stepNavigation ? this.voice.prevMark() : null; if (back !== null) { this.jump(back); return; }
    if (!this.attached && this.cfg.stepNavigation && this.engine.current && this.engine.step(-1)) { this.stepAt.set(this.engine.current.step, -Infinity); this.updateUi(); return; }
    // depuis la première étape : diapositive précédente, à son état final (I-29)
    await this.go(this.nav.prevTarget(), 'prev', { forceFinal: true });
  }
  async replay() {
    const i = this.nav.current; this.memo.delete(this.nav.slides[i].key);
    await this.show(i, { via: 'resume', transition: false });
    if (this.playing) this.engine.play();
  }

  /** Saut dans la diapositive (F-129, I-28) : étapes antérieures appliquées instantanément dans leur état final. */
  async seekFraction(f: number) {
    const p = this.engine.current; if (this.voice.on) { if (this.nav.locked()) this.refuse('locked'); else this.jump(Math.max(0, Math.min(1, f)) * this.voice.ms); return; }
    if (!p || p.stepCount === 0) return;
    if (this.nav.locked()) { this.refuse('locked'); return; } // F-054 : progression inactive jusqu'à la fin
    const k = Math.max(0, Math.min(p.stepCount - 1, Math.ceil(Math.max(0, Math.min(1, f)) * p.stepCount) - 1));
    p.restore(k, p.state().triggers);
    this.stepAt.clear(); this.stepAt.set(k, -Infinity);
    this.updateUi(); void this.persist();
  }

  private onSliderKey(ev: KeyboardEvent) {
    const p = this.engine.current;
    if (this.voice.on) { const d = { ArrowRight: 5000, ArrowUp: 5000, ArrowLeft: -5000, ArrowDown: -5000, Home: -1e9, End: 1e9 }[ev.key]; if (d === undefined) return; ev.preventDefault(); ev.stopPropagation(); void this.seekFraction((this.voice.at + d) / Math.max(1, this.voice.ms)); return; }
    if (!p || p.stepCount === 0) return;
    const n = p.stepCount; let k = p.step;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') k++;
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') k--;
    else if (ev.key === 'Home') k = 0; else if (ev.key === 'End') k = n - 1; else return;
    ev.preventDefault(); ev.stopPropagation();
    void this.seekFraction((Math.max(0, Math.min(n - 1, k)) + 1) / n);
  }

  private onStageClick(ev: MouseEvent) {
    if ((ev.target as Element).closest('.is-int, a, button, [role=button], input, textarea, select')) return;
    if (!this.engine.current) return;
    if (this.engine.current.step < this.engine.current.stepCount - 1 ? this.forward() : false) return;
    const mode = this.settings().advance?.mode ?? 'click';
    if (mode === 'click' || mode === 'both') void this.onward('advance');
  }

  private onAction(a: Action) {
    const find = (k: string) => this.nav.indexOf(k);
    switch (a.kind) {
      case 'slide': void this.go(find(a.slide), 'link'); break;
      case 'next': void this.onward('link'); break;
      case 'prev': void this.go(this.nav.prevTarget(), 'link'); break;
      case 'first': void this.go(this.nav.linear(-1, 1), 'link'); break;
      case 'last': void this.go(this.nav.linear(this.nav.slides.length, -1), 'link'); break;
      case 'lastViewed': void this.go(this.nav.lastViewed(), 'link'); break;
      case 'customShow': break; // L1 : diaporama personnalisé = ordre de lecture fixé à la publication
      case 'url': case 'mail':
        // Jamais de schéma exécutable (javascript:, data:…) venu de la présentation.
        if (!/^(https?:|mailto:|tel:|files\/|[^:]*$)/i.test(a.url)) break;
        window.open(a.url, a.kind === 'mail' ? '_self' : this.cfg.linkTarget, 'noopener'); break;
      case 'file': if (LRT.vault) { void this.secretFile(a.path); break; } window.open(`files/${this.langs ? this.langs.cur.dir + '/' : ''}${a.path.split(/[\\/]/).filter(Boolean).map(safeName).join('/')}`, this.cfg.linkTarget, 'noopener'); break;
      case 'endShow': this.close(); break;
      default: break;
    }
  }

  /** Fichier lié d'un module protégé : déchiffré, puis proposé au téléchargement. */
  private async secretFile(path: string, name?: string) { const parts = path.split(/[\\/]/).filter(Boolean), p = `files/${this.langs ? this.langs.cur.dir + '/' : ''}${parts.map(safeName).join('/')}`; if (!LRT.vault!.has(p)) return; const a = el('a', '', { href: await LRT.vault!.url(p), download: name ?? parts[parts.length - 1] }); a.click(); }

  /** Fin demandée par l'apprenant : écran de fin de l'auteur s'il en a voulu un, sinon fermeture. */
  private close() {
    const e = this.cfg.look?.end; if (!e || this.cfg.skin !== 'full' || this.path) { this.endModule(); return; } this.pause(); this.checkCompletion(); this.updateUi(); void this.persist();
    this.panel(this.t('end.title'), e.text ?? '', [['lp-btn-primary', this.t('path.close'), () => this.endModule()], ...(e.again !== false ? [['lp-btn-secondary', this.t('path.again'), () => { void this.restart(); }] as [string, string, () => void]] : [])], true);
  }
  private endModule() {
    this.engine.pause(); this.playing = false; this.voice.stop();
    this.say(this.t('end'));
    this.lms?.terminate(true);
    const back = this.lms?.returnUrl?.(); if (back) { window.setTimeout(() => window.location.assign(back), 300); return; } // cmi5 : retour à la plateforme
    // Fermeture seulement si la fenêtre a été ouverte par script ; sinon (cadre, LMS) message explicite (F-029).
    if (window.opener && window.top === window) window.close();
  }

  // ------------------------------------------------------------------ lecture
  play() { this.playing = true; this.stir(); this.engine.play(); this.voice.play(); this.fx.resume(); this.updatePlay(); }
  pause() { this.playing = false; this.stir(); this.engine.pause(); this.voice.pause(); this.fx.pause(); this.updatePlay(); }
  /** Le navigateur refuse le son avant un geste de l'apprenant : invite « Commencer ». */
  private blocked() { this.pause(); if (!this.root.querySelector('.lp-start, .lp-dialog')) this.startScreen(); }
  togglePlay() { if (this.playing) this.pause(); else this.play(); }
  private updatePlay() {
    if (!this.playBtn) return;
    const l = this.t(this.playing ? 'pause' : 'play');
    this.playBtn.setAttribute('aria-label', l); this.playBtn.title = l;
    this.playBtn.firstElementChild!.className = `lp-ico lp-ico-${this.playing ? 'pause' : 'play'}`;
  }

  /** Éditeur : montre l'écran de début ou de fin. */
  preview(what: 'cover' | 'end') { this.root.querySelectorAll('.lp-start, .lp-ask').forEach(x => x.remove()); this.pause(); if (what === 'cover') this.startScreen(true); else this.close(); }
  private startScreen(cover = false) {
    const box = el('div', cover ? 'lp-start lp-cover' : 'lp-start', { role: 'group', 'aria-labelledby': 'lp-start-title' }), c = this.cfg.look?.cover;
    const h = el('h2', undefined, { id: 'lp-start-title' }, cover ? this.course.title : this.t('start.title'));
    const b = el('button', 'lp-btn-primary', { type: 'button' }, this.t('start'));
    b.addEventListener('click', ev => { ev.stopPropagation(); box.remove(); this.play(); this.stage.focus(); });
    const g = cover ? this.cfg.look?.logo : undefined; if (g?.src) { const i = el('img', 'lp-cover-l', { alt: g.alt }); box.append(i); void (LRT.vault && !g.src.startsWith('data:') ? LRT.vault.url(g.src) : Promise.resolve(g.src)).then(u => { i.src = u; }); }
    box.append(h); if (cover && c?.text) box.append(el('p', 'lp-cover-t', {}, c.text)); if (cover && c?.count) box.append(el('p', 'lp-cover-n', {}, this.t('cover.count', { n: this.nav.visible.length }))); box.append(b); this.root.appendChild(box); b.focus();
  }

  private onEngine(e: EngineEvent) {
    if (e.type === 'sound') { if (e.stop) this.fx.stop(); const u = e.media ? this.assets[e.media] : undefined; if (u && !this.filming) this.fx.play(u, !!e.loop, this.playing); return; }
    const p = this.engine.current; if (!p) return;
    if (e.type === 'stepChanged') { this.stepAt.set(e.step, p.time); this.updateUi(); void this.persist(); }
    if (e.type === 'slideEnded' && e.reason === 'auto' && !this.settings().advance && !this.attached && !this.voice.on) void this.onward('advance');
  }

  /** Fin de la diapositive : étapes parcourues + chronologie de la dernière étape terminée (I-27). */
  private slideEnd(): number {
    const p = this.engine.current; if (!p) return Infinity;
    if (this.voice.on && !this.attached && p.step >= p.stepCount - 1) { const s = p.step < 0 ? 0 : (this.stepAt.get(p.step) ?? p.transitionDur) + sequenceEnd(p.steps[p.step]); return Math.max(this.voice.end, Number.isFinite(s) ? s : 0); }
    if (this.attached) return this.nav.currentEnded ? 0 : Infinity;
    if (p.step < p.stepCount - 1) return Infinity;
    const at = p.step < 0 ? p.transitionDur : (this.stepAt.get(p.step) ?? p.transitionDur);
    const base = at === -Infinity ? 0 : at + (p.step >= 0 ? sequenceEnd(p.steps[p.step]) : 0);
    const adv = this.settings().advance;
    return Math.max(base, adv?.afterMs !== undefined && adv.mode !== 'click' && adv.mode !== 'none' ? adv.afterMs : 0, p.transitionDur);
  }
  private lockRemaining() { const p = this.engine.current; return p ? this.slideEnd() - p.time : Infinity; }

  private watch() {
    const tick = () => {
      if (this.gone.signal.aborted) return; const p = this.engine.current;
      if (p && !this.busy && !this.engine.hold) {
        const end = this.slideEnd();
        if (!this.nav.currentEnded && p.time >= end) {
          this.nav.markEnded();
          this.updateUi(); void this.persist(); this.checkCompletion();
          const adv = this.settings().advance;
          if (this.rules('end')) { /* une règle emmène ailleurs */ }
          else if (this.voice.on && !this.attached) { if (this.voice.auto && this.playing) void this.onward('advance'); }
          else if (adv && (adv.mode === 'auto' || adv.mode === 'both') && adv.afterMs !== undefined && this.playing && !this.attached) void this.onward('advance');
        }
        this.updateLock(); this.voice.tick(this.playing); this.cam.tick(this.voice.at, this.playing && this.voice.moving);
        if (this.voice.on && performance.now() - this.barAt > 200) { this.barAt = performance.now(); this.timeBar(); }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private timeBar() {
    if (!this.slideBar) return; const v = this.voice, n = Math.max(0, Math.min(v.ms, v.at)); this.slideBar.setAttribute('aria-valuemax', String(Math.round(v.ms / 1000))); this.slideBar.setAttribute('aria-valuenow', String(Math.round(n / 1000)));
    this.slideBar.setAttribute('aria-valuetext', this.t('progress.time', { t: formatClock(n), d: formatClock(v.ms) })); (this.slideBar.firstElementChild as HTMLElement).style.width = `${(100 * n) / Math.max(1, v.ms)}%`; if (this.timeEl && this.lay?.time) { this.timeEl.hidden = false; this.timeEl.textContent = `${formatClock(n)} / ${formatClock(v.ms)}`; }
  }
  private updateLock() {
    if (!this.lockBadge) return;
    const locked = this.nav.locked();
    this.lockBadge.hidden = !locked;
    this.root.classList.toggle('is-locked', locked);
    if (locked) {
      const rem = this.lockRemaining();
      this.lockBadge.textContent = Number.isFinite(rem) ? this.t('locked.badge', { t: formatClock(rem) }) : this.t('refuse.locked');
    }
  }

  // ------------------------------------------------------------------ clavier
  private onKey(ev: KeyboardEvent) {
    if (inEditable(ev.target)) return;                // F-133 : aucun raccourci dans un champ
    if ((ev.target as HTMLElement)?.closest?.('[role=dialog]')) return;
    const name = keyName(ev);
    if ((name === 'Enter' || name === 'Space') && (ev.target as HTMLElement)?.closest?.('button, a, [role=button], [role=slider]')) return;
    const a = this.keys.action(name); if (!a) return;
    ev.preventDefault();
    this.root.dataset.lastKeyAction = a;
    const p = this.engine.current;
    switch (a) {
      case 'nextStep': void this.next(); break;
      case 'prevStep': void this.prev(); break;
      case 'nextSlide': void this.onward('keyboard'); break;
      case 'prevSlide': void this.go(this.nav.prevTarget(), 'keyboard', { forceFinal: true }); break;
      case 'playPause': this.togglePlay(); break;
      case 'replay': void this.replay(); break;
      case 'toSlideEnd': if (p) { void this.seekFraction(1); } break;
      case 'rewind': if (this.voice.on) this.jump(Math.max(0, this.voice.at - 5000)); else if (p) this.engine.seek(Math.max(0, p.time - 5000)); break;
      case 'forward': if (this.nav.locked()) this.refuse('locked'); else if (this.voice.on) this.jump(Math.min(this.voice.ms, this.voice.at + 5000)); else if (p) this.engine.seek(p.time + 5000); break;
      case 'first': void this.go(this.nav.linear(-1, 1), 'keyboard'); break;
      case 'last': void this.go(this.nav.linear(this.nav.slides.length, -1), 'keyboard'); break;
      case 'lastViewed': void this.go(this.nav.lastViewed(), 'keyboard'); break;
      case 'volumeUp': case 'volumeDown': this.volume(a === 'volumeUp' ? 0.1 : -0.1); break;
      case 'outline': this.toggleOutline(); break;
      case 'notes': this.toggleNotes(); break;
    }
  }
  private rate = 1; private speedSel: HTMLSelectElement | null = null;
  /** Vitesse (F-130, I-30) : animations, transitions, voix, fond sonore, sous-titres et médias de la diapositive ensemble. */
  setSpeed(r: number, save = true) {
    this.rate = SPEEDS.includes(r) ? r : 1; this.engine.setRate(this.rate); this.voice.speed(this.rate); this.cam.rate = this.rate; this.speedStage(); if (this.speedSel) this.speedSel.value = String(this.rate);
    if (save) try { localStorage.setItem('omegia:vitesse', String(this.rate)); } catch { /* stockage indisponible */ }
  }
  private speedStage() { for (const m of Array.from(this.stage.querySelectorAll('audio, video')) as HTMLMediaElement[]) if (m.playbackRate !== this.rate) { m.defaultPlaybackRate = this.rate; m.playbackRate = this.rate; m.preservesPitch = true; } }
  private speedControl() {
    if (this.cfg.speed === false) return []; const s = this.speedSel = el('select', 'lp-speed', { 'aria-label': this.t('speed'), title: this.t('speed') }); for (const r of SPEEDS) s.append(new Option(`${r.toLocaleString(this.cfg.lang)}×`, String(r)));
    s.addEventListener('change', () => this.setSpeed(Number(s.value))); s.addEventListener('keydown', ev => { if (ev.key !== 'Tab' && ev.key !== 'Escape') ev.stopPropagation(); });
    let r = 1; try { r = Number(localStorage.getItem('omegia:vitesse') ?? 1); } catch { /* idem */ } this.setSpeed(r, false); return [s];
  }
  private muteStage(m: boolean) { for (const x of Array.from(this.stage.querySelectorAll('audio, video')) as HTMLMediaElement[]) x.muted = m; }
  /** Pilotage par l'éditeur de narration (même origine) : la diapositive est rechargée avec les réglages en cours, à l'instant voulu. */
  async edit(key: string, n: PublishedNarration | undefined, at = 0, audio?: HTMLAudioElement) {
    if (audio) this.voice.use(audio); const s = (this.cfg.slides[key] ??= {}); if (n) s.narration = n; else delete s.narration;
    this.memo.delete(key); this.nav.currentEnded = false; const i = this.nav.indexOf(key); if (i < 0) return false; await this.show(i, { via: 'resume', transition: false }); this.nav.currentEnded = false; if (n) this.jump(at); return true;
  }
  private vol = 1;
  private volume(d: number) {
    this.vol = Math.max(0, Math.min(1, this.vol + d));
    for (const m of Array.from(this.stage.querySelectorAll('audio, video')) as HTMLMediaElement[]) m.volume = this.vol;
    this.voice.volume(this.vol); this.fx.volume(this.vol);
    this.root.dataset.volume = this.vol.toFixed(1);
  }

  // ------------------------------------------------------------------ affichage
  /** Message d'une règle : visible jusqu'à sa fermeture ou au changement de diapositive, et lu par les lecteurs d'écran. */
  private note(msg: string) {
    this.frame.querySelector('.lp-note')?.remove(); if (!msg.trim()) return; const n = el('div', 'lp-note'), had = document.activeElement as HTMLElement | null; n.append(el('p', undefined, {}, msg), this.button('lp-note-x', this.t('note.close'), () => { n.remove(); had?.focus?.(); }, 'close')); this.frame.appendChild(n); this.say(msg);
  }
  private say(msg: string) {
    // Une même annonce répétée doit être relue : on vide puis on écrit.
    const now = performance.now();
    if (this.live.textContent === msg && now - this.lastLiveAt < 50) return;
    this.lastLiveAt = now;
    this.live.textContent = '';
    this.live.textContent = msg;
  }

  private who: SpeakerView | null = null;
  /** Disposition à deux zones, sans vidéo de l'intervenant : sa fiche occupe la place prévue. */
  private besideWidth(w: number) { const c = this.lay?.cam; return c?.layout === 'side' && w >= 900 && !this.settings().content ? Math.round(Math.min(380, Math.max(220, (w * (c.size ?? 30)) / 100))) : 0; }
  private announce() {
    const i = this.nav.current, s = this.course.slides[i];
    this.say(s.hidden ? this.t('slide.annexAnnounce', { title: this.fill(s.title) }) : this.t('slide.announce', { n: this.nav.rank(i), total: this.nav.visible.length, title: this.fill(s.title) }));
    this.stage.setAttribute('aria-label', this.fill(s.title));
    if (this.who?.show(this.cfg.speakers?.[this.settings().speaker ?? ''] ?? null)) { if (this.who.name) this.live.textContent += ' ' + this.t('speaker', { n: this.who.name }); this.layout(); }
  }

  private updateUi() {
    const i = this.nav.current, p = this.engine.current;
    this.root.dataset.slide = this.course.slides[i]?.key ?? '';
    this.root.dataset.step = String(p?.step ?? -1);
    this.review?.set(this.course.slides[i]?.key ?? '', i + 1, this.course.slides[i]?.title ?? '');
    const way = this.path ? this.along() : null;
    if (this.counter) this.counter.textContent = way ? this.t('path.step', { n: way.n }) : this.course.slides[i]?.hidden ? this.t('counter.hidden') : this.t('counter', { n: this.nav.rank(i), total: this.nav.visible.length });
    if (this.courseBar) {
      const n = way ? way.n : this.nav.seenVisibleCount(), total = way ? way.n + way.left : this.nav.visible.length, said = !way ? this.t('progress.course', { n, total }) : this.ended !== null ? this.t('path.done') : this.t(way.left ? 'path.progress' : 'path.last', { n, k: way.left });
      this.courseBar.setAttribute('aria-valuemax', String(total)); this.courseBar.setAttribute('aria-valuenow', String(n));
      this.courseBar.setAttribute('aria-valuetext', said);
      this.courseBar.setAttribute('aria-label', said);
      (this.courseBar.firstElementChild as HTMLElement).style.width = `${way ? 100 * (this.ended !== null ? 1 : way.part) : total ? (100 * n) / total : 0}%`;
    }
    if (this.voice.muted) this.muteStage(true);
    this.speedStage(); this.voice.video(!!this.stage.querySelector('.lmedia-cc'));
    if (this.slideBar && p && this.voice.on) this.timeBar();
    else if (this.slideBar && p) {
      const n = Math.max(1, p.stepCount), k = Math.max(0, p.step + 1);
      this.slideBar.setAttribute('aria-valuemax', String(n)); this.slideBar.setAttribute('aria-valuenow', String(k));
      this.slideBar.setAttribute('aria-valuetext', this.t('progress.step', { k, n: p.stepCount }));
      (this.slideBar.firstElementChild as HTMLElement).style.width = `${(100 * k) / n}%`;
    }
    if (this.timeEl && !this.voice.on) this.timeEl.hidden = true; if (this.outline && !this.outline.hidden) void this.renderOutline();
  }

  // ------------------------------------------------------------------ reprise et LMS
  private async connectLms() {
    this.lms = this.langs ? this.langs.session : await openSession(this.cfg.lms, { projectId: this.cfg.projectId, structureVersion: this.cfg.structureVersion, onConnectionLost: () => this.lost() }, this.course.title, this.cfg.lang);
    if (!this.lms) return;
    this.earned = this.lms.earned();
    // Un statut déjà acquis (« completed », « passed ») n'est jamais dégradé à la réouverture.
    if (!this.langs?.switched && !this.lms.hasStatus()) this.lms.report({ completed: false, passed: null });
  }

  private localKey() { return `omegia:${this.cfg.projectId}:${this.cfg.structureVersion}:local`; }

  private async readSaved(): Promise<ResumeState | null> {
    if (this.langs) return decodeState(this.langs.read());
    if (this.lms) {
      const fromLms = await decodeState(this.lms.suspendData());
      const local = await decodeState(this.lms.pendingLocal());
      return pickNewest(fromLms, local);
    }
    try { return await decodeState(safeStorage()?.getItem(this.localKey())); } catch { return null; }
  }

  private async tryResume(): Promise<boolean> {
    if (this.cfg.resume === 'off' && !this.langs?.switched) return false;
    const st = await this.readSaved();
    if (!st) return false;
    this.seq = st.seq;
    let i = this.nav.indexOf(st.s);
    if (i < 0) return false;                      // diapositive disparue à la republication : début du module
    const compatible = st.v === this.cfg.structureVersion;
    const apply = async () => {
      for (const k of st.seen) if (this.nav.indexOf(k) >= 0) this.nav.seen.add(k);
      for (const [k, m] of Object.entries((st.x?.q ?? {}) as Record<string, QuizMemo>)) if (this.cfg.slides[k]?.content) this.quizzes.set(k, m);
      const w = st.x?.p as PathSaved | undefined; if (this.path) { this.nav.trail = (w?.t ?? []).filter(k => this.nav.indexOf(k) >= 0); this.ended = w?.e === undefined ? null : w.e === 'done' ? '' : w.e; }
      if (st.x?.l) this.setLogic(this.cfg.logic, st.x.l as LogicSaved);
      if (compatible) for (const [k, step, tr] of st.memo) this.memo.set(k, { step, triggers: tr });
      await this.show(i, { via: 'resume', transition: false, restore: compatible ? { step: st.k, triggers: st.memo.find(m => m[0] === st.s)?.[2] ?? [] } : undefined });
      if (this.cfg.autoStart) this.play(); else this.updatePlay();
    };
    if (this.cfg.resume === 'auto' || this.langs?.switched) { await apply(); return true; }
    const first = this.first();
    await this.show(first, { via: 'resume', transition: false });
    this.resumeDialog(st, i, apply);
    return true;
  }

  /** Boîte modale du lecteur (design system §8) : fond inerte, focus sur l'action sans perte, Tab boucle, Échap = reprendre. */
  private resumeDialog(st: ResumeState, i: number, apply: () => Promise<void>) {
    const others = Array.from(this.root.children) as HTMLElement[];
    for (const o of others) o.inert = true;
    const d = el('div', 'lp-dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lp-dlg-t', 'aria-describedby': 'lp-dlg-b' });
    const h = el('h2', undefined, { id: 'lp-dlg-t' }, this.t('resume.title'));
    const b = el('p', undefined, { id: 'lp-dlg-b' }, this.t('resume.body', { n: this.nav.rank(i) || i + 1, title: this.course.slides[i].title }));
    const yes = el('button', 'lp-btn-primary', { type: 'button' }, this.t('resume.yes'));
    const no = el('button', 'lp-btn-secondary', { type: 'button' }, this.t('resume.no'));
    const close = async (resume: boolean) => {
      d.remove(); for (const o of others) o.inert = false;
      if (resume) await apply();
      else { this.seq = st.seq; if (this.cfg.autoStart) this.play(); void this.persist(); }
      this.stage.focus?.();
    };
    yes.addEventListener('click', () => void close(true));
    no.addEventListener('click', () => void close(false));
    d.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); void close(true); }
      if (ev.key === 'Tab') { ev.preventDefault(); (document.activeElement === yes ? no : yes).focus(); }
    });
    d.append(h, b, yes, no);
    this.root.prepend(d); // placée avant le fond dans le document
    yes.focus();
  }

  private persistChain: Promise<void> = Promise.resolve();
  /** Enregistrement à chaque changement d'étape ou de diapositive (F-134), sans perte en cas de fermeture brutale. */
  private persist(): Promise<void> {
    if (this.cfg.resume === 'off' && !this.lms && !this.langs) return Promise.resolve();
    this.persistChain = this.persistChain.then(async () => {
      if (this.gone.signal.aborted) return;
      const p = this.engine.current; const i = this.nav.current; if (!p || i < 0) return;
      const memo: [string, number, string[]][] = [];
      for (const [k, m] of this.memo) if (k !== this.nav.slides[i].key) memo.push([k, m.step, m.triggers]);
      const cur = p.state(); memo.push([this.nav.slides[i].key, cur.step, cur.triggers]);
      const st: ResumeState = { v: this.cfg.structureVersion, s: this.nav.slides[i].key, k: cur.step, seen: [...this.nav.seen], memo, seq: ++this.seq, ...(this.quizzes.size || this.logic?.saved() || this.path ? { x: { ...(this.path ? { p: { t: this.nav.trail, ...(this.ended === null ? {} : { e: this.ended || 'done' }) } satisfies PathSaved } : {}), ...(this.quizzes.size ? { q: Object.fromEntries(this.quizzes) } : {}), ...(this.logic?.saved() ? { l: this.logic.saved() } : {}) } } : {}) };
      const budget = this.langs ? this.langs.budget : this.lms ? (SUSPEND_LIMIT as Record<string, number>)[this.cfg.lms!.standard === 'aicc' ? 'scorm12' : this.cfg.lms!.standard] ?? 1_000_000 : 1_000_000;
      const { data } = await encodeWithinBudget(st, budget);
      if (this.langs) this.langs.write(st.s, data, this.cfg.resume !== 'off');
      else if (this.lms) this.lms.saveProgress(st.s, data);
      else try { safeStorage()?.setItem(this.localKey(), data); } catch { /* quota ou navigation privée */ }
      this.root.dataset.saved = String(st.seq);
    }).catch(() => undefined);
    return this.persistChain;
  }

  private checkCompletion() {
    this.updateUi();
    const o = this.outcome(), v12 = this.cfg.lms?.standard === 'scorm12';
    if (o.completed) this.root.dataset.completed = '1';
    // Ce qui est acquis dans une session précédente n'est jamais dégradé.
    if (this.earned.completed) o.completed = true;
    if (this.earned.passed) o.passed = true;
    if (o.score && o.score.raw < this.earned.score) o.score.raw = this.earned.score;
    if (v12 && o.passed && !o.completed) o.passed = null;                      // SCORM 1.2 : un seul statut, « réussi » attend l'achèvement
    if (!o.completed && !o.score && o.passed === null) return;
    const s = JSON.stringify([o.completed, o.passed, o.score]); if (s === this.lastReport) return;
    this.lastReport = s; this.lms?.report(o);
  }
}

/** Même règle que la publication : les fichiers liés sont rangés sous un nom sans accent ni espace (F-145). */
const safeName = (s: string) => s.normalize('NFD').replace(/\p{Mn}/gu, '').replace(/[^A-Za-z0-9._-]/g, '_');

/** Session de suivi ouverte ; null si le module n'est pas lancé par une plateforme. */
export async function openSession(c: PlayerConfig['lms'], o: { projectId: string; structureVersion: string; onConnectionLost: () => void }, title: string, lang: string): Promise<LmsSession | null> {
  if (!c) return null; const common = { ...o, storage: safeStorage() }; let s: LmsSession;
  if (c.standard === 'xapi' || c.standard === 'cmi5') { const launch = launchParams(window.location.search, c.standard, c.activity ?? ''); if (!launch) return null; s = new XapiSession({ ...common, launch, title, lang }); }
  else if (c.standard === 'aicc') { const launch = aiccParams(window.location.search, window.location.href); if (!launch) return null; s = new AiccSession({ ...common, launch, policy: { onPass12: c.onPass12 ?? 'passed', onFail12: c.onFail12 ?? 'failed' } }); }
  else { const api = findApi(window, c.standard); if (!api) return null; s = new ScormSession(api, { ...common, standard: c.standard, policy: { onPass12: c.onPass12 ?? 'passed', onFail12: c.onFail12 ?? 'failed' } }); }
  return (await s.initialize()) ? s : null;
}
export function safeStorage(): Storage | undefined {
  try { return window.localStorage; } catch { return undefined; }
}

/** Point d'entrée : monte la coquille dans #lrt-root. */
export async function startPlayer(mount = document.getElementById('lrt-root')) {
  if (!mount) return null;
  if (mount.dataset.lock) { await unlock(mount); }
  if (mount.dataset.langs) return startLanguages(mount, langs => new Shell(mount, { langs }));
  const s = new Shell(mount);
  (window as unknown as { OmegiaPlayer: Shell }).OmegiaPlayer = s;
  await s.start();
  return s;
}
