// Une image du montage : même dessin pour l'aperçu et pour l'export.
import { inkOn, viewAt, type Pic, type View } from './paint';
import { assetOf, cuesOf, endOf, fitW, onTrack, poseAt, srcAt, type Clip, type Montage, type Move } from './montage';
type G = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type FrameSource = (c: Clip, ms: number) => Pic | null;
const FONT = '"Atkinson Hyperlegible Next", "Segoe UI", sans-serif', ease = (p: number) => { const q = Math.max(0, Math.min(1, p)); return q * q * (3 - 2 * q); };
/** Unité de dessin : l'épaisseur des traits et la taille des textes suivent celle de la vidéo. */
export const unitOf = (m: Montage) => Math.max(12, Math.min(m.w, m.h * 1.6) / 46);
/** Clip suivi sans interruption par `c` sur sa piste. */
export function before(m: Montage, c: Clip): Clip | undefined { let b: Clip | undefined; for (const x of m.clips) if (x.tr === c.tr && x !== c && Math.abs(endOf(x) - c.t) < 60 && x.t < c.t && (!b || x.t > b.t)) b = x; return b; }
/** Instant du fichier à montrer ; passé la fin du clip, le fichier continue tant qu'il le peut. */
export function frameAt(m: Montage, c: Clip, t: number): number { const a = assetOf(m, c); return Math.max(0, Math.min((a?.ms || Infinity) - 1, srcAt(c, t))); }
/** Tout ce qui est visible à l'instant `t`, du fond vers le dessus, avec le clip qui s'efface quand une transition est en cours. */
export function activeAt(m: Montage, t: number): { c: Clip; prev?: Clip; p: number }[] {
  const by = new Map<string, Clip[]>(); for (const c of m.clips) if (t >= c.t && t < endOf(c)) by.set(c.tr, [...(by.get(c.tr) ?? []), c]); const o: { c: Clip; prev?: Clip; p: number }[] = [];
  for (const T of [...m.tracks].reverse()) { if (T.kind !== 'visual' || T.off) continue; for (const c of by.get(T.id) ?? []) { if (c.off || c.kind === 'zoom') continue; const d = c.trans && c.trans.kind !== 'none' ? c.trans.ms : 0; o.push(d > 0 && t < c.t + d ? { c, prev: before(m, c), p: (t - c.t) / d } : { c, p: 1 }); } } return o;
}
const ALL: View = { x: 0.5, y: 0.5, k: 1 };
/** Cadrage des clips d'une piste : les zooms posés sur les pistes du dessus. */
export function viewOf(m: Montage, tr: string, t: number, skip = ''): View { let v = ALL; for (const T of m.tracks) { if (T.id === tr) break; if (T.kind !== 'visual' || T.off) continue; const z = onTrack(m, T.id).filter(c => c.kind === 'zoom' && !c.off && c.id !== skip); if (!z.length) continue; const a = viewAt(z.map(c => ({ id: c.id, t: c.t, ms: c.ms, x: c.x ?? 0.5, y: c.y ?? 0.5, k: c.zk ?? 2 })), t); if (a.k !== 1) v = { k: v.k * a.k, x: a.x + (v.x - 0.5) / a.k, y: a.y + (v.y - 0.5) / a.k }; } return v; }
export const viewPoint = (v: View, x: number, y: number): [number, number] => [(x - v.x) * v.k + 0.5, (y - v.y) * v.k + 0.5];
export const viewBack = (v: View, x: number, y: number): [number, number] => [(x - 0.5) / v.k + v.x, (y - 0.5) / v.k + v.y];

