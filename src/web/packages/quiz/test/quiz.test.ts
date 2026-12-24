import { describe, expect, it } from 'vitest';
import { plain, contrast, readable, THEMES, themeVars, check, draw, displayOrder, evaluate, importRows, interactions, maxPoints, maxRange, normalize, parseCsv, parseNumber, QuizRun, score, TEMPLATE, type Answer, type Question, type QuizFile, type QuizSettings } from '../src';

const ids = (...v: string[]): Answer => ({ t: 'ids', v }); const text = (v: string): Answer => ({ t: 'text', v });
const quiz = (qs: Question[], s: Partial<QuizSettings> = {}, kind: QuizFile['kind'] = 'graded'): QuizFile =>
  normalize({ format: 'eapsilon.quiz', version: 1, id: 'q', title: 'T', lang: 'fr', kind, intro: { show: false, title: '', text: '' }, settings: s as QuizSettings, groups: [{ id: 'g1', title: 'G', mode: 'all', questions: qs }] });
const mk = (id: string, x: Partial<Question> = {}): Question => ({ id, type: 'single', prompt: 'P ' + id, choices: [{ id: 'a', text: 'A', correct: true }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }], ...x });
const multi = (partial: Question['partial']): Question => ({ id: 'm', type: 'multiple', prompt: 'P', partial, points: 10, choices: 'abcde'.split('').map((id, i) => ({ id, text: id, correct: i < 2, points: i < 2 ? 5 : -2 })) });

describe('barème (I-38)', () => {
  it('F-066 : toutes les combinaisons de 2 bonnes sur 5, quatre formules', () => {
    for (let m = 0; m < 32; m++) {
      const sel = 'abcde'.split('').filter((_, i) => m & (1 << i)), r = sel.filter(x => x < 'c').length, w = sel.length - r;
      const want = { none: r === 2 && w === 0 ? 10 : 0, proportion: 5 * r, rightMinusWrong: 5 * Math.max(0, r - w), perChoice: Math.max(0, 5 * r - 2 * w) };
      for (const [k, v] of Object.entries(want)) { const q = multi(k as Question['partial']), f = quiz([q]); expect(score(f, q, evaluate(q, ids(...sel)), 1), `${k} ${sel}`).toBeCloseTo(v, 9); }
    }
  });
  it('F-074 : table réduction × pénalité × partiel × plancher', () => {
    for (const attempt of [1, 2, 3]) for (const reduction of [0, 20, 60]) for (const penalty of [0, 3]) for (const neg of [false, true]) for (const [sel, base] of [[['a', 'b'], 10], [['a'], 5], [['a', 'c'], 0], [[], null]] as [string[], number | null][]) {
      const q = { ...multi('rightMinusWrong'), penalty, noAnswerPenalty: 1, attemptReduction: reduction }, f = quiz([q], { allowNegative: neg });
      let v = base === null ? -1 : base === 0 ? -penalty : base * Math.max(0, 1 - (reduction / 100) * (attempt - 1));
      if (!neg) v = Math.max(0, v);
      expect(score(f, q, evaluate(q, ids(...sel)), attempt)).toBeCloseTo(v, 9);
    }
  });
  it('maximum : points par réponse et limite de sélection', () => { const q = { ...multi('perChoice'), maxSelect: 1 }; expect(maxPoints(quiz([q]), q)).toBe(5); });
  it('F-081 : 79,5 % échoue à un seuil de 80 %, 80 % réussit', () => {
    const run = (p: number) => { const q = [mk('1', { points: p }), mk('2', { points: 100 - p })]; const r = new QuizRun(quiz(q, { passing: { kind: 'percent', value: 80 } }), 1); r.answer('1', ids('a')); r.submit('1'); return r.finish(); };
    expect(run(79.5).passed).toBe(false); expect(run(80).passed).toBe(true); expect(run(79.999).passed).toBe(false);
  });
  it('niveaux de notes', () => { const r = new QuizRun(quiz([mk('1')], { grades: [{ label: 'A', min: 90 }, { label: 'B', min: 50 }, { label: 'C', min: 0 }] }), 1); expect(r.finish().grade?.label).toBe('C'); });
});

