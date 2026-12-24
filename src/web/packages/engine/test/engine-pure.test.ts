// Tests unitaires purs du moteur (sans navigateur) : courbes, formules, trajectoires, ordonnancement, compilation.
import { describe, it, expect } from 'vitest';
import type { Effect } from '@loriot/model-types';
import { matchTokens, pairItems, SPACE_TRANSITIONS, smilProgress, evalFormula, parseMotionPath, flattenPath, arcSampler, prng, filterFrame, maskFrame, MASK_HIDDEN, compileEffect, placeSequence, sequenceEnd, splitSteps, transitionFrames, behaviorsOf, KNOWN_KINDS } from '@loriot/engine';

const fx = (p: Partial<Effect> & { id: string; kind: string; cls: Effect['cls'] }): Effect => ({
  options: {}, target: { node: 's1/o1' }, start: 'afterPrevious', delayMs: 0, durMs: 500, restart: 'always',
  accel: 0, decel: 0, speed: 100000, behaviors: [], fidelity: { status: 'exact' }, source: {}, ...p,
});
const ctx = { slideW: 960, slideH: 540, box: { x: 100, y: 100, w: 200, h: 100 }, baseVisible: true, seedKey: 't' };
const at = (tr: { frames: { offset: number; value: string }[] }, off: number) => {
  let best = tr.frames[0]; for (const f of tr.frames) if (Math.abs(f.offset - off) < Math.abs(best.offset - off)) best = f; return best.value;
};

describe('I-02 courbes SMIL', () => {
  it('linéaire sans accélération', () => { expect(smilProgress(0.3, 0, 0)).toBeCloseTo(0.3, 9); });
  it('décélération 100 % : valeur relevée sur le film de référence (0,850 à 53 %)', () => { expect(smilProgress(266.7 / 500, 0, 1)).toBeCloseTo(0.85, 3); });
  it('symétrique et continue aux bornes', () => {
    for (const [a, d] of [[0.5, 0.5], [0.2, 0.3], [1, 0]]) {
      expect(smilProgress(0, a, d)).toBe(0); expect(smilProgress(1, a, d)).toBe(1);
      let prev = 0; for (let i = 1; i <= 100; i++) { const v = smilProgress(i / 100, a, d); expect(v).toBeGreaterThanOrEqual(prev - 1e-12); prev = v; }
    }
    expect(smilProgress(0.5, 0.5, 0.5)).toBeCloseTo(0.5, 9);
  });
});

describe('formules des images clés', () => {
  const v = { ppt_x: 0.25, ppt_y: 0.5, ppt_w: 0.2, ppt_h: 0.1 };
  it('évalue les expressions courantes', () => {
    expect(evalFormula('#ppt_x', v)).toBe(0.25);
    expect(evalFormula('0-#ppt_w/2', v)).toBeCloseTo(-0.1);
    expect(evalFormula('1+#ppt_h/2', v)).toBeCloseTo(1.05);
    expect(evalFormula('#ppt_x+sin(2*pi*0.25)*0.1', v)).toBeCloseTo(0.35);
    expect(evalFormula('2^3*max(1,4)', v)).toBe(32);
  });
  it('signale une variable inconnue (voie générique → écart signalé)', () => { expect(() => evalFormula('#ppt_q', v)).toThrow(/inconnue/); });
  it('rand est déterministe avec une graine', () => {
    const a = prng(42), b = prng(42); expect(evalFormula('rand(1)', v, a)).toBe(evalFormula('rand(1)', v, b));
  });
});

describe('F-013 trajectoires', () => {
  it('analyse le chemin relatif M/L/C/E', () => {
    const p = parseMotionPath('M 0 0 L 0.25 0 L 0.25 0.5 E');
    expect(p).toEqual([['M', 0, 0], ['L', 25000, 0], ['L', 25000, 50000]]);
  });
  it('paramétrage par longueur d’arc : milieu de longueur', () => {
    const s = arcSampler(flattenPath([['M', 0, 0], ['L', 100, 0], ['L', 100, 300]]));
    expect(s.length).toBe(400); expect(s.at(0.5)).toEqual([100, 100]); expect(s.angleAt(0.9)).toBeCloseTo(90);
  });
});

