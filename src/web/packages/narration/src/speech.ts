// Texte → SSML 1.1 (F-043, F-046, F-207). Balises d'auteur courtes : [pause 1 s] · [lent]…[/lent] · [rapide]…[/rapide] · [dire "x"]y[/dire].
import type { Cue, Term } from './types';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const word = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface Markup { text: string; errors: string[] }
/** Contrôle des balises avant génération : balise inconnue, non fermée ou croisée. */
export function checkMarkup(t: string): string[] {
  const bad: string[] = [], open: string[] = [];
  for (const m of t.matchAll(/\[([^\]\n]*)\]/g)) { const b = m[1].trim(); if (/^pause\s+\d+(?:[.,]\d+)?\s*(?:ms|s)$/i.test(b)) continue; const o = /^(lent|rapide|slow|fast)$/i.exec(b) ?? /^(dire|say)\s+"[^"]+"$/i.exec(b); if (o) { open.push(o[1].toLowerCase()); continue; } const c = /^\/(lent|rapide|slow|fast|dire|say)$/i.exec(b); if (c) { if (open.pop() !== c[1].toLowerCase()) bad.push(m[0]); continue; } if (/^(pause|\/|lent|rapide|slow|fast|dire|say)\b/i.test(b)) bad.push(m[0]); }
  return bad.concat(open.map(o => `[${o}]`));
}
/** Texte lu, sans balises (sous-titres, comparaison). */
export const spoken = (t: string) => t.replace(/\[(?:pause[^\]]*|\/?(?:lent|rapide|slow|fast)|(?:dire|say)\s+"[^"]*"|\/(?:dire|say))\]/gi, '').replace(/[ \t]+/g, ' ').trim();

/** Dictionnaire : le plus long d'abord, mot entier, casse respectée pour les sigles ; le terme du projet prime sur le terme commun. */
export function lexicon(project: Term[], common: Term[] = []): Term[] { const m = new Map<string, Term>(); for (const t of [...common, ...project]) if (t.term.trim() && t.say.trim()) m.set(t.term.trim(), { term: t.term.trim(), say: t.say.trim() }); return [...m.values()].sort((a, b) => b.term.length - a.term.length); }
function subs(s: string, lex: Term[]): string {
  if (!lex.length) return esc(s); const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${lex.map(t => word(t.term)).join('|')})(?![\\p{L}\\p{N}])`, 'giu'); let o = '', i = 0;
  for (const m of s.matchAll(re)) { const t = lex.find(x => x.term === m[0]) ?? lex.find(x => x.term.toLowerCase() === m[0].toLowerCase() && !(x.term.length > 1 && x.term === x.term.toUpperCase())); if (!t) continue; o += esc(s.slice(i, m.index)) + `<sub alias="${esc(t.say)}">${esc(m[0])}</sub>`; i = m.index! + m[0].length; }
  return o + esc(s.slice(i));
}
/** Segments aux limites de phrase, jamais au milieu d'un passage balisé. */
export function segments(t: string, max = 2500): string[] {
  const out: string[] = []; let cur = '', depth = 0;
  for (const s of t.split(/(?<=[.!?…])\s+|\n+/)) { if (!s.trim()) continue; if (cur && !depth && cur.length + s.length > max) { out.push(cur); cur = ''; } cur += (cur ? (s.startsWith('[pause') ? ' ' : '\n') : '') + s; depth += (s.match(/\[(?:lent|rapide|slow|fast|dire|say)\b/gi)?.length ?? 0) - (s.match(/\[\/(?:lent|rapide|slow|fast|dire|say)\]/gi)?.length ?? 0); }
  if (cur) out.push(cur); return out;
}
export function ssml(t: string, lang: string, rate: number, lex: Term[]): string {
  let o = '', i = 0; const close: string[] = [];
  for (const m of t.matchAll(/\[([^\]\n]*)\]/g)) {
    const b = m[1].trim(), p = /^pause\s+(\d+(?:[.,]\d+)?)\s*(ms|s)$/i.exec(b), r = /^(lent|rapide|slow|fast)$/i.exec(b), d = /^(?:dire|say)\s+"([^"]+)"$/i.exec(b), c = /^\/(?:lent|rapide|slow|fast|dire|say)$/i.test(b); if (!p && !r && !d && !c) continue;
    o += subs(t.slice(i, m.index), lex); i = m.index! + m[0].length;
    if (p) { let ms = Math.min(60000, Math.round(parseFloat(p[1].replace(',', '.')) * (p[2].toLowerCase() === 's' ? 1000 : 1))); for (; ms > 0; ms -= 5000) o += `<break time="${Math.min(5000, ms)}ms"/>`; }
    else if (r) { o += `<prosody rate="${/lent|slow/i.test(r[1]) ? '-25%' : '+25%'}">`; close.push('</prosody>'); } else if (d) { o += `<sub alias="${esc(d[1])}">`; close.push('</sub>'); } else o += close.pop() ?? '';
  }
  o += subs(t.slice(i), lex) + close.reverse().join(''); const pct = Math.round((rate - 1) * 100);
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><prosody rate="${pct >= 0 ? '+' : ''}${pct}%">${o.replace(/\n/g, ' <break strength="medium"/> ')}</prosody></speak>`;
}

/** Sous-titres déduits du script : phrases (deux lignes au plus), durée au prorata du nombre de caractères. */
export function cuesFromText(t: string, start: number, ms: number, id: () => string): Cue[] {
  const parts: string[] = [], quiet = new Map<number, number>(); t.split(/(\[pause\s+\d+(?:[.,]\d+)?\s*(?:ms|s)\])/i).forEach(q => { const w = /^\[pause\s+(\d+(?:[.,]\d+)?)\s*(ms|s)\]$/i.exec(q); if (w) { quiet.set(parts.length, (quiet.get(parts.length) ?? 0) + parseFloat(w[1].replace(',', '.')) * (w[2].toLowerCase() === 's' ? 1000 : 1)); return; } for (const s of spoken(q).split(/(?<=[.!?…:;])\s+|\n+/)) { let cur = ''; for (const w of s.trim().split(/\s+/)) { if (cur && cur.length + w.length + 1 > 76) { parts.push(cur); cur = ''; } cur += (cur ? ' ' : '') + w; } if (cur) parts.push(cur); } });
  const n = parts.reduce((a, p) => a + p.length, 0), hush = Math.min(ms * 0.8, [...quiet.values()].reduce((a, b) => a + b, 0)), k0 = hush / Math.max(1, [...quiet.values()].reduce((a, b) => a + b, 0)), talk = ms - hush; let at = start;
  return parts.map((p, i) => { at += (quiet.get(i) ?? 0) * k0; const e = at + (talk * p.length) / Math.max(1, n), k = p.length > 40 ? p.lastIndexOf(' ', Math.ceil(p.length / 2) + 4) : -1, c = { id: id(), start: Math.round(at), end: Math.round(e), text: k > 0 ? p.slice(0, k) + '\n' + p.slice(k + 1) : p }; at = e; return c; });
}
