import { contrast } from '@loriot/quiz';
import { describe, expect, it } from 'vitest';
import { BASES, layoutFor, LAYOUTS, lookVars, lowContrasts, palette, type Look } from '../src/look';

describe('F-136 habillage', () => {
  it('sans choix : rien ne change ; Atelier seul non plus', () => { expect(lookVars(undefined)).toEqual({}); expect(lookVars({ base: 'atelier' })).toEqual({}); });
  it('chaque thème fourni est lisible partout', () => { for (const b of BASES.slice(1)) { const v = lookVars({ base: b.id }); expect(lowContrasts({ base: b.id }), b.id).toEqual([]); for (const [a, c, n] of [['--c-texte', '--c-surface', 4.5], ['--c-texte-2', '--c-surface', 4.5], ['--c-sur-marque', '--c-marque', 4.5], ['--c-bordure-forte', '--c-surface', 3], ['--c-texte', '--c-marque-doux', 4.5], ['--c-focus-ext', '--c-surface', 3]] as const) expect(contrast(v[a], v[c]), `${b.id} ${a}`).toBeGreaterThanOrEqual(n); } });
  it('couleur trop pâle signalée avec une valeur qui convient', () => { const l = lowContrasts({ base: 'garance', colors: { text2: '#B49A80' } }); expect(l.map(x => x.what)).toEqual(['text2']); expect(l[0].ratio).toBeLessThan(4.5); expect(contrast(l[0].use, '#FFFDF8')).toBeGreaterThanOrEqual(4.5); });
  it('panneau sombre choisi seul : le texte suit', () => { const p = palette({ base: 'garance', colors: { panel: '#101820' } })!; expect(contrast(p.text, p.panel)).toBeGreaterThan(4.5); expect(lookVars({ base: 'garance', colors: { panel: '#101820' } })['color-scheme']).toBe('dark'); });
  it('« Présentation » suit le thème PowerPoint, sauf couleur choisie', () => { const l: Look = { base: 'deck', deck: { accent: '#C00000', font: 'Cal"ibri;' }, font: 'deck' }; expect(palette(l)!.accent).toBe('#C00000'); expect(palette({ ...l, colors: { accent: '#0000C0' } })!.accent).toBe('#0000C0'); expect(lookVars(l)['--f-texte']).toBe('"Calibri", "Segoe UI", sans-serif'); });
  it('valeurs étrangères ignorées', () => { const v = lookVars({ base: 'inconnu', colors: { accent: 'url(x)' as string }, radius: 900 }); expect(v['--c-marque']).toBeUndefined(); expect(v['--r-2']).toBe('24px'); });
  it('dispositions : propre à la diapositive, absente du thème, modifiée par l’auteur', () => { const l: Look = { base: 'atelier', layout: 'plan', layouts: [{ ...LAYOUTS[0], progress: 'none' }] }; expect(layoutFor(l).id).toBe('plan'); expect(layoutFor(l, 'bare').id).toBe('bare'); expect(layoutFor(l, 'disparue').id).toBe('plan'); expect(layoutFor(l, 'simple').progress).toBe('none'); expect(layoutFor(undefined).id).toBe('simple'); });
});
