// Habillage du lecteur (F-136, F-056) : thème de départ, quelques couleurs choisies, toutes les autres calculées ; dispositions nommées.
// Pur (testé sans navigateur) : la même fonction sert au module publié et à l'éditeur.
import { contrast, isHex, luminance, mix, onColor, readable, themeVars } from '@loriot/quiz';

export type LookColor = 'frame' | 'frame2' | 'panel' | 'text' | 'text2' | 'accent';
export interface Deck { frame?: string; panel?: string; text?: string; accent?: string; font?: string }
export type OutlineAt = 'drawer' | 'left' | 'right' | 'none';
export type Command = 'play' | 'replay' | 'speed' | 'sound' | 'fullscreen';
/** Commandes que l'auteur peut retirer. Jamais Précédent, Suivant ni les sous-titres : le module doit rester utilisable par tous. */
export const COMMANDS: Command[] = ['play', 'replay', 'sound', 'speed', 'fullscreen'];
export interface Layout { id: string; name?: string; title: boolean; counter: boolean; outline: OutlineAt; progress: 'both' | 'slide' | 'course' | 'none'; cam?: { layout: 'side' | 'corner'; size?: number }; hide?: Command[] }
export interface Look {
  version?: number; base: string; deck?: Deck; colors?: Partial<Record<LookColor, string>>; radius?: number; font?: 'default' | 'deck' | 'system' | 'serif';
  layout?: string; layouts?: Layout[]; logo?: { src: string; alt: string; link?: string };
}
export const BASES: { id: string; fr: string; en: string; colors: Partial<Record<LookColor, string>> }[] = [
  { id: 'atelier', fr: 'Atelier', en: 'Workshop', colors: {} },
  { id: 'ardoise', fr: 'Ardoise', en: 'Slate', colors: { frame: '#171D20', panel: '#22292D', text: '#EEF2F2', accent: '#F2BF4E' } },
  { id: 'garance', fr: 'Garance', en: 'Madder', colors: { frame: '#F4F1EA', panel: '#FFFDF8', text: '#1F1A17', accent: '#8A3B12' } },
  { id: 'deck', fr: 'Présentation', en: 'Presentation', colors: { frame: '#EDF2F7', panel: '#FFFFFF', text: '#172428', accent: '#17324F' } },
];
/** Dispositions fournies ; l'auteur en modifie une copie, gardée sous le même identifiant. */
export const LAYOUTS: Layout[] = [
  { id: 'simple', title: true, counter: true, outline: 'drawer', progress: 'both' },
  { id: 'plan', title: true, counter: true, outline: 'left', progress: 'both' },
  { id: 'presenter', title: true, counter: true, outline: 'drawer', progress: 'both', cam: { layout: 'side', size: 34 } },
  { id: 'bare', title: false, counter: false, outline: 'drawer', progress: 'course', hide: ['replay', 'speed'] },
];
export const layoutsOf = (l: Look | undefined): Layout[] => { const own = l?.layouts ?? []; return [...LAYOUTS.map(x => own.find(o => o.id === x.id) ?? x), ...own.filter(o => !LAYOUTS.some(x => x.id === o.id))]; };
/** Disposition d'une diapositive ; absente du thème choisi depuis, elle cède la place à celle du module. */
export function layoutFor(l: Look | undefined, slide?: string): Layout { const all = layoutsOf(l), at = (id?: string) => all.find(x => x.id === id); return at(slide) ?? at(l?.layout) ?? all[0]; }

