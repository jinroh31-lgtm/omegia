// SlidePlayer : joue la chronologie d'une diapositive rendue. Toutes les animations WAAPI restent en
// pause ; `seek(t)` fixe `currentTime` de chacune à partir des activations (étapes, déclencheurs).
// L'état affiché est donc une fonction pure de (t, activations) : déterminisme F-124.
import type { Effect, SlidePayload, Transition } from '@loriot/model-types';
import { renderSlide, unitize, type RenderedNode, type RenderedSlide, type Box } from '@loriot/render';
import { compileEffect, type CompiledEffect, type Track } from './compile';
import { placeSequence, sequenceEnd, type Placed } from './schedule';
import { transitionFrames } from './transitions';

export type EngineEvent =
  | { type: 'stepChanged'; step: number; steps: number }
  | { type: 'slideEnded'; reason: 'click' | 'auto' }
  | { type: 'triggerFired'; sequence: string; object: string }
  | { type: 'mediaBlocked'; object: string }
  | { type: 'sound'; effect: string; media?: string; builtin?: string; /** jusqu'au son suivant */ loop?: boolean; /** arrête les sons en cours */ stop?: boolean; t: number }
  | { type: 'mediaCommand'; object: string; cmd: string; t: number };

export interface PlayerOptions {
  assetUrl: (id: string) => string;
  /** libellés localisés (aucune chaîne en dur dans l'interface : F-186) */
  labels?: Record<string, string>;
  onEvent?: (e: EngineEvent) => void;
  /** clé de graine (empreinte) pour les effets aléatoires */
  seedKey?: string;
}

interface Bound { anim: Animation; act: string; begin: number; activeDur: number; naturalEnd: number; stopAtNext?: number; }
interface TimedEvent { act: string; begin: number; fire: (t: number) => void; fired?: boolean }

export class SlidePlayer {
  readonly rendered: RenderedSlide;
  readonly root: HTMLElement;
  readonly steps: Placed[][] = [];
  readonly sequences = new Map<string, { placed: Placed[]; trigger: string; restart: Effect['restart'] }>();
  readonly diagnostics: string[] = [];
  readonly transitionDur: number;
  private bound: Bound[] = [];
  private events: TimedEvent[] = [];
  /** activations : "step:<k>" ou "trig:<id>" → instant (ms, horloge de la diapositive) ; -Infinity = état final */
  private acts = new Map<string, number>();
  private t = 0;
  private lastT = 0;
  private stepIndex = -1;
  private endEmitted = false;
  /** narration : instant de chaque étape depuis la fin de la transition (null : au clic) */
  private times: (number | null)[] = [];

  constructor(readonly payload: SlidePayload, readonly opt: PlayerOptions, host: HTMLElement) {
    const slide = payload.slide;
    this.rendered = renderSlide(slide, { assetUrl: opt.assetUrl, slideSize: payload.slideSize, onAction: (a, id) => this.root.dispatchEvent(new CustomEvent('lrt-action', { detail: { action: a, node: id }, bubbles: true })) });
    this.root = this.rendered.root;
    host.appendChild(this.root);
    this.transitionDur = slide.transition ? Math.max(0, slide.transition.durMs) : 0;
    this.build();
  }