describe('filtres de révélation', () => {
  it('balayage vers le bas', () => { expect(filterFrame('wipe(down)', 0.25, 100, 200)!.clip).toBe('inset(0px 0px 150px 0px)'); });
  it('fondu = opacité', () => { expect(filterFrame('fade', 0.4, 1, 1)).toEqual({ opacity: 0.4 }); });
  it('aléatoire semé : même graine, même image ; fraction révélée exacte', () => {
    expect(filterFrame('dissolve', 0.5, 160, 120, 7)).toEqual(filterFrame('dissolve', 0.5, 160, 120, 7));
    const d = filterFrame('dissolve', 0.5, 160, 120, 7)!.clip!; expect((d.match(/M/g) ?? []).length).toBe(96);
  });
  it('filtre inconnu → null', () => { expect(filterFrame('zigouigoui', 0.5, 1, 1)).toBeNull(); });
});

describe('F-011 / F-012 compilation des préréglages', () => {
  it('connaît les familles courantes', () => { for (const k of ['entr.fade', 'entr.fly', 'exit.wipe', 'emph.spin', 'emph.growShrink', 'path.custom']) expect(KNOWN_KINDS.has(k)).toBe(true); });
  it('entrée brusque depuis le bas : départ hors diapositive, arrivée à sa place', () => {
    const c = compileEffect(fx({ id: 'e1', kind: 'entr.fly', cls: 'entr', options: { direction: 'b' } }), ctx);
    const t = c.tracks.find(t => t.layer === 'm' && t.prop === 'transform')!;
    expect(t.frames[0].value).toBe('translate(0px, 440px)'); // centre 150 → 540 + 100/2 : bord haut au bas de la diapositive
    expect(t.frames[t.frames.length - 1].value).toBe('translate(0px, 0px)');
    expect(c.tracks.find(t => t.prop === 'visibility')!.frames.every(f => f.value === 'visible')).toBe(true);
  });
  it('sortie en fondu : opacité décroissante puis masquage', () => {
    const c = compileEffect(fx({ id: 'e2', kind: 'exit.fade', cls: 'exit' }), ctx);
    const op = c.tracks.find(t => t.prop === 'opacity')!; expect(op.frames[0].value).toBe('1'); expect(op.frames[op.frames.length - 1].value).toBe('0');
    const vis = c.tracks.find(t => t.prop === 'visibility')!; expect(vis.frames[vis.frames.length - 1].value).toBe('hidden'); expect(vis.frames[0].value).toBe('visible');
  });
  it('rotation additive de 360° (accentuation)', () => {
    const c = compileEffect(fx({ id: 'e3', kind: 'emph.spin', cls: 'emph', options: { amount: 360 } }), ctx);
    const r = c.tracks.find(t => t.layer === 'r')!; expect(r.composite).toBe('add'); expect(at(r, 0.5)).toBe('rotate(180deg)');
  });
  it('couleur de remplissage interpolée depuis la couleur de base', () => {
    const c = compileEffect(fx({ id: 'e4', kind: 'emph.fillColor', cls: 'emph', options: { color: 'FF0000FF' } }), { ...ctx, baseFill: '0000FFFF' });
    const f = c.tracks.find(t => t.prop === 'fill')!; expect(f.frames[0].value).toBe('rgb(0, 0, 255)'); expect(f.frames[f.frames.length - 1].value).toBe('rgb(255, 0, 0)');
  });
  it('F-014 : effet inconnu → signalé ; comportements bas niveau joués par la voie générique', () => {
    expect(compileEffect(fx({ id: 'e5', kind: 'entr.inconnu', cls: 'entr' }), ctx).unsupported.length).toBe(1);
    const generic = fx({ id: 'e6', kind: 'generic', cls: 'entr', behaviors: [
      { type: 'set', attr: 'style.visibility', to: 'visible', beginMs: 0, durMs: 1, accel: 0, decel: 0, autoRev: false, additive: 'base', accumulate: 'none', fill: 'hold' },
      { type: 'property', attr: 'ppt_x', valueType: 'num', calcMode: 'lin', keys: [{ t: 0, v: '#ppt_x-0.1' }, { t: 100000, v: '#ppt_x' }], beginMs: 0, durMs: 500, accel: 0, decel: 0, autoRev: false, additive: 'base', accumulate: 'none', fill: 'hold' },
      { type: 'rotate', by: 90 * 60000, beginMs: 0, durMs: 500, accel: 0, decel: 0, autoRev: false, additive: 'sum', accumulate: 'none', fill: 'hold' },
    ] });
    const c = compileEffect(generic, ctx);
    expect(c.unsupported).toEqual([]);
    expect(c.tracks.find(t => t.layer === 'm' && t.prop === 'transform')!.frames[0].value).toBe('translate(-96px, 0px)');
    expect(at(c.tracks.find(t => t.layer === 'r')!, 1)).toBe('rotate(90deg)');
  });
  it('F-014 : propriété animée inconnue signalée', () => {
    const e = fx({ id: 'e7', kind: 'generic', cls: 'emph', behaviors: [{ type: 'property', attr: 'zzz', valueType: 'num', calcMode: 'lin', keys: [{ t: 0, v: '0' }, { t: 100000, v: '1' }], beginMs: 0, durMs: 100, accel: 0, decel: 0, autoRev: false, additive: 'base', accumulate: 'none', fill: 'hold' }] });
    expect(compileEffect(e, ctx).unsupported[0]).toMatch(/zzz/);
  });
});