/** Couleurs voulues : celles de l'auteur, sinon celles du thème (« Présentation » : celles du thème PowerPoint). Null : habillage d'origine, clair ou sombre selon le poste. */
export function palette(l: Look | undefined): Record<LookColor, string> | null {
  if (!l) return null; const b = BASES.find(x => x.id === l.base) ?? BASES[0], own = Object.fromEntries(Object.entries(l.colors ?? {}).filter(([, v]) => isHex(v))), deck = l.base === 'deck' ? Object.fromEntries(Object.entries(l.deck ?? {}).filter(([, v]) => isHex(v))) : {};
  if (b.id === 'atelier' && !Object.keys(own).length) return null; const c = { frame: '#E2EAEA', panel: '#FCFEFE', text: '', accent: '#006364', ...b.colors, ...deck, ...own } as Record<LookColor, string>;
  // Texte non choisi : toujours lisible sur le panneau choisi.
  if (!own.text && (!c.text || contrast(c.text, c.panel) < 4.5)) c.text = onColor(c.panel); if (!c.text2) c.text2 = readable(mix(c.text, c.panel, 0.32), c.panel); return c;
}
export interface LowContrast { what: 'text' | 'text2' | 'accent'; ratio: number; need: number; use: string }
/** Couleurs choisies trop proches du panneau (4,5 : 1 pour un texte, 3 : 1 pour la progression et les contours), avec une valeur proche qui convient. */
export function lowContrasts(l: Look | undefined): LowContrast[] {
  const c = palette(l); if (!c) return []; return ([['text', 4.5], ['text2', 4.5], ['accent', 3]] as const).flatMap(([k, need]) => { const r = contrast(c[k], c.panel); return r + 1e-6 < need ? [{ what: k, ratio: Math.floor(r * 10) / 10, need, use: readable(c[k], c.panel, need).toUpperCase() }] : []; });
}
const quote = (f: string) => `"${f.replace(/["\\;{}]/g, '')}"`;
/** Variables CSS du lecteur ; les quiz, activités et livres sans couleurs à eux les suivent. */
export function lookVars(l: Look | undefined): Record<string, string> {
  if (!l) return {}; const v: Record<string, string> = {}, c = palette(l);
  if (c) {
    const dark = luminance(c.panel) < 0.18, tx = c.text; Object.assign(v, themeVars({ background: c.panel, accent: c.accent }), { '--c-fond': c.frame, '--c-enfonce': c.frame, '--c-surface': c.panel, '--c-surface-2': mix(c.panel, tx, 0.08), '--c-texte': tx, '--c-texte-2': c.text2, '--c-bordure': mix(c.panel, tx, 0.18), '--c-bordure-forte': readable(mix(c.panel, tx, 0.45), c.panel, 3), '--c-progression-vide': readable(mix(c.panel, tx, 0.45), c.panel, 3),
      '--c-marque': c.accent, '--c-marque-survol': mix(c.accent, onColor(c.accent) === '#ffffff' ? '#000000' : '#ffffff', 0.14), '--c-sur-marque': onColor(c.accent), '--c-marque-doux': mix(c.panel, c.accent, 0.16), '--c-marque-texte': readable(c.accent, mix(c.panel, c.accent, 0.16)), '--c-or': c.accent, '--c-or-doux': mix(c.panel, c.accent, 0.22), '--c-sur-or-doux': onColor(mix(c.panel, c.accent, 0.22)), '--c-focus-ext': readable(c.accent, c.panel, 3), '--c-focus-int': tx,
      '--c-succes': readable(dark ? '#76C788' : '#246E3A', c.panel), '--c-erreur': readable(dark ? '#F28881' : '#B32322', c.panel), 'color-scheme': dark ? 'dark' : 'light' });
    if (isHex(c.frame2)) v['--lp-cadre'] = `linear-gradient(160deg, ${c.frame}, ${c.frame2})`;
  }
  if (l.radius !== undefined) { const r = Math.max(0, Math.min(24, l.radius)); v['--r-2'] = `${r}px`; v['--r-1'] = `${Math.min(r, 8)}px`; }
  const f = l.font === 'deck' && l.deck?.font ? `${quote(l.deck.font)}, "Segoe UI", sans-serif` : l.font === 'system' ? 'system-ui, "Segoe UI", sans-serif' : l.font === 'serif' ? 'Georgia, "Times New Roman", serif' : ''; if (f) { v['--f-texte'] = f; v['--f-titre'] = f; } return v;
}
