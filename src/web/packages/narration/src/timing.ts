// Repères de narration → chronologie jouée. Même fonction pour l'éditeur, l'aperçu et le module (F-039, F-206, I-21).
import type { Effect, SlideTiming, Step } from '@loriot/model-types';
import type { Mark } from './types';

/** Clé stable d'une animation : objet visé, nature et rang parmi ses semblables (les identifiants de PowerPoint sont renumérotés à chaque modification). */
export function effectKeys(t: SlideTiming): Map<Effect, string> {
  const seen = new Map<string, number>(), out = new Map<Effect, string>();
  for (const s of t.main) for (const e of s.effects) {
    const p = e.target.text?.paragraphs, base = `${e.target.node}${p ? `#${p[0]}-${p[1]}` : ''}|${e.cls}|${e.kind}`, n = seen.get(base) ?? 0;
    seen.set(base, n + 1); out.set(e, n ? `${base}|${n}` : base);
  }
  return out;
}

export interface TimingEdits { marks?: Mark[]; joins?: string[]; delays?: Record<string, number>; drop?: string[] }
/** Retire des objets de la chronologie (narration de PowerPoint reprise ici) ; l'étape automatique qui les portait disparaît avec eux. */
export function withoutNodes(t: SlideTiming, drop: string[] | undefined): SlideTiming {
  if (!drop?.length) return t; const d = new Set(drop), main = t.main.map(s => ({ ...s, effects: s.effects.filter(e => !d.has(e.target.node)) })), first = t.firstStepAutomatic && !!main[0]?.effects.length;
  return { ...t, main: main.filter(s => s.effects.length).map((s, index) => ({ ...s, index })), firstStepAutomatic: first, interactive: t.interactive.filter(q => !('shape' in q.trigger && d.has(q.trigger.shape as string))) };
}
/**
 * Applique les réglages : un repère fait de son animation le début d'une étape automatique ; une animation « jointe » suit la précédente ;
 * `delays` remplace les délais. Rend la chronologie et, par étape, son instant (null : au clic).
 */
export function applyTiming(t0: SlideTiming, n: TimingEdits): { timing: SlideTiming; times: (number | null)[]; orphans: string[] } {
  const keys = effectKeys(t0), t = withoutNodes(t0, n.drop), marks = new Map((n.marks ?? []).map(m => [m.k, m.t])), joins = new Set(n.joins ?? []), used = new Set<string>();
  const main: Step[] = [], times: (number | null)[] = []; let first = t.firstStepAutomatic;
  t.main.forEach((s, si) => s.effects.forEach((e0, i) => {
    const k = keys.get(e0)!, e: Effect = { ...e0 }, at = marks.get(k); used.add(k);
    if (n.delays?.[k] !== undefined) e.delayMs = Math.max(0, n.delays[k]);
    const auto = si === 0 && t.firstStepAutomatic;
    if (at !== undefined) { if (i > 0) e.start = 'onClick'; if (!main.length) first = false; main.push({ index: main.length, effects: [e] }); times.push(at); return; }
    if (i === 0 && joins.has(k) && !auto) { e.start = 'afterPrevious'; if (!main.length) { first = true; main.push({ index: 0, effects: [e] }); times.push(null); } else main[main.length - 1].effects.push(e); return; }
    if (i === 0 || !main.length) { main.push({ index: main.length, effects: [e] }); times.push(null); } else main[main.length - 1].effects.push(e);
  }));
  // l'ordre des animations prime : un repère ne peut pas précéder le repère d'avant
  let min = 0; for (let i = 0; i < times.length; i++) if (times[i] !== null) min = times[i] = Math.max(min, times[i]!);
  return { timing: { ...t, main, firstStepAutomatic: first }, times, orphans: [...marks.keys()].filter(k => !used.has(k)) };
}