  // ---------- Construction ----------
  private build() {
    const slide = this.payload.slide;
    const firstEffect = new Map<string, Effect>();
    const allSeqs: Effect[][] = [...slide.timing.main.map(s => s.effects), ...slide.timing.interactive.map(s => s.effects)];
    for (const seq of allSeqs) for (const e of seq) { const k = targetKey(e); if (!firstEffect.has(k)) firstEffect.set(k, e); }
    // visibilité initiale : masqué si le premier effet de la cible est une entrée (F-011)
    for (const [k, e] of firstEffect) if (e.cls === 'entr') for (const el of this.targetElements(e)) el.style.visibility = 'hidden';

    const unitCache = new Map<string, HTMLElement[]>();
    const units = (e: Effect) => this.unitsOf(e, unitCache).filter(x => !x.classList.contains('lsvg')).length;
    const lead = (e: Effect) => !!e.iterate && e.iterate.unit !== 'el' && !!this.unitsOf(e, unitCache)[0]?.classList.contains('lsvg');
    const dur = (e: Effect) => { const c = compileEffect(e, this.ctxFor(e, this.rendered.nodes.get(e.target.node), undefined)); return { activeDur: c.activeDur, naturalEnd: c.naturalEnd }; };

    slide.timing.main.forEach((st, k) => {
      const placed = placeSequence(st.effects, dur, units, lead);
      this.steps.push(placed);
      for (const p of placed) this.bindEffect(p, `step:${k}`, k, unitCache);
    });
    for (const seq of slide.timing.interactive) {
      const placed = placeSequence(seq.effects, dur, units, lead);
      const trig = seq.trigger.kind === 'shapeClick' ? seq.trigger.shape : seq.trigger.media;
      this.sequences.set(seq.id, { placed, trigger: trig, restart: seq.effects[0]?.restart ?? 'always' });
      for (const p of placed) this.bindEffect(p, `trig:${seq.id}`, -1, unitCache);
      if (seq.trigger.kind === 'shapeClick') this.armTrigger(seq.id, seq.trigger.shape);
    }
    if (slide.transition) this.bindTransition(slide.transition);
    // médias à démarrage automatique
    for (const rn of this.rendered.nodes.values()) {
      if (rn.node.kind === 'media' && rn.node.playback.start === 'auto') this.events.push({ act: 'slide', begin: this.transitionDur, fire: t => this.media(rn, 'play', t) });
      if (rn.node.kind === 'media' && rn.node.playback.start === 'onClick') rn.c.addEventListener('click', ev => { if (!byNative(ev) && ![...this.sequences.values()].some(s => s.trigger === rn.id)) this.media(rn, 'togglepause', this.t); });
    }
    this.acts.set('slide', 0);
    if (slide.timing.firstStepAutomatic && this.steps.length) { this.acts.set('step:0', this.transitionDur); this.stepIndex = 0; }
    this.seek(0);
  }

  private targetElements(e: Effect): HTMLElement[] {
    const rn = this.rendered.nodes.get(e.target.node); if (!rn) return [];
    if (e.target.text?.paragraphs) { const [a, b] = e.target.text.paragraphs; return rn.paragraphs.slice(a, b + 1); }
    return [rn.m];
  }
  private unitsOf(e: Effect, cache: Map<string, HTMLElement[]>): HTMLElement[] {
    const rn = this.rendered.nodes.get(e.target.node);
    if (!rn || !e.iterate || e.iterate.unit === 'el') return rn ? [rn.m] : [];
    const key = `${e.id}`; const c = cache.get(key); if (c) return c;
    const [a, b] = e.target.text?.paragraphs ?? [0, Infinity];
    let u = unitize(rn, e.iterate.unit, a, b);
    if (e.iterate.backwards) u = u.slice().reverse();
    // objet entier : la forme elle-même est la première unité, ses lettres (ou mots) suivent
    // (une zone de texte sans fond ni contour commence directement par ses lettres)
    const nd = rn.node as { fill?: { type: string }; line?: { fill: { type: string }; w: number } };
    const drawn = !!nd.fill && nd.fill.type !== 'none' || !!nd.line && nd.line.fill.type !== 'none' && nd.line.w > 0;
    if (!e.target.text?.paragraphs && drawn) { const svg = rn.c.querySelector<HTMLElement>('.lfx-b, .lsvg'); if (svg) u = [svg, ...u]; }
    cache.set(key, u); return u;
  }
  private boxOf(el: HTMLElement): Box {
    const r0 = this.root.getBoundingClientRect(); const k = r0.width / this.rendered.widthPx || 1;
    const r = el.getBoundingClientRect();
    return { x: (r.left - r0.left) / k, y: (r.top - r0.top) / k, w: r.width / k, h: r.height / k };
  }
  private ctxFor(e: Effect, rn: RenderedNode | undefined, el: HTMLElement | undefined) {
    const box = el ? this.boxOf(el) : rn ? rn.box : { x: 0, y: 0, w: 1, h: 1 };
    return { slideW: this.rendered.widthPx, slideH: this.rendered.heightPx, box, baseVisible: true,
      baseFill: rn?.baseFill, baseStroke: rn?.baseStroke, baseColor: rn?.baseColor, collapsed: !!el, pad: el ? 0 : rn?.outlinePad, seedKey: this.opt.seedKey ?? this.payload.slide.fingerprint };
  }

