import { expect, test } from 'vitest';
import { visual, type Spot } from '../../app-ui/src/reading-order';
const s = (id: string, x: number, y: number, w: number, h: number, role = 'shape'): Spot => ({ id, role, x, y, w, h });
test('F-189 ordre visuel : titre, rangées, colonnes, fond', () => {
  expect(visual([s('pied', 5, 92, 30, 5), s('d', 55, 25, 40, 60), s('g2', 5, 60, 40, 25), s('g1', 5, 25, 40, 30), s('t', 5, 5, 90, 12, 'title')])).toEqual(['t', 'g1', 'g2', 'd', 'pied']);
  expect(visual([s('4', 55, 60, 40, 20), s('2', 55, 30, 40, 20), s('3', 5, 60, 40, 20), s('1', 5, 30, 40, 20)])).toEqual(['1', '2', '3', '4']);   // grille : par rangée
  expect(visual([s('x', 10, 10, 30, 30), s('fond', 0, 0, 100, 100, 'picture'), s('t', 50, 40, 30, 10, 'title')])).toEqual(['t', 'fond', 'x']);
  expect(visual([s('b', 20, 20, 40, 40), s('a', 10, 10, 40, 40)])).toEqual(['a', 'b']); expect(visual([])).toEqual([]);
});
