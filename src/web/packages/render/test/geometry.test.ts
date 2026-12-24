import { describe, expect, it } from 'vitest';
import { geometryPath } from '../src/geometry';

describe('F-002 formes prédéfinies', () => {
  const d = (preset: string, adj: Record<string, number> = {}) => geometryPath({ preset, adj }, 100, 80).d;
  it('bulle : sans pointe quand elle est rentrée dans le cadre, avec pointe sinon', () => {
    expect(d('wedgeRectCallout', { adj1: 10000, adj2: -10000 })).toBe(d('rect'));
    expect(d('wedgeRoundRectCallout', { adj1: 0, adj2: 49000, adj3: 9000 })).toBe(d('roundRect', { adj: 9000 }));
    expect(d('wedgeEllipseCallout', { adj1: 0, adj2: 49000 })).toBe(d('ellipse'));
    expect(d('wedgeEllipseCallout', { adj1: 45000, adj2: 45000 })).not.toBe(d('ellipse'));
    for (const x of ['wedgeRectCallout', 'wedgeRoundRectCallout']) expect(d(x, { adj1: 0, adj2: 51000 })).toMatch(/50 80\.8/);
    expect(d('wedgeRectCallout')).not.toBe(d('rect'));
  });
  it('forme libre : tous les fonds puis tous les contours, parties sans fond ou sans contour, zone du texte', () => {
    const paths = [[['M', 0, 0], ['L', 100, 0]], [['M', 0, 0], ['L', 0, 100]]] as never, all = geometryPath({ custom: { w: 100, h: 100, paths } }, 50, 50);
    expect(all.parts.map(p => [p.fill, p.stroke])).toEqual([[true, false], [true, false], [false, true], [false, true]]);
    const some = geometryPath({ custom: { w: 100, h: 100, paths, parts: [{ stroke: false, fill: 'darken' }, { fill: 'none' }], rect: [.5, 0, 1, 1] } }, 50, 50);
    expect(some.parts.map(p => [p.fill, p.stroke, p.shade])).toEqual([[true, false, -0.4], [false, true, 0]]); expect(some.d).toBe('M0 0L50 0'); expect(some.rect).toEqual({ l: 25, t: 0, r: 50, b: 50 });
  });
  it('forme inconnue : rectangle, signalée', () => { expect(geometryPath({ preset: 'aVenir', adj: {} }, 10, 10).known).toBe(false); });
});