  private bindEffect(p: Placed, act: string, stepIdx: number, unitCache: Map<string, HTMLElement[]>) {
    const e = p.effect; const rn = this.rendered.nodes.get(e.target.node);
    if (!rn) { this.diagnostics.push(`cible absente ${e.target.node} (${e.id})`); return; }
    const begin = p.begin;
    // repli (F-033) : segment rendu par l'hôte joué image par image à la place de l'effet
    if (e.fidelity.status === 'fallback' && e.fallback?.asset) { this.bindFallback(p, act, rn); return; }
    let targets: { el?: HTMLElement; layers: RenderedNode | null }[];
    if (e.iterate && e.iterate.unit !== 'el') targets = this.unitsOf(e, unitCache).map(el => ({ el, layers: null }));
    else if (e.target.text?.paragraphs) targets = this.targetElements(e).map(el => ({ el, layers: null }));
    else if (e.target.background) { const svg = rn.c.querySelector<HTMLElement>('.lfx-b, .lsvg'); targets = svg ? [{ el: svg, layers: null }] : []; }
    else targets = [{ layers: rn }];
    targets.forEach((tg, i) => {
      const c = compileEffect(e, this.ctxFor(e, rn, tg.el));
      for (const u of c.unsupported) this.diagnostics.push(`${e.id} : ${u}`);
      const off = p.textBegin ? (i === 0 ? begin : begin + p.textBegin + (i - 1) * p.unitDelay) : begin + i * p.unitDelay;
      for (const tr of c.tracks) {
        const own = tg.el && /^(lsvg|lfx-b)$/.test(tg.el.getAttribute('class') ?? ''); // la forme, animée à part de son texte
        const el = tg.el ? (tr.layer === 'fill' || tr.layer === 'stroke' ? null : own && tr.layer === 'text' ? null : tg.el) : layerEl(rn, tr.layer);
        const els = tg.el && !own && (tr.layer === 'fill' || tr.layer === 'stroke') || own && tr.layer === 'text' ? [] : el ? [el] : tr.layer === 'fill' ? rn.fillEls : tr.layer === 'stroke' ? rn.strokeEls : tr.layer === 'text' ? rn.textRuns : [];
        for (const x of els) this.animate(x, tr, c, act, off, e);
      }
    });
    // copie lue par les technologies d'assistance : elle suit l'apparition ou la disparition du texte animé par lettre ou par mot
    if (e.iterate && e.iterate.unit !== 'el' && (e.cls === 'entr' || e.cls === 'exit')) {
      const [a, b] = e.target.text?.paragraphs ?? [0, Infinity], v = e.cls === 'entr' ? 'visible' : 'hidden';
      rn.paragraphs.forEach((pd, i) => { const copy = i >= a && i <= b ? pd.querySelector<HTMLElement>(':scope > .lrt-sr') : null; if (copy) this.raw(copy, [{ visibility: v }, { visibility: v }], act, begin + (e.cls === 'entr' ? 0 : p.naturalEnd), 1, 'replace'); });
    }
    // état après l'animation (F-018)
    const endAt = begin + p.naturalEnd;
    if (e.after?.kind === 'dim' && e.after.color) {
      const color = e.after.color;
      for (const els of [rn.fillEls, rn.textRuns]) for (const x of els) {
        const prop = x instanceof SVGElement ? 'fill' : 'color';
        this.raw(x, [{ [prop]: cssFromRgba(color) }, { [prop]: cssFromRgba(color) }], act, endAt, 1, 'replace');
      }
    } else if (e.after?.kind === 'hide') {
      this.raw(rn.m, [{ visibility: 'hidden' }, { visibility: 'hidden' }], act, endAt, 1, 'replace');
    } else if (e.after?.kind === 'hideOnNextClick' && stepIdx >= 0) {
      this.raw(rn.m, [{ visibility: 'hidden' }, { visibility: 'hidden' }], `step:${stepIdx + 1}`, 0, 1, 'replace');
    }
    if (e.sound) this.events.push({ act, begin, fire: t => this.emit({ type: 'sound', effect: e.id, media: e.sound?.media?.media, builtin: e.sound?.builtin, stop: e.sound?.stopPrevious, t }) });
    for (const b of e.behaviors) if (b.type === 'command' && rn.node.kind === 'media') {
      const cmd = b.cmd.split(' ')[0]; this.events.push({ act, begin: begin + b.beginMs, fire: t => this.media(rn, cmd, t) });
    }
    if (e.cls === 'media' && !e.behaviors.some(b => b.type === 'command') && rn.node.kind === 'media') {
      const cmd = String(e.options.cmd ?? 'play'); this.events.push({ act, begin, fire: t => this.media(rn, cmd, t) });
    }
  }