describe('évaluation par type', () => {
  it('F-067 : nombres français, anglais, milliers', () => {
    const q: Question = { id: 'n', type: 'numeric', prompt: 'P', conditions: [{ op: 'between', a: 3.5, b: 4.5 }] };
    for (const s of ['4,2', '4.2', ' 4,2 ', '3,5', '4.5']) expect(evaluate(q, text(s)).correct, s).toBe(true);
    for (const s of ['4,6', 'abc', '']) expect(evaluate(q, text(s)).correct, s).toBe(false);
    expect(parseNumber('1 234,5')).toBe(1234.5); expect(parseNumber('1\u202f000')).toBe(1000); expect(parseNumber('1,234.5')).toBe(1234.5); expect(parseNumber('−3')).toBe(-3); expect(parseNumber('1e5')).toBe(null);
  });
  it('réponse courte : casse, espaces, accents', () => {
    const q: Question = { id: 's', type: 'short', prompt: 'P', accept: ['Éléphant  gris'] };
    expect(evaluate(q, text(' éléphant gris ')).correct).toBe(true); expect(evaluate(q, text('elephant gris')).correct).toBe(false);
    expect(evaluate({ ...q, ignoreAccents: true }, text('elephant gris')).correct).toBe(true); expect(evaluate({ ...q, caseSensitive: true }, text('éléphant gris')).correct).toBe(false);
  });
  it('F-068 : la séquence n’est jamais affichée dans le bon ordre ; éléments identiques interchangeables', () => {
    const q: Question = { id: 'o', type: 'sequence', prompt: 'P', items: 'wxyz'.split('').map(i => ({ id: i, text: i })) }; const f = quiz([q]);
    for (let s = 0; s < 500; s++) expect(displayOrder(f, q, s).join('')).not.toBe('wxyz');
    const d: Question = { ...q, items: [{ id: '1', text: 'X' }, { id: '2', text: 'X' }, { id: '3', text: 'Y' }] }; expect(evaluate(d, ids('2', '1', '3')).correct).toBe(true);
  });
  it('F-069 : 2 trous sur 3', () => {
    const q: Question = { id: 'c', type: 'cloze', prompt: 'P', text: '[[Un|une]] et [[deux]][[trois]]', partial: 'proportion', points: 9 };
    const e = evaluate(q, { t: 'blanks', v: ['UNE', 'deux', 'x'] }); expect([e.right, e.total, e.correct]).toEqual([2, 3, false]); expect(score(quiz([q]), q, e, 1)).toBeCloseTo(6);
    expect(evaluate({ ...q, clozeMode: 'list', text: '[[a|*b|c]]' }, { t: 'blanks', v: ['a'] }).correct).toBe(false);
  });
  it('F-070 : clavier et souris jugés à l’identique', () => {
    const q: Question = { id: 'h', type: 'hotspot', prompt: 'P', zones: [{ id: 'z1', name: 'A', shape: 'rect', x: 0, y: 0, w: .2, h: .2, correct: true }, { id: 'z2', name: 'B', shape: 'ellipse', x: .5, y: .5, w: .2, h: .2, correct: true }, { id: 'z3', name: 'C', shape: 'rect', x: .8, y: 0, w: .1, h: .1 }] };
    expect(evaluate(q, { t: 'points', v: [[.1, .1], [.6, .6]] }).correct).toBe(true); expect(evaluate(q, ids('z1', 'z2')).correct).toBe(true);
    expect(evaluate(q, { t: 'points', v: [[.1, .1], [.501, .501]] }).correct).toBe(false); expect(evaluate(q, ids('z1', 'z3')).correct).toBe(false);
    expect(evaluate(q, { t: 'points', v: [[.1, .1], [.12, .12]] }).correct).toBe(false);
  });
  it('F-071 : leurre laissé en place', () => { const q: Question = { id: 't', type: 'sort', prompt: 'P', targets: [{ id: 'A', text: 'A' }, { id: 'B', text: 'B' }], objects: [{ id: '1', text: '1', target: 'A' }, { id: '2', text: '2', target: 'A' }, { id: '3', text: '3' }] }; expect(evaluate(q, { t: 'map', v: { 1: 'A', 2: 'A' } }).correct).toBe(true); expect(evaluate(q, { t: 'map', v: { 1: 'A', 2: 'A', 3: 'B' } }).correct).toBe(false); });
});

