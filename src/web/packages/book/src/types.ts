// Livre à feuilleter (F-120 à F-122) : pages en images, texte réel posé dessus, sommaire et liens.
/** Une ligne de texte : contenu, position et taille en fraction de la page, 1 si elle ouvre un paragraphe. */
export type Line = [s: string, x: number, y: number, w: number, h: number, start?: 1];
export interface Link { x: number; y: number; w: number; h: number; url?: string; /** page visée, depuis 0 */ page?: number }
export interface Page { /** en points */ w: number; h: number; img: { ref: string }; thumb?: { ref: string }; text: Line[]; links: Link[]; /** description, pour une page sans texte */ alt?: string }
export interface Entry { title: string; page: number; level: number }
export interface BookOptions { /** deux pages côte à côte quand la place le permet */ spread: 'auto' | 'single'; flip: boolean; sound: boolean; copy: boolean; /** ce qui achève le livre */ done: 'all' | 'last' | 'open'; panel: boolean }
export interface BookFile { format: 'eapsilon.book'; version: 1; id: string; title: string; lang: 'fr' | 'en'; source?: string; pages: Page[]; toc: Entry[]; opt: BookOptions; check?: { errors: string[]; warnings: string[] } }
export interface BookSaved { p: number; /** pages vues : « 0-4,7 » (la place est comptée sur les anciennes plateformes) */ seen: string }
export const OPTIONS: BookOptions = { spread: 'auto', flip: true, sound: false, copy: true, done: 'all', panel: true };
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
export function normalize(x: Partial<BookFile>): BookFile {
  const pages = (Array.isArray(x.pages) ? x.pages : []).filter(p => p?.img?.ref).map(p => ({ ...p, w: Math.max(1, num(p.w, 595)), h: Math.max(1, num(p.h, 842)), text: (p.text ?? []).filter(l => Array.isArray(l) && typeof l[0] === 'string'), links: (p.links ?? []).filter(l => l && (safeUrl(l.url) || Number.isInteger(l.page))) })), n = pages.length, o = { ...OPTIONS, ...x.opt };
  if (!['all', 'last', 'open'].includes(o.done)) o.done = 'all'; if (o.spread !== 'single') o.spread = 'auto';
  return { format: 'eapsilon.book', version: 1, id: x.id ?? 'livre', title: String(x.title ?? ''), lang: x.lang === 'en' ? 'en' : 'fr', ...(x.source ? { source: String(x.source) } : {}), pages, toc: (Array.isArray(x.toc) ? x.toc : []).filter(e => e && typeof e.title === 'string').map(e => ({ title: e.title, page: Math.max(0, Math.min(Math.max(0, n - 1), Math.round(num(e.page, 0)))), level: Math.max(0, Math.min(3, Math.round(num(e.level, 0)))) })), opt: o };
}
/** Adresses suivies depuis un livre : web et courriel seulement. */
export const safeUrl = (u?: string) => (typeof u === 'string' && /^(https?:\/\/|mailto:)/i.test(u.trim()) ? u.trim() : null);
