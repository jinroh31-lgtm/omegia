// Effets graphiques des formes et des images (F-003) : ombres, lueur, bord adouci, reflet, relief et rotation 3D.
// Les flous sont ceux de l'hôte, relevés sur ses exports : l'écart-type vaut le tiers du rayon écrit dans le fichier (le sixième pour une lueur).
import { EMU_PER_PX, type VisualEffects } from '@loriot/model-types';
import { ALPHABET, BEVELS, FACES } from './light-data';

const NS = 'http://www.w3.org/2000/svg', px = (v: number) => v / EMU_PER_PX, n = (v: number) => +v.toFixed(3), RAD = Math.PI / 180; let uid = 0;
const svg = (tag: string, a: Record<string, string | number>, ...c: Element[]) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, typeof v === 'number' ? String(n(v)) : v); e.append(...c); return e; };
const div = (cls: string) => { const d = document.createElement('div'); d.className = cls; return d; };
const css = (c: string) => `rgba(${parseInt(c.slice(0, 2), 16)},${parseInt(c.slice(2, 4), 16)},${parseInt(c.slice(4, 6), 16)},${n(parseInt(c.slice(6, 8) || 'FF', 16) / 255)})`;
export interface Frame { rot: number; flipH: boolean; flipV: boolean }
type Shadow = NonNullable<VisualEffects['outerShadow']>;

/** Décalage d'une ombre, dans le repère de l'objet : si elle ne tourne pas avec lui, rotation et retournements sont défaits. */
export function offset(s: { dist: number; dir: number; fixed?: boolean }, f: Frame): [number, number] {
  const d = px(s.dist), a = (s.dir / 60000) * RAD; let x = Math.cos(a) * d, y = Math.sin(a) * d; if (!s.fixed) return [x, y];
  const r = -(f.rot / 60000) * RAD; [x, y] = [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)]; return [f.flipH ? -x : x, f.flipV ? -y : y];
}
const warped = (s?: Shadow) => !!s && [s.sx, s.sy, s.kx, s.ky].some(v => v !== undefined);

/** Filtre SVG d'un objet de w × h ; null si aucun effet ne passe par un filtre. `text` : un texte ne reçoit que l'ombre portée. */
export function effectFilter(fx: VisualEffects, w: number, h: number, f: Frame, text = false, d = ''): SVGElement | null {
  const sh = warped(fx.outerShadow) ? undefined : fx.outerShadow, glow = text ? undefined : fx.glow, soft = text ? undefined : fx.softEdge, inn = text ? undefined : fx.innerShadow; if (!sh && !glow && !soft && !inn) return null;
  // place pour les flous, et pour un tracé qui sort de sa boîte (pointe de bulle, bout de flèche)
  const out = (d.match(/-?[\d.]+/g) ?? []).map(Number).reduce((m, v) => Math.max(m, -v, v - Math.max(w, h)), 0), pad = 16 + out + Math.max(sh ? px(sh.dist) + px(sh.blur) : 0, glow ? px(glow.rad) : 0), P: Element[] = [], under: string[] = []; let base = 'SourceGraphic', alpha = 'SourceAlpha';
  const flood = (color: string, on: string, out: string, op = 'in') => { P.push(svg('feFlood', { 'flood-color': css(color), result: out + 'c' }), svg('feComposite', { in: out + 'c', in2: on, operator: op, result: out })); };
  if (soft) { const r = px(soft.rad); P.push(svg('feMorphology', { in: 'SourceAlpha', operator: 'erode', radius: r, result: 'er' }), svg('feGaussianBlur', { in: 'er', stdDeviation: r / 3, result: 'es' }), svg('feComposite', { in: 'SourceGraphic', in2: 'es', operator: 'in', result: 'soft' })); base = 'soft'; alpha = 'es'; }
  if (inn) { const [x, y] = offset(inn, f); P.push(svg('feOffset', { in: alpha, dx: -x, dy: -y, result: 'io' }), svg('feGaussianBlur', { in: 'io', stdDeviation: px(inn.blur) / 3, result: 'ib' })); flood(inn.color, 'ib', 'ih', 'out'); P.push(svg('feComposite', { in: 'ih', in2: alpha, operator: 'in', result: 'ii' }), svg('feMerge', { result: 'inner' }, svg('feMergeNode', { in: base }), svg('feMergeNode', { in: 'ii' }))); base = 'inner'; }
  // Lueur : la forme est élargie de 0,46 rayon (seuil sur un flou : les angles s'arrondissent, comme chez l'hôte), puis floutée.
  if (glow) { const r = px(glow.rad), g = 40; P.push(svg('feGaussianBlur', { in: alpha, stdDeviation: r * 0.46, result: 'g1' }), svg('feComponentTransfer', { in: 'g1', result: 'g2' }, svg('feFuncA', { type: 'linear', slope: g, intercept: 0.5 - 0.1587 * g })), svg('feGaussianBlur', { in: 'g2', stdDeviation: r / 6, result: 'g3' })); flood(glow.color, 'g3', 'glow'); P.push(svg('feMerge', { result: 'gs' }, svg('feMergeNode', { in: 'g3' }), svg('feMergeNode', { in: alpha }))); alpha = 'gs'; under.push('glow'); }   // l'ombre est celle de l'objet et de sa lueur
  if (sh) { const [x, y] = offset(sh, f); P.push(svg('feOffset', { in: alpha, dx: x, dy: y, result: 'so' }), svg('feGaussianBlur', { in: 'so', stdDeviation: px(sh.blur) / 3, result: 'sb' })); flood(sh.color, 'sb', 'shadow'); under.unshift('shadow'); }
  P.push(svg('feMerge', {}, ...[...under, base].map(x => svg('feMergeNode', { in: x }))));
  return svg('filter', { id: `fx${++uid}`, filterUnits: 'userSpaceOnUse', x: -pad, y: -pad, width: w + 2 * pad, height: h + 2 * pad, 'color-interpolation-filters': 'sRGB' }, ...P);
}