describe('déroulé', () => {
  it('F-077 : 1 000 tirages de 3 sur 10, distincts et uniformes (khi-deux, 9 ddl, 0,1 %)', () => {
    const f = quiz(Array.from({ length: 10 }, (_, i) => mk('q' + i))); f.groups[0].mode = 'draw'; f.groups[0].draw = 3; const n: Record<string, number> = {};
    for (let s = 0; s < 1000; s++) { const d = draw(f, s * 7919 + 1).map(q => q.id); expect(new Set(d).size).toBe(3); d.forEach(i => { n[i] = (n[i] ?? 0) + 1; }); }
    expect(Object.values(n).reduce((a, b) => a + (b - 300) ** 2 / 300, 0)).toBeLessThan(27.9); expect(Object.keys(n).length).toBe(10);
  });
  it('F-077 : questions liées toujours ensemble et dans l’ordre ; bloc trop grand écarté et signalé', () => {
    const f = quiz(['a', 'b', 'c', 'd', 'e'].map(i => mk(i, { linked: i === 'c' }))); f.groups[0].mode = 'draw'; f.groups[0].draw = 3; let seen = 0;
    for (let s = 0; s < 300; s++) { const d = draw(f, s).map(q => q.id); expect(d.length).toBe(3); expect(d.includes('b')).toBe(d.includes('c')); if (d.includes('b')) { seen++; expect(d.indexOf('c')).toBe(d.indexOf('b') + 1); } } expect(seen).toBeGreaterThan(50);
    f.groups[0].draw = 1; expect(check(f).map(p => p.code)).toContain('linkedTooMany');
  });
  it('F-073/F-075 : deux tentatives puis fin, réduction', () => {
    const r = new QuizRun(quiz([mk('1')], { attempts: 2, attemptReduction: 50 }), 1); r.answer('1', ids('b')); expect(r.submit('1').final).toBe(false); r.answer('1', ids('a')); const v = r.submit('1'); expect([v.final, v.correct, v.points]).toEqual([true, true, 5]);
  });
  it('F-075 : temps de question, horloge simulée, réponse partielle soumise', () => {
    let t = 0; const r = new QuizRun(quiz([mk('1', { timeLimit: 30 })]), 1, () => t); r.enter('1'); r.answer('1', ids('a')); t = 29_000; expect(r.qRemaining('1')).toBe(1000); t = 95_000; expect(r.qRemaining('1')).toBe(0); expect(r.submit('1', true).correct).toBe(true);
  });
  it('F-076 : incorrect → question 7 ; les questions sautées ne comptent pas', () => {
    const r = new QuizRun(quiz(Array.from({ length: 8 }, (_, i) => mk('q' + (i + 1), i ? {} : { branch: { incorrect: { kind: 'question', id: 'q7' } } }))), 1);
    r.answer('q1', ids('b')); r.submit('q1'); expect(r.s.order[r.after('q1')!]).toBe('q7'); expect(r.counted().map(q => q.id)).toEqual(['q1', 'q7', 'q8']);
    for (const q of ['q7', 'q8']) { r.answer(q, ids('a')); r.submit(q); } expect(r.after('q8')).toBe(null); expect(r.finish()).toMatchObject({ raw: 20, max: 30 });
  });
  it('F-083 : soumission globale, deux questions sans réponse à 0 point', () => {
    const r = new QuizRun(quiz([mk('1'), mk('2'), mk('3')], { submit: 'end' }), 1); r.answer('1', ids('a')); expect(r.unanswered().map(q => q.id)).toEqual(['2', '3']); expect(r.finish()).toMatchObject({ raw: 10, max: 30, passed: false });
  });
  it('reprise à l’identique', () => {
    let t = 0; const f = quiz(Array.from({ length: 6 }, (_, i) => mk('q' + i)), { shuffleQuestions: true, timeLimit: 60 }); const a = new QuizRun(f, 42, () => t); a.startClock(); t = 10_000; a.answer(a.s.order[0], ids('a')); a.submit(a.s.order[0]); a.stopClock();
    t = 900_000; const b = new QuizRun(f, 7, () => t, JSON.parse(JSON.stringify(a.s))); expect(b.s.order).toEqual(a.s.order); expect(b.remaining()).toBe(50_000); expect(b.result().raw).toBe(10);
  });
  it('enquête : aucune note, 3 réponses transmises (F-072)', () => {
    const q: Question = { id: 'l', type: 'likert', prompt: 'Avis', statements: ['x', 'y', 'z'].map(i => ({ id: i, text: i })), scale: ['non', 'oui'] }; const r = new QuizRun(quiz([q], {}, 'survey'), 1);
    r.answer('l', { t: 'map', v: { x: '1', y: '2', z: '2' } }); r.submit('l'); const res = r.finish(); expect(res.passed).toBe(null); expect(res.graded).toBe(false); expect(interactions(r, 'k').map(i => i.response)).toEqual(['non', 'oui', 'oui']);
  });
});

