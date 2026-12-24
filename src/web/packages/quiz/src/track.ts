// Relevé des réponses pour la plateforme (F-065…F-072, F-146) : neutre, mis en forme par l'adaptateur SCORM.
import { mathText } from './math';
import { parseCloze } from './score';
import { fill } from './rich';
import type { QuizRun } from './run';
import type { Question } from './types';
export interface Interaction { id: string; type: 'choice' | 'true-false' | 'fill-in' | 'long-fill-in' | 'numeric' | 'sequencing' | 'matching' | 'likert' | 'other'; response: string[] | [string, string][] | string; correct?: string[] | [string, string][] | string; result: 'correct' | 'incorrect' | 'neutral'; weighting: number; latencyMs: number; description: string }
export const plain = (s: string) => s.replace(/\$(?=\S)([^$\n]*?\S)\$(?!\d)/g, (_, m: string) => mathText(m)).replace(/\*\*?|\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^[-•]\s+/gm, '').replace(/\s+/g, ' ').trim();

export function interactions(run: QuizRun, prefix: string): Interaction[] {
  const out: Interaction[] = [];
  for (const q of run.list) {
    const st = run.st(q.id); if (q.type === 'info' || st.skip) continue;
    const g = run.isGraded(q), base = { id: `${prefix}_${q.id}`, result: g ? (st.ok ? 'correct' : 'incorrect') : 'neutral', weighting: g ? (q.points ?? run.f.settings.points) : 0, latencyMs: st.ms, description: plain(fill(q.prompt, run.s.vars)) } as const;
    const a = st.a, text = (id: string) => plain((q.choices ?? q.items ?? []).find(x => x.id === id)?.text ?? id);
    const map = a?.t === 'map' ? a.v : {};
    switch (q.type) {
      case 'single': case 'multiple': out.push({ ...base, type: 'choice', response: a?.t === 'ids' ? a.v.map(text) : [], correct: g ? q.choices!.filter(c => c.correct).map(c => plain(c.text)) : undefined }); break;
      case 'truefalse': out.push({ ...base, type: 'true-false', response: a?.t === 'ids' && a.v[0] ? String(a.v[0] === q.choices![0].id) : '', correct: g ? String(!!q.choices![0].correct) : undefined }); break;
      case 'short': out.push({ ...base, type: 'fill-in', response: a?.t === 'text' ? a.v : '', correct: g ? q.accept?.[0] : undefined }); break;
      case 'essay': out.push({ ...base, type: 'long-fill-in', response: a?.t === 'text' ? a.v : '' }); break;
      case 'numeric': { const c = q.conditions?.[0]; out.push({ ...base, type: 'numeric', response: a?.t === 'text' ? a.v : '', correct: g && c?.op === 'eq' ? String(c.a) : undefined }); break; }
      case 'sequence': out.push({ ...base, type: 'sequencing', response: a?.t === 'ids' ? a.v.map(text) : [], correct: q.items!.map(i => plain(i.text)) }); break;
      case 'matching': out.push({ ...base, type: 'matching', response: q.pairs!.filter(p => map[p.id]).map(p => [plain(p.left), plain(map[p.id])] as [string, string]), correct: q.pairs!.map(p => [plain(p.left), plain(p.right)] as [string, string]) }); break;
      case 'sort': { const t = (id?: string) => plain(q.targets!.find(x => x.id === id)?.text ?? '-'); out.push({ ...base, type: 'matching', response: q.objects!.filter(o => map[o.id]).map(o => [plain(o.text), t(map[o.id])] as [string, string]), correct: q.objects!.filter(o => o.target).map(o => [plain(o.text), t(o.target)] as [string, string]) }); break; }
      case 'cloze': out.push({ ...base, type: 'fill-in', response: a?.t === 'blanks' ? a.v.map(x => x || '-').join(' ; ') : '', correct: parseCloze(q).blanks.map(b => b.answers[0]).join(' ; ') }); break;
      case 'hotspot': out.push({ ...base, type: 'other', response: hotspotText(q, a) , correct: q.zones!.filter(z => z.correct).map(z => z.name).join(' ; ') }); break;
      case 'likert': for (const s of q.statements!) out.push({ ...base, id: `${base.id}_${s.id}`, type: 'likert', response: map[s.id] ? (q.scale![Number(map[s.id]) - 1] ?? '') : '', description: plain(s.text) }); break;
    }
  }
  return out;
}
import { inZone } from './score';
import type { Answer } from './types';
export function hotspotText(q: Question, a: Answer | undefined): string {
  if (a?.t === 'ids') return a.v.map(id => q.zones!.find(z => z.id === id)?.name ?? '-').join(' ; ');
  if (a?.t === 'points') return a.v.map(p => q.zones!.find(z => inZone(z, p))?.name ?? '-').join(' ; ');
  return '';
}
