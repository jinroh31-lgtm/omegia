// Habillage du lecteur (F-136, F-056) : thème de départ, quelques couleurs choisies, toutes les autres calculées ; dispositions nommées.
// Pur (testé sans navigateur) : la même fonction sert au module publié et à l'éditeur.
import { contrast, isHex, luminance, mix, onColor, readable, themeVars } from '@loriot/quiz';

export type LookColor = 'frame' | 'frame2' | 'panel' | 'text' | 'text2' | 'accent' | 'bar';
export interface Deck { frame?: string; panel?: string; text?: string; accent?: string; font?: string }
export type OutlineAt = 'drawer' | 'left' | 'right' | 'top' | 'bottom' | 'none';
export type Command = 'play' | 'replay' | 'speed' | 'sound' | 'fullscreen';
/** Commandes que l'auteur peut retirer. Jamais Précédent, Suivant ni les sous-titres : le module doit rester utilisable par tous. */
export const COMMANDS: Command[] = ['play', 'replay', 'sound', 'speed', 'fullscreen'];
export interface Layout { id: string; name?: string; title: boolean; counter: boolean; outline: OutlineAt; progress: 'both' | 'slide' | 'course' | 'none'; cam?: { layout: 'side' | 'corner'; size?: number }; hide?: Command[];
  // Sommaire (F-203). Absent : comme avant.
  /** panneau à bouton : côté où il s'ouvre */ side?: 'right'; /** fixé : replié au départ */ shut?: boolean; /** largeur, en pixels (fixé à gauche ou à droite, panneau) */ width?: number;
  /** miniatures ; absent : selon les réglages du module */ thumbs?: 'none' | 'small' | 'large'; /** retirés du sommaire */ bare?: OutlinePart[]; /** avancement en tête du sommaire */ sum?: boolean;
  // Commandes (F-204)
  bar?: 'top' | 'float'; /** la barre s'efface pendant la lecture */ fade?: boolean; /** Précédent et Suivant de part et d'autre de la diapositive */ sides?: boolean; /** nom des boutons écrit */ names?: boolean; /** progression sur toute la largeur */ line?: boolean; align?: 'center' | 'end'; /** temps écoulé d'une diapositive sonorisée */ time?: boolean }
