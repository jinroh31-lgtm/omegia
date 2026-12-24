// Compilation pure d'un effet en pistes d'images clés (aucun accès au DOM : testable sous Node).
// Chaque effet devient, par couche et propriété touchée, UNE animation WAAPI dont les images clés
// sont échantillonnées (≈ 120 par seconde + bornes exactes des comportements). Ainsi les courbes
// imbriquées (accélération de l'effet ∘ accélération du comportement), l'inversion automatique,
// les formules et les filtres sont joués à l'identique dans l'aperçu, le module et le banc (F-124).
import type { Behavior, Effect } from '@loriot/model-types';
import { smilProgress, bounceEnd, evalFormula, flattenPath, arcSampler, mixRgba, cssColor, prng, hashSeed } from './math';
import { HIDDEN_CLIP } from './filters';
import { maskFrame } from './masks';
import { behaviorsOf } from './presets';

/** Couches d'un objet rendu : m = déplacement/opacité/visibilité, r = rotation, s = échelle, c = contenu (filtres). */
export type Layer = 'm' | 'r' | 's' | 'c' | 'fill' | 'stroke' | 'text';
export type TextProp = 'fontWeight' | 'fontStyle' | 'fontFamily' | 'fontSize' | 'textDecorationLine';
/** attributs de texte animés → propriété CSS (fontSize : facteur appliqué à la taille de chaque passage) */
const TEXT: Record<string, TextProp> = { 'style.fontweight': 'fontWeight', 'style.fontstyle': 'fontStyle', 'style.fontfamily': 'fontFamily', 'style.fontsize': 'fontSize', 'style.textdecorationunderline': 'textDecorationLine' };
const textProp = (a: string): TextProp | undefined => TEXT[a.toLowerCase()];
const textValue = (p: TextProp, v: string | number) => p === 'textDecorationLine' ? (String(v) === 'true' ? 'underline' : 'none') : p === 'fontFamily' ? `"${String(v).replace(/["\\]/g, '')}"` : String(v);
export interface Track { layer: Layer; prop: 'transform' | 'opacity' | 'visibility' | 'clipPath' | 'mask' | 'fill' | 'stroke' | 'color' | TextProp; composite: 'replace' | 'add'; frames: { offset: number; value: string }[] }
export interface CompiledEffect {
  tracks: Track[];
  /** durée d'une itération (aller + retour éventuel), vitesse appliquée */
  iterDur: number; iterations: number; direction: 'normal' | 'reverse';
  /** durée active (Infinity si répétition infinie) et fin « naturelle » (première itération si infinie, annexe §3.1) */
  activeDur: number; naturalEnd: number;
  unsupported: string[];
}
export interface TargetCtx {
  slideW: number; slideH: number;               // px
  box: { x: number; y: number; w: number; h: number }; // px, boîte de l'objet (ou de l'unité de texte) dans la diapositive
  baseVisible: boolean;
  baseFill?: string; baseStroke?: string; baseColor?: string; // "RRGGBBAA"
  /** les couches m/r/s/c sont-elles un seul élément (unité de texte) ? */
  collapsed?: boolean;
  /** débord du contour autour de la boîte (px) : la révélation couvre le contour */
  pad?: number;
  seedKey: string;
}

const PCT = 100000;
interface State { skew: number; tx: number; ty: number; rot: number; sx: number; sy: number; op: number; fade: number; clip: string | null; vis: string | null; fill: string | null; stroke: string | null; color: string | null; text?: Partial<Record<TextProp, string>> }

