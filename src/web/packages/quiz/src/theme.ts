// Thème du quiz (F-084) : quelques couleurs choisies par l'auteur, toutes les autres calculées pour rester lisibles.
import type { QuizTheme } from './types';
// Couleurs d'état des jetons du design system (clair, sombre) : le thème suit la clarté du fond choisi, pas celle du poste.
const STATUS = { light: {"succes": "#246E3A", "succes-doux": "#D9F3DD", "avertissement": "#A55115", "avertissement-doux": "#FFE9D4", "erreur": "#B32322", "erreur-doux": "#FFE7E4", "info-doux": "#E1F1FF", "or": "#B6770B", "or-doux": "#F8E5B1", "sur-or-doux": "#172428", "progression-vide": "#79898E", "focus-ext": "#EDB333", "focus-int": "#172428"}, dark: {"succes": "#76C788", "succes-doux": "#1C3121", "avertissement": "#EFA464", "avertissement-doux": "#3D2919", "erreur": "#F28881", "erreur-doux": "#442321", "info-doux": "#182E3D", "or": "#F2BF4E", "or-doux": "#4E3914", "sur-or-doux": "#F1EEE7", "progression-vide": "#687476", "focus-ext": "#F2BF4E", "focus-int": "#080E10"} } as const;
const hex = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0'), rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export const isHex = (s: string | undefined): s is string => !!s && /^#[0-9a-f]{6}$/i.test(s);
export function mix(a: string, b: string, t: number) { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => hex(v + (y[i] - v) * t)).join(''); }
export function luminance(h: string) { const c = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
export function contrast(a: string, b: string) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
export function onColor(h: string) { const w = contrast(h, '#ffffff'), d = contrast(h, '#172428'); return Math.max(w, d) < 4.5 ? '#000000' : w >= d ? '#ffffff' : '#172428'; } // gris moyens : noir pur
/** Variante d'une couleur assez contrastée sur un fond (textes et contours d'accent). */
export function readable(c: string, bg: string, min = 4.5) { const to = onColor(bg); let r = c; for (let i = 0; i < 20 && contrast(r, bg) < min; i++) r = mix(r, to, 0.12); return contrast(r, bg) < min ? to : r; }

export const THEMES: { id: string; fr: string; en: string; theme: QuizTheme }[] = [
  { id: 'eapsilon', fr: 'Eapsilon', en: 'Eapsilon', theme: {} },
  { id: 'craie', fr: 'Craie', en: 'Chalk', theme: { background: '#F6F4EF', accent: '#8A3F24' } },
  { id: 'lagon', fr: 'Lagon', en: 'Lagoon', theme: { background: '#EAF6F8', accent: '#0B6E8A' } },
  { id: 'verger', fr: 'Verger', en: 'Orchard', theme: { background: '#F1F6EA', accent: '#3F6B1F' } },
  { id: 'prune', fr: 'Prune', en: 'Plum', theme: { background: '#F8F0F6', accent: '#7A2F68' } },
  { id: 'nuit', fr: 'Nuit', en: 'Night', theme: { background: '#141B2B', accent: '#8FB4FF' } },
];
/** Variables CSS d'un thème ; vide si l'auteur n'a rien choisi (le quiz suit alors le thème du module). */
export function themeVars(t: QuizTheme): Record<string, string> {
  const v: Record<string, string> = {}; const bg = isHex(t.background) ? t.background : null;
  if (bg) {
    const tx = onColor(bg), dark = tx === '#ffffff', up = dark ? '#ffffff' : '#ffffff', surface = mix(bg, up, dark ? 0.07 : 0.72);
    Object.assign(v, { '--c-fond': bg, '--c-surface': surface, '--c-surface-2': mix(bg, tx, 0.08), '--c-texte': tx, '--c-texte-2': readable(mix(tx, bg, 0.3), bg), '--c-bordure': mix(bg, tx, 0.18), '--c-bordure-forte': readable(mix(bg, tx, 0.45), bg, 3), 'color-scheme': dark ? 'dark' : 'light' });
    for (const [k, c] of Object.entries(STATUS[dark ? 'dark' : 'light'])) v['--c-' + k] = c;
  }
  if (isHex(t.accent)) { v['--qz-accent'] = t.accent; v['--qz-sur-accent'] = onColor(t.accent); if (bg) { v['--c-marque-doux'] = mix(bg, t.accent, 0.2); v['--c-marque-texte'] = readable(t.accent, bg); } }
  if (t.font) v['--f-texte'] = `"${t.font.replace(/["\\\\;{}]/g, '')}", "Segoe UI", sans-serif`;
  return v;
}