const ANCHOR: Record<string, [number, number]> = { tl: [0, 0], t: [.5, 0], tr: [1, 0], l: [0, .5], ctr: [.5, .5], r: [1, .5], bl: [0, 1], b: [.5, 1], br: [1, 1] };
/** Ombre agrandie, aplatie ou inclinée : la silhouette de l'objet, transformée puis floutée. */
function warpedShadow(s: Shadow, d: string, w: number, h: number, f: Frame): SVGElement {
  const [ox, oy] = offset(s, f), [ax, ay] = ANCHOR[s.algn ?? 'b'] ?? ANCHOR.b, x = ax * w, y = ay * h, sx = (s.sx ?? 100000) / 100000, sy = (s.sy ?? 100000) / 100000, kx = Math.tan(((s.kx ?? 0) / 60000) * RAD), ky = Math.tan(((s.ky ?? 0) / 60000) * RAD), b = px(s.blur) / 3;
  const e = svg('svg', { class: 'lfx-sh', 'aria-hidden': 'true', width: w, height: h, viewBox: `0 0 ${n(w)} ${n(h)}` }), p = svg('path', { d, 'fill-rule': 'evenodd', fill: css(s.color), transform: `matrix(${[sx, ky, kx, sy, x + ox - sx * x - kx * y, y + oy - ky * x - sy * y].map(n).join(' ')})` }); if (b) (p as SVGElement).style.filter = `blur(${n(b)}px)`; e.appendChild(p); return e;
}

