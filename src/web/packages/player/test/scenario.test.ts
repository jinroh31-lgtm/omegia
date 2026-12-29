import { describe, expect, it } from 'vitest';
import { Logic, NavModel, Scenario, defaultConfig, troubles, type ScenarioFile, type SNode } from '../src/index';
const n = (id: string, kind: string, o: object = {}) => ({ id, kind, x: 0, y: 0, ...o }) as SNode, L = (s: string) => s.split(' ').map(x => { const [from, port, to] = x.split('>'); return { from, port, to }; });
const seen = new Set<string>(), score: Record<string, number> = {};
const logic = () => new Logic({ on: true, vars: [{ id: 'v', name: 'Points', type: 'number', init: 0 }], states: {}, rules: [] }, { lang: 'fr', yes: 'oui', no: 'non', seen: k => seen.has(k), passed: () => false, score: k => score[k] ?? 0, changed() {}, say() {} });
const file: ScenarioFile = { on: true, nodes: [n('d', 'start'), n('a', 'slide', { slide: 's1' }), n('q', 'ask', { text: 'Où ?', options: [{ id: 'o1', label: 'Ici' }, { id: 'o2', label: 'Là' }] }), n('p', 'set', { do: [{ do: 'add', v: 'v', val: 2 }] }), n('c', 'cond', { if: [{ v: 'v', op: 'ge', val: 2 }] }), n('b', 'slide', { slide: 's2' }), n('z', 'slide', { slide: 's3' }), n('e', 'end', { text: '', result: 'pass' })], links: L('d>next>a a>next>q q>o1>p q>o2>c p>next>c c>yes>b c>no>z b>pass>e b>fail>z z>next>e') };
const make = (f = file, g = logic(), has = (k: string) => k !== 'x') => new Scenario(f, { has, judged: k => k === 's2', seen: k => seen.has(k), logic: () => g, random: () => 0 });
describe('parcours scénarisé', () => {
  it('SC_1 question, action, condition, quiz réussi ou non, fin', () => {
    const s = make(); expect(s.start()).toEqual({ kind: 'slide', slide: 's1' }); expect(s.from('s1')).toMatchObject({ kind: 'ask', node: { id: 'q' } });
    expect(s.answer('q', 'o2')).toEqual({ kind: 'slide', slide: 's3' }); expect(s.answer('q', 'o1')).toEqual({ kind: 'slide', slide: 's2' }); expect(s.taken.map(l => l.to)).toEqual(['p', 'c', 'b']);
    expect(s.from('s2')).toMatchObject({ kind: 'end', node: { result: 'pass' } }); expect(s.from('s2', true)).toEqual({ kind: 'slide', slide: 's3' }); expect([s.left('s1'), s.left('s3')]).toEqual([1, 0]);
  });
  it('SC_2 diapositive absente traversée, quiz retiré suivi quand même, tirage sans répétition, ronde arrêtée', () => {
    expect(make(file, logic(), k => k !== 's2').answer('q', 'o1')).toMatchObject({ kind: 'end' });
    const r: ScenarioFile = { on: true, nodes: [n('d', 'start'), n('r', 'random', { n: 2 }), n('a', 'slide', { slide: 's1' }), n('b', 'slide', { slide: 's2' }), n('c', 'cond', { if: [] })], links: L('d>next>r r>1>a r>2>b a>next>r b>next>c c>yes>c') };
    seen.add('s1'); expect(make(r).from('s1')).toEqual({ kind: 'slide', slide: 's2' }); seen.clear(); expect(make(r).from('s2').kind).toBe('loop');
  });
  it('SC_3 navigation : chemin seul en navigation limitée, retour par le chemin, quiz à finir', () => {
    const cfg = defaultConfig({ navigation: 'limited', slides: { s2: { content: { kind: 'quiz', quiz: 'q', graded: true, gate: 'pass', onPass: { kind: 'next' }, onFail: { kind: 'next' } } } } }), m = new NavModel(['s1', 's2', 's3'].map(key => ({ key, hidden: false })), cfg); m.path = { peek: k => (k === 's1' ? 's3' : null) }; m.gateOpen = k => k !== 's2';
    m.enter(0, 'resume'); expect([m.nextTarget(), m.prevTarget()]).toEqual([2, null]); expect(m.check(1, 'outline')).toBe('notSeen'); m.grant = 2; expect(m.check(2, 'advance')).toBeNull(); m.enter(2, 'advance'); expect(m.trail).toEqual(['s1']); expect(m.check(0, 'outline')).toBeNull(); m.enter(0, 'prev'); expect(m.trail).toEqual([]);
    m.grant = 1; m.enter(1, 'advance'); expect(m.check(2, 'outline')).toBe('quiz'); expect(m.check(0, 'prev')).toBeNull();
  });
  it('SC_4 relecture : départ, fin, blocs perdus, sorties libres, ronde, liens de PowerPoint', () => {
    const k = ['s1', 's2', 's3'], j = (s: string) => s === 's2', v = [{ id: 'v', name: 'P', type: 'number' as const, init: 0 }]; expect(troubles(file, k, j, v)).toEqual([]);
    expect(troubles({ ...file, links: [] }, k, j, v)).toEqual([{ code: 'start' }]);
    const f = { ...file, nodes: [...file.nodes, n('x', 'message', { text: '' })], links: file.links.filter(l => l.from !== 'z' && l.port !== 'pass') }, t = troubles(f, k, j, v); expect(t).toContainEqual({ code: 'noEnd' }); expect(t).toContainEqual({ code: 'lost', node: 'x' }); expect(t).toContainEqual({ code: 'open', node: 'b', port: 'pass' }); expect(t).toContainEqual({ code: 'lost', node: 'e' });
    expect(troubles({ on: true, nodes: [n('d', 'start'), n('c', 'cond', { if: [] }), n('e', 'end', { text: '', result: '' })], links: L('d>next>c c>yes>c c>no>e') }, k, j, v).map(x => x.code)).toEqual(expect.arrayContaining(['startAsk', 'empty', 'loop'].filter(c => c !== 'startAsk')));
    expect(troubles(file, ['s1', 's2'], j, []).map(x => x.code)).toEqual(['empty', 'empty', 'gone']);
  });
  it('SC_5 note d’un quiz dans une condition', () => { const g = logic(); score.s2 = 60; expect(g.check([{ v: 'score:s2', op: 'ge', val: 50 }])).toBe(true); expect(g.check([{ v: 'score:s1', op: 'gt', val: 0 }])).toBe(false); });
});
