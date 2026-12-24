// Mise en page libre et animations d'une question (F-064, F-085, F-086). Zone 16:9 ; sur petit écran, tout se remet en colonne.
import { rich } from './rich';
import { isHex } from './theme';
import { h } from './widgets';
import type { Anim, Box, MediaRef, QObject, Question } from './types';

export const DEFAULT_BOXES = { question: { x: .04, y: .05, w: .92, h: .18 }, answers: { x: .04, y: .27, w: .92, h: .68 } };
export function place(e: HTMLElement, b: Box) { for (const k of ['x', 'y', 'w', 'h'] as const) e.style.setProperty('--' + k, `${+(b[k] * 100).toFixed(3)}%`); return e; }
export function renderObject(o: QObject, media: (m: MediaRef) => HTMLElement, vars: Record<string, string> = {}): HTMLElement {
  const e = place(h('div', 'qz-obj is-' + o.kind), o); e.dataset.obj = o.id;
  if (o.kind === 'text') { rich(e, o.text ?? '', vars); if (isHex(o.color)) e.style.color = o.color; if (o.size) e.style.setProperty('--sz', String(o.size)); if (isHex(o.fill)) { e.style.background = o.fill; e.classList.add('is-boxed'); } }
  else if (o.kind === 'image') { if (o.media) e.appendChild(media(o.media)); }
  else {
    e.setAttribute('aria-hidden', 'true'); const N = 'http://www.w3.org/2000/svg', s = document.createElementNS(N, 'svg'); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('preserveAspectRatio', 'none');
    const add = (t: string, a: Record<string, string>) => { const x = document.createElementNS(N, t); for (const [k, v] of Object.entries(a)) x.setAttribute(k, v); x.setAttribute('vector-effect', 'non-scaling-stroke'); s.appendChild(x); }; const line = isHex(o.line) ? o.line : 'currentColor', fill = isHex(o.fill) ? o.fill : 'none';
    if (o.kind === 'rect') add('rect', { x: '0', y: '0', width: '100', height: '100', fill, stroke: line, 'stroke-width': '3' }); else if (o.kind === 'ellipse') add('ellipse', { cx: '50', cy: '50', rx: '49', ry: '49', fill, stroke: line, 'stroke-width': '3' });
    else { add('line', { x1: '1', y1: '50', x2: '96', y2: '50', stroke: line, 'stroke-width': '4' }); add('polyline', { points: '84,20 98,50 84,80', fill: 'none', stroke: line, 'stroke-width': '4' }); } e.appendChild(s);
  }
  return e;
}
export function freeStage(boxes: { question: Box; answers: Box; media?: Box }, title: HTMLElement, text: HTMLElement | null, w: HTMLElement, media: HTMLElement | null, objects: HTMLElement[]): HTMLElement {
  const st = h('div', 'qz-free'), q = place(h('div', 'qz-box'), boxes.question), a = place(h('div', 'qz-box is-answers'), boxes.answers); q.append(title, ...(text ? [text] : [])); a.appendChild(w); st.append(...objects, q);
  if (media) { const m = place(h('div', 'qz-box is-media'), boxes.media ?? { x: .6, y: .27, w: .36, h: .5 }); m.appendChild(media); st.appendChild(m); } st.appendChild(a); return st;
}
/** Bornes : durée 0,1 à 3 s, délai 0 à 5 s. */
export const clampAnim = (a: Anim) => ({ dur: Math.max(100, Math.min(3000, (a.dur ?? .4) * 1000)), delay: Math.max(0, Math.min(5000, (a.delay ?? 0) * 1000)) });
export function frames(a: Anim): Keyframe[] {
  const d = a.dir ?? 'l';
  switch (a.effect) {
    case 'fade': return [{ opacity: 0 }, { opacity: 1 }]; case 'zoom': return [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }];
    case 'slide': return [{ opacity: 0, transform: { l: 'translateX(-60px)', r: 'translateX(60px)', t: 'translateY(-40px)', b: 'translateY(40px)' }[d] }, { opacity: 1, transform: 'none' }];
    case 'wipe': return [{ clipPath: { l: 'inset(0 100% 0 0)', r: 'inset(0 0 0 100%)', t: 'inset(0 0 100% 0)', b: 'inset(100% 0 0 0)' }[d] }, { clipPath: 'inset(0 0 0 0)' }]; default: return [];
  }
}
const UNITS = '.qz-choice, .qz-seq-i, .qz-pair, .qz-target, .qz-lk, .qz-field, .qz-cloze, .qz-hot, .qz-bank';
/** Joue l'apparition ; un élément n'est utilisable qu'une fois visible. Rien si l'apprenant a demandé moins de mouvement (F-191). */
export function animate(root: HTMLElement, q: Question) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const run = (e: HTMLElement, a: Anim, extra: number) => { const { dur, delay } = clampAnim(a), k = frames(a); if (!k.length) return; e.inert = true; const x = e.animate(k, { duration: dur, delay: delay + extra, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'backwards' }); const on = () => { e.inert = false; }; x.onfinish = on; x.oncancel = on; };
  if (q.anim && q.anim.effect !== 'none') { const all = Array.from(root.querySelectorAll<HTMLElement>(UNITS)).filter(e => !e.parentElement!.closest(UNITS)), step = q.anim.order === 'sequence' ? clampAnim(q.anim).dur : 0; all.forEach((e, i) => run(e, q.anim!, i * step)); }
  for (const o of q.layout?.objects ?? []) if (o.anim && o.anim.effect !== 'none') { const e = root.querySelector<HTMLElement>(`[data-obj="${o.id}"]`); if (e) run(e, o.anim, 0); }
}
