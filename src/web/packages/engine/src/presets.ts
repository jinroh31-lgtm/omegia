// Bibliothèque d'effets : décompose un effet sémantique (`kind` + options) en comportements bas niveau.
// Utilisée quand l'effet ne porte pas de comportements (modèle issu du seul modèle objet, ou fixture).
// Quand le fichier fournit ses comportements, ils sont joués tels quels (voie générique, F-014).
// Les décompositions ci-dessous sont nos hypothèses de départ ; le banc (familles C01–C03) les arbitre.
import type { Behavior, Effect } from '@loriot/model-types';

type B = Behavior;
const base = (beginMs: number, durMs: number) => ({ beginMs, durMs, accel: 0, decel: 0, autoRev: false, additive: 'base' as const, accumulate: 'none' as const, fill: 'hold' as const });
export const setVis = (to: 'visible' | 'hidden', at: number): B => ({ type: 'set', attr: 'style.visibility', to, ...base(at, 1) });
const prop = (attr: string, from: string, to: string, d: number, extra: Partial<B> = {}): B =>
  ({ type: 'property', attr, valueType: 'num', calcMode: 'lin', keys: [{ t: 0, v: from }, { t: 100000, v: to }], ...base(0, d), ...extra } as B);
const filt = (filter: string, reveal: boolean, d: number): B => ({ type: 'filter', filter, reveal, ...base(0, d) });

/** Directions normalisées : b, l, t, r, bl, tl, tr, br (côté d'où vient / où va l'objet). */
function offscreen(dir: string): { x: string; y: string } {
  const x = dir.includes('l') ? '0-#ppt_w/2' : dir.includes('r') ? '1+#ppt_w/2' : '#ppt_x';
  const y = dir.includes('t') ? '0-#ppt_h/2' : dir.includes('b') ? '1+#ppt_h/2' : '#ppt_y';
  return { x, y };
}
const wipeArg: Record<string, string> = { b: 'down', t: 'up', l: 'left', r: 'right' }; // bord de départ
const peekArg: Record<string, string> = { b: 'up', t: 'down', l: 'right', r: 'left' };

/** Liste des `kind` connus de la bibliothèque (pour le rapport de fidélité). */
export const KNOWN_KINDS = new Set<string>();
for (const c of ['entr', 'exit']) for (const k of ['appear', 'fade', 'fly', 'wipe', 'split', 'zoom', 'basicZoom', 'float', 'riseUp', 'growTurn', 'blinds', 'box', 'checkerboard', 'circle', 'diamond', 'plus', 'dissolve', 'randomBars', 'strips', 'wedge', 'wheel', 'peek', 'stretch', 'expand', 'swivel']) KNOWN_KINDS.add(`${c}.${k}`);
for (const k of ['spin', 'growShrink', 'transparency', 'fillColor', 'lineColor', 'fontColor', 'teeter', 'pulse']) KNOWN_KINDS.add(`emph.${k}`);
KNOWN_KINDS.add('path.custom');

/** Décompose un effet en comportements d'entrée (le sens « sortie » est obtenu par inversion). */
function entrance(kind: string, o: Effect['options'], d: number): B[] | null {
  const dir = String(o.direction ?? 'b');
  switch (kind) {
    case 'appear': return [];
    case 'fade': return [filt('fade', true, d)];
    case 'fly': { const s = offscreen(dir); return [prop('ppt_x', s.x, '#ppt_x', d), prop('ppt_y', s.y, '#ppt_y', d)]; }
    case 'peek': return [filt(`wipe(${peekArg[dir] ?? 'up'})`, true, d), prop('ppt_y', dir === 'b' ? '#ppt_y+#ppt_h' : dir === 't' ? '#ppt_y-#ppt_h' : '#ppt_y', '#ppt_y', d), prop('ppt_x', dir === 'l' ? '#ppt_x-#ppt_w' : dir === 'r' ? '#ppt_x+#ppt_w' : '#ppt_x', '#ppt_x', d)];
    case 'wipe': return [filt(`wipe(${wipeArg[dir] ?? 'up'})`, true, d)];
    case 'split': return [filt(`barn(${String(o.direction ?? 'inVertical')})`, true, d)];
    case 'blinds': return [filt(`blinds(${String(o.direction ?? 'horizontal')})`, true, d)];
    case 'box': return [filt(`box(${String(o.direction ?? 'out')})`, true, d)];
    case 'checkerboard': return [filt(`checkerboard(${String(o.direction ?? 'across')})`, true, d)];
    case 'circle': return [filt(`circle(${String(o.direction ?? 'out')})`, true, d)];
    case 'diamond': return [filt(`diamond(${String(o.direction ?? 'out')})`, true, d)];
    case 'plus': return [filt(`plus(${String(o.direction ?? 'out')})`, true, d)];
    case 'dissolve': return [filt('dissolve', true, d)];
    case 'randomBars': return [filt(`randombar(${String(o.direction ?? 'horizontal')})`, true, d)];
    case 'strips': return [filt(`strips(${String(o.direction ?? 'downRight')})`, true, d)];
    case 'wedge': return [filt('wedge', true, d)];
    case 'wheel': return [filt(`wheel(${String(o.spokes ?? 1)})`, true, d)];
    case 'zoom': case 'basicZoom': return [prop('ppt_w', '0', '#ppt_w', d), prop('ppt_h', '0', '#ppt_h', d)];
    case 'expand': return [prop('ppt_w', '0.7*#ppt_w', '#ppt_w', d), filt('fade', true, d)];
    case 'stretch': return [prop('ppt_w', '0', '#ppt_w', d)];
    case 'swivel': return [prop('ppt_w', '0', '#ppt_w', d, { keys: [{ t: 0, v: '0' }, { t: 25000, v: '-#ppt_w' }, { t: 50000, v: '0' }, { t: 75000, v: '-#ppt_w' }, { t: 100000, v: '#ppt_w' }] } as Partial<B>)];
    case 'float': case 'riseUp': return [filt('fade', true, d), prop('ppt_y', '#ppt_y+0.1', '#ppt_y', d, { decel: 100000 } as Partial<B>)];
    case 'growTurn': return [prop('ppt_w', '0', '#ppt_w', d), prop('ppt_h', '0', '#ppt_h', d), { type: 'rotate', from: -90 * 60000, to: 0, ...base(0, d) }, filt('fade', true, d)];
    default: return null;
  }
}

