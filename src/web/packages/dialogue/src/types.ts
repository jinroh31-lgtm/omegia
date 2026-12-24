// Dialogues à choix (lot L4, F-089 à F-096, F-217) : un graphe de scènes reliées par les réponses de l'apprenant.
import type { MediaRef, QuizTheme } from '@loriot/quiz';

export type Expr = 'neutral' | 'positive' | 'question' | 'negative' | 'surprised' | 'worried';
export const EXPRS: Expr[] = ['positive', 'neutral', 'question', 'negative', 'surprised', 'worried'];
export type Hair = 'short' | 'long' | 'bun' | 'curly' | 'bob' | 'none' | 'scarf';
export interface Look { skin: string; hair: Hair; hairColor: string; top: string; collar: 'round' | 'shirt' | 'jacket'; glasses?: boolean; beard?: boolean }
export interface Cast { id: string; name: string; look?: Look; /** photos de l'auteur, une par expression ; repli sur « neutre » */ photos?: Partial<Record<Expr, MediaRef>>; /** voix de synthèse retenue */ voice?: string }
/** Voix d'une réplique ; `of` : texte lu au moment de l'enregistrement (« à refaire » s'il a changé). */
export interface Voice extends MediaRef { of?: string }
export interface Reply { id: string; text: string; /** scène suivante ; vide : à relier */ to: string; points: number; feedback?: string; voice?: Voice }
export interface Backdrop { kind: 'drawn' | 'image'; id?: string; media?: MediaRef }
export interface Scene {
  id: string; title: string; /** fin du dialogue : pas de réponses */ end?: boolean; who: string; expr: Expr; backdrop: Backdrop; /** texte du narrateur, lu avant la réplique */ aside?: string; asideVoice?: Voice; line: string; voice?: Voice; replies: Reply[];
  /** fin : points propres (notation « à la fin »), issue imposée */ points?: number; outcome?: 'auto' | 'pass' | 'fail'; x: number; y: number;
}
export interface Band { from: number; text: string }
export interface DialogueFile {
  format: 'eapsilon.dialogue'; version: 1; id: string; title: string; lang: 'fr' | 'en'; showTitle: boolean; intro: string; theme?: QuizTheme; start: string; cast: Cast[]; scenes: Scene[];
  score: { on: boolean; mode: 'sum' | 'end'; unit: 'percent' | 'points'; pass: number; show: boolean }; /** tournure de l'échange, sans chiffre */ mood: boolean; restart: boolean; history: boolean; bands: Band[]; links?: { pass?: string; fail?: string }; /** voix de synthèse du narrateur et de l'apprenant */ speech?: { narrator?: string; you?: string };
  check?: { errors: string[]; warnings: string[] };
}
export interface Step { s: string; r: string; ms: number }
export interface DialogueSaved { at: string; path: Step[]; done?: boolean }
export interface DialogueResult { percent: number; raw: number; max: number; passed: boolean | null; end: string; ms: number }

const HEX = /^#[0-9a-f]{6}$/i, hex = (v: unknown, d: string) => (typeof v === 'string' && HEX.test(v) ? v : d), num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
export const defaultLook = (): Look => ({ skin: '#D9A06F', hair: 'short', hairColor: '#3B2A22', top: '#2F6F73', collar: 'round' });
/** Lecture tolérante : champs absents complétés, valeurs douteuses écartées. */
export function normalize(f: Partial<DialogueFile>): DialogueFile {
  const cast = (f.cast ?? []).map(c => ({ ...c, name: c.name ?? '', ...(c.look ? { look: { ...defaultLook(), ...c.look, skin: hex(c.look.skin, '#D9A06F'), hairColor: hex(c.look.hairColor, '#3B2A22'), top: hex(c.look.top, '#2F6F73') } } : {}) }));
  const scenes = (f.scenes ?? []).map((s, i): Scene => ({ ...s, title: s.title ?? '', who: cast.some(c => c.id === s.who) ? s.who : '', expr: EXPRS.includes(s.expr) ? s.expr : 'neutral', backdrop: s.backdrop?.kind === 'image' && s.backdrop.media ? s.backdrop : { kind: 'drawn', id: s.backdrop?.id ?? 'plain' }, line: s.line ?? '', replies: s.end ? [] : (s.replies ?? []).map(r => ({ ...r, text: r.text ?? '', to: r.to ?? '', points: num(r.points) })), x: num(s.x, 40 + 280 * (i % 4)), y: num(s.y, 40 + 240 * Math.floor(i / 4)) }));
  const sc = f.score; return { ...f, format: 'eapsilon.dialogue', version: 1, id: f.id ?? '', title: f.title ?? '', lang: f.lang === 'en' ? 'en' : 'fr', showTitle: f.showTitle ?? true, intro: f.intro ?? '', cast, scenes, start: scenes.some(s => s.id === f.start) ? f.start! : scenes[0]?.id ?? '', score: { on: sc?.on ?? false, mode: sc?.mode === 'end' ? 'end' : 'sum', unit: sc?.unit === 'points' ? 'points' : 'percent', pass: num(sc?.pass, 80), show: sc?.show ?? true }, mood: f.mood ?? true, restart: f.restart ?? true, history: f.history ?? true, bands: (f.bands ?? []).map(b => ({ from: num(b.from), text: b.text ?? '' })) };
}