// ---------- Relief ----------
const LEVEL = new Map([...ALPHABET].map((c, i) => [c, i / (ALPHABET.length - 1)])), read = (s: string, i: number) => LEVEL.get(s[i]) ?? 0;
const MATTER: Record<string, string> = { metal: 'metal', legacyMetal: 'metal', softmetal: 'metal', plastic: 'plastic', legacyPlastic: 'plastic', clear: 'plastic', translucentPowder: 'plastic', dkEdge: 'plastic', matte: 'matte', legacyMatte: 'matte', flat: 'matte', powder: 'matte', legacyWireframe: 'matte' };
/** Part de couleur gardée et reflet blanc ajouté, à la distance t (0 au bord, 1 au plat) du côté 0 haut, 1 droite, 2 bas, 3 gauche. */
export function light(prst: string, material: string | undefined, side: number, t: number): [number, number] {
  const m = BEVELS[MATTER[material ?? ''] ?? 'soft'], s = m[prst] ?? m.circle, at = side * 80, p = Math.min(38.999, Math.max(0, t * 40 - 0.5)), i = Math.floor(p), k = p - i, mix = (o: number) => read(s, at + o + i) * (1 - k) + read(s, at + o + i + 1) * k; return [mix(0) * 1.2, mix(40)];
}
const FLAT: [number, number] = [1.024, 0.02];   // face de devant, la même pour tous les profils
/** Distance au bord et direction du bord le plus proche, par deux passes exactes (Felzenszwalb et Huttenlocher). */
function edge(inside: Uint8Array, W: number, H: number): Float32Array {
  const INF = 1e12, g = new Float64Array(W * H), m = Math.max(W, H) + 2, v = new Int32Array(m), z = new Float64Array(m + 1), f = new Float64Array(m), o = new Float32Array(W * H);
  const line = (len: number) => { let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF; for (let q = 1; q < len; q++) { let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); } k++; v[k] = q; z[k] = s; z[k + 1] = INF; } };
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) f[y] = inside[y * W + x] ? INF : 0; line(H); let k = 0; for (let y = 0; y < H; y++) { while (z[k + 1] < y) k++; g[y * W + x] = (y - v[k]) ** 2 + f[v[k]]; } }
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) f[x] = g[y * W + x]; line(W); let k = 0; for (let x = 0; x < W; x++) { while (z[k + 1] < x) k++; o[y * W + x] = Math.sqrt((x - v[k]) ** 2 + f[v[k]]); } } return o;
}
/** Deux calques à poser sur l'objet : assombrissement, puis reflet ajouté. */
function relief(b: NonNullable<VisualEffects['bevel']>, d: string, w: number, h: number): HTMLElement[] {
  const k = Math.min(2, 1400 / Math.max(w, h)), W = Math.max(1, Math.round(w * k)) + 2, H = Math.max(1, Math.round(h * k)) + 2, make = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }, c0 = make(), g0 = c0.getContext('2d', { willReadFrequently: true }); if (!g0) return [];
  g0.setTransform(k, 0, 0, k, 1, 1); g0.fill(new Path2D(d), 'evenodd'); const a = g0.getImageData(0, 0, W, H).data, ins = new Uint8Array(W * H); for (let i = 0; i < ins.length; i++) ins[i] = a[i * 4 + 3] > 127 ? 1 : 0;
  const D = edge(ins, W, H), bw = Math.min(px(b.w), Math.min(w, h) / 2) * k, q = Math.min(1, b.h / Math.max(1, b.w)), dark = new ImageData(W, H), shine = new ImageData(W, H), L = [0, 1, 2, 3].map(s => Array.from({ length: 257 }, (_, i) => light(b.prst, b.material, s, i / 256)));
  const S = (x: number, y: number) => { let s = 0, c = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < W && Y < H) { s += D[Y * W + X]; c++; } } return s / c; }, flat = FLAT;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!a[i * 4 + 3]) continue; let m = flat[0], s = flat[1]; const t = (D[i] - 0.5) / bw;
    if (t < 1) { const gx = S(x + 1, y) - S(x - 1, y), gy = S(x, y + 1) - S(x, y - 1), l = gx * gx + gy * gy || 1, u = Math.round(Math.max(0, t) * 256), A = L[gx > 0 ? 3 : 1][u], B = L[gy > 0 ? 0 : 2][u], kx = (gx * gx) / l, ky = 1 - kx; m = A[0] * kx + B[0] * ky; s = A[1] * kx + B[1] * ky; if (q < 1) { m = flat[0] + (m - flat[0]) * q; s = flat[1] + (s - flat[1]) * q; } }
    const o = a[i * 4 + 3] / 255; dark.data[i * 4 + 3] = Math.round(255 * o * Math.max(0, 1 - m)); const e = Math.max(0, m - 1) * 0.5 + s; shine.data[i * 4] = shine.data[i * 4 + 1] = shine.data[i * 4 + 2] = 255; shine.data[i * 4 + 3] = Math.round(255 * o * Math.min(1, e));
  }
  return [dark, shine].map((im, i) => { const c = make(); c.getContext('2d')!.putImageData(im, 0, 0); c.className = i ? 'lfx-sp' : 'lfx-dk'; c.setAttribute('aria-hidden', 'true'); Object.assign(c.style, { left: `${n(-1 / k)}px`, top: `${n(-1 / k)}px`, width: `${n(W / k)}px`, height: `${n(H / k)}px` }); return c; });
}

