// Morphose (F-027, I-06) : objets appariés entre la diapositive quittée et celle qui arrive, puis déplacés, tournés, agrandis, recolorés.
// Appariement : noms « !! » d'abord (jamais avec un nom sans « !! »), puis même identité, même contenu, même nom ; à égalité, le plus proche.
import type { RenderedNode, RenderedSlide } from '@loriot/render';
import type { SceneNode, Transition } from '@loriot/model-types';

export interface MorphPair { from: string; to: string }
interface Item { id: string; kind: string; name: string; key: string; text: string; look: string; x: number; y: number }
const short = (id: string) => id.replace(/^[^/]*\//, '');
const textOf = (n: SceneNode) => ('text' in n && n.text ? n.text.paragraphs.map(p => p.runs.map(r => r.text).join('')).join('\n').trim() : '');
const lookOf = (n: SceneNode) => (n.kind === 'picture' ? 'i:' + n.image : n.kind === 'media' ? 'm:' + n.media : 'geometry' in n && n.geometry ? 'g:' + JSON.stringify(n.geometry) : '');
export const morphItem = (rn: Pick<RenderedNode, 'id' | 'node' | 'box'>): Item => ({ id: rn.id, kind: rn.node.kind, name: rn.node.name ?? '', key: short(rn.id), text: textOf(rn.node), look: lookOf(rn.node), x: rn.box.x + rn.box.w / 2, y: rn.box.y + rn.box.h / 2 });
export function pairItems(a: Item[], b: Item[]): MorphPair[] {
  const left = new Set(a), right = new Set(b), out: MorphPair[] = [], forced = (i: Item) => i.name.startsWith('!!');
  const pass = (same: (x: Item, y: Item) => boolean) => { const c: [number, Item, Item][] = []; for (const x of left) for (const y of right) if (x.kind === y.kind && forced(x) === forced(y) && same(x, y)) c.push([Math.hypot(x.x - y.x, x.y - y.y), x, y]); c.sort((p, q) => p[0] - q[0]); for (const [, x, y] of c) if (left.has(x) && right.has(y)) { left.delete(x); right.delete(y); out.push({ from: x.id, to: y.id }); } };
  pass((x, y) => forced(x) && x.name === y.name); const free = (f: (x: Item, y: Item) => boolean) => pass((x, y) => !forced(x) && f(x, y));
  free((x, y) => x.key === y.key && x.name === y.name); free((x, y) => x.text !== '' && x.text === y.text && x.look === y.look); free((x, y) => x.text !== '' && x.text === y.text); free((x, y) => x.kind === 'picture' && x.look === y.look); free((x, y) => x.name !== '' && x.name === y.name && x.look === y.look);
  return out;
}

/** Courbe et fondus relevés sur un film exporté par PowerPoint (écart moyen 0.7 % du trajet). */
export const MORPH_EASE = 'cubic-bezier(0.25, 0.0, 0.3, 0.95)';
const n2 = (v: number) => +v.toFixed(3);
const leaves = (r: RenderedSlide) => [...r.nodes.values()].filter(x => x.node.kind !== 'group' && x.node.kind !== 'diagram' && !x.id.includes('#'));
/** Visible à cet instant : ni masqué, ni sorti, ni pas encore entré. */
const seen = (x: RenderedNode) => { if (x.node.hidden) return false; for (let e: HTMLElement | null = x.c; e && !e.classList.contains('lrt-slide'); e = e.parentElement) { const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.01) return false; } return true; };
const alone = (x: RenderedNode) => { let e = x.outer.parentElement; while (e && !e.classList.contains('lrt-slide')) { if (e.classList.contains('lo') && e.style.transform) return false; e = e.parentElement; } return true; };   // groupe tourné ou retourné : fondu
interface Tok { t: string; x: number; y: number; w: number; h: number; run: HTMLElement; used?: boolean }
/** Mots (ou signes) affichés, avec leur place dans la diapositive. */
function tokens(x: RenderedNode, root: HTMLElement, width: number, chars: boolean): Tok[] {
  const o: Tok[] = [], R = root.getBoundingClientRect(), k = R.width / width || 1; for (const run of x.textRuns) { const w = document.createTreeWalker(run, NodeFilter.SHOW_TEXT); for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) for (const m of n.data.matchAll(chars ? /\S/gu : /\S+/gu)) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const b = g.getClientRects()[0]; if (b && b.width) o.push({ t: m[0], x: (b.left - R.left) / k, y: (b.top - R.top) / k, w: b.width / k, h: b.height / k, run }); } } return o;
}
/** Suites communes d'abord (l'ordre du texte est gardé), puis le même mot ailleurs, au plus près. */
export function matchTokens(a: { t: string; x: number; y: number }[], b: { t: string; x: number; y: number }[]): [number, number][] {
  const A = a.length, B = b.length, o: [number, number][] = [], ua = new Set<number>(), ub = new Set<number>(); if (A * B <= 4e6) { const d = Array.from({ length: A + 1 }, () => new Uint16Array(B + 1)); for (let i = A - 1; i >= 0; i--) for (let j = B - 1; j >= 0; j--) d[i][j] = a[i].t === b[j].t ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]); for (let i = 0, j = 0; i < A && j < B;) if (a[i].t === b[j].t) { o.push([i, j]); ua.add(i); ub.add(j); i++; j++; } else if (d[i + 1][j] >= d[i][j + 1]) i++; else j++; }
  b.forEach((y, j) => { if (ub.has(j)) return; let best = -1, q = Infinity; a.forEach((x, i) => { if (ua.has(i) || x.t !== y.t) return; const h = Math.hypot(x.x - y.x, x.y - y.y); if (h < q) { q = h; best = i; } }); if (best >= 0) { ua.add(best); ub.add(j); o.push([best, j]); } }); return o;
}