describe('F-017 minutage', () => {
  it('inversion automatique, répétition, vitesse', () => {
    const c = compileEffect(fx({ id: 'm1', kind: 'emph.spin', cls: 'emph', durMs: 400, autoReverse: true, repeat: { count: 3000 }, speed: 200000 }), ctx);
    expect(c.iterDur).toBe(400); expect(c.iterations).toBe(3); expect(c.activeDur).toBe(1200);
    const r = c.tracks.find(t => t.layer === 'r')!; expect(at(r, 0.5)).toBe('rotate(360deg)'); expect(at(r, 1)).toBe('rotate(0deg)');
  });
  it('répétition infinie : fin naturelle = première itération', () => {
    const c = compileEffect(fx({ id: 'm2', kind: 'emph.spin', cls: 'emph', durMs: 300, repeat: { indefinite: true } }), ctx);
    expect(c.iterations).toBe(Infinity); expect(c.naturalEnd).toBe(300);
  });
  it('vitesse négative : sens inversé', () => { expect(compileEffect(fx({ id: 'm3', kind: 'entr.fade', cls: 'entr', speed: -100000 }), ctx).direction).toBe('reverse'); });
  it('au clic / avec / après la précédente, délais, chevauchements', () => {
    const effs = [
      fx({ id: 'a', kind: 'entr.fade', cls: 'entr', start: 'onClick', durMs: 500 }),
      fx({ id: 'b', kind: 'entr.fade', cls: 'entr', start: 'withPrevious', delayMs: 200, durMs: 1000 }),
      fx({ id: 'c', kind: 'entr.fade', cls: 'entr', start: 'afterPrevious', delayMs: 100, durMs: 300 }),
      fx({ id: 'd', kind: 'entr.fade', cls: 'entr', start: 'withPrevious', durMs: 50 }),
    ];
    const placed = placeSequence(effs, e => { const c = compileEffect(e, ctx); return { activeDur: c.activeDur, naturalEnd: c.naturalEnd }; });
    expect(placed.map(p => p.begin)).toEqual([0, 200, 1300, 1200]) // « avec » : base du groupe, délai propre à chaque effet;
    expect(sequenceEnd(placed)).toBe(1600);
  });
  it('« après » un effet infini : enchaîne après la première itération', () => {
    const effs = [fx({ id: 'a', kind: 'emph.spin', cls: 'emph', durMs: 400, repeat: { indefinite: true } }), fx({ id: 'b', kind: 'entr.fade', cls: 'entr' })];
    const placed = placeSequence(effs, e => { const c = compileEffect(e, ctx); return { activeDur: c.activeDur, naturalEnd: c.naturalEnd }; });
    expect(placed[1].begin).toBe(400);
  });
  it('F-019 : délai entre unités en % de la durée, durée totale allongée', () => {
    const e = fx({ id: 't', kind: 'entr.fade', cls: 'entr', durMs: 500, iterate: { unit: 'lt', delay: { pct: 10000 }, backwards: false } });
    const [p] = placeSequence([e], () => ({ activeDur: 500, naturalEnd: 500 }), () => 11);
    expect(p.unitDelay).toBe(50); expect(p.activeDur).toBe(1000);
  });
  it('découpe en étapes', () => {
    const s = splitSteps([fx({ id: '1', kind: 'entr.fade', cls: 'entr', start: 'onClick' }), fx({ id: '2', kind: 'entr.fade', cls: 'entr', start: 'withPrevious' }), fx({ id: '3', kind: 'entr.fade', cls: 'entr', start: 'onClick' })]);
    expect(s.map(x => x.length)).toEqual([2, 1]);
  });
});

