// Graphiques récents (F-007) : cascade, compartimentage, rayons de soleil, histogramme et Pareto, boîtes à moustaches, entonnoir.
// Marges et règles relevées dans l'hôte ; un point = un tracé (data-s, data-c), comme pour les autres graphiques.
import { type ChartAxis, type ChartNode, type ChartSeries, type Fill, type Line, type TextBody } from '@loriot/model-types';
import { el, lh, n, pen, px, runOf, seen, sizeOf, stroked, widthOf, type Paint, type R } from './chart';
import { format } from './chart-format';
import { place, ticks, type Scale } from './chart-scale';

const M = 8, GAP = 8;
const WHITE: Line = { w: 19050, fill: { type: 'solid', color: 'FFFFFFFF' }, join: 'miter' } as unknown as Line;
/** Échelle automatique : une dizaine d'intervalles au plus ; une valeur extrême posée pile sur une graduation en appelle une de plus. */
export function scaleFor(lo: number, hi: number, set: { min?: number; max?: number; major?: number }, zero: boolean): Scale {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; } if (zero || (lo > 0 && lo < hi * 0.8)) lo = Math.min(0, lo); if (zero || (hi < 0 && hi > lo * 0.8)) hi = Math.max(0, hi); if (lo === hi) hi = lo + 1; lo = set.min ?? lo; hi = set.max ?? hi; if (!(hi > lo)) hi = lo + 1;
  const t = (v: number) => +v.toPrecision(12), next = (s: number) => { const e = 10 ** Math.floor(Math.log10(s) + 1e-9), m = s / e; return (m <= 1 + 1e-9 ? 1 : m <= 2 + 1e-9 ? 2 : m <= 5 + 1e-9 ? 5 : 10) * e; };
  for (let major = set.major ?? next((hi - lo) / 10); ; major = next(major * 1.5)) { const a = set.min ?? (lo < 0 ? Math.ceil(lo / major - 1e-9) - 1 : Math.floor(lo / major + 1e-9)) * major, b = set.max ?? (hi > 0 ? Math.floor(hi / major + 1e-9) + 1 : Math.ceil(hi / major - 1e-9)) * major; if (set.major || (b - a) / major <= 10 + 1e-6) return { min: t(a), max: t(b), major: t(major) }; }
}
/** Teinte plus soutenue, pour le contour et les traits d'une boîte. */
const deep = (f: Fill): Fill => (f.type === 'solid' ? { ...f, color: [0, 2, 4].map(i => Math.round(parseInt(f.color.slice(i, i + 2), 16) * 0.8).toString(16).padStart(2, '0')).join('') + f.color.slice(6) } : f);
/** Texte coupé pour tenir dans une largeur ; vide s'il n'en reste pas trois lettres. */
export const cut = (t: string, max: number, r?: ReturnType<typeof runOf>): string => { if (widthOf(t, r) <= max) return t; for (let k = t.length - 1; k >= 3; k--) { const c = t.slice(0, k).trimEnd() + '…'; if (widthOf(c, r) <= max) return c; } return ''; };

/** Nom d'une part : entier s'il tient, sinon un mot par ligne, dans la hauteur disponible. */
export const folded = (t: string, max: number, rows: number, r?: ReturnType<typeof runOf>): string[] => { if (!t || rows < 1) return []; if (widthOf(t, r) <= max) return [t]; const o: string[] = []; for (const w of t.split(' ')) { const z = o.length ? `${o[o.length - 1]} ${w}` : w; if (o.length && widthOf(z, r) <= max) o[o.length - 1] = z; else o.push(w); } const l = o.slice(0, rows).map(w => cut(w, max, r)); return l[0] ? l.filter(Boolean) : []; };