  private bindFallback(p: Placed, act: string, rn: RenderedNode) {
    const fb = p.effect.fallback!; const e = p.effect;
    const ov = document.createElement('div'); ov.className = 'lfb'; ov.setAttribute('aria-hidden', 'true');
    const W = this.rendered.widthPx / this.payload.slideSize.cx;
    ov.style.position = 'absolute'; ov.style.left = `${fb.region.x * W}px`; ov.style.top = `${fb.region.y * W}px`;
    ov.style.width = `${fb.region.cx * W}px`; ov.style.height = `${fb.region.cy * W}px`;
    ov.style.zIndex = rn.outer.style.zIndex; ov.style.visibility = 'hidden'; ov.style.pointerEvents = 'none';
    const cols = fb.columns ?? 1, frames = fb.frames ?? 1;
    ov.style.backgroundImage = `url("${this.opt.assetUrl(fb.asset!)}")`;
    ov.style.backgroundSize = `${cols * 100}% ${Math.ceil(frames / cols) * 100}%`;
    this.root.appendChild(ov);
    const kf: Keyframe[] = [];
    for (let i = 0; i < frames; i++) {
      const cx = i % cols, cy = Math.floor(i / cols);
      const pos = `${cols > 1 ? (cx / (cols - 1)) * 100 : 0}% ${Math.ceil(frames / cols) > 1 ? (cy / (Math.ceil(frames / cols) - 1)) * 100 : 0}%`;
      kf.push({ offset: i / frames, backgroundPosition: pos, visibility: 'visible' }, { offset: (i + 1) / frames - 1e-6, backgroundPosition: pos, visibility: 'visible' });
    }
    kf.push({ offset: 1, visibility: 'hidden' });
    this.raw(ov, kf, act, p.begin, fb.durMs, 'replace', 'forwards');
    // l'objet réel est masqué pendant le segment, puis prend l'état final de l'effet
    const after = e.cls === 'exit' ? 'hidden' : 'visible';
    this.raw(rn.m, [{ offset: 0, visibility: 'hidden' }, { offset: 0.999999, visibility: 'hidden' }, { offset: 1, visibility: after }], act, p.begin, fb.durMs, 'replace', 'forwards');
  }