// ---------- Caméra ----------
/** Angles des caméras de l'hôte (latitude, longitude, révolution, en degrés), lus dans son modèle objet. */
const CAMERAS: Record<string, [number, number, number]> = {
  isometricTopUp: [-35.4, 45.28, -60.16], isometricTopDown: [-35.4, -45.28, 60.16], isometricBottomUp: [35.4, -45.28, -60.16], isometricBottomDown: [35.4, 45.28, 60.16], isometricLeftUp: [-35, -45, 0], isometricLeftDown: [35, -45, 0], isometricRightUp: [35, 45, 0], isometricRightDown: [-35, 45, 0],
  isometricOffAxis1Left: [18, -64, 0], isometricOffAxis1Right: [18, 26, 0], isometricOffAxis1Top: [-58.74, 53.45, -57.64], isometricOffAxis2Left: [18, -26, 0], isometricOffAxis2Right: [18, 64, 0], isometricOffAxis2Top: [-58.74, -53.45, 57.64], isometricOffAxis3Left: [-18, -64, 0], isometricOffAxis3Right: [-18, 26, 0], isometricOffAxis3Bottom: [58.74, 53.45, 57.64], isometricOffAxis4Left: [-18, -26, 0], isometricOffAxis4Right: [-18, 64, 0], isometricOffAxis4Bottom: [58.74, -53.45, -57.64],
  perspectiveFront: [0, 0, 0], perspectiveLeft: [0, -20, 0], perspectiveRight: [0, 20, 0], perspectiveAbove: [-20, 0, 0], perspectiveBelow: [20, 0, 0], perspectiveAboveLeftFacing: [39.31, -14.34, 18.88], perspectiveAboveRightFacing: [39.31, 14.34, -18.88], perspectiveContrastingLeftFacing: [10.4, -43.94, 3.55], perspectiveContrastingRightFacing: [10.4, 43.94, -3.55], perspectiveHeroicLeftFacing: [-11.02, -14.29, -2.63], perspectiveHeroicRightFacing: [-11.02, 14.29, 2.63], perspectiveHeroicExtremeLeftFacing: [8.12, -34.46, 2.91], perspectiveHeroicExtremeRightFacing: [8.12, 34.46, -2.91], perspectiveRelaxed: [-50.44, 0, 0], perspectiveRelaxedModerately: [-35.16, 0, 0],
};
export function camera(s: NonNullable<VisualEffects['scene3d']>, w: number, h: number): { transform: string; shade: [number, number] } | null {
  const own = s.rotX !== undefined || s.rotY !== undefined || s.rotZ !== undefined, sg = (v?: number) => { const d = (v ?? 0) / 60000; return d > 180 ? d - 360 : d; }, [lat, lon, rev] = own ? [sg(s.rotX), -sg(s.rotY), -sg(s.rotZ)] : CAMERAS[s.camera] ?? [0, 0, 0]; if (!lat && !lon && !rev) return null;
  const fov = s.fov ? s.fov / 60000 : /HeroicExtreme/.test(s.camera) ? 80 : 45, dist = /^perspective/.test(s.camera) ? DISTANCE / Math.tan((fov / 2) * RAD) : 0;
  // éclairage de la face, entre les quatre angles relevés les plus proches
  const g = (v: number) => Math.min(7.999, Math.max(0, v / 20 + 4)), i = g(lat), j = g(-lon), a = Math.floor(i), b = Math.floor(j), u = i - a, v = j - b, at = (o: number) => read(FACES, o + a * 9 + b) * (1 - u) * (1 - v) + read(FACES, o + a * 9 + b + 1) * (1 - u) * v + read(FACES, o + (a + 1) * 9 + b) * u * (1 - v) + read(FACES, o + (a + 1) * 9 + b + 1) * u * v;
  return { transform: `${dist ? `perspective(${n(dist)}px) ` : ''}rotateZ(${n(rev)}deg) rotateX(${n(-lat)}deg) rotateY(${n(lon)}deg)`, shade: [at(0) * 1.2, at(81)] };
}
const DISTANCE = 640;

/**
 * Pose les effets sur le dessin d'un objet. `host` contient `body` (tracé ou image) et, s'il y en a un, `text` ; `d` est la silhouette.
 * Un texte reste du texte : seuls le reflet et les calques de relief sont des doublons, cachés aux lecteurs d'écran.
 */
