import { describe, expect, it } from 'vitest';
import { camera, light, offset } from '../src/effects';
import { stopsOf } from '../src/fills';
import { PATTERNS } from '../src/pattern-data';

const F = { rot: 0, flipH: false, flipV: false }, near = (a: number[], b: number[], d = 0.01) => a.forEach((x, i) => expect(Math.abs(x - b[i])).toBeLessThan(d));
describe('F-003 effets', () => {
  it('ombre : suit la forme, ou garde la direction de la diapositive', () => {
    near(offset({ dist: 95250, dir: 0 }, { ...F, rot: 5400000 }), [10, 0]); near(offset({ dist: 95250, dir: 0, fixed: true }, { ...F, rot: 5400000 }), [0, -10]); near(offset({ dist: 95250, dir: 0, fixed: true }, { ...F, flipH: true }), [-10, 0]); near(offset({ dist: 95250, dir: 5400000, fixed: true }, { ...F, rot: 10800000, flipV: true }), [0, 10]);
  });
  it('relief : clair en haut, sombre à droite et en bas, plat au bout ; profil et matière inconnus acceptés', () => {
    const at = (s: number, t: number) => { const [m, k] = light('circle', undefined, s, t); return m * 128 + k * 255; }; expect(at(0, .6)).toBeGreaterThan(180); expect(at(1, .05)).toBeLessThan(40); expect(at(2, .22)).toBeLessThan(95); for (const s of [0, 1, 2, 3]) expect(Math.abs(at(s, 1) - 136)).toBeLessThan(9);
    expect(light('inconnu', 'inconnu', 0, .5)).toEqual(light('circle', undefined, 0, .5)); expect(light('circle', 'metal', 0, .6)[1]).toBeGreaterThan(.7); expect(light('circle', 'matte', 0, .6)[1]).toBe(0);
  });
  it('caméra : prédéfinie, libre, ou de face', () => {
    expect(camera({ camera: 'orthographicFront' }, 100, 80)).toBeNull(); expect(camera({ camera: 'isometricOffAxis1Left' }, 100, 80)!.transform).toBe('rotateZ(0deg) rotateX(-18deg) rotateY(-64deg) rotateZ(0deg)'.replace(' rotateZ(0deg)', '')); expect(camera({ camera: 'perspectiveFront', rotX: 0, rotY: 2400000 }, 100, 80)!.transform).toMatch(/^perspective\(.*rotateY\(-40deg\)$/); expect(camera({ camera: 'orthographicFront', rotX: 0, rotY: 0, rotZ: 0 }, 1, 1)).toBeNull();
  });
});
describe('F-002 dégradés et motifs', () => {
  const g = (...s: [number, string][]) => stopsOf(s.map(([pos, c]) => ({ pos: pos * 1000, color: c + 'FF' }))), grey = (l: ReturnType<typeof g>, at: number) => Number(/\d+/.exec(l.find(x => Math.abs(x.at - at) < 1e-6)!.color)![0]);
  it('deux couleurs : valeurs relevées dans l’hôte, à 5 près ; plusieurs couleurs : passage simple', () => {
    const l = g([0, '000000'], [100, 'FFFFFF']); for (const [at, v] of [[.1, 55], [.2, 88], [.3, 123], [.4, 156], [.5, 186], [.6, 212], [.7, 230], [.8, 244], [.9, 251]]) expect(Math.abs(grey(l, at) - v), String(at)).toBeLessThanOrEqual(5);
    const m = g([0, '000000'], [50, 'FFFFFF'], [100, '000000']); expect(Math.abs(grey(m, .25) - 186)).toBeLessThan(5); expect(grey(m, .75)).toBe(grey(m, .25)); expect(g([20, '000000'], [80, 'FFFFFF'])).toHaveLength(2); expect(g([100, 'FFFFFF'], [50, '808080'], [0, '000000']).map(x => x.at)).toEqual([0, .5, 1]);
  });
  it('54 motifs de 8 × 8', () => { expect(Object.keys(PATTERNS)).toHaveLength(54); for (const v of Object.values(PATTERNS)) expect(v).toMatch(/^[0-9a-f]{16}$/); });
});
