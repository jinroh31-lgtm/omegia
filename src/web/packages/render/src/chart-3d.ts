// Graphiques en volume (F-007) : barres, cylindres, cônes, pyramides, courbes, aires et secteurs, dessinés face par face.
// Proportions, projection et ombrages mesurés sur les images de l'hôte (57 graphiques d'essai) ; rien n'est une image.
import type { ChartAxis, ChartGroup, ChartLabels, ChartNode, ChartSeries, Fill, Line, Run, TextBody } from '@loriot/model-types';
import { el, lh, n, PT, runOf, seen, sizeOf, stroked, widthOf, type Paint, type R } from './chart';
import { place, ticks, type Scale } from './chart-scale';

type P3 = [number, number, number]; type P2 = [number, number];
type Pen = { text(to: Element, t: string, x: number, y: number, b: TextBody | Run | undefined, o?: { a?: 'start' | 'middle' | 'end'; rot?: number }): Element; rich(to: Element, b: TextBody, cx: number, top: number, max: number, dry?: boolean): { h: number; w: number } };
type LabelInfo = { t: string; l: ChartLabels; pos?: string; own?: TextBody; dx: number; dy: number };
export interface Kit extends Pen {
  node: ChartNode; area: R; back: Element; body: Element; front: Element; paint: Paint; names: string[];
  scale(len: number, horizontal: boolean): Scale; format(a: ChartAxis, v: number): string;
  say(s: ChartSeries, i: number, c: string, v: number | null): Record<string, string | number>;
  fillAt(s: ChartSeries, i: number): Fill; lineAt(s: ChartSeries, i: number): Line | undefined;
  labelOf(s: ChartSeries, i: number, c: string, v: number, part?: number): LabelInfo | null;
  putLabel(g: Element, k: LabelInfo, x: number, y: number, a: 'start' | 'middle' | 'end', i: number): void;
}
const rad = (d: number) => (d * Math.PI) / 180, clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// ---------- Couleurs des faces ----------
const FRONT = 1, TOP = 0.76, RIGHT = 0.63, DARK = 0.39;
/** Éclairage d'une face d'aire ou de ruban, d'après son orientation (droite, haut). */
const lit = (nx: number, ny: number) => 0.39 + 0.24 * Math.max(0, nx) + 0.37 * Math.max(0, ny) - 0.24 * Math.max(0, -nx);
/** Couleur unie qui représente un remplissage (dégradé ou motif : moyenne de ses couleurs). */
function flat(f: Fill): string | null {
  const q = f as unknown as { type: string; color?: string; stops?: { color: string }[]; fg?: string; bg?: string; fore?: string; back?: string }; if (q.type === 'none') return null; if (q.color) return q.color;
  const l = q.stops?.map(s => s.color) ?? [q.fg ?? q.fore, q.bg ?? q.back].filter((c): c is string => !!c); if (!l.length) return '808080FF';
  return [0, 2, 4, 6].map(i => Math.round(l.reduce((a, c) => a + parseInt((c + 'FFFFFFFF').slice(i, i + 2), 16), 0) / l.length).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const shade = (c: string, k: number) => [0, 2, 4].map(i => clamp(Math.round(parseInt(c.slice(i, i + 2), 16) * k), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase() + (c.slice(6, 8) || 'FF');

/** Une face : son remplissage, puis un liseré de même couleur qui ferme la jointure avec la voisine. */
function face(to: Element, pts: P2[], k: Kit, f: Fill, shadeBy: number, line?: Line, attrs: Record<string, string | number> = {}) {
  const e = el('path', { d: 'M' + pts.map(q => `${n(q[0])} ${n(q[1])}`).join('L') + 'Z', ...attrs }), c = flat(f), seam = attrs['data-seam'] === undefined; e.removeAttribute('data-seam'); if (c === null && !stroked(line)) { e.setAttribute('fill', 'transparent'); to.append(e); return e; }
  if (c === null) e.setAttribute('fill', 'none');
  else if (shadeBy === 1 && f.type !== 'solid') { const X = pts.map(q => q[0]), Y = pts.map(q => q[1]); k.paint.fill(e, f, Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y)); }
  else { const z = k.paint.color(shade(c, shadeBy)); e.setAttribute('fill', z); if (seam && !stroked(line) && c.slice(6, 8).toUpperCase() !== '00' && /^(FF)?$/i.test(c.slice(6, 8))) { e.setAttribute('stroke', z); e.setAttribute('stroke-width', '0.4'); } }
  if (stroked(line)) k.paint.line(e, line); e.setAttribute('stroke-linejoin', 'round'); to.append(e); return e;
}

// ---------- Projection ----------
interface Cam { at(p: P3): P2; /** place de l'œil dans le repère de la boîte (à l'infini : direction × 1e6) */ eye: P3 }
/** Boîte de 1 × H × D (largeur, hauteur, profondeur), ajustée au cadre. */
function camera(v: NonNullable<ChartNode['view3d']>, H: number, D: number, r: R, extra?: P3[]): Cam {
  const a = rad(v.rotX), b = rad(v.rotY), box: P3[] = extra ?? [0, 1].flatMap(x => [0, H].flatMap(y => [0, D].map(z => [x, y, z] as P3)));
  let raw: (p: P3) => P2, eye: P3, my = 2.25 * PT, mx = my;
  if (v.rightAngle) { const sx = Math.sin(b), sy = Math.sin(a); raw = p => [p[0] + p[2] * sx, -(p[1] + p[2] * sy)]; eye = [sx * 1e6, sy * 1e6, -1e6]; }
  else {
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), turn = (p: P3): P3 => { const x = p[0] - 0.5, y = p[1] - H / 2, z = p[2] - D / 2, X = x * cb + z * sb, Z = -x * sb + z * cb; return [X, y * ca + Z * sa, -y * sa + Z * ca]; }, S = Math.sin(rad(clamp(v.perspective ?? 30, 0, 150)) / 2), asp = r.w / r.h;
    const T = box.map(turn), near = Math.max(...T.map(p => -p[2])); let d = 1e6;
    if (S > 0.01) { let lo = near * 1.02 + 1e-3, hi = 60; for (let i = 0; i < 50; i++) { d = (lo + hi) / 2; const X = T.map(p => p[0] / (d + p[2])), Y = T.map(p => p[1] / (d + p[2])), w = (Math.max(...X) - Math.min(...X)) / 2, h = ((Math.max(...Y) - Math.min(...Y)) / 2) * asp; if (Math.max(w, h) > 0.95 * S) lo = d; else hi = d; } if (!extra) { mx = 5 * PT; my = 1 * PT; } }
    raw = p => { const q = turn(p), f = d / (d + q[2]); return [q[0] * f, -q[1] * f]; };
    // l'œil est en (0, 0, −d) dans le repère tourné : rotation inverse
    const Y0 = d * sa, Z0 = -d * ca; eye = [-Z0 * sb + 0.5, Y0 + H / 2, Z0 * cb + D / 2];
  }
  const Q = box.map(raw), x0 = Math.min(...Q.map(q => q[0])), x1 = Math.max(...Q.map(q => q[0])), y0 = Math.min(...Q.map(q => q[1])), y1 = Math.max(...Q.map(q => q[1])), k = Math.min(Math.max(1, r.w - 2 * mx) / (x1 - x0 || 1), Math.max(1, r.h - 2 * my) / (y1 - y0 || 1)), cx = r.x + r.w / 2 - (k * (x0 + x1)) / 2, cy = r.y + r.h / 2 - (k * (y0 + y1)) / 2;
  return { at: p => { const q = raw(p); return [cx + k * q[0], cy + k * q[1]]; }, eye };
}

// ---------- Solides ----------
/** Solide posé le long d'un axe : section carrée ou ronde, éventuellement effilée. `up` = axe des valeurs (0 : x, 1 : y). */
function solid(to: Element, k: Kit, cam: Cam, up: 0 | 1, shape: string, across: [number, number], along: [number, number], z: [number, number], taper: [number, number], f: Fill, line: Line | undefined) {
  const flip = along[1] < along[0], [v0, v1] = flip ? [along[1], along[0]] : along, [t0, t1] = flip ? [taper[1], taper[0]] : taper, mid = (across[0] + across[1]) / 2, zm = (z[0] + z[1]) / 2, ha = (across[1] - across[0]) / 2, hz = (z[1] - z[0]) / 2;
  const P = (a: number, v: number, w: number): P3 => (up === 1 ? [a, v, w] : [v, a, w]), E = cam.eye, eA = up === 1 ? E[0] : E[1], eV = up === 1 ? E[1] : E[0], cap = (v: number, t: number, s: number) => t > 0.001 && (round ? face(to, ring.map(q => cam.at(P(mid + q[0] * ha * t, v, zm + q[1] * hz * t))), k, f, s, line) : face(to, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(q => cam.at(P(mid + q[0] * ha * t, v, zm + q[1] * hz * t))), k, f, s, line));
  const round = shape === 'cylinder' || /^cone/.test(shape), N = 40, ring = Array.from({ length: N }, (_, i): P2 => [Math.sin((i / N) * 2 * Math.PI), -Math.cos((i / N) * 2 * Math.PI)]);
  if (eV < v0) cap(v0, t0, DARK); const sideFace = (a0: P2, a1: P2, s: number, l?: Line) => face(to, [P(mid + a0[0] * ha * t0, v0, zm + a0[1] * hz * t0), P(mid + a1[0] * ha * t0, v0, zm + a1[1] * hz * t0), P(mid + a1[0] * ha * t1, v1, zm + a1[1] * hz * t1), P(mid + a0[0] * ha * t1, v1, zm + a0[1] * hz * t1)].map(cam.at), k, f, s, l);
  if (round) {
    const g0 = Math.atan2(eA - mid, zm - E[2]), cone = Math.abs(t0 - t1) > 0.001, edge = (m: number, t: number, v: number) => cam.at(P(mid + Math.sin(m) * ha * t, v, zm - Math.cos(m) * hz * t)), K = 26, half = rad(97), w = (2 * half) / K;
    curved(to, k, f, K, i => { const m = g0 - half + i * w; return [edge(m, t0, v0), edge(m, t1, v1)]; }, i => { const c = Math.max(0, Math.cos(-half + (i + 0.5) * w)); return cone ? 0.55 + 0.67 * c : 0.5 + 0.57 * c; });
  } else {
    const slant = (ha * (t0 - t1)) / Math.max(1e-9, v1 - v0), s0 = Math.abs(t0 - t1) > 0.001 ? 1.06 : FRONT;
    const seenA = (sg: number) => (eA - (mid + sg * ha * t0)) * sg + slant * (eV - v0) > 0, hi = up === 1 ? RIGHT : TOP, lo = DARK;
    if (seenA(-1)) sideFace([-1, 1], [-1, -1], lo, line); if (seenA(1)) sideFace([1, -1], [1, 1], hi, line);
    if (E[2] < z[0]) sideFace([-1, -1], [1, -1], s0, line); else if (E[2] > z[1]) sideFace([1, 1], [-1, 1], FRONT, line);
  }
  if (eV > v1) cap(v1, t1, up === 1 ? TOP : RIGHT);
}
/** Surface courbe : bandes voisines qui se recouvrent, pour qu'aucune jointure ne se voie. */
function curved(to: Element, k: Kit, f: Fill, count: number, edge: (i: number) => [P2, P2], tone: (i: number) => number) {
  for (let i = 0; i < count; i++) { const E = [i, i + 1, i + 2].filter(q => q <= count).map(edge); face(to, [...E.map(q => q[0]), ...E.reverse().map(q => q[1])], k, f, tone(i), undefined, { 'data-seam': 0 }); }
}
/** Ordre de dessin de cellules alignées : de la plus cachée à la plus proche de l'œil. */
const order = <T>(l: T[], mid: (t: T) => number, eye: number) => [...l].sort((a, b) => Math.abs(mid(b) - eye) - Math.abs(mid(a) - eye));

export function drawVolume(k: Kit, groups: ChartGroup[], cat: ChartAxis | undefined, val: ChartAxis | undefined): void {
  const { node, area, back, body, front, paint, names } = k, view = node.view3d!, g = groups[0], hz = !!g.horizontal, up: 0 | 1 = hz ? 0 : 1, ser = node.axes.find(a => a.kind === 'ser'), N = names.length, all = groups.flatMap(q => q.series.map(s => ({ s, g: q }))), kind = g.type, deep = kind !== 'bar' ? !/tacked/.test(g.grouping ?? '') : g.grouping === 'standard', stacked = /tacked/.test(g.grouping ?? ''), rows = deep ? all.length : 1, between = kind === 'bar' || val?.between !== false, cells = between ? N : Math.max(1, N - 1);
  const shown = (a?: ChartAxis): a is ChartAxis => !!a && !a.deleted && a.labels !== 'none', catRun = cat && runOf(cat.style), valRun = val && runOf(val.style), serRun = ser && runOf(ser.style), across = kind === 'bar' && !deep && !stacked ? all.length : 1, gw = kind === 'bar' ? (g.gap ?? 150) / 100 : 1.5, gd = (view.gapDepth ?? 150) / 100;
  /** Noms trop longs pour leur case : inclinés, comme dans l'hôte. */
  const slant = (cell: number) => { const w = (t: string) => widthOf(t, catRun), wide = Math.max(...names.map(w)), word = Math.max(...names.flatMap(q => q.split(' ')).map(w)), rot = cat?.style.bodyPr.rot; if (rot !== undefined && Math.abs(rot) <= 5400000) return rot / 60000; return wide > cell && (word > cell || !names.some(q => q.includes(' '))) ? (cell < lh(sizeOf(catRun), catRun) * 1.1 ? -90 : -45) : 0; };
  // cadre du tracé, une fois retirée la place des nombres et des noms
  const inside = (len: number): { p: R; sc: Scale } => {
    const sc = k.scale(len, hz), pad = { l: 0, r: 0, t: 0, b: 0 }, L = hz ? cat : val, B = hz ? val : cat, lr = hz ? catRun : valRun, br = hz ? valRun : catRun, title = (a?: ChartAxis) => (a?.title && !a.deleted ? k.rich(back, a.title.text, 0, 0, 1e4, true).h + 7.5 * PT : 0);
    pad.l += title(L); pad.b += title(B); if (shown(L)) { const t = hz ? names : ticks(sc).map(v => k.format(val!, v)); pad.l += Math.min(area.w * 0.4, Math.max(...t.map(q => widthOf(q, lr)))) + sizeOf(lr) * 0.5; pad.t = Math.max(0.1, 0.61 * sizeOf(lr) - 6 * PT); }
    if (shown(B)) { const s = sizeOf(br), cell = (area.w - pad.l) / Math.max(1, N), tilt = hz ? 0 : slant(cell), lines = hz ? 1 : Math.max(...names.map(q => wrap(q, cell, br).length)); pad.b += tilt ? Math.min(area.h * 0.45, Math.abs(Math.sin(rad(tilt))) * Math.max(...names.map(q => widthOf(q, br))) + Math.abs(Math.cos(rad(tilt))) * lh(s, br)) + s * 0.4 : lh(s, br) * Math.min(3, lines) + s * 0.22; } if (shown(ser) && deep) pad.r += Math.max(...all.map(q => widthOf(q.s.name, serRun))) + sizeOf(serRun) * 0.25;
    if (!between && !hz && shown(cat)) pad.r = Math.max(pad.r, widthOf(names[N - 1], catRun) / 2);
    const plot = node.plot ? { x: node.plot.x / 9525, y: node.plot.y / 9525, w: node.plot.cx / 9525, h: node.plot.cy / 9525 } : null; return { p: plot ?? { x: area.x + pad.l, y: area.y + pad.t, w: Math.max(10, area.w - pad.l - pad.r), h: Math.max(10, area.h - pad.t - pad.b) }, sc };
  };
  const shapeOf = (p: R) => { // largeur 1 ; hauteur et profondeur en proportion
    const ratio = view.height ? view.height / 100 : (p.h / p.w) * (deep ? Math.floor((cells + rows) / 2) / N : kind === 'bar' ? 1 : between ? 1 : (N - 1) / N), H = Math.max(0.02, ratio), cell = (hz ? H : 1) / N, b = cell / (across + gw); return { H, b, D: Math.max(0.005, b * (1 + gd) * rows * ((view.depth ?? 100) / 100)), kz: (view.depth ?? 100) / 100 };
  };
  let { p, sc } = inside(area.h), G = shapeOf(p), cam = camera(view, G.H, G.D, p); for (let i = 0; i < 2; i++) { const a = cam.at([0, 0, 0]), b = cam.at(hz ? [1, 0, 0] : [0, G.H, 0]); ({ p, sc } = inside(Math.hypot(a[0] - b[0], a[1] - b[1]))); G = shapeOf(p); cam = camera(view, G.H, G.D, p); }
  const { H, D, b, kz } = G, len = hz ? 1 : H, wide = hz ? H : 1, V = (v: number) => { const q = clamp(place(sc, v), 0, 1) * len; return val?.reverse ? len - q : q; }, step = wide / cells, C = (i: number) => { const q = (between ? i + 0.5 : i) * step; return cat?.reverse ? wide - q : q; }, zero = clamp(0, sc.min, sc.max), z0 = (r: number) => (r * (1 + gd) + gd / 2) * b * kz, zb = b * kz;
  const eyeR = cam.eye[0] >= 0.5 - 1e-6, wallX = eyeR ? 0 : 1, far = cam.eye[2] < D / 2 ? D : 0, near = D - far, path = (to: Element, q: P3[], l: Line, closed = false) => { const e = el('path', { d: 'M' + q.map(x => cam.at(x).map(n).join(' ')).join('L') + (closed ? 'Z' : ''), fill: 'none', 'stroke-linejoin': 'round' }); paint.line(e, l); to.append(e); };

  // murs, sol et quadrillages
  const wall = (q: P3[], f?: Fill, l?: Line) => { if (!seen(f) && !stroked(l)) return; const pts = q.map(cam.at), e = el('path', { d: 'M' + pts.map(x => `${n(x[0])} ${n(x[1])}`).join('L') + 'Z' }); if (seen(f)) { const X = pts.map(x => x[0]), Y = pts.map(x => x[1]); paint.fill(e, f!, Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y)); } else e.setAttribute('fill', 'none'); if (stroked(l)) paint.line(e, l); back.append(e); };
  wall([[0, 0, far], [1, 0, far], [1, H, far], [0, H, far]], view.backFill, view.backLine); wall([[wallX, 0, 0], [wallX, 0, D], [wallX, H, D], [wallX, H, 0]], view.sideFill, view.sideLine); wall([[0, 0, 0], [1, 0, 0], [1, 0, D], [0, 0, D]], view.floorFill, view.floorLine);
  const gridV = (v: number): P3[] => (hz ? [[V(v), 0, near], [V(v), 0, far], [V(v), H, far]] : [[wallX, V(v), near], [wallX, V(v), far], [1 - wallX, V(v), far]]), gridC = (q: number): P3[] => (hz ? [[wallX, q, near], [wallX, q, far], [1 - wallX, q, far]] : [[q, 0, near], [q, 0, far], [q, H, far]]), marks = Array.from({ length: between ? N + 1 : N }, (_, i) => i * step);
  if (val && stroked(val.minorGrid)) for (const v of ticks({ ...sc, major: val.minor ?? sc.major / 5 })) path(back, gridV(v), val.minorGrid); if (val && stroked(val.grid)) for (const v of ticks(sc)) path(back, gridV(v), val.grid); if (cat && stroked(cat.grid)) for (const q of marks) path(back, gridC(q), cat.grid);

  // axes : traits, graduations, nombres et noms
  const axes = el('g', { class: 'lchart-axes', 'data-part': 'axes' }); back.append(axes); const T4 = 4 * PT, left = (() => { const c = cam.at([0.5, H / 2, D / 2])[0], a = cam.at([0, 0, 0]), z = cam.at([0, 0, D]); return Math.abs(z[0] - c) > Math.abs(a[0] - c) + 0.5 ? D : 0; })(), sd = cam.at([0, 0, left])[0] <= cam.at([0.5, 0, D / 2])[0] ? -1 : 1;
  const upright = (a: ChartAxis | undefined, at: (q: number) => P3, qs: number[], txt: { t: string; q: number }[], r?: Run) => { if (!a || a.deleted) return; if (stroked(a.line)) { path(axes, [at(0), at(H)], a.line); if (a.tick !== 'none') for (const q of qs) { const [x, y] = cam.at(at(q)), i = a.tick === 'in' ? 0 : sd * T4, o = a.tick === 'out' ? 0 : -sd * T4, e = el('path', { d: `M${n(x + i)} ${n(y)}H${n(x + o)}`, fill: 'none' }); paint.line(e, a.line); axes.append(e); } } if (shown(a)) for (const t of txt) { const [x, y] = cam.at(at(t.q)); k.text(front, t.t, x + sd * sizeOf(r) * 0.93, y, r, { a: sd < 0 ? 'end' : 'start' }); } if (a.title) { const d = k.rich(front, a.title.text, 0, 0, p.h, true), g = el('g'); front.append(g); k.rich(g, a.title.text, 0, -d.h / 2, p.h); g.setAttribute('transform', `translate(${n(sd < 0 ? area.x + d.h / 2 : area.x + area.w - d.h / 2)} ${n(p.y + p.h / 2)}) rotate(-90)`); } };
  const lying = (a: ChartAxis | undefined, qs: number[], txt: { t: string; q: number }[], r: Run | undefined, room: number) => { if (!a || a.deleted) return; const s = sizeOf(r); if (stroked(a.line)) { path(axes, [[0, 0, near], [1, 0, near]], a.line); if (a.tick !== 'none') for (const q of qs) { const [x, y] = cam.at([q, 0, near]), e = el('path', { d: `M${n(x)} ${n(y - (a.tick === 'out' ? 0 : T4))}V${n(y + (a.tick === 'in' ? 0 : T4))}`, fill: 'none' }); paint.line(e, a.line); axes.append(e); } } if (shown(a)) { let skip = Math.max(1, a.skip ?? 1); const tilt = room ? slant(room) : 0; if (tilt) while (!a.skip && skip < N && room * skip < lh(s, r) * 0.95) skip++; if (!a.skip && room && !tilt) while (skip < N && Math.max(...txt.map(t => Math.min(widthOf(t.t, r), ...t.t.split(' ').map(w => widthOf(w, r))))) > room * skip * 1.05) skip++; txt.forEach((t, i) => { if (i % skip) return; const [x, y] = cam.at([t.q, 0, near]); if (tilt) { k.text(front, t.t, x + (tilt < 0 ? 2 : -2), y + s * 0.75, r, { a: tilt < 0 ? 'end' : 'start', rot: tilt }); return; } (room ? wrap(t.t, room * skip, r) : [t.t]).forEach((w, j) => k.text(front, w, x, y + s * 1.24 + lh(s, r) * j, r)); }); } if (a.title) { const d = k.rich(front, a.title.text, 0, 0, p.w, true); k.rich(front, a.title.text, p.x + p.w / 2, area.y + area.h - d.h, p.w); } };
  const nums = val ? ticks(sc).map(v => ({ t: k.format(val, v), q: V(v) })) : [], noms = names.map((t, i) => ({ t, q: C(i) })), px = (q: number) => cam.at([q, 0, 0])[0];
  if (hz) { upright(cat, q => [0, q, left], marks, noms, catRun); lying(val, nums.map(q => q.q), nums, valRun, 0); } else { upright(val, q => [0, q, left], nums.map(q => q.q), nums, valRun); lying(cat, marks, noms, catRun, Math.abs(px(1) - px(0)) / cells); }
  if (ser && !ser.deleted && deep) { const x = eyeR ? 1 : 0, dir = eyeR ? 1 : -1, r = serRun; if (stroked(ser.line)) { path(axes, [[x, 0, 0], [x, 0, D]], ser.line); if (ser.tick !== 'none') for (let i = 0; i <= rows; i++) { const q = cam.at([x, 0, (D * i) / rows]), e = el('path', { d: `M${n(q[0])} ${n(q[1])}h${n(dir * T4)}`, fill: 'none' }); paint.line(e, ser.line); axes.append(e); } } if (shown(ser)) all.forEach((q, i) => { const a = cam.at([x, 0, (D * (i + 0.5)) / rows]); k.text(front, q.s.name, a[0] + dir * sizeOf(r) * 0.8, a[1], r, { a: dir > 0 ? 'start' : 'end' }); }); }

  // volumes
  const sum = (i: number) => all.reduce((a, q) => a + Math.abs(q.s.values[i] ?? 0), 0) || 1, pct = g.grouping === 'percentStacked', value = (s: ChartSeries, i: number) => (s.values[i] ?? 0) / (pct ? sum(i) : 1), late: (() => void)[] = [], make = (s: ChartSeries, i?: number) => { const G = el('g', { class: 'lchart-series', role: i === undefined ? 'group' : undefined, 'aria-label': i === undefined ? s.name : undefined, 'data-s': s.idx }); body.append(G); if (i === undefined) return G; const e = el('g', k.say(s, i, names[i], s.values[i])); G.append(e); return e; };
  const note = (s: ChartSeries, i: number, at: P3, dy: number) => { const q = s.values[i] == null ? null : k.labelOf(s, i, names[i], s.values[i]!); if (q) late.push(() => { const [x, y] = cam.at(at), G = make(s); G.removeAttribute('role'); G.removeAttribute('aria-label'); k.putLabel(G, q, x, y + dy * sizeOf(runOf(q.l.style)), 'middle', i); }); };
  if (kind === 'bar') {
    interface Bar { s: ChartSeries; i: number; a: number; r: number; v0: number; v1: number; t: [number, number]; shape: string }
    const bars: Bar[] = [], big = Math.max(...all.flatMap((q, j) => q.s.values.map((_, i) => (stacked ? all.slice(0, j + 1).reduce((a, z) => a + Math.max(0, value(z.s, i)), 0) : Math.abs(value(q.s, i))))), 1e-9);
    for (let i = 0; i < N; i++) { let hi = 0, lo = 0; const tot = { p: all.reduce((a, q) => a + Math.max(0, value(q.s, i)), 0), n: all.reduce((a, q) => a + Math.min(0, value(q.s, i)), 0) }; all.forEach((q, j) => { const v = value(q.s, i); if (q.s.values[i] == null || v === 0) return; const from = stacked ? (v >= 0 ? hi : lo) : zero, to = stacked ? from + v : v; if (stacked) { if (v >= 0) hi = to; else lo = to; } const shape = q.s.shape ?? q.g.shape ?? 'box', full = /ToMax$/.test(shape) ? big : stacked ? Math.abs(v >= 0 ? tot.p : tot.n) : Math.abs(v), base = stacked ? 0 : zero, thin = (x: number) => (/^(cone|pyramid)/.test(shape) ? clamp(1 - Math.abs(x - base) / Math.max(1e-12, Math.abs(full - (stacked ? 0 : base) * Math.sign(v || 1))), 0, 1) : 1); bars.push({ s: q.s, i, a: C(i) + (cat?.reverse ? -1 : 1) * (deep || stacked ? 0 : (j - (across - 1) / 2) * b), r: deep ? j : 0, v0: from, v1: to, t: [thin(from), thin(to)], shape }); }); }
    const eA = hz ? cam.eye[1] : cam.eye[0], eV = hz ? cam.eye[0] : cam.eye[1];
    for (const r of Array.from({ length: rows }, (_, i) => (far ? rows - 1 - i : i))) for (const a of order([...new Set(bars.filter(q => q.r === r).map(q => q.a))], q => q, eA)) for (const q of order(bars.filter(x => x.r === r && x.a === a), x => (V(x.v0) + V(x.v1)) / 2, eV)) {
      const e = make(q.s, q.i), z = z0(r); solid(e, k, cam, up, q.shape, [q.a - b / 2, q.a + b / 2], [V(q.v0), V(q.v1)], [z, z + zb], q.t, k.fillAt(q.s, q.i), k.lineAt(q.s, q.i)); const m = V(stacked ? (q.v0 + q.v1) / 2 : q.v1), zz = stacked ? (far ? z : z + zb) : z + zb / 2; note(q.s, q.i, hz ? [m, q.a, zz] : [q.a, m, zz], stacked ? 0 : hz ? 0 : -0.7);
    }
  } else {
    const base: number[] = Array(N).fill(0), list = all.map((q, j) => { const lo = [...base], hi = q.s.values.map((_, i) => (stacked ? lo[i] + value(q.s, i) : value(q.s, i))); if (stacked) hi.forEach((v, i) => (base[i] = v)); return { ...q, j, lo: stacked ? lo : Array(N).fill(zero), hi }; });
    for (const q of deep && far ? [...list].reverse() : list) {
      const e = make(q.s), a = z0(deep ? q.j : 0) + (far ? 0 : zb), z = a + (far ? zb : -zb), f = q.s.fill, idx = q.s.values.map((v, i) => (v === null && node.blanks !== 'zero' && kind === 'line' ? -1 : i)).filter(i => i >= 0), segs = idx.slice(1).map((i, m) => [idx[m], i] as const), top = (i: number) => V(q.hi[i]), low = (i: number) => V(q.lo[i]), tint = kind === 'line' ? q.s.line?.fill ?? f : f;
      for (const [i, j] of order(segs, s => (C(s[0]) + C(s[1])) / 2, cam.eye[0])) { const x0 = C(i), x1 = C(j), y0 = top(i), y1 = top(j), L = Math.hypot(x1 - x0, y1 - y0) || 1, s = Math.sign(x1 - x0) || 1, nx = (-(y1 - y0) / L) * s, ny = ((x1 - x0) / L) * s, above = (cam.eye[0] - x0) * nx + (cam.eye[1] - y0) * ny > 0; if (kind === 'area' && !above) continue; const o: Record<string, string | number> = kind === 'line' ? { class: 'lchart-ribbon', 'data-c': j } : {}; face(e, [[x0, y0, a], [x1, y1, a], [x1, y1, z], [x0, y0, z]].map(v => cam.at(v as P3)), k, tint, above ? lit(nx, ny) : lit(-nx, -ny), undefined, o); if (kind === 'line') { const A = cam.at([x0, y0, a]), B = cam.at([x1, y1, a]), w = el('path', { d: `M${n(A[0])} ${n(A[1])}L${n(B[0])} ${n(B[1])}`, fill: 'none', stroke: paint.color(flat(tint) ?? '808080FF'), 'stroke-width': 1, 'stroke-linecap': 'round', 'data-c': j }); e.append(w); } }
      if (kind === 'area' && idx.length) { const F = idx[0], E = idx[idx.length - 1]; for (const [i, s, on] of [[F, DARK, cam.eye[0] < C(F)], [E, RIGHT, cam.eye[0] > C(E)]] as const) if (on) face(e, [[C(i), low(i), a], [C(i), top(i), a], [C(i), top(i), z], [C(i), low(i), z]].map(v => cam.at(v as P3)), k, f, s); face(e, [...idx.map(i => cam.at([C(i), top(i), a])), ...[...idx].reverse().map(i => cam.at([C(i), low(i), a]))], k, f, FRONT, q.s.line); }
      for (const i of idx) { const c = cam.at([C(i), top(i), a]); e.append(el('circle', { cx: c[0], cy: c[1], r: 4, fill: 'transparent', ...k.say(q.s, i, names[i], q.s.values[i]) })); note(q.s, i, [C(i), kind === 'area' ? (top(i) + low(i)) / 2 : top(i), a], kind === 'area' ? 0 : -0.8); }
    }
  }
  late.forEach(f => f());
}
function wrap(t: string, max: number, r?: Run): string[] { const o: string[] = ['']; for (const q of t.split(' ')) { const c = o[o.length - 1], z = c ? `${c} ${q}` : q; if (widthOf(z, r) <= max || !c) o[o.length - 1] = z; else o.push(q); } return o; }

/** Secteurs en volume : disque épais incliné, vu en perspective. */
export function drawPie3d(k: Kit, g: ChartGroup, r: R): void {
  const view = k.node.view3d!, s = g.series[0], X = s.values.map(v => Math.abs(v ?? 0)), sum = X.reduce((a, b) => a + b, 0) || 1, tilt = rad(view.rotX || 30), turn = rad((g.firstAngle ?? 0) + view.rotY), h = 0.24 * ((view.height ?? 100) / 100), ex = (i: number) => (s.points?.find(p => p.idx === i)?.explosion ?? s.explosion ?? 0) / 100;
  let a = turn; const parts = X.map((v, i) => { const o = { i, v, a, b: (a += (v / sum) * 2 * Math.PI), e: ex(i) }; return { ...o, m: (o.a + o.b) / 2 }; }).filter(q => q.v > 0), pt = (q: { m: number; e: number }, t: number, R: number, y: number): P3 => [0.5 + Math.sin(q.m) * q.e + Math.sin(t) * R, y, Math.cos(q.m) * q.e + Math.cos(t) * R], arc = (q: (typeof parts)[0]) => { const N = Math.max(2, Math.ceil((q.b - q.a) / 0.06)); return Array.from({ length: N + 1 }, (_, i) => q.a + ((q.b - q.a) * i) / N); };
  // la boîte de la caméra est centrée sur le disque : z va de −1 à 1
  const cam = camera({ ...view, rotX: (tilt * 180) / Math.PI, rotY: 0, rightAngle: false }, h, 0, r, parts.flatMap(q => [...arc(q).flatMap(t => [pt(q, t, 1, 0), pt(q, t, 1, h)]), pt(q, 0, 0, h)]));
  const glow = (t: number) => { const u = t + rad(68); return 0.4 + 0.45 * Math.max(0, Math.cos(u < 0 ? u * 0.72 : u)); }, G = el('g', { class: 'lchart-series', role: 'group', 'aria-label': s.name, 'data-s': s.idx }); k.body.append(G); const late: (() => void)[] = [], apart = parts.some(q => q.e > 0);
  for (const q of [...parts].sort((x, y) => Math.cos(y.m) * (1 + y.e) - Math.cos(x.m) * (1 + x.e))) {
    const f = k.fillAt(s, q.i), l = k.lineAt(s, q.i), c = k.names[q.i] ?? String(q.i + 1), e = el('g', k.say(s, q.i, c, s.values[q.i])), T = arc(q); G.append(e);
    // faces coupées, visibles quand les parts sont écartées ; éclairées comme dans l'hôte, par l'arrière
    if (apart) for (const [t, sg] of [[q.a, -1], [q.b, 1]] as const) { const o = pt(q, 0, 0, 0), nx = Math.cos(t) * sg, nz = -Math.sin(t) * sg; if ((cam.eye[0] - o[0]) * nx + (cam.eye[2] - o[2]) * nz > 0) face(e, [pt(q, t, 0, 0), pt(q, t, 1, 0), pt(q, t, 1, h), pt(q, t, 0, h)].map(cam.at), k, f, glow(Math.atan2(-nx, nz)), l); }
    const near = T.slice(1).map((t, i) => { const m = (T[i] + t) / 2, o = pt(q, m, 1, 0); return (cam.eye[0] - o[0]) * Math.sin(m) + (cam.eye[2] - o[2]) * Math.cos(m) > 0; });
    for (let i = 0; i < near.length; i++) if (near[i] && !near[i - 1]) { let j = i; while (near[j]) j++; curved(e, k, f, j - i, z => [cam.at(pt(q, T[i + z], 1, 0)), cam.at(pt(q, T[i + z], 1, h))], z => { const m = (T[i + z] + T[i + z + 1]) / 2; return glow(Math.atan2(Math.sin(m), -Math.cos(m))); }); i = j; }
    face(e, [...(parts.length > 1 ? [cam.at(pt(q, 0, 0, h))] : []), ...T.map(t => cam.at(pt(q, t, 1, h)))], k, f, 1, l);
    const q2 = k.labelOf(s, q.i, c, q.v, q.v / sum); if (q2) late.push(() => { const w = widthOf(q2.t, runOf(q2.l.style)), z = sizeOf(runOf(q2.l.style)), A = cam.at(pt(q, q.a, 0.7, h)), B = cam.at(pt(q, q.b, 0.7, h)), fits = Math.hypot(A[0] - B[0], A[1] - B[1]) > w || q.b - q.a > Math.PI, pos = q2.pos === 'bestFit' || !q2.pos ? (fits ? 'inEnd' : 'outEnd') : q2.pos, [x, y] = cam.at(pt(q, q.m, pos === 'ctr' ? 0.5 : pos === 'outEnd' ? 1.06 : 0.75, h)); k.putLabel(G, q2, x + (pos === 'outEnd' ? (Math.sin(q.m) * w) / 2 : 0), y - (pos === 'outEnd' ? Math.cos(q.m) * z * 0.7 : 0), 'middle', q.i); });
  }
  late.forEach(f => f());
}
