// Règles sans affichage : ordre du lexique, recherche tolérante, arbre, contrôle.
import { contrast, isHex, type MediaRef } from '@loriot/quiz';
import type { ActivityFile, Item, ModelDef, Need } from './types';

export const fold = (s: string) => s.replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
export const matches = (i: Item, q: string) => fold(q).split(/\s+/).filter(Boolean).every(w => fold(`${i.title} ${i.when ?? ''} ${i.group ?? ''} ${i.text}`).includes(w));
/** Initiale de classement ; chiffres et symboles réunis sous « # ». */
export const initial = (s: string) => { const c = fold(s.trim()).charAt(0); return /[a-z]/.test(c) ? c.toUpperCase() : /\p{L}/u.test(c) ? c.toLocaleUpperCase() : '#'; };
export function ordered(f: ActivityFile, m: ModelDef): Item[] {
  if (!m.sort) return f.items; const c = new Intl.Collator(f.lang, { sensitivity: 'variant', numeric: true });
  return f.items.map((x, i) => ({ x, i })).sort((a, b) => Number(initial(a.x.title) !== '#') - Number(initial(b.x.title) !== '#') || c.compare(a.x.title.trim(), b.x.title.trim()) || a.i - b.i).map(o => o.x);
}
export interface Node { item: Item; index: number; depth: number; pos: number; size: number; children: Node[] }
/** Arbre déduit des niveaux ; un saut de niveau est ramené au niveau suivant. */
export function tree(items: Item[]): Node[] {
  const roots: Node[] = [], stack: Node[] = [];
  items.forEach((item, index) => { const depth = Math.min(item.level ?? 0, stack.length); stack.length = depth; const n: Node = { item, index, depth, pos: 0, size: 0, children: [] }; (depth ? stack[depth - 1].children : roots).push(n); stack.push(n); });
  const mark = (l: Node[]) => l.forEach((n, i) => { n.pos = i + 1; n.size = l.length; mark(n.children); }); mark(roots); return roots;
}
export const numberOf = (i: number, k: ActivityFile['numbering']) => { if (k === 'none') return ''; if (k === 'num') return String(i + 1); let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
/** Contenus que le nouveau modèle n'affiche pas (F-097) : gardés dans le fichier, signalés avant confirmation. */
export function lost(f: ActivityFile, to: ModelDef): Need[] {
  const has: Record<Need, boolean> = { image: !!f.image, position: f.items.some(i => i.x !== undefined), when: f.items.some(i => i.when?.trim()), group: f.items.some(i => i.group?.trim()), level: f.items.some(i => i.level) };
  return (Object.keys(has) as Need[]).filter(k => has[k] && !to.needs?.includes(k) && k !== 'position');
}

export interface Problem { level: 'error' | 'warning'; code: string; item?: string; args?: Record<string, string | number> }
export function check(f: ActivityFile, m: ModelDef): Problem[] {
  const p: Problem[] = [], add = (level: Problem['level'], code: string, item?: string, args?: Problem['args']) => p.push({ level, code, item, args });
  if (!f.items.length) add('error', 'empty'); if (m.needs?.includes('image') && !f.image) add('error', 'noImage'); if (f.image && m.needs?.includes('image') && !f.image.alt?.trim()) add('warning', 'imageAlt');
  const names = new Map<string, number>(); f.items.forEach(i => names.set(fold(i.title.trim()), (names.get(fold(i.title.trim())) ?? 0) + 1));
  f.items.forEach((i, k) => {
    if (!i.title.trim()) add('error', 'noTitle', i.id); else if (m.sort && names.get(fold(i.title.trim()))! > 1) add('warning', 'twice', i.id);
    if (!i.text.trim() && !i.media) add('warning', 'noText', i.id); if (i.media?.kind === 'image' && !i.media.alt?.trim()) add('warning', 'mediaAlt', i.id); if (i.media && i.media.kind !== 'image' && !i.media.alt?.trim()) add('warning', 'transcript', i.id);
    if (m.needs?.includes('position')) { if (i.x === undefined || i.y === undefined) add('error', 'noPlace', i.id); else if (f.items.some((o, j) => j < k && o.x !== undefined && Math.hypot(o.x - i.x!, (o.y ?? 0) - i.y!) < 0.03)) add('warning', 'close', i.id); }
  });
  const t = f.theme; if (t && isHex(t.accent) && contrast(t.accent, isHex(t.background) ? t.background : '#FCFEFE') < 3) add('warning', 'contrast'); return p;
}
export const mediaRefs = (f: ActivityFile): MediaRef[] => [f.image, ...f.items.map(i => i.media)].filter((m): m is MediaRef => !!m);
