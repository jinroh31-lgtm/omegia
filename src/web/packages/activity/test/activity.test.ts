import { describe, expect, it } from 'vitest';
import { check, lost, matches, MODELS, modelOf, normalize, numberOf, ordered, tree, validModel, type ActivityFile, type Item } from '../src';
const it0 = (title: string, x: Partial<Item> = {}): Item => ({ id: title, title, text: 'Texte', ...x });
const file = (model: string, items: Item[], x: Partial<ActivityFile> = {}) => normalize({ id: 'a', title: 'Essai', model, items, ...x });
describe('modèles (F-097)', () => {
  it('fournis valides ; un modèle ajouté par configuration est utilisable, un modèle douteux refusé', () => {
    expect(MODELS.length).toBe(13); expect(MODELS.every(validModel)).toBe(true); const mine = { id: 'faq', view: 'toggle' as const, label: { fr: 'Questions', en: 'FAQ' }, searchFrom: 1 }; expect(validModel(mine)).toBe(true);
    expect(modelOf(file('faq', []), [mine]).id).toBe('faq'); expect(modelOf(file('faq', [], { def: mine })).searchFrom).toBe(1); expect(validModel({ ...mine, view: 'script' })).toBe(false); expect(validModel({ ...mine, view: 'guided' })).toBe(false); expect(modelOf(file('inconnu', [])).id).toBe('accordion');
  });
  it('changement de modèle : contenus non affichés listés', () => { const f = file('timeline', [it0('A', { when: '1789', group: 'Révolution' })]); expect(lost(f, MODELS.find(m => m.id === 'steps')!)).toEqual(['when', 'group']); expect(lost(f, MODELS.find(m => m.id === 'timeline')!)).toEqual([]); });
});
describe('lexique (F-100)', () => {
  it('collation française, initiales, chiffres d’abord', () => { const g = MODELS.find(m => m.id === 'glossary')!; expect(ordered(file('glossary', ['étape', 'zèbre', 'éthique', '3D', 'État', 'œuvre', 'ouvrage'].map(t => it0(t))), g).map(i => i.title)).toEqual(['3D', 'étape', 'État', 'éthique', 'œuvre', 'ouvrage', 'zèbre']); });
  it('recherche sans casse ni accents', () => { expect(matches(it0('État'), 'etat')).toBe(true); expect(matches(it0('Œuvre'), 'oeuvre')).toBe(true); expect(matches(it0('Étape', { text: 'Une phase' }), 'phase etape')).toBe(true); expect(matches(it0('Étape'), 'etat')).toBe(false); });
});
it('niveaux (F-102) : arbre, position, saut de niveau ramené', () => { const t = tree([it0('a'), it0('b', { level: 1 }), it0('c', { level: 3 }), it0('d', { level: 1 }), it0('e')]); expect(t.length).toBe(2); expect(t[0].children.map(n => [n.item.title, n.pos, n.size])).toEqual([['b', 1, 2], ['d', 2, 2]]); expect(t[0].children[0].children[0].depth).toBe(2); });
it('numérotation', () => { expect(numberOf(2, 'num')).toBe('3'); expect(numberOf(26, 'alpha')).toBe('AA'); expect(numberOf(0, 'none')).toBe(''); });
it('contrôle : image, repères, titres, transcription', () => {
  const m = MODELS.find(x => x.id === 'image')!, c = check(file('image', [it0(''), it0('b', { x: 0.5, y: 0.5 }), it0('c', { x: 0.51, y: 0.5, media: { kind: 'audio', ref: 'media/a.mp3' } })]), m).map(p => p.code);
  expect(c).toEqual(expect.arrayContaining(['noImage', 'noTitle', 'noPlace', 'close', 'transcript'])); expect(check(file('steps', [it0('a')]), MODELS[3])).toEqual([]);
});