export interface Leaf { name: string; value: number; /** rang dans la hiérarchie, branche avant ses feuilles */ idx: number; kids: Leaf[]; fill: Fill; own?: boolean }
/** Hiérarchie des noms : une branche par nom du dernier niveau, dans l'ordre des données ; une case vide arrête la branche plus tôt. */
export function treeOf(s: ChartSeries): Leaf[] {
  const levels = [...(s.extra?.levels ?? [])].reverse(), top: Leaf[] = []; let last: string[] = [];
  s.values.forEach((v, i) => { let at = top; const path = levels.map((l, k) => l[i] || (k < levels.length - 1 && levels.slice(k + 1).some(q => q[i]) ? last[k] ?? '' : '')).filter(Boolean); last = levels.map((l, k) => l[i] || (last[k] ?? '')); path.forEach((name, k) => { let q = k < path.length - 1 || at.some(z => z.name === name && z.kids.length) ? at.find(z => z.name === name) : undefined; if (!q) at.push(q = { name, value: 0, idx: 0, kids: [], fill: s.fill }); q.value += Math.max(0, v ?? 0); at = q.kids; }); });
  let k = 0; const walk = (l: Leaf[], f?: Fill) => l.forEach((q, i) => { q.idx = k++; const own = s.points?.find(p => p.idx === q.idx)?.fill; q.fill = own ?? f ?? s.extra?.fills?.[i % (s.extra.fills.length || 1)] ?? s.fill; q.own = !!own; walk(q.kids, q.fill); }); walk(top); return top;
}
/** Découpe d'un cadre en surfaces proportionnelles, les plus carrées possible, les plus grandes d'abord. */
export function squares(list: { value: number }[], box: R): R[] {
  const order = list.map((_, i) => i).filter(i => list[i].value > 0).sort((a, b) => list[b].value - list[a].value), out: R[] = list.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 })), sum = order.reduce((a, i) => a + list[i].value, 0); if (!sum || box.w <= 0 || box.h <= 0) return out;
  const k = (box.w * box.h) / sum; let r = { ...box }, i = 0;
  while (i < order.length) {
    const side = Math.min(r.w, r.h), worst = (m: number, area: number) => { const t = area / side; let q = 0; for (let j = i; j < i + m; j++) { const l = (list[order[j]].value * k) / t; q = Math.max(q, l / t, t / l); } return q; };
    let m = 1, area = list[order[i]].value * k, best = worst(1, area); while (i + m < order.length) { const a = area + list[order[i + m]].value * k, w = worst(m + 1, a); if (w > best * 1.05) break; best = w; area = a; m++; }
    const t = area / side, wide = r.w >= r.h; let at = wide ? r.y : r.x; for (let j = i; j < i + m; j++) { const l = (list[order[j]].value * k) / t; out[order[j]] = wide ? { x: r.x, y: at, w: t, h: l } : { x: at, y: r.y, w: l, h: t }; at += l; }
    r = wide ? { x: r.x + t, y: r.y, w: r.w - t, h: r.h } : { x: r.x, y: r.y + t, w: r.w, h: r.h - t }; i += m;
  }
  return out;
}
export interface Box5 { q1: number; med: number; q3: number; lo: number; hi: number; mean: number; out: number[]; inner: number[] }
/** Quartiles, moustaches (valeurs à moins d'une fois et demie l'écart) et valeurs à part. */
export function boxOf(v: number[], inclusive: boolean): Box5 {
  const s = [...v].sort((a, b) => a - b), N = s.length, at = (p: number) => { const x = Math.min(N - 1, Math.max(0, inclusive ? p * (N - 1) : p * (N + 1) - 1)), i = Math.floor(x); return s[i] + (x - i) * ((s[i + 1] ?? s[i]) - s[i]); }, q1 = at(0.25), q3 = at(0.75), k = 1.5 * (q3 - q1), ok = s.filter(x => x >= q1 - k - 1e-9 && x <= q3 + k + 1e-9);
  return { q1, med: at(0.5), q3, lo: ok[0] ?? q1, hi: ok[ok.length - 1] ?? q3, mean: s.reduce((a, b) => a + b, 0) / (N || 1), out: s.filter(x => !ok.includes(x)), inner: ok.slice(1, -1) };
}
/** Nom d'une classe d'histogramme : ses nombres sont écrits dans la langue du module. */
export const binName = (t: string, f?: string) => t.replace(/\u0002([^\u0002]*)\u0002/g, (_, v: string) => format(+v, f));