export function applyEffects(host: HTMLElement, body: Element, text: HTMLElement | null, fx: VisualEffects, d: string, w: number, h: number, f: Frame, on: { body: boolean; text: boolean }) {
  const all = div('lfx'); body.before(all); const paint = div('lfx-b'); all.appendChild(paint); paint.appendChild(body); const defs = svg('svg', { class: 'lfx-d', width: 0, height: 0, 'aria-hidden': 'true' });
  const F = on.body ? effectFilter(fx, w, h, f, false, d) : null; if (F) { defs.appendChild(F); paint.style.filter = `url(#${F.id})`; }
  if (on.text && text) { const T = effectFilter(fx, w, h, f, true); if (T) { defs.appendChild(T); text.style.filter = `url(#${T.id})`; } }
  if (on.body && fx.outerShadow && warped(fx.outerShadow)) all.prepend(warpedShadow(fx.outerShadow, d, w, h, f));
  if (on.body && fx.bevel) paint.append(...relief(fx.bevel, d, w, h)); if (defs.childElementCount) all.prepend(defs); if (text) all.appendChild(text);
  if (fx.reflection) {
    const r = fx.reflection, m = div('lfx-r'), copy = all.cloneNode(true) as HTMLElement, s = Math.abs(r.sy ?? -100000) / 100000, up = r.fixed && Math.abs(Math.round(f.rot / 60000) % 360) === 180 !== f.flipV, src = all.querySelectorAll('canvas'); copy.querySelectorAll('canvas').forEach((c, i) => { c.getContext('2d')?.drawImage(src[i], 0, 0); }); copy.querySelectorAll('.lfx-d').forEach(x => x.remove()); for (const x of Array.from(copy.querySelectorAll('[id]'))) if (!/Gradient$|^pattern$/.test(x.tagName)) x.removeAttribute('id'); for (const x of Array.from(copy.querySelectorAll('a, button, [tabindex]'))) x.setAttribute('tabindex', '-1');
    m.setAttribute('aria-hidden', 'true'); (m as HTMLElement & { inert: boolean }).inert = true; const o = fx.outerShadow && !warped(fx.outerShadow) ? (Math.max(0, offset(fx.outerShadow, f)[1]) + px(fx.outerShadow.blur) / 2) / Math.max(1, h) : 0, e = (r.endPos / 1000) * (1 + o) - o * 100, st = (r.stPos ?? 0) / 1000 - o * 100, g = `linear-gradient(to ${up ? 'bottom' : 'top'}, rgba(0,0,0,${n(r.stA / 100000)}) ${n(st)}%, rgba(0,0,0,${n(r.endA / 100000)}) ${n(e)}%, transparent ${n(e)}%)`; m.style.maskImage = g; m.style.setProperty('-webkit-mask-image', g); const gap = px(r.dist); m.style.transform = up ? `translateY(${n(-gap)}px) scaleY(${n(-s)})` : `translateY(${n(h + gap + h * s)}px) scaleY(${n(-s)})`; if (r.blur) copy.style.filter = `blur(${n(px(r.blur) / 3)}px)`; m.appendChild(copy); host.appendChild(m);   // après l'objet : le moteur d'animation trouve d'abord l'original
  }
  const cam = fx.scene3d && camera(fx.scene3d, w, h); if (cam) {
    const box = div('lfx-3d'); box.style.transform = cam.transform; box.append(...Array.from(host.children).filter(x => x === all || x.classList.contains('lfx-r'))); host.prepend(box);
    if (on.body && !fx.bevel) { const o = svg('svg', { class: 'lfx-f', 'aria-hidden': 'true', width: w, height: h, viewBox: `0 0 ${n(w)} ${n(h)}` }), [k, s] = cam.shade; if (k < 0.995) o.appendChild(svg('path', { d, 'fill-rule': 'evenodd', fill: '#000', 'fill-opacity': 1 - k })); const z = s + Math.max(0, k - 1) * 0.5; if (z > 0.004) { const q = svg('path', { d, 'fill-rule': 'evenodd', fill: '#fff', 'fill-opacity': z }); (q as SVGElement).style.mixBlendMode = 'plus-lighter'; o.appendChild(q); } paint.appendChild(o); }
  }
}
export const hasEffects = (fx?: VisualEffects) => !!fx && !!(fx.outerShadow || fx.innerShadow || fx.glow || fx.softEdge || fx.reflection || fx.bevel || fx.scene3d);