  private animate(el: Element, tr: Track, c: CompiledEffect, act: string, begin: number, e: Effect) {
    const prop = tr.prop;
    let kf = tr.frames.map(f => ({ offset: f.offset, [prop]: f.value })) as Keyframe[];
    if (prop === 'fontSize' || tr.layer === 'text' && tr.frames.some(f => f.value === '')) { // valeurs relatives au passage de texte ; « '' » = valeur d'origine
      const cs = getComputedStyle(el); const own = prop === 'fontSize' ? cs.fontSize : (cs as unknown as Record<string, string>)[prop]; const px0 = parseFloat(cs.fontSize);
      kf = tr.frames.map(f => ({ offset: f.offset, [prop]: f.value === '' ? own : prop === 'fontSize' ? `${+(px0 * parseFloat(f.value)).toFixed(3)}px` : f.value })) as Keyframe[];
    }
    const anim = (el as HTMLElement).animate(dedupe(kf), {
      duration: Math.max(1, c.iterDur), iterations: c.iterations, direction: c.direction,
      fill: e.rewind ? 'none' : 'forwards', composite: tr.composite, easing: 'linear',
    });
    anim.pause();
    const stopAtNext = e.repeat?.untilNextClick ? 1 : undefined;
    this.bound.push({ anim, act, begin, activeDur: c.activeDur, naturalEnd: c.naturalEnd, stopAtNext });
  }
  private raw(el: Element, kf: Keyframe[], act: string, begin: number, dur: number, composite: CompositeOperation, fill: FillMode = 'forwards') {
    const anim = (el as HTMLElement).animate(kf, { duration: Math.max(1, dur), fill, composite, easing: 'linear' });
    anim.pause();
    this.bound.push({ anim, act, begin, activeDur: dur, naturalEnd: dur });
  }

  private bindTransition(tr: Transition) {
    const f = transitionFrames(tr, this.rendered.widthPx, this.rendered.heightPx, this.payload.slide.key);
    if (!f.supported) this.diagnostics.push(`transition « ${tr.kind} » non reproduite : fondu de remplacement`);
    this.transitionFrames = f;
    const a = this.root.animate(f.incoming, { duration: Math.max(1, tr.durMs), fill: 'both', easing: 'linear' });
    a.pause(); this.bound.push({ anim: a, act: 'slide', begin: 0, activeDur: tr.durMs, naturalEnd: tr.durMs });
    if (tr.sound) this.events.push({ act: 'slide', begin: 0, fire: t => this.emit({ type: 'sound', effect: 'transition', media: tr.sound?.media?.media, loop: tr.sound?.loopUntilNext, stop: tr.sound?.stopPrevious, t }) });
  }
  /** images clés de la diapositive de départ (appliquées par la coquille à l'ancienne diapositive) */
  transitionFrames?: ReturnType<typeof transitionFrames>;

