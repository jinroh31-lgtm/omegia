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
  const has: Record<Need, boolean> = { image: !!f.image, position: f.items.some(i => i.x !== undefined), when: f.items.some(i => i.when?.trim()), group: f.items.some(i => i.group?.trim()), level: f.items.some(i => i.level), bin: false, points: f.items.some(i => i.points !== undefined), zone: f.items.some(i => i.zone) };
  if (to.needs?.includes('bin')) has.group = false;
  return (Object.keys(has) as Need[]).filter(k => has[k] && !to.needs?.includes(k) && k !== 'position');
}

/** Catégories dans l'ordre où elles apparaissent. */
export const bins = (items: Item[]) => [...new Set(items.map(i => i.group?.trim() ?? '').filter(Boolean))];
/** Ordre mélangé mais toujours le même pour une activité : la reprise retrouve les cartes à leur place. */
export const mixed = <T extends { id: string }>(l: T[], seed: string): T[] => { const h = (s: string) => { let n = 2166136261; for (const c of seed + s) n = Math.imul(n ^ c.codePointAt(0)!, 16777619); return n >>> 0; }; return [...l].sort((a, b) => h(a.id) - h(b.id)); };
/** Saisie attendue : casse, accents et espaces en trop sans importance. */
export const sameText = (a: string, b: string) => fold(a).trim().replace(/\s+/g, ' ') === fold(b).trim().replace(/\s+/g, ' ');
export interface Problem { level: 'error' | 'warning'; code: string; item?: string; args?: Record<string, string | number> }
export function check(f: ActivityFile, m: ModelDef): Problem[] {
  const p: Problem[] = [], add = (level: Problem['level'], code: string, item?: string, args?: Problem['args']) => p.push({ level, code, item, args });
  if (!f.items.length) add('error', 'empty'); if (m.needs?.includes('image') && !f.image) add('error', 'noImage'); if (f.image && m.needs?.includes('image') && !f.image.alt?.trim()) add('warning', 'imageAlt');
  const names = new Map<string, number>(); f.items.forEach(i => names.set(fold(i.title.trim()), (names.get(fold(i.title.trim())) ?? 0) + 1));
  f.items.forEach((i, k) => {
    if (!i.title.trim()) { if (m.view !== 'page') add('error', 'noTitle', i.id); } else if (m.sort && names.get(fold(i.title.trim()))! > 1) add('warning', 'twice', i.id);
    if (m.needs?.includes('bin') && !i.group?.trim()) add('error', 'noBin', i.id);
    if (m.view === 'sim') { if (i.media?.kind !== 'image') add('error', 'noShot', i.id); else if (!i.zone) add('error', 'noZone', i.id); }
    if (!['sort', 'sim'].includes(m.view) && !i.text.trim() && !i.media) add('warning', 'noText', i.id); if (i.media?.kind === 'image' && !i.media.alt?.trim()) add('warning', 'mediaAlt', i.id); if (i.media && i.media.kind !== 'image' && !i.media.alt?.trim()) add('warning', 'transcript', i.id);
    if (m.needs?.includes('position')) { if (i.x === undefined || i.y === undefined) add('error', 'noPlace', i.id); else if (f.items.some((o, j) => j < k && o.x !== undefined && Math.hypot(o.x - i.x!, (o.y ?? 0) - i.y!) < 0.03)) add('warning', 'close', i.id); }
  });
  if (m.needs?.includes('bin') && f.items.length && bins(f.items).length < 2) add('error', 'oneBin');
  const t = f.theme; if (t && isHex(t.accent) && contrast(t.accent, isHex(t.background) ? t.background : '#FCFEFE') < 3) add('warning', 'contrast'); return p;
}
export const mediaRefs = (f: ActivityFile): MediaRef[] => [f.image, ...f.items.map(i => i.media)].filter((m): m is MediaRef => !!m);
