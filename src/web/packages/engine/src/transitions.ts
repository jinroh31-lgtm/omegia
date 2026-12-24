// Transitions planes (F-024, F-026) : images clés échantillonnées pour la diapositive d'arrivée,
// la diapositive de départ et un voile noir éventuel (« via le noir »).
// Convention de direction (hypothèse à arbitrer par la famille C12 du banc) : `dir` = sens du mouvement
// à l'écran (push dir="l" : les diapositives se déplacent vers la gauche, l'arrivée vient de la droite).
import type { Transition } from '@loriot/model-types';
import { filterFrame, HIDDEN_CLIP } from './filters';
import { hashSeed, prng } from './math';
import { maskFrame } from './masks';
import { randomKind, spaceFrames } from './transitions3d';

export interface TransitionFrames {
  incoming: Keyframe[]; outgoing: Keyframe[]; black?: Keyframe[];
  /** la diapositive d'arrivée est-elle dessous (découvrir) ? */
  incomingBelow?: boolean; supported: boolean;
  /** contenu dynamique : les fonds restent en place (fondu de l'un à l'autre), seul le contenu bouge */
  content?: boolean;
  /** l'arrivée passe au-dessus des morceaux de l'ancienne */
  onTop?: boolean;
  /** morceaux : copies de la diapositive quittée ou de l'arrivée, au-dessus */
  outParts?: Keyframe[][]; inParts?: Keyframe[][];
  /** calculée au chargement, quand les deux diapositives sont là */
  morph?: boolean;
}
/** Glissement « pousser » : sinus. */
const sine = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
/** Glissement « couvrir / découvrir » : courbe en S relevée sur le film de référence (écart au milieu, par 1/15 de durée). */
const S_CURVE = [0, 0.095, 0.182, 0.256, 0.315, 0.36, 0.394, 0.418, 0.438, 0.459, 0.472, 0.484, 0.492, 0.496, 0.499, 0.5];
const glide = (t: number) => { const x = Math.min(Math.abs(t - 0.5) * 30, 15), i = Math.min(Math.floor(x), 14); const v = S_CURVE[i] + (S_CURVE[i + 1] - S_CURVE[i]) * (x - i); return t < 0.5 ? 0.5 - v : 0.5 + v; };
export const PLANE_TRANSITIONS = ['cut', 'fade', 'push', 'wipe', 'split', 'reveal', 'randomBar', 'circle', 'diamond', 'plus', 'zoom', 'pull', 'cover', 'flash', 'dissolve', 'checker', 'blinds', 'comb', 'wheel', 'wedge', 'strips', 'none'];

const vec = (dir: string): [number, number] => {
  const d = dir.toLowerCase();
  const x = d.includes('l') ? -1 : d.includes('r') ? 1 : 0;
  const y = d.includes('u') ? -1 : d.includes('d') ? 1 : 0;
  return [x, y];
};