  /** Dernier clic déjà traité par les commandes natives d'un média : la bascule du même clic est ignorée. */
  private byHand = -1e9;
  private armTrigger(seqId: string, shape: string) {
    const rn = this.rendered.nodes.get(shape); if (!rn) return;
    rn.outer.classList.add('is-int');
    const el = rn.c;
    el.classList.add('lrt-trigger');
    // PowerPoint associe à chaque média une bascule lecture/pause au clic ; avec les commandes du navigateur, ce sont elles qui basculent.
    if (!rn.media?.controls) { el.setAttribute('role', 'button'); el.tabIndex = 0; }
    if (!rn.media?.controls && !el.getAttribute('aria-label')) el.setAttribute('aria-label', rn.node.altText || rn.node.name);
    const own = this.sequences.get(seqId)!.placed.every(p => p.effect.cls === 'media' && p.effect.target.node === shape);
    const fire = (ev: Event) => { ev.stopPropagation(); if (byNative(ev)) { if (own) return; this.byHand = performance.now(); } this.trigger(shape, seqId); };
    el.addEventListener('click', fire);
    el.addEventListener('keydown', ev => { if (!byNative(ev) && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); fire(ev); } });
  }

  // ---------- Pilotage ----------
  /** Étapes calées sur la narration : elles démarrent seules à leur instant exact, quelle que soit la cadence d'affichage (I-21). */
  setTimes(times: (number | null)[]) {
    this.times = times; this.endEmitted = true;                                  // l'enchaînement est décidé par la coquille
    if (this.payload.slide.timing.firstStepAutomatic && times.length && times[0] === null) this.times = [0, ...times.slice(1)];
  }
  /** Va à l'instant `ms` de la narration : étapes calées antérieures jouées à leur heure, étapes au clic qui les précèdent terminées. */
  jump(ms: number) {
    const o = this.transitionDur, last = this.times.reduce<number>((m, x, i) => (x !== null && x <= ms ? i : m), -1);
    this.acts.clear(); this.acts.set('slide', 0); this.stepIndex = last;
    for (let i = 0; i <= last; i++) this.acts.set(`step:${i}`, this.times[i] === null ? -Infinity : o + this.times[i]!);
    this.t = this.lastT = o + ms; for (const ev of this.events) { const A = this.acts.get(ev.act); ev.fired = A !== undefined && A + ev.begin < this.t; }
    this.seek(this.t); this.emit({ type: 'stepChanged', step: this.stepIndex, steps: this.steps.length });
  }
  /** Aperçu à curseur (F-210) : toutes les étapes mises bout à bout, sans attendre de clic ni jouer de son. Rend les débuts d'étape et la durée. */
  spread(): { starts: number[]; total: number } {
    let t = this.transitionDur; this.acts.clear(); this.acts.set('slide', 0); const starts = this.steps.map((s, k) => { const m = this.times[k]; if (m !== null && m !== undefined) t = Math.max(t, this.transitionDur + m); const at = t; this.acts.set(`step:${k}`, at); const e = sequenceEnd(s); t += Number.isFinite(e) ? e : 0; return at; });
    this.times = []; this.stepIndex = this.steps.length - 1; this.endEmitted = true; for (const ev of this.events) ev.fired = true; this.seek(0); return { starts, total: t };
  }
  /** Instants prévus des étapes (null : au clic). */
  get marks(): readonly (number | null)[] { return this.times; }
  /** Vrai si une animation, ou la transition, change quelque chose entre deux instants. */
  moving(a: number, b: number): boolean {
    if (a < this.transitionDur) return true; for (const x of this.bound) { const A = this.acts.get(x.act); if (A === undefined || A === -Infinity) continue; const s = A + x.begin; if (b >= s && a <= s + x.activeDur + 1) return true; } return this.events.some(e => { const A = this.acts.get(e.act); return A !== undefined && A + e.begin > a && A + e.begin <= b; });
  }
  private autoSteps(t: number) {
    for (let k = this.stepIndex + 1; k < this.steps.length; k++) {
      const m = this.times[k]; if (m === null || m === undefined || t < this.transitionDur + m) break;
      const prev = this.acts.get(`step:${k - 1}`) ?? 0; this.acts.set(`step:${k}`, Math.max(this.transitionDur + m, Number.isFinite(prev) ? prev : 0)); this.stepIndex = k;
      for (const ev of this.events) if (ev.act === `step:${k}`) ev.fired = false;
      this.emit({ type: 'stepChanged', step: k, steps: this.steps.length });
    }
  }
  get time() { return this.t; }
  get step() { return this.stepIndex; }
  get stepCount() { return this.steps.length; }

  /** Positionne la chronologie (ms) ; tous les effets sont recalculés à partir des activations. */
  seek(t: number) {
    this.lastT = Math.min(this.lastT, t); const prev = this.lastT; this.t = t;
    if (this.times.length) this.autoSteps(t);
    const stepTimes = [...Array(this.steps.length + 1).keys()].map(k => this.acts.get(`step:${k}`));
    for (const b of this.bound) {
      const A = this.acts.get(b.act);
      let ct: number;
      if (A === undefined || A > t) ct = -1;
      else if (A === -Infinity) ct = Number.isFinite(b.activeDur) ? b.activeDur : b.naturalEnd;
      else {
        ct = t - A - b.begin;
        if (b.stopAtNext !== undefined && b.act.startsWith('step:')) {
          const k = parseInt(b.act.slice(5), 10); const nx = stepTimes[k + 1];
          if (nx !== undefined && nx <= t) ct = Math.min(ct, nx - A - b.begin);
        }
      }
      b.anim.currentTime = ct < 0 ? -1 : ct;
    }
    // événements (sons, commandes média) franchis entre l'instant précédent et t
    for (const ev of this.events) {
      const A = this.acts.get(ev.act); if (A === undefined || A === -Infinity) continue;
      const at = A + ev.begin;
      if (!ev.fired && at <= t && at >= prev) { ev.fired = true; ev.fire(at); }
    }
    this.lastT = t;
    this.checkAutoAdvance();
  }

  /** Fin naturelle de la chronologie principale atteinte et avance automatique éventuelle. */
  private checkAutoAdvance() {
    const tr = this.payload.slide.transition;
    if (this.endEmitted || !tr || tr.advance.afterMs === undefined) return;
    if (this.stepIndex < this.steps.length - 1) return;
    const lastAct = this.acts.get(`step:${this.stepIndex}`) ?? this.transitionDur;
    const end = Math.max(this.transitionDur + tr.advance.afterMs, (lastAct === -Infinity ? 0 : lastAct) + (this.steps[this.stepIndex] ? sequenceEnd(this.steps[this.stepIndex]) : 0));
    if (this.t >= end) { this.endEmitted = true; this.emit({ type: 'slideEnded', reason: 'auto' }); }
  }

  /** Étape suivante (clic, Espace, flèche) ; retourne faux si la diapositive est terminée. */
  next(): boolean {
    if (this.stepIndex + 1 < this.steps.length) {
      this.stepIndex++;
      this.acts.set(`step:${this.stepIndex}`, Math.max(this.t, this.transitionDur));
      for (const ev of this.events) if (ev.act === `step:${this.stepIndex}`) ev.fired = false;
      this.seek(this.t);
      this.emit({ type: 'stepChanged', step: this.stepIndex, steps: this.steps.length });
      return true;
    }
    this.emit({ type: 'slideEnded', reason: 'click' });
    return false;
  }
  /** Étape précédente : l'état de fin de l'étape k−1 est appliqué instantanément (I-28, I-29). */
  prev(): boolean {
    if (this.stepIndex < 0 || (this.stepIndex === 0 && this.payload.slide.timing.firstStepAutomatic)) return false;
    this.acts.delete(`step:${this.stepIndex}`);
    this.stepIndex--;
    for (let k = 0; k <= this.stepIndex; k++) this.acts.set(`step:${k}`, -Infinity);
    this.acts.set('slide', -Infinity);
    this.seek(this.t);
    this.emit({ type: 'stepChanged', step: this.stepIndex, steps: this.steps.length });
    return true;
  }
  /** Place la diapositive à l'état final de l'étape `k` (retour sur une diapositive déjà vue, F-023). */
  restore(k: number, triggers: string[] = []) {
    this.acts.clear(); this.acts.set('slide', -Infinity);
    for (let i = 0; i <= Math.min(k, this.steps.length - 1); i++) this.acts.set(`step:${i}`, -Infinity);
    for (const s of triggers) this.acts.set(`trig:${s}`, -Infinity);
    this.stepIndex = Math.min(k, this.steps.length - 1);
    this.seek(this.t);
  }
  /** État mémorisable (étape atteinte et séquences déclenchées). */
  state() { return { step: this.stepIndex, triggers: [...this.acts.keys()].filter(k => k.startsWith('trig:')).map(k => k.slice(5)), t: this.t }; }

  /** Déclenche la séquence associée à un objet (clic, Entrée) — règle de redémarrage appliquée (I-17). */
  trigger(objectId: string, seqId?: string): boolean {
    const ids = seqId ? [seqId] : [...this.sequences.entries()].filter(([, s]) => s.trigger === objectId).map(([k]) => k);
    let fired = false;
    for (const id of ids) {
      const s = this.sequences.get(id)!; const k = `trig:${id}`; const A = this.acts.get(k);
      if (A !== undefined) {
        if (s.restart === 'never') continue;
        if (s.restart === 'whenNotActive' && A !== -Infinity && this.t < A + sequenceEnd(s.placed)) continue;
      }
      this.acts.set(k, this.t);
      for (const ev of this.events) if (ev.act === k) ev.fired = false;
      fired = true;
      this.emit({ type: 'triggerFired', sequence: id, object: objectId });
    }
    if (fired) this.seek(this.t);
    return fired;
  }

  private media(rn: RenderedNode, cmd: string, _t: number) {
    const m = rn.media; if (!m) return;
    this.emit({ type: 'mediaCommand', object: rn.id, cmd, t: _t });
    if (this.opt.labels?.['__virtual'] === '1') return; // horloge virtuelle : pas de lecture réelle
    const node = rn.node.kind === 'media' ? rn.node : null;
    const play = () => {
      if (node && m.currentTime * 1000 < node.trim.startMs) m.currentTime = node.trim.startMs / 1000;
      const pr = m.play(); if (pr) pr.catch(() => this.blocked(rn));
      if (node?.playback.hideWhileNotPlaying) rn.outer.classList.remove('lmedia-hide');
    };
    if (cmd === 'play' || cmd === 'resume' || cmd === 'playFrom') play();
    else if (cmd === 'pause') m.pause();
    else if (cmd === 'togglePause' || cmd === 'togglepause') { if (m.controls && performance.now() - this.byHand < 250) return; if (m.paused) play(); else m.pause(); }
    else if (cmd === 'stop') { m.pause(); m.currentTime = (node?.trim.startMs ?? 0) / 1000; }
  }
  /** Lecture automatique refusée par le navigateur : invite accessible, chronologie non désynchronisée (F-030). */
  private blocked(rn: RenderedNode) {
    if (rn.c.querySelector('.lrt-media-prompt')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lrt-media-prompt lrt-trigger';
    b.textContent = this.opt.labels?.['media.play'] ?? 'Lire le média';
    b.addEventListener('click', ev => { ev.stopPropagation(); b.remove(); rn.media?.play().catch(() => this.blocked(rn)); });
    rn.c.appendChild(b); rn.outer.classList.add('is-int');
    this.emit({ type: 'mediaBlocked', object: rn.id });
  }
  private emit(e: EngineEvent) { this.opt.onEvent?.(e); }

  destroy() { for (const b of this.bound) b.anim.cancel(); this.root.remove(); }
}

