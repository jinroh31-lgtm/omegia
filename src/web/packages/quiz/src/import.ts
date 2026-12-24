// Import tabulaire (F-078) : lignes (CSV ou feuille de classeur, lues par l'application) → questions + rapport des rejets.
// Colonnes reconnues par leur titre, dans n'importe quel ordre : Type, Question, Bonne réponse, Mauvaises réponses,
// Points, Retour bonne réponse, Retour mauvaise réponse, Groupe. Plusieurs réponses : séparées par « | ».
import { normText } from './score';
import type { Question, QuestionType } from './types';
export interface ImportReport { questions: { group: string; q: Question }[]; rejected: { row: number; reason: string }[] }
const COL: Record<string, string[]> = {
  type: ['type'], prompt: ['question', 'enonce'], good: ['bonne reponse', 'bonnes reponses', 'correct', 'correct answer'], bad: ['mauvaises reponses', 'mauvaise reponse', 'incorrect', 'wrong answers'],
  points: ['points'], fbOk: ['retour bonne reponse', 'feedback correct'], fbKo: ['retour mauvaise reponse', 'feedback incorrect'], group: ['groupe', 'group'],
};
const TYPE: Record<string, QuestionType> = {
  'choix unique': 'single', 'single': 'single', 'choix multiples': 'multiple', 'choix multiple': 'multiple', 'multiple': 'multiple', 'vrai ou faux': 'truefalse', 'vrai/faux': 'truefalse', 'true/false': 'truefalse',
  'reponse courte': 'short', 'short': 'short', 'numerique': 'numeric', 'numeric': 'numeric', 'remise en ordre': 'sequence', 'ordre': 'sequence', 'sequence': 'sequence', 'association': 'matching', 'matching': 'matching',
  'texte a trous': 'cloze', 'cloze': 'cloze', 'redaction': 'essay', 'essay': 'essay', "echelle d'accord": 'likert', 'likert': 'likert', 'information': 'info', 'info': 'info',
};
const n = (s: string) => normText(s, { ignoreAccents: true });
export const TEMPLATE: string[][] = [
  ['Type', 'Question', 'Bonne réponse', 'Mauvaises réponses', 'Points', 'Retour bonne réponse', 'Retour mauvaise réponse', 'Groupe'],
  ['Choix unique', 'Quelle est la capitale de la France ?', 'Paris', 'Lyon | Marseille', '10', 'Exact.', 'C’était Paris.', 'Exemples'],
  ['Choix multiples', 'Quels nombres sont pairs ?', '2 | 4', '3 | 5', '10', '', '', 'Exemples'],
  ['Vrai ou faux', 'L’eau bout à 100 °C au niveau de la mer.', 'Vrai', '', '5', '', '', 'Exemples'],
  ['Réponse courte', 'Symbole chimique de l’or ?', 'Au', '', '5', '', '', 'Exemples'],
  ['Numérique', 'Durée en secondes (entre 20 et 30) ?', '20..30', '', '5', '', '', 'Exemples'],
  ['Remise en ordre', 'Remettez les étapes dans l’ordre.', 'Préparer | Réaliser | Contrôler', '', '10', '', '', 'Exemples'],
  ['Association', 'Associez chaque pays à sa capitale.', 'France = Paris | Italie = Rome', 'Madrid', '10', '', '', 'Exemples'],
  ['Texte à trous', 'Complétez : la Terre tourne autour du [[Soleil|soleil]].', '', '', '5', '', '', 'Exemples'],
  ['Échelle d’accord', 'Votre avis sur la formation', 'Le rythme était adapté | Les exemples étaient utiles', '', '', '', '', 'Avis'],
  ['Rédaction', 'Que souhaitez-vous approfondir ?', '', '', '', '', '', 'Avis'],
];
/** Condition numérique écrite : `12`, `20..30`, `>5`, `>=5`, `<5`, `<=5`, `<>5`. */
export function parseCondition(s: string): import('./types').NumCondition | null {
  const num = (x: string) => { const v = Number(x.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')); return x.trim() !== '' && Number.isFinite(v) ? v : null; };
  const r = s.split('..'); if (r.length === 2) { const a = num(r[0]), b = num(r[1]); return a === null || b === null ? null : { op: 'between', a, b }; }
  const m = /^\s*(>=|<=|<>|>|<|=)?(.*)$/.exec(s)!; const a = num(m[2]); if (a === null) return null;
  return { op: ({ '>=': 'ge', '<=': 'le', '<>': 'ne', '>': 'gt', '<': 'lt' } as const)[m[1] as '>='] ?? 'eq', a };
}
export function importRows(rows: string[][], newId: () => string): ImportReport {
  const out: ImportReport = { questions: [], rejected: [] };
  const h = rows.findIndex(r => r.some(c => COL.prompt.includes(n(c))) && r.some(c => COL.type.includes(n(c))));
  if (h < 0) { out.rejected.push({ row: 1, reason: 'noHeader' }); return out; }
  const at: Record<string, number> = {}; for (const [k, names] of Object.entries(COL)) at[k] = rows[h].findIndex(c => names.includes(n(c)));
  rows.slice(h + 1).forEach((r, i) => {
    if (r.every(c => !c.trim())) return;
    const row = h + 2 + i, get = (k: string) => (at[k] >= 0 ? (r[at[k]] ?? '').trim() : ''), bad = (reason: string) => { out.rejected.push({ row, reason }); };
    const type = TYPE[n(get('type'))]; if (!type) return bad('unknownType');
    const prompt = get('prompt'); if (!prompt) return bad('noPrompt');
    const good = get('good').split('|').map(s => s.trim()).filter(Boolean), wrong = get('bad').split('|').map(s => s.trim()).filter(Boolean);
    const q: Question = { id: newId(), type, prompt };
    if (get('points')) { const p = Number(get('points').replace(',', '.')); if (!Number.isFinite(p) || p < 0) return bad('badPoints'); q.points = p; }
    const ch = (t: string, c: boolean) => ({ id: newId(), text: t, correct: c });
    switch (type) {
      case 'single': case 'multiple':
        if (!good.length) return bad('noCorrect'); if (type === 'single' && good.length > 1) return bad('manyCorrect'); if (good.length + wrong.length < 2) return bad('fewChoices');
        q.choices = [...good.map(t => ch(t, true)), ...wrong.map(t => ch(t, false))]; break;
      case 'truefalse': { const v = ['vrai', 'oui', 'true', 'yes', '1'].includes(n(good[0] ?? '')), w = ['faux', 'non', 'false', 'no', '0'].includes(n(good[0] ?? '')); if (!v && !w) return bad('noCorrect'); q.choices = [ch('Vrai', v), ch('Faux', w)]; break; }
      case 'short': if (!good.length) return bad('noCorrect'); q.accept = good; break;
      case 'numeric': { const c = good.map(parseCondition); if (!c.length || c.some(x => !x)) return bad('badNumber'); if (c.some(x => x!.op === 'between' && x!.b! < x!.a)) return bad('reversed'); q.conditions = c as NonNullable<Question['conditions']>; break; }
      case 'sequence': if (good.length < 2) return bad('fewItems'); q.items = good.map(t => ({ id: newId(), text: t })); break;
      case 'matching': { const p = good.map(t => t.split('=').map(s => s.trim())); if (p.length < 2 || p.some(x => x.length !== 2 || !x[0] || !x[1])) return bad('fewPairs'); q.pairs = p.map(([left, right]) => ({ id: newId(), left, right })); q.decoys = wrong; break; }
      case 'cloze': if (!/\[\[[^\]]+\]\]/.test(prompt)) return bad('noBlank'); q.text = prompt; q.prompt = 'Complétez le texte.'; q.clozeMode = wrong.length ? 'bank' : 'type'; q.decoys = wrong; break;
      case 'likert': if (!good.length) return bad('noStatement'); q.statements = good.map(t => ({ id: newId(), text: t })); q.scale = ['Pas du tout d’accord', 'Plutôt pas d’accord', 'Plutôt d’accord', 'Tout à fait d’accord']; q.survey = true; break;
      case 'essay': q.survey = true; break;
    }
    const ok = get('fbOk'), ko = get('fbKo'); if (ok || ko) q.feedback = { mode: 'result', correct: ok, incorrect: ko };
    out.questions.push({ group: get('group'), q });
  });
  return out;
}
/** CSV : séparateur `;`, `,` ou tabulation détecté sur la première ligne ; guillemets doublés. */
export function parseCsv(t: string): string[][] {
  t = t.replace(/^\ufeff/, ''); const first = t.split(/\r?\n/, 1)[0]; const count = (c: string) => first.split(c).length;
  const sep = [';', '\t', ','].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [[]]; let cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === '') q = true;
    else if (c === sep) { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows[rows.length - 1].push(cell); return rows;
}
