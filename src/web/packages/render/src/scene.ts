// @loriot/render — modèle de diapositive → DOM (SVG pour la géométrie, HTML réel pour le texte).
// Aucun attribut `style` ni script en ligne : styles posés par le CSSOM (compatible CSP stricte, F-142).
// Ordre du DOM = ordre de lecture (F-189) ; empilement visuel par z-index (ordre des calques).
import type { Action, Fill, Line, Paragraph, PictureNode, SceneNode, ShapeNode, SlideModel, TableNode, TextBody, VisualEffects, Xfrm, Run } from '@loriot/model-types';
import { EMU_PER_PX } from '@loriot/model-types';
import { parseVtt } from '@loriot/narration';
import { markers } from './bullets';
import { applyEffects, effectFilter, hasEffects } from './effects';
import { geometryPath } from './geometry';
import { drawChart, splitChart } from './chart';
import { drawWarp, isWarp } from './warp';
import { cssStops, gradient, hatch } from './fills';

const SVGNS = 'http://www.w3.org/2000/svg';
const px = (emu: number) => emu / EMU_PER_PX;
const n3 = (v: number) => +v.toFixed(3);

export interface Box { x: number; y: number; w: number; h: number }
export interface RenderedNode {
  id: string; node: SceneNode; box: Box;
  outer: HTMLElement; m: HTMLElement; r: HTMLElement; s: HTMLElement; c: HTMLElement; /** débord du contour (px) */ outlinePad?: number;
  fillEls: Element[]; strokeEls: Element[]; textRuns: HTMLElement[];
  paragraphs: HTMLElement[]; text?: { body: TextBody; root: HTMLElement; lines: HTMLElement[] };
  baseFill?: string; baseStroke?: string; baseColor?: string;
  media?: HTMLMediaElement;
  /** l'objet, ou un groupe qui le contient, est retourné en miroir : son texte est remis à l'endroit */ mirror?: boolean;
}
export interface RenderedSlide { root: HTMLElement; nodes: Map<string, RenderedNode>; widthPx: number; heightPx: number; warnings: string[] }
export interface RenderOptions { assetUrl: (id: string) => string; slideSize: { cx: number; cy: number }; idPrefix?: string; onAction?: (a: Action, nodeId: string) => void }

export function cssColor(c: string): string {
  const h = c.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  const a = h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
  return a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+a.toFixed(4)})`;
}
let uid = 0;

export function renderSlide(slide: SlideModel, opt: RenderOptions): RenderedSlide {
  const W = px(opt.slideSize.cx), H = px(opt.slideSize.cy);
  const root = document.createElement('section');
  root.className = 'lrt-slide';
  root.setAttribute('aria-label', slide.title.auto);
  root.dataset.slide = slide.key;
  root.style.width = `${n3(W)}px`; root.style.height = `${n3(H)}px`;
  const warnings: string[] = [];
  // fond
  const bg = document.createElementNS(SVGNS, 'svg');
  bg.setAttribute('class', 'lrt-bg'); bg.setAttribute('aria-hidden', 'true');
  bg.setAttribute('width', String(n3(W))); bg.setAttribute('height', String(n3(H)));
  const bgr = document.createElementNS(SVGNS, 'rect');
  bgr.setAttribute('width', String(n3(W))); bgr.setAttribute('height', String(n3(H)));
  applyFill(bgr, bg, slide.background, opt, W, H);
  bg.appendChild(bgr); root.appendChild(bg);

  const nodes = new Map<string, RenderedNode>();
  const created: { id: string; el: HTMLElement }[] = [];
  let z = 1;
  const visit = (list: SceneNode[], parent: HTMLElement | null, scale: { ox: number; oy: number; kx: number; ky: number; mirror?: boolean }) => {
    for (const node of list) {
      const rn = renderNode(node, opt, scale, warnings);
      rn.outer.style.zIndex = String(z++);
      nodes.set(node.id, rn);
      if (parent) parent.appendChild(rn.outer); else created.push({ id: node.id, el: rn.outer });
      // graphique animé par série, par catégorie ou par point : chaque élément visé devient un calque
      if (node.kind === 'chart') { const own = [...new Set([...slide.timing?.main ?? [], ...slide.timing?.interactive ?? []].flatMap(q => q.effects).map(e => e.target.node).filter(t => t.startsWith(node.id + '#')).map(t => t.slice(node.id.length + 1)))], svg = rn.c.querySelector<SVGSVGElement>('.lchart');
        if (own.length && svg) { const g0 = node.groups[0], rowed = !!node.view3d && (g0?.type === 'bar' ? g0.grouping === 'standard' : !/tacked/.test(g0?.grouping ?? '')), all = splitChart(svg, own), rank = (p: string) => (p === 'back' ? -1 : (+(/s(\d+)/.exec(p)?.[1] ?? 0)) * (rowed ? -1000 : 1000) + (rowed ? 1e7 : 0) + +(/c(\d+)/.exec(p)?.[1] ?? 0)); for (const q of all.sort((a, b) => rank(a.part) - rank(b.part))) { const sub = renderNode({ id: `${node.id}#${q.part}`, name: node.name, kind: 'static', objectKind: 'chart', origin: node.origin, xfrm: { x: 0, y: 0, cx: 0, cy: 0 }, fidelity: node.fidelity } as unknown as SceneNode, opt, { ox: 0, oy: 0, kx: 1, ky: 1 }, warnings); sub.c.replaceChildren(q.svg); Object.assign(sub.outer.style, { left: `${n3(q.box.x)}px`, top: `${n3(q.box.y)}px`, width: `${n3(q.box.w)}px`, height: `${n3(q.box.h)}px` }); Object.assign(q.svg.style, { left: `${n3(-q.box.x)}px`, top: `${n3(-q.box.y)}px`, overflow: 'visible' }); sub.box = { x: rn.box.x + q.box.x, y: rn.box.y + q.box.y, w: q.box.w, h: q.box.h }; nodes.set(sub.id, sub); if (q.part === 'back') svg.before(sub.outer); else rn.c.appendChild(sub.outer); } } }
      if (node.kind === 'group' || node.kind === 'diagram') {
        const g = node.kind === 'group' ? node : null;
        const kx = g && g.chExt.cx ? node.xfrm.cx / g.chExt.cx : 1, ky = g && g.chExt.cy ? node.xfrm.cy / g.chExt.cy : 1;
        // enfants exprimés dans l'espace de l'enfant du groupe → coordonnées relatives au groupe
        visit(node.children, rn.c, { ox: g ? g.chOff.x : node.xfrm.x, oy: g ? g.chOff.y : node.xfrm.y, kx: scale.kx * kx, ky: scale.ky * ky, mirror: rn.mirror });
      }
    }
  };
  visit(slide.layers, null, { ox: 0, oy: 0, kx: 1, ky: 1 });
  // boîtes absolues dans la diapositive (pour les formules ppt_x… du moteur)
  const absBox = (el: HTMLElement): Box => {
    let x = 0, y = 0; let e: HTMLElement | null = el;
    while (e && e !== root) { x += parseFloat(e.style.left || '0'); y += parseFloat(e.style.top || '0'); e = e.parentElement; }
    return { x, y, w: parseFloat(el.style.width || '0'), h: parseFloat(el.style.height || '0') };
  };
  // DOM dans l'ordre de lecture
  const order = slide.readingOrder.length ? slide.readingOrder : created.map(c => c.id);
  const placed = new Set<string>();
  for (const id of order) { const c = created.find(x => x.id === id); if (c) { root.appendChild(c.el); placed.add(id); } }
  for (const c of created) if (!placed.has(c.id)) root.appendChild(c.el);
  for (const rn of nodes.values()) {
    const b = absBox(rn.outer);
    rn.box = b;
  }
  return { root, nodes, widthPx: W, heightPx: H, warnings };
}