function targetKey(e: Effect) { return e.target.text?.paragraphs ? `${e.target.node}#p${e.target.text.paragraphs[0]}-${e.target.text.paragraphs[1]}` : e.target.node; }
function layerEl(rn: RenderedNode, l: Track['layer']): HTMLElement | null {
  switch (l) { case 'm': return rn.m; case 'r': return rn.r; case 's': return rn.s; case 'c': return rn.c; default: return null; }
}
function dedupe(kf: Keyframe[]): Keyframe[] {
  // WAAPI exige des décalages croissants ; les doublons sont autorisés (discontinuité volontaire).
  const out: Keyframe[] = [];
  for (const k of kf) { const last = out[out.length - 1]; if (last && (last.offset as number) > (k.offset as number)) continue; out.push(k); }
  return out;
}
function cssFromRgba(c: string) {
  const r = parseInt(c.slice(0, 2), 16), g = parseInt(c.slice(2, 4), 16), b = parseInt(c.slice(4, 6), 16);
  return `rgb(${r}, ${g}, ${b})`;
}
/** Vrai si l'événement vient d'un média qui affiche ses propres commandes (elles gèrent déjà lecture, pause, volume). */
function byNative(ev: Event) { return ev.target instanceof HTMLMediaElement && ev.target.controls; }
