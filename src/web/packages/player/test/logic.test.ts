import { describe, expect, it } from 'vitest';
import { cast, Logic, num, type LogicFile, type LogicSaved, type Rule } from '../src/logic';

const said: string[] = [], host = { lang: 'fr', yes: 'oui', no: 'non', seen: (k: string) => k === 's1', passed: (k: string) => k === 's2', changed: () => undefined, say: (t: string) => said.push(t) };
const file = (rules: Rule[], vars: LogicFile['vars'] = [{ id: 'n', name: 'Points', type: 'number', init: 0 }, { id: 'p', name: 'prénom', type: 'text', init: '' }, { id: 'b', name: 'Vu', type: 'bool', init: false }]): LogicFile => ({ on: true, vars, states: {}, rules });
const make = (rules: Rule[], saved?: LogicSaved) => new Logic(file(rules), host, saved);

describe('F-200 variables et conditions', () => {
  it('trois objets, puis la diapositive 9 ; la reprise restaure la variable', () => {
    const rules: Rule[] = [...['a', 'b', 'c'].map(o => ({ id: 'r' + o, on: 'click' as const, obj: o, once: true, do: [{ do: 'add' as const, v: 'n', val: 1 }] })), ...['a', 'b', 'c'].map(o => ({ id: 'g' + o, on: 'click' as const, obj: o, if: [{ v: 'n', op: 'ge' as const, val: 3 }], do: [{ do: 'go' as const, to: 's9' }] }))];
    const l = make(rules); expect(l.fire('click', { obj: 'a' })).toBeNull(); expect(l.fire('click', { obj: 'a' })).toBeNull(); expect(l.values.get('n')).toBe(1); expect(l.fire('click', { obj: 'b' })).toBeNull();
    const back = make(rules, JSON.parse(JSON.stringify(l.saved()))); expect(back.values.get('n')).toBe(2); expect(back.fire('click', { obj: 'c' })).toBe('s9');
  });
  it('valeur par défaut, variable inconnue, nombres à la française', () => { const l = make([]); expect(l.test({ v: 'n', op: 'eq', val: 0 })).toBe(true); expect(l.test({ v: 'absente', op: 'eq', val: 0 })).toBe(false); expect(num('1 234,5')).toBe(1234.5); expect(cast('abc', 'number')).toBe(0); expect(l.saved()).toBeUndefined(); });
  it('boucle détectée et arrêtée', () => { const l = make([{ id: 'x', on: 'change', v: 'n', do: [{ do: 'add', v: 'n', val: 1 }] }, { id: 'y', on: 'click', obj: 'a', do: [{ do: 'add', v: 'n', val: 1 }] }]); l.fire('click', { obj: 'a' }); expect(l.looped).toBe(true); expect(l.values.get('n') as number).toBeLessThan(202); l.fresh(); expect(l.looped).toBe(false); });
  it('textes : {{nom}}, valeur inconnue laissée, valeur d’une autre variable gardée exacte', () => {
    const l = make([{ id: '1', on: 'enter', slide: 's1', do: [{ do: 'set', v: 'n', val: '2,5' }, { do: 'set', v: 'p', val: 'Ada' }, { do: 'add', v: 'n', val: '{{points}}' }, { do: 'say', val: '{{Prénom}} : {{ points }} ({{vu}}) {{x}}' }] }]); l.fire('enter', { slide: 's1' }); expect(said[said.length - 1]).toBe('Ada : 5 (non) {{x}}');
  });
  it('toutes ou l’une des conditions, sinon, diapositive vue, quiz réussi', () => {
    const c = [{ v: 'seen:s1', op: 'eq' as const, val: true }, { v: 'quiz:s3', op: 'eq' as const, val: true }], r = (any: boolean): Rule[] => [{ id: 'r', on: 'next', slide: 's1', any, if: c, do: [{ do: 'go', to: 'oui' }], else: [{ do: 'go', to: 'non' }] }];
    expect(make(r(true)).fire('next', { slide: 's1' })).toBe('oui'); expect(make(r(false)).fire('next', { slide: 's1' })).toBe('non'); expect(make(r(true)).fire('next', { slide: 's2' })).toBeNull(); expect(make([]).test({ v: 'quiz:s2', op: 'eq', val: true })).toBe(true); expect(make([]).test({ v: 'quiz:s2', op: 'ne', val: true })).toBe(false);
  });
  it('formulaire apprenant : même nom, même variable ; règles « quand elle change » jouées une fois', () => { const l = make([{ id: 'c', on: 'change', v: 'p', do: [{ do: 'add', v: 'n', val: 1 }] }]); l.absorb({ 'prénom': 'Zoé', autre: 'x' }); l.absorb({ 'prénom': 'Zoé' }); expect([l.values.get('p'), l.values.get('n')]).toEqual(['Zoé', 1]); });
  it('états : visité, choisi, survol ; désactivé l’emporte', () => {
    const l = make([]); l.file.states.a = { visited: { fill: '#111111' }, selected: { fill: '#222222', op: 50 }, hover: { fill: '#333333' }, disabled: { op: 20 } }; expect(l.look('z', {})).toBeNull(); l.obj('a').seen = 1; expect(l.look('a', {})).toEqual({ fill: '#111111' }); l.obj('a').s = 'selected'; expect(l.look('a', { hover: true })).toEqual({ fill: '#333333', op: 50 }); l.obj('a').s = 'disabled'; expect(l.look('a', { hover: true })).toEqual({ op: 20 });
  });
});