import classeur from '../../../fixtures/quiz/questions.json';
describe('import du classeur (F-078)', () => { it('quatre questions prises, ligne fausse signalée', () => { let i = 0; const r = importRows(classeur as string[][], () => 'n' + ++i); expect(r.questions.length).toBe(4); expect(r.rejected.map(x => x.row)).toEqual([6]); }); });
describe('formules en texte (F-083)', () => { it('lisibles dans les bilans, prix en dollars intacts', () => { expect(plain('Vaut $\\frac{1}{2}+x^2$ ? 5 $ ou 10 $.')).toBe('Vaut 1 sur 2 +x au carré ? 5 $ ou 10 $.'); expect(plain('$\\sqrt{2}$')).toBe('racine carrée de 2'); expect(plain('**gras**')).toBe('gras'); }); });
describe('thèmes (F-084)', () => {
  it('textes lisibles sur chaque thème fourni et sur des fonds quelconques', () => {
    for (const t of [...THEMES.map(x => x.theme), { background: '#808080', accent: '#ffff00' }, { background: '#000000' }, { background: '#ffffff', accent: '#ffffff' }]) { const v = themeVars(t); if (!t.background) continue; expect(contrast(v['--c-texte'], v['--c-fond'])).toBeGreaterThan(3.9); expect(contrast(v['--c-texte'], v['--c-surface'])).toBeGreaterThanOrEqual(3.5); if (t.accent) { expect(contrast(v['--c-marque-texte'], v['--c-fond'])).toBeGreaterThan(3.9); expect(contrast(v['--qz-accent'], v['--qz-sur-accent'])).toBeGreaterThan(4.4); } }
    expect(contrast(readable('#ffff00', '#ffffff'), '#ffffff')).toBeGreaterThan(4.4); expect(themeVars({ accent: 'red;}', background: 'x' })).toEqual({});
  });
});
describe('contrôle et import', () => {
  it('refus : quiz vide, sans bonne réponse, limite trop basse, seuil, boucle', () => {
    const codes = (f: QuizFile) => check(f).filter(p => p.level === 'error').map(p => p.code);
    expect(codes(quiz([]))).toEqual(['emptyQuiz']); expect(codes(quiz([mk('1', { choices: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] })]))).toEqual(['noCorrect']);
    expect(codes(quiz([{ ...multi('none'), maxSelect: 1 }]))).toEqual(['limitTooLow']); expect(codes(quiz([mk('1')], { passing: { kind: 'points', value: 20 } }))).toEqual(['thresholdTooHigh']);
    const loop = { correct: { kind: 'question', id: '1' }, incorrect: { kind: 'question', id: '1' } } as const; expect(codes(quiz([mk('1', { branch: loop }), mk('2')]))).toEqual(['loop']);
    expect(codes(quiz([mk('1', { branch: { incorrect: { kind: 'question', id: 'zz' } } })]))).toEqual(['branchMissing']); expect(codes(quiz([mk('1')]))).toEqual([]);
  });
  it('maximum variable selon le tirage', () => { const f = quiz([mk('1', { points: 5 }), mk('2', { points: 10 }), mk('3', { points: 10 })]); f.groups[0].mode = 'draw'; f.groups[0].draw = 2; expect(maxRange(f)).toEqual({ min: 15, max: 20 }); });
  it('F-078 : modèle, une ligne invalide sur dix', () => {
    const rows = TEMPLATE.map(r => r.slice()); rows.splice(5, 0, ['Puzzle', 'X', '', '', '', '', '', '']); let i = 0; const r = importRows(rows, () => 'i' + i++);
    expect(r.questions.length).toBe(TEMPLATE.length - 1); expect(r.rejected).toEqual([{ row: 6, reason: 'unknownType' }]);
    const f = quiz(r.questions.map(x => x.q)); expect(check(f).filter(p => p.level === 'error')).toEqual([]);
  });
  it('CSV : point-virgule, guillemets, retour dans une cellule', () => { expect(parseCsv('\ufeffa;b\r\n"x ""y"";z";"1\n2"')).toEqual([['a', 'b'], ['x "y";z', '1\n2']]); });
});
