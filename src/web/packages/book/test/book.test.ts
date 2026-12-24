import { describe, expect, it } from 'vitest';
import { linesOf } from '../src/convert';
import { excerpt, find, nextOf, packSeen, prevOf, spreadOf, unpackSeen } from '../src/logic';
import { normalize, safeUrl, type Page } from '../src/types';
const pg = (...t: string[]): Page => ({ w: 595, h: 842, img: { ref: 'media/a.webp' }, text: t.map((s, i) => [s, 0.1, 0.1 + i * 0.02, 0.5, 0.012]), links: [] });
describe('livre', () => {
  it('F-121 : couverture seule, puis double page ; page simple', () => { expect([spreadOf(0, 7, true), spreadOf(1, 7, true), spreadOf(2, 7, true), spreadOf(5, 6, true)]).toEqual([[0], [1, 2], [1, 2], [5]]); expect([nextOf(0, 7, true), nextOf(2, 7, true), nextOf(6, 7, true), prevOf(3, 7, true), prevOf(1, 7, true), prevOf(0, 7, true)]).toEqual([1, 3, null, 1, 0, null]); expect([nextOf(2, 7, false), prevOf(2, 7, false)]).toEqual([3, 1]); });
  it('F-121_1 : recherche sans accents ni casse, mot coupé en fin de ligne, ligatures, plusieurs passages', () => {
    const p = pg('Élève : l’efﬁcacité du dispo-', 'sitif est évaluée. Un élève,', 'deux ÉLÈVES.'); expect(find(p, 'eleve').count).toBe(3); expect(find(p, 'dispositif').hits).toEqual([{ line: 0, a: 23, b: 28 }, { line: 1, a: 0, b: 5 }]); expect(find(p, "l'efficacite").count).toBe(1); expect(find(p, 'evaluee. un').count).toBe(1); expect(find(p, 'zèbre').count).toBe(0); expect(find(p, '  ').count).toBe(0); const e = excerpt(p, find(p, 'évaluée').hits[0]); expect(e[1]).toBe('évaluée'); expect(e.join('')).toBe('sitif est évaluée. Un élève,');
  });
  it('F-122 : pages vues, en peu de place', () => { const s = new Set([0, 1, 2, 3, 7, 9, 10]); expect(packSeen(s)).toBe('0-3,7,9-10'); expect(unpackSeen('0-3,7,9-10', 10)).toEqual(new Set([0, 1, 2, 3, 7, 9])); expect(unpackSeen(undefined, 3).size).toBe(0); });
  it('F-120 : morceaux de texte → lignes, espaces rétablis, paragraphes, colonnes séparées', () => {
    const it_ = (str: string, x: number, y: number, width: number, height = 12) => ({ str, transform: [height, 0, 0, height, x, y], width, height }), at = (x: number, y: number) => [x, 800 - y], l = linesOf([it_('Titre', 50, 700, 60, 20), it_('Bon', 50, 650, 20), it_('jour', 70, 650, 22), it_('à tous', 96, 650, 30), it_('suite', 50, 636, 30), it_('colonne', 300, 650, 40), it_('nouveau', 50, 590, 40)], 600, 800, at);
    expect(l.map(x => [x[0], !!x[5]])).toEqual([['Titre', true], ['Bonjour à tous', true], ['suite', false], ['colonne', true], ['nouveau', true]]); expect(l[0][1]).toBeCloseTo(50 / 600, 3); expect(l[0][2]).toBeCloseTo((100 - 16.4) / 800, 3);
  });
  it('fichier contrôlé : liens web et internes seulement, sommaire borné, réglages par défaut', () => { const f = normalize({ pages: [{ ...pg('a'), links: [{ x: 0, y: 0, w: 1, h: 1, url: 'javascript:alert(1)' }, { x: 0, y: 0, w: 1, h: 1, page: 0 }] }], toc: [{ title: 'x', page: 99, level: 9 }] }); expect([f.pages[0].links.length, f.toc[0].page, f.toc[0].level, f.opt.done]).toEqual([1, 0, 3, 'all']); expect([safeUrl('file:///c'), safeUrl('mailto:a@b.fr')]).toEqual([null, 'mailto:a@b.fr']); });
});