describe('Rebond : données exactes de PowerPoint', () => {
  const P = (attr: string, durMs: number, beginMs: number, tf: [number, number][], k0: { v: string; fmla?: string }, v1: string) =>
    ({ type: 'property', attr, valueType: 'num', calcMode: 'lin', durMs, beginMs, accel: 0, decel: 0, autoRev: false, additive: 'base', accumulate: 'none', fill: 'hold', timeFilter: tf, keys: [{ t: 0, ...k0 }, { t: 100000, v: v1 }] });
  const S = (y: number, durMs: number, beginMs: number) => ({ type: 'scale', to: [100000, y], durMs, beginMs, accel: 0, decel: 0, autoRev: false, additive: 'base', accumulate: 'none', fill: 'hold' });
  const TF1: [number, number][] = [[0, 0], [25000, 7000], [50000, 20000], [75000, 46700], [100000, 100000]];
  const TF2: [number, number][] = [[0, 0], [12500, 26650], [25000, 40000], [37500, 46500], [50000, 50000], [62500, 53500], [75000, 60000], [87500, 73350], [100000, 100000]];
  const e = fx({ id: 'r', kind: 'generic', cls: 'entr', durMs: 2000, behaviors: [
    P('ppt_x', 1822, 0, [[0, 0], [14000, 36000], [43000, 73000], [71000, 91000], [100000, 100000]], { v: '#ppt_x-0.25' }, '#ppt_x'),
    P('ppt_y', 664, 0, TF1, { v: '0.5', fmla: '#ppt_y-sin(pi*$)/3' }, '1'),
    P('ppt_y', 664, 664, TF2, { v: '0', fmla: '#ppt_y-sin(pi*$)/9' }, '1'),
    P('ppt_y', 332, 1324, TF2, { v: '0', fmla: '#ppt_y-sin(pi*$)/27' }, '1'),
    P('ppt_y', 164, 1656, TF2, { v: '0', fmla: '#ppt_y-sin(pi*$)/81' }, '1'),
    S(60000, 26, 650), S(100000, 166, 676),
  ] } as never);
  const c = compileEffect(e, ctx);
  const at = (prop: string, ms: number) => {
    const f = c.tracks.find(t => t.frames[0].value.startsWith(prop))!.frames; const k = f.reduce((a, b) => Math.abs(b.offset - ms / 2000) < Math.abs(a.offset - ms / 2000) ? b : a);
    return k.value.match(/-?\d+(\.\d+)?/g)!.map(Number);
  };
  it('aucune formule ignorée', () => expect(c.unsupported).toEqual([]));
  it('part au-dessus et à gauche, atterrit exactement à sa place', () => {
    const H = ctx.slideH, W = ctx.slideW;
    expect(at('translate', 0)[0]).toBeCloseTo(-W / 4, 0); expect(at('translate', 0)[1]).toBeCloseTo(-H / 3, 0);
    expect(at('translate', 996)[1]).toBeCloseTo(-H / 9, 0); // sommet du deuxième rebond
    expect(at('translate', 2000)[0]).toBeCloseTo(0, 1); expect(at('translate', 2000)[1]).toBeCloseTo(0, 1);
  });
  it('l’écrasement repart de 60 % au lieu de sauter à 100 %', () => { expect(at('scale', 676)[1]).toBeCloseTo(0.6, 1); expect(at('scale', 760)[1]).toBeGreaterThan(0.75); expect(at('scale', 760)[1]).toBeLessThan(0.85); });
});

