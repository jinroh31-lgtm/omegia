// Activités interactives (lot L5, F-097 à F-106). Un modèle est une donnée : il choisit une présentation du moteur et ses options.
import type { MediaRef, QuizTheme } from '@loriot/quiz';
import builtin from './models.json';

export type Need = 'image' | 'position' | 'when' | 'group' | 'level';
export interface ModelDef {
  id: string; label: { fr: string; en: string }; help?: { fr: string; en: string }; icon?: string;
  /** présentation : volets, onglets, cartes, parcours guidé, galerie */
  view: 'toggle' | 'tabs' | 'cards' | 'guided' | 'gallery';
  /** forme du parcours guidé */ shape?: 'line' | 'ring' | 'image' | 'axis';
  sort?: boolean; tree?: boolean; /** recherche proposée à partir de n éléments */ searchFrom?: number;
  needs?: Need[]; /** les commandes Précédent et Suivant du module parcourent d'abord les éléments (I-45) */ drive?: boolean;
}
export interface Item { id: string; title: string; text: string; media?: MediaRef; /** centre du repère, en fraction de l'image */ x?: number; y?: number; when?: string; group?: string; level?: number }
export interface ActivityFile {
  format: 'eapsilon.activity'; version: 1; id: string; title: string; lang: 'fr' | 'en'; model: string; /** copie du modèle : le module n'a pas besoin de le connaître */ def?: ModelDef;
  showTitle: boolean; intro: string; nav: 'free' | 'linear'; drive?: boolean; numbering: 'num' | 'alpha' | 'none'; theme?: QuizTheme; image?: MediaRef; items: Item[]; check?: { errors: string[]; warnings: string[] };
}
export interface ActivitySaved { cur: number; seen: string[] }

export const MODELS = builtin as ModelDef[];
const VIEWS = ['toggle', 'tabs', 'cards', 'guided', 'gallery'];
/** Modèle ajouté par configuration : contrôlé avant usage. */
export const validModel = (m: unknown): m is ModelDef => { const d = m as ModelDef; return !!d && /^[a-z][a-z0-9-]{1,40}$/.test(d.id ?? '') && typeof d.label?.fr === 'string' && typeof d.label?.en === 'string' && VIEWS.includes(d.view) && (d.view !== 'guided' || ['line', 'ring', 'image', 'axis'].includes(d.shape ?? '')); };
export const modelOf = (f: ActivityFile, extra: ModelDef[] = []): ModelDef => [...MODELS, ...extra].find(m => m.id === f.model) ?? (validModel(f.def) ? f.def : MODELS[0]);
export function normalize(f: Partial<ActivityFile>): ActivityFile {
  const clamp = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : undefined);
  return { ...f, format: 'eapsilon.activity', version: 1, id: f.id ?? '', title: f.title ?? '', lang: f.lang === 'en' ? 'en' : 'fr', model: f.model ?? 'accordion', showTitle: f.showTitle ?? true, intro: f.intro ?? '', nav: f.nav === 'linear' ? 'linear' : 'free', numbering: f.numbering ?? 'num',
    items: (f.items ?? []).map(i => ({ ...i, title: i.title ?? '', text: i.text ?? '', x: clamp(i.x), y: clamp(i.y), level: Math.max(0, Math.min(3, Math.round(i.level ?? 0))) })) };
}
