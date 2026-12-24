// Narration (lot L2, F-035 à F-047, F-057, F-206, F-207) : données du projet (`contents/narration.json`) et forme publiée.
// Tous les instants sont en millisecondes depuis le début de la narration de la diapositive (fin de la transition d'entrée).
export type Range = [number, number];
/** Retouches non destructives, exprimées dans le temps de l'enregistrement source ; la source n'est jamais modifiée (F-042). */
export interface Edits {
  gain?: number; fadeIn?: number; fadeOut?: number; norm?: boolean;
  cuts?: Range[]; mutes?: Range[]; gaps?: Range[];              // gaps : [instant source, durée ajoutée]
  denoise?: { amount: number; sample: Range };
}
export interface Clip {
  id: string; name: string; ref: string; at: number; srcMs: number; from: number; to: number; edits: Edits;
  tts?: { text: string; voice: string; rate: number };
  /** intervenant filmé pendant la prise (F-036) : la vidéo commence `off` ms après le son */ video?: { ref: string; off: number };
}
/** Vidéo de l'intervenant : tronçons [instant joué, instant de la vidéo, durée], calculés à partir des clips et de leurs retouches. */
export interface Cam { src: string; segs: [number, number, number][] }
export interface CameraView { layout: 'side' | 'corner'; size: number }
export interface Cue { id: string; start: number; end: number; text: string }
/** Repère : l'animation `k` (clé stable, voir effectKeys) démarre à `t`. */
export interface Mark { k: string; t: number }
export interface Track { ref: string; ms: number; /** empreinte des clips calculés */ sig?: string }
export interface SlideNarration {
  clips: Clip[]; marks?: Mark[]; joins?: string[]; delays?: Record<string, number>; cues?: Cue[];
  cams?: Cam[]; /** objets de PowerPoint repris ou écartés : narrations de l'hôte (F-041) */ drop?: string[];
  /** silence ajouté en fin de diapositive */ tail?: number;
  /** passer à la suite à la fin (I-21) ; vrai par défaut */ auto?: boolean;
  /** piste unique calculée à l'enregistrement, seule publiée */ track?: Track;
}
export interface Music { id: string; ref: string; name: string; from: string; to: string; volume: number; duck: number; loop: boolean }
export interface Captions { on?: boolean; size?: 1 | 1.25 | 1.5; style?: 'dark' | 'light'; pos?: 'bottom' | 'top' }
export interface Term { term: string; say: string }
export interface NarrationFile { format: 'eapsilon.narration'; version: 1; slides: Record<string, SlideNarration>; music: Music[]; dict: Term[]; captions: Captions; camera?: CameraView }

/** Forme publiée d'une diapositive narrée (data/player.js). */
export interface PublishedNarration { src?: string; ms: number; auto: boolean; marks?: Mark[]; joins?: string[]; delays?: Record<string, number>; cues?: Cue[]; cams?: Cam[]; drop?: string[] }
export interface PublishedMusic { src: string; slides: string[]; volume: number; duck: number; loop: boolean }

export const emptyFile = (): NarrationFile => ({ format: 'eapsilon.narration', version: 1, slides: {}, music: [], dict: [], captions: {} });
export const trackMs = (s: SlideNarration) => Math.max(0, ...s.clips.map(c => c.at + clipMs(c)));
const len = (r: Range[] | undefined, a: number, b: number) => merge(r ?? []).reduce((n, [x, y]) => n + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
/** Plages triées et fusionnées. */
export function merge(r: Range[]): Range[] {
  const o: Range[] = []; for (const [a, b] of [...r].filter(x => x[1] > x[0]).sort((p, q) => p[0] - q[0])) { const l = o[o.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else o.push([a, b]); } return o;
}
/** Durée jouée d'un clip : rognage, suppressions et silences compris. */
export const clipMs = (c: Clip) => Math.max(0, c.to - c.from - len(c.edits.cuts, c.from, c.to) + (c.edits.gaps ?? []).filter(g => g[0] >= c.from && g[0] <= c.to).reduce((n, g) => n + g[1], 0));
/** Tronçons vidéo d'une diapositive : mêmes coupes et silences que le son ; pendant un silence ajouté, l'image reste fixe. */
export function camsOf(clips: Clip[], url: (ref: string) => string = r => r): Cam[] {
  return clips.filter(c => c.video).sort((a, b) => a.at - b.at).map(c => {
    const segs: Cam['segs'] = [], off = c.video!.off; let p = c.from, t = c.at; const run = (to: number) => { if (to > p) { segs.push([Math.round(t), Math.round(Math.max(0, p - off)), Math.round(to - p)]); t += to - p; p = to; } };
    const pts = [...merge(c.edits.cuts ?? []).map(([a, b]) => ({ a, to: b, d: 0 })), ...(c.edits.gaps ?? []).map(([a, d]) => ({ a, to: a, d }))].filter(q => q.to >= c.from && q.a <= c.to).sort((x, y) => x.a - y.a);
    for (const q of pts) { run(q.a); t += q.d; p = Math.max(p, q.to); } run(c.to); return { src: url(c.video!.ref), segs };
  }).filter(c => c.segs.length);
}
/** Image à montrer à l'instant `at` : vidéo, instant dans la vidéo, et si elle avance. */
export function camAt(cams: Cam[], at: number): { src: string; t: number; run: boolean } | null {
  let best: { src: string; t: number; run: boolean } | null = cams.length ? { src: cams[0].src, t: cams[0].segs[0][1], run: false } : null;
  for (const c of cams) for (const [o, s, d] of c.segs) if (at >= o) best = { src: c.src, t: s + Math.min(d, at - o), run: at < o + d };
  return best;
}