export function paintScene(g: G, m: Montage, t: number, src: FrameSource, o: { cues?: boolean; skip?: string } = {}) {
  const W = m.w, H = m.h, base = g.getTransform(); g.fillStyle = m.bg; g.fillRect(0, 0, W, H); const views = new Map<string, View>();
  for (const { c, prev, p } of activeAt(m, t)) {
    let v = views.get(c.tr); if (!v) { v = viewOf(m, c.tr, t, o.skip); views.set(c.tr, v); } g.save(); if (v.k !== 1) { g.translate(W / 2, H / 2); g.scale(v.k, v.k); g.translate(-v.x * W, -v.y * H); }
    const one = (x: Clip, a = 1, at = t) => { g.save(); drawClip(g, m, x, at, src, a); g.restore(); }, old = () => { if (prev) one(prev, 1, t); }, T = p < 1 ? c.trans!.kind : 'none', e = ease(p);
    if (T === 'none') one(c); else if (T === 'fade') { old(); one(c, p); } else if (T === 'black' || T === 'white') { if (p < 0.5) old(); else one(c); g.save(); g.setTransform(base); g.globalAlpha = p < 0.5 ? p * 2 : 2 - p * 2; g.fillStyle = T === 'white' ? '#ffffff' : '#000000'; g.fillRect(0, 0, W, H); g.restore(); }
    else if (T === 'wipe') { old(); g.save(); g.beginPath(); g.rect(0, 0, W * p, H); g.clip(); one(c); g.restore(); } else if (T === 'iris') { old(); g.save(); g.beginPath(); g.arc(W / 2, H / 2, (Math.hypot(W, H) / 2) * e, 0, 7); g.clip(); one(c); g.restore(); }
    else if (T === 'push') { g.save(); g.translate(-W * e, 0); old(); g.restore(); g.save(); g.translate(W * (1 - e), 0); one(c); g.restore(); } else if (T === 'slide') { old(); g.save(); g.translate(W * (1 - e), 0); one(c); g.restore(); }
    else { old(); g.save(); g.translate(W / 2, H / 2); g.scale(0.6 + 0.4 * e, 0.6 + 0.4 * e); g.translate(-W / 2, -H / 2); one(c, p); g.restore(); } g.restore();
  }
  if (o.cues !== false) { const q = cuesOf(m).filter(c => t >= c.start - 0.5 && t < c.end); if (q.length) caption(g, m, q.map(c => c.text).join('\n')); }
}
/** Opacité due aux fondus et décalage des effets d'entrée et de sortie. */
function stage(g: G, m: Montage, c: Clip, d: number, cx: number, cy: number): number {
  let a = 1; if (c.fin && d < c.fin) a *= d / c.fin; if (c.fout && c.ms - d < c.fout) a *= Math.max(0, (c.ms - d) / c.fout); const one = (k: Move | undefined, p: number) => { if (!k || k === 'none' || p >= 1) return; const e = ease(p), q = 1 - e; a *= k === 'pop' ? Math.min(1, p * 3) : e; if (k === 'rise') g.translate(0, m.h * 0.08 * q); else if (k === 'left') g.translate(-m.w * 0.12 * q, 0); else if (k === 'zoom' || k === 'pop') { const s = k === 'zoom' ? 0.7 + 0.3 * e : p < 0.7 ? 0.4 + 0.7 * ease(p / 0.7) : 1.1 - 0.1 * ease((p - 0.7) / 0.3); g.translate(cx, cy); g.scale(s, s); g.translate(-cx, -cy); } };
  const E = Math.min(450, c.ms / 2); one(c.enter, d / E); one(c.leave, (c.ms - d) / E); return Math.max(0, Math.min(1, a));
}
/** Place d'un clip à l'image, en pixels de la vidéo : centre, taille, rotation. */
export interface Box { x: number; y: number; w: number; h: number; rot: number }
export function boxOf(g: G, m: Montage, c: Clip, t: number, src?: FrameSource): Box | null {
  const W = m.w, H = m.h, u = unitOf(m), P = poseAt(c, t - c.t);
  if (c.kind === 'media') { const a = assetOf(m, c), k = c.crop ?? { w: 1, h: 1 }, pic = !a?.w ? src?.(c, frameAt(m, c, t)) : null, aw = a?.w ?? pic?.w ?? 16, ah = a?.h ?? pic?.h ?? 9, side = ((c.turn ?? 0) / 90) % 2 === 1, w0 = aw * k.w, h0 = ah * k.h, r = c.shape ? 1 : side ? h0 / w0 : w0 / h0, w = (P.w < 0 ? (a?.w ? fitW(m, c) : Math.min(1, (r * H) / W)) : P.w) * W; return { x: P.x * W, y: P.y * H, w, h: w / r, rot: P.rot }; }
  if (c.kind === 'title') return { x: W / 2, y: H / 2, w: W, h: H, rot: 0 }; if (c.kind === 'cue' || c.kind === 'zoom') return null; if (c.kind === 'arrow' || c.kind === 'line') return { x: ((c.x! + c.x2!) / 2) * W, y: ((c.y! + c.y2!) / 2) * H, w: Math.abs(c.x! - c.x2!) * W, h: Math.abs(c.y! - c.y2!) * H, rot: 0 };
  if (['box', 'oval', 'mark', 'spot', 'blur'].includes(c.kind)) return { x: P.x * W, y: P.y * H, w: (P.w < 0 ? c.w ?? 0.3 : P.w) * W, h: (c.h ?? 0.2) * H * (P.w > 0 && c.w ? P.w / c.w : 1), rot: P.rot }; if (c.kind === 'click') return { x: P.x * W, y: P.y * H, w: u * 4, h: u * 4, rot: 0 }; if (c.kind === 'num') { const s = u * 2.6 * (c.size ?? 1); return { x: P.x * W, y: P.y * H, w: s, h: s, rot: P.rot }; }
  const l = lay(g, m, c); return { x: P.x * W, y: (c.y === undefined && !c.keys ? 1 - (l.h / 2 + u * 1.6) / H : P.y) * H, w: l.w, h: l.h, rot: P.rot };
}
const fontOf = (c: Clip, px: number, bold = c.bold !== false) => `${c.italic ? 'italic ' : ''}${bold ? 700 : 400} ${Math.round(px)}px ${c.font ? `"${c.font.replace(/["\\]/g, '')}", ` : ''}${FONT}`;
function wrap(g: G, text: string, max: number): string[] { const lines: string[] = []; for (const p of text.split('\n')) { let l = ''; for (const w of p.split(' ')) { const x = l ? l + ' ' + w : w; if (l && g.measureText(x).width > max) { lines.push(l); l = w; } else l = x; } lines.push(l); } return lines; }
function lay(g: G, m: Montage, c: Clip) { const u = unitOf(m), px = u * 1.1 * (c.size ?? 1); g.save(); g.font = fontOf(c, px); const lines = wrap(g, c.text || ' ', (c.w ?? 0.6) * m.w), lh = px * 1.32, w = Math.max(px, ...lines.map(l => g.measureText(l).width)) + px * 1.3, h = lines.length * lh + px * 0.66; g.restore(); return { lines, lh, w, h, px }; }

