// Formats de nombres et de dates des graphiques (F-007), au format du tableur.
const DAY = 86400000; let shown = typeof document === 'undefined' ? 'fr' : '';
const lang = () => shown || document.documentElement.lang || 'fr';
export const useLang = (l: string) => { shown = l; };
const nf = new Map<string, Intl.NumberFormat>();
const num = (v: number, min: number, max: number, group: boolean) => { const k = `${lang()} ${min} ${max} ${group}`; let f = nf.get(k); if (!f) nf.set(k, f = new Intl.NumberFormat(lang(), { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: group })); return f.format(v).replace(/\u202f/g, '\u00a0'); };
const plain = (v: number) => num(+v.toPrecision(11), 0, 10, false);
/** Coupe un format en morceaux : texte littéral, ou suite de signes de format. */
function parts(f: string): { lit?: string; f?: string }[] {
  const o: { lit?: string; f?: string }[] = []; let cur = ''; const flush = () => { if (cur) o.push({ f: cur }); cur = ''; };
  for (let i = 0; i < f.length; i++) { const c = f[i]; if (c === '"') { const j = f.indexOf('"', i + 1); flush(); o.push({ lit: f.slice(i + 1, j < 0 ? f.length : j) }); i = j < 0 ? f.length : j; } else if (c === '\\') { flush(); o.push({ lit: f[++i] ?? '' }); } else if (c === '_') { flush(); o.push({ lit: '\u2009' }); i++; } else if (c === '*') i++; else if (c === '[') { const j = f.indexOf(']', i), t = f.slice(i + 1, j); flush(); const m = /^\$([^-]*)/.exec(t); if (m) o.push({ lit: m[1] }); else if (/^h+$|^m+$|^s+$/i.test(t)) o.push({ f: `[${t}]` }); i = j < 0 ? f.length : j; } else cur += c; }
  flush(); return o;
}
const isDate = (f: string) => /[ymdhs]/i.test(f.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '').replace(/General|Standard/gi, ''));
/** Date courte du système : le fichier l'écrit toujours à l'américaine, l'hôte l'affiche dans la langue du lecteur. */
const SHORT = /^(\[\$-[^\]]*\])?(m\/d\/yyyy|mm-dd-yy|m\/d\/yy)$/i;
function date(v: number, f: string): string {
  if (SHORT.test(f)) return new Intl.DateTimeFormat(lang(), { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }).format(new Date(Math.round((v - 25569) * DAY)));
  const d = new Date(Math.round((v - 25569) * DAY)), L = lang(), t = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(L, { ...o, timeZone: 'UTC' }).format(d), p2 = (n: number) => String(n).padStart(2, '0'), ap = /am\/pm|a\/p/i.test(f); let hour = false;
  return parts(f).map(q => q.lit ?? q.f!.replace(/am\/pm|a\/p|y+|m+|d+|h+|s+/gi, (k, at: number, all: string) => {
    const c = k[0].toLowerCase(), n = k.length; if (/^a/i.test(k)) return d.getUTCHours() < 12 ? 'AM' : 'PM';
    if (c === 'y') return n <= 2 ? p2(d.getUTCFullYear() % 100) : String(d.getUTCFullYear()); if (c === 'd') return n === 1 ? String(d.getUTCDate()) : n === 2 ? p2(d.getUTCDate()) : t({ weekday: n === 3 ? 'short' : 'long' });
    if (c === 'h') { hour = true; const h = ap ? d.getUTCHours() % 12 || 12 : d.getUTCHours(); return n > 1 ? p2(h) : String(h); } if (c === 's') return n > 1 ? p2(d.getUTCSeconds()) : String(d.getUTCSeconds());
    if (hour && n <= 2 || /^:?s/i.test(all.slice(at + n))) return n > 1 ? p2(d.getUTCMinutes()) : String(d.getUTCMinutes()); return n === 1 ? String(d.getUTCMonth() + 1) : n === 2 ? p2(d.getUTCMonth() + 1) : n === 5 ? t({ month: 'narrow' }) : t({ month: n === 3 ? 'short' : 'long' });
  })).join('');
}
export function format(v: number, f?: string): string {
  if (!f || /^(general|standard|@)$/i.test(f)) return plain(v); if (isDate(f)) return date(v, f.split(';')[0]);
  const s = f.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/); let k = s[0], neg = v < 0; if (v < 0 && s.length > 1) { k = s[1]; neg = false; } else if (v === 0 && s.length > 2) k = s[2]; let a = Math.abs(v); const p = parts(k), all = p.map(x => x.f ?? '').join('');
  if (/general|standard/i.test(all)) return (neg ? '-' : '') + p.map(x => x.lit ?? x.f!.replace(/general|standard/i, plain(a))).join('');
  a *= 100 ** (all.match(/%/g)?.length ?? 0); const tail = /[0#?](,+)(?:[^0#?,]*)$/.exec(all.replace(/\..*$/, m => m.replace(/[^,]/g, ''))) ?? /(,+)$/.exec(all); if (tail) a /= 1000 ** tail[1].length;
  const core = /[0#?][0#?,]*(?:\.[0#?]*)?(?:E[+-]0+)?|\.[0#?]+/i.exec(all)?.[0] ?? '', dec = core.split(/E/i)[0].split('.')[1] ?? '', min = (dec.match(/0/g) ?? []).length, exp = /E([+-])(0+)/i.exec(core); let txt: string;
  if (exp) { const e = a ? Math.floor(Math.log10(a)) : 0; txt = `${num(a / 10 ** e, min, dec.length, false)}E${e < 0 ? '-' : exp[1] === '+' ? '+' : ''}${String(Math.abs(e)).padStart(exp[2].length, '0')}`; } else { txt = num(a, min, dec.length, /[0#?],[0#?]/.test(core)); const w = (core.split('.')[0].match(/0/g) ?? []).length, int = txt.match(/^\d*/)![0]; if (int.length < w) txt = '0'.repeat(w - int.length) + txt; if (w === 0 && /^0(?=\D|$)/.test(txt) && core) txt = txt.replace(/^0/, ''); }
  let put = false; const out = p.map(x => x.lit ?? x.f!.replace(/[0#?][0#?,]*(?:\.[0#?]*)?(?:E[+-]0+)?|\.[0#?]+/i, m => { if (put) return ''; put = true; return core ? txt : m; }).replace(/,+$/, '')).join(''); return (neg && /[1-9]/.test(txt) ? '-' : '') + out;
}