describe('masques de révélation (loi du banc)', () => {
  const m = (f: string, p: number, r = true) => maskFrame(f, p, r, 100, 200)!.mask!;
  it('« wipe(down) » part du bas', () => expect(m('wipe(down)', 0.3)).toMatch(/^linear-gradient\(to top/));
  it('bornes : rien puis tout', () => { expect(m('box(in)', 0)).toBe(MASK_HIDDEN); expect(m('box(in)', 1)).toBe('none'); expect(m('box(in)', 0, false)).toBe('none'); expect(m('box(in)', 1, false)).toBe(MASK_HIDDEN); });
  it('largeur du dégradé : 1/7 par défaut, prLst sinon', () => { expect(m('wipe(up)', 0.5)).toContain('42.857%'); expect(maskFrame('wipe(up)', 0.5, true, 100, 200, 1, 'gradientSize: 0.1')!.mask).toContain('45%'); });
  it('dissolution déterministe', () => expect(m('dissolve', 0.5)).toBe(m('dissolve', 0.5)));
  it('accélération : vitesse en cosinus', () => { expect(smilProgress(0.195, 0.5, 0.5)).toBeCloseTo(0.046, 2); expect(smilProgress(0.5, 0.5, 0.5)).toBeCloseTo(0.5, 6); });
  it('trajectoire : longueur en fractions de diapositive', () => { const a = arcSampler([[0, 0], [1, 0], [1, 1]], 960, 540); expect(a.at(0.5)).toEqual([960, 0]); });
});

describe('F-018 / F-024 transitions et préréglages', () => {
  it('poussée vers la gauche : l’arrivée vient de la droite', () => {
    const f = transitionFrames({ kind: 'push', options: { dir: 'l' }, durMs: 500, advance: { onClick: true }, fidelity: { status: 'exact' }, source: { element: 'p:push' } }, 960, 540, 'k');
    expect(f.incoming[0].transform).toBe('translate(960px, 0px)'); expect(f.outgoing[f.outgoing.length - 1].transform).toBe('translate(-960px, 0px)');
  });
  it('transition inconnue : non prise en charge, fondu', () => { expect(transitionFrames({ kind: 'prstTrans:inconnue', options: {}, durMs: 500, advance: { onClick: true }, fidelity: { status: 'exact' }, source: { element: 'x' } }, 10, 10, 'k').supported).toBe(false); });
  it('sortie = entrée inversée + masquage final', () => {
    const b = behaviorsOf(fx({ id: 'x', kind: 'exit.wipe', cls: 'exit', options: { direction: 'l' } }))!;
    expect(b.some(x => x.type === 'filter' && !x.reveal)).toBe(true); expect(b[b.length - 1]).toMatchObject({ type: 'set', to: 'hidden' });
  });
});

describe('F-025 / F-027 morphose et transitions en perspective', () => {
  const I = (id: string, name: string, o = {}) => ({ id, kind: 'shape', name, key: id.split('/')[1], text: '', look: '', x: 0, y: 0, ...o });
  it('appariement : « !! » seulement entre eux, identité, contenu, puis le plus proche', () => {
    const a = [I('a/o1', '!!x'), I('a/o2', 'Titre', { text: 'Un' }), I('a/o3', 'P1', { text: 'même', look: 'g', x: 10 }), I('a/o4', 'P2', { text: 'même', look: 'g', x: 500 }), I('a/o9', 'seul')], b = [I('b/o7', 'x'), I('b/o8', '!!x'), I('b/o2', 'Titre', { text: 'Deux' }), I('b/o5', 'Q', { text: 'même', look: 'g', x: 480 }), I('b/o6', 'R', { text: 'même', look: 'g', x: 0 }), I('b/o1', 'autre', { kind: 'picture' })];
    expect(Object.fromEntries(pairItems(a, b).map(p => [p.from, p.to]))).toEqual({ 'a/o1': 'b/o8', 'a/o2': 'b/o2', 'a/o3': 'b/o6', 'a/o4': 'b/o5' });
  });
  it('mots : l’ordre commun d’abord, puis le même mot ailleurs ; mots répétés sans doublon', () => {
    const T = (s: string) => s.split(' ').map((t, i) => ({ t, x: i * 10, y: 0 })); const m = matchTokens(T('le chat voit le chien'), T('le chien voit le chat')); expect(m.length).toBe(5); expect(new Set(m.map(x => x[0])).size).toBe(5); expect(new Set(m.map(x => x[1])).size).toBe(5); expect(matchTokens(T('a'), T('b'))).toEqual([]);
  });
  it('chaque transition commence sur l’ancienne et finit sur l’arrivée, instants croissants', () => {
    for (const k of SPACE_TRANSITIONS) { const f = transitionFrames({ kind: k, options: {}, durMs: 800, advance: { onClick: true }, fidelity: { status: 'approx' }, source: { element: 'x' } }, 960, 540, 'k'); expect(f.supported, k).toBe(true); for (const l of [f.incoming, f.outgoing, ...(f.outParts ?? []), ...(f.inParts ?? [])]) { const o = l.map(x => Number(x.offset)); expect(o[0], k).toBe(0); expect(o[o.length - 1], k).toBeCloseTo(1, 6); for (let i = 1; i < o.length; i++) expect(o[i], k).toBeGreaterThanOrEqual(o[i - 1]); } }
  });
});
