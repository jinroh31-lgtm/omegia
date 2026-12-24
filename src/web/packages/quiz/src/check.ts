// Contrôle du quiz avant publication (F-064…F-081) : partagé par l'éditeur et les tests. Codes + arguments, textes dans labels.
import { maxPoints, parseCloze } from './score';
import { graded, type Question, type QuizFile } from './types';
export interface Problem { level: 'error' | 'warning'; code: string; q?: string; args?: Record<string, string | number> }

export function questionProblems(f: QuizFile, q: Question): Problem[] {
  const out: Problem[] = [], g = graded(f, q);
  const err = (code: string, args?: Problem['args']) => out.push({ level: 'error', code, q: q.id, args }), warn = (code: string, args?: Problem['args']) => out.push({ level: 'warning', code, q: q.id, args });
  if (q.type !== 'info' && !q.prompt.trim()) err('noPrompt');
  const c = (q.choices ?? []).filter(x => x.text.trim() || x.media);
  switch (q.type) {
    case 'single': case 'truefalse': case 'multiple': {
      if (c.length < 2) err('fewChoices');
      if ((q.choices ?? []).some(x => !x.text.trim() && !x.media)) warn('emptyChoice');
      const ok = c.filter(x => x.correct).length;
      if (g && ok === 0) err('noCorrect');
      if (q.type !== 'multiple' && g && ok > 1) err('manyCorrect');
      if (q.type === 'multiple' && q.maxSelect && g && q.maxSelect < ok) err('limitTooLow', { n: q.maxSelect, k: ok });
      break;
    }
    case 'short': if (g && !(q.accept ?? []).some(x => x.trim())) err('noAccept'); break;
    case 'numeric':
      if (g && !(q.conditions ?? []).length) err('noCondition');
      for (const x of q.conditions ?? []) { if (!Number.isFinite(x.a) || (x.op === 'between' && !Number.isFinite(x.b))) err('badNumber'); else if (x.op === 'between' && x.b! < x.a) err('reversed'); } break;
    case 'sequence': if ((q.items ?? []).length < 2) err('fewItems'); else if (new Set(q.items!.map(x => x.text)).size === 1) err('sameItems'); break;
    case 'matching': if ((q.pairs ?? []).length < 2) err('fewPairs'); if ((q.pairs ?? []).some(p => !p.left.trim() || !p.right.trim())) err('emptyPair'); break;
    case 'cloze': {
      const { blanks } = parseCloze(q); if (!blanks.length) err('noBlank');
      if (q.clozeMode === 'list' && blanks.some(b => b.options.length < 2)) err('fewOptions');
      break;
    }
    case 'hotspot':
      if (!q.media) err('noImage'); if (g && !(q.zones ?? []).some(z => z.correct)) err('noZone');
      if (q.media && !(q.zones ?? []).some(z => !z.correct)) warn('noDecoyZone'); break;
    case 'sort': if (!(q.targets ?? []).length || !(q.objects ?? []).length) err('noTarget'); else if (g && !q.objects!.some(o => o.target)) err('noCorrect'); break;
    case 'likert': if (!(q.statements ?? []).length) err('noStatement'); else if (q.statements!.some(s => !s.text.trim())) err('emptyStatement'); if ((q.scale ?? []).length < 2) err('shortScale'); break;
  }
  if (q.media?.kind === 'image' && !q.media.alt?.trim()) warn('noAlt');
  for (const m of [q.media, ...(q.choices ?? []).map(c => c.media)]) if (m && m.kind !== 'image' && !m.alt?.trim() && !m.cues?.length) { warn('noCues'); break; }
  if (q.layout?.mode === 'free') {
    const b = q.layout.boxes, over = (a: { x: number; y: number; w: number; h: number }, c: typeof a) => a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
    for (const o of q.layout.objects ?? []) { if (o.x < -0.001 || o.y < -0.001 || o.x + o.w > 1.001 || o.y + o.h > 1.001) warn('objOut'); if (b && over(o, b.answers)) warn('objOver'); if (o.kind === 'image' && !o.media?.alt?.trim()) warn('objNoAlt'); }
  }
  return out;
}

