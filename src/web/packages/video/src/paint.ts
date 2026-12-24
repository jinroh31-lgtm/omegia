// Une image de la vidéo : même dessin pour l'aperçu et pour l'export.
import type { Crop, Hold, Note, TransKind, VideoFile, Zoom } from './types';
export interface Pic { img: CanvasImageSource; w: number; h: number }
type G = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const box = (g: G, x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
/** Pose une image dans un cadre, en tenant compte du rognage et des quarts de tour. */
export function place(g: G, p: Pic, x: number, y: number, w: number, h: number, o: { cover?: boolean; crop?: Crop | null; turn?: number } = {}) {
  const c = o.crop ?? { x: 0, y: 0, w: 1, h: 1 }, sw = p.w * c.w, sh = p.h * c.h, side = ((o.turn ?? 0) / 90) % 2 === 1, k = (o.cover ? Math.max : Math.min)(w / (side ? sh : sw), h / (side ? sw : sh)), dw = sw * k, dh = sh * k;
  g.save(); g.translate(x + w / 2, y + h / 2); if (o.turn) g.rotate((o.turn * Math.PI) / 180); g.drawImage(p.img, p.w * c.x, p.h * c.y, sw, sh, -dw / 2, -dh / 2, dw, dh); g.restore();
}
/** Proportions de la caméra une fois tournée. */
export const camRatio = (f: VideoFile, w: number, h: number) => (f.cam.turn % 180 ? h / w : w / h);
export function camRect(f: VideoFile, ratio = 16 / 9): { x: number; y: number; w: number; h: number } { const w = f.w * f.cam.w, h = f.cam.shape === 'round' ? w : w / ratio; return { x: (f.w - w) * f.cam.x, y: (f.h - h) * f.cam.y, w, h }; }
/** Texte lisible sur la couleur choisie. */
export function inkOn(c: string): string { const l = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)), y = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; return 1.05 / (y + 0.05) >= (y + 0.05) / 0.05 ? '#ffffff' : '#101a1c'; }
export function visible(f: VideoFile, n: Note, t: number): boolean { return !n.off && t >= n.t && t < n.t + n.ms && (n.kind === 'click' ? f.show.clicks : n.kind === 'key' ? f.show.keys : true); }
/** Cadrage à l'instant `t` : centre et grossissement. Deux zooms qui se touchent s'enchaînent sans repasser par l'image entière. */
export interface View { x: number; y: number; k: number }
const ALL: View = { x: 0.5, y: 0.5, k: 1 }, ease = (p: number) => { const q = Math.max(0, Math.min(1, p)); return q * q * (3 - 2 * q); };
const inside = (z: View): View => { const m = 0.5 / z.k; return { k: z.k, x: Math.max(m, Math.min(1 - m, z.x)), y: Math.max(m, Math.min(1 - m, z.y)) }; };
export function viewAt(zooms: Zoom[], t: number): View {
  const Z = [...zooms].sort((a, b) => a.t - b.t); let i = -1; Z.forEach((z, n) => { if (t >= z.t && t < z.t + z.ms) i = n; }); if (i < 0) return ALL; const z = Z[i], E = Math.min(600, z.ms / 2), near = (a?: Zoom, b?: Zoom) => !!a && !!b && b.t - (a.t + a.ms) < 300 && b.t >= a.t, mix = (a: View, b: View, p: number): View => inside({ k: Math.exp(Math.log(a.k) * (1 - p) + Math.log(b.k) * p), x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p });
  if (t < z.t + E) return mix(near(Z[i - 1], z) ? inside(Z[i - 1]) : { ...ALL, x: ALL.x, y: ALL.y }, inside(z), ease((t - z.t) / E)); if (!near(z, Z[i + 1]) && t > z.t + z.ms - E) return mix(ALL, inside(z), ease((z.t + z.ms - t) / E)); return inside(z);
}
export type Images = (ref: string) => Pic | null;
export interface PaintOptions { view?: View; images?: Images; /** sous-titre à incruster */ cue?: string }
export function paint(g: G, f: VideoFile, t: number, pic: { screen?: Pic | null; cam?: Pic | null }, o: PaintOptions = {}) {
  const W = f.w, H = f.h, u = Math.max(12, Math.min(W, H * 1.6) / 46), v = o.view ?? viewAt(f.zooms, t), X = (x: number) => ((x - v.x) * v.k + 0.5) * W, Y = (y: number) => ((y - v.y) * v.k + 0.5) * H; g.fillStyle = '#101a1c'; g.fillRect(0, 0, W, H);
  const main = pic.screen ?? (!f.src.screen ? pic.cam : null); if (main) place(g, main, X(0), Y(0), W * v.k, H * v.k, { crop: f.crop });
  const on = f.notes.filter(n => visible(f, n, t)); for (const n of on) if (n.kind === 'blur' && main) mask(g, X(n.x! - n.w! / 2), Y(n.y! - n.h! / 2), n.w! * W * v.k, n.h! * H * v.k, u);
const spots = on.filter(n => n.kind === 'spot'); if (spots.length) { g.save(); g.globalAlpha = Math.max(...spots.map(n => fadeOf(n, t))) * 0.62; g.fillStyle = '#000'; g.beginPath(); g.rect(0, 0, W, H); for (const n of spots) g.roundRect(X(n.x! - n.w! / 2), Y(n.y! - n.h! / 2), n.w! * W * v.k, n.h! * H * v.k, u * 0.4); g.fill('evenodd'); g.restore(); }
  if (pic.cam && f.src.screen && f.cam.on) { const r = camRect(f, camRatio(f, pic.cam.w, pic.cam.h)), rad = f.cam.shape === 'round' ? r.w / 2 : u * 0.5; g.save(); box(g, r.x, r.y, r.w, r.h, rad); g.clip(); place(g, pic.cam, r.x, r.y, r.w, r.h, { cover: true, turn: f.cam.turn }); g.restore(); g.lineWidth = Math.max(2, u * 0.12); g.strokeStyle = f.color; box(g, r.x, r.y, r.w, r.h, rad); g.stroke(); }
  const lift = o.cue ? caption(g, f, o.cue, u) : 0;
  for (const n of on) {
    if (n.kind === 'blur' || n.kind === 'spot') continue; const a = (t - n.t) / n.ms, fade = fadeOf(n, t), c = n.color ?? f.color, x = X(n.x ?? 0.5), y = Y(n.y ?? 0.5); g.save(); g.globalAlpha = fade;
    if (n.kind === 'click' && n.x !== undefined) { const p = Math.min(1, ((t - n.t) / 450)); g.lineWidth = Math.max(3, u * 0.2); g.strokeStyle = '#ffffff'; g.beginPath(); g.arc(x, y, u * (0.7 + p * 0.9) + g.lineWidth * 0.7, 0, 7); g.stroke(); g.strokeStyle = c; g.beginPath(); g.arc(x, y, u * (0.7 + p * 0.9), 0, 7); g.stroke(); g.globalAlpha *= 0.3 * (1 - Math.min(1, a)); g.fillStyle = c; g.fill(); g.globalAlpha = fade; }
    else if (n.kind === 'arrow') arrow(g, X(n.x2!), Y(n.y2!), x, y, c, u, Math.min(1, (t - n.t) / 300));
    else if (n.kind === 'box' || n.kind === 'oval') { const w = n.w! * W * v.k, h = n.h! * H * v.k, path = () => { if (n.kind === 'box') box(g, x - w / 2, y - h / 2, w, h, Math.min(u * 0.4, w / 2, h / 2)); else { g.beginPath(); g.ellipse(x, y, w / 2, h / 2, 0, 0, 7); } }; path(); g.lineWidth = Math.max(5, u * 0.42); g.strokeStyle = '#ffffff'; g.stroke(); path(); g.lineWidth = Math.max(3, u * 0.24); g.strokeStyle = c; g.stroke(); }
    else if (n.kind === 'image') { const p = n.ref ? o.images?.(n.ref) : null, w = n.w! * W * v.k; if (p) { const h = (w * p.h) / p.w; g.drawImage(p.img, x - w / 2, y - h / 2, w, h); } }
    if (n.text.trim() && n.kind !== 'image') { const under = n.kind === 'arrow' ? { x: X(n.x2!) / W, y: Y(n.y2!) / H } : n.kind === 'box' || n.kind === 'oval' ? { x: x / W, y: y / H + (n.h! * v.k) / 2 + (u * 1.5) / H } : n.x === undefined ? {} : { x: x / W, y: y / H }; label(g, f, { ...n, x: undefined, y: undefined, ...under }, u, c, lift); } g.restore();
  }
}
const fadeOf = (n: Note, t: number) => Math.max(0, Math.min(1, (t - n.t) / 120, (n.t + n.ms - t) / 180));
/** Masque une zone : réduite à quelques pavés puis étalée ; l'original ne peut pas être relu. Jamais de fondu : la zone est couverte dès la première image. */
let small: OffscreenCanvas | null = null;
function mask(g: G, x: number, y: number, w: number, h: number, u: number) {
  const m = g.getTransform(), W = g.canvas.width, H = g.canvas.height, x0 = Math.max(0, Math.floor(x * m.a)), y0 = Math.max(0, Math.floor(y * m.d)), x1 = Math.min(W, Math.ceil((x + w) * m.a)), y1 = Math.min(H, Math.ceil((y + h) * m.d)); if (x1 <= x0 || y1 <= y0) return; const cell = Math.max(6, u * 0.9 * m.a), cw = Math.max(1, Math.round((x1 - x0) / cell)), ch = Math.max(1, Math.round((y1 - y0) / cell)); small ??= new OffscreenCanvas(1, 1);
  small.width = cw; small.height = ch; const s = small.getContext('2d')!; s.imageSmoothingEnabled = true; s.imageSmoothingQuality = 'high'; s.drawImage(g.canvas as CanvasImageSource, x0, y0, x1 - x0, y1 - y0, 0, 0, cw, ch); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(small, x0, y0, x1 - x0, y1 - y0); g.restore();
}
function arrow(g: G, x1: number, y1: number, x2: number, y2: number, c: string, u: number, p: number) {
  const L = Math.hypot(x2 - x1, y2 - y1); if (L < 1) return; const l = Math.max(u * 1.2, L * (0.4 + 0.6 * p)), a = Math.atan2(y2 - y1, x2 - x1), t = Math.max(4, u * 0.36), H = Math.min(l, u * 1.7), h = H * 0.62; g.translate(x1, y1); g.rotate(a); const path = () => { g.beginPath(); g.moveTo(0, -t / 2); g.lineTo(l - H, -t / 2); g.lineTo(l - H, -h); g.lineTo(l, 0); g.lineTo(l - H, h); g.lineTo(l - H, t / 2); g.lineTo(0, t / 2); g.closePath(); };
  path(); g.lineJoin = 'round'; g.lineWidth = Math.max(3, u * 0.24); g.strokeStyle = '#ffffff'; g.stroke(); g.fillStyle = c; g.fill(); g.rotate(-a); g.translate(-x1, -y1);
}
function caption(g: G, f: VideoFile, text: string, u: number): number {
  g.save(); g.font = `600 ${Math.round(u * 1.15)}px "Atkinson Hyperlegible Next", "Segoe UI", sans-serif`; g.textBaseline = 'middle'; g.textAlign = 'center'; const L = wrap(g, text, f.w * 0.8), lh = u * 1.5, w = Math.max(...L.map(l => g.measureText(l).width)) + u * 1.2, h = L.length * lh + u * 0.5, y = f.h - h - u * 0.9; g.fillStyle = '#000000d9'; box(g, (f.w - w) / 2, y, w, h, u * 0.25); g.fill(); g.fillStyle = '#ffffff'; L.forEach((l, i) => g.fillText(l, f.w / 2, y + u * 0.25 + lh * (i + 0.5))); g.restore(); return h + u * 0.4;
}
function wrap(g: G, text: string, max: number): string[] { const lines: string[] = []; for (const p of text.split('\n')) { let l = ''; for (const w of p.split(' ')) { const x = l ? l + ' ' + w : w; if (l && g.measureText(x).width > max) { lines.push(l); l = w; } else l = x; } lines.push(l); } return lines; }
/** Moment ajouté : carton de titre, image ou séquence vidéo, à la taille de la vidéo. */
export function paintHold(g: G, f: VideoFile, h: Hold, pic: Pic | null, cue?: string) {
  const W = f.w, H = f.h; g.fillStyle = h.kind === 'title' ? f.color : '#101a1c'; g.fillRect(0, 0, W, H); if (h.kind !== 'title') { if (pic) place(g, pic, 0, 0, W, H, { crop: h.crop, turn: h.turn }); if (cue) caption(g, f, cue, Math.max(12, Math.min(W, H * 1.6) / 46)); return; }
  const [a, ...r] = (h.text ?? '').split('\n'), S = Math.min(W, H * 1.6), F = '"Atkinson Hyperlegible Next", "Segoe UI", sans-serif'; g.save(); g.fillStyle = inkOn(f.color); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${Math.round(S / 17)}px ${F}`; const A = wrap(g, a, W * 0.84); g.font = `400 ${Math.round(S / 32)}px ${F}`; const B = r.length ? wrap(g, r.join('\n'), W * 0.84) : [], la = S / 14, lb = S / 24, all = A.length * la + (B.length ? S / 40 + B.length * lb : 0); let y = (H - all) / 2; g.font = `700 ${Math.round(S / 17)}px ${F}`; for (const l of A) { g.fillText(l, W / 2, y + la / 2); y += la; } y += S / 40; g.font = `400 ${Math.round(S / 32)}px ${F}`; for (const l of B) { g.fillText(l, W / 2, y + lb / 2); y += lb; } g.restore();
}
/** Mélange avec l'image d'avant ; `p` : 0 au début de la transition, 1 à la fin. `g` porte déjà la nouvelle image. */
export function blend(g: G, prev: CanvasImageSource, kind: TransKind, p: number) {
  const W = g.canvas.width, H = g.canvas.height; if (p >= 1 || kind === 'none') return; g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  if (kind === 'fade') { g.globalAlpha = 1 - p; g.drawImage(prev, 0, 0, W, H); } else if (kind === 'wipe') { const x = Math.round(p * W); g.beginPath(); g.rect(x, 0, W - x, H); g.clip(); g.drawImage(prev, 0, 0, W, H); } else if (kind === 'push') { const x = Math.round(ease(p) * W); g.drawImage(g.canvas as CanvasImageSource, W - x, 0); g.drawImage(prev, -x, 0, W, H); } else { if (p < 0.5) g.drawImage(prev, 0, 0, W, H); veil(g, kind === 'white' ? '#ffffff' : '#000000', p < 0.5 ? p * 2 : 2 - p * 2); } g.restore();
}
export function veil(g: G, c: string, a: number) { if (a <= 0) return; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = Math.min(1, a); g.fillStyle = c; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.restore(); }
/** Fondu d'ouverture et de fermeture : opacité du voile noir. */
export const edgeVeil = (f: VideoFile, t: number, total: number) => Math.max(0, f.fade.in > 0 ? 1 - t / f.fade.in : 0, f.fade.out > 0 ? 1 - (total - t) / f.fade.out : 0);
function label(g: G, f: VideoFile, n: Note, u: number, color: string, lift: number) {
  g.font = `600 ${Math.round(u * 1.05)}px "Atkinson Hyperlegible Next", "Segoe UI", sans-serif`; g.textBaseline = 'middle'; g.textAlign = 'center'; const lines = wrap(g, n.text, f.w * 0.6);
  const lh = u * 1.4, w = Math.max(...lines.map(l => g.measureText(l).width)) + u * 1.4, h = lines.length * lh + u * 0.7, cx = n.x === undefined ? f.w / 2 : n.x * f.w, cy = n.y === undefined ? f.h - h / 2 - u * 1.6 - lift : n.y * f.h + (n.kind === 'click' ? u * 2.4 + h / 2 : 0), x = Math.max(u * 0.4, Math.min(f.w - w - u * 0.4, cx - w / 2)), y0 = Math.min(cy - h / 2, f.h - h - u * 0.4), y = n.kind === 'click' && y0 < cy - h / 2 - 1 ? n.y! * f.h - u * 2.4 - h : Math.max(u * 0.4, y0);
  g.fillStyle = color; box(g, x, y, w, h, u * 0.4); g.fill(); g.lineWidth = Math.max(1.5, u * 0.09); g.strokeStyle = '#ffffff'; g.stroke(); g.fillStyle = inkOn(color); lines.forEach((l, i) => g.fillText(l, x + w / 2, y + u * 0.35 + lh * (i + 0.5)));
}
