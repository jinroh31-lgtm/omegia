import { describe, expect, it } from 'vitest';
import { formatLangs, parseLangs } from '../src/langs';
import { defaultConfig, exportKeys, highlight, importKeys, inEditable, keyName, KeyMap, NavModel, normalize, search, type PlayerConfig } from '@loriot/player';

const slides = (n: number, hidden: number[] = []) => Array.from({ length: n }, (_, i) => ({ key: `s${i + 1}`, hidden: hidden.includes(i + 1) }));
const nav = (cfg: Partial<PlayerConfig>, n = 10, hidden: number[] = []) => { const m = new NavModel(slides(n, hidden), defaultConfig(cfg)); m.enter(0); return m; };

describe('F-051 diapositives masquées', () => {
  it('sautées en lecture continue, atteignables par lien, absentes du rang', () => {
    const m = nav({}, 5, [3]);
    m.enter(1);
    expect(m.nextTarget()).toBe(3);         // depuis la 2 on arrive à la 4
    expect(m.check(2, 'link')).toBeNull();  // le lien vers la 3 fonctionne
    expect(m.rank(2)).toBe(0);
    expect(m.rank(3)).toBe(3);
    expect(m.visible.length).toBe(4);
  });
});

describe('F-055 destinations', () => {
  it('avance dirigée vers la 7, commande désactivée, destination supprimée', () => {
    const m = nav({ slides: { s2: { nav: { next: { kind: 'slide', slide: 's7' }, prev: { kind: 'disabled' } } }, s3: { nav: { next: { kind: 'slide', slide: 'sXX' } } } } });
    m.enter(1);
    expect(m.nextTarget()).toBe(6);
    expect(m.prevTarget()).toBeNull();
    expect(m.check(m.prevTarget(), 'prev')).toBe('disabled');
    m.enter(2);
    expect(m.nextTarget()).toBe(3); // destination absente : comportement standard
  });
});

describe('F-054 verrouillage', () => {
  it('plan, progression et clavier refusés ; avance et liens permis ; libéré à la fin', () => {
    const m = nav({ slides: { s1: { locked: true } } });
    for (const via of ['outline', 'progress', 'keyboard', 'next'] as const) expect(m.check(1, via)).toBe('locked');
    expect(m.check(1, 'advance')).toBeNull();
    expect(m.check(4, 'link')).toBeNull();
    m.markEnded();
    expect(m.check(1, 'keyboard')).toBeNull();
  });
});

describe('F-131 types de navigation (I-27)', () => {
  it('limitée : non vue refusée par le plan, le clavier et la progression ; suivante permise', () => {
    const m = nav({ navigation: 'limited' });
    for (const via of ['outline', 'keyboard', 'progress', 'link'] as const) expect(m.check(5, via)).toBe('notSeen');
    expect(m.check(1, 'next')).toBeNull();
    m.markEnded(); m.enter(1);
    expect(m.check(0, 'outline')).toBeNull(); // retour à une vue
  });
  it('en avant seulement : il faut avoir vu la diapositive courante', () => {
    const m = nav({ navigation: 'forward' });
    expect(m.check(1, 'next')).toBe('currentNotSeen');
    m.markEnded();
    expect(m.check(1, 'next')).toBeNull();
  });
  it('libre : tout est permis', () => { expect(nav({}).check(8, 'outline')).toBeNull(); });
});

describe('F-145 achèvement par diapositives vues', () => {
  it('pourcentage et nombre, masquées non comptées', () => {
    const m = nav({ completion: { kind: 'slides', percent: 50 } }, 4, [4]);
    m.markEnded(); expect(m.completed()).toBe(false);
    m.enter(1); m.markEnded(); expect(m.completed()).toBe(true); // 2 vues sur 3 ≥ 50 %
    const c = nav({ completion: { kind: 'slides', count: 1 } }, 3); c.markEnded(); expect(c.completed()).toBe(true);
    expect(nav({ completion: { kind: 'none' } }).completed()).toBe(false);
  });
});

describe('F-133 clavier', () => {
  it('noms de touches, jeu par défaut, raccourcis à une touche désactivables (WCAG 2.1.4)', () => {
    expect(keyName({ key: 'ArrowRight', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false })).toBe('Shift+ArrowRight');
    expect(keyName({ key: 'K', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false })).toBe('k');
    expect(keyName({ key: ' ', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false })).toBe('Space');
    const on = new KeyMap({ singleKey: true });
    expect(on.action('k')).toBe('playPause');
    expect(on.action('ArrowRight')).toBe('nextStep');
    const off = new KeyMap({ singleKey: false });
    expect(off.action('k')).toBeUndefined();
    expect(off.action('Shift+Space')).toBe('playPause');
    const custom = new KeyMap({ singleKey: true, map: { nextStep: ['n', 'ArrowRight'] } });
    expect(custom.action('n')).toBe('nextStep');
  });
  it('export / import du jeu de touches', () => {
    const t = exportKeys({ replay: ['x', 'F9'] });
    expect(importKeys(t)).toEqual({ replay: ['x', 'F9'] });
    expect(() => importKeys('{"format":"autre"}')).toThrow();
  });
  it('champ de saisie détecté', () => {
    expect(inEditable({ closest: (s: string) => (s.includes('input') ? {} : null) } as unknown as EventTarget)).toBe(true);
    expect(inEditable(null)).toBe(false);
  });
});

describe('I-32 recherche du plan', () => {
  const idx = { format: 'loriot.search' as const, version: 1 as const, entries: [
    { key: 's1', title: 'Hygiène des mains', text: normalize('Lavage au savon'), notes: normalize('Durée : trente secondes') },
    { key: 's2', title: 'Les 5 moments', text: normalize('Avant le contact patient') },
  ] };
  it('sans accents ni casse, notes trouvées', () => {
    expect(search(idx, 'HYGIENE')).toEqual([{ key: 's1', where: 'title' }]);
    expect(search(idx, 'contact')).toEqual([{ key: 's2', where: 'text' }]);
    expect(search(idx, 'trente')).toEqual([{ key: 's1', where: 'notes' }]);
    expect(search(idx, 'absent')).toEqual([]);
  });
  it('mise en évidence en conservant les accents', () => {
    expect(highlight('Hygiène des mains', 'hygiene')).toEqual([['Hygiène', true], [' des mains', false]]);
  });
});
describe('F-156 état multilingue', () => {
  it('aller et retour, langue en cours toujours gardée, autres versions selon la place', () => {
    const v = { n: 7, lang: 'pt-BR', states: new Map([[0, 'd1.' + 'a'.repeat(50)], [1, 'd1.bb-_']]) }, s = formatLangs(v, 1, 4096);
    expect(parseLangs(s)).toEqual({ n: 7, lang: 'pt-BR', states: new Map([[1, 'd1.bb-_'], [0, 'd1.' + 'a'.repeat(50)]]) });
    expect(formatLangs(v, 1, 40)).toBe('m1.7.pt-BR.1=d1.bb-_');
  });
  it('état d’une publication à une seule langue repris ; texte étranger refusé', () => {
    expect(parseLangs('d1.abc')).toEqual({ n: 0, lang: '', states: new Map([[0, 'd1.abc']]) }); expect(parseLangs('bonjour')).toBeNull(); expect(parseLangs('')).toBeNull();
  });
});
