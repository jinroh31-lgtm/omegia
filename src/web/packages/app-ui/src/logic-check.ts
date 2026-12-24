// Contrôle des règles (F-200), pur : ce qui manque ou peut tourner sans fin est dit à l'auteur avant la publication.
import type { Act, LogicFile, Rule } from '@loriot/player';
export type Flaw = { code: 'name' } | { code: 'twice'; name: string } | { code: 'obj' | 'var' | 'slide' | 'none' | 'loop'; rule: string };
export const acts = (r: Rule): Act[] => [...r.do, ...(r.else ?? [])];
export function flaws(f: LogicFile, slides: string[]): Flaw[] {
  const o: Flaw[] = [], ids = new Set(f.vars.map(v => v.id)), known = new Set(slides), names = new Map<string, number>(); if (f.vars.some(v => !v.name.trim())) o.push({ code: 'name' });
  for (const v of f.vars) { const k = v.name.trim().toLowerCase(); if (!k) continue; const n = (names.get(k) ?? 0) + 1; names.set(k, n); if (n === 2) o.push({ code: 'twice', name: v.name.trim() }); }
  for (const r of f.rules) {
    const add = (code: 'obj' | 'var' | 'slide' | 'none' | 'loop') => { if (!o.some(x => 'rule' in x && x.rule === r.id && x.code === code)) o.push({ code, rule: r.id }); };
    if ((r.on === 'click' || r.on === 'hover') && !r.obj) add('obj'); if (r.on === 'change' && !ids.has(r.v ?? '')) add('var'); if (r.on !== 'change' && !known.has(r.slide ?? '')) add('slide'); if (!acts(r).length) add('none');
    for (const c of r.if ?? []) if (/^(seen|quiz):/.test(c.v) ? !known.has(c.v.slice(5)) : !ids.has(c.v)) add(c.v.includes(':') ? 'slide' : 'var');
    for (const a of acts(r)) { if ('v' in a && !ids.has(a.v)) add('var'); if ('obj' in a && !a.obj) add('obj'); if (a.do === 'go' && !['next', 'prev', 'end'].includes(a.to) && !known.has(a.to)) add('slide'); }
  }
  // variables qui se relancent l'une l'autre, sans aucune condition pour les arrêter ; ouvertures qui renvoient en rond
  const edge = new Map<string, { to: string; rule: string }[]>(), link = (a: string, to: string, rule: string) => { const l = edge.get(a) ?? []; l.push({ to, rule }); edge.set(a, l); };
  for (const r of f.rules) if (!r.once && !r.if?.length) { if (r.on === 'change') for (const a of r.do) { if (a.do === 'add' || a.do === 'toggle' || (a.do === 'set' && typeof a.val === 'string' && a.val.includes('{{'))) link(r.v!, a.v, r.id); } if (r.on === 'enter') for (const a of r.do) if (a.do === 'go') link(r.slide!, a.to === 'next' ? slides[slides.indexOf(r.slide!) + 1] ?? '' : a.to === 'prev' ? slides[slides.indexOf(r.slide!) - 1] ?? '' : a.to, r.id); }
  for (const s of edge.keys()) { const seen = new Set<string>(), walk = (n: string): boolean => { for (const e of edge.get(n) ?? []) { if (e.to === s) return true; if (!seen.has(e.to)) { seen.add(e.to); if (walk(e.to)) return true; } } return false; }; if (walk(s)) { const id = edge.get(s)![0].rule; if (!o.some(x => x.code === 'loop' && 'rule' in x && x.rule === id)) o.push({ code: 'loop', rule: id }); } }
  return o;
}