export type OutlinePart = 'num' | 'seen' | 'find';
export const PARTS: OutlinePart[] = ['num', 'seen', 'find'];
export type Motif = 'dots' | 'grid' | 'lines' | 'check';
export const MOTIFS: Motif[] = ['dots', 'grid', 'lines', 'check'];
export type LogoAt = 'end' | 'outline' | 'bar'
export interface Look {
  version?: number; base: string; deck?: Deck; colors?: Partial<Record<LookColor, string>>; radius?: number; font?: 'default' | 'deck' | 'system' | 'serif';
  layout?: string; layouts?: Layout[]; logo?: { src: string; alt: string; link?: string; /** absent : à gauche du titre */ at?: LogoAt; /** hauteur en pixels */ size?: number };
  // Enrichissements (F-202) ; tous facultatifs
  /** image derrière la diapositive ; voile de la couleur du cadre, en % */ backdrop?: { src: string; fit?: 'tile'; veil?: number }; motif?: Motif; /** inclinaison du dégradé */ angle?: number;
  /** cadre de la diapositive */ stage?: { margin?: number; radius?: number; shadow?: boolean; border?: boolean };
  buttons?: 'solid' | 'plain'; large?: boolean; /** taille des textes du lecteur, en % */ scale?: number; titleAt?: 'center';
  links?: { label: string; url: string }[]; cover?: { text?: string; count?: boolean }; end?: { text?: string; again?: boolean };
}
export const BASES: { id: string; fr: string; en: string; colors: Partial<Record<LookColor, string>> }[] = [
  { id: 'atelier', fr: 'Atelier', en: 'Workshop', colors: {} },
  { id: 'ardoise', fr: 'Ardoise', en: 'Slate', colors: { frame: '#171D20', panel: '#22292D', text: '#EEF2F2', accent: '#F2BF4E' } },
  { id: 'garance', fr: 'Garance', en: 'Madder', colors: { frame: '#F4F1EA', panel: '#FFFDF8', text: '#1F1A17', accent: '#8A3B12' } },
  { id: 'nuit', fr: 'Nuit', en: 'Night', colors: { frame: '#0B1220', frame2: '#1B2A4A', panel: '#131C2E', text: '#E8EDF7', accent: '#7FB4FF' } },
  { id: 'lagon', fr: 'Lagon', en: 'Lagoon', colors: { frame: '#DCEFF5', frame2: '#F3FAFC', panel: '#FFFFFF', text: '#0E2A36', accent: '#00687F', bar: '#0E3F50' } },
  { id: 'foret', fr: 'Forêt', en: 'Forest', colors: { frame: '#E6EEE3', panel: '#FBFDF9', text: '#1B2A1E', accent: '#2D6A3E', bar: '#22402B' } },
  { id: 'prune', fr: 'Prune', en: 'Plum', colors: { frame: '#F1EAF3', panel: '#FFFCFF', text: '#2A1A2E', accent: '#7A2E83' } },
  { id: 'corail', fr: 'Corail', en: 'Coral', colors: { frame: '#FFF0EB', frame2: '#FFE1D6', panel: '#FFFFFF', text: '#2B1B17', accent: '#B8391F' } },
  { id: 'encre', fr: 'Encre', en: 'Ink', colors: { frame: '#F2F2F2', panel: '#FFFFFF', text: '#111111', accent: '#111111' } },
  { id: 'contraste', fr: 'Contraste fort', en: 'High contrast', colors: { frame: '#000000', panel: '#000000', text: '#FFFFFF', accent: '#FFE100' } },
  { id: 'deck', fr: 'Présentation', en: 'Presentation', colors: { frame: '#EDF2F7', panel: '#FFFFFF', text: '#172428', accent: '#17324F' } },
];
/** Dispositions fournies ; l'auteur en modifie une copie, gardée sous le même identifiant. */
export const LAYOUTS: Layout[] = [
  { id: 'simple', title: true, counter: true, outline: 'drawer', progress: 'both' },
  { id: 'plan', title: true, counter: true, outline: 'left', progress: 'both' },
  { id: 'presenter', title: true, counter: true, outline: 'drawer', progress: 'both', cam: { layout: 'side', size: 34 } },
  { id: 'bare', title: false, counter: false, outline: 'drawer', progress: 'course', hide: ['replay', 'speed'] },
  { id: 'right', title: true, counter: true, outline: 'right', progress: 'both' },
  { id: 'menu', title: true, counter: true, outline: 'top', progress: 'slide', thumbs: 'none', bare: ['find'] },
  { id: 'film', title: true, counter: true, outline: 'bottom', progress: 'slide', thumbs: 'large', bare: ['find'] },
  { id: 'cinema', title: false, counter: false, outline: 'drawer', progress: 'slide', bar: 'float', fade: true, line: true, time: true },
  { id: 'pages', title: true, counter: true, outline: 'drawer', progress: 'course', sides: true, line: true, align: 'center' },
];
export const layoutsOf = (l: Look | undefined): Layout[] => { const own = l?.layouts ?? []; return [...LAYOUTS.map(x => own.find(o => o.id === x.id) ?? x), ...own.filter(o => !LAYOUTS.some(x => x.id === o.id))]; };
/** Disposition d'une diapositive ; absente du thème choisi depuis, elle cède la place à celle du module. */
export function layoutFor(l: Look | undefined, slide?: string): Layout { const all = layoutsOf(l), at = (id?: string) => all.find(x => x.id === id); return at(slide) ?? at(l?.layout) ?? all[0]; }