export function transitionFrames(t: Transition, w: number, h: number, seedKey: string): TransitionFrames {
  if (t.kind === 'random') return transitionFrames({ ...t, kind: randomKind(seedKey) }, w, h, seedKey);
  const kind = t.kind; const o = t.options; const dir = String(o.dir ?? 'l');
  const n = Math.max(2, Math.ceil(t.durMs / (1000 / 60)));
  const ps = Array.from({ length: n + 1 }, (_, i) => i / n);
  const fx = (v: number) => +v.toFixed(3);
  const seed = hashSeed(seedKey);
  const clipFrames = (filter: string) => ps.map(p => ({ offset: p, clipPath: filterFrame(filter, p, w, h, seed)?.clip ?? 'none' }));
  const n60 = (t: number, f: (p: number) => string) => ({ offset: t, transform: f(t) });
  /** révélation à bord adouci : filtre, largeur du dégradé, cercle vrai */
  const soft = (filter: string, g: number, round = false) => ps.map(p => ({ offset: p, mask: maskFrame(filter, p, true, h, w, seed, '', { g, cosine: true, round })?.mask ?? 'none' })) as Keyframe[];
  /** barres aléatoires : chaque ligne apparaît en fondu à son propre instant */
  const bars = (vert: boolean) => { const r = prng(seed), k = 150, d = Array.from({ length: k + 1 }, () => r()), g = 0.55;
    return ps.map(p => ({ offset: p, mask: p <= 0 ? 'linear-gradient(transparent, transparent)' : p >= 1 ? 'none' : `linear-gradient(${vert ? 'to right' : 'to bottom'}, ${d.map((x, i) => `rgb(0 0 0/${fx(sine(Math.min(Math.max((p * (1 + g) - x) / g, 0), 1)))}) ${fx(i * 100 / k)}%`).join(', ')})` })) as Keyframe[]; };
  /** dissolution : cases de 1/54,5 × 1/42 de diapositive */
  const cells = () => { const nx = 55, ny = 42, r = prng(seed), d = Array.from({ length: nx * ny }, () => r()), cw = w / 54.5, ch = h / ny, m = 30;
    return Array.from({ length: m + 1 }, (_, j) => { const p = j / m; let s = '';
      if (p > 0 && p < 1) for (let i = 0; i < d.length; i++) if (d[i] < p) s += `M${fx((i % nx) * cw)} ${fx(Math.floor(i / nx) * ch)}h${fx(cw)}v${fx(ch)}h${fx(-cw)}z`;
      return { offset: p, clipPath: p >= 1 ? 'none' : s ? `path('${s}')` : HIDDEN_CLIP }; }) as Keyframe[]; };
  const still = [{ offset: 0 }, { offset: 1 }] as Keyframe[];
  const thru = o.thruBlk === true || o.thruBlk === 'true' || o.thruBlk === '1';
  switch (kind) {
    case 'none': case 'cut': // « via le noir » : noir immédiat pendant la moitié de la durée
      if (thru) return { supported: true, incoming: [{ offset: 0, visibility: 'hidden' }, { offset: 0.5, visibility: 'hidden' }, { offset: 0.5, visibility: 'visible' }, { offset: 1, visibility: 'visible' }], outgoing: [{ offset: 0, visibility: 'hidden' }, { offset: 1, visibility: 'hidden' }] };
      return { supported: true, incoming: still, outgoing: [{ offset: 0, visibility: 'hidden' }, { offset: 1, visibility: 'hidden' }] };
    case 'fade':
      if (thru) return { supported: true, incoming: ps.map(p => ({ offset: p, opacity: String(fx(Math.max(0, 2 * p - 1))) })), outgoing: ps.map(p => ({ offset: p, opacity: String(fx(Math.max(0, 1 - 2 * p))) })), black: still };
      return { supported: true, incoming: ps.map(p => ({ offset: p, opacity: String(fx(p)) })), outgoing: still };
    case 'push': { const [vx, vy] = vec(dir);
      return { supported: true, incoming: ps.map(t => n60(t, x => `translate(${fx(-vx * w * (1 - sine(x)))}px, ${fx(-vy * h * (1 - sine(x)))}px)`)),
        outgoing: ps.map(t => n60(t, x => `translate(${fx(vx * w * sine(x))}px, ${fx(vy * h * sine(x))}px)`)) }; }
    case 'cover': { const [vx, vy] = vec(dir);
      return { supported: true, incoming: ps.map(t => n60(t, x => `translate(${fx(-vx * w * (1 - glide(x)))}px, ${fx(-vy * h * (1 - glide(x)))}px)`)), outgoing: still }; }
    case 'pull': { const [vx, vy] = vec(dir);
      return { supported: true, incomingBelow: true, incoming: still, outgoing: ps.map(t => n60(t, x => `translate(${fx(vx * w * glide(x))}px, ${fx(vy * h * glide(x))}px)`)) }; }
    case 'wipe': { const m: Record<string, string> = { l: 'right', r: 'left', u: 'down', d: 'up' }; return { supported: true, incoming: soft(`wipe(${m[dir] ?? 'right'})`, 1), outgoing: still }; }
    case 'reveal': { // l'ancienne glisse en s'effaçant, l'arrivée apparaît en fondu (approché)
      const [vx] = vec(dir);
      return { supported: true, incoming: ps.map(p => ({ offset: p, opacity: String(fx(p)) })), outgoing: ps.map(p => ({ offset: p, transform: `translate(${fx(vx * w * 0.25 * p)}px, 0px)`, opacity: String(fx(1 - p)) })) }; }
    case 'split': {
      const orient = String(o.orient ?? 'horz'); const io = String(o.dir ?? 'out');
      return { supported: true, incoming: soft(`barn(${io}${orient === 'vert' ? 'Vertical' : 'Horizontal'})`, 1), outgoing: still }; }
    case 'randomBar': return { supported: true, incoming: bars(dir === 'vert'), outgoing: still };
    case 'blinds': return { supported: true, incoming: clipFrames(`blinds(${dir === 'vert' ? 'vertical' : 'horizontal'})`), outgoing: still };
    case 'checker': return { supported: true, incoming: clipFrames(`checkerboard(${dir === 'vert' ? 'down' : 'across'})`), outgoing: still };
    case 'circle': return { supported: true, incoming: soft('circle(out)', 1 / 3, true), outgoing: still };
    case 'diamond': return { supported: true, incoming: soft('diamond(out)', 1 / 3), outgoing: still };
    case 'plus': return { supported: true, incoming: soft('plus(out)', 1 / 3), outgoing: still };
    case 'zoom': return { supported: true, incoming: clipFrames(`box(${dir === 'in' ? 'in' : 'out'})`), outgoing: still };
    case 'dissolve': return { supported: true, incoming: cells(), outgoing: still };
    case 'wheel': return { supported: true, incoming: soft(`wheel(${String(o.spokes ?? 4)})`, 1 / 9), outgoing: still };
    case 'wedge': return { supported: true, incoming: soft('wedge', 1 / 3), outgoing: still };
    case 'strips': { const m: Record<string, string> = { lu: 'upLeft', ru: 'upRight', ld: 'downLeft', rd: 'downRight' }; return { supported: true, incoming: soft(`strips(${m[dir] ?? 'upLeft'})`, 1), outgoing: still }; }
    case 'comb': { // dents alternées qui glissent en sens opposés
      const k = 8; const horz = dir !== 'vert';
      const frames = ps.map(p => { let d = '';
        for (let i = 0; i < k; i++) { const s = i % 2 ? 1 : -1;
          if (horz) { const y = (h / k) * i, x0 = s > 0 ? w * (1 - p) : 0; d += `M${fx(x0)} ${fx(y)}H${fx(x0 + w * p)}V${fx(y + h / k)}H${fx(x0)}Z`; }
          else { const x = (w / k) * i, y0 = s > 0 ? h * (1 - p) : 0; d += `M${fx(x)} ${fx(y0)}V${fx(y0 + h * p)}H${fx(x + w / k)}V${fx(y0)}Z`; } }
        return { offset: p, clipPath: p >= 1 ? 'none' : p <= 0 ? HIDDEN_CLIP : `path('${d}')` }; });
      return { supported: true, incoming: frames, outgoing: still }; }
    case 'flash': return { supported: true, incoming: ps.map(p => ({ offset: p, opacity: String(fx(p < 0.5 ? 0 : (p - 0.5) * 2)) })), outgoing: ps.map(p => ({ offset: p, opacity: String(fx(p < 0.5 ? 1 - p * 2 : 0)) })) };
    case 'morph': return { supported: true, morph: true, incoming: still, outgoing: still };
    default: { const f = spaceFrames(t, w, h, seedKey); if (f) return f; }
      return { supported: false, incoming: ps.map(p => ({ offset: p, opacity: String(fx(p)) })), outgoing: still };
  }
}
