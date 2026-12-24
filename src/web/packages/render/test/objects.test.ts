import type { Paragraph } from '@loriot/model-types';
import { beforeAll, describe, expect, it } from 'vitest';
import { markers, numeral } from '../src/bullets';
import { format, useLang } from '../src/chart-format';
import { autoScale, fit, ticks } from '../src/chart-scale';
import { binName, boxOf, folded, scaleFor, squares, treeOf } from '../src/chart-recent';
import { along, bands, isWarp, tracks } from '../src/warp';

const close = (a: number, b: number, d = 0.012) => expect(Math.abs(a - b)).toBeLessThan(d), sp = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
describe('F-003 texte déformé', () => {
  it('bandes : bords et milieux relevés dans PowerPoint', () => {
    const mid = (c: [number, number][]) => c[Math.floor(c.length / 2)]; let [b] = bands('textInflate'); close(b.top[0][1], .1875); close(mid(b.top)[1], 0); close(mid(b.bottom)[1], 1); [b] = bands('textCanUp'); close(mid(b.top)[1], 0); close(mid(b.bottom)[1], .857);
    [b] = bands('textSlantUp'); close(b.top[0][1], .5556); close(b.bottom[1][1], .4444); [b] = bands('textFadeUp', { adj: 20000 }); close(b.top[0][0], .2); close(b.top[1][0], .8); [b] = bands('textWave1'); close(b.top[0][1], .125); close(b.bottom[0][1], .875); expect(bands('textDeflateInflateDeflate').length).toBe(3); expect(bands('textButtonPour').length).toBe(3);
  });
  it('trajets : arc du haut, cercle, bouton ; points réguliers', () => {
    const [u] = tracks('textArchUp')!; close(u[0][0], 0); close(u[0][1], .5); close(u[u.length - 1][0], 1); close(Math.min(...u.map(p => p[1])), 0); expect(tracks('textButton')!.length).toBe(3); expect(tracks('textPlain')).toBeNull(); expect(isWarp('textNoShape')).toBe(false); const p = along([[0, 0], [1, 0]], 100, 50, 4); expect(p.map(q => q[0])).toEqual([0, 25, 50, 75, 100]);
  });
});
describe('F-003 puces et numéros', () => {
  const p = (level: number, scheme?: string, x: object = {}): Paragraph => ({ level, align: 'l', indent: 0, marL: 0, spcBef: 0, spcAft: 0, lnSpc: { pct: 100000 }, runs: [{ text: 'a' }], bullet: scheme ? { kind: 'autoNum', scheme, ...x } : { kind: 'none' } }) as unknown as Paragraph, t = (l: Paragraph[]) => markers(l).map(m => m?.text ?? '');
  it('modèles de numéros', () => expect(['arabicPeriod', 'arabicParenBoth', 'romanUcPeriod', 'romanLcParenR', 'alphaUcPeriod', 'circleNumDbPlain', 'arabicPlain'].map(s => numeral(s, 4))).toEqual(['4.', '(4)', 'IV.', 'iv)', 'D.', '④', '4']));
  it('au-delà de z, la lettre est doublée', () => expect([numeral('alphaLcPeriod', 27), numeral('romanLcPeriod', 1994)]).toEqual(['aa.', 'mcmxciv.']));
  it('un sous-point n’arrête pas la suite, un paragraphe sans numéro si', () => { const a = { startAt: 5 }; expect(t([p(0, 'arabicPeriod', a), p(1, 'alphaLcPeriod'), p(1, 'alphaLcPeriod'), p(0, 'arabicPeriod', a), p(1, 'alphaLcPeriod'), p(0), p(0, 'arabicPeriod', a)])).toEqual(['5.', 'a.', 'b.', '6.', 'a.', '', '5.']); });
  it('puces des polices de symboles, en caractères ordinaires', () => { const c = (char: string, latin: string) => markers([{ ...p(0), bullet: { kind: 'char', char, font: { latin } } } as Paragraph])[0]!.text; expect([c('ü', 'Wingdings'), c('\uf0a7', 'Wingdings'), c('·', 'Symbol'), c('–', 'Arial')]).toEqual(['✓', '▪', '•', '–']); });
});
describe('F-007 graphiques récents', () => {
  const s = (values: number[], levels: string[][], fills = 2) => ({ idx: 0, name: 'S', values, fill: { type: 'none' }, extra: { levels, fills: Array.from({ length: fills }, (_, i) => ({ type: 'solid', color: `0${i}` })) } }) as never;
  it('échelle, quartiles et noms de classes comme dans l’hôte', () => {
    expect(scaleFor(1, 24, {}, true)).toEqual({ min: 0, max: 25, major: 5 }); expect(scaleFor(-78, 128, {}, false)).toEqual({ min: -100, max: 150, major: 50 }); for (const [hi, max, major] of [[30, 35, 5], [10, 12, 2], [8, 9, 1], [170, 180, 20], [17, 18, 2], [19, 20, 2], [23, 25, 5]]) expect(scaleFor(0, hi, {}, true)).toEqual({ min: 0, max, major }); expect(scaleFor(-10.75, 12.5, {}, true)).toEqual({ min: -15, max: 15, major: 5 });
    const b = boxOf([-28, -12, -6, -3, 1, 10, 22, 34, 128], false); expect(b).toMatchObject({ q1: -9, med: 1, q3: 28, lo: -28, hi: 34, out: [128] }); expect(boxOf([5, 3, 8, 9], true)).toMatchObject({ q1: 4.5, q3: 8.25 });
    useLang('fr'); expect(binName('(\u00021234.5\u0002, \u00022\u0002]')).toBe('(1234,5, 2]');
  });
  it('hiérarchie : une case vide arrête la branche, une couleur propre passe aux enfants', () => {
    const t = treeOf(s([40, 25, 21], [['Pommes', 'Poires', ''], ['Fruits', 'Fruits', 'Céréales']])); expect(t.map(q => [q.name, q.value, q.idx, q.kids.map(k => k.name)])).toEqual([['Fruits', 65, 0, ['Pommes', 'Poires']], ['Céréales', 21, 3, []]]); expect(t[1].fill).toEqual({ type: 'solid', color: '01' });
  });
  it('noms des rayons : un mot par ligne, coupés, selon la hauteur', () => { (globalThis as { document?: unknown }).document ??= { createElement: () => ({ getContext: () => null }) }; const r = { size: 1200, font: { latin: 'Arial' } } as never; expect(folded('Branche 1', 500, 1, r)).toEqual(['Branche 1']); expect(folded('Branche 1', 40, 2, r)).toHaveLength(2); expect(folded('Branche 1', 40, 1, r)).toHaveLength(1); expect(folded('Branche', 9, 3, r)).toEqual([]); });
  it('surfaces proportionnelles, sans recouvrement', () => { const box = { x: 0, y: 0, w: 600, h: 249 }, v = [253, 161, 142, 0].map(value => ({ value })), r = squares(v, box); expect(r.map(q => Math.round(q.w * q.h))).toEqual([253, 161, 142, 0].map(x => Math.round((x / 556) * 600 * 249))); expect(r[1].x).toBeCloseTo(r[0].w); });
});
describe('F-007 nombres et échelles', () => {
  beforeAll(() => useLang('fr'));
  it('formats du tableur, dans la langue du module', () => expect([format(1234.5, '#,##0.00'), format(.256, '0%'), format(-3, '0;(0)'), format(4, '0" t"'), format(12000000, '0.0,,"M"'), format(3.5), format(37261, 'm/d/yyyy'), format(45000, 'mmm-yy'), format(0, '0;-0;"nul"'), format(.5, '#.00'), format(5, '000'), format(1234.5, '#,##0 [$€-40C]')].map(sp)).toEqual(['1 234,50', '26%', '(3)', '4 t', '12,0M', '3,5', '05/01/2002', 'mars-23', 'nul', ',50', '005', '1 235 €']));
  it('échelles relevées dans PowerPoint', () => { const s = (lo: number, hi: number, room: number, zero = true, set = {}) => { const q = autoScale(lo, hi, set, room, zero); return [q.min, q.max, q.major]; }; expect([s(1.8, 5, 10), s(0, 12.3, 10), s(-4.4, 4.5, 10), s(-8.9, 12.3, 10), s(12, 32, 7.8), s(0, 5, 5), s(95, 100, 10, false), s(0, 5, 10, true, { min: 1, max: 6, major: 1 })]).toEqual([[0, 6, 1], [0, 14, 2], [-5, 5, 1], [-10, 15, 5], [0, 35, 5], [0, 6, 2], [92, 101, 1], [1, 6, 1]]); expect(ticks(autoScale(1, 900, { log: 10 }, 5))).toEqual([1, 10, 100, 1000]); });
  it('courbes de tendance', () => { close(fit('linear', [1, 2, 3], [2, 4, 6])!(4), 8, 1e-6); close(fit('exp', [0, 1, 2], [1, Math.E, Math.E ** 2])!(3), Math.E ** 3, 1e-6); close(fit('poly', [0, 1, 2, 3], [0, 1, 4, 9], 2)!(4), 16, 1e-6); expect(fit('log', [-1, 0], [1, 2])).toBeNull(); });
});