/** Couleurs voulues : celles de l'auteur, sinon celles du thème (« Présentation » : celles du thème PowerPoint). Null : habillage d'origine, clair ou sombre selon le poste. */
export function palette(l: Look | undefined): Record<LookColor, string> | null {
  if (!l) return null; const b = BASES.find(x => x.id === l.base) ?? BASES[0], own = Object.fromEntries(Object.entries(l.colors ?? {}).filter(([, v]) => isHex(v))), deck = l.base === 'deck' ? Object.fromEntries(Object.entries(l.deck ?? {}).filter(([, v]) => isHex(v))) : {};
  if (b.id === 'atelier' && !Object.keys(own).length) return null; const c = { frame: '#E2EAEA', panel: '#FCFEFE', text: '', accent: '#006364', ...b.colors, ...deck, ...own } as Record<LookColor, string>;
  if (!isHex(c.bar)) c.bar = c.panel;
  // Texte non choisi : toujours lisible sur le panneau choisi.
  if (!own.text && (!c.text || contrast(c.text, c.panel) < 4.5)) c.text = onColor(c.panel); if (!c.text2) c.text2 = readable(mix(c.text, c.panel, 0.32), c.panel); return c;
}
export interface LowContrast { what: 'text' | 'text2' | 'accent'; ratio: number; need: number; use: string }
/** Couleurs choisies trop proches du panneau (4,5 : 1 pour un texte, 3 : 1 pour la progression et les contours), avec une valeur proche qui convient. */
export function lowContrasts(l: Look | undefined): LowContrast[] {
  const c = palette(l); if (!c) return []; return ([['text', 4.5], ['text2', 4.5], ['accent', 3]] as const).flatMap(([k, need]) => { const r = contrast(c[k], c.panel); return r + 1e-6 < need ? [{ what: k, ratio: Math.floor(r * 10) / 10, need, use: readable(c[k], c.panel, need).toUpperCase() }] : []; });
}
/** Couleurs des barres (titre et commandes) quand l'auteur en choisit une autre que celle des panneaux : tout le reste s'en déduit, donc reste lisible. */
export function barVars(c: Record<LookColor, string>): Record<string, string> {
  if (c.bar.toLowerCase() === c.panel.toLowerCase()) return {}; const b = c.bar, tx = onColor(b), ac = readable(c.accent, b, 3), hard = readable(mix(b, tx, 0.45), b, 3);
  return { '--lb-surface': b, '--lb-surface-2': mix(b, tx, 0.12), '--lb-texte': tx, '--lb-texte-2': readable(mix(tx, b, 0.25), b), '--lb-bordure': mix(b, tx, 0.2), '--lb-bordure-forte': hard, '--lb-vide': hard, '--lb-marque': ac, '--lb-survol': mix(ac, onColor(ac), 0.14), '--lb-sur': onColor(ac), '--lb-doux': mix(b, ac, 0.25), '--lb-texte-m': readable(ac, mix(b, ac, 0.25)), '--lb-focus': ac };
}
const between = (v: unknown, a: number, b: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : or);
/** Fond autour de la diapositive : image voilée, motif, dégradé ou couleur, du dessus au dessous. Vide : celui d'origine. */
export function backdropCss(l: Look | undefined, src?: string): string {
  if (!l) return ''; const c = palette(l), f = c?.frame ?? '#E2EAEA', out: string[] = [];
  if (src) { const v = Math.round(between(l.backdrop?.veil, 0, 95, 30) * 2.55).toString(16).padStart(2, '0'); out.push(`linear-gradient(${f}${v}, ${f}${v})`, `url("${src.replace(/["\\\n]/g, encodeURIComponent)}") ${l.backdrop?.fit === 'tile' ? '0 0 / auto repeat' : 'center / cover no-repeat'}`); }
  const m = mix(f, onColor(f), 0.1); if (l.motif === 'dots') out.push(`radial-gradient(${m} 1.6px, transparent 2px) 0 0 / 18px 18px`); if (l.motif === 'grid') out.push(`linear-gradient(${m} 1px, transparent 1px) 0 0 / 28px 28px`, `linear-gradient(90deg, ${m} 1px, transparent 1px) 0 0 / 28px 28px`); if (l.motif === 'lines') out.push(`repeating-linear-gradient(135deg, ${m} 0 2px, transparent 2px 14px)`); if (l.motif === 'check') out.push(`repeating-conic-gradient(${mix(f, onColor(f), 0.05)} 0 25%, transparent 0 50%) 0 0 / 40px 40px`);
  if (c && isHex(c.frame2)) out.push(`linear-gradient(${between(l.angle, 0, 360, 160)}deg, ${c.frame}, ${c.frame2})`); if (!out.length) return ''; return out.join(', ') + (c && isHex(c.frame2) ? '' : c ? `, ${f}` : ', var(--c-enfonce)');
}
/** Place laissée autour de la diapositive, et son cadre. */
export const stageOf = (l: Look | undefined) => ({ margin: between(l?.stage?.margin, 0, 80, 0), radius: between(l?.stage?.radius, 0, 40, 0), shadow: !!l?.stage?.shadow, border: !!l?.stage?.border });
export const outlineWidth = (y: Layout) => (typeof y.width === 'number' ? Math.round(between(y.width, 200, 460, 300)) : undefined);
const quote = (f: string) => `"${f.replace(/["\\;{}]/g, '')}"`;
/** Variables CSS du lecteur ; les quiz, activités et livres sans couleurs à eux les suivent. */
export function lookVars(l: Look | undefined): Record<string, string> {
  if (!l) return {}; const v: Record<string, string> = {}, c = palette(l);
  if (c) {
    const dark = luminance(c.panel) < 0.18, tx = c.text; Object.assign(v, themeVars({ background: c.panel, accent: c.accent }), { '--c-fond': c.frame, '--c-enfonce': c.frame, '--c-surface': c.panel, '--c-surface-2': mix(c.panel, tx, 0.08), '--c-texte': tx, '--c-texte-2': c.text2, '--c-bordure': mix(c.panel, tx, 0.18), '--c-bordure-forte': readable(mix(c.panel, tx, 0.45), c.panel, 3), '--c-progression-vide': readable(mix(c.panel, tx, 0.45), c.panel, 3),
      '--c-marque': c.accent, '--c-marque-survol': mix(c.accent, onColor(c.accent) === '#ffffff' ? '#000000' : '#ffffff', 0.14), '--c-sur-marque': onColor(c.accent), '--c-marque-doux': mix(c.panel, c.accent, 0.16), '--c-marque-texte': readable(c.accent, mix(c.panel, c.accent, 0.16)), '--c-or': c.accent, '--c-or-doux': mix(c.panel, c.accent, 0.22), '--c-sur-or-doux': onColor(mix(c.panel, c.accent, 0.22)), '--c-focus-ext': readable(c.accent, c.panel, 3), '--c-focus-int': tx,
      '--c-succes': readable(dark ? '#76C788' : '#246E3A', c.panel), '--c-erreur': readable(dark ? '#F28881' : '#B32322', c.panel), 'color-scheme': dark ? 'dark' : 'light' });
    Object.assign(v, barVars(c)); if (isHex(c.frame2)) v['--lp-cadre'] = `linear-gradient(${between(l.angle, 0, 360, 160)}deg, ${c.frame}, ${c.frame2})`;
  }
  if (l.radius !== undefined) { const r = Math.max(0, Math.min(24, l.radius)); v['--r-2'] = `${r}px`; v['--r-1'] = `${Math.min(r, 8)}px`; }
  if (l.scale !== undefined && l.scale !== 100) v['--lp-scale'] = String(between(l.scale, 80, 140, 100) / 100); if (l.logo?.size !== undefined) v['--lp-logo'] = `${between(l.logo.size, 20, 96, 40)}px`;
  const f = l.font === 'deck' && l.deck?.font ? `${quote(l.deck.font)}, "Segoe UI", sans-serif` : l.font === 'system' ? 'system-ui, "Segoe UI", sans-serif' : l.font === 'serif' ? 'Georgia, "Times New Roman", serif' : ''; if (f) { v['--f-texte'] = f; v['--f-titre'] = f; } return v;
}