function isInteractive(node: SceneNode): boolean { return !!(node.action?.click || node.action?.hover || node.action?.sound); }

function renderNode(node: SceneNode, opt: RenderOptions, sc: { ox: number; oy: number; kx: number; ky: number; mirror?: boolean }, warnings: string[]): RenderedNode {
  const x = px((node.xfrm.x - sc.ox) * sc.kx), y = px((node.xfrm.y - sc.oy) * sc.ky);
  const w = px(node.xfrm.cx * sc.kx), h = px(node.xfrm.cy * sc.ky);
  const outer = document.createElement('div'); outer.className = 'lo';
  outer.id = (opt.idPrefix ?? '') + 'o-' + node.id.replace(/[^A-Za-z0-9_-]/g, '_');
  outer.dataset.node = node.id; outer.dataset.kind = node.kind;
  outer.style.left = `${n3(x)}px`; outer.style.top = `${n3(y)}px`; outer.style.width = `${n3(w)}px`; outer.style.height = `${n3(h)}px`;
  staticTransform(outer, node.xfrm);
  if (node.hidden) outer.hidden = true;
  const m = div('lm'), r = div('lr'), s = div('ls'), c = div('lc');
  outer.appendChild(m); m.appendChild(r); r.appendChild(s); s.appendChild(c);
  const rn: RenderedNode = { id: node.id, node, box: { x, y, w, h }, outer, m, r, s, c, fillEls: [], strokeEls: [], textRuns: [], paragraphs: [], mirror: !!sc.mirror !== (!!node.xfrm.flipH !== !!node.xfrm.flipV) };
  if (node.decorative) outer.setAttribute('aria-hidden', 'true');
  switch (node.kind) {
    case 'shape': case 'connector': renderShape(rn, node as ShapeNode, w, h, opt, warnings);
      if (node.altText && !node.decorative && !isInteractive(node) && !rn.textRuns.length) { c.setAttribute('role', 'img'); c.setAttribute('aria-label', node.altText); } break;   // dessin décrit par l'auteur : sans texte, seule sa description peut être lue
    case 'picture': renderPicture(rn, node, w, h, opt); break;
    case 'table': renderTable(rn, node, w, h, opt); break;
    case 'group': c.setAttribute('role', node.altText ? 'group' : 'presentation'); if (node.altText) c.setAttribute('aria-label', node.altText); break;
    case 'diagram': c.setAttribute('role', 'group'); c.setAttribute('aria-label', node.altText || node.name); break;
    case 'chart': renderChart(rn, node, w, h, opt); break;
    case 'media': renderMedia(rn, node, w, h, opt); break;
    case 'math': renderMath(rn, node); break;
    case 'static': renderStatic(rn, node, opt); break;
  }
  if (isInteractive(node)) {
    outer.classList.add('is-int');
    const a = node.action!.click ?? node.action!.hover ?? null, snd = node.action!.sound?.media;
    const target = c;
    // son d'action : au clic, ou au survol (et au clavier) si l'objet ne réagit qu'au survol
    if (snd) { const play = () => outer.dispatchEvent(new CustomEvent('lrt-sound', { detail: { media: snd }, bubbles: true })); if (node.action!.hover && !node.action!.click) { target.addEventListener('pointerenter', play); target.addEventListener('focusin', play); } else target.addEventListener('click', play); }
    if (!a) { const b = document.createElement('button'); b.type = 'button'; b.className = 'lrt-hit'; b.setAttribute('aria-label', node.altText || node.name); b.addEventListener('click', ev => { ev.preventDefault(); }); target.appendChild(b); }
    else if (a.kind === 'url' || a.kind === 'mail' || a.kind === 'file') {
      // lien réel : activable au clavier, lu par les lecteurs d'écran
      const link = document.createElement('a');
      link.className = 'lrt-hit';
      link.href = a.kind === 'file' ? a.path : a.url;
      link.setAttribute('aria-label', node.altText || node.name);
      link.rel = 'noopener';
      target.appendChild(link);
    } else if (a.kind !== 'unsupported') {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'lrt-hit';
      b.setAttribute('aria-label', node.altText || node.name);
      b.addEventListener('click', ev => { ev.stopPropagation(); opt.onAction?.(a, node.id); });
      target.appendChild(b);
    }
  }
  return rn;
}

const frame = (n: SceneNode) => ({ rot: n.xfrm.rot ?? 0, flipH: !!n.xfrm.flipH, flipV: !!n.xfrm.flipV });
function div(cls: string): HTMLElement { const d = document.createElement('div'); d.className = cls; return d; }
function staticTransform(el: HTMLElement, xf: Xfrm) {
  const t: string[] = [];
  if (xf.rot) t.push(`rotate(${n3(xf.rot / 60000)}deg)`);
  if (xf.flipH || xf.flipV) t.push(`scale(${xf.flipH ? -1 : 1}, ${xf.flipV ? -1 : 1})`);
  if (t.length) el.style.transform = t.join(' ');
}

