// Sous-titres WebVTT (F-047) : lecture tolérante avec rapport des lignes en erreur, écriture conforme.
import type { Cue } from './types';
const time = (s: string) => { const m = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(s); return m ? ((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]) : null; };
const p2 = (n: number) => String(n).padStart(2, '0');
export const stamp = (ms: number) => { const t = Math.max(0, Math.round(ms)); return `${p2(Math.floor(t / 3600000))}:${p2(Math.floor(t / 60000) % 60)}:${p2(Math.floor(t / 1000) % 60)}.${String(t % 1000).padStart(3, '0')}`; };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), un = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&');
export function parseVtt(src: string, id: () => string): { cues: Cue[]; errors: number[] } {
  const l = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n'), cues: Cue[] = [], errors: number[] = []; if (!/^WEBVTT(?:[ \t]|$)/.test(l[0] ?? '')) return { cues, errors: [1] };
  for (let i = 1; i < l.length; i++) {
    if (/^(NOTE|STYLE|REGION)(?:\s|$)/.test(l[i])) { while (i < l.length && l[i].trim()) i++; continue; }
    if (!l[i].includes('-->')) { if (l[i].trim() && !(l[i + 1] ?? '').includes('-->')) errors.push(i + 1); continue; }
    const [a, r] = l[i].split('-->'), b = r.trim().split(/\s+/)[0], s = time(a.trim()), e = time(b), at = i + 1, t: string[] = []; while (i + 1 < l.length && l[i + 1].trim()) t.push(l[++i]);
    if (s === null || e === null || e <= s) errors.push(at); else cues.push({ id: id(), start: s, end: e, text: un(t.join('\n')) });
  }
  return { cues: cues.sort((x, y) => x.start - y.start), errors };
}
export const writeVtt = (cues: Cue[]) => 'WEBVTT\n\n' + [...cues].sort((a, b) => a.start - b.start).map(c => `${stamp(c.start)} --> ${stamp(c.end)}\n${esc(c.text.replace(/\n{2,}/g, '\n').trim())}\n`).join('\n');
