// Puces et numéros de l'hôte (F-003).
import type { Paragraph } from '@loriot/model-types';

/** Puces des polices de symboles, en caractères ordinaires : l'appareil de l'apprenant n'a pas forcément ces polices. */
const WING: Record<string, string> = { l: '●', '¡': '○', m: '❍', n: '■', o: '□', p: '❐', q: '❑', r: '❒', s: '⬧', t: '⧫', u: '◆', v: '❖', w: '⬥', x: '⌧', '§': '▪', '¨': '◻', 'Ø': '➢', 'ü': '✓', 'û': '✗', 'þ': '☑', 'ý': '☒', 'à': '→', 'ß': '←', 'á': '↑', 'â': '↓', 'è': '➔', 'ð': '⇨', 'ï': '⇦', 'ñ': '⇧', 'ò': '⇩', F: '☞', E: '☜', J: '☺', L: '☹', '(': '☎', '*': '✉', '!': '✏', 'Ü': '➲', '«': '★', '¶': '✰', T: '❄', R: '☼', 'Ÿ': '•', 'ž': '·' };
const SYMB: Record<string, string> = { '·': '•', '®': '→', 'Þ': '⇒', '¨': '♦', '-': '−', '©': '♥', 'ª': '♠', '§': '♣' };
const glyph = (c: string) => { const k = c.codePointAt(0) ?? 0; return k >= 0xf020 && k <= 0xf0ff ? String.fromCharCode(k - 0xf000) : c; };
const roman = (n: number) => { let s = ''; for (const [v, t] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) while (n >= v) { s += t; n -= v; } return s; };
const alpha = (n: number) => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1);
export function numeral(scheme: string, n: number): string {
  if (/^circleNumWdBlack/.test(scheme)) return n <= 10 ? String.fromCodePoint(0x2775 + n) : n <= 20 ? String.fromCodePoint(0x24ea + n - 10) : String(n);
  if (/^circleNum/.test(scheme)) return n <= 20 ? String.fromCodePoint(0x245f + n) : String(n);
  const b = /^alpha/.test(scheme) ? alpha(n) : /^roman/.test(scheme) ? roman(n) : String(n), t = /^(alpha|roman)Uc/.test(scheme) ? b.toUpperCase() : b;
  return /ParenBoth$/.test(scheme) ? `(${t})` : /ParenR$/.test(scheme) ? `${t})` : /Period$/.test(scheme) ? `${t}.` : /Minus$/.test(scheme) ? `- ${t} -` : t;
}
/** Puce de chaque paragraphe. Un numéro continue tant que rien de même niveau, ou de niveau supérieur, ne s'intercale. */
export function markers(ps: Paragraph[]): ({ text: string; font?: string } | null)[] {
  const run: ({ key: string; n: number } | undefined)[] = [];
  return ps.map(p => {
    const b = p.bullet; if (!p.runs.length) return null;   // une ligne vide ne porte pas de numéro et n'arrête pas la suite
    run.length = Math.min(run.length, p.level + 1);
    if (!b || b.kind === 'none') { run[p.level] = undefined; return null; }
    if (b.kind === 'autoNum') { const s = b.scheme ?? 'arabicPeriod', key = `${s} ${b.startAt ?? 1}`, c = run[p.level], n = c?.key === key ? c.n + 1 : b.startAt ?? 1; run[p.level] = { key, n }; return { text: numeral(s, n), ...(b.font && !/^circle/.test(s) ? { font: b.font.latin } : {}) }; }
    run[p.level] = undefined; const f = b.font?.latin ?? '', c = glyph(b.char ?? '•');
    if (/^wingdings$/i.test(f)) return { text: WING[c] ?? '•', font: 'Segoe UI Symbol' }; if (/^wingdings [23]$/i.test(f)) return { text: '•' }; if (/^symbol$/i.test(f)) return { text: SYMB[c] ?? c }; return { text: c, ...(f ? { font: f } : {}) };
  });
}