export function check(f: QuizFile): Problem[] {
  const out: Problem[] = [], all = f.groups.flatMap(g => g.questions), used = f.groups.filter(g => g.mode !== 'excluded').flatMap(g => g.questions);
  if (!used.some(q => q.type !== 'info')) out.push({ level: 'error', code: 'emptyQuiz' });
  for (const q of all) out.push(...questionProblems(f, q));
  for (const g of f.groups) if (g.mode === 'draw') { const n = g.questions.filter(q => q.type !== 'info').length; if ((g.draw ?? 0) > n) out.push({ level: 'warning', code: 'drawTooMany', args: { g: g.title, n } }); let k = 0, big = 0; for (const q of g.questions) if (q.type !== 'info') { k = q.linked ? k + 1 : 1; big = Math.max(big, k); } if (big > (g.draw ?? 0)) out.push({ level: 'warning', code: 'linkedTooMany', args: { g: g.title, n: big } }); }
  // embranchements : cible supprimée, tirage, boucle sans sortie (graphe : suite naturelle et destinations, F-076)
  const ids = used.map(q => q.id), random = f.settings.shuffleQuestions || f.groups.some(g => g.mode === 'draw') || !!f.settings.groupsDraw;
  const edges = new Map<string, (string | null)[]>();
  used.forEach((q, i) => {
    const nx = ids[i + 1] ?? null, to: (string | null)[] = [];
    for (const k of ['correct', 'incorrect'] as const) {
      const b = graded(f, q) ? q.branch?.[k] : undefined;
      if (b?.kind === 'question') {
        if (!ids.includes(b.id)) { out.push({ level: 'error', code: 'branchMissing', q: q.id }); to.push(nx); }
        else { to.push(b.id); if (random) out.push({ level: 'warning', code: 'branchRandom', q: q.id }); }
      } else to.push(b?.kind === 'end' ? null : nx);
    }
    edges.set(q.id, to);
  });
  const exits = new Set<string>(); for (let ch = true; ch;) { ch = false; for (const [k, v] of edges) if (!exits.has(k) && v.some(x => x === null || exits.has(x))) { exits.add(k); ch = true; } }
  const stuck = ids.find(i => !exits.has(i)); if (stuck) out.push({ level: 'error', code: 'loop', q: stuck });
  if (f.kind === 'graded') {
    const p = f.settings.passing; if (p.kind === 'percent' && (p.value > 100 || p.value < 0)) out.push({ level: 'error', code: 'badThreshold' });
    const { min, max } = maxRange(f); if (p.kind === 'points' && p.value > max) out.push({ level: 'error', code: 'thresholdTooHigh', args: { max } });
    if (min !== max) out.push({ level: 'warning', code: p.kind === 'points' ? 'variableMaxPoints' : 'variableMax', args: { min, max } });
    const m = (f.settings.grades ?? []).map(x => x.min); if (new Set(m).size !== m.length) out.push({ level: 'error', code: 'gradesOverlap' });
  }
  const s = f.settings; if (s.end.kind === 'url' && !/^https?:\/\//i.test(s.end.url)) out.push({ level: 'error', code: 'badUrl' });
  return out;
}

/** Score maximal possible selon le tirage (F-077). */
export function maxRange(f: QuizFile): { min: number; max: number } {
  const per = f.groups.filter(g => g.mode !== 'excluded' && g.questions.length).map(g => {
    const p = g.questions.filter(q => q.type !== 'info').map(q => maxPoints(f, q)).sort((a, b) => a - b), n = g.mode === 'draw' ? Math.min(g.draw ?? p.length, p.length) : p.length;
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0); return { min: sum(p.slice(0, n)), max: sum(p.slice(p.length - n)) };
  });
  const k = f.settings.groupsDraw && f.settings.groupsDraw < per.length ? f.settings.groupsDraw : per.length;
  const lo = per.map(x => x.min).sort((a, b) => a - b).slice(0, k), hi = per.map(x => x.max).sort((a, b) => b - a).slice(0, k);
  return { min: lo.reduce((a, b) => a + b, 0), max: hi.reduce((a, b) => a + b, 0) };
}