export function drawRecent(node: ChartNode, w: number, h: number, paint: Paint, lang: string): SVGSVGElement {
  const svg = el('svg', { class: 'lsvg lchart', width: Math.max(1, w), height: Math.max(1, h), viewBox: `0 0 ${n(Math.max(1, w))} ${n(Math.max(1, h))}`, role: 'group' }) as SVGSVGElement, back = el('g', { class: 'lchart-back', 'data-part': 'back' }), body = el('g', { class: 'lchart-body' }), front = el('g', { class: 'lchart-back', 'data-part': 'front' }); svg.append(back, body, front);
  const { box, text, rich } = pen(paint), g0 = node.groups[0], S = g0.series, type = g0.type, fr = !/^en/i.test(lang), line = (to: Element, d: string, l: Line | undefined) => { if (!stroked(l)) return; const e = el('path', { d, fill: 'none' }); paint.line(e, l); to.append(e); return e; };
  box(back, { x: 0, y: 0, w, h }, node.fill, node.line);
  // ---------- Titre, légende ----------
  let top = M, bottom = h - M, left = M, right = w - M;
  if (node.title) { const t = node.title, d = rich(front, t.text, 0, 0, w - 2 * M, true); box(front, { x: w / 2 - d.w / 2 - 4, y: M, w: d.w + 8, h: d.h }, t.fill, t.line); rich(front, t.text, w / 2, M - 1, w - 2 * M); if (!t.overlay) top = M + d.h + 6; }
  const tree = type === 'treemap' || type === 'sunburst' ? treeOf(S[0]) : [], F = S[0].extra?.fills ?? [], L = node.legend;
  if (L) {
    const r = runOf(L.style), H = lh(sizeOf(r), r), items = type === 'waterfall' ? (fr ? ['Hausse', 'Baisse', 'Total'] : ['Increase', 'Decrease', 'Total']).map((name, i) => ({ name, fill: F[i] ?? S[0].fill, s: S[0].idx })) : tree.length ? tree.map(q => ({ name: q.name, fill: q.fill, s: S[0].idx })) : S.map(s => ({ name: s.name, fill: s.fill, s: s.idx })), K = 8, wide = items.map(q => K + 7 + widthOf(q.name, r)), side = L.pos === 'l' || L.pos === 'r', put = (q: (typeof items)[0], x: number, y: number) => { const g = el('g', { class: 'lchart-key', 'data-s': q.s }), e = el('rect', { x, y: y - K / 2, width: K, height: K }); paint.fill(e, q.fill, K, K); g.append(e); text(g, q.name, x + K + 7, y, r, { a: 'start' }); front.append(g); };
    if (side) { const W = Math.min(w * 0.45, Math.max(...wide)), row = H + 5, all = row * items.length, y0 = L.align === 'min' ? top - 2 : L.align === 'max' ? bottom - all : (top + bottom - all) / 2, x = L.pos === 'l' ? M : w - M - W; items.forEach((q, i) => put(q, x, y0 + row * (i + 0.5))); if (!L.overlay) { if (L.pos === 'l') left += W + 10; else right -= W + 10; } }
    else { const rows: number[][] = [[]]; let x = 0; items.forEach((_, i) => { if (x + wide[i] > w - 2 * M && x > 0) { rows.push([]); x = 0; } rows[rows.length - 1].push(i); x += wide[i] + 10; }); const all = 19 + H * rows.length; let y = (L.pos === 't' ? top + 7 : bottom - H * rows.length - 5) + H / 2; for (const l of rows) { const W = l.reduce((a, i) => a + wide[i] + 10, -10); let X = L.align === 'min' ? left : L.align === 'max' ? right - W : (w - W) / 2; for (const i of l) { put(items[i], X, y); X += wide[i] + 10; } y += H; } if (!L.overlay) { if (L.pos === 't') top += all; else bottom -= all; } }
  }
  const group = (s: ChartSeries) => { const g = el('g', { class: 'lchart-series', role: 'group', 'aria-label': s.name, 'data-s': s.idx }); body.append(g); return g; }, fillAt = (s: ChartSeries, i: number, f: Fill) => s.points?.find(p => p.idx === i)?.fill ?? f, lineAt = (s: ChartSeries, i: number) => s.points?.find(p => p.idx === i)?.line ?? s.line, say = (i: number, t: string) => ({ role: 'img', 'aria-label': t, 'data-c': i }), num = (s: ChartSeries, v: number) => format(v, s.labels?.format ?? s.format);
  const labelOf = (s: ChartSeries, i: number, c: string, v: number) => { const l = s.labels; return !l || l.items?.some(q => q.idx === i && q.deleted) ? '' : [l.ser && s.name, l.cat && c, l.val && num(s, v)].filter(Boolean).join(l.sep); }, tag = (to: Element, i: number, t: string, x: number, y: number, b: TextBody | undefined, o: { a?: 'start' | 'middle' | 'end'; rot?: number } = {}) => { const g = el('g', { class: 'lchart-label', 'data-c': i, 'aria-hidden': 'true' }); text(g, t, x, y, b, o); to.append(g); };
  const area: R = { x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) };

  // ---------- Compartimentage ----------
  if (type === 'treemap') {
    const s = S[0], G = group(s), b = s.labels?.style, r = b && runOf(b), H = lh(sizeOf(r), r), mode = s.extra?.parents ?? 'none', all = tree.reduce((a, q) => a + q.value, 0) || 1, grey: Fill = { type: 'solid', color: 'A6A6A6FF' }; box(back, area, node.plotFill, node.plotLine);
    const tile = (q: Leaf, at: R, f: Fill, words: string) => { const e = el('rect', { x: at.x, y: at.y, width: at.w, height: at.h, ...say(q.idx, words) }); paint.fill(e, f, at.w, at.h); paint.line(e, lineAt(s, q.idx) ?? WHITE); G.append(e); };
    const walk = (list: Leaf[], at: R, deepness: number) => { squares(list, at).forEach((z, i) => { const q = list[i]; if (z.w < 0.5 || z.h < 0.5) return; const words = `${q.name} : ${num(s, q.value)} (${format(q.value / all, '0%')})`; if (q.kids.length) { let inside = z; if (deepness === 0 && mode === 'banner' && z.h > H + GAP) { const band = { ...z, h: H + GAP }; tile(q, band, q.own ? q.fill : grey, words); if (b) { const t = cut(q.name, z.w - 10, r); if (t) tag(G, q.idx, t, z.x + 5.5, z.y + band.h / 2 + 1, b, { a: 'start' }); } inside = { ...z, y: z.y + band.h, h: z.h - band.h }; } walk(q.kids, inside, deepness + 1); if (deepness === 0 && mode === 'overlapping' && b && z.h > H * 1.4) { const t = cut(q.name, z.w - 10, r); if (t) tag(G, q.idx, t, z.x + 5.5, z.y + H / 2 + 6, b, { a: 'start' }); } return; }
      tile(q, z, q.fill, words); const t = labelOf(s, q.idx, q.name, q.value); if (!t || !b || z.h < H + 1) return; const parts = widthOf(t, r) > z.w - 10 && t.includes(' ') && z.h > 2 * H + 4 ? t.split(/ (?=\S+$)/) : [t]; parts.forEach((p, j) => { const c = cut(p, z.w - 10, r); if (c) tag(G, q.idx, c, z.x + 5.5, z.y + z.h - H / 2 - 3 - H * (parts.length - 1 - j), b, { a: 'start' }); }); }); };
    walk(tree, area, 0); return svg;
  }
  // ---------- Rayons de soleil ----------
  if (type === 'sunburst') {
    const s = S[0], G = group(s), b = s.labels?.style, r = b && runOf(b), H = lh(sizeOf(r), r), high = (l: Leaf[]): number => (l.length ? 1 + Math.max(...l.map(q => high(q.kids))) : 0), rings = high(tree), Rm = Math.min(area.w, area.h) / 2, ring = Rm / (rings + 1), cx = area.x + area.w / 2, cy = area.y + area.h / 2, all = tree.reduce((a, q) => a + q.value, 0) || 1, P = (d: number, t: number) => `${n(cx + Math.sin(t) * d)} ${n(cy - Math.cos(t) * d)}`, late: (() => void)[] = []; box(back, area, node.plotFill, node.plotLine);
    const walk = (list: Leaf[], a: number, k: number) => { for (const q of [...list].sort((x, y) => y.value - x.value || y.idx - x.idx)) { const z = a + (q.value / all) * 2 * Math.PI; if (z - a > 1e-6) { const r0 = ring * k, r1 = ring * (k + 1), end = z - a > 2 * Math.PI - 1e-6 ? z - 1e-3 : z, big = z - a > Math.PI ? 1 : 0, e = el('path', { d: `M${P(r1, a)}A${n(r1)} ${n(r1)} 0 ${big} 1 ${P(r1, end)}L${P(r0, end)}A${n(r0)} ${n(r0)} 0 ${big} 0 ${P(r0, a)}Z`, ...say(q.idx, `${q.name} : ${num(s, q.value)} (${format(q.value / all, '0%')})`) }); paint.fill(e, q.fill, 2 * r1, 2 * r1); paint.line(e, lineAt(s, q.idx) ?? WHITE); G.append(e);
      const mid = (a + z) / 2, rows = b ? folded(labelOf(s, q.idx, q.name, q.value), ring, Math.floor(Math.min((z - a) * r0, 2 * Rm) / H), r) : []; if (rows.length) late.push(() => { const d = (r0 + r1) / 2, near = mid <= Math.PI, deg = (mid * 180) / Math.PI + (near ? -90 : 90), t = (deg * Math.PI) / 180; rows.forEach((words, j) => { const k = (j - (rows.length - 1) / 2) * H; tag(G, q.idx, words, cx + Math.sin(mid) * d - Math.sin(t) * k, cy - Math.cos(mid) * d + Math.cos(t) * k, b, { rot: deg }); }); }); walk(q.kids, a, k + 1); } a = z; } }; walk(tree, 0, 1); late.forEach(f => f()); return svg;
  }

  // ---------- Axes : catégories et valeurs ----------
  const axis = (id?: string) => node.axes.find(a => a.id === id), ca = axis(g0.catAxis), va = axis(g0.valAxis), second = node.groups[1], va2 = second && axis(second.valAxis), shown = (a?: ChartAxis): a is ChartAxis => !!a && !a.deleted && a.labels !== 'none', gap = (g0.gap ?? 50) / 100;
  // une boîte réunit toutes les valeurs d'une catégorie ; les autres types ont une valeur par catégorie
  const raw = S[0].cats ?? S[0].values.map((_, i) => String(i + 1)), names = type === 'box' ? [...new Set(S.flatMap(s => s.cats ?? s.values.map(() => '')))] : raw.map(c => binName(c, ca?.format)), N = Math.max(1, names.length);
  const titled = (a?: ChartAxis) => (a?.title && !a.deleted ? rich(back, a.title.text, 0, 0, area.h, true).h : 0);
  if (type === 'funnel') {
    const s = S[0], G = group(s), r = ca && runOf(ca.style), W = shown(ca) ? Math.min(area.w * 0.4, Math.max(...names.map(q => widthOf(q, r)))) : 0, th = titled(ca), x0 = left + (W ? W + GAP : 0) + (th ? th + GAP : 0), pw = Math.max(1, right - x0), cell = area.h / N, bar = cell / (1 + gap), big = Math.max(...s.values.map(v => Math.abs(v ?? 0))) || 1, b = s.labels?.style, lr = b && runOf(b); box(back, { x: x0, y: top, w: pw, h: area.h }, node.plotFill, node.plotLine);
    if (ca && !ca.deleted) line(back, `M${n(x0)} ${n(top)}v${n(area.h)}`, ca.line); if (ca?.title && th) { const g = el('g', { transform: `translate(${n(left + th / 2)} ${n(top + area.h / 2)}) rotate(-90)` }); rich(g, ca.title.text, 0, -th / 2, area.h); front.append(g); }
    names.forEach((q, i) => { const y = top + cell * (i + 0.5), v = s.values[i]; if (W) text(front, cut(q, W + 1, r) || q, x0 - GAP, y, r, { a: 'end' }); if (!v) return; const bw = (Math.abs(v) / big) * pw, e = el('rect', { x: x0 + (pw - bw) / 2, y: y - bar / 2, width: bw, height: bar, ...say(i, `${q} : ${num(s, v)}`) }), l = lineAt(s, i); paint.fill(e, fillAt(s, i, s.fill), bw, bar); if (stroked(l)) paint.line(e, l); G.append(e); const t = labelOf(s, i, q, v); if (t && widthOf(t, lr) <= bw - 2 && lh(sizeOf(lr), lr) <= bar + 1) tag(G, i, t, x0 + pw / 2, y, b); }); return svg;
  }

  // valeurs à montrer
  const run: { a: number; z: number; kind: number }[] = []; let sum = 0; if (type === 'waterfall') S[0].values.forEach((v, i) => { const q = v ?? 0; if (S[0].extra?.totals?.includes(i)) { sum = q; run.push({ a: 0, z: q, kind: 2 }); } else { run.push({ a: sum, z: sum + q, kind: q < 0 ? 1 : 0 }); sum += q; } });
  const boxes = type === 'box' ? S.map(s => names.map(c => { const v = s.values.filter((x, i): x is number => x !== null && (s.cats?.[i] ?? '') === c); return v.length ? boxOf(v, !!s.extra?.inclusive) : null; })) : [];
  const seenV = type === 'waterfall' ? run.flatMap(q => [q.a, q.z]) : type === 'box' ? boxes.flat().filter((q): q is Box5 => !!q).flatMap(q => [q.lo, q.hi, ...q.out]) : S.flatMap(s => s.values).filter((v): v is number => v !== null), vr = va && runOf(va.style), VH = lh(sizeOf(vr), vr), sc = scaleFor(Math.min(...seenV), Math.max(...seenV), va ?? {}, type !== 'box'), sc2 = va2 && { min: va2.min ?? 0, max: va2.max ?? 1, major: va2.major ?? 0.1 };
  const marks = (a: ChartAxis, q: typeof sc) => ticks(q).map(v => ({ v, t: format(v, a.format ?? (a === va2 ? '0%' : S[0].format)) })), wideOf = (a: ChartAxis, q: typeof sc) => Math.max(...marks(a, q).map(m => widthOf(m.t, runOf(a.style)))), vt = titled(va), vt2 = titled(va2), ct = titled(ca), cr = ca && runOf(ca.style), CH = lh(sizeOf(cr), cr);
  const room = (c: number) => Math.min(2 * c - 4, Math.max(c * 1.15, w * 0.16));
  let x0 = left + (vt ? vt + GAP : 0) + (shown(va) ? wideOf(va, sc) + GAP : 0), x1 = right - (vt2 ? vt2 + GAP : 0) - (shown(va2) ? wideOf(va2, sc2!) + GAP : 0); if (shown(va)) top += VH / 2 - 2; if (node.title === undefined && !L && !shown(va)) top += 2;
  // noms trop larges pour leur colonne : ils passent sur deux rangs, et ce qui dépasse encore est coupé
  let two = false, y1 = bottom - (ct ? ct + GAP : 0); if (shown(ca)) { const W = names.map(q => widthOf(q, cr)); two = N > 1 && Math.max(...W) > (x1 - x0) / N - 4; y1 -= CH * (two ? 2 : 1) + GAP; if (two) { const cell = (x1 - x0) / N, over = Math.min(W[N - 1], room(cell)) / 2 - cell / 2; if (!va2 && over > 0) x1 -= over; } }
  const p: R = { x: x0, y: top, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - top) }, cell = p.w / N, Y = (v: number) => p.y + p.h * (1 - place(sc, v)), X = (i: number) => p.x + cell * (i + 0.5), steps = p.h * (sc.major / (sc.max - sc.min)); box(back, p, node.plotFill, node.plotLine);
  if (va?.minorGrid) for (const v of ticks({ ...sc, major: va.minor ?? sc.major / 5 })) line(back, `M${n(p.x)} ${n(Y(v))}h${n(p.w)}`, va.minorGrid); if (va?.grid) for (const v of ticks(sc)) line(back, `M${n(p.x)} ${n(Y(v))}h${n(p.w)}`, va.grid); if (ca?.grid) for (let i = 0; i <= N; i++) line(back, `M${n(p.x + i * cell)} ${n(p.y)}v${n(p.h)}`, ca.grid);
  if (va && !va.deleted) line(back, `M${n(p.x)} ${n(p.y)}v${n(p.h)}`, va.line); if (va2 && !va2.deleted) line(back, `M${n(p.x + p.w)} ${n(p.y)}v${n(p.h)}`, va2.line); if (ca && !ca.deleted) line(front, `M${n(p.x)} ${n(p.y + p.h)}h${n(p.w)}`, ca.line);
  // comme dans l'hôte, des nombres qui se toucheraient ne sont pas écrits du tout
  if (shown(va) && steps >= VH) for (const m of marks(va, sc)) text(front, m.t, p.x - GAP, Y(m.v), vr, { a: 'end' }); if (shown(va2)) { const st = p.h * (sc2!.major / (sc2!.max - sc2!.min)); if (st >= VH) for (const m of marks(va2, sc2!)) text(front, m.t, p.x + p.w + GAP, p.y + p.h * (1 - place(sc2!, m.v)), runOf(va2.style), { a: 'start' }); }
  if (shown(ca)) names.forEach((q, i) => { const max = two ? Math.min(room(cell), 2 * Math.min(X(i), w - X(i)) - 2) : cell + 4, t = cut(q, max, cr); if (t) text(front, t, X(i), p.y + p.h + GAP + CH / 2 + 2 + (two && i % 2 === 0 ? CH : 0), cr); });
  if (ct) rich(front, ca!.title!.text, p.x + p.w / 2, bottom - ct, p.w); for (const [a, k, x] of [[va, vt, left], [va2, vt2, right - vt2]] as const) if (k && a) { const g = el('g', { transform: `translate(${n(x + k / 2)} ${n(p.y + p.h / 2)}) rotate(-90)` }); rich(g, a.title!.text, 0, -k / 2, p.h); front.append(g); }
  /** Étiquette au-dessus ou au-dessous d'une colonne, sans sortir du tracé. */
  const over = (G: Element, s: ChartSeries, i: number, name: string, v: number, a: number, z: number) => { const t = labelOf(s, i, name, v); if (!t) return; const r = runOf(s.labels!.style), H = lh(sizeOf(r), r), hi = Math.min(Y(a), Y(z)), lo = Math.max(Y(a), Y(z)), pos = s.labels!.pos ?? 'outEnd', y = pos === 'ctr' ? (hi + lo) / 2 : pos === 'inEnd' ? (v < 0 ? lo - H / 2 - 2 : hi + H / 2 + 2) : pos === 'inBase' ? (v < 0 ? hi + H / 2 + 2 : lo - H / 2 - 2) : v < 0 ? lo + H / 2 + 2 : hi - H / 2 + 2; tag(G, i, t, X(i), Math.min(p.y + p.h - H / 2, Math.max(p.y + H / 2, y)), s.labels!.style); };

  if (type === 'box') {
    const k = S.length, wide = cell / (1 + gap), one = wide / k; S.forEach((s, j) => { const G = group(s), dark = deep(s.fill), l: Line = s.line ?? ({ w: 9525, fill: dark } as Line), mids: string[] = [];
      boxes[j].forEach((q, i) => { if (!q) return; const x = X(i) - wide / 2 + one * (j + 0.5), hw = Math.max(1, one / 2 - 1), c = Math.min(4.5, hw), f = fillAt(s, i, s.fill), say5 = fr ? `${s.name}, ${names[i]} : médiane ${num(s, q.med)}, quartiles ${num(s, q.q1)} et ${num(s, q.q3)}, de ${num(s, q.lo)} à ${num(s, q.hi)}` : `${s.name}, ${names[i]}: median ${num(s, q.med)}, quartiles ${num(s, q.q1)} and ${num(s, q.q3)}, from ${num(s, q.lo)} to ${num(s, q.hi)}`, g = el('g', say(i, say5));
        line(g, `M${n(x)} ${n(Y(q.hi))}V${n(Y(q.q3))}M${n(x)} ${n(Y(q.q1))}V${n(Y(q.lo))}M${n(x - c)} ${n(Y(q.hi))}h${n(2 * c)}M${n(x - c)} ${n(Y(q.lo))}h${n(2 * c)}`, l); const e = el('rect', { x: x - hw, y: Y(q.q3), width: 2 * hw, height: Math.max(0.5, Y(q.q1) - Y(q.q3)) }); paint.fill(e, f, 2 * hw, 20); paint.line(e, l); g.append(e); line(g, `M${n(x - hw)} ${n(Y(q.med))}h${n(2 * hw)}`, l); if (s.extra?.meanMark) line(g, `M${n(x - 4.5)} ${n(Y(q.mean) - 4.5)}l9 9m0 -9l-9 9`, l);
        for (const v of [...(s.extra?.outliers ? q.out : []), ...(s.extra?.inner ? q.inner : [])]) { const o = el('circle', { cx: x, cy: Y(v), r: 2.5 }); paint.fill(o, f, 5, 5); paint.line(o, l); g.append(o); } mids.push(`${n(x)} ${n(Y(q.mean))}`); G.append(g); });
      if (s.extra?.meanLine && mids.length > 1) { const e = line(G, 'M' + mids.join('L'), l); e?.setAttribute('class', 'lchart-line'); } }); return svg;
  }
  const s = S[0], G = group(s), bar = cell / (1 + gap), hw = gap < 0.01 && !stroked(s.line) ? bar / 2 - 0.5 : bar / 2;
  names.forEach((q, i) => { const v = s.values[i]; if (v === null || v === undefined) return; const a = type === 'waterfall' ? run[i].a : Math.min(sc.max, Math.max(sc.min, 0)), z = type === 'waterfall' ? run[i].z : v, y = Math.min(Y(a), Y(z)), f = fillAt(s, i, type === 'waterfall' ? F[run[i].kind] ?? s.fill : s.fill), bh = Math.abs(Y(a) - Y(z)), l = lineAt(s, i);
    if (type === 'waterfall' && !s.extra?.noConnectors && i < N - 1) line(back, `M${n(X(i) + bar / 2)} ${n(Y(z))}H${n(X(i + 1) - bar / 2)}`, va?.grid ?? ca?.line);
    const e = el('rect', { x: X(i) - hw, y, width: 2 * hw, height: bh, ...say(i, `${q} : ${num(s, v)}`) }); paint.fill(e, f, 2 * hw, bh); if (stroked(l)) paint.line(e, l); G.append(e); });
  names.forEach((q, i) => { const v = s.values[i]; if (v !== null && v !== undefined) over(G, s, i, q, v, type === 'waterfall' ? run[i].a : 0, type === 'waterfall' ? run[i].z : v); });
  if (second && sc2) for (const q of second.series) { const g = group(q), at = q.values.map((v, i) => [X(i), p.y + p.h * (1 - place(sc2, v ?? 0))]), e = seen(q.line?.fill) ? line(g, 'M' + at.map(z => `${n(z[0])} ${n(z[1])}`).join('L'), q.line) : undefined; e?.setAttribute('class', 'lchart-line'); at.forEach((z, i) => g.append(el('circle', { cx: z[0], cy: z[1], r: 4, fill: 'transparent', ...say(i, `${q.name}, ${names[i]} : ${format(q.values[i] ?? 0, '0%')}`) }))); }
  return svg;
}