// ---------- Remplissages et effets SVG ----------
function applyFill(el: Element, svg: SVGSVGElement, fill: Fill, opt: RenderOptions, w: number, h: number, rot = 0) {
  if (fill.type === 'none') { el.setAttribute('fill', 'none'); return; }
  if (fill.type === 'solid') { el.setAttribute('fill', cssColor(fill.color)); return; }
  const defs = ensureDefs(svg); const id = `lg${++uid}`;
  if (fill.type === 'grad') { gradient(defs, id, fill, w, h, rot); el.setAttribute('fill', `url(#${id})`); return; }
  if (fill.type === 'pattern') { defs.appendChild(hatch(id, fill.prst, cssColor(fill.fg), cssColor(fill.bg))); el.setAttribute('fill', `url(#${id})`); return; }
  // image
  const p = document.createElementNS(SVGNS, 'pattern'); p.id = id;
  p.setAttribute('patternUnits', fill.mode === 'tile' ? 'userSpaceOnUse' : 'objectBoundingBox');
  p.setAttribute('width', fill.mode === 'tile' ? '64' : '1'); p.setAttribute('height', fill.mode === 'tile' ? '64' : '1');
  const im = document.createElementNS(SVGNS, 'image'); im.setAttribute('href', opt.assetUrl(fill.image));
  im.setAttribute('width', String(fill.mode === 'tile' ? 64 : n3(w))); im.setAttribute('height', String(fill.mode === 'tile' ? 64 : n3(h)));
  im.setAttribute('preserveAspectRatio', 'none');
  if (fill.mode !== 'tile') p.setAttribute('patternContentUnits', 'userSpaceOnUse');
  p.appendChild(im); defs.appendChild(p); el.setAttribute('fill', `url(#${id})`);
}
function ensureDefs(svg: SVGSVGElement): SVGDefsElement {
  let d = svg.querySelector('defs') as SVGDefsElement | null;
  if (!d) { d = document.createElementNS(SVGNS, 'defs') as SVGDefsElement; svg.insertBefore(d, svg.firstChild); }
  return d;
}
function applyLine(el: Element, line: Line, svg?: SVGSVGElement, w = 0, h = 0) {
  if (line.fill.type === 'none' || line.w <= 0) { el.setAttribute('stroke', 'none'); return; }
  const f = line.fill, W = px(line.w), first = f.type === 'grad' ? f.stops[0]?.color : f.type === 'pattern' ? f.fg : undefined;
  if (f.type === 'grad' && svg && w > 0.5 && h > 0.5) { const id = `ln${++uid}`; gradient(ensureDefs(svg), id, f, w, h, 0); el.setAttribute('stroke', `url(#${id})`); } else el.setAttribute('stroke', f.type === 'solid' ? cssColor(f.color) : first ? cssColor(first) : 'rgb(0, 0, 0)');
  el.setAttribute('stroke-width', String(n3(W)));
  const dash = DASH[line.dash ?? ''], k = Math.max(W, 0.5); if (dash) el.setAttribute('stroke-dasharray', dash.map((v, i) => n3(Math.max(0.001, line.cap === 'rnd' || line.cap === 'sq' ? (i % 2 ? v + 1 : v - 1) : v) * k)).join(' '));   // bouts ronds : ils comptent dans la longueur du tiret
  if (line.cap) el.setAttribute('stroke-linecap', line.cap === 'rnd' ? 'round' : line.cap === 'sq' ? 'square' : 'butt');
  if (line.join) el.setAttribute('stroke-linejoin', line.join);
  if (line.cmpd && svg && W > 1) {   // trait composé : on évide le trait plein
    const id = `lk${++uid}`, m = document.createElementNS(SVGNS, 'mask'); m.id = id; m.setAttribute('maskUnits', 'userSpaceOnUse'); for (const [q, v] of [['x', -W], ['y', -W], ['width', w + 2 * W], ['height', h + 2 * W]] as const) m.setAttribute(q, String(n3(v)));
    const cut = (sw: number, c: string) => { const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', el.getAttribute('d') ?? ''); p.setAttribute('fill', 'none'); p.setAttribute('stroke', c); p.setAttribute('stroke-width', String(n3(sw))); m.appendChild(p); };
    cut(W * 2, '#fff'); if (line.cmpd === 'tri') { cut(W * 0.66, '#000'); cut(W * 0.33, '#fff'); } else cut(W / 3, '#000'); ensureDefs(svg).appendChild(m); el.setAttribute('mask', `url(#${id})`);
  }
}
function renderShape(rn: RenderedNode, node: ShapeNode, w: number, h: number, opt: RenderOptions, warnings: string[]) {
  const svg = document.createElementNS(SVGNS, 'svg') as SVGSVGElement;
  svg.setAttribute('class', 'lsvg'); svg.setAttribute('aria-hidden', 'true');
  { const W = Math.max(w, 1), H = Math.max(h, 1); svg.setAttribute('width', String(n3(W))); svg.setAttribute('height', String(n3(H))); svg.setAttribute('viewBox', `0 0 ${n3(W)} ${n3(H)}`); }   // un trait bien droit a une boîte sans épaisseur, qu'un navigateur ne dessine pas
  const g = geometryPath(node.geometry, w, h);
  if (!g.known) warnings.push(`forme prédéfinie inconnue « ${'preset' in node.geometry ? node.geometry.preset : ''} » (${node.id}) : rectangle`);
  const line = (node.kind as string) === 'connector', host = svg, made: Element[] = [];
  // une forme peut avoir plusieurs tracés : fond, faces éclaircies ou assombries, traits
  for (const t of g.parts) {
    const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', t.d); p.setAttribute('fill-rule', 'evenodd'); made.push(p);   // un tracé dans un tracé fait un trou, quel que soit son sens (relevé sur PowerPoint)
    const filled = t.fill && !line;
    if (filled) { applyFill(p, svg, node.fill ?? { type: 'none' }, opt, w, h, (node.xfrm.rot ?? 0) / 60000); rn.fillEls.push(p); } else p.setAttribute('fill', 'none');
    host.appendChild(p); let e = p; if (t.stroke && filled && node.line?.cmpd) { p.setAttribute('stroke', 'none'); e = document.createElementNS(SVGNS, 'path'); e.setAttribute('d', t.d); e.setAttribute('fill', 'none'); host.appendChild(e); }
    if (t.stroke) { applyLine(e, node.line ?? { fill: { type: 'none' }, w: 0 }, svg, w, h); rn.strokeEls.push(e); } else p.setAttribute('stroke', 'none');
    if (filled && t.shade && (node.fill ?? { type: 'none' }).type !== 'none') { const q = document.createElementNS(SVGNS, 'path'); q.setAttribute('d', t.d); q.setAttribute('fill-rule', 'evenodd'); q.setAttribute('fill', t.shade > 0 ? '#fff' : '#000'); q.setAttribute('fill-opacity', String(Math.abs(t.shade))); q.setAttribute('stroke', 'none'); host.insertBefore(q, null); if (t.stroke) { p.remove(); const b = p.cloneNode() as Element; b.setAttribute('stroke', 'none'); rn.fillEls[rn.fillEls.length - 1] = b; host.insertBefore(b, q); p.setAttribute('fill', 'none'); host.appendChild(p); } }
  }
  const tip = made[made.length - 1]; if (node.line && line) { const q = shorten(tip, node.line); if (q) rn.strokeEls.push(q); } if (node.line?.tailEnd && node.line.tailEnd.type !== 'none') addArrow(svg, tip, node.line, 'end');
  if (node.line?.headEnd && node.line.headEnd.type !== 'none') addArrow(svg, tip, node.line, 'start');
  rn.c.appendChild(svg);
  if (node.fill?.type === 'solid') rn.baseFill = node.fill.color;
  if (node.line && node.line.fill.type !== 'none' && node.line.w > 0) { // boîte de la révélation = objet + contour
    const o = rn.outlinePad = n3(px(node.line.w) / 2); rn.c.style.border = `${o}px solid transparent`; rn.c.style.margin = `-${o}px`;
  }
  if (node.line?.fill.type === 'solid') rn.baseStroke = node.line.fill.color;
  const tb = node.textBox; if (node.text) renderText(rn, node.text, w, h, tb ? { l: px(tb.x), t: px(tb.y), r: px(tb.x + tb.cx), b: px(tb.y + tb.cy) } : g.rect);
  if (hasEffects(node.effects)) { const none = !line && (node.fill ?? { type: 'none' }).type === 'none', drawn = !!node.line && node.line.fill.type !== 'none' && node.line.w > 0; applyEffects(rn.c, svg, node.text ? rn.c.lastElementChild as HTMLElement : null, node.effects!, g.d, w, h, frame(node), { body: !none || drawn, text: none }); }
}
function addArrow(svg: SVGSVGElement, p: Element, line: Line, which: 'start' | 'end') {
  const e = (which === 'end' ? line.tailEnd : line.headEnd)!, defs = ensureDefs(svg), id = `la${++uid}`, size = (v?: string) => (v === 'sm' ? 2 : v === 'lg' ? 5 : 3), wide = Math.max(px(line.w), px(25400)), L = size(e.len) * wide, H = size(e.w) * wide, col = line.fill.type === 'solid' ? cssColor(line.fill.color) : 'rgb(0, 0, 0)';
  const mk = document.createElementNS(SVGNS, 'marker'), a = document.createElementNS(SVGNS, 'path'), open = e.type === 'arrow', mid = e.type === 'diamond' || e.type === 'oval', pad = open ? px(line.w) : 0; mk.id = id;
  const at: Record<string, string | number> = { viewBox: `${-pad} ${-pad} ${L + 2 * pad} ${H + 2 * pad}`, markerWidth: L + 2 * pad, markerHeight: H + 2 * pad, refX: mid ? L / 2 : L, refY: H / 2, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }; for (const [k, v] of Object.entries(at)) mk.setAttribute(k, typeof v === 'number' ? String(n3(v)) : v);
  a.setAttribute('d', e.type === 'stealth' ? `M0 0L${L} ${H / 2}L0 ${H}L${L * 0.4} ${H / 2}Z` : e.type === 'diamond' ? `M0 ${H / 2}L${L / 2} 0L${L} ${H / 2}L${L / 2} ${H}Z` : e.type === 'oval' ? `M0 ${H / 2}a${L / 2} ${H / 2} 0 1 0 ${L} 0a${L / 2} ${H / 2} 0 1 0 ${-L} 0Z` : open ? `M0 0L${L} ${H / 2}L0 ${H}` : `M0 0L${L} ${H / 2}L0 ${H}Z`);
  if (open) { a.setAttribute('fill', 'none'); a.setAttribute('stroke', col); a.setAttribute('stroke-width', String(n3(px(line.w)))); a.setAttribute('stroke-linecap', 'round'); a.setAttribute('stroke-linejoin', 'round'); } else a.setAttribute('fill', col);
  mk.appendChild(a); defs.appendChild(mk); p.setAttribute(which === 'end' ? 'marker-end' : 'marker-start', `url(#${id})`);
}
/** Le trait s'arrête sous la pointe : sans cela, un trait épais dépasserait de la flèche. */
function shorten(p: Element, line: Line) {
  const t = (p.getAttribute('d') ?? '').match(/[A-Za-z]|-?[\d.]+(?:e-?\d+)?/g); if (!t || t.some(x => /[A-Za-z]/.test(x) && !/[MLC]/.test(x))) return;
  const at: number[] = []; let n = 0; t.forEach((x, i) => { if (/[MLC]/.test(x)) n = 0; else if (n++ % 2 === 0) at.push(i); }); if (at.length < 2) return; const V = t.slice(), wide = Math.max(px(line.w), px(25400)), k = (v?: string) => (v === 'sm' ? 2 : v === 'lg' ? 5 : 3);
  const cut = (e: Line['tailEnd'], a: number, b: number) => { if (!e || (e.type !== 'triangle' && e.type !== 'stealth' && e.type !== 'arrow')) return; const x = +t[a], y = +t[a + 1], dx = +t[b] - x, dy = +t[b + 1] - y, l = Math.hypot(dx, dy); if (l < 0.01) return; const q = Math.min(l * 0.9, e.type === 'arrow' ? px(line.w) / 2 : k(e.len) * wide * (e.type === 'stealth' ? 0.55 : 0.8)); V[a] = String(n3(x + (dx / l) * q)); V[a + 1] = String(n3(y + (dy / l) * q)); };
  cut(line.tailEnd, at[at.length - 1], at[at.length - 2]); cut(line.headEnd, at[0], at[1]); const d = V.join(' '); if (d === t.join(' ')) return;
  // la pointe reste portée par un tracé invisible de la longueur d'origine
  const q = p.cloneNode() as Element; q.setAttribute('d', d); q.removeAttribute('marker-end'); q.removeAttribute('marker-start'); p.before(q); p.setAttribute('stroke-opacity', '0'); p.setAttribute('class', 'ltip'); return q;
}
/** Tirets de l'hôte, en multiples de l'épaisseur du trait. */
const DASH: Record<string, number[]> = { dot: [1, 3], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDot: [3, 1, 1, 1], sysDashDotDot: [3, 1, 1, 1, 1, 1] };

// ---------- Texte (I-10 : lignes figées lues dans l'hôte) ----------
function fontPx(r: Run, body: TextBody) { const scale = (body.bodyPr.autofit?.fontScale ?? 100000) / 100000; return (r.size / 100) * (96 / 72) * scale; }
function styleRun(span: HTMLElement, r: Run, body: TextBody) {
  span.style.fontFamily = `"${r.font.latin}", sans-serif`;
  span.style.fontSize = `${n3(fontPx(r, body))}px`;
  if (r.b) span.style.fontWeight = '700';
  if (r.i) span.style.fontStyle = 'italic';
  const under = r.u && r.u !== 'none' ? r.u : '', cut = r.strike && r.strike !== 'noStrike' ? r.strike : '', st = span.style as unknown as Record<string, string>;
  if (under || cut) {
    st.textDecorationLine = [under && 'underline', cut && 'line-through'].filter(Boolean).join(' '); st.textDecorationSkipInk = 'none'; const m = /^heavy|Heavy$/.test(under);
    st.textDecorationStyle = /^dbl/i.test(under || cut) ? 'double' : /^wavy/.test(under) ? 'wavy' : /^dotted/.test(under) ? 'dotted' : /^(dash|dot)/.test(under) ? 'dashed' : 'solid'; st.textDecorationThickness = m ? '0.14em' : /^(dbl|wavyDbl)/i.test(under || cut) ? '0.045em' : '0.073em'; if (under) st.textUnderlineOffset = '0.11em';
    const f = r.uColor ?? (r.fill.type === 'grad' ? r.fill.stops[0]?.color : r.fill.type === 'pattern' ? r.fill.fg : undefined); if (f) st.textDecorationColor = cssColor(f);
  }
  if (r.spc) span.style.letterSpacing = `${n3((r.spc / 100) * 96 / 72)}px`;
  if (r.cap === 'all') span.style.textTransform = 'uppercase';
  if (r.cap === 'small') span.style.fontVariant = 'small-caps';
  if (r.baseline) { span.style.verticalAlign = `${n3(fontPx(r, body) * r.baseline / 100000)}px`; span.style.lineHeight = '0'; span.style.fontSize = `${n3(fontPx(r, body) * 2 / 3)}px`; }
  if (r.highlight) span.style.backgroundColor = cssColor(r.highlight);
  if (r.fill.type === 'solid') span.style.color = cssColor(r.fill.color);
  else {
    span.style.color = 'transparent';   // texte décoratif : le texte reste du texte (F-003)
    if (r.fill.type === 'grad') span.style.backgroundImage = `linear-gradient(${n3(90 + r.fill.angle / 60000)}deg, ${cssStops(r.fill.stops)})`;
    if (r.fill.type === 'pattern') span.style.backgroundImage = hatchUrl(r.fill.prst, r.fill.fg, r.fill.bg);
    if (r.fill.type === 'grad' || r.fill.type === 'pattern') { st.webkitBackgroundClip = 'text'; span.style.backgroundClip = 'text'; }
  }
  if (r.outline && r.outline.fill.type === 'solid') st.webkitTextStroke = `${n3(px(r.outline.w))}px ${cssColor(r.outline.fill.color)}`;
  const e = r.effects; if (e?.outerShadow && !e.glow && !e.innerShadow && !e.softEdge) { const s = e.outerShadow, a = (s.dir / 60000) * Math.PI / 180; span.style.textShadow = `${n3(Math.cos(a) * px(s.dist))}px ${n3(Math.sin(a) * px(s.dist))}px ${n3(px(s.blur) * 2 / 3)}px ${cssColor(s.color)}`; }
  if (r.lang) span.lang = r.lang;
}
function runEl(r: Run, text: string, body: TextBody): HTMLElement {
  let span: HTMLElement;
  if (r.link && (r.link.kind === 'url' || r.link.kind === 'mail')) { const a = document.createElement('a'); a.href = r.link.url; a.rel = 'noopener'; span = a; span.classList.add('lrt-link'); }
  else span = document.createElement('span');
  span.classList.add('lr-run');
  span.textContent = text; styleRun(span, r, body); const e = r.effects;
  if (e && (e.glow || e.innerShadow || e.softEdge)) { const i = e.innerShadow, f = effectFilter(i ? { ...e, innerShadow: { ...i, blur: i.blur / 2, dist: i.dist / 2 } } : e, 200, 60, { rot: 0, flipH: false, flipV: false }); if (f) { const d = document.createElementNS(SVGNS, 'svg'); for (const [k, v] of [['class', 'lfx-d'], ['width', '0'], ['height', '0'], ['aria-hidden', 'true']]) d.setAttribute(k, v); d.appendChild(f); defsOf(body).push(d); span.style.filter = `url(#${f.id})`; } }
  return span;
}
/** Découpe le texte d'un paragraphe [start, start+len) en fragments de passages. */
function slice(p: Paragraph, start: number, len: number): { run: Run; text: string }[] {
  const out: { run: Run; text: string }[] = []; let pos = 0;
  for (const r of p.runs) {
    const a = Math.max(start, pos), b = Math.min(start + len, pos + r.text.length);
    if (b > a) out.push({ run: r, text: r.text.slice(a - pos, b - pos) });
    pos += r.text.length;
  }
  return out;
}
/** Filtres des passages d'un texte : posés à côté du texte, jamais dedans (les lettres peuvent être redécoupées). */
const defsMap = new WeakMap<TextBody, Element[]>(); const defsOf = (b: TextBody) => { let d = defsMap.get(b); if (!d) defsMap.set(b, d = []); return d; };
/** Petites capitales : l'hôte met les minuscules en capitales à 80 %. Un lien reste d'un seul tenant. */
function plain(body: TextBody): TextBody {
  return { ...body, paragraphs: body.paragraphs.map(p => ({ ...p, runs: p.runs.flatMap(r => r.cap !== 'small' || r.link ? [r] : (r.text.match(/\p{Ll}+|[^\p{Ll}]+/gu) ?? ['']).map(t => ({ ...r, text: t, cap: 'all', size: /\p{Ll}/u.test(t) ? r.size * 0.8 : r.size }))) })) };
}
/** Texte vertical : lignes tournées, ou lettres debout l'une sous l'autre. */
function upright(e: HTMLElement, vert: string) {
  e.style.writingMode = vert === 'mongolianVert' || vert === 'wordArtVert' ? 'vertical-lr' : 'vertical-rl';
  if (vert === 'vert270') e.style.transform = `${e.style.transform} rotate(180deg)`.trim(); else if (vert.startsWith('wordArt')) { e.style.textOrientation = 'upright'; e.style.letterSpacing = '0.186em'; }
}
/** Reflet propre aux lettres : il part du bas des lettres et s'efface vers le bas (sans effet là où le navigateur ne sait pas le dessiner). */
function reflect(e: HTMLElement, p: Paragraph, body: TextBody, h: number) {
  const r = p.runs.find(x => x.effects?.reflection), f = r?.effects?.reflection; if (!r || !f) return; const s = fontPx(r, body), deep = /[gjpqyçþ,;()[\]{}|Q@§µ_]/.test(p.runs.map(x => x.text).join('')) ? 0.21 : 0.01, d = Math.max(0, h - ((h - 1.117 * s) / 2 + 0.905 * s) - deep * s), a = (v: number) => `rgba(0,0,0,${n3(v / 100000)})`;
  (e.style as unknown as Record<string, string>).webkitBoxReflect = `below ${n3(px(f.dist ?? 0) - 2 * d)}px linear-gradient(to top, ${a(f.stA)} ${n3(d)}px, ${a(f.endA ?? 0)} ${n3(d + s * (f.endPos ?? 100000) / 100000)}px, transparent ${n3(d + s * (f.endPos ?? 100000) / 100000)}px)`;
}
const urls = new Map<string, string>();
/** Trame d'un remplissage à motif, en image de fond. */
function hatchUrl(prst: string, fg: string, bg: string) {
  const k = `${prst} ${fg} ${bg}`; let u = urls.get(k); if (u) return u;
  const p = hatch('h', prst, cssColor(fg), cssColor(bg)), s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('xmlns', SVGNS); for (const a of ['width', 'height']) s.setAttribute(a, p.getAttribute(a) ?? '8'); s.append(...Array.from(p.childNodes).map(c => c.cloneNode(true)));
  u = `url("data:image/svg+xml,${encodeURIComponent(s.outerHTML)}")`; urls.set(k, u); return u;
}

function renderText(rn: RenderedNode, body: TextBody, w: number, h: number, zone?: { l: number; t: number; r: number; b: number }) {
  const root = div('lt'); if (rn.mirror) { const m = div('lt-m'); m.appendChild(root); rn.c.appendChild(m); if (zone) zone = { l: w - zone.r, t: zone.t, r: w - zone.l, b: zone.b }; } else rn.c.appendChild(root);
  const up = body.bodyPr.upright ? (((rn.node.xfrm.rot ?? 0) / 60000 + (rn.node.xfrm.flipV ? 180 : 0)) % 360 + 360) % 360 : 0;
  if (up) { const z = zone ?? { l: 0, t: 0, r: w, b: h }, cx = (z.l + z.r) / 2, cy = (z.t + z.b) / 2, side = up % 180 >= 45 && up % 180 < 135, hw = (side ? z.b - z.t : z.r - z.l) / 2, hh = (side ? z.r - z.l : z.b - z.t) / 2; zone = { l: cx - hw, r: cx + hw, t: cy - hh, b: cy + hh }; body = { ...body, bodyPr: { ...body.bodyPr, rot: (body.bodyPr.rot ?? 0) - up * 60000 } }; }
  const lines: HTMLElement[] = [];
  const [il, it, ir, ib] = body.bodyPr.insets.map(px);
  body = plain(body); const marks = markers(body.paragraphs), vert = body.bodyPr.vert;
  const mark = (p: Paragraph, i: number) => {
    const m = marks[i], r = p.runs[0]; if (!m || !r) return null; const b = document.createElement('span'); b.textContent = m.text; b.setAttribute('aria-hidden', 'true');
    styleRun(b, { text: m.text, font: m.font ? { ...r.font, latin: m.font } : r.font, size: p.bullet?.sizePts ?? r.size * (p.bullet?.sizePct ?? 100000) / 100000, b: r.b, i: r.i, fill: p.bullet?.color ? { type: 'solid', color: p.bullet.color } : r.fill }, body); return b;
  };
  if (isWarp(body.bodyPr.warp?.prst)) { // texte déformé : le vrai texte est là, transparent, sous le dessin
    root.classList.add('lt-warp'); const z = zone && zone.r > zone.l && zone.b > zone.t ? zone : { l: 0, t: 0, r: w, b: h }, W = Math.max(1, z.r - z.l - il - ir), H = Math.max(1, z.b - z.t - it - ib); Object.assign(root.style, { left: `${n3(z.l + il)}px`, top: `${n3(z.t + it)}px`, width: `${n3(W)}px`, height: `${n3(H)}px` });
    body.paragraphs.forEach((p, pi) => { const pd = div('lpar'); pd.dataset.p = String(pi); pd.style.textAlign = p.align === 'ctr' ? 'center' : p.align === 'r' ? 'right' : 'left'; pd.style.paddingTop = `${n3((H * pi) / body.paragraphs.length)}px`; for (const r of p.runs) { const s = runEl(r, r.text, body); pd.appendChild(s); rn.textRuns.push(s); } rn.paragraphs.push(pd); root.appendChild(pd); });
    for (const d of drawWarp(body, W, H)) { d.el.classList.add('lwarp'); d.el.setAttribute('aria-hidden', 'true'); rn.paragraphs[d.para]?.appendChild(d.el); }
  } else if (body.layout && body.layout.lines.length) {
    root.classList.add('lt-fixed'); if (body.bodyPr.rot) root.style.transform = `rotate(${n3(body.bodyPr.rot / 60000)}deg)`;
    body.paragraphs.forEach((p, pi) => {
      const pl = body.layout!.lines.filter(l => l.paragraph === pi);
      const pd = div('lpar'); pd.dataset.p = String(pi);
      if (p.lang) pd.lang = p.lang;
      if (!pl.length) { rn.paragraphs.push(pd); root.appendChild(pd); return; }
      const bx = Math.min(...pl.map(l => l.box.x)), by = Math.min(...pl.map(l => l.box.y));
      const bx2 = Math.max(...pl.map(l => l.box.x + l.box.cx)), by2 = Math.max(...pl.map(l => l.box.y + l.box.cy));
      const lead = body.bodyPr.insets[0] + p.marL + p.indent, first = pl[0].box, at = vert ? bx : Math.min(first.x, (body.bodyPr.columns ?? 1) > 1 || body.bodyPr.anchorCtr ? first.x - Math.max(0, -p.indent) : lead), pbx = Math.min(bx, at);
      pd.style.left = `${n3(px(pbx))}px`; pd.style.top = `${n3(px(by))}px`; pd.style.width = `${n3(px(bx2 - pbx))}px`; pd.style.height = `${n3(px(by2 - by))}px`;
      const b = mark(p, pi);
      if (b) {
        b.className = 'lb';
        if (vert) { const up = vert === 'vert270'; b.style.writingMode = 'vertical-rl'; if (up) b.style.transform = 'rotate(180deg)'; b.style.left = `${n3(px(first.x - pbx))}px`; b.style[up ? 'bottom' : 'top'] = `${n3(px((up ? by2 - first.y - first.cy : first.y - by) + p.indent))}px`; b.style.lineHeight = `${n3(px(first.cx))}px`; }
        else { b.style.left = `${n3(px(at - pbx))}px`; b.style.top = `${n3(px(first.y - by))}px`; b.style.lineHeight = `${n3(px(first.cy))}px`; }
        pd.appendChild(b);
      }
      for (const l of pl) {
        const ld = div('ll');
        ld.style.left = `${n3(px(l.box.x - pbx))}px`; ld.style.top = `${n3(px(l.box.y - by))}px`;
        ld.style.width = `${n3(px(l.box.cx))}px`; ld.style.height = `${n3(px(l.box.cy))}px`; ld.style.lineHeight = `${n3(px(l.box.cy))}px`;
        if (vert) { ld.style.lineHeight = `${n3(px(l.box.cx))}px`; upright(ld, vert); }
        const k = vert ? 1 : 'pct' in p.lnSpc ? (p.lnSpc.pct - (body.bodyPr.autofit?.lnSpcReduction ?? 0)) / 100000 : 0;
        if (k !== 1 && !vert) {   // interligne : la ligne de base n'est pas centrée dans l'interligne, et la dernière ligne du texte perd le sien (relevé dans l'hôte)
          const N = 1.2 * Math.max(...slice(p, l.start, l.length).map(f => fontPx(f.run, body)), 1), c = px(l.box.cy), L = k ? N * k : 'pts' in p.lnSpc ? (p.lnSpc.pts / 100) * 96 / 72 : c, H = l === body.layout!.lines[body.layout!.lines.length - 1] ? Math.max(c, L) : c; ld.style.lineHeight = `${n3(H)}px`; ld.style.top = `${n3(px(l.box.y - by) + (H - N) * (H < N ? 0.5 : 0.12))}px`;
        }
        if (/^(just|dist|thai)/.test(p.align) && (l !== pl[pl.length - 1] || p.align === 'dist') && !/[\n\v]/.test(slice(p, l.start, l.length).map(f => f.text).join(''))) { const f = slice(p, l.start, l.length), z = f[f.length - 1]; if (z && / $/.test(z.text)) ld.style.width = `${n3(px(l.box.cx) - fontPx(z.run, body) * 0.278)}px`; ld.style.whiteSpace = 'nowrap'; ld.style.textAlign = 'justify'; (ld.style as unknown as Record<string, string>).textAlignLast = 'justify'; }
        reflect(ld, p, body, px(l.box.cy));
        if (l.justifyExtra) ld.style.wordSpacing = `${n3(px(l.justifyExtra))}px`;
        for (const f of slice(p, l.start, l.length)) { const s = runEl(f.run, f.text, body); ld.appendChild(s); rn.textRuns.push(s); }
        // espace de fin de ligne pour une lecture continue (copie, lecteur d'écran)
        ld.appendChild(document.createTextNode(' '));
        pd.appendChild(ld); lines.push(ld);
      }
      rn.paragraphs.push(pd); root.appendChild(pd);
    });
  } else {
    // mise en page par le navigateur : signalée « approché » par la conversion (I-10)
    root.classList.add('lt-flow');
    if (zone && zone.r > zone.l && zone.b >= zone.t) { root.style.left = `${n3(zone.l)}px`; root.style.top = `${n3(zone.t)}px`; root.style.width = `${n3(zone.r - zone.l)}px`; root.style.height = `${n3(zone.b - zone.t)}px`; }   // un ovale, une bulle : le texte tient dans la zone de la forme
    root.style.padding = `${n3(it)}px ${n3(ir)}px ${n3(ib)}px ${n3(il)}px`;
    root.style.justifyContent = body.bodyPr.anchor === 'ctr' ? 'center' : body.bodyPr.anchor === 'b' ? 'flex-end' : 'flex-start';
    if (body.bodyPr.anchorCtr) root.style.alignItems = 'center'; if (body.bodyPr.rot) root.style.transform = `rotate(${n3(body.bodyPr.rot / 60000)}deg)`;
    if (vert) { upright(root, vert); if (vert === 'vert270') root.style.padding = `${n3(ib)}px ${n3(il)}px ${n3(it)}px ${n3(ir)}px`; }
    const cols = body.bodyPr.columns ?? 1, into = cols > 1 ? div('lt-cols') : body.bodyPr.anchorCtr ? div('lt-in') : root; if (into !== root && cols === 1) root.appendChild(into); if (cols > 1) { into.style.columnCount = String(cols); into.style.columnGap = `${n3(px(body.bodyPr.columnGap ?? 0))}px`; root.appendChild(into); }
    body.paragraphs.forEach((p, pi) => {
      const pd = div('lpar'); pd.dataset.p = String(pi);
      pd.style.textAlign = p.align === 'ctr' ? 'center' : p.align === 'r' ? 'right' : p.align === 'just' ? 'justify' : 'left';
      pd.style.paddingLeft = `${n3(px(p.marL))}px`; pd.style.textIndent = `${n3(px(p.indent))}px`;
      if (!body.bodyPr.wrap) pd.style.whiteSpace = 'pre';
      if ('pct' in p.lnSpc) pd.style.lineHeight = String(n3(1.2 * p.lnSpc.pct / 100000)); else if ('pts' in p.lnSpc) pd.style.lineHeight = `${n3((p.lnSpc.pts / 100) * 96 / 72)}px`;
      if (pi) pd.style.marginTop = `${n3((p.spcBef / 100) * 96 / 72)}px`; if (pi < body.paragraphs.length - 1) pd.style.marginBottom = `${n3((p.spcAft / 100) * 96 / 72)}px`;   // ni avant le premier paragraphe, ni après le dernier
      const b = mark(p, pi); if (b) { b.className = 'lb-flow'; b.style.minWidth = `${n3(px(Math.max(0, -p.indent)))}px`; pd.appendChild(b); }
      for (const r of p.runs) { const s = runEl(r, r.text, body); pd.appendChild(s); rn.textRuns.push(s); }
      if (!p.runs.length) pd.appendChild(document.createElement('br'));
      if (!vert && p.runs[0]) reflect(pd, p, body, fontPx(p.runs[0], body) * 1.2);
      rn.paragraphs.push(pd); into.appendChild(pd);
    });
  }
  root.append(...defsOf(body));
  const first = body.paragraphs.flatMap(p => p.runs)[0];
  if (first?.fill.type === 'solid') rn.baseColor = first.fill.color;
  rn.text = { body, root, lines };
  void w; void h;
}

/** Découpe en unités (lettres ou mots) le texte des paragraphes [p0, p1] d'un objet rendu, pour F-019.
 *  Le texte visuel découpé est masqué aux technologies d'assistance ; une copie textuelle reste lisible. */
export function unitize(rn: RenderedNode, unit: 'lt' | 'wd', p0 = 0, p1 = Infinity): HTMLElement[] {
  if (rn.text?.root.classList.contains('lt-warp')) return rn.paragraphs.filter((_, i) => i >= p0 && i <= p1);   // les lettres sont dans le dessin : il s'anime d'un bloc
  const out: HTMLElement[] = [];
  const seg = typeof (Intl as unknown as { Segmenter?: unknown }).Segmenter === 'function'
    ? new (Intl as unknown as { Segmenter: new (l: string, o: object) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter('fr', { granularity: unit === 'lt' ? 'grapheme' : 'word' })
    : null;
  rn.paragraphs.forEach((pd, i) => {
    if (i < p0 || i > p1) return;
    if (pd.dataset.unitized === unit) { out.push(...Array.from(pd.querySelectorAll<HTMLElement>('.tu'))); return; }
    const copy = document.createElement('span'); copy.className = 'lrt-sr'; copy.textContent = pd.textContent ?? '';
    for (const run of Array.from(pd.querySelectorAll<HTMLElement>('.lr-run'))) {
      const text = run.textContent ?? ''; run.textContent = '';
      const parts = seg ? Array.from(seg.segment(text), s => s.segment) : unit === 'lt' ? Array.from(text) : text.split(/(\s+)/);
      for (const part of parts) {
        if (/^\s+$/.test(part)) { run.appendChild(document.createTextNode(part)); continue; }
        const u = document.createElement('span'); u.className = 'tu'; u.textContent = part; run.appendChild(u); out.push(u);
      }
      run.setAttribute('aria-hidden', 'true');
    }
    for (const b of Array.from(pd.children)) if (!b.classList.contains('lrt-sr')) b.setAttribute('aria-hidden', 'true');
    pd.appendChild(copy); pd.dataset.unitized = unit;
  });
  return out;
}

// ---------- Images (F-004) ----------
function renderPicture(rn: RenderedNode, node: PictureNode, w: number, h: number, opt: RenderOptions) {
  const body = div('lpw'), box = div('lpic'); body.appendChild(box); rn.c.appendChild(body);
  if (node.missing) { box.classList.add('lpic-missing'); box.setAttribute('role', 'img'); box.setAttribute('aria-label', node.altText || node.name); return; }
  const img = document.createElement('img'); img.src = opt.assetUrl(node.image); img.decoding = 'sync';
  img.alt = node.decorative ? '' : (node.altText ?? node.name);
  if (node.decorative) img.setAttribute('role', 'presentation');
  const sr = node.srcRect ?? { l: 0, t: 0, r: 0, b: 0 };
  const fw = w / Math.max(0.0001, 1 - (sr.l + sr.r) / 100000), fh = h / Math.max(0.0001, 1 - (sr.t + sr.b) / 100000);
  img.style.width = `${n3(fw)}px`; img.style.height = `${n3(fh)}px`;
  img.style.left = `${n3(-fw * sr.l / 100000)}px`; img.style.top = `${n3(-fh * sr.t / 100000)}px`;
  const filters: string[] = [];
  const ad = node.adjust;
  if (ad?.grayscale) filters.push('grayscale(1)');
  if (ad?.brightness) filters.push(`brightness(${n3(1 + ad.brightness / 100000)})`);
  if (ad?.contrast) filters.push(`contrast(${n3(1 + ad.contrast / 100000)})`);
  if (ad?.recolor) filters.push('grayscale(1)', 'sepia(1)');
  if (filters.length) img.style.filter = filters.join(' ');
  if (ad?.alpha !== undefined) img.style.opacity = String(ad.alpha / 100000);
  if (node.geometry && !('preset' in node.geometry && node.geometry.preset === 'rect')) {
    const g = geometryPath(node.geometry, w, h); box.style.clipPath = `path(${g.parts.length > 1 ? 'nonzero' : 'evenodd'}, '${g.d}')`;
  }
  box.appendChild(img);
  if (ad?.recolor) { const tint = div('lpic-tint'); tint.style.backgroundColor = cssColor(ad.recolor); box.appendChild(tint); }
  const lined = !!node.line && node.line.fill.type !== 'none' && node.line.w > 0; if (!lined && !hasEffects(node.effects)) return;
  const shape = geometryPath(node.geometry ?? { preset: 'rect', adj: {} }, w, h);
  if (lined) { const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('class', 'lsvg'); s.setAttribute('width', String(n3(w))); s.setAttribute('height', String(n3(h))); s.setAttribute('aria-hidden', 'true'); for (const t of shape.parts) if (t.stroke) { const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', t.d); p.setAttribute('fill', 'none'); applyLine(p, node.line!); s.appendChild(p); } body.appendChild(s); }
  if (hasEffects(node.effects)) applyEffects(rn.c, body, null, node.effects!, shape.d, w, h, frame(node), { body: true, text: false });
}

// ---------- Tableaux (F-006) ----------
/** Fonds et traits sont dessinés à l'endroit exact ; le tableau lui-même (texte, structure lue par les lecteurs d'écran) est posé dessus. */
function renderTable(rn: RenderedNode, node: TableNode, w: number, h: number, opt: RenderOptions) {
  const X = [0], Y = [0]; for (const c of node.cols) X.push(X[X.length - 1] + px(c)); for (const r of node.rows) Y.push(Y[Y.length - 1] + px(r.h));
  const kx = w / (X[X.length - 1] || 1), ky = h / (Y[Y.length - 1] || 1), W = X[X.length - 1], H = Y[Y.length - 1], box = div('ltabx'); Object.assign(box.style, { width: `${n3(W)}px`, height: `${n3(H)}px` }); if (Math.abs(kx - 1) > 0.02 || Math.abs(ky - 1) > 0.02) box.style.transform = `scale(${n3(kx)},${n3(ky)})`;
  const svg = document.createElementNS(SVGNS, 'svg') as SVGSVGElement; for (const [k, v] of [['class', 'lsvg'], ['aria-hidden', 'true'], ['width', n3(W)], ['height', n3(H)], ['viewBox', `0 0 ${n3(W)} ${n3(H)}`]]) svg.setAttribute(String(k), String(v));
  const rect = (x: number, y: number, cw: number, ch: number, f: Fill) => { const e = document.createElementNS(SVGNS, 'path'); e.setAttribute('d', `M0 0h${n3(cw)}v${n3(ch)}h${n3(-cw)}Z`); e.setAttribute('transform', `translate(${n3(x)} ${n3(y)})`); applyFill(e, svg, f, opt, cw, ch, 0); e.setAttribute('shape-rendering', 'crispEdges'); svg.appendChild(e); rn.fillEls.push(e); };
  if (node.fill) rect(0, 0, W, H, node.fill);
  const t = document.createElement('table'); t.className = 'ltab'; if (node.altText) t.setAttribute('aria-label', node.altText); t.style.width = `${n3(W)}px`;
  const cg = document.createElement('colgroup'); for (const c of node.cols) { const col = document.createElement('col'); col.style.width = `${n3(px(c))}px`; cg.appendChild(col); } t.appendChild(cg);
  const tb = document.createElement('tbody'), lines: [string, Line][] = [];
  node.rows.forEach((row, ri) => {
    const tr = document.createElement('tr'); tr.style.height = `${n3(px(row.h))}px`;
    row.cells.forEach((cell, ci) => {
      if (cell.hMerge || cell.vMerge) return;
      const header = (node.firstRowHeader && ri === 0) || (node.firstColHeader && ci === 0), td = document.createElement(header ? 'th' : 'td'), x = X[ci], y = Y[ri], x2 = X[Math.min(X.length - 1, ci + (cell.gridSpan ?? 1))], y2 = Y[Math.min(Y.length - 1, ri + (cell.rowSpan ?? 1))], b = cell.borders;
      if (header) td.setAttribute('scope', ri === 0 && node.firstRowHeader ? 'col' : 'row');
      if (cell.gridSpan && cell.gridSpan > 1) td.colSpan = cell.gridSpan; if (cell.rowSpan && cell.rowSpan > 1) td.rowSpan = cell.rowSpan;
      if (cell.fill.type !== 'none') rect(x, y, x2 - x, y2 - y, cell.fill);
      const add = (l: Line | undefined, x0: number, y0: number, x1: number, y1: number) => { if (l) lines.push([`M${n3(x0)} ${n3(y0)}L${n3(x1)} ${n3(y1)}`, l]); };
      add(b?.t, x, y, x2, y); add(b?.l, x, y, x, y2); add(b?.b, x, y2, x2, y2); add(b?.r, x2, y, x2, y2); add(b?.down, x, y, x2, y2); add(b?.up, x, y2, x2, y);
      if (cell.text) { const c = div('lcell'); c.style.height = `${n3(y2 - y)}px`; td.appendChild(c); const sub = { ...rn, c, paragraphs: [], textRuns: [] } as RenderedNode; renderText(sub, cell.text, x2 - x, y2 - y); rn.textRuns.push(...sub.textRuns); }
      tr.appendChild(td);
    });
    tb.appendChild(tr);
  });
  const seen = new Set<string>(); for (const [d, l] of lines) { if (seen.has(d)) continue; seen.add(d); const e = document.createElementNS(SVGNS, 'path'); e.setAttribute('d', d); e.setAttribute('fill', 'none'); applyLine(e, l, svg, W, H); svg.appendChild(e); rn.strokeEls.push(e); }
  t.appendChild(tb); box.append(svg, t); rn.c.appendChild(box);
  if (hasEffects(node.effects)) applyEffects(rn.c, box, null, node.effects!, `M0 0H${n3(W)}V${n3(H)}H0Z`, w, h, frame(node), { body: true, text: false });
}

// ---------- Graphiques (F-007) : un groupe par série, un élément par point ----------
function renderChart(rn: RenderedNode, node: Extract<SceneNode, { kind: 'chart' }>, w: number, h: number, opt: RenderOptions) {
  const hold = document.createElementNS(SVGNS, 'svg') as SVGSVGElement;   // dégradés et trames, rassemblés puis posés dans le graphique
  const svg = drawChart(node, w, h, { fill: (e, f, fw, fh) => applyFill(e, svgOf(), f, opt, fw, fh), line: (e, l) => applyLine(e, l, svgOf(), w, h), color: cssColor }, document.documentElement.lang || 'fr');
  svg.setAttribute('aria-label', node.altText || node.name); svg.prepend(...Array.from(hold.childNodes)); rn.c.appendChild(svg);
  if (hasEffects(node.effects)) applyEffects(rn.c, svg, null, node.effects!, `M0 0H${n3(w)}V${n3(h)}H0Z`, w, h, frame(node), { body: true, text: false });
  function svgOf() { return hold; }
}

// ---------- Médias (F-030) ----------
function renderMedia(rn: RenderedNode, node: Extract<SceneNode, { kind: 'media' }>, w: number, h: number, opt: RenderOptions) {
  const isAudio = node.media.startsWith('audio:') || /\.(m4a|mp3|wav|aac)$/i.test(opt.assetUrl(node.media));
  const el = document.createElement(isAudio ? 'audio' : 'video') as HTMLMediaElement;
  el.className = 'lmedia'; if (!/^link:/.test(opt.assetUrl(node.media))) el.src = opt.assetUrl(node.media); el.preload = 'auto';
  if (!isAudio) { (el as HTMLVideoElement).playsInline = true; if (node.poster) (el as HTMLVideoElement).poster = opt.assetUrl(node.poster); }
  el.controls = node.playback.showControls; el.loop = node.playback.loop; el.muted = node.muted;
  el.volume = Math.min(1, Math.max(0, node.volume / 100000));
  el.setAttribute('aria-label', node.altText || node.name);
  if (node.playback.hideWhileNotPlaying) rn.outer.classList.add('lmedia-hide');
  rn.c.appendChild(el); rn.media = el;
  if (!isAudio && node.captions?.length) rn.c.appendChild(captionPicker(el as HTMLVideoElement, node.captions));
  if (node.playback.showControls || node.playback.start === 'onClick') rn.outer.classList.add('is-int');
  void w; void h;
}
let captionChoice: string | null = null;                              // langue choisie, gardée d'une vidéo à l'autre
/** Sous-titres attachés à la vidéo (F-048). Repères posés par programme : fonctionne aussi depuis le disque, où les fichiers de piste sont refusés. */
function captionPicker(v: HTMLVideoElement, caps: { lang?: string; label: string; vtt: string }[]) {
  const en = document.documentElement.lang.startsWith('en'), name = (c: { lang?: string; label: string }, i: number) => { if (c.label) return c.label; try { if (c.lang) { const n = new Intl.DisplayNames([document.documentElement.lang || 'fr'], { type: 'language' }).of(c.lang); if (n) return n[0].toLocaleUpperCase() + n.slice(1); } } catch { /* étiquette de langue invalide */ } return `${en ? 'Captions' : 'Sous-titres'} ${i + 1}`; };
  const tracks = caps.map((c, i) => { const t = v.addTextTrack('subtitles', name(c, i), c.lang ?? ''); let n = 0; for (const q of parseVtt(c.vtt, () => String(n++)).cues) t.addCue(new VTTCue(q.start / 1000, q.end / 1000, q.text.replace(/&/g, '&amp;').replace(/</g, '&lt;'))); return t; });
  const s = document.createElement('select'); s.className = 'lmedia-cc'; s.setAttribute('aria-label', en ? 'Video captions' : 'Sous-titres de la vidéo');
  s.append(new Option(en ? 'No captions' : 'Sans sous-titres', '')); caps.forEach((c, i) => s.append(new Option(name(c, i), String(i))));
  const show = (i: number) => tracks.forEach((t, k) => { t.mode = k === i ? 'showing' : 'disabled'; }), key = (i: number) => (i < 0 ? null : caps[i].lang || name(caps[i], i));
  s.addEventListener('change', () => { const i = s.value === '' ? -1 : Number(s.value); captionChoice = key(i); show(i); }); s.addEventListener('click', e => e.stopPropagation()); s.addEventListener('keydown', e => e.stopPropagation());
  const i = captionChoice === null ? -1 : caps.findIndex((_, k) => key(k) === captionChoice); if (i >= 0) s.value = String(i); show(i);
  v.textTracks.addEventListener?.('change', () => { const k = tracks.findIndex(t => t.mode === 'showing'); s.value = k < 0 ? '' : String(k); captionChoice = key(k); });   // choix fait dans le menu du navigateur
  return s;
}
function renderMath(rn: RenderedNode, node: Extract<SceneNode, { kind: 'math' }>) {
  const doc = new DOMParser().parseFromString(node.mathml, 'application/xml');
  const m = doc.documentElement;
  if (m && m.localName === 'math' && !doc.querySelector('parsererror')) {
    const imported = document.importNode(m, true) as Element;
    imported.setAttribute('aria-label', node.linear); imported.setAttribute('alttext', node.linear);
    rn.c.appendChild(imported);
  } else { const s = document.createElement('span'); s.textContent = node.linear; rn.c.appendChild(s); }
}
// ---------- Objets non convertibles (F-009) : image statique, aucun code exécuté ----------
function renderStatic(rn: RenderedNode, node: Extract<SceneNode, { kind: 'static' }>, opt: RenderOptions) {
  rn.outer.dataset.static = node.objectKind;
  if (node.image) { const img = document.createElement('img'); img.src = opt.assetUrl(node.image); img.alt = node.altText || node.name; img.className = 'lstatic'; rn.c.appendChild(img); }
  else { const d = div('lstatic-empty'); d.setAttribute('role', 'img'); d.setAttribute('aria-label', node.altText || node.name); rn.c.appendChild(d); }
}
