// Pilotage au clavier (F-133) : plusieurs touches par action, jeu de touches personnalisable, raccourcis à une touche
// caractère désactivables (WCAG 2.1.4), aucun raccourci quand le focus est dans un champ de saisie.
import { DEFAULT_KEYS, type KeyAction, type PlayerConfig } from './config';

export function keyName(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>): string {
  let k = e.key === ' ' ? 'Space' : e.key;
  if (k.length === 1) k = k.toLowerCase();
  const mods = [e.ctrlKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.metaKey ? 'Meta' : '', e.shiftKey && (k.length > 1 || k === 'Space') ? 'Shift' : ''].filter(Boolean);
  return [...mods, k].join('+');
}

/** Touche caractère seule (lettre, chiffre, ponctuation, symbole) : concernée par WCAG 2.1.4. */
export function isSingleCharacter(name: string) { return name.length === 1; }

export class KeyMap {
  private readonly byKey = new Map<string, KeyAction>();
  constructor(cfg: PlayerConfig['keyboard']) {
    const own = cfg.map ?? {}, all = Object.entries(DEFAULT_KEYS).filter(([k]) => !(k in own)).concat(Object.entries(own)); // une touche choisie par l'auteur passe avant une touche d'origine
    for (const [action, keys] of all as [KeyAction, string[]][])
      for (const k of keys) if (cfg.singleKey || !isSingleCharacter(k)) this.byKey.set(k, action);
  }
  action(name: string): KeyAction | undefined { return this.byKey.get(name); }
  entries() { return [...this.byKey.entries()]; }
}

/** Le focus est-il dans un champ où les touches appartiennent à l'apprenant ? */
export function inEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role=textbox], [role=combobox], iframe');
}

/** Export / import du jeu de touches (JSON). */
export function exportKeys(map: Partial<Record<KeyAction, string[]>>): string { return JSON.stringify({ format: 'omegia.keys', version: 1, map }); }
export function importKeys(text: string): Partial<Record<KeyAction, string[]>> {
  const o = JSON.parse(text) as { format?: string; map?: Record<string, unknown> };
  if (!/^(omegia|eapsilon)\.keys$/.test(o.format ?? '') || !o.map) throw new Error('jeu de touches invalide');
  const out: Partial<Record<KeyAction, string[]>> = {};
  for (const [k, v] of Object.entries(o.map)) if (k in DEFAULT_KEYS && Array.isArray(v)) out[k as KeyAction] = v.filter(x => typeof x === 'string');
  return out;
}