/** Prépare la morphose ; toutes les animations sont en pause, pilotées par l'horloge du moteur. `end` retire ce qui a été ajouté. */
export function bindMorph(a: RenderedSlide, b: RenderedSlide, tr: Transition, dur: number): { anims: Animation[]; end: () => void } {
  const anims: Animation[] = [], added: Element[] = [], W = b.widthPx, o = { duration: Math.max(1, dur), fill: 'both' as const }, mode = String(tr.options.option ?? 'byObject');
  const go = (e: Element, f: Keyframe[], ease = MORPH_EASE) => { const x = e.animate(f, { ...o, easing: ease }); x.pause(); anims.push(x); }, fade = (e: Element, i: number, j: number) => go(e, [{ opacity: String(i) }, { opacity: String(j) }], 'linear');
  // fond : celui de l'arrivée apparaît sous les objets de l'ancienne diapositive
  const bg = b.root.querySelector(':scope > .lrt-bg')!, old = a.root.querySelector(':scope > .lrt-bg')!; go(bg, [{ visibility: 'hidden' }, { visibility: 'hidden' }]); go(b.root, [{ backgroundColor: 'transparent' }, { backgroundColor: 'transparent' }]);
  const copy = bg.cloneNode(true) as SVGSVGElement; for (const e of copy.querySelectorAll('[id]')) { const id = e.id + 'm'; for (const u of copy.querySelectorAll('[fill]')) if (u.getAttribute('fill') === `url(#${e.id})`) u.setAttribute('fill', `url(#${id})`); e.id = id; } old.after(copy); added.push(copy); fade(copy, 0, 1);
  const la = leaves(a).filter(seen), lb = leaves(b).filter(seen), done = new Set<string>(), born = new Set(lb.map(x => x.id));
  const layer = document.createElement('div'); layer.className = 'lrt-morph'; layer.setAttribute('aria-hidden', 'true'); layer.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:100000'; const jobs: (() => void)[] = [];
  const chars = mode === 'byChar', pairs = pairItems(la.map(morphItem), lb.map(morphItem)), places = new Map<string, [Tok[], Tok[]]>();   // mesuré avant que quoi que ce soit ne bouge
  for (const p of pairs) { const x = a.nodes.get(p.from)!, y = b.nodes.get(p.to)!; if (x.text && y.text) places.set(y.id, [tokens(x, a.root, a.widthPx, chars), tokens(y, b.root, W, chars)]); }
  for (const p of pairs) {
    const x = a.nodes.get(p.from)!, y = b.nodes.get(p.to)!; if (!alone(x) || !alone(y)) continue; done.add(x.id); born.delete(y.id); const nx = x.node, ny = y.node, A = x.box, B = y.box, dx = A.x + A.w / 2 - B.x - B.w / 2, dy = A.y + A.h / 2 - B.y - B.h / 2, kx = B.w > 0.5 && A.w > 0.5 ? A.w / B.w : 1, ky = B.h > 0.5 && A.h > 0.5 ? A.h / B.h : 1;
    let r0 = nx.xfrm.rot / 60000; const r1 = ny.xfrm.rot / 60000; while (r0 - r1 > 180) r0 -= 360; while (r0 - r1 < -180) r0 += 360; const flip = (n: SceneNode) => [n.xfrm.flipH ? -1 : 1, n.xfrm.flipV ? -1 : 1], [fx0, fy0] = flip(nx), [fx1, fy1] = flip(ny), T = (u: number, v: number, r: number, i: number, j: number) => `translate(${n2(u)}px, ${n2(v)}px) rotate(${n2(r)}deg) scale(${n2(i)}, ${n2(j)})`;
    go(y.outer, [{ transform: T(dx, dy, r0, fx0, fy0) }, { transform: T(0, 0, r1, fx1, fy1) }]);
    const same = lookOf(nx) === lookOf(ny), tx = textOf(nx), ty = textOf(ny); let cross = !same;
    if (same && (ny.kind === 'shape' || ny.kind === 'connector')) {
      const sv = y.c.querySelector(':scope > .lsvg, .lfx-b') as SVGElement | null; if (sv && (kx !== 1 || ky !== 1)) { sv.style.transformOrigin = `${n2(B.w / 2)}px ${n2(B.h / 2)}px`; go(sv, [{ transform: `scale(${n2(kx)}, ${n2(ky)})` }, { transform: 'none' }]); for (const e of y.strokeEls) { const v = e.getAttribute('vector-effect'); e.setAttribute('vector-effect', 'non-scaling-stroke'); jobs.push(() => (v === null ? e.removeAttribute('vector-effect') : e.setAttribute('vector-effect', v))); } }
      const plain = (e: Element | undefined, k: string) => { const v = e?.getAttribute(k); return v && !v.startsWith('url(') ? (v === 'none' ? 'rgba(0, 0, 0, 0)' : v) : null; }; const f0 = plain(x.fillEls[0], 'fill'), f1 = plain(y.fillEls[0], 'fill'), open = y.fillEls[0]?.getAttribute('fill') === 'none' && x.fillEls[0]?.getAttribute('fill') === 'none';
      if (f0 && f1) { if (f0 !== f1 && !open) for (const e of y.fillEls) go(e, [{ fill: f0 }, { fill: f1 }]); } else if (x.fillEls[0] && (nx as { fill?: unknown }).fill !== undefined && JSON.stringify((nx as { fill?: unknown }).fill) !== JSON.stringify((ny as { fill?: unknown }).fill)) cross = true;
      const s0 = plain(x.strokeEls[0], 'stroke'), s1 = plain(y.strokeEls[0], 'stroke'), w0 = x.strokeEls[0]?.getAttribute('stroke-width') ?? '0', w1 = y.strokeEls[0]?.getAttribute('stroke-width') ?? '0'; if (s0 && s1 && (s0 !== s1 || w0 !== w1)) for (const e of y.strokeEls) go(e, [{ stroke: s0, strokeWidth: w0 }, { stroke: s1, strokeWidth: w1 }]);
    } else if (same && ny.kind === 'picture') {
      const i0 = x.c.querySelector('img'), i1 = y.c.querySelector('img'), b1 = y.c.querySelector<HTMLElement>('.lpic'); if (b1 && (kx !== 1 || ky !== 1 || i0?.style.cssText !== i1?.style.cssText)) { const round = b1.style.clipPath && b1.style.clipPath !== 'none'; if (round) go(y.s, [{ transform: `scale(${n2(kx)}, ${n2(ky)})` }, { transform: 'none' }]); else { const c = (i: number, j: number, k: number, l: number) => ({ left: `${n2(i)}px`, top: `${n2(j)}px`, width: `${n2(k)}px`, height: `${n2(l)}px` }); go(b1, [c((B.w - A.w) / 2, (B.h - A.h) / 2, A.w, A.h), c(0, 0, B.w, B.h)]); if (i0 && i1) { const g = (e: HTMLElement) => ({ left: e.style.left, top: e.style.top, width: e.style.width, height: e.style.height }); go(i1, [g(i0), g(i1)]); } } }
    } else if (kx !== 1 || ky !== 1) go(y.s, [{ transform: `scale(${n2(kx)}, ${n2(ky)})` }, { transform: 'none' }]);
    if (!same && (kx !== 1 || ky !== 1)) go(y.s, [{ transform: `scale(${n2(kx)}, ${n2(ky)})` }, { transform: 'none' }]);
    // texte : mot à mot (ou signe à signe) quand il est droit ; sinon l'ancien s'efface dans le nouveau
    const flat = !nx.xfrm.rot && !ny.xfrm.rot && fx0 * fx1 * fy0 * fy1 === 1 && fx1 === 1 && fy1 === 1;
    if (!cross && x.text && y.text && (tx || ty)) { const free = mode === 'byWord' || mode === 'byChar'; if (flat && (tx === ty || free)) wordsOf(x, y); else if (tx !== ty || !flat) cross = true; } else if (!cross && !x.text !== !y.text) cross = true;
    if (!cross) go(x.outer, [{ visibility: 'hidden' }, { visibility: 'hidden' }]);
    else { fade(y.r, 0, 1); fade(x.outer, 1, 0); go(x.outer, [{ transform: T(0, 0, nx.xfrm.rot / 60000, fx0, fy0) }, { transform: T(-dx, -dy, nx.xfrm.rot / 60000 + (r1 - r0), fx0, fy0) }]); if (kx !== 1 || ky !== 1) go(x.s, [{ transform: 'none' }, { transform: `scale(${n2(1 / kx)}, ${n2(1 / ky)})` }]); }
  }
  function wordsOf(x: RenderedNode, y: RenderedNode) {
    const [ta, tb] = places.get(y.id)!; if (ta.length + tb.length > 1500) { fade(y.text!.root, 0, 1); return; }
    const put = (k: Tok) => { const s = document.createElement('span'), c = getComputedStyle(k.run); s.textContent = k.t; s.style.cssText = `position:absolute;white-space:pre;left:${n2(k.x)}px;top:${n2(k.y)}px;line-height:${n2(k.h)}px;transform-origin:0 0`; for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'textTransform', 'textDecorationLine', 'fontKerning', 'fontFeatureSettings'] as const) s.style[p] = c[p]; s.style.color = c.color; s.style.fill = c.color; layer.appendChild(s); return s; };
    const ua = new Set<number>(), ub = new Set<number>(); for (const [i, j] of matchTokens(ta, tb)) { ua.add(i); ub.add(j); const p = ta[i], q = tb[j], s = put(q), c = getComputedStyle(p.run).color, f = p.h / q.h || 1; go(s, [{ transform: `translate(${n2(p.x - q.x)}px, ${n2(p.y - q.y)}px) scale(${n2(f)})`, color: c }, { transform: 'none', color: s.style.color }]); }
    ta.forEach((k, i) => { if (!ua.has(i)) fade(put(k), 1, 0); }); tb.forEach((k, j) => { if (!ub.has(j)) fade(put(k), 0, 1); }); go(y.text!.root, [{ visibility: 'hidden' }, { visibility: 'hidden' }]); go(x.text!.root, [{ visibility: 'hidden' }, { visibility: 'hidden' }]);
  }
  for (const x of la) if (!done.has(x.id)) go(x.outer, [{ opacity: '1' }, { opacity: '0', offset: 0.5 }, { opacity: '0' }], 'linear'); for (const y of lb) if (born.has(y.id)) go(y.outer, [{ opacity: '0' }, { opacity: '0', offset: 0.3 }, { opacity: '1', offset: 0.88 }, { opacity: '1' }], 'linear');
  if (layer.childElementCount) { b.root.appendChild(layer); added.push(layer); }
  return { anims, end: () => { for (const x of anims) x.cancel(); for (const e of added) e.remove(); for (const j of jobs) j(); } };
}