function emphasis(kind: string, o: Effect['options'], d: number): B[] | null {
  switch (kind) {
    case 'spin': return [{ type: 'rotate', by: Number(o.amount ?? 360) * 60000 * (o.direction === 'ccw' ? -1 : 1), ...base(0, d), additive: 'sum' }];
    case 'growShrink': { const k = Number(o.scale ?? 150000); return [{ type: 'scale', by: [o.direction === 'v' ? 100000 : k, o.direction === 'h' ? 100000 : k], ...base(0, d), additive: 'sum' }]; }
    case 'transparency': return [{ type: 'property', attr: 'style.opacity', valueType: 'num', calcMode: 'lin', keys: [{ t: 0, v: '1' }, { t: 100000, v: String(1 - Number(o.amount ?? 50000) / 100000) }], ...base(0, d), fill: 'freeze' } as B];
    case 'fillColor': return [{ type: 'color', attr: 'fillcolor', space: 'rgb', to: String(o.color ?? 'FF0000FF'), ...base(0, d), fill: 'freeze' }];
    case 'lineColor': return [{ type: 'color', attr: 'stroke.color', space: 'rgb', to: String(o.color ?? 'FF0000FF'), ...base(0, d), fill: 'freeze' }];
    case 'fontColor': return [{ type: 'color', attr: 'style.color', space: 'rgb', to: String(o.color ?? 'FF0000FF'), ...base(0, d), fill: 'freeze' }];
    case 'teeter': return [0, 1, 2, 3].map(i => ({ type: 'rotate' as const, by: (i % 2 ? -1 : 1) * (i === 0 || i === 3 ? 4 : 8) * 60000, ...base(i * d / 4, d / 4), additive: 'sum' as const }));
    case 'pulse': return [{ type: 'scale', by: [105000, 105000], ...base(0, d / 2), autoRev: true, additive: 'sum' }];
    default: return null;
  }
}

/** Retourne les comportements d'un effet (ceux du fichier, sinon ceux de la bibliothèque), ou null si inconnu. */
export function behaviorsOf(e: Effect): B[] | null {
  if (e.behaviors && e.behaviors.length) return e.behaviors;
  const [cls, name] = e.kind.split('.');
  const d = e.durMs;
  if (cls === 'entr') { const b = entrance(name, e.options, d); return b && [setVis('visible', 0), ...b]; }
  if (cls === 'exit') {
    const b = entrance(name, e.options, d); if (!b) return null;
    // sortie = entrée jouée à l'envers, puis masquage à la fin
    const rev = b.map(x => reverseBehavior(x, d));
    return [...rev, setVis('hidden', Math.max(0, d - 1))];
  }
  if (cls === 'emph') return emphasis(name, e.options, d);
  if (cls === 'path') {
    const path = e.options.path; if (typeof path !== 'string') return null;
    return [{ type: 'motion', path: parseMotion(path), origin: 'layout', rotateWithPath: !!e.options.rotateWithPath, ...base(0, d) }];
  }
  return null;
}
import { parseMotionPath } from './math';
const parseMotion = parseMotionPath;

function reverseBehavior(b: B, d: number): B {
  const beginMs = d - b.beginMs - b.durMs;
  if (b.type === 'filter') return { ...b, reveal: !b.reveal, beginMs };
  if (b.type === 'property') return { ...b, keys: b.keys.slice().reverse().map(k => ({ ...k, t: 100000 - k.t })), beginMs, accel: b.decel, decel: b.accel };
  if (b.type === 'rotate') return { ...b, from: b.to, to: b.from, beginMs };
  if (b.type === 'scale') return { ...b, from: b.to, to: b.from, beginMs };
  return { ...b, beginMs };
}