function drawClip(g: G, m: Montage, c: Clip, t: number, src: FrameSource, alpha: number) {
  const W = m.w, H = m.h, u = unitOf(m), d = Math.max(0, t - c.t), col = c.color ?? m.color;
  if (c.kind === 'blur') { const b = boxOf(g, m, c, t)!; mask(g, b, u); return; }
  if (c.kind === 'spot') { const b = boxOf(g, m, c, t)!; g.globalAlpha = 0.62 * alpha * Math.max(0, Math.min(1, d / 200, (c.ms - d) / 200)); g.fillStyle = '#000'; g.beginPath(); g.rect(-W, -H, W * 3, H * 3); g.roundRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, u * 0.4); g.fill('evenodd'); return; }
  if (c.kind === 'title') { const a = stage(g, m, c, d, W / 2, H / 2); g.globalAlpha = alpha * a; title(g, m, c); return; }
  const pic = c.kind === 'media' ? src(c, frameAt(m, c, t)) : null; if (c.kind === 'media' && !pic) return; const b = boxOf(g, m, c, t, src); if (!b) return; const P = poseAt(c, d), note = c.kind !== 'media'; let a = stage(g, m, c, d, b.x, b.y) * alpha * Math.max(0, Math.min(1, P.op)); if (note && !c.enter) a *= Math.max(0, Math.min(1, d / 120)); if (note && !c.leave) a *= Math.max(0, Math.min(1, (c.ms - d) / 180)); if (a <= 0) return; g.globalAlpha = a;
  if (b.rot) { g.translate(b.x, b.y); g.rotate((b.rot * Math.PI) / 180); g.translate(-b.x, -b.y); } const X = b.x - b.w / 2, Y = b.y - b.h / 2;
  if (c.kind === 'media') {
    const rad = c.shape === 'round' ? b.w / 2 : (c.radius ?? 0) * Math.min(b.w, b.h), path = () => { g.beginPath(); g.roundRect(X, Y, b.w, b.h, rad); }, L = c.look; if (c.shadow) { g.save(); g.shadowColor = '#000000a0'; g.shadowBlur = u * 1.4 * Math.abs(g.getTransform().a); g.shadowOffsetY = u * 0.35 * Math.abs(g.getTransform().d); g.fillStyle = '#000'; path(); g.fill(); g.restore(); }
    g.save(); if (rad || c.shape) { path(); g.clip(); } if (L) { const f = [L.bright !== undefined && `brightness(${1 + L.bright})`, L.contrast !== undefined && `contrast(${1 + L.contrast})`, L.sat !== undefined && `saturate(${1 + L.sat})`, L.hue ? `hue-rotate(${L.hue}deg)` : '', L.gray ? `grayscale(${L.gray})` : '', L.blur ? `blur(${L.blur * u * Math.abs(g.getTransform().a)}px)` : ''].filter(Boolean).join(' '); if (f) g.filter = f; }
    const k = c.crop ?? { x: 0, y: 0, w: 1, h: 1 }, p = c.chroma ? key(c, pic!) : pic!; let sx = p.w * k.x, sy = p.h * k.y, sw = p.w * k.w, sh = p.h * k.h; if (c.shape) { const s = Math.min(sw, sh); sx += (sw - s) / 2; sy += (sh - s) / 2; sw = sh = s; } const side = ((c.turn ?? 0) / 90) % 2 === 1, dw = side ? b.h : b.w, dh = side ? b.w : b.h; g.translate(b.x, b.y); if (c.turn) g.rotate((c.turn * Math.PI) / 180); if (c.flip) g.scale(-1, 1); g.drawImage(p.img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh); g.restore(); if (c.border) { g.lineWidth = Math.max(2, u * 0.12 * c.border); g.strokeStyle = col; path(); g.stroke(); } return;
  }
  if (c.kind === 'click') { const q = Math.min(1, d / 450), r = u * (0.7 + q * 0.9); g.lineWidth = Math.max(3, u * 0.2); g.strokeStyle = '#ffffff'; g.beginPath(); g.arc(b.x, b.y, r + g.lineWidth * 0.7, 0, 7); g.stroke(); g.strokeStyle = col; g.beginPath(); g.arc(b.x, b.y, r, 0, 7); g.stroke(); g.globalAlpha = a * 0.3 * (1 - Math.min(1, d / c.ms)); g.fillStyle = col; g.fill(); g.globalAlpha = a; if (c.text?.trim()) tag(g, m, c, b.x, b.y + u * 2.4, col, true); return; }
  if (c.kind === 'arrow' || c.kind === 'line') { const x1 = c.x2! * W, y1 = c.y2! * H; g.save(); arrow(g, x1, y1, c.x! * W, c.y! * H, col, u * (c.size ?? 1), c.keys ? 1 : Math.min(1, d / 300), c.kind === 'line'); g.restore(); if (c.text?.trim()) tag(g, m, c, x1, y1, col); return; }
  if (c.kind === 'mark') { g.globalAlpha = a * 0.38; g.fillStyle = c.color ?? '#ffd400'; g.fillRect(X, Y, b.w, b.h); return; }
  if (c.kind === 'box' || c.kind === 'oval') { const path = () => { g.beginPath(); if (c.kind === 'box') g.roundRect(X, Y, b.w, b.h, Math.min(u * 0.4, b.w / 2, b.h / 2)); else g.ellipse(b.x, b.y, b.w / 2, b.h / 2, 0, 0, 7); }, z = c.size ?? 1; if (c.bg) { path(); g.fillStyle = c.bg; g.fill(); } path(); g.lineWidth = Math.max(5, u * 0.42 * z); g.strokeStyle = '#ffffff'; g.stroke(); path(); g.lineWidth = Math.max(3, u * 0.24 * z); g.strokeStyle = col; g.stroke(); if (c.text?.trim()) tag(g, m, c, b.x, b.y + b.h / 2 + u * 1.5, col); return; }
  if (c.kind === 'num') { g.fillStyle = col; g.beginPath(); g.arc(b.x, b.y, b.w / 2, 0, 7); g.fill(); g.lineWidth = Math.max(2, b.w * 0.06); g.strokeStyle = '#ffffff'; g.stroke(); g.fillStyle = c.ink ?? inkOn(col); g.font = fontOf(c, b.w * 0.56); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText((c.text ?? '1').slice(0, 3), b.x, b.y + b.w * 0.03); return; }
  // texte, raccourci
  const l = lay(g, m, c), bg = c.bg === undefined ? (c.kind === 'key' || c.kind === 'text' ? col : '') : c.bg; if (bg) { g.fillStyle = bg; g.beginPath(); g.roundRect(X, Y, b.w, b.h, l.px * 0.36); g.fill(); if (c.kind === 'key' || c.bg === undefined) { g.lineWidth = Math.max(1.5, u * 0.09); g.strokeStyle = '#ffffff'; g.stroke(); } }
  g.font = fontOf(c, l.px); g.textBaseline = 'middle'; g.textAlign = c.align ?? 'center'; g.fillStyle = c.ink ?? (bg ? inkOn(bg) : '#ffffff'); if (!bg) { g.shadowColor = '#000000b0'; g.shadowBlur = l.px * 0.25 * Math.abs(g.getTransform().a); } const tx = c.align === 'left' ? X + l.px * 0.65 : c.align === 'right' ? X + b.w - l.px * 0.65 : b.x; l.lines.forEach((s, i) => g.fillText(s, tx, Y + l.px * 0.33 + l.lh * (i + 0.5)));
}
/** Étiquette posée sous un repère, gardée dans l'image. */
function tag(g: G, m: Montage, c: Clip, x: number, y: number, col: string, up = false) { const u = unitOf(m), l = lay(g, m, { ...c, w: 0.5, size: 1 }), cx = Math.max(l.w / 2 + u * 0.4, Math.min(m.w - l.w / 2 - u * 0.4, x)); let cy = up ? y + l.h / 2 : y; if (cy + l.h / 2 > m.h - u * 0.4) cy = up ? y - u * 4.8 - l.h / 2 : m.h - l.h / 2 - u * 0.4; g.fillStyle = col; g.beginPath(); g.roundRect(cx - l.w / 2, cy - l.h / 2, l.w, l.h, u * 0.4); g.fill(); g.lineWidth = Math.max(1.5, u * 0.09); g.strokeStyle = '#ffffff'; g.stroke(); g.fillStyle = c.ink ?? inkOn(col); g.font = fontOf(c, l.px); g.textAlign = 'center'; g.textBaseline = 'middle'; l.lines.forEach((s, i) => g.fillText(s, cx, cy - l.h / 2 + l.px * 0.33 + l.lh * (i + 0.5))); }
function arrow(g: G, x1: number, y1: number, x2: number, y2: number, col: string, u: number, p: number, line: boolean) {
  const L = Math.hypot(x2 - x1, y2 - y1); if (L < 1) return; const l = Math.max(u * 1.2, L * (0.4 + 0.6 * p)), t = Math.max(4, u * 0.36), H = line ? 0 : Math.min(l, u * 1.7), h = H * 0.62; g.translate(x1, y1); g.rotate(Math.atan2(y2 - y1, x2 - x1)); g.beginPath(); g.moveTo(0, -t / 2); g.lineTo(l - H, -t / 2); if (!line) { g.lineTo(l - H, -h); g.lineTo(l, 0); g.lineTo(l - H, h); } g.lineTo(l - H, t / 2); g.lineTo(0, t / 2); g.closePath(); g.lineJoin = 'round'; g.lineWidth = Math.max(3, u * 0.24); g.strokeStyle = '#ffffff'; g.stroke(); g.fillStyle = col; g.fill();
}
function title(g: G, m: Montage, c: Clip) {
  const W = m.w, H = m.h, bg = c.bg ?? m.color; if (bg) { g.fillStyle = bg; g.fillRect(0, 0, W, H); } const [a, ...r] = (c.text ?? '').split('\n'), z = c.size ?? 1, S = Math.min(W, H * 1.6) * z, al = c.align ?? 'center', x = al === 'left' ? W * 0.08 : al === 'right' ? W * 0.92 : W / 2; g.fillStyle = c.ink ?? (bg ? inkOn(bg) : '#ffffff'); g.textAlign = al; g.textBaseline = 'middle'; g.font = fontOf(c, S / 17); const A = wrap(g, a, W * 0.84); g.font = fontOf(c, S / 32, false); const B = r.length ? wrap(g, r.join('\n'), W * 0.84) : [], la = S / 14, lb = S / 24; let y = (H - A.length * la - (B.length ? S / 40 + B.length * lb : 0)) / 2; g.font = fontOf(c, S / 17); for (const l of A) { g.fillText(l, x, y + la / 2); y += la; } y += S / 40; g.font = fontOf(c, S / 32, false); for (const l of B) { g.fillText(l, x, y + lb / 2); y += lb; }
}
function caption(g: G, m: Montage, text: string) {
  const s = m.cueStyle, u = unitOf(m) * s.size; g.save(); g.font = `600 ${Math.round(u * 1.15)}px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'center'; const L = wrap(g, text, m.w * 0.8), lh = u * 1.5, w = Math.max(...L.map(l => g.measureText(l).width)) + u * 1.2, h = L.length * lh + u * 0.5, y = s.pos === 'top' ? u * 0.9 : m.h - h - u * 0.9; g.fillStyle = '#000000'; g.globalAlpha = s.bg; g.beginPath(); g.roundRect((m.w - w) / 2, y, w, h, u * 0.25); g.fill(); g.globalAlpha = 1; g.fillStyle = s.ink; if (s.bg < 0.4) { g.shadowColor = '#000'; g.shadowBlur = u * 0.3 * Math.abs(g.getTransform().a); } L.forEach((l, i) => g.fillText(l, m.w / 2, y + u * 0.25 + lh * (i + 0.5))); g.restore();
}
/** Zone masquée : réduite à quelques pavés puis étalée, l'original ne peut pas être relu. Jamais de fondu : elle est couverte dès la première image. */
let small: OffscreenCanvas | null = null;
function mask(g: G, b: Box, u: number) {
  const m = g.getTransform(), P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const x = b.x + (i * b.w) / 2, y = b.y + (j * b.h) / 2; return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; }), x0 = Math.max(0, Math.floor(Math.min(...P.map(p => p[0])))), y0 = Math.max(0, Math.floor(Math.min(...P.map(p => p[1])))), x1 = Math.min(g.canvas.width, Math.ceil(Math.max(...P.map(p => p[0])))), y1 = Math.min(g.canvas.height, Math.ceil(Math.max(...P.map(p => p[1])))); if (x1 <= x0 || y1 <= y0) return;
  const cell = Math.max(6, u * 0.9 * Math.abs(m.a)), cw = Math.max(1, Math.round((x1 - x0) / cell)), ch = Math.max(1, Math.round((y1 - y0) / cell)); small ??= new OffscreenCanvas(1, 1); small.width = cw; small.height = ch; const s = small.getContext('2d')!; s.imageSmoothingQuality = 'high'; s.drawImage(g.canvas as CanvasImageSource, x0, y0, x1 - x0, y1 - y0, 0, 0, cw, ch); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.imageSmoothingEnabled = true; g.drawImage(small, x0, y0, x1 - x0, y1 - y0); g.restore();
}
/** Fond uni rendu transparent : écart de couleur, sans tenir compte de la lumière. */
const keyed = new Map<string, OffscreenCanvas>();
function key(c: Clip, p: Pic): Pic {
  const k = Math.min(1, 960 / p.w), w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k)); let o = keyed.get(c.id); if (!o) { if (keyed.size > 6) keyed.delete(keyed.keys().next().value!); o = new OffscreenCanvas(w, h); keyed.set(c.id, o); } if (o.width !== w || o.height !== h) { o.width = w; o.height = h; } const g = o.getContext('2d', { willReadFrequently: true })!; g.clearRect(0, 0, w, h); g.drawImage(p.img, 0, 0, w, h); const D = g.getImageData(0, 0, w, h), d = D.data, q = c.chroma!, [r0, g0, b0] = [1, 3, 5].map(i => parseInt(q.color.slice(i, i + 2), 16)), U = (r: number, v: number, b: number) => -0.169 * r - 0.331 * v + 0.5 * b, V = (r: number, v: number, b: number) => 0.5 * r - 0.419 * v - 0.081 * b, u0 = U(r0, g0, b0), v0 = V(r0, g0, b0), a = q.tol * 110, s = Math.max(1, q.soft * 80), green = g0 > r0 && g0 > b0;
  for (let i = 0; i < d.length; i += 4) { const e = Math.hypot(U(d[i], d[i + 1], d[i + 2]) - u0, V(d[i], d[i + 1], d[i + 2]) - v0); if (e < a + s) { d[i + 3] = e <= a ? 0 : Math.round((255 * (e - a)) / s); if (green) d[i + 1] = Math.min(d[i + 1], Math.max(d[i], d[i + 2])); } } g.putImageData(D, 0, 0); return { img: o, w, h };
}
