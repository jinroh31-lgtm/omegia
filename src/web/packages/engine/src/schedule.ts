// Ordonnancement pur d'une séquence d'effets (une étape de la séquence principale ou une séquence déclenchée).
// Règles (annexe §3.2, F-017) :
//  - « au clic » (premier effet de l'étape) et « avec la précédente » : base = base de l'effet précédent ;
//  - « après la précédente » : base = fin du groupe précédent (fin la plus tardive des effets déjà placés) ;
//  - début = base + délai ; un effet répété indéfiniment compte pour sa première itération (fin « naturelle »).
//  - texte par unité (F-019) : la durée active s'allonge de (n − 1) × délai entre unités.
import type { Effect } from '@loriot/model-types';

export interface Placed { effect: Effect; begin: number; activeDur: number; naturalEnd: number; unitDelay: number; units: number; /** début du texte après la forme (ms), 0 si le texte est seul */ textBegin?: number }

export function unitDelayOf(e: Effect): number {
  if (!e.iterate) return 0;
  const d = e.iterate.delay as { pct?: number; ms?: number };
  return d.ms !== undefined ? d.ms : ((d.pct ?? 0) / 100000) * e.durMs;
}

/** `dur(e)` fournit la durée active d'un effet (une unité) et sa fin naturelle ; `units(e)` le nombre d'unités de texte. */
export function placeSequence(effects: Effect[], dur: (e: Effect) => { activeDur: number; naturalEnd: number }, units: (e: Effect) => number = () => 1, lead: (e: Effect) => boolean = () => false): Placed[] {
  const out: Placed[] = [];
  let prevBase = 0, groupEnd = 0;
  effects.forEach((e, i) => {
    let base: number;
    if (i === 0 || e.start === 'onClick') base = i === 0 ? 0 : groupEnd; // un « au clic » interne à une séquence déclenchée enchaîne
    else if (e.start === 'withPrevious') base = prevBase;
    else base = groupEnd;
    const begin = base + Math.max(0, e.delayMs);
    const n = e.iterate ? Math.max(1, units(e)) : 1;
    const ud = unitDelayOf(e);
    const d = dur(e);
    // forme puis texte : le texte est une seconde phase, qui reprend le délai de l'effet (constat du banc)
    const textBegin = lead(e) ? d.naturalEnd + Math.max(0, e.delayMs) : 0;
    const spread = (n - 1) * ud + textBegin;
    const activeDur = d.activeDur + spread;
    const naturalEnd = d.naturalEnd + spread;
    out.push({ effect: e, begin, activeDur, naturalEnd, unitDelay: ud, units: n, textBegin });
    prevBase = base;
    groupEnd = Math.max(groupEnd, begin + naturalEnd);
  });
  return out;
}

/** Fin naturelle d'une séquence placée (ms depuis son début). */
export function sequenceEnd(p: Placed[]): number { return p.reduce((m, x) => Math.max(m, x.begin + x.naturalEnd), 0); }

/** Découpe la séquence principale en étapes à partir des démarrages « au clic » (si le modèle ne les a pas déjà groupées). */
export function splitSteps(effects: Effect[]): Effect[][] {
  const steps: Effect[][] = [];
  for (const e of effects) { if (e.start === 'onClick' || steps.length === 0) steps.push([]); steps[steps.length - 1].push(e); }
  return steps;
}
