// Évaluation et barème (F-065…F-074, décision I-38). Fonctions pures.
// Ordre de calcul : points de la réponse (selon la formule) → pénalités → réduction par tentative → plancher à zéro
// (sauf « autoriser le négatif »). Arrondi à deux décimales sur le total seulement ; seuil comparé à la valeur non arrondie.
import { graded, type Answer, type NumCondition, type Question, type QuizFile } from './types';

export interface Evaluation { answered: boolean; correct: boolean; right: number; wrong: number; total: number; perChoice: number }

export function normText(s: string, o: { caseSensitive?: boolean; ignoreAccents?: boolean } = {}): string {
  let t = s.normalize('NFC').replace(/[\u2019\u02bc]/g, "'").replace(/\s+/g, ' ').trim();
  if (!o.caseSensitive) t = t.toLocaleLowerCase();
  if (o.ignoreAccents) t = t.normalize('NFD').replace(/\p{Mn}/gu, '');
  return t;
}
/** Nombre saisi : virgule ou point décimal, espaces de milliers (y compris insécables), signe moins typographique. */
export function parseNumber(s: string): number | null {
  let t = s.replace(/[\s\u00a0\u202f']/g, '').replace(/\u2212/g, '-');
  const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
  if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (c >= 0) t = t.split(',').length > 2 ? t.replace(/,/g, '') : t.replace(',', '.');
  else if (t.split('.').length > 2) t = t.replace(/\./g, '');
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
}
export function numOk(n: number, c: NumCondition): boolean {
  const e = 1e-9 * Math.max(1, Math.abs(c.a));
  switch (c.op) {
    case 'eq': return Math.abs(n - c.a) <= e; case 'ne': return Math.abs(n - c.a) > e;
    case 'between': return n >= c.a - e && n <= (c.b ?? c.a) + e;
    case 'gt': return n > c.a + e; case 'ge': return n >= c.a - e; case 'lt': return n < c.a - e; case 'le': return n <= c.a + e;
  }
}
/** Texte à trous : segments fixes et trous. `[[bonne|variante]]` ; en liste, la bonne option est préfixée par `*` (sinon la première). */
export interface Blank { options: string[]; answers: string[] }
export function parseCloze(q: Question): { parts: string[]; blanks: Blank[] } {
  const parts: string[] = [], blanks: Blank[] = []; let last = 0;
  for (const m of (q.text ?? '').matchAll(/\[\[([^\]]+)\]\]/g)) {
    parts.push(q.text!.slice(last, m.index)); last = m.index! + m[0].length;
    const raw = m[1].split('|').map(x => x.trim()).filter(Boolean);
    const star = raw.filter(x => x.startsWith('*')).map(x => x.slice(1).trim());
    const options = raw.map(x => (x.startsWith('*') ? x.slice(1).trim() : x));
    blanks.push({ options, answers: q.clozeMode === 'list' ? (star.length ? star : options.slice(0, 1)) : options });
  }
  parts.push((q.text ?? '').slice(last));
  return { parts, blanks };
}
export function inZone(z: { shape: string; x: number; y: number; w: number; h: number }, [x, y]: [number, number]): boolean {
  if (z.shape === 'ellipse') { const a = (x - z.x - z.w / 2) / (z.w / 2), b = (y - z.y - z.h / 2) / (z.h / 2); return a * a + b * b <= 1; }
  return x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h;
}

export function evaluate(q: Question, a: Answer | undefined): Evaluation {
  const e: Evaluation = { answered: false, correct: false, right: 0, wrong: 0, total: 1, perChoice: 0 };
  switch (q.type) {
    case 'single': case 'truefalse': case 'multiple': {
      const ch = q.choices ?? [], sel = a?.t === 'ids' ? a.v : [];
      e.total = ch.filter(c => c.correct).length; e.answered = sel.length > 0;
      for (const c of ch) if (sel.includes(c.id)) { if (c.correct) e.right++; else e.wrong++; e.perChoice += c.points ?? 0; }
      e.correct = q.type === 'multiple' ? e.right === e.total && e.wrong === 0 && e.total > 0 : e.right === 1 && e.wrong === 0; break;
    }
    case 'short': {
      const v = a?.t === 'text' ? normText(a.v, q) : ''; e.answered = v !== '';
      e.correct = e.answered && (q.accept ?? []).some(x => normText(x, q) === v); break;
    }
    case 'numeric': {
      const s = a?.t === 'text' ? a.v.trim() : ''; e.answered = s !== ''; const n = parseNumber(s);
      e.correct = n !== null && (q.conditions ?? []).some(c => numOk(n, c)); break;
    }
    case 'sequence': {
      const it = q.items ?? [], v = a?.t === 'ids' ? a.v : []; e.answered = v.length > 0; e.total = it.length;
      const txt = (id: string) => { const x = it.find(i => i.id === id); return x ? x.text + '\u0000' + (x.media?.ref ?? '') : ''; }; // deux éléments identiques sont interchangeables
      it.forEach((x, i) => { if (v[i] !== undefined && txt(v[i]) === txt(x.id)) e.right++; else e.wrong++; });
      e.correct = e.answered && e.right === e.total; break;
    }
    case 'matching': {
      const p = q.pairs ?? [], v = a?.t === 'map' ? a.v : {}; e.total = p.length;
      for (const x of p) { const g = v[x.id]; if (!g) continue; e.answered = true; if (normText(g) === normText(x.right)) e.right++; else e.wrong++; }
      e.correct = e.right === e.total && e.total > 0; break;
    }
    case 'cloze': {
      const { blanks } = parseCloze(q), v = a?.t === 'blanks' ? a.v : []; e.total = blanks.length;
      blanks.forEach((b, i) => { const g = normText(v[i] ?? '', q); if (!g) return; e.answered = true; if (b.answers.some(x => normText(x, q) === g)) e.right++; else e.wrong++; });
      e.correct = e.right === e.total && e.total > 0; break;
    }
    case 'hotspot': {
      const z = q.zones ?? [], good = z.filter(x => x.correct); e.total = good.length;
      const hit = new Set<string>();
      if (a?.t === 'ids') { e.answered = a.v.length > 0; for (const id of a.v) if (good.some(x => x.id === id)) hit.add(id); else e.wrong++; }
      else if (a?.t === 'points') {
        e.answered = a.v.length > 0;
        for (const p of a.v) { const f = good.find(x => !hit.has(x.id) && inZone(x, p)); if (f) hit.add(f.id); else e.wrong++; }
      }
      e.right = hit.size; e.correct = e.right === e.total && e.wrong === 0 && e.total > 0; break;
    }
    case 'sort': {
      const o = q.objects ?? [], v = a?.t === 'map' ? a.v : {}; e.total = o.filter(x => x.target).length;
      for (const x of o) { const g = v[x.id]; if (!g) continue; e.answered = true; if (g === x.target) e.right++; else e.wrong++; }
      e.correct = e.right === e.total && e.wrong === 0 && e.total > 0; break;
    }
    case 'likert': { const v = a?.t === 'map' ? a.v : {}; e.total = q.statements?.length ?? 0; e.answered = Object.values(v).some(Boolean); break; }
    case 'essay': e.answered = a?.t === 'text' && a.v.trim() !== ''; break;
    case 'info': e.answered = true; break;
  }
  return e;
}

export interface Rule { points: number; penalty: number; noAnswerPenalty: number; reduction: number; attempts: number }
export function rule(f: QuizFile, q: Question): Rule {
  const s = f.settings;
  return { points: q.points ?? s.points, penalty: q.penalty ?? s.penalty, noAnswerPenalty: q.noAnswerPenalty ?? s.noAnswerPenalty, reduction: q.attemptReduction ?? s.attemptReduction, attempts: q.attempts ?? s.attempts };
}
export function maxPoints(f: QuizFile, q: Question): number {
  if (!graded(f, q)) return 0;
  if (q.partial !== 'perChoice') return rule(f, q).points;
  const pos = (q.choices ?? []).map(c => c.points ?? 0).filter(p => p > 0).sort((a, b) => b - a);
  return pos.slice(0, q.type === 'multiple' ? q.maxSelect || pos.length : 1).reduce((a, b) => a + b, 0);
}
/** Points obtenus à la tentative n (1, 2, …), non arrondis. */
export function score(f: QuizFile, q: Question, ev: Evaluation, attempt: number): number {
  if (!graded(f, q)) return 0;
  const r = rule(f, q); let p: number;
  if (!ev.answered) p = -r.noAnswerPenalty;
  else if (q.partial === 'perChoice') p = ev.perChoice; // les pénalités sont dans les points de chaque réponse
  else {
    if (ev.correct) p = r.points;
    else if (q.partial === 'proportion') p = ev.total ? (r.points * ev.right) / ev.total : 0;
    else if (q.partial === 'rightMinusWrong') p = ev.total ? (r.points * Math.max(0, ev.right - ev.wrong)) / ev.total : 0;
    else p = 0;
    if (p === 0) p = -r.penalty;                        // la pénalité ne s'ajoute pas à un crédit partiel
  }
  if (p > 0) p *= Math.max(0, 1 - (r.reduction / 100) * (attempt - 1));
  return f.settings.allowNegative ? p : Math.max(0, p);
}
export const round2 = (n: number) => Math.round((n + Math.sign(n) * 1e-9) * 100) / 100;