export function compileEffect(e: Effect, ctx: TargetCtx): CompiledEffect {
  const unsupported: string[] = [];
  const behaviors = behaviorsOf(e);
  if (!behaviors) unsupported.push(`effet inconnu ${e.kind}`);
  const bs = (behaviors ?? []).filter(b => b.type !== 'property' || b.keys.length > 0)
    // réglage instantané d'une grandeur numérique (« ppt_x », rotation…) = valeur constante, formule comprise
    .map(b => b.type === 'set' && /^(ppt_[xywhr]|r|style\.rotation|xshear)$/.test(b.attr) ? { ...b, type: 'property', valueType: 'num', calcMode: 'discrete', keys: [{ t: 0, v: b.to }] } as Behavior : b); // animation sans attribut (effet « aléatoire ») : rien à jouer
  const D = Math.max(1, e.durMs, ...bs.map(b => b.beginMs + activeOf(b)));
  const speed = Math.abs(e.speed || PCT) / PCT;
  const iterDur = (D * (e.autoReverse ? 2 : 1)) / speed;
  const rep = e.repeat;
  const iterations = rep?.indefinite || rep?.untilNextClick || rep?.untilEndOfSlide ? Infinity
    : rep?.durMs ? Math.max(1, rep.durMs / iterDur) : rep?.count ? rep.count / 1000 : 1;
  const activeDur = iterations === Infinity ? Infinity : iterDur * iterations;
  const naturalEnd = iterations === Infinity ? iterDur : activeDur;

  const vars = { ppt_x: (ctx.box.x + ctx.box.w / 2) / ctx.slideW, ppt_y: (ctx.box.y + ctx.box.h / 2) / ctx.slideH, ppt_w: ctx.box.w / ctx.slideW, ppt_h: ctx.box.h / ctx.slideH, ppt_r: 0, ppt_c: 0 };
  const rnd = prng(hashSeed(ctx.seedKey + '|' + e.id));
  const touched = new Set<string>(); let tReplace = false, rReplace = false, sReplace = false;

  // Pré-calculs par comportement (formules évaluées une fois : déterminisme des aléas).
  // « ppt_x » (sans dièse) désigne la valeur courante au départ du comportement : fin du précédent sur la même grandeur.
  const ends: { attr: string; at: number; v: number }[] = [];
  const pre = bs.map(b => {
    if (b.type === 'property') {
      const cur: Record<string, number> = { ...vars };
      for (const k of Object.keys(vars)) { const last = ends.filter(x => x.attr === k && x.at <= b.beginMs + 1).sort((x, y) => y.at - x.at)[0]; if (last) cur[k] = last.v; }
      const resolve = (f: string) => f.replace(/(^|[^#\w.])(ppt_[xywhrc])/g, (_, q, n) => `${q}(${cur[n]})`);
      const vals = b.keys.map(k => {
        try {
          if (b.valueType === 'str' || b.valueType === 'clr') return k.v;
          return evalFormula(resolve(k.v), vars, rnd);
        } catch (err) { unsupported.push(String((err as Error).message)); return NaN; }
      });
      const endV = vals[vals.length - 1]; if (typeof endV === 'number' && !isNaN(endV) && !b.autoRev && !b.keys.some(k => k.fmla)) ends.push({ attr: b.attr, at: b.beginMs + b.durMs, v: endV });
      return { vals };
    }
    if (b.type === 'motion') {
      return { arc: arcSampler(flattenPath(b.path, 48), ctx.slideW / PCT, ctx.slideH / PCT) };
    }
    return {};
  });
  for (const b of bs) classify(b);

  function classify(b: Behavior) {
    switch (b.type) {
      case 'property': {
        const a = b.attr;
        if (a === 'ppt_x' || a === 'ppt_y') { touched.add('t'); tReplace = true; }
        else if (a === 'ppt_w' || a === 'ppt_h') { touched.add('s'); sReplace = true; }
        else if (a === 'xshear') { touched.add('s'); sReplace = true; }
        else if (a === 'style.rotation' || a === 'r' || a === 'ppt_r') { touched.add('r'); rReplace = true; }
        else if (a === 'style.opacity') touched.add('op');
        else if (a === 'style.visibility') touched.add('vis');
        else if (a === 'fillcolor' || a === 'fill.color') touched.add('fill');
        else if (a === 'stroke.color' || a === 'ln.color') touched.add('stroke');
        else if (a === 'style.color') touched.add('color');
        else if (textProp(a)) touched.add('text:' + textProp(a));
        else if (a) unsupported.push(`propriété animée non prise en charge : ${a}`);
        break;
      }
      case 'set':
        if (b.attr === 'style.visibility') touched.add('vis');
        else if (b.attr === 'style.opacity') touched.add('op');
        else if (b.attr === 'fillcolor' || b.attr === 'fill.color') touched.add('fill');
        else if (b.attr === 'style.color') touched.add('color');
        else if (textProp(b.attr)) touched.add('text:' + textProp(b.attr));
        else if (b.attr === 'fill.on' || b.attr === 'stroke.on' || (b.attr === 'fill.type' && b.to === 'solid')) { /* sans effet visible isolé */ }
        else unsupported.push(`réglage instantané non pris en charge : ${b.attr}`);
        break;
      case 'motion': touched.add('t'); if (b.rotateWithPath) touched.add('r'); break;
      case 'rotate': touched.add('r'); if (b.by === undefined) rReplace = true; break;
      case 'scale': touched.add('s'); if (b.by === undefined) sReplace = true; break;
      case 'filter': {
        const name = b.filter.split('(')[0].trim().toLowerCase();
        if (name === 'image') touched.add('op');
        else if (name === 'fade' || name === 'pixelate') touched.add('fade');
        else if (maskFrame(b.filter, 0.5, true, 10, 10)) touched.add('clip');
        else unsupported.push(`filtre de révélation inconnu : ${b.filter}`);
        break;
      }
      case 'color':
        if (b.attr === 'fillcolor' || b.attr === 'fill.color') touched.add('fill');
        else if (b.attr === 'stroke.color' || b.attr === 'ln.color') touched.add('stroke');
        else if (b.attr === 'style.color') touched.add('color');
        else unsupported.push(`couleur animée non prise en charge : ${b.attr}`);
        break;
      case 'command': break; // commandes média : traitées par le moteur (événements)
    }
  }

  /** progression [0,1] d'un comportement à son temps local, ou null avant son début / après retrait */
  function progress(b: Behavior, local: number): number | null {
    if (local < 0) return null;
    const one = Math.max(b.durMs, 1); const per = one * (b.autoRev ? 2 : 1);
    const count = (b.repeatCount ?? 1000) / 1000; const act = per * count;
    // sans « hold », la valeur retombe à la fin (sauf au point de retour d'une inversion automatique)
    if (local >= act) { if (b.fill === 'remove' && !(local === act && e.autoReverse)) return null; local = act; }
    let w = local === act ? (count % 1 === 0 ? per : (act % per)) : local % per;
    if (local === act && count % 1 === 0) w = per;
    let p = Math.min(w, per) / one;
    if (b.autoRev) p = p <= 1 ? p : 2 - p;
    // l'accélération de l'effet vaut pour chacune de ses composantes (constat du banc)
    const ac = b.accel || e.accel, de = b.decel || e.decel;
    return timeCurve(b.timeFilter, smilProgress(Math.min(Math.max(p, 0), 1), ac / PCT, de / PCT));
  }

  function stateAt(u: number): State {
    // u : temps local de l'effet dans une passe aller [0, D] ; courbe de l'effet appliquée ici
    let pe = u / D;
    if (e.bounceEnd) pe = bounceEnd(pe, e.bounceEnd / PCT);
    const ue = pe * D;
    const s: State = { skew: 0, tx: 0, ty: 0, rot: 0, sx: 1, sy: 1, op: 1, fade: 1, clip: null, vis: null, fill: null, stroke: null, color: null };
    bs.forEach((b, i) => {
      const local = b.type === 'set' ? ue - b.beginMs : ue - b.beginMs;
      if (b.type === 'set') {
        if (local < 0 || (b.fill === 'remove' && local >= Math.max(b.durMs, 1))) return;
        if (b.attr === 'style.visibility') s.vis = b.to;
        else if (b.attr === 'style.opacity') s.op = parseFloat(b.to);
        else if (b.attr === 'fillcolor' || b.attr === 'fill.color') s.fill = b.to;
        else if (b.attr === 'style.color') s.color = b.to;
        else { const tp = textProp(b.attr); if (tp) (s.text ??= {})[tp] = textValue(tp, b.to); }
        return;
      }
      const p = progress(b, local); if (p === null) return;
      switch (b.type) {
        case 'property': {
          const vals = pre[i].vals as (number | string)[];
          const v = keyValue(b, vals, p, vars, rnd, m => { if (!unsupported.includes(m)) unsupported.push(m); });
          const a = b.attr; const tp = textProp(a);
          if (tp) { if (typeof v === 'string' || !isNaN(v)) (s.text ??= {})[tp] = textValue(tp, v); break; }
          if (typeof v === 'number' && !isNaN(v)) {
            const sum = b.additive === 'sum';
            if (a === 'ppt_x') s.tx = (sum ? s.tx : 0) + (v - vars.ppt_x) * ctx.slideW;
            else if (a === 'ppt_y') s.ty = (sum ? s.ty : 0) + (v - vars.ppt_y) * ctx.slideH;
            else if (a === 'xshear') s.skew = v;
            else if (a === 'ppt_w') s.sx = vars.ppt_w ? v / vars.ppt_w : 1;
            else if (a === 'ppt_h') s.sy = vars.ppt_h ? v / vars.ppt_h : 1;
            else if (a === 'style.rotation' || a === 'r' || a === 'ppt_r') s.rot = v;
            else if (a === 'style.opacity') s.op = v;
          } else if (typeof v === 'string') {
            if (a === 'style.visibility') s.vis = v;
            else if (a === 'fillcolor' || a === 'fill.color') s.fill = v;
            else if (a === 'style.color') s.color = v;
            else if (a === 'stroke.color' || a === 'ln.color') s.stroke = v;
          }
          break;
        }
        case 'motion': {
          const arc = pre[i].arc as ReturnType<typeof arcSampler>;
          const [x, y] = arc.at(p); // décalage absolu depuis la position d'origine
          s.tx += x; s.ty += y;
          if (b.rotateWithPath) s.rot += arc.angleAt(p) - arc.angleAt(0);
          break;
        }
        case 'rotate': {
          if (b.by !== undefined) s.rot += (b.by / 60000) * p;
          else s.rot = ((b.from ?? 0) + ((b.to ?? 0) - (b.from ?? 0)) * p) / 60000;
          break;
        }
        case 'scale': {
          if (b.by) { s.sx *= 1 + (b.by[0] / PCT - 1) * p; s.sy *= 1 + (b.by[1] / PCT - 1) * p; }
          else { /* sans « from », l'échelle part de l'état courant */ const f = b.from ?? [s.sx * PCT, s.sy * PCT], t = b.to ?? [PCT, PCT]; s.sx = (f[0] + (t[0] - f[0]) * p) / PCT; s.sy = (f[1] + (t[1] - f[1]) * p) / PCT; }
          break;
        }
        case 'filter': {
          const o = 2 * (ctx.pad ?? 0);
          const fr = maskFrame(b.filter, p, b.reveal, ctx.box.h + o, ctx.box.w + o, hashSeed(e.id), b.params);
          if (fr?.opacity !== undefined) { if (b.filter.startsWith('image')) s.op = fr.opacity; else s.fade *= fr.opacity; }
          if (fr?.mask !== undefined) s.clip = fr.mask;
          break;
        }
        case 'color': {
          const base = b.attr === 'style.color' ? ctx.baseColor : b.attr.startsWith('stroke') || b.attr.startsWith('ln') ? ctx.baseStroke : ctx.baseFill;
          const from = b.from ?? base ?? '000000FF'; const to = b.to ?? from;
          const c = b.by ? shiftColor(from, b.by, b.space, p, b.ccw) : mixRgba(from, to, p);
          if (b.attr === 'style.color') s.color = c; else if (b.attr.startsWith('stroke') || b.attr.startsWith('ln')) s.stroke = c; else s.fill = c;
          break;
        }
      }
    });
    return s;
  }

  // Instants d'échantillonnage d'une passe aller : pas de 1/120 s + bornes exactes.
  const times = new Set<number>();
  const n = Math.min(600, Math.max(2, Math.ceil(D / (1000 / 120))));
  for (let k = 0; k <= n; k++) times.add((D * k) / n);
  for (const b of bs) { times.add(clampD(b.beginMs)); times.add(clampD(b.beginMs + activeOf(b))); }
  function clampD(t: number) { return Math.min(Math.max(t, 0), D); }
  const fwd = [...times].sort((a, b) => a - b);
  // Une itération = aller (+ retour si inversion automatique) ; décalage en fraction de l'itération.
  const samples: { offset: number; s: State }[] = [];
  const total = e.autoReverse ? 2 * D : D;
  for (const t of fwd) samples.push({ offset: t / total, s: stateAt(t) });
  if (e.autoReverse) for (let k = fwd.length - 2; k >= 0; k--) samples.push({ offset: (2 * D - fwd[k]) / total, s: stateAt(fwd[k]) });

  const tracks: Track[] = [];
  const fmt = (v: number) => +v.toFixed(3);
  const skewed = bs.some(b => b.type === 'property' && b.attr === 'xshear');
  const skew = (s: State) => skewed ? `skewX(${fmt(Math.atan(s.skew) * 180 / Math.PI)}deg) ` : '';
  const add = (layer: Layer, prop: Track['prop'], composite: Track['composite'], val: (s: State) => string) =>
    tracks.push({ layer, prop, composite, frames: samples.map(x => ({ offset: Math.min(1, +x.offset.toFixed(6)), value: val(x.s) })) });
  const visDefault = ctx.baseVisible ? 'visible' : 'hidden';
  if (ctx.collapsed) {
    if (touched.has('t') || touched.has('r') || touched.has('s'))
      add('m', 'transform', tReplace || rReplace || sReplace ? 'replace' : 'add', s => `translate(${fmt(s.tx)}px, ${fmt(s.ty)}px) rotate(${fmt(s.rot)}deg) ${skew(s)}scale(${fmt(s.sx)}, ${fmt(s.sy)})`);
    if (touched.has('op') || touched.has('fade')) add('m', 'opacity', 'replace', s => String(fmt(s.op * s.fade)));
  } else {
    if (touched.has('t')) add('m', 'transform', tReplace ? 'replace' : 'add', s => `translate(${fmt(s.tx)}px, ${fmt(s.ty)}px)`);
    if (touched.has('r')) add('r', 'transform', rReplace ? 'replace' : 'add', s => `rotate(${fmt(s.rot)}deg)`);
    if (touched.has('s')) add('s', 'transform', sReplace ? 'replace' : 'add', s => `${skew(s)}scale(${fmt(s.sx)}, ${fmt(s.sy)})`);
    if (touched.has('op')) add('m', 'opacity', 'replace', s => String(fmt(s.op)));
    if (touched.has('fade')) add('c', 'opacity', 'replace', s => String(fmt(s.fade)));
  }
  if (touched.has('vis')) add('m', 'visibility', 'replace', s => s.vis ?? (e.cls === 'entr' ? 'hidden' : visDefault));
  if (touched.has('clip')) add(ctx.collapsed ? 'm' : 'c', 'mask', 'replace', s => s.clip ?? 'none');
  if (touched.has('fill')) add('fill', 'fill', 'replace', s => cssColor(s.fill ?? ctx.baseFill ?? '00000000'));
  if (touched.has('stroke')) add('stroke', 'stroke', 'replace', s => cssColor(s.stroke ?? ctx.baseStroke ?? '00000000'));
  if (touched.has('color')) add('text', 'color', 'replace', s => cssColor(s.color ?? ctx.baseColor ?? '000000FF'));

  for (const k of touched) if (k.startsWith('text:')) { const tp = k.slice(5) as TextProp; add('text', tp, 'replace', s => s.text?.[tp] ?? ''); }

  return { tracks, iterDur, iterations, direction: (e.speed ?? PCT) < 0 ? 'reverse' : 'normal', activeDur, naturalEnd, unsupported };
}

/** Décalage relatif d'une couleur (assombrir, éclaircir, teinte opposée…) : composantes bornées, teinte circulaire. */
function shiftColor(c: string, by: number[], space: 'rgb' | 'hsl', p: number, ccw = false): string {
  const v = [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16) / 255); const clamp = (x: number) => Math.min(Math.max(x, 0), 1);
  const hex = (x: number) => Math.round(clamp(x) * 255).toString(16).padStart(2, '0').toUpperCase(); const a = c.slice(6, 8) || 'FF';
  if (space !== 'hsl') return v.map((x, i) => hex(x + by[i] / PCT * p)).join('') + a;
  const mx = Math.max(...v), mn = Math.min(...v), d = mx - mn; let h = 0; const l0 = (mx + mn) / 2; const s0 = d === 0 ? 0 : d / (1 - Math.abs(2 * l0 - 1));
  if (d) h = mx === v[0] ? ((v[1] - v[2]) / d + 6) % 6 : mx === v[1] ? (v[2] - v[0]) / d + 2 : (v[0] - v[1]) / d + 4;
  const turn = by[0] / 21600000; const dh = turn < 0 && !ccw ? turn + 1 : turn > 0 && ccw ? turn - 1 : turn; // la teinte tourne toujours dans le sens demandé
  h = (((h / 6 + dh * p) % 1) + 1) % 1; const s = clamp(s0 + by[1] / PCT * p), l = clamp(l0 + by[2] / PCT * p);
  const k = (n: number) => { const q = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(q - 3, 9 - q, 1)); };
  return hex(k(0)) + hex(k(8)) + hex(k(4)) + a;
}

function activeOf(b: Behavior): number { return Math.max(b.durMs, 1) * (b.autoRev ? 2 : 1) * ((b.repeatCount ?? 1000) / 1000); }

/** Courbe de temps explicite (attribut tmFilter) : suite de points (temps, progression) reliés linéairement. */
export function timeCurve(f: [number, number][] | undefined, p: number): number {
  if (!f || f.length < 2) return p;
  const t = p * PCT; if (t <= f[0][0]) return f[0][1] / PCT;
  for (let i = 1; i < f.length; i++) if (t <= f[i][0]) {
    const [t0, v0] = f[i - 1], [t1, v1] = f[i];
    return (v0 + (v1 - v0) * (t1 === t0 ? 1 : (t - t0) / (t1 - t0))) / PCT;
  }
  return f[f.length - 1][1] / PCT;
}

function keyValue(b: Extract<Behavior, { type: 'property' }>, vals: (number | string)[], p: number, vars: Record<string, number>, rnd: () => number, issue: (m: string) => void): number | string {
  const keys = b.keys; const t = p * PCT;
  let j = 0; while (j < keys.length - 1 && keys[j + 1].t <= t) j++;
  const k0 = keys[j], k1 = keys[Math.min(j + 1, keys.length - 1)];
  const v0 = vals[j], v1 = vals[Math.min(j + 1, keys.length - 1)];
  let v: number | string;
  if (b.calcMode === 'discrete' || typeof v0 !== 'number' || typeof v1 !== 'number' || k1 === k0) v = v0;
  else v = v0 + (v1 - v0) * ((t - k0.t) / ((k1.t - k0.t) || 1));
  // La formule d'une image clé vaut pour tout l'intervalle qu'elle ouvre, borne finale comprise (ex. Rebond : tm=100000 sans fmla).
  const f = k0.fmla ?? (k1 === k0 && j > 0 && t <= k0.t ? keys[j - 1].fmla : undefined);
  if (f && typeof v === 'number') { try { v = evalFormula(f, { ...vars, $: v }, rnd); } catch (err) { issue((err as Error).message); } }
  return v;
}

export { HIDDEN_CLIP };
